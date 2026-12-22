// Drives one game from start to finish by asking "players" for decisions.
// A player here is anything with the bot interface (bots.js now, LLM-backed
// agents later; the human's client will answer the same questions through
// the API). Fully synchronous for the simulator; the server version will
// await the same calls.

import * as R from "./rules.js";

export function runGame({ ids, config, rng, playerFor, options = {}, onLog }) {
  const s = R.newGame(ids, config, rng);
  const traitorIds = R.traitorsOf(s).map((p) => p.id);
  const ctxFor = (id, extra = {}) => {
    const p = R.player(s, id);
    return {
      view: R.publicView(s), me: id, role: p.role, rng, options,
      traitors: p.role === "traitor" ? traitorIds.filter((t) => t !== id) : [],
      ...extra,
    };
  };
  // playerFor(id, role) -> bot. The role is passed so the caller can pick a
  // different strategy per side without peeking into the state.
  const botOf = (id) => playerFor(id, R.player(s, id).role);

  let guard = 0;
  while (s.phase !== "over") {
    if (++guard > 500) throw new Error("game did not terminate");
    switch (s.phase) {
      case "morning": R.endMorning(s); break;
      case "proposal": {
        const leader = R.leaderOf(s).id;
        R.propose(s, botOf(leader).propose(ctxFor(leader, { size: R.teamSize(s) })));
        break;
      }
      case "teamVote": {
        const votes = {};
        for (const p of R.alive(s)) votes[p.id] = botOf(p.id).voteTeam(ctxFor(p.id, { team: s.proposal.team }));
        R.voteTeam(s, votes);
        break;
      }
      case "mission": {
        const m = s.missions[s.missions.length - 1];
        const cards = {};
        for (const id of m.team) cards[id] = botOf(id).missionCard(ctxFor(id, { team: m.team }));
        R.playMission(s, cards);
        break;
      }
      case "roundTable": R.endRoundTable(s); break;
      case "banishVote": {
        const votes = {};
        for (const p of R.alive(s)) votes[p.id] = botOf(p.id).banishVote(ctxFor(p.id));
        R.banish(s, votes, rng);
        break;
      }
      case "revote": {
        const { candidates } = s.revote;
        const votes = {};
        for (const p of R.alive(s)) {
          if (candidates.includes(p.id)) continue;
          votes[p.id] = botOf(p.id).banishVote(ctxFor(p.id, { candidates }));
        }
        R.revote(s, votes, rng);
        break;
      }
      case "night": {
        const candidates = R.murderCandidates(s);
        if (candidates.length) {
          const killer = R.alive(s).find((p) => p.role === "traitor").id;
          R.murder(s, botOf(killer).murder(ctxFor(killer, { candidates })));
        }
        if (s.phase === "night") R.endNight(s); // a murder can end it (parityWin)
        break;
      }
    }
    if (onLog) onLog(s);
  }
  return s;
}
