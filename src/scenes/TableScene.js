// The mission and the round table: everyone seated, events played out one
// by one, and the human asked for each decision in turn.

import Phaser from "phaser";
import { api } from "../api.js";
import { ask } from "../input.js";
import { paletteKey } from "../art.js";
import { setSnap, listOf, COLORS, FONT } from "../state.js";
import { hudText } from "./CastleScene.js";
import { NightReel, TurretView } from "../night.js";
import { music, sfx } from "../audio.js";

const W = 960;
const CX = 400, CY = 212, RX = 280, RY = 92; // left of centre for the mission board; high enough that the bottom seat's tag clears the panel
const PANEL_Y = 410;
const PANEL_H = 210;
const BOARD_X = 792, BOARD_Y = 72, BOARD_W = 156, BOARD_H = 326;

export default class TableScene extends Phaser.Scene {
  constructor() { super("table"); }

  create() {
    this.snap = this.registry.get("snap");
    this.me = this.snap.me.id;
    this.shownSeq = this.registry.get("shownSeq") ?? 0;
    this.registry.set("busy", true);
    this.registry.set("hud", { text: hudText(this.snap) });
    this.game.events.emit("ui:prompt", null);
    this.game.events.emit("ui:room", "The Great Hall");
    this.game.events.emit("ui:hint", "space/enter next · J journal · M sound");
    const phase = this.snap.view.phase;
    music.play(phase === "night" ? "night" : ["roundTable", "banishVote", "revote"].includes(phase) ? "roundtable" : "table");

    // the table
    const g = this.add.graphics();
    g.fillStyle(0x2e1d12, 1).fillEllipse(CX, CY + 8, RX * 2, RY * 2);
    g.fillStyle(0x4a3222, 1).fillEllipse(CX, CY, RX * 2, RY * 2);
    g.lineStyle(2, 0x5e4130, 1).strokeEllipse(CX, CY, RX * 2 - 30, RY * 2 - 30);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const x = CX + Math.cos(a) * 120, y = CY + Math.sin(a) * 40;
      g.fillStyle(0xefe6d0, 1).fillRect(x - 1, y - 6, 2, 6);
      g.fillStyle(0xffe08a, 1).fillRect(x - 1, y - 8, 2, 2);
    }

    // seats
    this.seats = {};
    const players = this.snap.view.players;
    const n = players.length;
    for (const p of players) {
      const a = -Math.PI / 2 + (p.seat / n) * Math.PI * 2;
      const x = CX + Math.cos(a) * (RX + 44), y = CY + Math.sin(a) * (RY + 48);
      const sprite = this.add.image(x, y, "char-" + paletteKey(p.id === this.me ? "player" : p.id)).setScale(3).setInteractive({ useHandCursor: true });
      const name = this.add.text(x, y + 30, p.id, { fontFamily: FONT, fontSize: "13px", color: p.id === this.me ? COLORS.bright : COLORS.text }).setOrigin(0.5, 0);
      const marker = this.add.text(x, y - 34, "", { fontFamily: FONT, fontSize: "13px", color: COLORS.gold, fontStyle: "bold" }).setOrigin(0.5, 1);
      const tag = this.add.text(x, y + 44, "", { fontFamily: FONT, fontSize: "11px", color: COLORS.dim }).setOrigin(0.5, 0);
      const ring = this.add.graphics().setVisible(false);
      ring.lineStyle(2, 0xd4af37, 1).strokeCircle(x, y, 30);
      const seat = { id: p.id, x, y, sprite, name, marker, tag, ring, alive: p.alive };
      sprite.on("pointerdown", () => { if (this.onSeatClick) { sfx.click(); this.onSeatClick(p.id); } });
      this.seats[p.id] = seat;
      if (!p.alive) this.markBanished(p.id, p.role, (this.snap.view.murdered || []).some((m) => m.id === p.id));
    }
    // The phase label sits in the room-label slot, top left.
    this.status = { setText: (t) => this.game.events.emit("ui:room", t) };
    this.cards = [];

    // the mission board, down the right-hand side
    const board = this.add.graphics();
    board.fillStyle(COLORS.panel, 0.9).fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
    board.lineStyle(1, 0xb08d57, 1).strokeRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
    this.boardTexts = [];
    this.refreshBoard();

