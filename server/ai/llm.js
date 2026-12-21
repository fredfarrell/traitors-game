// Thin wrapper over the Anthropic SDK: one call, one JSON object back.
// Every AI-player decision goes through askJson so the shape of the answer
// is guaranteed by structured outputs and the caller never parses prose.

import Anthropic from "@anthropic-ai/sdk";
import { bridgeOn, bridgeAsk } from "./bridge.js";
import { overBudget, noteSpend } from "./spend.js";

export const DEFAULT_MODEL = process.env.TRAITORS_MODEL || "claude-opus-5-5";

// One effort level for every call. Changing effort between requests breaks
// the prompt cache on the current models, so the per-question hints in
// prompts.js are not used; set TRAITORS_EFFORT to change it for a whole run.
// Low since 2026-12-20: in hard-mode tests it cut statements from 7.5 s to
// about 4.3 s (median) with no visible loss in the guests' reasoning.
export const EFFORT = process.env.TRAITORS_EFFORT || "low";

// How long cached prefixes live. A human game has gaps of minutes between
// a guest's calls, so the default is an hour (written at 2x input price);
// autoplay sets TRAITORS_CACHE_TTL=5m since its calls are seconds apart
// (1.25x). Read at call time so scripts can set it after import.
export const cacheTtl = () => (process.env.TRAITORS_CACHE_TTL === "5m" ? undefined : "1h");
export const cacheControl = () => (cacheTtl() ? { type: "ephemeral", ttl: cacheTtl() } : { type: "ephemeral" });

// US dollars per million tokens. Cache writes cost 2x input for the 1-hour
// TTL and 1.25x for the 5-minute one. Unknown models fall back to Opus.
export const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export function estimateCost(usage, model = DEFAULT_MODEL) {
  if (usage.byModel) return Object.entries(usage.byModel).reduce((sum, [m, u]) => sum + estimateCost(u, m), 0);
  const key = Object.keys(PRICES).find((k) => (model || "").startsWith(k)) || "claude-opus-5-5";
  const p = PRICES[key];
  const cacheWrite = p.input * (cacheTtl() ? 2 : 1.25);
  return (usage.input * p.input + usage.output * p.output + usage.cacheRead * p.cacheRead + usage.cacheWrite * cacheWrite) / 1e6;
}

// A second model on a few of the AI seats, so the table is not eight copies
// of one voice. TRAITORS_ALT_SEATS=0 turns it off.
export const ALT_MODEL = process.env.TRAITORS_ALT_MODEL || "claude-sonnet-5-5";
export const ALT_SEATS = process.env.TRAITORS_ALT_SEATS === undefined ? 2 : Math.max(0, Number(process.env.TRAITORS_ALT_SEATS) || 0);
export const modelMix = () => ({ model: ALT_MODEL, seats: ALT_SEATS });

export class LlmError extends Error {}

// How long each API call took, by kind of question, for autoplay's pacing
// report. Kept in memory only.
export const latencies = [];

// Server-side refusal fallbacks are a beta; if the account or SDK rejects the
// parameter we drop it for the rest of the process rather than failing.
let fallbacksOk = true;

function usageOf(response) {
  const u = response.usage || {};
  return {
    input: u.input_tokens || 0,
    output: u.output_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite: u.cache_creation_input_tokens || 0,
  };
}

export async function askJson({ apiKey, model = DEFAULT_MODEL, system, messages, schema, maxTokens = 8000, seat, kind }) {
  if (bridgeOn()) return bridgeAsk({ seat, kind, model, system, messages, schema }); // answered by subagents, not the API
  if (process.env.TRAITORS_MOCK) {
    // TRAITORS_MOCK_DELAY=ms makes each mock call take that long, to measure pacing.
    const ms = Number(process.env.TRAITORS_MOCK_DELAY) || 0;
    if (ms) await new Promise((r) => setTimeout(r, ms));
    throw new LlmError("mock mode: no API calls");
  }
  // The daily ceiling only guards the server's own key, not one a player brought.
  const ownKey = !apiKey || apiKey === process.env.ANTHROPIC_API_KEY;
  if (ownKey && overBudget()) throw new LlmError("daily budget reached");
  const client = new Anthropic(apiKey ? { apiKey } : {});
  const base = {
    model,
    max_tokens: maxTokens,
    // A guest's calls are minutes apart over a game that lasts an hour or
    // so, which is the window where the 1-hour cache pays for itself.
    system: [{ type: "text", text: system, cache_control: cacheControl() }],
    messages,
    output_config: { effort: EFFORT, format: { type: "json_schema", schema } },
  };

  let response;
  const t0 = Date.now();
  if (fallbacksOk) {
    try {
      response = await client.beta.messages.create({ ...base, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError)) throw e;
      fallbacksOk = false;
      console.warn("[llm] server-side fallbacks rejected, continuing without them:", e.message);
      response = await client.messages.create(base);
    }
  } else {
    response = await client.messages.create(base);
  }
  latencies.push({ kind: kind || "?", model, ms: Date.now() - t0, output: response.usage?.output_tokens || 0 });
  if (ownKey) noteSpend(estimateCost(usageOf(response), model));
  if (latencies.length > 5000) latencies.shift();

  if (response.stop_reason === "refusal") {
    // Classifier blocks and the model's own refusals both land here; the
    // category (when present) says which, so keep it for the warning log.
    const d = response.stop_details || {};
    const why = [d.category && `category ${d.category}`, d.explanation, response.model && `model ${response.model}`].filter(Boolean).join("; ");
    const err = new LlmError(`The model declined to answer${why ? ` (${why})` : ""}.`);
    err.usage = usageOf(response); // still billed, so still counted
    throw err;
  }
  if (response.stop_reason === "max_tokens") throw new LlmError("The answer ran out of tokens.");
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let data;
  try { data = JSON.parse(text); } catch { throw new LlmError("The model did not return valid JSON."); }
  return { data, usage: usageOf(response) };
}

export function describeError(e) {
  if (e instanceof Anthropic.AuthenticationError) return "no_api_key";
  if (e instanceof Anthropic.RateLimitError) return "rate_limited";
  if (e instanceof Anthropic.APIError) return `api_error_${e.status}`;
  return e.message || String(e);
}
