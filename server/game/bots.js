// Scripted bots for balance testing. No LLM. Each bot answers the same
// questions the AI players will later be asked, from the same public view
// plus its own role (and, for traitors, the other traitors' identities).
//
// A bot is { propose(ctx), voteTeam(ctx), missionCard(ctx), banishVote(ctx) }
// where ctx = { view, me, role, traitors (ids, traitors only), rng, size, team, options }.

import { publicSuspicion, ranked, traitorsRemaining } from "./suspicion.js";

const livingOthers = (ctx) => ctx.view.players.filter((p) => p.alive && p.id !== ctx.me).map((p) => p.id);
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const seatOf = (view, id) => view.players.find((p) => p.id === id).seat;

function sample(arr, n, rng) {
  const a = [...arr];
  const out = [];
  while (out.length < n && a.length) out.push(a.splice(Math.floor(rng() * a.length), 1)[0]);
  return out;
}

// Least suspicious others first, ties broken by rng so random-looking teams
// are random rather than always the lowest seats.
function trustedOrder(ctx, score) {
  const others = livingOthers(ctx);
  return [...others].sort((a, b) => score[a] - score[b] || ctx.rng() - 0.5);
}

// ---- random: does whatever ------------------------------------------------

// ctx.candidates is set during a tie-break revote: the vote must be one of them.
const pool = (ctx) => ctx.candidates || livingOthers(ctx);

export const randomBot = {
  propose: (ctx) => [ctx.me, ...sample(livingOthers(ctx), ctx.size - 1, ctx.rng)],
  voteTeam: (ctx) => ctx.rng() < 0.5,
  missionCard: (ctx) => (ctx.role === "traitor" && ctx.rng() < 0.5 ? "sabotage" : "success"),
  banishVote: (ctx) => pick(pool(ctx), ctx.rng),
  murder: (ctx) => pick(ctx.candidates, ctx.rng),
};

// ---- heuristic: plays the public record ---------------------------------

export const heuristicBot = {
  propose(ctx) {
    const score = publicSuspicion(ctx.view, ctx.me);
    if (ctx.role === "traitor") {
      // Me plus the most trusted loyal players: a team that looks clean.
      // Fellow traitors only fill in if there are no loyal players left.
      const order = trustedOrder(ctx, score);
      const loyal = order.filter((id) => !ctx.traitors.includes(id));
      const fill = [...loyal, ...order.filter((id) => ctx.traitors.includes(id))];
      return [ctx.me, ...fill.slice(0, ctx.size - 1)];
    }
    return [ctx.me, ...trustedOrder(ctx, score).slice(0, ctx.size - 1)];
  },

  voteTeam(ctx) {
    const { view, team } = ctx;
    const forced = view.rejections === view.config.maxRejections - 1;
    if (ctx.role === "traitor") {
      const hasTraitor = team.some((id) => ctx.traitors.includes(id) || id === ctx.me);
      if (hasTraitor) return true;
      // No traitor aboard: reject, but not always, so the vote record stays murky.
      return forced ? false : ctx.rng() < (ctx.options.traitorCoverApprove ?? 0.25);
    }
    if (forced) return true; // a third rejection hands the traitors a point
    const score = publicSuspicion(view, ctx.me);
    const r = traitorsRemaining(view);
    const order = ranked(score, [ctx.me]);
    const threshold = order.length > r ? score[order[r - 1]] : Infinity;
    const suspect = (id) => id !== ctx.me && score[id] > 0 && score[id] >= threshold;
    return !team.some(suspect);
  },

  missionCard(ctx) {
    if (ctx.role !== "traitor") return "success";
    const { view, team } = ctx;
    // Coordinate: only the first traitor in seat order on the team sabotages.
    const traitorsOnTeam = team.filter((id) => id === ctx.me || ctx.traitors.includes(id));
    if (traitorsOnTeam[0] !== ctx.me) return "success";
    // Occasionally lie low on an early mission to build trust.
    const lieLow = ctx.options.lieLow ?? 0;
    if (view.score.loyal < view.config.missionsToWin - 1 && ctx.rng() < lieLow) return "success";
    return "sabotage";
  },

  banishVote(ctx) {
    const { view } = ctx;
    const score = publicSuspicion(view, ctx.me);
    // Ties among genuine suspects are broken by a shared convention: the
    // seat furthest round the table from today's leader. A stand-in for the
    // table talking itself into one target, and fair to every seat over a
    // game. With no evidence at all (nobody above zero) the vote is a guess.
    const n = view.players.length;
    const leaderSeat = seatOf(view, view.leader);
    const fromLeader = (id) => (seatOf(view, id) - leaderSeat + n) % n;
    const choose = (pool) => {
      const top = Math.max(...pool.map((id) => score[id]));
      const tied = pool.filter((id) => score[id] === top);
      if (top <= 0) return pick(tied, ctx.rng);
      return tied.sort((a, b) => fromLeader(b) - fromLeader(a))[0];
    };
    if (ctx.role === "traitor") {
      // Pile onto the most suspected loyal player (or anyone, if none are left).
      const loyal = pool(ctx).filter((id) => !ctx.traitors.includes(id));
      return choose(loyal.length ? loyal : pool(ctx));
    }
    return choose(pool(ctx));
  },

  // Kill the loyal guest the table trusts most: the one a safe team would
  // be built around. ctx.candidates are the living loyal guests.
  murder(ctx) {
    const score = publicSuspicion(ctx.view, null);
    const low = Math.min(...ctx.candidates.map((id) => score[id]));
    return pick(ctx.candidates.filter((id) => score[id] === low), ctx.rng);
  },
};

export const BOTS = { random: randomBot, heuristic: heuristicBot };
