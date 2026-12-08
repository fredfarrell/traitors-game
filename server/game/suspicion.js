// A suspicion model computed from PUBLIC information only. Used by the
// heuristic bots (loyal ones to decide, traitor ones to predict what the
// loyal think) and later as a sanity baseline for the LLM players' ledgers.
//
// Returns { [id]: score } for living players. Higher = more suspicious.
// `self` (optional) is treated as known loyal by the caller's lights.

export function publicSuspicion(view, self = null) {
  const known = {};   // id -> "loyal" | "traitor" for revealed (banished) players
  for (const p of view.players) if (p.role) known[p.id] = p.role;
  if (self) known[self] = "loyal";

  const score = {};
  for (const p of view.players) if (p.alive) score[p.id] = 0;

  for (const m of view.missions) {
    if (!m.result || m.rejected) continue;
    const unknown = m.team.filter((id) => !known[id]);
    if (m.result === "fail") {
      const knownTraitors = m.team.filter((id) => known[id] === "traitor").length;
      const unexplained = Math.max(0, m.sabotages - knownTraitors);
      if (unknown.length) {
        const each = unexplained / unknown.length;
        for (const id of unknown) if (id in score) score[id] += each;
      }
      // approving a team that went on to fail is mildly suspicious
      for (const [voter, aye] of Object.entries(m.votes)) {
        if (aye && voter in score && !known[voter] && !m.team.includes(voter)) score[voter] += 0.15;
      }
    } else {
      // a success is weak evidence of loyalty (traitors can pass to build trust)
      for (const id of unknown) if (id in score) score[id] -= 0.25;
    }
  }
  return score;
}

// Ranked list of living players, most suspicious first; ties keep seat order.
export function ranked(score, exclude = []) {
  return Object.entries(score)
    .filter(([id]) => !exclude.includes(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

export function traitorsRemaining(view) {
  const caught = view.players.filter((p) => !p.alive && p.role === "traitor").length;
  return view.config.traitors - caught;
}
