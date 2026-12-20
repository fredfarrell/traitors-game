// Plays whole games unattended through the session (the same code path the
// browser uses). For automated playtesting and prompt checks.
//
//   node server/autoplay.js              AI guests through the LLM, human seat
//                                        answered by the heuristic bot (needs a key)
//   node server/autoplay.js --ai         every seat played by AIs (the first spare
//                                        guest, Isla at nine seats, takes the human's)
//   node server/autoplay.js --mock       no API: every AI decision falls back to the bots
//   TRAITORS_BRIDGE=<dir> node server/autoplay.js --ai
//                                        no API: Claude Code subagents answer through
//                                        files in <dir> (see ai/bridge.js, scripts/bridge-agent.md)
//
// Options: --games N (default 1), --model ID, --quiet (summary only),
// --no-murders (play without the night murders; TRAITORS_MURDERS=0 does the same).
// --hard (hard mode: the AI guests get strategy notes; TRAITORS_HARD=1 does the same).
// Needs ANTHROPIC_API_KEY in the environment unless --mock. Each finished
// game is saved to data/games/autoplay-<time>.json and its transcript to a
// .txt beside it. Prints the public record as it happens, then the AI
// fallback warnings, token usage and an estimated cost.

import "./env.js";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GameSession, botAnswer, aiAnswer, envConfig, AI_NAMES } from "./game/session.js";
import { narrate, narrateEvent } from "./game/narrate.js";
import { AiPlayer } from "./ai/player.js";
import { DEFAULT_MODEL, EFFORT, estimateCost, latencies, modelMix } from "./ai/llm.js";
import { bridgeDir, bridgeOut, bridgeOver } from "./ai/bridge.js";
import * as R from "./game/rules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const mock = flag("mock");
const allAi = flag("ai");
const quiet = flag("quiet");
const games = Number(opt("games", 1));
const model = opt("model", DEFAULT_MODEL);

const bridge = bridgeDir(); // TRAITORS_BRIDGE=<dir>: subagents answer the questions, see ai/bridge.js
if (!mock && !bridge && !process.env.ANTHROPIC_API_KEY) {
  console.error("Put ANTHROPIC_API_KEY=... in a .env file in the project root, set it in this shell, or pass --mock.");
  process.exit(1);
}
if (mock) process.env.TRAITORS_MOCK = "1"; // every LLM call fails fast; the bots take over
process.env.TRAITORS_CACHE_TTL ||= "5m"; // calls come seconds apart here, so the cheaper cache write will do

const personas = {};
for (const f of await fs.readdir(path.join(__dirname, "personas"))) {
  if (f.endsWith(".md")) personas[f.replace(/\.md$/, "")] = await fs.readFile(path.join(__dirname, "personas", f), "utf8");
}
const GAMES_DIR = path.join(__dirname, "..", "data", "games");
await fs.mkdir(GAMES_DIR, { recursive: true });

