// Prompt builders for the AI players. The system prompt is stable for a
// whole game (persona, role, rules) so it caches; the record and notebook
// go in the user turn and change every call.
//
// Caching notes, learned the expensive way: the answer schema is part of
// the cached prefix, so every question uses the same ANSWER schema (no
// per-call name enums), and the record is sent one block per day so the
// finished days can be cached too.

import { narrate } from "../game/narrate.js";
import { cacheControl } from "./llm.js";
import { strategyNotes } from "./strategy.js";

// The ways the game ends other than on missions, as one sentence.
function otherEnds(cfg) {
  const ends = [
    cfg.rejectionsWin && `${cfg.maxRejections} rejected proposals in a row, which is a traitor win`,
    cfg.traitorsGoneWin && "the banishment of the last traitor, which is a loyal win",
    cfg.parityWin && "the traitors becoming as many as the loyal guests left (after a banishment or a murder), which is a traitor win",
  ].filter(Boolean);
  if (!ends.length) return "Nothing else ends the game.";
  return `The only other ${ends.length > 1 ? "ways the game ends are" : "way the game ends is"} ${ends.join(", and ")}.`;
}

export function rulesSummary(cfg) {
  return [
    `There are ${cfg.players} guests. ${cfg.traitors} of them are traitors, secretly working together; the rest are loyal and do not know who is who.`,
    `Each day: a rotating leader proposes a mission team; everyone votes approve or reject at the same time, and the votes are then read out in seat order with their remarks. ${cfg.leaderApproves ? "The leader's own vote is always approve. " : ""}A rejected proposal passes the lead to the next guest. ${cfg.rejectionsWin ? `If ${cfg.maxRejections} proposals in a row are rejected, the castle has failed to agree and the traitors win the game outright.` : `${cfg.maxRejections} rejections in a row forfeit the mission (it counts as a failure).`}`,
    "An approved team plays cards in secret: loyal players must play SUCCESS; a traitor may play SUCCESS or SABOTAGE. A single sabotage fails the mission. The number of sabotage cards is revealed, not who played them. So a clean mission shows only that no traitor on it chose to sabotage, not that nobody on it is a traitor; and each guest knows their own card, which nobody else can check.",
    `First side to ${cfg.missionsToWin} mission results wins: ${cfg.missionsToWin} successes for the loyal, ${cfg.missionsToWin} failures for the traitors. ${otherEnds(cfg)}`,
    "After every mission, the round table: each guest speaks once in turn, then everyone votes to banish one guest. The votes are cast at the same time, so nobody sees another's vote before casting their own; they are read out afterwards in seat order with their reasons. Most votes is banished and their true role is revealed to all. A tie goes to a revote between the tied guests (who do not vote); a second tie is settled by lot.",
    "One guest is banished every day without exception. There is no way to banish nobody and no abstaining: 'nothing worth a banishment tonight' is not a position, because someone will still go, chosen by whoever did think about it.",
    `${cfg.traitorsGoneWin ? "Banishing a loyal guest does not end the game" : "Banishment does not end the game"}. A banished guest is simply gone. Team sizes shrink as guests leave.`,
    "Each morning guests talk in pairs about the castle. Those talks are meant to be private, but voices carry in an old house: a guest passing by may catch a line, and anything said can be repeated at the table. Each night every guest reflects alone on the day, and the traitors meet in secret to plan; that meeting alone is truly safe from other ears.",
    ...(cfg.murders ? [murderRule(cfg)] : []),
  ].join("\n");
}

function murderRule(cfg) {
  const first = cfg.murderFirstNight ?? 2;
  const from = first <= 1 ? "Each night" : first === 2 ? "Each night from the second on" : `Each night from night ${first} on`;
  return `${from}, the traitors murder one loyal guest, who is found at dawn and plays no further part. Each traitor names a victim; the most named dies, and a tie is settled by lot. The murdered are always loyal, and everyone knows it. There is no murder once it would leave fewer than ${cfg.murderMinGuests ?? 4} guests${cfg.murderMinLoyal ? ` or fewer than ${cfg.murderMinLoyal === 2 ? "two" : cfg.murderMinLoyal} loyal guests (so with one traitor left, a murder can bring four guests down to three)` : ""}, or when no traitor is left to do it.`;
}

