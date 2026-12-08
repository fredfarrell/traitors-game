// Probe the API for refusals on a real game prompt.
//
//   $env:ANTHROPIC_API_KEY = "sk-ant-..."; node scripts/probe.mjs [tries] [model]
//
// Sends the round-table "statement" question from a saved game to the model
// several times and prints the stop reason and refusal details for each, so
// we can see whether the schema or the prompt is what trips the classifier.
// Nothing is written anywhere; the key is read from the environment only.

import "../server/env.js";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { systemPrompt, contextBlock, QUESTIONS, ANSWER } from "../server/ai/prompts.js";
import { DEFAULT_MODEL } from "../server/ai/llm.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tries = Number(process.argv[2] || 3);
const model = process.argv[3] || DEFAULT_MODEL;

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Put ANTHROPIC_API_KEY=... in a .env file in the project root, or set it in this shell.");
  process.exit(1);
}

// Use the most recent archived game, or the live save, as the record.
let save;
try {
  const dir = path.join(ROOT, "data", "games");
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  save = JSON.parse(await fs.readFile(path.join(dir, files.at(-1)), "utf8"));
} catch {
  save = JSON.parse(await fs.readFile(path.join(ROOT, "data", "save.json"), "utf8"));
}

const personas = {};
for (const f of await fs.readdir(path.join(ROOT, "server", "personas"))) {
  if (f.endsWith(".md")) personas[f.replace(/\.md$/, "")] = await fs.readFile(path.join(ROOT, "server", "personas", f), "utf8");
}

const names = save.state.players.map((p) => p.id);
const ai = Object.values(save.ai)[0];
const system = systemPrompt({
  persona: personas[ai.id.toLowerCase()], name: ai.id, role: ai.role, fellows: ai.fellows,
  humanName: save.humanId, config: save.state.config, castle: save.castle,
});
const events = save.events.slice(0, 20); // day one, roughly
const context = contextBlock({ events, notebook: ai.notebook, names, me: ai.id });

const question = QUESTIONS.statement({ names: names.filter((n) => n !== ai.id), spoken: [] });
// The schema the first live game used asked for private reasoning; compare it with the current one.
const oldSchema = { ...ANSWER, properties: { thoughts: { type: "string", description: "Private reasoning, three sentences at most." }, ...ANSWER.properties } };
oldSchema.required = Object.keys(oldSchema.properties);

const client = new Anthropic();

async function once(label, schema) {
  const base = {
    model, max_tokens: 4000,
    system: [{ type: "text", text: system }],
    messages: [{ role: "user", content: `${context}\n\n${question}` }],
    output_config: { effort: "medium", format: { type: "json_schema", schema } },
  };
  let r, via = "beta+fallbacks";
  try {
    r = await client.beta.messages.create({ ...base, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    via = `plain (fallbacks rejected: ${e.message.slice(0, 80)})`;
    r = await client.messages.create(base);
  }
  const d = r.stop_details || {};
  const served = r.model;
  const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").slice(0, 120).replace(/\s+/g, " ");
  console.log(`${label.padEnd(14)} ${r.stop_reason.padEnd(9)} ${served.padEnd(20)} ${via}`);
  if (r.stop_reason === "refusal") console.log(`               category=${d.category ?? "null"} explanation=${d.explanation ?? "(none)"}`);
  else console.log(`               ${text}`);
}

console.log(`Probing ${model} as ${ai.id} (${ai.role}), ${tries} tries each.\n`);
for (let i = 0; i < tries; i++) {
  await once("with thoughts", oldSchema);
  await once("without", ANSWER);
}
