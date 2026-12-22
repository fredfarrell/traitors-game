// Pure game rules: no I/O, no randomness except the rng passed in.
// Every function takes the state, mutates it, appends to state.log and
// returns it. The client, the AI players and the simulator all go through
// here, so this file is the single source of truth for what the game IS.
//
// Day structure (see PLAN.md):
//   morning -> proposal -> teamVote -> (mission | back to proposal)
//   -> roundTable -> banishVote -> night (-> murder) -> next day
// The game ends on missions (first side to config.missionsToWin) or, with
// rejectionsWin, when a day's third team proposal in a row is rejected, or,
// with traitorsGoneWin, when the last traitor is banished, or, with
// parityWin, when the traitors are as many as the loyal guests left.
// The murdered are always loyal, so their role is public like the banished.

export const DEFAULT_CONFIG = {
  players: 9,
  traitors: 3,
  missionsToWin: 3,
  maxRejections: 3,          // the Nth consecutive rejection ends the mission...
  rejectionsWin: true,       // ...as an outright traitor win (false: it counts as a failed mission)
  leaderApproves: true,      // the leader's own vote on their proposal is always approve
  teamSizes: { 9: 3, 8: 3, 7: 3, 6: 3, 5: 3, 4: 3, 3: 2, 2: 1 }, // two only at three guests, where three would be the whole table
  revealOnBanish: true,
  murders: true,             // at night the traitors kill one loyal guest (set false to play without)
  murderFirstNight: 1,       // ...from this night on (night N follows day N, so night 1 knows the first mission)
  murderMinGuests: 3,        // ...unless that would leave fewer than this many guests alive
  murderMinLoyal: 2,         // ...or fewer than this many loyal guests (so the limit depends on the traitors left)
  traitorsGoneWin: true,     // banishing the last traitor ends the game as a loyal win (false: play on to three missions)
  parityWin: false,          // the traitors win once they are as many as the loyal guests left (on when the player is a traitor)
  hardMode: false,           // AI guests get the strategy notes in server/ai/strategy.js
};

export const PHASES = ["morning", "proposal", "teamVote", "mission", "roundTable", "banishVote", "revote", "night", "over"];

export function newGame(ids, config = {}, rng = Math.random) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  if (ids.length !== cfg.players) throw new Error(`need ${cfg.players} player ids, got ${ids.length}`);
  const roles = shuffle(
    [...Array(cfg.traitors).fill("traitor"), ...Array(cfg.players - cfg.traitors).fill("loyal")],
    rng
  );
  const state = {
    config: cfg,
    players: ids.map((id, seat) => ({ id, seat, role: roles[seat], alive: true })),
    day: 1,
    phase: "morning",
    leader: Math.floor(rng() * ids.length), // seat index
    rejections: 0,
    proposal: null,        // { leader, team: [ids] }
    revote: null,          // { candidates: [ids], record } during a tie-break
    missions: [],          // { day, leader, team, votes, result, sabotages, cards }
    score: { loyal: 0, traitor: 0 },
    banished: [],          // { day, id, role, votes }
    murdered: [],          // { day, id } (the night after that day)
    winner: null,
    log: [],
  };
  state.log.push(`Day 1 begins. ${cfg.players} guests, ${cfg.traitors} of them traitors.`);
  return state;
}

// ---- queries --------------------------------------------------------------

export const alive = (s) => s.players.filter((p) => p.alive);
export const player = (s, id) => s.players.find((p) => p.id === id);
export const leaderOf = (s) => s.players[s.leader];
export const traitorsOf = (s) => s.players.filter((p) => p.role === "traitor");

export function teamSize(s) {
  const n = alive(s).length;
  return Math.min(n, s.config.teamSizes[n] ?? Math.max(1, Math.ceil(n / 2) - 1));
}

export function missionsPlayed(s) {
  return s.missions.filter((m) => m.result).length;
}

