// Print a saved game: the public record, then every AI's private notebook.
//
//   node scripts/replay.mjs data/games/<file>.json
//   node scripts/replay.mjs            (the game in progress, data/save.json)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { narrate } from "../server/game/narrate.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] || path.join(ROOT, "data", "save.json");
const s = JSON.parse(fs.readFileSync(file, "utf8"));
if (s.standIn) s.ai[s.standIn.id] = s.standIn; // autoplay --ai: the AI in the human's seat

const st = s.state;
console.log(`${path.basename(file)}: ${s.model}, day ${st.day}, ${st.phase}, score loyal ${st.score.loyal} traitors ${st.score.traitor}${st.winner ? `, ${st.winner} won` : ""}.`);
const killed = new Set((st.murdered || []).map((m) => m.id));
console.log(st.players.map((p) => `${p.id} (${p.role}${p.alive ? "" : killed.has(p.id) ? ", murdered" : ", banished"}${s.ai[p.id]?.model ? `, ${s.ai[p.id].model}` : ""})`).join(", "));
const u = s.usage;
console.log(`${u.calls} calls, ${u.input} in / ${u.cacheRead} cache read / ${u.cacheWrite} cache write / ${u.output} out; ${(s.warnings || []).length} fallbacks.`);

console.log("\n=== RECORD ===");
console.log(narrate(s.events));

console.log("\n=== MORNING CONVERSATIONS ===");
for (const [day, m] of Object.entries(s.mornings || {})) {
  for (const c of m.chats) {
    console.log(`\nDay ${day}, ${c.place}: ${c.a} and ${c.b}`);
    for (const l of c.lines) console.log(`  ${l.speaker}: ${l.text}`);
  }
}
if (s.overheard?.length) {
  console.log("\n=== OVERHEARD BY THE HUMAN ===");
  for (const o of s.overheard) console.log(`Day ${o.day}, ${o.place}: ${o.speaker} to ${o.to}: ${o.text}`);
}

console.log("\n=== CONCLAVES ===");
for (const c of s.conclaves || []) {
  console.log(`\nNight of day ${c.day} (${c.members.join(", ")}):`);
  for (const l of c.lines) console.log(`  ${l.speaker}: ${l.text}`);
}

console.log("\n=== NOTEBOOKS ===");
for (const [id, a] of Object.entries(s.ai || {})) {
  console.log(`\n--- ${id} (${a.role}${a.fellows?.length ? ", fellows " + a.fellows.join("/") : ""}) ---`);
  const nb = a.notebook || {};
  console.log("suspicion:", Object.entries(nb.suspicion || {}).map(([n, v]) => `${n} ${v}`).join(", "));
  for (const n of nb.notes || []) console.log("  note:", n);
  for (const d of nb.dreams || []) console.log(`  night of day ${d.day}: ${d.text}`);
  for (const [other, turns] of Object.entries(nb.chats || {})) {
    if (!turns.length) continue;
    console.log(`  chat with ${other}:`);
    for (const t of turns) console.log(`    ${t.day ? `(day ${t.day}) ` : ""}${t.speaker}: ${t.text}`);
  }
}

if (s.warnings?.length) {
  console.log("\n=== FALLBACKS ===");
  for (const w of s.warnings) console.log(`Day ${w.day}: ${w.msg}`);
}
