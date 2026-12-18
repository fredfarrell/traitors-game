// The subagent bridge. With TRAITORS_BRIDGE=<dir> set, no AI decision goes to
// the API: each question is written to a file and answered by whoever is
// watching the directory, in practice one Claude Code subagent per seat
// (scripts/bridge-wait.mjs shows a seat its next question, and
// scripts/bridge-agent.md is the prompt that runs the loop). Billed to the
// Claude Code subscription rather than the API. Layout under <dir>:
//
//   req/<n>-<seat>.json   a question: system prompt, messages, schema, answer path
//   ans/<n>-<seat>.json   the answer, one JSON object, written by the seat's agent
//   out/<seat>            the seat has left the game (autoplay writes these)
//   over                  the run has finished (written on exit, crash or not)
//   log.jsonl             one line per question: how long it waited, how it ended
//
// A question nobody answers within TRAITORS_BRIDGE_TIMEOUT seconds (default
// 1200) falls back to the heuristic bot like any other failed call.

import fs from "node:fs";
import path from "node:path";

export const bridgeDir = () => process.env.TRAITORS_BRIDGE || "";
export const bridgeOn = () => Boolean(bridgeDir());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
let ready = false;

function init() {
  const d = bridgeDir();
  for (const sub of ["req", "ans", "out"]) fs.mkdirSync(path.join(d, sub), { recursive: true });
  try { fs.unlinkSync(path.join(d, "over")); } catch { /* none yet */ }
  seq = fs.readdirSync(path.join(d, "req")).length; // keep numbering if the directory is reused
  process.on("exit", () => bridgeOver());
  ready = true;
}

export function bridgeOver() {
  if (!bridgeOn()) return;
  try { fs.writeFileSync(path.join(bridgeDir(), "over"), new Date().toISOString()); } catch { /* best effort */ }
}

// Mark a seat as out of the game so its agent can stop waiting.
// `why` is shown to the agent: banished, murdered, or the game is over.
export function bridgeOut(seat, why = "") {
  if (!bridgeOn()) return;
  const f = path.join(bridgeDir(), "out", seat);
  if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, why); }
}

const flat = (content) => (typeof content === "string" ? content : content.map((b) => b.text || "").join("\n\n"));
const stripFence = (s) => s.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();

// Agents sometimes leave a key out; the schema says every key is present.
function coerce(data, schema) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("bridge: the answer is not a JSON object");
  for (const [k, p] of Object.entries(schema.properties || {})) {
    if (data[k] !== undefined && data[k] !== null) continue;
    data[k] = p.type === "array" ? [] : p.type === "boolean" ? false : p.type === "integer" || p.type === "number" ? 0 : "";
  }
  return data;
}

function log(entry) {
  try { fs.appendFileSync(path.join(bridgeDir(), "log.jsonl"), JSON.stringify(entry) + "\n"); } catch { /* best effort */ }
}

export async function bridgeAsk({ seat = "seat", kind = "ask", model, system, messages, schema }) {
  if (!ready) init();
  const d = bridgeDir();
  const id = `${String(++seq).padStart(4, "0")}-${seat}`;
  const answer = path.join(d, "ans", `${id}.json`);
  const file = path.join(d, "req", `${id}.json`);
  const req = { id, seat, kind, model, system, messages: messages.map((m) => ({ role: m.role, text: flat(m.content) })), schema, answer };
  fs.writeFileSync(file + ".tmp", JSON.stringify(req, null, 2), "utf8");
  fs.renameSync(file + ".tmp", file); // so a watcher never sees a half-written question

  const t0 = Date.now();
  const timeout = (Number(process.env.TRAITORS_BRIDGE_TIMEOUT) || 1200) * 1000;
  let firstSeen = 0;
  for (;;) {
    await sleep(1000);
    let raw = null;
    try { raw = fs.readFileSync(answer, "utf8"); } catch { /* not yet */ }
    const secs = Math.round((Date.now() - t0) / 1000);
    if (raw !== null) {
      firstSeen ||= Date.now();
      try {
        const data = coerce(JSON.parse(stripFence(raw)), schema);
        log({ id, seat, kind, secs, result: "ok" });
        return { data, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
      } catch (e) {
        // A file that will not parse for ten seconds is bad, not half written.
        if (Date.now() - firstSeen > 10000) { log({ id, seat, kind, secs, result: "bad", error: e.message }); throw new Error(`bridge: ${e.message} (${id})`); }
      }
    } else if (Date.now() - t0 > timeout) {
      log({ id, seat, kind, secs, result: "timeout" });
      try { fs.writeFileSync(answer, JSON.stringify({ expired: true })); } catch { /* best effort */ } // so the seat's agent skips it
      throw new Error(`bridge: no answer for ${id} in ${timeout / 1000}s`);
    }
  }
}
