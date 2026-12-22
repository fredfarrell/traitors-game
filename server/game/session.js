// One running game: the rules state, the AI players with their notebooks,
// the public event log, and what the human is currently being asked.
//
// The client drives it with two verbs: advance() runs the game forward
// until something new is worth showing or the human must act; act() answers
// the pending request. Private conversations go through talk()/endTalk().

import * as R from "./rules.js";
import { narrate } from "./narrate.js";
import { heuristicBot } from "./bots.js";
import { AiPlayer } from "../ai/player.js";
import { describeError, modelMix } from "../ai/llm.js";

export const AI_NAMES = ["Agnes", "Bram", "Cora", "Dougal", "Elspeth", "Fergus", "Greer", "Hamish", "Isla"];
export const CASTLE = "Glenmorrow Castle";
// Rooms where guests pair off in the morning (names match src/map.js).
export const CHAT_ROOMS = ["Library", "Drawing Room", "Long Gallery", "Kitchens", "Chapel", "Armoury", "Guest Wing", "Garden"];
const CONCLAVE_TURNS = 5; // lines a human traitor may speak at one conclave (each is answered by every fellow)
const MOCK_LINES = ["Did you sleep, $? I did not.", "Not a wink. That vote sat badly with me.", "Keep your eyes on the ones who talk least.", "I will. And you keep yours on the ones who talk most."];

// Rule switches from the environment (.env or the shell), applied to new games:
//   TRAITORS_PLAYERS=8             seats at the table including yours (default 9; 5 to 10)
//   TRAITORS_MURDERS=0             play without night murders
//   TRAITORS_MURDER_FIRST_NIGHT=2  murders start on this night (default 1)
//   TRAITORS_REJECTIONS_WIN=0      a third rejection fails the mission instead of ending the game
//   TRAITORS_LEADER_APPROVES=0     the leader votes on their own proposal like everyone else
//   TRAITORS_GONE_WIN=0            play on to three missions after the last traitor is banished
//   TRAITORS_HARD=1                hard mode: the AI guests get strategy notes (server/ai/strategy.js)
// (TRAITORS_ALT_MODEL / TRAITORS_ALT_SEATS, the second model at the table, are read in ai/llm.js.)
export function envConfig() {
  const c = {};
  const off = (v) => !/^(0|false|off|no)$/i.test(v.trim());
  const m = process.env.TRAITORS_MURDERS;
  if (m) c.murders = off(m);
  const rw = process.env.TRAITORS_REJECTIONS_WIN;
  if (rw) c.rejectionsWin = off(rw);
  const la = process.env.TRAITORS_LEADER_APPROVES;
  if (la) c.leaderApproves = off(la);
  const tg = process.env.TRAITORS_GONE_WIN;
  if (tg) c.traitorsGoneWin = off(tg);
  const hard = process.env.TRAITORS_HARD;
  if (hard) c.hardMode = off(hard);
  const first = Number(process.env.TRAITORS_MURDER_FIRST_NIGHT);
  if (first >= 1) c.murderFirstNight = Math.round(first);
  const players = Number(process.env.TRAITORS_PLAYERS);
  if (players >= 5 && players <= AI_NAMES.length + 1) c.players = Math.round(players);
  return c;
}

