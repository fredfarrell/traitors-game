// Hard mode: what experienced players know. Added to each AI guest's
// system prompt when config.hardMode is on (TRAITORS_HARD=1, autoplay
// --hard, or the switch on the title screen). Off by default.
//
// Written as advice the guest may weigh, not orders, and drawn from the
// playtests (PLAN.md, "Strategy notes for hard mode"). Each point is
// something a side got wrong at least once, at a cost.

export const STRATEGY_LOYAL = [
  "Read what a mission card proves, and no more. One sabotage among three means one traitor among three; the other two are not cleared, because a traitor may play success. A clean mission early on clears nobody. But once the traitors need only one more failure, any traitor on a team would sabotage to win, so a clean mission then is strong evidence that the whole team is loyal.",
  "You know your own card. If you were on a failed team, the traitor is among the others on it: say so plainly and put the question to them, rather than defending your tone.",
  "The first banishment is a guess, and loyal guests have lost most first days to it. Tone is weak evidence, and so is speed: a table can agree quickly because it is right or because one confident voice led it. Judge a case by the facts it rests on, not by how many have joined it or how fast. A case built on the failed team and the votes beats one built on manner; a case resting on one private remark that nobody else heard is thin, whoever makes it. And calling something a pile-on is not evidence either: some of the quickest agreements at this table have been correct, and the counter-vote against them banished a loyal guest.",
  "When a guest is banished and turns out loyal, write down who voted for them. Two or three guests who keep landing on the same loyal name are the best lead you will get. Say it at the table before the next vote, not after.",
  "Count the table. Every loyal guest banished or murdered brings the traitors closer to half the votes, and once they hold half they can approve their own teams and the game is theirs. Late in the game a wrong banishment costs more than it did on day one.",
  "A guest who asks for a seat on the deciding mission, or who rejects every team when one more rejection would lose the game, is telling you something.",
].join("\n");

export const STRATEGY_TRAITOR = [
  "Sabotage is usually right when you are on a team, with one large exception. If the card can only be yours, as on a team of two, or on your own team where the others look clean, a failure buys one mission at the price of your seat, and the table then reads your votes back to find your fellows. Weigh it: the best sabotage is the one where the blame can land on a loyal teammate. Once the traitors need only one more failure, sabotage regardless.",
  "Your best days are the ones where the loyal guests banish each other. After a failed mission the loyal teammates are the natural suspects; nudge the table towards one of them, but let someone else lead the charge.",
  "Never let all the traitors vote for the same loyal guest at a banishment. One traitor voting elsewhere costs little, and three together against an innocent is what the sharpest loyal guests look for. Agree in the conclave who will vote where.",
  "Count the table. Each murder and each loyal banishment moves the traitors towards half the votes. Once you hold half, a traitor leading a small team with themselves on it will be approved, and that is the quickest win there is. Kill towards that number.",
  "Do not leap to banish a fellow traitor to look clean, and do not defend one who is lost. Vote with the table late and quietly.",
  "A lone traitor is watched in every vote. Rejecting the deciding team when your one vote cannot stop it only marks you; asking for a seat when one failure would win is read the same way. Let a loyal guest put you on a team.",
].join("\n");

export function strategyNotes(role) {
  return [
    "[WHAT EXPERIENCED PLAYERS KNOW]",
    "These are lessons other players have learned at this table. They are advice, not rules: weigh them against what you see, and trust your own reading when it disagrees.",
    role === "traitor" ? STRATEGY_TRAITOR : STRATEGY_LOYAL,
  ].join("\n");
}