// ---- phase transitions ----------------------------------------------------

function expect(s, phase) {
  if (s.phase !== phase) throw new Error(`expected phase ${phase}, in ${s.phase}`);
}

function nextLeader(s) {
  do { s.leader = (s.leader + 1) % s.players.length; } while (!s.players[s.leader].alive);
}

export function endMorning(s) {
  expect(s, "morning");
  s.phase = "proposal";
  s.log.push(`The bell rings. ${leaderOf(s).id} leads the mission today.`);
  return s;
}

export function propose(s, team) {
  expect(s, "proposal");
  const size = teamSize(s);
  if (team.length !== size) throw new Error(`team must have ${size} members, got ${team.length}`);
  for (const id of team) {
    const p = player(s, id);
    if (!p || !p.alive) throw new Error(`invalid or banished team member ${id}`);
  }
  if (new Set(team).size !== team.length) throw new Error("duplicate team member");
  s.proposal = { leader: leaderOf(s).id, team: [...team] };
  s.phase = "teamVote";
  s.log.push(`${leaderOf(s).id} proposes: ${team.join(", ")}.`);
  return s;
}

// votes: { [id]: true|false } for every living player. With leaderApproves
// the leader's vote is approve whatever was passed (or if it was left out).
export function voteTeam(s, votes) {
  expect(s, "teamVote");
  if (s.config.leaderApproves) votes = { ...votes, [s.proposal.leader]: true };
  const living = alive(s);
  for (const p of living) if (typeof votes[p.id] !== "boolean") throw new Error(`missing team vote from ${p.id}`);
  const ayes = living.filter((p) => votes[p.id]).length;
  const approved = ayes > living.length / 2;
  const record = { ...votes };
  s.log.push(`Vote: ${ayes} for, ${living.length - ayes} against. ${approved ? "Approved." : "Rejected."}`);
  if (approved) {
    s.rejections = 0;
    s.missions.push({ day: s.day, leader: s.proposal.leader, team: s.proposal.team, votes: record, result: null, sabotages: 0, cards: null });
    s.phase = "mission";
  } else {
    s.rejections += 1;
    const failedByRejection = s.rejections >= s.config.maxRejections;
    s.missions.push({ day: s.day, leader: s.proposal.leader, team: s.proposal.team, votes: record, result: failedByRejection ? "rejected" : null, rejected: true, sabotages: 0, cards: null });
    if (failedByRejection && s.config.rejectionsWin) {
      s.rejections = 0;
      s.proposal = null;
      s.winner = "traitor";
      s.phase = "over";
      s.log.push(`${s.config.maxRejections} rejections in a row: the castle cannot agree a team. The traitors win.`);
    } else if (failedByRejection) {
      s.rejections = 0;
      s.score.traitor += 1;
      s.log.push(`${s.config.maxRejections} rejections in a row: the mission is lost.`);
      s.proposal = null;
      nextLeader(s);
      afterMissionResult(s);
    } else {
      s.proposal = null;
      nextLeader(s);
      s.phase = "proposal";
      s.log.push(`Leadership passes to ${leaderOf(s).id}.`);
    }
  }
  return s;
}

// cards: { [teamMemberId]: "success"|"sabotage" }. Loyal players cannot sabotage.
export function playMission(s, cards) {
  expect(s, "mission");
  const m = s.missions[s.missions.length - 1];
  let sabotages = 0;
  for (const id of m.team) {
    const card = cards[id];
    if (card !== "success" && card !== "sabotage") throw new Error(`missing mission card from ${id}`);
    if (card === "sabotage" && player(s, id).role !== "traitor") throw new Error(`${id} is loyal and cannot sabotage`);
    if (card === "sabotage") sabotages += 1;
  }
  m.sabotages = sabotages;
  m.cards = { ...cards };
  m.result = sabotages > 0 ? "fail" : "success";
  if (m.result === "fail") s.score.traitor += 1; else s.score.loyal += 1;
  s.log.push(`Mission ${m.result === "fail" ? "FAILED" : "succeeded"} (${sabotages} sabotage${sabotages === 1 ? "" : "s"}). Score ${s.score.loyal}-${s.score.traitor}.`);
  s.proposal = null;
  nextLeader(s);
  afterMissionResult(s);
  return s;
}

