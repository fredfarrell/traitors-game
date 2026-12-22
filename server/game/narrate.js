// Turns the public event log into prose. The same text is what the AI
// players read as "the record" and what the human's journal shows, so
// everyone reasons from exactly the same facts.

const list = (ids) => (ids.length ? ids.join(", ") : "nobody");

export function narrateEvent(e) {
  switch (e.type) {
    case "day": return `Day ${e.day}. ${e.alive.length} guests remain: ${list(e.alive)}.` + (e.leader ? ` ${e.leader} will lead today's mission (team of ${e.size}).` : "");
    case "leader": return `The bell rings. ${e.leader} takes the lead (team of ${e.size}).`;
    case "propose": return `${e.leader} proposes ${list(e.team)}.` + (e.reason ? ` "${e.reason}"` : "");
    case "teamVote": {
      const ayes = e.order.filter((id) => e.votes[id]);
      const nays = e.order.filter((id) => !e.votes[id]);
      const remarks = e.order.filter((id) => e.remarks[id]).map((id) => `${id}: "${e.remarks[id]}"`);
      return `Team vote. For: ${list(ayes)}. Against: ${list(nays)}. ${e.approved ? "Approved." : "Rejected."}`
        + (remarks.length ? "\n  " + remarks.join("\n  ") : "")
        + (e.thirdRejection ? (e.forfeit === "fail"
          ? "\nThree rejections in a row: the mission is forfeit and counts as a failure."
          : "\nThree rejections in a row: the castle cannot agree a team. The traitors win.") : "");
    }
    case "mission":
      return e.result === "fail"
        ? `The mission FAILS: ${e.sabotages} sabotage card${e.sabotages === 1 ? "" : "s"} among ${list(e.team)}. Score: loyal ${e.score.loyal}, traitors ${e.score.traitor}.`
        : `The mission succeeds: every card from ${list(e.team)} was success. Score: loyal ${e.score.loyal}, traitors ${e.score.traitor}.`;
    case "roundTable": return "The round table begins.";
    case "statement": return `${e.id}: "${e.text}"`;
    case "banishVote": {
      const lines = e.order.map((id) => `${id} votes ${e.votes[id]}` + (e.reasons[id] ? `: "${e.reasons[id]}"` : ""));
      return "Banishment votes:\n  " + lines.join("\n  ");
    }
    case "tie": return `The vote is tied between ${list(e.candidates)}. The accused fall silent and the rest vote again.`;
    case "revote": {
      const lines = e.order.map((id) => `${id} votes ${e.votes[id]}`);
      return "Revote:\n  " + lines.join("\n  ") + (e.drawnByLot ? "\nStill tied. Lots are drawn." : "");
    }
    case "banished": return `${e.id} is banished${e.byLot ? " by lot" : ` with ${e.count} votes`}. ${e.id} was ${e.role.toUpperCase()}.`;
    case "night": return "Night falls. The guests retire to their chambers.";
    case "murder": return `At dawn ${e.id} is found dead, murdered in the night by the traitors. ${e.id} was LOYAL.`;
    case "over": {
      const roles = Object.entries(e.roles).map(([id, r]) => `${id} (${r})`).join(", ");
      return `The game is over. ${e.conceded ? `${e.conceded} concedes. ` : e.allBanished ? "Every traitor has been banished. " : e.parity ? "The traitors are as many as the loyal guests left. " : ""}${e.winner === "loyal" ? "The loyal win." : "The traitors win."} Roles: ${roles}.`;
    }
    default: return "";
  }
}

export function narrate(events) {
  const out = [];
  for (const e of events) {
    const line = narrateEvent(e);
    if (!line) continue;
    out.push(e.type === "day" ? `\n== ${line}` : line);
  }
  return out.join("\n").trim();
}
