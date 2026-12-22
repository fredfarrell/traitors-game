// How each side won: reads saved games and prints, per game and per winner,
// the circumstances (the win condition, the day-1 banishment, when the first
// traitor went, how often missions with a traitor on them failed, whether
// traitors voted against each other, and so on).
//
//   node scripts/game-stats.mjs                 every subagent (bridge) game in data/games
//   node scripts/game-stats.mjs --all           every finished saved game, bots included
//   node scripts/game-stats.mjs --since 2026-12-22   only games saved on or after that date
//   node scripts/game-stats.mjs a.json b.json   just these files

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const all = args.includes("--all");
const sinceAt = args.indexOf("--since");
const since = sinceAt >= 0 ? args[sinceAt + 1] : null;
const named = args.filter((a, i) => a.endsWith(".json") && i !== sinceAt + 1);

const dir = path.join(root, "data", "games");
const files = named.length ? named : (await fs.readdir(dir))
  .filter((f) => f.startsWith("autoplay-") && f.endsWith(".json")).sort()
  .filter((f) => !since || f.slice(9, 19) >= since)
  .map((f) => path.join(dir, f));

const games = [];
for (const f of files) {
  const g = JSON.parse(await fs.readFile(f, "utf8"));
  if (!all && !named.length && g.model !== "bridge") continue;
  if (!g.state?.winner) continue;
  games.push(analyse(g.state, path.basename(f)));
}
if (!games.length) { console.log("No finished games found."); process.exit(0); }

function analyse(s, file) {
  const role = Object.fromEntries(s.players.map((p) => [p.id, p.role]));
  const traitors = s.players.filter((p) => p.role === "traitor").map((p) => p.id);
  const last = s.log[s.log.length - 1] || "";
  const how = s.conceded ? "concede"
    : s.parity ? "parity"
    : /every traitor/i.test(last) ? "all traitors banished"
    : /three missions succeed/i.test(last) ? "missions passed"
    : /three missions fail/i.test(last) ? "missions failed"
    : /reject/i.test(last) ? "rejections"
    : last.slice(0, 40);
  const run = s.missions.filter((m) => m.result);
  const withTraitor = run.filter((m) => m.team.some((id) => role[id] === "traitor"));
  const clean = run.filter((m) => !m.team.some((id) => role[id] === "traitor"));
  const ban = s.banished || [];
  const firstTraitorBan = ban.find((b) => b.role === "traitor");
  // A traitor's banishment vote for a fellow traitor (bussing), and for the
  // eventually-banished guest when that guest was loyal (piling on).
  let bus = 0, traitorBanVotes = 0;
  for (const b of ban) for (const [voter, target] of Object.entries(b.votes || {})) {
    if (role[voter] !== "traitor") continue;
    traitorBanVotes++;
    if (role[target] === "traitor" && target !== voter) bus++;
  }
  // Did a failed mission name its saboteur? A failed mission whose team held
  // exactly one traitor, and which later saw that traitor banished.
  const caughtByMission = ban.filter((b) => b.role === "traitor" &&
    run.some((m) => m.result === "fail" && m.day <= b.day && m.team.includes(b.id))).length;
  const doubleSabotage = run.filter((m) => m.sabotages >= 2).length;
  const passedOnTraitor = withTraitor.filter((m) => m.result === "success").length;
  const rejected = s.missions.filter((m) => m.rejected).length;
  const day1 = ban.find((b) => b.day === 1);
  const firstTeamTraitors = run[0] ? run[0].team.filter((id) => role[id] === "traitor").length : null;
  return {
    file, winner: s.winner, how, days: s.day, score: `${s.score.loyal}-${s.score.traitor}`,
    teams3: s.config.teamSizes?.[5] === 3, hard: !!s.config.hardMode,
    day1Fail: run.find((m) => m.day === 1)?.result === "fail",
    day1Ban: day1 ? day1.role : "-", firstTeamTraitors,
    firstTraitorDay: firstTraitorBan ? firstTraitorBan.day : null,
    traitorsBanished: ban.filter((b) => b.role === "traitor").length,
    loyalBanished: ban.filter((b) => b.role === "loyal").length,
    murders: (s.murdered || []).length,
    missionsWithTraitor: withTraitor.length, passedOnTraitor,
    cleanTeams: clean.length, doubleSabotage, rejected,
    bus, traitorBanVotes, caughtByMission,
    traitorsLeft: traitors.filter((t) => s.players.find((p) => p.id === t).alive).length,
    loyalLeft: s.players.filter((p) => p.alive && p.role === "loyal").length,
  };
}

