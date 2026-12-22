// Balance simulator. Usage:
//   node server/game/sim.js [games=2000] [loyalBot=heuristic] [traitorBot=heuristic] [key=value ...]
// Keys: players, traitors, missionsToWin, maxRejections, rejectionsWin (0/1),
//       murders (0/1), murderFirstNight, murderMinGuests, lieLow,
//       traitorCoverApprove, seed, show (print one full game log)
// Example: node server/game/sim.js 5000 heuristic heuristic players=7 traitors=2

import { runGame } from "./engine.js";
import { BOTS } from "./bots.js";
import { seededRng, DEFAULT_CONFIG } from "./rules.js";

const NAMES = ["You", "Agnes", "Bram", "Cora", "Dougal", "Elspeth", "Fergus", "Greer", "Hamish", "Isla"];

export function simulate({ games = 2000, loyalBot = "heuristic", traitorBot = "heuristic", config = {}, options = {}, seed = 1 }) {
  const rng = seededRng(seed);
  const n = config.players ?? DEFAULT_CONFIG.players;
  const ids = NAMES.slice(0, n);
  const st = {
    games, loyalWins: 0, traitorWins: 0, days: [], traitorsCaught: [], loyalBanished: [],
    endScores: {}, rejectionFails: 0, humanBanished: 0, humanMurdered: 0, murders: [], humanTraitor: 0, allTraitorsCaughtEarly: 0, firstTeam: {}, sample: null,
  };
  for (let g = 0; g < games; g++) {
    const s = runGame({ ids, config, rng, options, playerFor: (_id, role) => BOTS[role === "traitor" ? traitorBot : loyalBot] });
    if (s.winner === "loyal") st.loyalWins++; else st.traitorWins++;
    st.days.push(s.day);
    const caught = s.banished.filter((b) => b.role === "traitor").length;
    st.traitorsCaught.push(caught);
    st.loyalBanished.push(s.banished.filter((b) => b.role === "loyal").length);
    const key = `${s.score.loyal}-${s.score.traitor}`;
    st.endScores[key] = (st.endScores[key] || 0) + 1;
    st.rejectionFails += s.missions.filter((m) => m.result === "rejected").length;
    st.murders.push(s.murdered.length);
    if (s.murdered.some((m) => m.id === s.players[0].id)) st.humanMurdered++;
    else if (!s.players[0].alive) st.humanBanished++;
    if (s.players[0].role === "traitor") st.humanTraitor++;
    if (caught === s.config.traitors && s.phase === "over" && s.winner === "loyal") st.allTraitorsCaughtEarly++;
    // Win rate by how many traitors sat on the first team to go out.
    const first = s.missions.find((m) => m.result && m.result !== "rejected");
    if (first) {
      const k = first.team.filter((id) => s.players.find((p) => p.id === id).role === "traitor").length;
      const b = (st.firstTeam[k] ||= { games: 0, loyalWins: 0 });
      b.games++; if (s.winner === "loyal") b.loyalWins++;
    }
    if (!st.sample) st.sample = s.log;
  }
  return st;
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const hist = (a) => {
  const h = {};
  for (const v of a) h[v] = (h[v] || 0) + 1;
  return Object.keys(h).sort((x, y) => x - y).map((k) => `${k}:${(100 * h[k] / a.length).toFixed(0)}%`).join("  ");
};

export function report(st, label) {
  const pct = (x) => `${(100 * x / st.games).toFixed(1)}%`;
  console.log(`\n== ${label} (${st.games} games) ==`);
  console.log(`loyal win ${pct(st.loyalWins)}   traitor win ${pct(st.traitorWins)}`);
  console.log(`days: mean ${mean(st.days).toFixed(2)}   ${hist(st.days)}`);
  console.log(`traitors caught by end: mean ${mean(st.traitorsCaught).toFixed(2)}   ${hist(st.traitorsCaught)}`);
  console.log(`loyal banished by end:  mean ${mean(st.loyalBanished).toFixed(2)}   ${hist(st.loyalBanished)}`);
  console.log(`missions ended by 3 rejections: ${(st.rejectionFails / st.games).toFixed(2)} per game`);
  console.log(`murders: mean ${mean(st.murders).toFixed(2)}   ${hist(st.murders)}`);
  console.log(`human (seat 0) out before the end: banished ${pct(st.humanBanished)}, murdered ${pct(st.humanMurdered)}`);
  const scores = Object.entries(st.endScores).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${pct(v)}`).join("  ");
  console.log(`final scores: ${scores}`);
  const ft = Object.entries(st.firstTeam).sort((a, b) => a[0] - b[0])
    .map(([k, b]) => `${k} traitor${k === "1" ? "" : "s"}: ${pct(b.games)} of games, loyal win ${(100 * b.loyalWins / b.games).toFixed(1)}%`);
  console.log(`first team out: ${ft.join("   ")}`);
}

// ---- CLI ------------------------------------------------------------------
if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("server/game/sim.js")) {
  const args = process.argv.slice(2);
  const games = Number(args[0] || 2000);
  const loyalBot = args[1] || "heuristic";
  const traitorBot = args[2] || "heuristic";
  const config = {};
  const options = {};
  let seed = 1, show = false;
  for (const kv of args.slice(3)) {
    const [k, v] = kv.split("=");
    if (k === "seed") seed = Number(v);
    else if (k === "show") show = true;
    else if (["lieLow", "traitorCoverApprove"].includes(k)) options[k] = Number(v);
    else if (/^team\d+$/.test(k)) {
      // team8=2 overrides the team size when 8 players remain
      config.teamSizes = { ...(config.teamSizes || DEFAULT_CONFIG.teamSizes), [k.slice(4)]: Number(v) };
    } else if (["murders", "rejectionsWin", "parityWin"].includes(k)) config[k] = !/^(0|false|off|no)$/i.test(v);
    else config[k] = Number(v);
  }
  const st = simulate({ games, loyalBot, traitorBot, config, options, seed });
  const label = { ...config, ...options };
  if (config.teamSizes) label.teamSizes = Object.entries(config.teamSizes).map(([n, s]) => `${n}:${s}`).join(",");
  report(st, `${loyalBot} loyal vs ${traitorBot} traitors ${JSON.stringify(label)}`);
  if (show) { console.log("\n--- sample game ---"); console.log(st.sample.join("\n")); }
}