// Said once at the top of each side's tactics: what follows is advice.
const ADVICE = "What follows is advice on how your side tends to win, not rules (the rules are under THE GAME). Weigh it against what you see, and set any of it aside when you judge you know better: the decisions are yours.";

const tacticsLoyal = (cfg) => [
  `You are LOYAL. You win when three missions succeed${cfg.traitorsGoneWin ? ", or the moment the last traitor is banished" : ""}. You cannot sabotage.${cfg.parityWin ? " You lose the moment the traitors are as many as the loyal guests left, so every loyal guest banished or murdered brings that closer." : ""}`,
  ADVICE,
  "The record is usually a better guide than charm: who was on failed missions, who approved them, who voted to keep suspects in.",
  "A guest who was on a failed mission has something to explain.",
  "The team vote is yours to use. Rejecting a proposal is an ordinary move, not a tell: voting against a team you would not have picked yourself, and saying why, is fair play."
    + (cfg.rejectionsWin ? ` But count the rejections: the ${cfg.maxRejections}rd in a row hands the traitors the whole game.` : " Only the third rejection in a row costs anything."),
  "Silence tends to help the traitors, so say what you think at the table. The guest the evidence points at is a better banishment than the one who annoyed you.",
  ...(cfg.murders ? ["A murder is evidence too. The traitors chose that guest: it can pay to ask whom the victim suspected, whom the victim was trusted beside, and who is safer for the silence."] : []),
  "You may make deals and share suspicions privately, and you may be lied to.",
].join("\n");

const tacticsTraitor = (fellows, cfg) => [
  `You are a TRAITOR. Your fellow traitors are ${fellows.join(" and ")}; they know you are a traitor too. Everyone else is loyal.`,
  `You win when three missions fail${cfg.rejectionsWin ? `, or the moment ${cfg.maxRejections} proposals in a row are rejected` : ""}${cfg.parityWin ? ", or the moment the traitors are as many as the loyal guests left" : ""}. You lose if three missions succeed${cfg.traitorsGoneWin ? " or every traitor is banished" : ""}. ${cfg.rejectionsWin ? "Failed missions and a deadlocked table are the only things that win" : "Failed missions are the only thing that wins"}${cfg.parityWin ? " (or numbers at the table)" : ""}; staying alive matters only because it keeps you able to bring them about.`,
  ADVICE,
  "The loyal need just three successes, so every mission you let pass is a third of the game given away, and seats are scarce: once a few guests have walked clean the table sends them again and you may never be picked a second time. So when you are on a team, sabotage is usually right, and playing success to bank trust usually costs more than it earns, because the trust is rarely spent before the game is over. The case for holding back is strongest when the card can only be yours, as on a team of two, and the traitors still have time; that is a judgement for you to make.",
  "Blame is often a price worth paying. A failed mission still counts if you are banished for it that evening, and your fellows play on. Think about where the blame will land so that you have your story ready. Once the loyal have two successes, a failure is worth almost any cost.",
  "Traitors on teams is how missions fail. As leader, a team with exactly one traitor on it that looks clean is the classic proposal. Voting against teams with no traitor on them helps, when you have a reason you can say aloud; but your fellows are reading the same team, and if the traitors all vote the same way, above all early on when there is little else on the record, that shared vote may be all the table needs."
    + (cfg.rejectionsWin ? ` Rejections are a weapon: ${cfg.maxRejections} in a row and you win on the spot, so when two proposals have already fallen, rejecting the third wins the game if enough of the table joins you.` : " Three rejections in a row are a failed mission."),
  "Revealing or hinting at who the traitors are almost never helps you; calm denial usually does. Defending a fellow traitor too hard can sink you with them.",
  "The conclave at night is the only safe place to speak as a traitor. Anywhere else in the castle, even alone with a fellow traitor, it is safest to talk exactly as a loyal guest would: a plan or a shared secret overheard by a third guest behind the door can give you both away.",
  "Suspicion steered onto loyal guests who already look suspicious tends to stick. Voting with the majority at the round table, when it costs you nothing, keeps you quiet in the record.",
  "Voting as a block with your fellow traitors against the rest of the table is the easiest tell there is.",
  ...(cfg.murders ? ["The murder is your sharpest tool. The guest the table would build a safe team around, or the one reading the record best, is usually the best victim. Loyal guests who are already suspected are your cover. The table will ask who gained, so killing the one guest who was accusing you alone points straight back at you."] : []),
  "You may lie freely in private conversations and at the table. Simple lies, consistent with the record, last longest.",
].join("\n");