async function playOne(n) {
  const config = { ...envConfig(), ...(flag("no-murders") ? { murders: false } : {}), ...(flag("hard") ? { hardMode: true } : {}) };
  // The stand-in for the human seat is the first AI name not already at the table.
  const standName = AI_NAMES[(config.players ?? R.DEFAULT_CONFIG.players) - 1] || "Isla";
  const session = GameSession.create({
    humanName: allAi ? standName : "Morgan", personas, config, model: mock ? "mock-model" : bridge ? "bridge" : model, allAi,
    ...(bridge ? { mix: null } : {}), // the model names mean nothing to the subagents
  });
  session.apiKey = mock ? "mock" : process.env.ANTHROPIC_API_KEY;
  const human = session.human;
  const stand = allAi ? new AiPlayer({
    id: human.id, persona: personas[standName.toLowerCase()] || `# ${standName}\n\nA guest.`, role: human.role,
    fellows: human.role === "traitor" ? R.traitorsOf(session.state).map((t) => t.id).filter((t) => t !== human.id) : [],
  }) : null;
  session.standIn = stand; // so the stand-in also talks in the mornings, dreams and attends the conclave

  let shown = 0;
  const flush = () => {
    for (const e of session.events.slice(shown)) {
      const line = narrateEvent(e);
      if (line && !quiet) console.log(line);
    }
    shown = session.events.length;
    if (bridge) for (const p of session.state.players) if (!p.alive) { // its agent can stop waiting
      const murdered = (session.state.murdered || []).some((m) => m.id === p.id);
      bridgeOut(p.id, murdered ? "You were murdered in the night." : `You were banished at the round table (you were ${p.role}).`);
    }
  };

  const traitors = session.state.players.filter((p) => p.role === "traitor").map((p) => p.id).join(", ");
  console.log(`\n### Game ${n}: ${human.id} is ${human.role.toUpperCase()}${allAi ? " (AI)" : " (bot)"}. Traitors: ${traitors}.`);
  const t0 = Date.now();
  while (session.state.phase !== "over") {
    await session.advance();
    flush();
    if (session.pending) {
      if (session.pending.type === "morning") await session.startMorning(); // nobody walks the castle here: let the guests talk first
      session.act(stand ? await aiAnswer(session, stand) : botAnswer(session));
      flush();
    }
  }
  flush();

  const secs = (Date.now() - t0) / 1000;
  const u = session.usage;
  const cost = mock || bridge ? 0 : estimateCost(u, model);
  const refusals = session.warnings.filter((w) => /declined/.test(w.msg)).length;
  const byKind = {};
  for (const w of session.warnings) { const k = w.msg.split(":")[0].split("/")[1]; byKind[k] = (byKind[k] || 0) + 1; }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = path.join(GAMES_DIR, `autoplay-${stamp}-g${n}`);
  await fs.writeFile(file + ".json", JSON.stringify({ ...session.toJSON(), standIn: stand ? stand.toJSON() : null }), "utf8");
  const whispers = Object.entries(session.mornings).flatMap(([day, m]) => m.chats.map((c) =>
    `Day ${day}, ${c.place}, ${c.a} and ${c.b}:\n` + c.lines.map((l) => `  ${l.speaker}: ${l.text}`).join("\n")));
  const conclaves = session.conclaves.map((c) => `Night of day ${c.day} (${c.members.join(", ")}):\n` + c.lines.map((l) => `  ${l.speaker}: ${l.text}`).join("\n"));
  await fs.writeFile(file + ".txt", [
    narrate(session.events),
    "== MORNING CONVERSATIONS ==\n" + whispers.join("\n\n"),
    "== CONCLAVES ==\n" + conclaves.join("\n\n"),
    session.warnings.map((w) => `Day ${w.day}: ${w.msg}`).join("\n"),
  ].join("\n\n"), "utf8");

  if (bridge) console.log(`\n${secs.toFixed(0)}s, ${u.calls} questions over the bridge (no API cost).`);
  else console.log(`\n${secs.toFixed(0)}s, ${u.calls} LLM calls, ${u.input} in / ${u.cacheRead} cache read / ${u.cacheWrite} cache write / ${u.output} out tokens, est. $${cost.toFixed(2)}.`);
  console.log(`${session.warnings.length} fallbacks (${refusals} refusals)${Object.keys(byKind).length ? ": " + Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(", ") : ""}.`);
  if (session.warnings.length && !mock) for (const w of session.warnings.slice(0, 5)) console.log("  " + w.msg);
  if (latencies.length) {
    // Seconds per call by kind of question (median, and the slowest tenth), this game only.
    const mine = latencies.splice(0);
    const groups = {};
    for (const l of mine) (groups[l.kind] ||= []).push(l);
    const q = (xs, f) => xs[Math.min(xs.length - 1, Math.floor(xs.length * f))];
    const row = (k, ls) => {
      const ms = ls.map((l) => l.ms).sort((a, b) => a - b);
      const out = ls.map((l) => l.output).sort((a, b) => a - b);
      return `  ${k.padEnd(14)} ${String(ls.length).padStart(4)}  median ${(q(ms, 0.5) / 1000).toFixed(1)}s  p90 ${(q(ms, 0.9) / 1000).toFixed(1)}s  median out ${q(out, 0.5)} tok`;
    };
    console.log("Call times:");
    for (const [k, ls] of Object.entries(groups).sort()) console.log(row(k, ls));
    console.log(row("all", mine));
  }
  // Survivors are told how it ended (the deciding event and the roles), not just who won.
  if (bridge) {
    const ending = session.state.log.slice(-2).join(" ");
    for (const p of session.state.players) bridgeOut(p.id, `The game is over: the ${session.state.winner} side won. ${ending}`);
  }
  console.log(`Saved ${path.relative(process.cwd(), file)}.{json,txt}`);
  const murdered = (session.state.murdered || []).some((m) => m.id === human.id);
  return { winner: session.state.winner, days: session.state.day, calls: u.calls, refusals, cost, secs, humanRole: human.role, humanOut: human.alive ? "" : murdered ? ", murdered" : ", banished" };
}

const mix = modelMix();
console.log(`Model ${mock ? "(mock)" : bridge ? `(bridge: ${bridge})` : model}${!mock && !bridge && mix.seats ? ` (${mix.seats} seats on ${mix.model})` : ""}, effort ${EFFORT}, ${games} game${games === 1 ? "" : "s"}.`);
const results = [];
for (let i = 1; i <= games; i++) results.push(await playOne(i));
bridgeOver();

if (games > 1) {
  console.log("\n### Summary");
  console.log("game  winner   days  calls  refusals  cost    human");
  results.forEach((r, i) => console.log(
    `${String(i + 1).padEnd(5)} ${r.winner.padEnd(8)} ${String(r.days).padEnd(5)} ${String(r.calls).padEnd(6)} ${String(r.refusals).padEnd(9)} $${r.cost.toFixed(2).padEnd(6)} ${r.humanRole}${r.humanOut}`,
  ));
  const tot = results.reduce((a, r) => ({ calls: a.calls + r.calls, refusals: a.refusals + r.refusals, cost: a.cost + r.cost }), { calls: 0, refusals: 0, cost: 0 });
  console.log(`loyal won ${results.filter((r) => r.winner === "loyal").length}/${games}; ${tot.refusals}/${tot.calls} calls refused; est. $${tot.cost.toFixed(2)} total.`);
}