// Per game
const pad = (v, n) => String(v).padEnd(n);
console.log(`${games.length} games\n`);
console.log([pad("#", 3), pad("file", 24), pad("winner", 8), pad("how", 22), pad("score", 6), pad("days", 5),
  pad("d1 fail", 8), pad("d1 ban", 8), pad("1st T out", 10), pad("T/L ban", 8), pad("murders", 8),
  pad("T-team pass", 12), pad("bus", 4), pad("end T:L", 8)].join(""));
games.forEach((g, i) => console.log([pad(i + 1, 3), pad(g.file.slice(9, 25) + (g.teams3 ? "*" : ""), 24), pad(g.winner, 8), pad(g.how, 22),
  pad(g.score, 6), pad(g.days, 5), pad(g.day1Fail ? "yes" : "no", 8), pad(g.day1Ban, 8),
  pad(g.firstTraitorDay ? `day ${g.firstTraitorDay}` : "never", 10), pad(`${g.traitorsBanished}/${g.loyalBanished}`, 8),
  pad(g.murders, 8), pad(`${g.passedOnTraitor}/${g.missionsWithTraitor}`, 12), pad(g.bus, 4),
  pad(`${g.traitorsLeft}:${g.loyalLeft}`, 8)].join("")));
console.log("  * teams of three. T-team pass: missions with a traitor on them that still passed / all such missions.");
console.log("  bus: banishment votes a traitor cast against a fellow traitor.\n");

// By the first team out: how many traitors were on it
console.log("By traitors on the first team out:");
for (const k of [...new Set(games.map((g) => g.firstTeamTraitors))].sort()) {
  const gs = games.filter((g) => g.firstTeamTraitors === k);
  const lw = gs.filter((g) => g.winner === "loyal").length;
  console.log(`  ${k} traitor${k === 1 ? "" : "s"}: ${gs.length} games, loyal won ${lw}, traitors won ${gs.length - lw}`);
}
console.log();

// Per winner
const mean = (xs) => xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "-";
const pct = (n, d) => d ? `${Math.round((100 * n) / d)}%` : "-";
const count = (xs, f) => xs.filter(f).length;
for (const side of ["loyal", "traitor"]) {
  const gs = games.filter((g) => g.winner === side);
  console.log(`${side === "loyal" ? "LOYAL" : "TRAITOR"} WINS: ${gs.length} of ${games.length}`);
  if (!gs.length) { console.log(); continue; }
  const hows = {};
  for (const g of gs) hows[g.how] = (hows[g.how] || 0) + 1;
  console.log(`  how:                         ${Object.entries(hows).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`  day-1 mission failed:        ${pct(count(gs, (g) => g.day1Fail), gs.length)}`);
  console.log(`  day-1 banished a traitor:    ${pct(count(gs, (g) => g.day1Ban === "traitor"), gs.length)}`);
  const ft = gs.filter((g) => g.firstTraitorDay);
  console.log(`  first traitor out (day):     ${mean(ft.map((g) => g.firstTraitorDay))} (never in ${gs.length - ft.length})`);
  console.log(`  traitors / loyal banished:   ${mean(gs.map((g) => g.traitorsBanished))} / ${mean(gs.map((g) => g.loyalBanished))}`);
  const tb = gs.reduce((a, g) => a + g.traitorsBanished, 0), lb = gs.reduce((a, g) => a + g.loyalBanished, 0);
  console.log(`  banishment accuracy:         ${pct(tb, tb + lb)}`);
  console.log(`  murders:                     ${mean(gs.map((g) => g.murders))}`);
  const wt = gs.reduce((a, g) => a + g.missionsWithTraitor, 0), pt = gs.reduce((a, g) => a + g.passedOnTraitor, 0);
  console.log(`  traitor-held missions passed:${pct(pt, wt).padStart(4)} (${pt} of ${wt}: a traitor lying low)`);
  console.log(`  traitor-free teams per game: ${mean(gs.map((g) => g.cleanTeams))}`);
  console.log(`  double sabotages:            ${gs.reduce((a, g) => a + g.doubleSabotage, 0)}`);
  console.log(`  traitor caught after a fail: ${gs.reduce((a, g) => a + g.caughtByMission, 0)} of ${tb} traitor banishments`);
  const bus = gs.reduce((a, g) => a + g.bus, 0), tv = gs.reduce((a, g) => a + g.traitorBanVotes, 0);
  console.log(`  traitor votes on a traitor:  ${bus} of ${tv}`);
  console.log(`  days:                        ${mean(gs.map((g) => g.days))}`);
  console.log();
}