const STYLE = [
  "Speak as a real person at a table: first person, plain speech, no narration, no stage directions, no quotation marks, no lists, no markdown.",
  "Refer to guests by their first names. Keep spoken replies to one to three sentences unless you are making a case at the round table, where up to five is fine.",
  "Never mention being an AI, a model, a prompt, a notebook, or JSON. Never speak in the third person about yourself.",
  "Notes you keep in your notebook are for you alone and will not be shown to anyone; your spoken words will be heard by whoever you are speaking to.",
].join("\n");

const ANSWER_FORMAT = [
  "Every question is answered with the same form. Fill in only the fields the question asks for and leave the rest empty (an empty string, an empty list, or false).",
  "team: the names you propose for a mission. approve: your team vote. card: success or sabotage. statement: what you say at the round table. target: the guest you vote to banish (or, for a traitor asked at night, to murder). reason: what you say aloud with a proposal or a banishment vote. remark: a short public remark with a team vote. reply: your side of a private conversation. note: a note for your notebook, one line unless the question asks for more. suspicion: your updated suspicion of each other living guest, 0 (surely loyal) to 10 (surely a traitor).",
].join("\n");

export function systemPrompt({ persona, name, role, fellows, humanName, config, castle }) {
  return [
    `You are ${name}, a guest at ${castle}, playing a game of hidden traitors with the other guests. ${humanName ? `One of the guests, ${humanName}, is a human player; the others are played by other AIs.` : "The other guests are played by other AIs."} Treat everyone as a real player and never mention this.`,
    "",
    "[THE GAME]",
    rulesSummary(config),
    "",
    "[YOUR SIDE]",
    role === "traitor" ? tacticsTraitor(fellows, config) : tacticsLoyal(config),
    ...(role === "traitor" && config.murders && humanName && fellows.includes(humanName)
      ? [`While ${humanName} lives, ${humanName} has the final say on each night's murder: the rest of you advise, and ${humanName}'s choice stands.`] : []),
    "",
    ...(config.hardMode ? [strategyNotes(role), ""] : []),
    "[YOUR CHARACTER]",
    "This is who you are and how you tend to play: your temperament and habits, not rules. When the game asks for something your habits would avoid (leading a mission, speaking first, playing a card), do what you judge best, in your own way.",
    persona.trim(),
    "",
    "[STYLE]",
    STYLE,
    "",
    "[ANSWERS]",
    ANSWER_FORMAT,
  ].join("\n");
}

export function notebookText(notebook, names) {
  const lines = [];
  const sus = names.map((n) => `${n} ${notebook.suspicion[n] ?? 5}`);
  lines.push("Suspicion (0 = surely loyal, 10 = surely a traitor): " + sus.join(", "));
  if (notebook.notes.length) {
    lines.push("Notes to self:");
    for (const n of notebook.notes.slice(-12)) lines.push("  - " + n);
  }
  if (notebook.dreams?.length) {
    lines.push("Night reflections:");
    for (const d of notebook.dreams.slice(-2)) lines.push(`  Night of day ${d.day}: ${d.text}`);
  }
  if (notebook.conclave?.lines?.length) {
    lines.push(`The conclave, night of day ${notebook.conclave.day} (only the traitors were there):`);
    for (const l of notebook.conclave.lines) lines.push(`  ${l.speaker}: ${l.text}`);
  }
  const chats = Object.entries(notebook.chats).filter(([, t]) => t.length);
  if (chats.length) {
    lines.push("Private conversations (most recent lines):");
    for (const [other, turns] of chats) {
      lines.push(`  With ${other}:`);
      for (const t of turns.slice(-10)) lines.push(`    ${t.day ? `(day ${t.day}) ` : ""}${t.speaker}: ${t.text}`);
    }
  }
  return lines.join("\n");
}