    // message panel
    const panel = this.add.graphics();
    panel.fillStyle(COLORS.panel, 0.95).fillRect(20, PANEL_Y, W - 40, PANEL_H);
    panel.lineStyle(2, 0xe8e4da, 1).strokeRect(20, PANEL_Y, W - 40, PANEL_H);
    this.speakerText = this.add.text(40, PANEL_Y + 12, "", { fontFamily: FONT, fontSize: "16px", color: COLORS.gold, fontStyle: "bold" });
    this.bodyText = this.add.text(40, PANEL_Y + 38, "", { fontFamily: FONT, fontSize: "16px", color: COLORS.text, wordWrap: { width: W - 100 }, lineSpacing: 5 });
    this.hintText = this.add.text(W - 40, PANEL_Y + PANEL_H - 12, "space / enter ▸", { fontFamily: FONT, fontSize: "13px", color: COLORS.dim }).setOrigin(1, 1).setVisible(false);
    this.buttons = [];
    this.typing = null;
    this.skipFn = null;

    const skip = () => { if ((document.activeElement && document.activeElement.id === "chat-input") || this.registry.get("journal")) return; this.skip(); };
    this.input.keyboard.on("keydown-SPACE", skip);
    this.input.keyboard.on("keydown-E", skip);
    this.input.keyboard.on("keydown-ENTER", skip);
    this.input.on("pointerdown", (_p, objs) => { if (!objs.length) skip(); });