export class GameSession {
  // `mix` puts a second model on some of the AI seats, for variety at the
  // table: { model, seats } (default from TRAITORS_ALT_MODEL / TRAITORS_ALT_SEATS).
  static create({ humanName, personas, config = {}, model, rng = Math.random, allAi = false, mix = modelMix() }) {
    const s = new GameSession();
    s.castle = CASTLE;
    s.model = model;
    s.allAi = allAi; // the "human" seat is played by an AI too (autoplay --ai)
    let name = (humanName || "").trim().replace(/[^\w' -]/g, "").slice(0, 16) || "Morgan";
    if (!allAi && AI_NAMES.some((n) => n.toLowerCase() === name.toLowerCase())) name = "Morgan";
    s.humanId = name;
    const players = config.players ?? R.DEFAULT_CONFIG.players;
    const ids = [name, ...AI_NAMES.slice(0, players - 1)];
    s.state = R.newGame(ids, config, rng);
    // A traitor player wins as soon as the traitors match the loyal guests left,
    // rather than grinding out a won game; a loyal player plays it out, and may
    // not notice the table is lost (they can always concede).
    if (!allAi && config.parityWin === undefined && R.player(s.state, name).role === "traitor") s.state.config.parityWin = true;
    const traitors = R.traitorsOf(s.state).map((p) => p.id);
    s.ai = {};
    for (const p of s.state.players) {
      if (p.id === name) continue;
      s.ai[p.id] = new AiPlayer({
        id: p.id, persona: personas[p.id.toLowerCase()] || `# ${p.id}\n\nA guest.`, role: p.role,
        fellows: p.role === "traitor" ? traitors.filter((t) => t !== p.id) : [],
      });
    }
    if (mix && mix.model && mix.seats > 0 && mix.model !== model) {
      for (const id of R.shuffle(Object.keys(s.ai), rng).slice(0, mix.seats)) s.ai[id].model = mix.model;
    }
    s.events = [];
    s.pending = null;
    s.partial = {};
    s.tableTurn = 0;
    s.usage = { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    s.warnings = [];
    s.mornings = {};   // day -> { chats: [{ a, b, place, lines, done }], done }
    s.conclaves = [];  // { day, members, lines }
    s.overheard = [];  // lines the human caught: { day, chat, line, place, speaker, to, text }
    s.humanGrid = {};  // the human's own suspicion scores, kept with the game
    s.seed = Math.floor(rng() * 2147483647); // for anything the client wants to keep consistent within a game (the night reel)
    s.emit({ type: "day", day: 1, alive: ids, leader: R.leaderOf(s.state).id, size: R.teamSize(s.state) });
    s.pending = { type: "morning" };
    return s;
  }

  static restore(json, personas) {
    const s = new GameSession();
    Object.assign(s, json);
    s.mornings ||= {}; s.conclaves ||= []; s.overheard ||= []; s.humanGrid ||= {};
    s.ai = {};
    for (const [id, a] of Object.entries(json.ai)) {
      s.ai[id] = new AiPlayer({ ...a, persona: personas[id.toLowerCase()] || `# ${id}\n\nA guest.` });
    }
    return s;
  }

  toJSON() {
    const { castle, model, humanId, allAi, state, events, pending, partial, tableTurn, usage, warnings, mornings, conclaves, overheard, humanGrid, seed } = this;
    const ai = {};
    for (const [id, a] of Object.entries(this.ai)) ai[id] = a.toJSON();
    return { castle, model, humanId, allAi, state, events, pending, partial, tableTurn, usage, warnings, mornings, conclaves, overheard, humanGrid, seed, ai };
  }

  // ---- helpers ------------------------------------------------------------

  get view() { return R.publicView(this.state); }
  get human() { return R.player(this.state, this.humanId); }
  humanAlive() { return this.human.alive; }
  aliveIds() { return R.alive(this.state).map((p) => p.id); }
  // Every living AI, including an AI standing in the human's seat (autoplay --ai).
  talkers() {
    const all = [...Object.values(this.ai), ...(this.standIn ? [this.standIn] : [])];
    return all.filter((a) => R.player(this.state, a.id)?.alive);
  }
  aiOf(id) { return this.ai[id] || (this.standIn && this.standIn.id === id ? this.standIn : null); }

  emit(e) { this.events.push({ seq: this.events.length, ...e }); }
  addUsage(u, model = this.model) {
    const add = (t) => { t.calls += 1; for (const k of ["input", "output", "cacheRead", "cacheWrite"]) t[k] += u[k] || 0; };
    add(this.usage);
    const by = (this.usage.byModel ||= {});
    add(by[model] ||= { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  }
  warn(id, kind, e) {
    const msg = `${id}/${kind}: ${describeError(e)}`;
    console.warn("[ai fallback]", msg);
    this.warnings.push({ day: this.state.day, msg });
    if (this.warnings.length > 50) this.warnings.shift();
  }

  ctxFor(id, extra = {}) {
    const p = R.player(this.state, id);
    const a = this.ai[id];
    return {
      view: this.view, me: id, role: p.role, rng: Math.random, options: {},
      traitors: a ? a.fellows : (p.role === "traitor" ? R.traitorsOf(this.state).map((t) => t.id).filter((t) => t !== id) : []),
      ...extra,
    };
  }

  snapshot() {
    const me = this.human;
    return {
      castle: this.castle,
      view: this.view,
      me: {
        id: me.id, role: me.role, alive: me.alive,
        fellows: me.role === "traitor" ? R.traitorsOf(this.state).map((t) => t.id).filter((t) => t !== me.id) : [],
      },
      pending: this.pending,
      events: this.events,
      record: narrate(this.events),
      usage: this.usage,
      warnings: this.warnings.slice(-5),
      morning: this.morningInfo(),
      whispers: this.overheard,
      conclaves: me.role === "traitor" ? this.conclaves : [],
      grid: this.humanGrid,
      seed: this.seed ?? 0,
    };
  }

  // ---- the morning's conversations -----------------------------------------

  // Pair the living AIs off at random (avoiding yesterday's pairs when it
  // can) and give each pair a room. One guest may be left alone.
  planMorning(day) {
    const ids = this.talkers().map((a) => a.id);
    const key = (p) => [...p].sort().join("|");
    const prev = new Set((this.mornings[day - 1]?.chats || []).map((c) => key([c.a, c.b])));
    let pairs = [];
    for (let t = 0; t < 6; t++) {
      const s = R.shuffle(ids);
      pairs = [];
      for (let i = 0; i + 1 < s.length; i += 2) pairs.push([s[i], s[i + 1]]);
      if (!pairs.some((p) => prev.has(key(p)))) break;
    }
    const rooms = R.shuffle(CHAT_ROOMS);
    return { chats: pairs.map((p, i) => ({ a: p[0], b: p[1], place: rooms[i % rooms.length], lines: [], done: false })), done: false };
  }

  // Start (or resume) today's conversations in the background. Returns the
  // task so callers with nobody to wait for can await it.
  startMorning() {
    if (this.state.phase !== "morning") return null;
    const day = this.state.day;
    const m = (this.mornings[day] ||= this.planMorning(day));
    if (m.done) return null;
    if (this.morningTask) return this.morningTask;
    const todo = m.chats.filter((c) => !c.done);
    for (const c of todo) c.lines = []; // picked up again after a restart: start those over
    this.morningTask = Promise.all(todo.map((c) => this.runChat(c))).then(() => {
      m.done = true;
      this.morningTask = null;
      this.dirty = true;
    });
    return this.morningTask;
  }

  async settleMorning() { if (this.morningTask) await this.morningTask; }

  // Four lines: a opens, b answers, a again, b closes. Each guest's second
  // line also files a note and new suspicions, so no separate reflection.
  async runChat(chat) {
    const A = this.aiOf(chat.a), B = this.aiOf(chat.b);
    const day = this.state.day;
    const lines = chat.lines;
    const say = async (me, other, last) => {
      const prior = lines.slice(0, -1);
      const incoming = lines.length ? lines[lines.length - 1].text : null;
      const names = this.aliveIds().filter((id) => id !== me.id);
      try {
        const data = await me.speak(other.id, prior, incoming, chat.place, this, { opening: !lines.length, last, names });
        const text = (data.reply || "").trim();
        if (text) lines.push({ speaker: me.id, text });
        if (last) me.absorb(data, day, names);
        this.dirty = true;
      } catch (e) {
        this.warn(me.id, "chat", e);
        // With no API the bots stand in for everything else; here a stock line
        // keeps the castle (and its tests) behaving as if the guests had talked.
        if (process.env.TRAITORS_MOCK) lines.push({ speaker: me.id, text: MOCK_LINES[lines.length % MOCK_LINES.length].replace("$", other.id) });
      }
    };
    if (A && B) {
      await say(A, B, false);
      await say(B, A, false);
      await say(A, B, true);
      await say(B, A, true);
      A.remember(B.id, lines, day);
      B.remember(A.id, lines, day);
    }
    chat.done = true;
    this.dirty = true;
  }

  morningInfo() {
    const m = this.mornings[this.state.day];
    if (!m || this.state.phase !== "morning") return { day: this.state.day, chats: [] };
    return { day: this.state.day, chats: m.chats.map(({ a, b, place, lines, done }) => ({ a, b, place, lines, done })) };
  }

  // The human, standing close enough, catches one line of a conversation.
  overhear(chatIndex, lineIndex) {
    const day = this.state.day;
    const c = this.mornings[day]?.chats[chatIndex];
    const l = c?.lines[lineIndex];
    if (!l || this.state.phase !== "morning") return false;
    if (this.overheard.some((o) => o.day === day && o.chat === chatIndex && o.line === lineIndex)) return false;
    this.overheard.push({ day, chat: chatIndex, line: lineIndex, place: c.place, speaker: l.speaker, to: l.speaker === c.a ? c.b : c.a, text: l.text });
    this.dirty = true;
    return true;
  }

  setGrid(name, score) {
    if (!R.player(this.state, name) || name === this.humanId) throw new Error("no such guest");
    this.humanGrid[name] = Math.max(0, Math.min(10, Math.round(Number(score) || 0)));
  }

  // ---- the night ---------------------------------------------------------------

  // Everyone sleeps on it; the AI traitors meet among themselves unless the
  // human is to join them in the turret (then the conclave is run turn by
  // turn from the night step). The loyal guests' reflections run alongside
  // so the night is no longer than it must be.
  async nightfall(withConclave = true) {
    const living = this.talkers();
    const names = (id) => this.aliveIds().filter((x) => x !== id);
    const traitors = living.filter((a) => a.role === "traitor");
    const loyal = living.filter((a) => a.role !== "traitor");
    await Promise.all([
      Promise.all(loyal.map((a) => a.dream(this, names(a.id)))),
      (async () => {
        await Promise.all(traitors.map((a) => a.dream(this, names(a.id))));
        if (withConclave && traitors.length >= 2 && !this.conclaves.some((c) => c.day === this.state.day)) await this.conclave(traitors);
      })(),
    ]);
  }

  // A human traitor with at least one AI fellow still in the castle climbs
  // to the turret and takes part in the conclave by typed lines.
  humanConclave() {
    return !this.standIn && this.humanAlive() && this.human.role === "traitor"
      && this.talkers().some((a) => a.role === "traitor");
  }

  // One pass of the turret conclave. The fellows open; every line the human
  // types (recorded by act(), up to CONCLAVE_TURNS of them) gets an answer
  // from each fellow; when the human retires each fellow writes down the plan
  // (no last word) and the meeting is filed in the fellows' notebooks and the
  // human's journal.
  // Returns true once the meeting is over, false while the human is wanted.
  async humanConclaveStep() {
    const s = this.state, day = s.day, human = this.humanId;
    const fellows = this.talkers().filter((a) => a.role === "traitor");
    const ids = fellows.map((m) => m.id);
    const murder = R.murderCandidates(s);
    const c = (this.partial.conclave ||= { day, lines: [], turns: 0, said: null, opened: false, closed: false, filed: false });
    const speak = async (m) => {
      try {
        const data = await m.conclaveLine([...ids.filter((x) => x !== m.id), human], [], c.lines, this, false, murder, s.config.murders && !murder.length);
        const text = (data.reply || "").trim();
        if (text) c.lines.push({ speaker: m.id, text });
      } catch (e) {
        this.warn(m.id, "conclave", e);
      }
    };
    const plan = async (m) => {
      try {
        const data = await m.conclavePlan(c.lines, this);
        m.absorb({ note: data.note }, day, null, "plan");
      } catch (e) {
        this.warn(m.id, "conclave", e);
      }
    };
    if (!c.opened) { for (const m of fellows) await speak(m); c.opened = true; }
    if (c.said) {
      c.lines.push({ speaker: human, text: c.said });
      c.said = null;
      c.turns += 1;
      for (const m of fellows) await speak(m);
    }
    const request = (extra) => { this.pending = { type: "conclave", fellows: ids, lines: c.lines, murder, turnsLeft: Math.max(0, CONCLAVE_TURNS - c.turns), ...extra }; };
    if (!c.closed) { request({ closed: false }); return false; }
    if (!c.filed) {
      await Promise.all(fellows.map(plan));
      for (const m of fellows) m.notebook.conclave = { day, lines: [...c.lines] };
      this.conclaves.push({ day, members: [...ids, human], lines: [...c.lines] });
      c.filed = true;
      request({ closed: true }); // the last words are shown, then the human acknowledges
      return false;
    }
    return true;
  }

  // Whom the traitors kill tonight. Every living AI traitor names a guest
  // (after the conclave, so they can keep to what was agreed); a human
  // traitor adds a vote of their own through the "murder" request.
  async murderVotes() {
    const candidates = R.murderCandidates(this.state);
    const votes = {};
    if (candidates.length) {
      const traitors = this.talkers().filter((a) => a.role === "traitor");
      await Promise.all(traitors.map(async (a) => {
        votes[a.id] = await a.murderPick(this.ctxFor(a.id, { candidates }), this);
      }));
    }
    return { candidates, votes };
  }

  // A living human traitor has the final say on the murder; the AI fellows
  // only advise. Null when the traitors decide by vote.
  murderDecider() {
    return !this.allAi && !this.standIn && this.humanAlive() && this.human.role === "traitor" ? this.humanId : null;
  }

  // The decider's choice if they made one, else most votes; a tie between
  // the traitors is settled by lot.
  murderVictim({ candidates, votes }) {
    const d = this.murderDecider();
    if (d && candidates.includes(votes[d])) return votes[d];
    const tally = {};
    for (const t of Object.values(votes)) if (candidates.includes(t)) tally[t] = (tally[t] || 0) + 1;
    const top = Math.max(0, ...Object.values(tally));
    const tied = Object.keys(tally).filter((id) => tally[id] === top);
    return tied.length ? R.shuffle(tied)[0] : null;
  }

  async conclave(members) {
    const day = this.state.day;
    const lines = [];
    const ids = members.map((m) => m.id);
    const murder = R.murderCandidates(this.state);
    // Only reached when no human traitor is attending (see humanConclave),
    // so nobody is normally absent; kept for odd configurations.
    const absent = R.traitorsOf(this.state).filter((p) => p.alive && !ids.includes(p.id)).map((p) => p.id);
    for (let round = 0; round < 2; round++) {
      for (const m of members) {
        const fellows = ids.filter((x) => x !== m.id);
        try {
          const data = await m.conclaveLine(fellows, absent, lines, this, round === 1, murder, this.state.config.murders && !murder.length);
          const text = (data.reply || "").trim();
          if (text) lines.push({ speaker: m.id, text });
          if (round === 1) m.absorb({ note: data.note }, day, null, "plan");
        } catch (e) {
          this.warn(m.id, "conclave", e);
        }
      }
    }
    for (const m of members) m.notebook.conclave = { day, lines: [...lines] };
    this.conclaves.push({ day, members: ids, lines });
  }

  // Order of speech at the table: from the seat of today's mission leader,
  // round the table, living guests only.
  tableOrder() {
    const m = this.state.missions[this.state.missions.length - 1];
    const start = m ? R.player(this.state, m.leader).seat : this.state.leader;
    const n = this.state.players.length;
    return R.alive(this.state)
      .map((p) => ({ id: p.id, d: (p.seat - start + n) % n }))
      .sort((a, b) => a.d - b.d)
      .map((x) => x.id);
  }

  checkOver() {
    const s = this.state;
    if (s.phase !== "over") return false;
    const roles = {};
    for (const p of s.players) roles[p.id] = p.role;
    // Ended by banishing the last traitor rather than on missions?
    const allBanished = !s.conceded && s.winner === "loyal" && s.score.loyal < s.config.missionsToWin;
    this.emit({
      type: "over", winner: s.winner, roles, score: { ...s.score },
      ...(allBanished ? { allBanished } : {}), ...(s.parity ? { parity: true } : {}), ...(s.conceded ? { conceded: s.conceded } : {}),
    });
    this.pending = null;
    return true;
  }

  // The player gives the game up; the other side wins.
  concede() {
    R.concede(this.state, this.humanId);
    this.partial = {};
    this.checkOver();
  }

  endMorning() {
    R.endMorning(this.state);
    this.emit({ type: "leader", leader: R.leaderOf(this.state).id, size: R.teamSize(this.state) });
  }

  // ---- driving the game -----------------------------------------------------

  async advance() {
    while (!this.pending && this.state.phase !== "over") {
      const before = this.events.length;
      await this.step();
      if (this.events.length > before) break;
    }
  }

  async step() {
    const s = this.state;
    const human = this.humanId;
    switch (s.phase) {
      case "morning": {
        if (this.humanAlive()) { this.startMorning(); this.pending = { type: "morning" }; return; }
        await this.startMorning(); // nobody to walk the castle: the guests talk, then the bell
        this.endMorning();
        return;
      }
      case "proposal": {
        await this.settleMorning(); // the bell may have rung mid-conversation
        const leader = R.leaderOf(s).id;
        const size = R.teamSize(s);
        const candidates = this.aliveIds();
        if (leader === human) { this.pending = { type: "propose", size, candidates }; return; }
        const { team, reason } = await this.ai[leader].propose(this.ctxFor(leader, { size, candidates }), this);
        R.propose(s, team);
        this.emit({ type: "propose", leader, team, reason });
        return;
      }
      case "teamVote": {
        const { team, leader } = s.proposal;
        const leaderVotes = !s.config.leaderApproves; // otherwise the leader's aye is taken as read
        if (!this.partial.teamVotes) {
          const votes = {}, remarks = {};
          await Promise.all(R.alive(s).filter((p) => p.id !== human && (leaderVotes || p.id !== leader)).map(async (p) => {
            const r = await this.ai[p.id].voteTeam(this.ctxFor(p.id, { team, leader }), this);
            votes[p.id] = r.approve; remarks[p.id] = r.remark;
          }));
          if (!leaderVotes) votes[leader] = true;
          this.partial.teamVotes = { votes, remarks };
        }
        const tv = this.partial.teamVotes;
        if (this.humanAlive() && !(human in tv.votes)) { this.pending = { type: "teamVote", team, leader }; return; }
        const order = this.aliveIds();
        R.voteTeam(s, tv.votes);
        const approved = s.phase === "mission";
        const thirdRejection = !approved && s.rejections === 0;
        const forfeit = s.config.rejectionsWin ? "win" : "fail";
        this.emit({ type: "teamVote", order, votes: tv.votes, remarks: tv.remarks, approved, thirdRejection, forfeit, team, leader, score: { ...s.score } });
        this.partial = {};
        if (!this.checkOver() && s.phase === "roundTable") { this.tableTurn = 0; this.emit({ type: "roundTable" }); }
        return;
      }
      case "mission": {
        const m = s.missions[s.missions.length - 1];
        if (!this.partial.cards) {
          // Cards are secret and independent, so the guests play them at once.
          const cards = {};
          await Promise.all(m.team.filter((id) => id !== human).map(async (id) => {
            cards[id] = await this.ai[id].missionCard(this.ctxFor(id, { team: m.team }), this);
          }));
          this.partial.cards = cards;
        }
        if (m.team.includes(human) && !(human in this.partial.cards)) {
          this.pending = { type: "missionCard", team: m.team, canSabotage: this.human.role === "traitor" };
          return;
        }
        R.playMission(s, this.partial.cards);
        this.emit({ type: "mission", team: m.team, result: m.result, sabotages: m.sabotages, score: { ...s.score } });
        this.partial = {};
        if (!this.checkOver()) { this.tableTurn = 0; this.emit({ type: "roundTable" }); }
        return;
      }
      case "roundTable": {
        const order = this.tableOrder();
        if (this.tableTurn >= order.length) { R.endRoundTable(s); return; }
        const speaker = order[this.tableTurn];
        const spoken = order.slice(0, this.tableTurn);
        if (speaker === human) { this.pending = { type: "statement", spoken }; return; }
        const candidates = this.aliveIds().filter((id) => id !== speaker);
        const text = await this.ai[speaker].statement(this.ctxFor(speaker, { candidates, spoken }), this);
        this.tableTurn += 1;
        this.emit({ type: "statement", id: speaker, text });
        return;
      }
      case "banishVote":
      case "revote": {
        const revote = s.phase === "revote";
        const tied = revote ? s.revote.candidates : null;
        const voters = R.alive(s).filter((p) => !revote || !tied.includes(p.id)).map((p) => p.id);
        const candidatesFor = (id) => (revote ? tied : this.aliveIds().filter((x) => x !== id));
        if (!this.partial.banish) {
          const votes = {}, reasons = {};
          await Promise.all(voters.filter((id) => id !== human).map(async (id) => {
            const r = await this.ai[id].banishVote(this.ctxFor(id, { candidates: candidatesFor(id), revote }), this);
            votes[id] = r.target; reasons[id] = r.reason;
          }));
          this.partial.banish = { votes, reasons };
        }
        const b = this.partial.banish;
        if (voters.includes(human) && !(human in b.votes)) {
          this.pending = { type: revote ? "revote" : "banishVote", candidates: candidatesFor(human) };
          return;
        }
        if (revote) {
          R.revote(s, b.votes, Math.random);
          const rec = s.banished[s.banished.length - 1];
          this.emit({ type: "revote", order: voters, votes: b.votes, tally: rec.revote.tally, drawnByLot: rec.revote.drawnByLot });
          this.emitBanished(rec);
          this.checkOver(); // the last traitor gone ends the game
        } else {
          R.banish(s, b.votes, Math.random);
          const rec = s.banished[s.banished.length - 1];
          this.emit({ type: "banishVote", order: voters, votes: b.votes, reasons: b.reasons, tally: rec.tally });
          if (s.phase === "revote") this.emit({ type: "tie", candidates: s.revote.candidates });
          else { this.emitBanished(rec); this.checkOver(); }
        }
        this.partial = {};
        return;
      }
      case "night": {
        // First pass: say night has fallen, so the client has something to
        // show while the guests reflect and the traitors meet.
        if (!this.partial.night) { this.partial.night = true; this.emit({ type: "night" }); return; }
        const turret = this.humanConclave();
        if (!this.partial.slept) { await this.nightfall(!turret); this.partial.slept = true; }
        if (turret && !(await this.humanConclaveStep())) return;
        if (!this.partial.murder) this.partial.murder = await this.murderVotes();
        const mv = this.partial.murder;
        if (mv.candidates.length && this.murderDecider() && !(human in mv.votes)) {
          this.pending = { type: "murder", candidates: mv.candidates, leans: { ...mv.votes } };
          return;
        }
        const victim = this.murderVictim(mv);
        if (victim) {
          R.murder(s, victim);
          this.emit({ type: "murder", id: victim, alive: this.aliveIds() });
        }
        this.partial = {};
        if (this.checkOver()) return; // the murder brought the traitors level with the loyal
        R.endNight(s);
        this.emit({ type: "day", day: s.day, alive: this.aliveIds(), leader: R.leaderOf(s).id, size: R.teamSize(s) });
        // The client goes straight to the castle on the day event, so the
        // morning must already be pending when the bell rings.
        if (this.humanAlive()) { this.pending = { type: "morning" }; this.startMorning(); }
        return;
      }
      default:
        return;
    }
  }

  emitBanished(rec) {
    const byLot = !!(rec.revote && rec.revote.drawnByLot);
    const count = rec.revote ? (rec.revote.tally || {})[rec.id] || 0 : rec.tally[rec.id];
    this.emit({ type: "banished", id: rec.id, role: rec.role, count, byLot, alive: this.aliveIds() });
  }

  // ---- the human's answers --------------------------------------------------

  act(action) {
    const s = this.state;
    const human = this.humanId;
    if (!this.pending && action.type === "endMorning" && s.phase === "morning" && this.humanAlive()) {
      this.endMorning();
      return;
    }
    const p = this.pending;
    if (!p) throw new Error("nothing is pending");
    switch (p.type) {
      case "morning":
        if (action.type !== "endMorning") throw new Error("expected endMorning");
        this.pending = null;
        this.endMorning();
        return;
      case "propose": {
        const team = [...new Set(action.team || [])];
        if (team.length !== p.size || !team.every((id) => p.candidates.includes(id))) throw new Error(`choose exactly ${p.size} living guests`);
        this.pending = null;
        R.propose(s, team);
        this.emit({ type: "propose", leader: human, team, reason: String(action.reason || "").slice(0, 300) });
        return;
      }
      case "teamVote":
        this.partial.teamVotes.votes[human] = !!action.approve;
        this.partial.teamVotes.remarks[human] = String(action.remark || "").slice(0, 300);
        this.pending = null;
        return;
      case "missionCard": {
        const card = action.card === "sabotage" ? "sabotage" : "success";
        if (card === "sabotage" && !p.canSabotage) throw new Error("loyal guests cannot sabotage");
        this.partial.cards[human] = card;
        this.pending = null;
        return;
      }
      case "statement": {
        const text = String(action.text || "").trim().slice(0, 1200) || "I have nothing to add.";
        this.pending = null;
        this.tableTurn += 1;
        this.emit({ type: "statement", id: human, text });
        return;
      }
      case "banishVote":
      case "revote": {
        if (!p.candidates.includes(action.target)) throw new Error("vote for a living guest other than yourself");
        this.partial.banish.votes[human] = action.target;
        this.partial.banish.reasons[human] = String(action.reason || "").slice(0, 300);
        this.pending = null;
        return;
      }
      case "murder": {
        if (!p.candidates.includes(action.target)) throw new Error("choose a living loyal guest");
        this.partial.murder.votes[human] = action.target;
        this.pending = null;
        return;
      }
      case "conclave": {
        const c = this.partial.conclave;
        if (!c) throw new Error("there is no conclave tonight");
        if (p.closed) {
          if (!action.ack) throw new Error("the conclave is over");
        } else {
          const text = String(action.text || "").trim().slice(0, 600);
          if (action.end || !text || c.turns >= CONCLAVE_TURNS) c.closed = true;
          else c.said = text;
        }
        this.pending = null;
        return;
      }
      default:
        throw new Error("unknown pending action");
    }
  }

  // ---- private conversations ------------------------------------------------

  async talk(npcId, text, place = "corridor") {
    if (!this.pending || this.pending.type !== "morning") throw new Error("you can only talk in the morning");
    const npc = this.ai[npcId];
    const p = R.player(this.state, npcId);
    if (!npc || !p || !p.alive) throw new Error("nobody by that name is here");
    return npc.chat(this.humanId, String(text).slice(0, 600), place, this);
  }

  async endTalk(npcId) {
    const npc = this.ai[npcId];
    if (!npc) return;
    const turns = npc.notebook.chats[this.humanId] || [];
    const done = (npc.notebook.reflected ||= {});
    if (!turns.length || done[this.humanId] === turns.length) return;
    await npc.reflect(this.humanId, this);
    done[this.humanId] = turns.length;
  }
}

// Used by autoplay: answer the human's pending request with an AiPlayer
// standing in the human's seat, so an all-AI game can run unattended.
export async function aiAnswer(session, player) {
  const p = session.pending;
  const human = session.humanId;
  const ctx = (extra) => session.ctxFor(human, extra);
  switch (p.type) {
    case "morning": return { type: "endMorning" };
    case "propose": {
      const { team, reason } = await player.propose(ctx({ size: p.size, candidates: p.candidates }), session);
      return { type: "propose", team, reason };
    }
    case "teamVote": {
      const { approve, remark } = await player.voteTeam(ctx({ team: p.team, leader: p.leader }), session);
      return { type: "teamVote", approve, remark };
    }
    case "missionCard": return { type: "missionCard", card: await player.missionCard(ctx({ team: p.team }), session) };
    case "statement": {
      const candidates = session.aliveIds().filter((id) => id !== human);
      return { type: "statement", text: await player.statement(ctx({ candidates, spoken: p.spoken }), session) };
    }
    case "banishVote":
    case "revote": {
      const { target, reason } = await player.banishVote(ctx({ candidates: p.candidates, revote: p.type === "revote" }), session);
      return { type: p.type, target, reason };
    }
    case "murder": return { type: "murder", target: await player.murderPick(ctx({ candidates: p.candidates }), session) };
    case "conclave": return p.closed ? { type: "conclave", ack: true } : { type: "conclave", end: true }; // a stand-in meets the others in nightfall() instead
    default: throw new Error("unknown pending " + p.type);
  }
}

// Used by autoplay and tests: answer the human's pending request with the
// heuristic bot so a whole game can run unattended.
export function botAnswer(session) {
  const p = session.pending;
  const ctx = session.ctxFor(session.humanId);
  switch (p.type) {
    case "morning": return { type: "endMorning" };
    case "propose": return { type: "propose", team: heuristicBot.propose({ ...ctx, size: p.size }), reason: "" };
    case "teamVote": return { type: "teamVote", approve: heuristicBot.voteTeam({ ...ctx, team: p.team }) };
    case "missionCard": return { type: "missionCard", card: heuristicBot.missionCard({ ...ctx, team: p.team }) };
    case "statement": return { type: "statement", text: "I'll keep my counsel for now." };
    case "banishVote": return { type: "banishVote", target: heuristicBot.banishVote(ctx) };
    case "revote": return { type: "revote", target: heuristicBot.banishVote({ ...ctx, candidates: p.candidates }) };
    case "murder": return { type: "murder", target: heuristicBot.murder({ ...ctx, candidates: p.candidates }) };
    case "conclave": return p.closed ? { type: "conclave", ack: true } : { type: "conclave", end: true }; // bots have nothing to say up there
    default: throw new Error("unknown pending " + p.type);
  }
}