// The record as content blocks: one per finished day (stable, cacheable)
// and one for the current day. Returns { days: [text...], today: text }.
export function recordBlocks(events) {
  const days = [];
  let cur = [];
  for (const e of events) {
    if (e.type === "day" && cur.length) { days.push(cur); cur = []; }
    cur.push(e);
  }
  const finished = days.map((d) => narrate(d));
  const today = narrate(cur);
  return { days: finished, today };
}

// The final user turn, as content blocks. The last finished day carries a
// cache breakpoint so every call a guest makes in one day shares a prefix.
export function contextBlocks({ events, notebook, names, me, question }) {
  const others = names.filter((n) => n !== me);
  const { days, today } = recordBlocks(events);
  const blocks = [];
  if (days.length) {
    blocks.push({ type: "text", text: "[THE RECORD SO FAR, as everyone saw it]\n" + days.join("\n") });
    blocks[0].cache_control = cacheControl();
  }
  blocks.push({
    type: "text",
    text: [
      days.length ? today : "[THE RECORD SO FAR, as everyone saw it]\n" + (today || "(nothing has happened yet)"),
      "",
      "[YOUR PRIVATE NOTEBOOK]",
      notebookText(notebook, others),
      "",
      question,
    ].join("\n"),
  });
  return blocks;
}

// Kept for scripts that print a prompt as plain text.
export function contextBlock(args) {
  return contextBlocks({ ...args, question: "" }).map((b) => b.text).join("\n").trimEnd();
}

// ---- the one answer schema -----------------------------------------------

const str = { type: "string" };
export const ANSWER = {
  type: "object",
  properties: {
    team: { type: "array", items: str, description: "Names for a mission team, or empty." },
    approve: { type: "boolean", description: "Team vote; false when not asked." },
    card: { ...str, description: "success, sabotage, or empty." },
    statement: { ...str, description: "What you say at the round table, or empty." },
    target: { ...str, description: "The guest you vote to banish (or, at night, to murder), or empty." },
    reason: { ...str, description: "What you say aloud with a proposal or banishment vote, or empty." },
    remark: { ...str, description: "A short public remark with a team vote, or empty." },
    reply: { ...str, description: "Your side of a private conversation, or empty." },
    note: { ...str, description: "A note for your notebook (one line unless the question asks for more), or empty." },
    suspicion: {
      type: "array",
      description: "Updated suspicion of other living guests, 0 to 10, or empty.",
      items: { type: "object", properties: { name: str, score: { type: "integer" } }, required: ["name", "score"], additionalProperties: false },
    },
  },
  required: ["team", "approve", "card", "statement", "target", "reason", "remark", "reply", "note", "suspicion"],
  additionalProperties: false,
};

// ---- questions ------------------------------------------------------------