    // The scene only counts as active once create() has returned.
    this.events.once(Phaser.Scenes.Events.UPDATE, () => {
      this.loop().catch((e) => console.error("table loop stopped:", e));
    });
  }

  // ---- the drive loop -----------------------------------------------------

  async loop() {
    while (this.scene.isActive("table")) {
      const snap = this.snap;
      const unseen = snap.events.filter((e) => e.seq > this.shownSeq);
      for (const e of unseen) {
        this.shownSeq = e.seq;
        this.registry.set("shownSeq", e.seq);
        const next = await this.show(e);
        if (!this.scene.isActive("table")) return;
        this.refreshBoard();
        this.registry.set("hud", { text: hudText(this.snap) });
        if (next) { this.registry.set("busy", false); this.scene.start(next); return; }
      }
      if (snap.view.phase === "over") { this.registry.set("busy", false); this.scene.start("gameover"); return; }
      if (this.turret && !(snap.pending && snap.pending.type === "conclave")) this.stopTurret();
      if (snap.pending) {
        if (snap.pending.type === "morning") { this.registry.set("busy", false); this.scene.start("castle"); return; }
        const action = await this.askHuman(snap.pending);
        this.waiting(snap.pending.type === "conclave" ? "Your fellows weigh what you said..." : "The table waits...");
        try {
          this.snap = await api.act(action);
          setSnap(this, this.snap);
        } catch (e) {
          await this.note("(" + e.message + ")", 1500);
          this.snap = await api.state();
          setSnap(this, this.snap);
        }
        this.noteWarnings();
        continue;
      }
      // The long wait of the night (reflections, the conclave, the murder):
      // look in on the guests instead of staring at the empty table.
      const night = snap.view.phase === "night" && this.nightShown;
      this.waiting(night ? "The castle sleeps. Every guest turns the day over; somewhere, the traitors whisper..." : "The guests confer...");
      if (night) this.startReel();
      try {
        this.snap = await api.advance(this.shownSeq + 1);
        setSnap(this, this.snap);
        this.noteWarnings();
        // The reel stays up until the player is ready for the day, unless the
        // night still wants something of them (the turret, the murder).
        const p = this.snap.pending;
        if (this.reel && (!p || p.type === "morning")) await this.holdReel();
        this.stopReel();
      } catch (e) {
        this.stopReel();
        await this.note("(" + e.message + ")  Retrying.", 2500);
      }
    }
  }

  startReel() {
    if (this.reel) return;
    music.play("night");
    this.status.setText("Glenmorrow Castle · night");
    this.reel = new NightReel(this, this.snap);
  }

  stopReel() {
    if (!this.reel) return;
    this.reel.stop();
    this.reel = null;
  }

  stopTurret() {
    if (!this.turret) return;
    this.turret.stop();
    this.turret = null;
    music.play("night");
  }

  noteWarnings() {
    const w = this.snap.warnings || [];
    const seen = this.registry.get("warningsSeen") || 0;
    if (w.length && this.snap.usage && this.snap.usage.calls === 0 && seen === 0) {
      this.game.events.emit("ui:toast", "The AI players are not answering (" + w[w.length - 1].msg + "). Scripted stand-ins are playing for them.");
      this.registry.set("warningsSeen", 1);
    }
  }

  waiting(text) {
    this.speakerText.setText("");
    this.bodyText.setText(text).setColor(COLORS.dim);
    this.hintText.setVisible(false);
  }

  // Typewriter a line, then wait for the player (space, enter, E or a
  // click) before going on. A press mid-line shows the whole line first.
  say(speaker, text) {
    return new Promise((resolve) => {
      this.speakerText.setText(speaker || "");
      this.bodyText.setText("").setColor(COLORS.text);
      this.hintText.setVisible(false);
      const full = text;
      let i = 0;
      const finish = () => { this.hintText.setVisible(false); this.skipFn = null; resolve(); };
      const done = () => {
        if (this.typing) { this.typing.remove(); this.typing = null; }
        this.bodyText.setText(full);
        this.hintText.setVisible(true);
        this.skipFn = finish;
      };
      if (this.typing) this.typing.remove();
      this.typing = this.time.addEvent({
        delay: 12, repeat: Math.max(0, full.length - 1),
        callback: () => { i += 1; this.bodyText.setText(full.slice(0, i)); sfx.blip(speaker, full[i - 1]); if (i >= full.length) done(); },
      });
      this.skipFn = done;
    });
  }

  // A passing notice (errors, retries) that clears itself after a moment.
  note(text, ms) { this.waiting(text); return this.pause(ms); }

  // The server has finished the night; the reel stays until the player is ready.
  holdReel() {
    return new Promise((resolve) => {
      this.speakerText.setText("");
      this.bodyText.setText("Morning comes to Glenmorrow. Press space when you are ready to go down.").setColor(COLORS.bright);
      this.hintText.setVisible(true);
      this.skipFn = () => { this.skipFn = null; this.hintText.setVisible(false); resolve(); };
    });
  }

  skip() { if (this.skipFn) this.skipFn(); }
  pause(ms) { return new Promise((r) => this.time.delayedCall(ms, r)); }

  // ---- seat visuals ---------------------------------------------------------

  clearMarkers() { for (const s of Object.values(this.seats)) { s.marker.setText(""); s.ring.setVisible(false); } }
  highlight(ids, on = true) { for (const id of ids) this.seats[id] && this.seats[id].ring.setVisible(on); }
  setMarker(id, text, color = COLORS.gold) { const s = this.seats[id]; if (s) s.marker.setText(text).setColor(color); }

  markBanished(id, role, murdered = false) {
    const s = this.seats[id];
    if (!s) return;
    s.alive = false;
    s.sprite.setTexture("chair-empty").setAlpha(0.8);
    s.name.setColor(COLORS.dim);
    s.tag.setText(murdered ? "MURDERED" : role ? role.toUpperCase() : "banished").setColor(role === "traitor" ? COLORS.bad : COLORS.good);
    s.marker.setText("");
    s.ring.setVisible(false);
  }

  clearCards() { for (const c of this.cards) c.destroy(); this.cards = []; }

  // ---- the mission board ----------------------------------------------------

  // What the board may show: only what has been played out on screen so far,
  // folded from the shown events (the snapshot's view runs ahead of the
  // dialogue and would give away a mission's result or a banishment early).
  boardModel() {
    const m = { day: 1, score: { loyal: 0, traitor: 0 }, missions: [], gone: [], play: null, over: false };
    for (const e of this.snap.events) {
      if (e.seq > this.shownSeq) break;
      switch (e.type) {
        case "day": m.day = e.day; m.play = null; break;
        case "leader": m.play = { leader: e.leader, rejected: 0, team: null }; break;
        case "propose": m.play = { rejected: 0, ...(m.play || {}), leader: e.leader, team: null }; break;
        case "teamVote":
          m.play ||= { leader: e.leader, rejected: 0, team: null };
          if (e.approved) m.play.team = e.team;
          else {
            m.play.rejected += 1;
            if (e.thirdRejection) { m.missions.push({ day: m.day, result: "rejected" }); m.play = null; }
          }
          if (e.score) m.score = { ...e.score };
          break;
        case "mission": m.missions.push({ day: m.day, team: e.team, result: e.result, sabotages: e.sabotages }); m.score = { ...e.score }; m.play = null; break;
        case "banished": m.gone.push({ line: `D${m.day}  ${e.id} · ${e.role}`, bad: e.role === "traitor" }); break;
        case "murder": m.gone.push({ line: `N${m.day}  ${e.id} · murdered`, bad: false }); break;
        case "over": m.over = true; break;
        default: break;
      }
    }
    return m;
  }

  // Every mission so far (team, result), the one in play and who has gone,
  // so the table can be read without opening the journal.
  refreshBoard() {
    for (const t of this.boardTexts) t.destroy();
    this.boardTexts = [];
    const v = this.boardModel();
    const X = BOARD_X + 8, maxY = BOARD_Y + BOARD_H - 14;
    const text = (y, str, color, extra = {}) => {
      const t = this.add.text(X, y, str, { fontFamily: FONT, fontSize: "11px", color, wordWrap: { width: BOARD_W - 16 }, lineSpacing: 2, ...extra });
      this.boardTexts.push(t);
      return t;
    };
    text(BOARD_Y + 8, "MISSIONS", COLORS.gold, { fontStyle: "bold", fontSize: "12px" });
    text(BOARD_Y + 24, `loyal ${v.score.loyal} · traitors ${v.score.traitor}`, COLORS.dim, { fontSize: "10px", wordWrap: { width: 300 } });
    let y = BOARD_Y + 44;
    const done = v.missions;
    done.forEach((m, i) => {
      if (y > maxY - 30) return;
      const forfeit = m.result === "rejected";
      const head = text(y, `${i + 1}  Day ${m.day}`, COLORS.text, { fontStyle: "bold" });
      y += head.height + 1;
      if (!forfeit) { const t = text(y, m.team.join(", "), COLORS.dim); y += t.height + 1; }
      const r = text(y, m.result === "success" ? "SUCCESS" : forfeit ? "FORFEIT · 3 rejections" : `FAILED · ${m.sabotages} sabotage${m.sabotages === 1 ? "" : "s"}`,
        m.result === "success" ? COLORS.good : COLORS.bad, { fontStyle: "bold" });
      y += r.height + 8;
    });
    if (v.play && !v.over && y < maxY - 30) {
      const head = text(y, `${done.length + 1}  Day ${v.day}  · in play`, COLORS.text, { fontStyle: "bold" });
      y += head.height + 1;
      const p = v.play;
      const t = text(y, p.team ? `${p.team.join(", ")} on the mission` : `${p.leader} leads` + (p.rejected ? ` · ${p.rejected} rejected` : ""), COLORS.dim);
      y += t.height + 8;
    }
    const gone = v.gone;
    if (gone.length && y < maxY - 30) {
      text(y + 2, "GONE", COLORS.gold, { fontStyle: "bold", fontSize: "11px" });
      y += 18;
      for (const o of gone) {
        if (y > maxY - 10) break;
        const t = text(y, o.line, o.bad ? COLORS.bad : COLORS.dim, { fontSize: "10px" });
        y += t.height + 2;
      }
    }
  }

  // ---- showing events ------------------------------------------------------

  async show(e) {
    const v = this.snap.view;
    switch (e.type) {
      case "day":
        this.nightShown = false;
        if (this.snap.me.alive) return "castle";
        this.clearMarkers(); this.clearCards();
        music.play("table");
        await this.say("", `Day ${e.day}. ${e.alive.length} guests remain${e.leader ? `; ${e.leader} will lead` : ""}. You watch from the gallery.`);
        return null;
      case "leader":
        this.clearMarkers(); this.clearCards();
        this.status.setText(`The Great Hall · mission ${v.score.loyal + v.score.traitor + 1}`);
        music.play("table");
        this.setMarker(e.leader, "LEADER");
        await this.say("", `${e.leader} leads today's mission: a team of ${e.size}.`);
        return null;
      case "propose":
        this.clearMarkers();
        this.setMarker(e.leader, "LEADER");
        this.highlight(e.team);
        await this.say(e.leader, e.reason ? `${e.reason}  (${listOf(e.team)})` : `I propose ${listOf(e.team)}.`);
        return null;
      case "teamVote": {
        for (const id of e.order) {
          const aye = e.votes[id];
          this.setMarker(id, aye ? "✓" : "✗", aye ? COLORS.good : COLORS.bad);
          sfx.vote();
          if (e.remarks[id]) await this.say(id, e.remarks[id]); else await this.pause(250);
        }
        const ayes = e.order.filter((id) => e.votes[id]).length;
        if (e.approved) sfx.approve(); else sfx.reject();
        await this.say("", `${ayes} for, ${e.order.length - ayes} against. The team is ${e.approved ? "approved" : "rejected"}.`);
        if (e.thirdRejection) {
          await this.say("", e.forfeit === "fail"
            ? "That is three rejections in a row. The mission is forfeit and counts as a failure."
            : "That is three rejections in a row. The castle cannot agree a team, and the traitors have won.");
          this.registry.set("hud", { text: hudText(this.snap) });
        }
        if (!e.approved) this.clearMarkers();
        return null;
      }
      case "mission": {
        for (const id of e.order || []) this.setMarker(id, "");
        await this.say("", `${listOf(e.team)} set out on the mission...`);
        const cards = [...Array(e.team.length - e.sabotages).fill("card-success"), ...Array(e.sabotages).fill("card-sabotage")];
        const startX = CX - ((cards.length - 1) * 60) / 2;
        cards.forEach((_, i) => this.cards.push(this.add.image(startX + i * 60, CY, "card-back").setScale(4)));
        await this.pause(700);
        for (let i = 0; i < cards.length; i++) {
          this.cards[i].setTexture(cards[i]);
          if (cards[i] === "card-sabotage") sfx.sabotage(); else sfx.card();
          await this.pause(cards[i] === "card-sabotage" ? 900 : 500);
        }
        this.registry.set("hud", { text: hudText(this.snap) });
        if (e.result === "fail") sfx.fail(); else sfx.success();
        await this.say("", e.result === "fail"
          ? `The mission FAILS. ${e.sabotages} sabotage card${e.sabotages === 1 ? "" : "s"}. Missions: loyal ${e.score.loyal}, traitors ${e.score.traitor}.`
          : `The mission succeeds. Every card was success. Missions: loyal ${e.score.loyal}, traitors ${e.score.traitor}.`);
        return null;
      }
      case "roundTable":
        this.clearMarkers();
        this.status.setText("The Great Hall · the round table");
        music.play("roundtable");
        await this.say("", "The round table. Each guest speaks in turn, then everyone votes to banish one of their number.");
        return null;
      case "statement":
        this.clearMarkers();
        this.highlight([e.id]);
        await this.say(e.id, e.text);
        return null;
      case "banishVote": {
        this.clearMarkers(); this.clearCards();
        for (const id of e.order) {
          this.setMarker(id, "→ " + e.votes[id], COLORS.bad);
          sfx.vote();
          await this.say(id, e.reasons[id] ? `${e.votes[id]}. ${e.reasons[id]}` : `I vote ${e.votes[id]}.`);
        }
        const tally = Object.entries(e.tally).sort((a, b) => b[1] - a[1]).map(([id, c]) => `${id} ${c}`).join(", ");
        await this.say("", `The votes: ${tally}.`);
        return null;
      }
      case "tie":
        this.clearMarkers();
        this.highlight(e.candidates);
        sfx.tie();
        await this.say("", `A tie between ${listOf(e.candidates)}. They fall silent while the rest of the table votes again.`);
        return null;
      case "revote": {
        for (const id of e.order) {
          this.setMarker(id, "→ " + e.votes[id], COLORS.bad);
          sfx.vote();
          await this.say(id, `${e.votes[id]}.`);
        }
        if (e.drawnByLot) await this.say("", "Tied again. Lots are drawn.");
        return null;
      }
      case "banished": {
        this.clearMarkers();
        this.highlight([e.id]);
        sfx.banish();
        await this.say("", `${e.id} is banished${e.byLot ? " by lot" : ` with ${e.count} votes`}.`);
        this.markBanished(e.id, e.role);
        if (e.role === "traitor") sfx.unmaskTraitor(); else sfx.unmaskLoyal();
        await this.say("", `${e.id} was ${e.role.toUpperCase()}.`);
        if (e.id === this.me) this.game.events.emit("ui:toast", "You have been banished. You will watch the rest unfold from the gallery.");
        return null;
      }
      case "night":
        this.nightShown = true;
        this.clearMarkers();
        music.play("night");
        this.status.setText("The Great Hall · night");
        if (this.snap.me.role !== "traitor" || !this.snap.me.alive) {
          await this.say("", "Night falls over Glenmorrow. The guests retire to their chambers to turn the day over, and somewhere in the dark the traitors confer.");
        } else if (this.snap.me.fellows.some((id) => this.seats[id]?.alive)) {
          await this.say("", "Night falls over Glenmorrow. The guests retire to their chambers. When the castle is quiet you will climb to the turret, where your fellow traitors will be waiting.");
        } else {
          await this.say("", "Night falls over Glenmorrow. The guests retire to their chambers. You are the last traitor in the castle; there is nobody left to meet in the turret, and the night's work is yours alone.");
        }
        return null;
      case "murder":
        this.clearMarkers(); this.clearCards();
        this.status.setText("The Great Hall · dawn");
        this.highlight([e.id]);
        sfx.murder();
        await this.say("", e.id === this.me
          ? "You do not wake. In the night the traitors came for you."
          : `Dawn. ${e.id} does not come down to breakfast. ${e.id} has been murdered in the night.`);
        this.markBanished(e.id, "loyal", true);
        await this.say("", e.id === this.me ? "You were LOYAL, and now the table knows it." : `${e.id} was LOYAL: the traitors only kill the loyal.`);
        if (e.id === this.me) this.game.events.emit("ui:toast", "You have been murdered. You will watch the rest unfold from the gallery.");
        return null;
      case "over":
        return "gameover";
      default:
        return null;
    }
  }

  // ---- asking the human ----------------------------------------------------

  button(x, y, label, cb, enabled = true) {
    const t = this.add.text(x, y, ` ${label} `, {
      fontFamily: FONT, fontSize: "15px", color: enabled ? COLORS.text : COLORS.dim,
      backgroundColor: enabled ? "#2a2f3f" : "#15171e", padding: { x: 8, y: 6 },
    }).setOrigin(1, 1);
    if (enabled) {
      t.setInteractive({ useHandCursor: true })
        .on("pointerover", () => t.setColor(COLORS.bright))
        .on("pointerout", () => t.setColor(COLORS.text))
        .on("pointerdown", () => { sfx.click(); cb(); });
    }
    this.buttons.push(t);
    return t;
  }

  clearButtons() { for (const b of this.buttons) b.destroy(); this.buttons = []; this.onSeatClick = null; }

  instruct(text) {
    this.speakerText.setText("You");
    this.bodyText.setText(text).setColor(COLORS.bright);
    this.hintText.setVisible(false);
  }

  async askHuman(p) {
    this.clearButtons();
    switch (p.type) {
      case "propose": {
        const team = await this.pickSeats(p.candidates, p.size, `You lead today. Choose ${p.size} guests for the mission (click the seats, yourself included if you like).`);
        const reason = await ask(this, { placeholder: "Say a word to the table about your choice (optional, Esc to skip)" });
        return { type: "propose", team, reason: reason || "" };
      }
      case "teamVote": {
        this.highlight(p.team);
        this.instruct(`${p.leader} proposes ${listOf(p.team)}. Approve or reject?`);
        const approve = await new Promise((resolve) => {
          this.button(W - 180, PANEL_Y + PANEL_H - 14, "Approve", () => resolve(true));
          this.button(W - 60, PANEL_Y + PANEL_H - 14, "Reject", () => resolve(false));
        });
        this.clearButtons();
        const remark = await ask(this, { placeholder: "A remark for the table (optional, Esc to skip)" });
        return { type: "teamVote", approve, remark: remark || "" };
      }
      case "missionCard": {
        this.instruct(p.canSabotage
          ? "You are on the mission. Play your card in secret: success, or sabotage."
          : "You are on the mission. As a loyal guest you can only play success.");
        const card = await new Promise((resolve) => {
          this.button(W - 180, PANEL_Y + PANEL_H - 14, "Success", () => resolve("success"));
          this.button(W - 60, PANEL_Y + PANEL_H - 14, "Sabotage", () => resolve("sabotage"), p.canSabotage);
        });
        this.clearButtons();
        return { type: "missionCard", card };
      }
      case "statement": {
        this.clearMarkers();
        this.highlight([this.me]);
        this.instruct("Your turn to speak. Whom do you suspect, whom do you trust, and why?");
        const text = await ask(this, { placeholder: "Your statement to the table", required: true });
        return { type: "statement", text };
      }
      case "banishVote":
      case "revote": {
        this.clearMarkers();
        this.highlight(p.candidates);
        const [target] = await this.pickSeats(p.candidates, 1, p.type === "revote"
          ? `The vote is tied. Choose between ${listOf(p.candidates)}.`
          : "Vote to banish one guest. Click a seat, then confirm.");
        const reason = await ask(this, { placeholder: "Your reason, for the record (optional, Esc to skip)" });
        return { type: p.type, target, reason: reason || "" };
      }
      case "conclave": {
        this.clearMarkers();
        this.status.setText("The turret · night");
        const one = p.fellows.length === 1;
        if (!this.turret) {
          this.turret = new TurretView(this, p.fellows, `The turret. ${listOf(p.fellows)} ${one ? "has" : "have"} been waiting.`);
          music.play("turret");
          this.conclaveSeen = 0;
          await this.say("", `You climb the turret stair in the dark. ${listOf(p.fellows)} ${one ? "is" : "are"} there already, and nobody else can hear you here.`
            + (p.murder.length ? ` Before dawn one loyal guest will die. ${one ? "Your fellow" : "Your fellows"} will give you their advice, but the choice is yours: you will name the victim yourself after the meeting.` : ""));
        }
        for (const l of p.lines.slice(this.conclaveSeen || 0)) if (l.speaker !== this.me) await this.say(l.speaker, l.text);
        this.conclaveSeen = p.lines.length;
        if (p.closed) {
          await this.say("", "The candle is pinched out, and you slip back down to your chambers one at a time.");
          return { type: "conclave", ack: true };
        }
        if (p.turnsLeft <= 0) {
          await this.say("", "The candle is nearly out. It is time to go down.");
          return { type: "conclave", end: true };
        }
        this.instruct(`Speak to your fellow${one ? "" : "s"}. The candle has ${p.turnsLeft} more ${p.turnsLeft === 1 ? "word" : "words"} in it; press Esc when you are done.`);
        const text = await ask(this, { placeholder: "What you say in the turret (Esc to retire for the night)" });
        if (text == null || !text.trim()) return { type: "conclave", end: true };
        return { type: "conclave", text };
      }
      case "murder": {
        this.clearMarkers();
        this.status.setText("The Great Hall · the dead of night");
        const leans = Object.entries(p.leans || {}).map(([id, t]) => `${id} advises ${t}`).join("; ");
        const [target] = await this.pickSeats(p.candidates, 1,
          `One loyal guest dies before dawn, and the choice is yours. ${leans ? `${leans}. ` : ""}Click the guest who will not see the morning, then confirm.`);
        return { type: "murder", target };
      }
      default:
        throw new Error("unknown request " + p.type);
    }
  }

  pickSeats(candidates, count, text) {
    return new Promise((resolve) => {
      const chosen = [];
      const render = () => {
        this.clearButtons();
        for (const id of Object.keys(this.seats)) this.seats[id].ring.setVisible(chosen.includes(id));
        for (const id of candidates) this.setMarker(id, chosen.includes(id) ? "●" : "○", chosen.includes(id) ? COLORS.bright : COLORS.dim);
        this.instruct(`${text}  Chosen: ${listOf(chosen)}.`);
        this.button(W - 60, PANEL_Y + PANEL_H - 14, "Confirm", () => { this.clearButtons(); this.clearMarkers(); resolve([...chosen]); }, chosen.length === count);
        this.onSeatClick = (id) => {
          if (!candidates.includes(id)) return;
          const i = chosen.indexOf(id);
          if (i >= 0) chosen.splice(i, 1);
          else { if (count === 1) chosen.length = 0; if (chosen.length < count) chosen.push(id); }
          render();
        };
      };
      render();
    });
  }
}
