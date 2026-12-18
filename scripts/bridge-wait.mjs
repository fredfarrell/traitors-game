// Shows the agent playing one seat of a bridge game its next question (see
// server/ai/bridge.js and scripts/bridge-agent.md). Blocks until a question
// for the seat appears, then prints it in readable form and says where to
// write the answer. Prints WAITING when the timeout passes with nothing to
// do, OUT when the seat has left the game, OVER when the run is finished.
//
//   node scripts/bridge-wait.mjs <dir> <seat> [timeoutSec=540]

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [dir, seat, t = "540"] = process.argv.slice(2);
if (!dir || !seat) { console.error("usage: node scripts/bridge-wait.mjs <dir> <seat> [timeoutSec]"); process.exit(2); }
const timeout = Number(t) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => fs.existsSync(p);
const suffix = `-${seat}.json`;
const MAX_INLINE = 24000; // the tool that runs this truncates long output

function pending() {
  const reqDir = path.join(dir, "req");
  if (!exists(reqDir)) return null;
  const files = fs.readdirSync(reqDir).filter((f) => f.endsWith(suffix)).sort();
  return files.find((f) => !exists(path.join(dir, "ans", f))) || null;
}

const t0 = Date.now();
let file;
while (!(file = pending())) {
  // The seat's own file first: it says why (banished, murdered, or who won).
  if (exists(path.join(dir, "out", seat))) {
    const why = fs.readFileSync(path.join(dir, "out", seat), "utf8").trim();
    console.log(`OUT: ${seat} will not be asked anything more.${/^\d{4}-/.test(why) || !why ? "" : ` ${why}`} Stop and give your report.`);
    process.exit(0);
  }
  if (exists(path.join(dir, "over"))) { console.log("OVER: the game has finished. Stop and give your report."); process.exit(0); }
  if (Date.now() - t0 > timeout) { console.log(`WAITING: no question for ${seat} yet (${Math.round(timeout / 1000)}s). Run this command again.`); process.exit(0); }
  await sleep(1500);
}

let req;
for (let tries = 0; ; tries++) {
  try { req = JSON.parse(fs.readFileSync(path.join(dir, "req", file), "utf8")); break; } catch (e) {
    if (tries > 5) throw e;
    await sleep(500);
  }
}

// The system prompt (character + rules) is the same for every question a seat
// gets, so print it once and refer back to it after that.
const seenFile = path.join(dir, "seen", `${seat}.sha1`);
const hash = crypto.createHash("sha1").update(req.system).digest("hex");
const seen = exists(seenFile) && fs.readFileSync(seenFile, "utf8") === hash;

const roleLabel = (r) => (r === "assistant" ? "[WHAT YOU SAID EARLIER IN THIS CONVERSATION]" : "[FROM THE GAME]");
const shape = (schema) => Object.entries(schema.properties || {}).map(([k, p]) => {
  const type = p.type === "array"
    ? (p.items && p.items.type === "object" ? `array of {${Object.entries(p.items.properties || {}).map(([n, q]) => `${n}: ${q.type === "integer" ? "whole number" : q.type}`).join(", ")}}` : "array of strings")
    : p.type;
  return `- ${k} (${type}): ${p.description || ""}`;
}).join("\n");

const parts = [];
parts.push(`=== QUESTION ${req.id} (${req.kind}) for ${seat} ===`);
if (seen) parts.push(`[WHO YOU ARE AND THE RULES: unchanged since your last question. Keep playing the same character, on the same side, under the same rules.]`);
else parts.push(`[WHO YOU ARE AND THE RULES]\n${req.system}`);
for (const m of req.messages) parts.push(`${roleLabel(m.role)}\n${m.text}`);
parts.push(`[ANSWER SHAPE] One JSON object with exactly these keys, every key present (use "", [] or false for the ones this question does not ask for):\n${shape(req.schema)}`);
parts.push(`Write the JSON object, and nothing else (no code fence, no commentary), to this file with the Write tool:\n${req.answer}`);
const text = parts.join("\n\n");

const showDir = path.join(dir, "show");
fs.mkdirSync(showDir, { recursive: true });
const showFile = path.join(showDir, file.replace(/\.json$/, ".txt"));
fs.writeFileSync(showFile, text, "utf8");
if (text.length <= MAX_INLINE) {
  console.log(text);
} else {
  console.log(parts[0]);
  console.log(`\nThis question is long (${text.length} characters), so it is in a file. Read all of it with the Read tool, then answer as it says:\n${showFile}`);
}
fs.mkdirSync(path.dirname(seenFile), { recursive: true });
fs.writeFileSync(seenFile, hash);