export const QUESTIONS = {
  propose: ({ size, candidates }) =>
    `[NOW] You are today's leader. Choose a mission team of exactly ${size} from the living guests (you may include yourself): ${candidates.join(", ")}. Answer with team, reason (the one or two sentences you say to the table when you announce it) and, if you like, a note.`,

  teamVote: ({ leader, team, rejections, maxRejections, rejectionsWin }) =>
    `[NOW] ${leader} has proposed the team: ${team.join(", ")}. Proposals rejected so far today: ${rejections}`
    + (rejections >= maxRejections - 1
      ? (rejectionsWin ? " (one more rejection and the traitors win the game)" : " (one more rejection forfeits the mission as a failure)")
      : ` (the ${maxRejections}rd rejection in a row would ${rejectionsWin ? "hand the traitors the game" : "forfeit the mission"})`)
    + ". Do you approve this team? Answer with approve and a short remark (or an empty remark if you have nothing to add).",

  missionCard: ({ team, fellows = [], first }) =>
    `[NOW] You are on the mission with ${team.join(", ")}. Play your card in secret.`
    + (fellows.length
      ? ` ${fellows.join(" and ")} ${fellows.length === 1 ? "is a fellow traitor" : "are fellow traitors"}, and you cannot confer now. One sabotage card fails the mission as surely as two, but two tell the table that two traitors were on it. Unless the conclave agreed otherwise, the usual understanding is that the traitor named first in the team sabotages and the other plays success: that is ${fellows.includes(first) ? first : "you"}. It is your call.`
      : "")
    + " Answer with card (success or sabotage) and, if you like, a note about why.",

  statement: ({ names, spoken }) =>
    `[NOW] The round table. ${spoken.length ? `So far ${spoken.join(", ")} ha${spoken.length === 1 ? "s" : "ve"} spoken (see the record).` : "You speak first."} It is your turn. Someone will be banished tonight whatever is said, so say whom it should be and why, or whom you defend. Answer with statement (one to five sentences), a note if anything is worth keeping, and suspicion for each of: ${names.join(", ")}.`,

  banishVote: ({ candidates, revote }) =>
    (revote
      ? `[NOW] The vote was tied. You must now vote to banish one of the tied guests: ${candidates.join(" or ")}.`
      : `[NOW] Everyone has spoken. Vote to banish one guest: ${candidates.join(", ")}.`)
    + " Answer with target, reason (one short public sentence) and, if anything is worth remembering, a note.",

  chat: ({ other, place, opening = false, last = false, names = [] }) =>
    `[NOW] You are talking with ${other} in the ${place}. Nobody else is in sight, but you cannot be sure nobody is in earshot.`
    + (opening ? ` You have just found ${other} alone; open the conversation with whatever you most want to find out, test or plant.` : "")
    + ` Answer with reply: what you say${opening ? "" : " back"}, in character, in one to three sentences.`
    + (last ? ` This will be your last line before you part, so also answer with a note (one line on what you learned or want to remember, or empty) and suspicion for each of: ${names.join(", ")}.` : ""),

  reflect: ({ other, names }) =>
    `[NOW] Your private conversation with ${other} has just ended. What, if anything, did you learn? Answer with a note (one line, or empty if nothing worth keeping) and suspicion for each of: ${names.join(", ")}.`,

  dream: ({ names, traitor }) =>
    `[NOW] Night. You are alone in your chamber with the day behind you. Go back over the record and your notebook slowly, like a detective: where do words and votes disagree? Who gained from each proposal, each vote, each failure? Which of your theories survive the facts, and which were only a feeling? For each remaining guest, what would you need to see tomorrow to be sure either way?`
    + (traitor ? " Then look at yourself from the outside: what in the record points at you or your fellows, and what story covers it tomorrow?" : "")
    + ` Answer with note (your conclusions in up to six plain sentences, written for yourself to read tomorrow) and suspicion for each of: ${names.join(", ")}.`,

  conclave: ({ fellows, absent = [], last = false, murder = [], noMurder = false, over = false, decider = null }) => over
    ? `[NOW] The conclave is over: the candle is out and you have all slipped back down the turret stair. Say nothing more (leave reply empty). Answer with a note holding the plan as you understand it from what was said, in one or two lines.`
    : `[NOW] The conclave. It is night and you are meeting your fellow traitor${fellows.length === 1 ? "" : "s"} ${fellows.join(" and ")} in secret.`
    + (absent.length ? ` ${absent.join(" and ")} could not slip away tonight.` : "")
    + " Nobody else can hear and nobody will ever know. Speak plainly to each other: how the day went, who is closest to catching you, whom to steer the table towards tomorrow, who should be on teams and who sabotages, and what each of you will say. Answer what your fellows have just said before adding your own point."
    + (murder.length
      ? (decider
        ? ` One loyal guest dies before dawn, one of ${murder.join(", ")}. ${decider} has the final say tonight: the rest of you advise, so make your case for whom it should be, and ${decider} chooses.`
        : ` You will also kill one loyal guest before dawn, so settle between you which of ${murder.join(", ")} it should be (each of you will name one; the most named dies, and a tie is settled by lot).`)
      : noMurder ? " There is no murder tonight, so do not waste the candle choosing a victim." : "")
    + " Answer with reply (what you say to them, one to four sentences)."
    + (last ? " This is your last word tonight, so also answer with a note holding the plan as you understand it, in one or two lines." : ""),

  murder: ({ candidates, fellows = [], decider = null }) =>
    `[NOW] The dead of night. One loyal guest is to be murdered before dawn: ${candidates.join(", ")}.`
    + (decider ? ` ${decider} has the final say and will see whom you name, so name the one you advise.`
      : fellows.length ?` Each traitor names one, the most named dies and a tie is settled by lot, so a split vote leaves it to chance; the conclave's choice is the safe one unless you have a strong reason.` : " You are the last traitor, so the choice is yours alone.")
    + " Answer with target (one of those names) and a note on why, for yourself.",
};
