// An AI-controlled guest. Holds the private notebook and answers the same
// questions the scripted bots answer, through the LLM. Any failure falls
// back to the heuristic bot so the game never stalls.

import { askJson, LlmError, describeError } from "./llm.js";
import { systemPrompt, contextBlocks, QUESTIONS, ANSWER } from "./prompts.js";
import { heuristicBot } from "../game/bots.js";

export class AiPlayer {
  constructor({ id, persona, role, fellows, notebook, model }) {
    this.id = id;
    this.persona = persona;
    this.role = role;
    this.model = model || null; // a seat's own model; otherwise the session's
    this.fellows = fellows; // other traitors' ids (traitors only)
    this.notebook = notebook || { suspicion: {}, notes: [], chats: {} };
    this.notebook.dreams ||= [];    // the nightly reflections, in full
    this.notebook.conclave ||= null; // the latest conclave transcript (traitors)
  }

  toJSON() {
    return { id: this.id, role: this.role, fellows: this.fellows, notebook: this.notebook, ...(this.model ? { model: this.model } : {}) };
  }

  // ---- the one call shape ---------------------------------------------------

  async ask(kind, params, session, extraMessages = []) {
    const question = QUESTIONS[kind](params);
    const system = systemPrompt({
      persona: this.persona, name: this.id, role: this.role, fellows: this.fellows,
      humanName: session.allAi ? null : session.humanId, config: session.state.config, castle: session.castle,
    });
    const names = session.state.players.filter((p) => p.alive).map((p) => p.id);
    const content = contextBlocks({ events: session.events, notebook: this.notebook, names, me: this.id, question });
    // A conversation's earlier turns sit before the record, so the record
    // breakpoint would never match between turns; drop it for chats.
    if (extraMessages.length) for (const b of content) delete b.cache_control;
    const messages = [...extraMessages, { role: "user", content }];
    const model = this.model || session.model;
    try {
      const { data, usage } = await askJson({
        apiKey: session.apiKey, model, system, messages, schema: ANSWER, seat: this.id, kind,
      });
      session.addUsage(usage, model);
      return data;
    } catch (e) {
      if (e.usage) session.addUsage(e.usage, model); // a refusal is billed too
      throw e;
    }
  }

  // Record a note and suspicion update in the notebook. The model tends to
  // prefix its own "Day N:", so strip that before adding ours. Names that
  // are not other living players are ignored.
  absorb(data, day, names = null, tag = "") {
    const note = (data.note || "").trim().replace(/^day\s*\d+\s*(?:r\d+\s*)?[:.-]?\s*/i, "");
    if (note) this.notebook.notes.push(`Day ${day}${tag ? ` (${tag})` : ""}: ${note}`);
    if (Array.isArray(data.suspicion)) {
      for (const { name, score } of data.suspicion) {
        if (name === this.id || !Number.isFinite(score)) continue;
        if (names && !names.includes(name)) continue;
        this.notebook.suspicion[name] = Math.max(0, Math.min(10, Math.round(score)));
      }
    }
    if (this.notebook.notes.length > 30) this.notebook.notes = this.notebook.notes.slice(-30);
  }

  // ---- decisions ------------------------------------------------------------

  async propose(ctx, session) {
    try {
      const data = await this.ask("propose", { size: ctx.size, candidates: ctx.candidates }, session);
      const team = [...new Set(data.team || [])].filter((id) => ctx.candidates.includes(id));
      if (team.length !== ctx.size) throw new LlmError(`bad team: ${JSON.stringify(data.team)}`);
      this.absorb(data, session.state.day, ctx.candidates);
      return { team, reason: (data.reason || "").trim() };
    } catch (e) {
      session.warn(this.id, "propose", e);
      return { team: heuristicBot.propose(ctx), reason: "" };
    }
  }

  async voteTeam(ctx, session) {
    try {
      const data = await this.ask("teamVote", {
        leader: ctx.leader, team: ctx.team, rejections: ctx.view.rejections, maxRejections: ctx.view.config.maxRejections, rejectionsWin: !!ctx.view.config.rejectionsWin,
      }, session);
      this.absorb(data, session.state.day);
      return { approve: !!data.approve, remark: (data.remark || "").trim() };
    } catch (e) {
      session.warn(this.id, "teamVote", e);
      return { approve: heuristicBot.voteTeam(ctx), remark: "" };
    }
  }

  async missionCard(ctx, session) {
    if (this.role !== "traitor") return "success";
    try {
      const fellows = ctx.team.filter((id) => this.fellows.includes(id));
      const first = ctx.team.find((id) => id === this.id || this.fellows.includes(id));
      const data = await this.ask("missionCard", { team: ctx.team.filter((id) => id !== this.id), fellows, first }, session);
      this.absorb(data, session.state.day);
      return /sabotage/i.test(data.card || "") ? "sabotage" : "success";
    } catch (e) {
      session.warn(this.id, "missionCard", e);
      return heuristicBot.missionCard(ctx);
    }
  }

  async statement(ctx, session) {
    const names = ctx.candidates;
    try {
      const data = await this.ask("statement", { names, spoken: ctx.spoken }, session);
      this.absorb(data, session.state.day, names);
      return (data.statement || "").trim() || "I have nothing to add.";
    } catch (e) {
      session.warn(this.id, "statement", e);
      return "I have nothing to add.";
    }
  }