function afterMissionResult(s) {
  const w = s.config.missionsToWin;
  if (s.score.loyal >= w) { s.winner = "loyal"; s.phase = "over"; s.log.push("Three missions succeed. The loyal win."); return; }
  if (s.score.traitor >= w) { s.winner = "traitor"; s.phase = "over"; s.log.push("Three missions fail. The traitors win."); return; }
  s.phase = "roundTable";
}

export function endRoundTable(s) {
  expect(s, "roundTable");
  s.phase = "banishVote";
  return s;
}

// votes: { [voterId]: targetId }. Plurality is banished. A tie goes to a
// revote between the tied players, in which they do not vote; if that is
// tied too, one of them is drawn by lot.
export function banish(s, votes, rng = Math.random) {
  expect(s, "banishVote");
  const living = alive(s);
  const tally = {};
  for (const p of living) {
    const t = votes[p.id];
    const target = player(s, t);
    if (!target || !target.alive || t === p.id) throw new Error(`invalid banishment vote from ${p.id}: ${t}`);
    tally[t] = (tally[t] || 0) + 1;
  }
  const top = Math.max(...Object.values(tally));
  const leaders = Object.keys(tally).filter((id) => tally[id] === top)
    .sort((a, b) => player(s, a).seat - player(s, b).seat);
  const record = { day: s.day, votes: { ...votes }, tally, revote: null };
  if (leaders.length === 1) {
    s.banished.push(record);
    return finishBanish(s, leaders[0], record, `${leaders[0]} is banished with ${top} votes.`);
  }
  const voters = living.filter((p) => !leaders.includes(p.id));
  s.log.push(`The vote is tied between ${leaders.join(" and ")}.`);
  if (voters.length === 0) {
    s.banished.push(record);
    const out = leaders[Math.floor(rng() * leaders.length)];
    record.revote = { candidates: leaders, votes: {}, drawnByLot: true };
    return finishBanish(s, out, record, `With nobody left to break the tie, lots are drawn: ${out}.`);
  }
  s.banished.push(record);
  s.revote = { candidates: leaders, record };
  s.phase = "revote";
  s.log.push(`The accused fall silent; the rest of the table votes again between them.`);
  return s;
}

// votes: { [voterId]: candidateId } from every living player who is not a candidate.
export function revote(s, votes, rng = Math.random) {
  expect(s, "revote");
  const { candidates, record } = s.revote;
  const voters = alive(s).filter((p) => !candidates.includes(p.id));
  const tally = {};
  for (const p of voters) {
    const t = votes[p.id];
    if (!candidates.includes(t)) throw new Error(`invalid revote from ${p.id}: ${t}`);
    tally[t] = (tally[t] || 0) + 1;
  }
  const top = Math.max(...Object.values(tally));
  const leaders = candidates.filter((id) => tally[id] === top);
  record.revote = { candidates, votes: { ...votes }, tally, drawnByLot: leaders.length > 1 };
  s.revote = null;
  if (leaders.length === 1) {
    return finishBanish(s, leaders[0], record, `${leaders[0]} is banished on the revote with ${top} votes.`);
  }
  const out = leaders[Math.floor(rng() * leaders.length)];
  s.log.push(`Tied again between ${leaders.join(" and ")}. Lots are drawn.`);
  return finishBanish(s, out, record, `${out} draws the short straw and is banished.`);
}