  async banishVote(ctx, session) {
    try {
      const data = await this.ask("banishVote", { candidates: ctx.candidates, revote: !!ctx.revote }, session);
      const target = (data.target || "").trim();
      if (!ctx.candidates.includes(target)) throw new LlmError(`bad target: ${JSON.stringify(data.target)}`);
      this.absorb(data, session.state.day);
      return { target, reason: (data.reason || "").trim() };
    } catch (e) {
      session.warn(this.id, "banishVote", e);
      return { target: heuristicBot.banishVote(ctx), reason: "" };
    }
  }

  // ---- private conversation -------------------------------------------------

  // Earlier lines of a conversation as real turns, so the model keeps its
  // thread. Other speakers' consecutive lines are merged into one user turn,
  // and a conversation this guest opened gets a scene-setting user turn
  // first, since a transcript cannot start with the assistant.
  static history(me, lines, opener) {
    const msgs = [];
    for (const l of lines) {
      if (l.speaker === me) msgs.push({ role: "assistant", content: JSON.stringify({ reply: l.text }) });
      else {
        const line = `${l.speaker} says: "${l.text}"`;
        const prev = msgs[msgs.length - 1];
        if (prev && prev.role === "user") prev.content += "\n" + line; else msgs.push({ role: "user", content: line });
      }
    }
    if (msgs.length && msgs[0].role === "assistant") msgs.unshift({ role: "user", content: opener });
    return msgs;
  }

  // One line of a private conversation. `turns` are the earlier lines and
  // `incoming` the other guest's latest (null when this guest opens). The
  // record and the question always form the final user turn.
  async speak(other, turns, incoming, place, session, opts = {}) {
    const extra = AiPlayer.history(this.id, turns, `You find ${other} alone in the ${place}.`);
    if (incoming != null) extra.push({ role: "user", content: `${other} says: "${incoming}"` });
    return this.ask("chat", { other, place, ...opts }, session, extra);
  }

  // A conversation with the human: one call per line, kept in the notebook.
  async chat(other, text, place, session) {
    const turns = (this.notebook.chats[other] ||= []);
    const data = await this.speak(other, turns, text, place, session);
    const reply = (data.reply || "").trim() || "...";
    const day = session.state.day;
    turns.push({ speaker: other, text, day });
    turns.push({ speaker: this.id, text: reply, day });
    if (turns.length > 40) this.notebook.chats[other] = turns.slice(-40);
    return reply;
  }

  // A finished conversation with another AI: file the transcript.
  remember(other, lines, day) {
    const turns = (this.notebook.chats[other] ||= []);
    turns.push(...lines.map((l) => ({ ...l, day })));
    if (turns.length > 40) this.notebook.chats[other] = turns.slice(-40);
  }

  // ---- night ------------------------------------------------------------------

  // Alone after the banishment: go back over the day and write it up.
  async dream(session, names) {
    const day = session.state.day;
    try {
      const data = await this.ask("dream", { names, traitor: this.role === "traitor" }, session);
      const text = (data.note || "").trim().replace(/^night\s*(?:of\s*)?day\s*\d+\s*[:.-]?\s*/i, "");
      this.notebook.dreams = this.notebook.dreams.filter((d) => d.day !== day);
      if (text) this.notebook.dreams.push({ day, text });
      if (this.notebook.dreams.length > 3) this.notebook.dreams = this.notebook.dreams.slice(-3);
      this.absorb({ suspicion: data.suspicion }, day, names);
    } catch (e) {
      session.warn(this.id, "dream", e);
    }
  }

  // One line at the traitors' conclave. `lines` is the meeting so far.
  // `murder` lists the guests who could be killed tonight (empty: no murder);
  // `noMurder` says so out loud when murders are in the rules but not tonight.
  async conclaveLine(fellows, absent, lines, session, last, murder = [], noMurder = false) {
    const extra = AiPlayer.history(this.id, lines, "You gather in the dark.");
    return this.ask("conclave", { fellows, absent, last, murder, noMurder, decider: session.murderDecider?.() }, session, extra);
  }

  // After a conclave the human closed: no more talk, just the plan note.
  async conclavePlan(lines, session) {
    const extra = AiPlayer.history(this.id, lines, "You gather in the dark.");
    return this.ask("conclave", { fellows: [], over: true }, session, extra);
  }

  // Name tonight's victim. Asked after the conclave, whose transcript is
  // already in the notebook, so the traitors keep to what they agreed.
  async murderPick(ctx, session) {
    try {
      const data = await this.ask("murder", { candidates: ctx.candidates, fellows: this.fellows.filter((f) => session.aliveIds().includes(f)), decider: session.murderDecider?.() }, session);
      const target = (data.target || "").trim();
      if (!ctx.candidates.includes(target)) throw new LlmError(`bad target: ${JSON.stringify(data.target)}`);
      this.absorb({ note: data.note }, session.state.day, null, "murder");
      return target;
    } catch (e) {
      session.warn(this.id, "murder", e);
      return heuristicBot.murder(ctx);
    }
  }

  async reflect(other, session) {
    const names = session.state.players.filter((p) => p.alive && p.id !== this.id).map((p) => p.id);
    try {
      const data = await this.ask("reflect", { other, names }, session);
      this.absorb(data, session.state.day, names);
    } catch (e) {
      session.warn(this.id, "reflect", e);
    }
  }
}

export { describeError };