function finishBanish(s, id, record, line) {
  const out = player(s, id);
  out.alive = false;
  record.id = out.id;
  record.role = out.role;
  s.log.push(line + (s.config.revealOnBanish ? ` They were ${out.role.toUpperCase()}.` : ""));
  if (s.leader === out.seat) nextLeader(s);
  if (s.config.traitorsGoneWin && !alive(s).some((p) => p.role === "traitor")) {
    s.winner = "loyal"; s.phase = "over";
    s.log.push("Every traitor has been banished. The loyal win.");
    return s;
  }
  s.phase = "night";
  checkParity(s);
  return s;
}

// With parityWin, the traitors win the moment they are as many as the loyal
// guests left (after a banishment or a murder): from there the table is theirs.
export function checkParity(s) {
  if (!s.config.parityWin || s.phase === "over") return false;
  const living = alive(s);
  const traitors = living.filter((p) => p.role === "traitor").length;
  if (!traitors || traitors < living.length - traitors) return false;
  s.winner = "traitor"; s.phase = "over"; s.parity = true;
  s.log.push("The traitors are now as many as the loyal guests. The traitors win.");
  return true;
}

// The human gives up: the other side wins.
export function concede(s, id) {
  if (s.phase === "over") throw new Error("the game is already over");
  const p = player(s, id);
  s.winner = p.role === "traitor" ? "loyal" : "traitor";
  s.phase = "over"; s.conceded = id;
  s.log.push(`${id} concedes. The ${s.winner === "loyal" ? "loyal win" : "traitors win"}.`);
  return s;
}

// The loyal guests the traitors may kill tonight: empty when murders are
// switched off, no traitor is left, or the castle is already too empty.
export function murderCandidates(s) {
  if (!s.config.murders || s.phase !== "night") return [];
  if (s.day < (s.config.murderFirstNight ?? 2)) return [];
  const living = alive(s);
  if (!living.some((p) => p.role === "traitor")) return [];
  if (living.length - 1 < (s.config.murderMinGuests ?? 4)) return [];
  const loyal = living.filter((p) => p.role !== "traitor").map((p) => p.id);
  if (loyal.length - 1 < (s.config.murderMinLoyal ?? 0)) return [];
  return loyal;
}

// The traitors kill one loyal guest in the night. Found at dawn, so the
// table knows the victim was loyal.
export function murder(s, id) {
  expect(s, "night");
  if (!murderCandidates(s).includes(id)) throw new Error(`${id} cannot be murdered tonight`);
  const out = player(s, id);
  out.alive = false;
  (s.murdered ||= []).push({ day: s.day, id });
  s.log.push(`In the night ${id} is murdered. They were LOYAL.`);
  if (s.leader === out.seat) nextLeader(s);
  checkParity(s);
  return s;
}

export function endNight(s) {
  expect(s, "night");
  s.day += 1;
  s.phase = "morning";
  s.log.push(`Day ${s.day} begins. ${alive(s).length} guests remain.`);
  return s;
}

// ---- public knowledge -----------------------------------------------------
// What any player (or the human's journal) may legitimately know. Roles of
// living players are stripped; roles of the banished are kept if revealed.

export function publicView(s) {
  return {
    config: s.config,
    players: s.players.map((p) => ({
      id: p.id, seat: p.seat, alive: p.alive,
      role: !p.alive && s.config.revealOnBanish ? p.role : null,
    })),
    day: s.day,
    phase: s.phase,
    leader: leaderOf(s).id,
    rejections: s.rejections,
    proposal: s.proposal,
    revote: s.revote ? { candidates: s.revote.candidates } : null,
    missions: s.missions.map((m) => ({ day: m.day, leader: m.leader, team: m.team, votes: m.votes, result: m.result, rejected: !!m.rejected, sabotages: m.result ? m.sabotages : 0 })),
    score: s.score,
    banished: s.banished,
    murdered: s.murdered || [],
    winner: s.winner,
    log: s.log,
  };
}

// ---- utils ----------------------------------------------------------------

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function seededRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
