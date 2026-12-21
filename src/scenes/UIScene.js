// Overlay shared by the castle and the table: HUD, room label, toasts,
// the private-conversation box, and the journal.

import Phaser from "phaser";
import { api } from "../api.js";
import { ask, isTyping, cancel } from "../input.js";
import { listOf, COLORS, FONT } from "../state.js";
import { sfx } from "../audio.js";
import { CloseUp } from "../portrait.js";

const W = 960;
const H = 640;
const TYPE_MS = 14;

const wrap = (s, n) => (s.length <= n ? [s] : s.replace(new RegExp(`(.{1,${n}})(\\s+|$)`, "g"), "$1\n").trimEnd().split("\n"));

export default class UIScene extends Phaser.Scene {
  constructor() { super("ui"); }

  create() {
    this.prompt = this.add.text(W / 2, H - 14, "", { fontFamily: FONT, fontSize: "16px", color: COLORS.text })
      .setOrigin(0.5, 1).setShadow(0, 2, "#101014", 0, true, true);
    this.roomLabel = this.add.text(14, 10, "", { fontFamily: FONT, fontSize: "14px", color: COLORS.gold })
      .setShadow(0, 2, "#101014", 0, true, true);
    this.hud = this.add.text(W - 110, 10, "", { fontFamily: FONT, fontSize: "13px", color: COLORS.dim, align: "right" })
      .setOrigin(1, 0).setShadow(0, 2, "#101014", 0, true, true);
    this.toast = this.add.text(W / 2, 44, "", { fontFamily: FONT, fontSize: "17px", color: COLORS.bright, align: "center", wordWrap: { width: 800 } })
      .setOrigin(0.5, 0).setShadow(0, 2, "#101014", 0, true, true).setAlpha(0);
    this.hint = this.add.text(W - 12, H - 12, "arrows/WASD move · E talk · J journal", { fontFamily: FONT, fontSize: "12px", color: COLORS.dim }).setOrigin(1, 1);

    // conversation box
    this.box = this.add.container(0, 0).setVisible(false);
    const panel = this.add.graphics();
    panel.fillStyle(COLORS.panel, 0.95).fillRect(20, H - 250, W - 40, 230);
    panel.lineStyle(2, 0xe8e4da, 1).strokeRect(20, H - 250, W - 40, 230);
    // the guest's face is in the close-up above the box (src/portrait.js)
    this.speakerText = this.add.text(44, H - 238, "", { fontFamily: FONT, fontSize: "16px", color: COLORS.gold, fontStyle: "bold" });
    this.pageText = this.add.text(44, H - 212, "", { fontFamily: FONT, fontSize: "17px", color: COLORS.text, wordWrap: { width: W - 108 }, lineSpacing: 5 });
    this.moreMarker = this.add.text(W - 40, H - 40, "▼", { fontFamily: FONT, fontSize: "16px", color: COLORS.gold }).setOrigin(1, 1).setVisible(false);
    this.box.add([panel, this.speakerText, this.pageText, this.moreMarker]);

    // journal
    this.journal = this.add.container(0, 0).setVisible(false);
    const jPanel = this.add.graphics();
    jPanel.fillStyle(COLORS.panel, 0.97).fillRect(120, 60, W - 240, H - 120);
    jPanel.lineStyle(2, 0xb08d57, 1).strokeRect(120, 60, W - 240, H - 120);
    this.journalTitle = this.add.text(140, 76, "THE RECORD", { fontFamily: FONT, fontSize: "18px", color: COLORS.gold, fontStyle: "bold" });
    this.journalTabs = this.add.text(140, 98, "", { fontFamily: FONT, fontSize: "12px", color: COLORS.dim });
    this.journalRole = this.add.text(W - 140, 80, "", { fontFamily: FONT, fontSize: "13px", color: COLORS.dim }).setOrigin(1, 0);
    this.journalText = this.add.text(140, 118, "", { fontFamily: FONT, fontSize: "13px", color: COLORS.text, lineSpacing: 3 });
    this.journalHint = this.add.text(W - 140, H - 78, "", { fontFamily: FONT, fontSize: "12px", color: COLORS.dim }).setOrigin(1, 1);
    this.journal.add([jPanel, this.journalTitle, this.journalTabs, this.journalRole, this.journalText, this.journalHint]);
    this.journalOffset = 0;
    this.journalPage = 0; // 0 the record, 1 the table (vote grid), 2 whispers
    this.gridRow = 0;
    this.input.keyboard.addCapture(Phaser.Input.Keyboard.KeyCodes.TAB);

    this.pages = [];
    this.pageIndex = 0;
    this.typing = null;
    this.conversing = false;
    this.convo = null;
    this.awaitingReply = false;

    const g = this.game.events;
    g.on("ui:prompt", (text) => this.prompt.setText(text || ""));
    g.on("ui:room", (name) => this.roomLabel.setText(name || ""));
    g.on("ui:toast", (text) => this.showToast(text));
    g.on("ui:converse", (cfg) => this.openConversation(cfg));
    g.on("ui:hint", (text) => this.hint.setText(text || ""));

    this.input.keyboard.on("keydown-E", () => { if (!isTyping()) this.advance(); });
    this.input.keyboard.on("keydown-SPACE", () => { if (!isTyping()) this.advance(); });
    this.input.keyboard.on("keydown-ENTER", () => { if (!isTyping()) this.advance(); });
    this.input.on("pointerdown", () => { if (!isTyping() && this.conversing) this.advance(); });
    this.input.keyboard.on("keydown-J", () => { if (!isTyping()) this.toggleJournal(); });
    this.input.keyboard.on("keydown-ESC", () => { if (!isTyping() && this.journal.visible) this.toggleJournal(); });
    this.input.keyboard.on("keydown-TAB", () => { if (this.journal.visible && !isTyping()) { this.journalPage = (this.journalPage + 1) % 3; this.openPage(); } });
    this.input.keyboard.on("keydown-UP", () => { if (this.journal.visible) (this.journalPage === 1 ? this.moveGridRow(-1) : this.scrollJournal(-3)); });
    this.input.keyboard.on("keydown-DOWN", () => { if (this.journal.visible) (this.journalPage === 1 ? this.moveGridRow(1) : this.scrollJournal(3)); });
    this.input.keyboard.on("keydown-LEFT", () => { if (this.journal.visible && this.journalPage === 1) this.nudgeSuspicion(-1); });
    this.input.keyboard.on("keydown-RIGHT", () => { if (this.journal.visible && this.journalPage === 1) this.nudgeSuspicion(1); });
  }

  update() {
    const hud = this.registry.get("hud");
    if (hud && hud.text !== this.hud.text) this.hud.setText(hud.text);
  }

  showToast(text) {
    this.toast.setText(text).setAlpha(1);
    sfx.toast();
    this.tweens.killTweensOf(this.toast);
    this.tweens.add({ targets: this.toast, alpha: 0, delay: 3200, duration: 700 });
  }

  // ---- journal ----------------------------------------------------------

  recordLines(snap) {
    const lines = [];
    for (const line of (snap.record || "").split("\n")) lines.push(...wrap(line, 78));
    return lines;
  }

  // Everyone's votes at a glance, the tracker you would keep on paper, plus
  // your own suspicion score per guest.
  gridRows(snap) {
    const v = snap.view;
    const players = [...v.players].sort((a, b) => a.seat - b.seat);
    const cols = [];
    const perDay = {};
    for (const m of v.missions) (perDay[m.day] ||= []).push(m);
    for (const [day, ms] of Object.entries(perDay)) {
      ms.forEach((m, i) => cols.push({
        head: `${day}${ms.length > 1 ? "abc"[i] || "" : ""}`,
        cell: (p) => {
          if (!(p.id in m.votes)) return "";
          const on = m.team.includes(p.id);
          const body = on ? (m.result === "success" ? "ok" : m.result === "fail" ? "XX" : "tm") : (m.votes[p.id] ? "y" : "n");
          return (m.leader === p.id ? "*" : "") + body;
        },
      }));
      const b = v.banished.find((r) => r.day === Number(day));
      if (b) cols.push({ head: `B${day}`, cell: (p) => (b.votes[p.id] ? b.votes[p.id].slice(0, 4) : "") });
    }
    return { players, cols };
  }

  gridLines(snap) {
    const { players, cols } = this.gridRows(snap);
    const grid = snap.grid || {};
    const name = (p) => (p.alive ? p.id : `${p.id}(${p.role === "traitor" ? "T" : "L"})`).padEnd(11);
    const lines = [
      "  " + "Guest".padEnd(11) + "Susp " + cols.map((c) => c.head.padEnd(5)).join(""),
      "",
    ];
    players.forEach((p, i) => {
      const susp = p.id === snap.me.id ? "you  " : p.alive ? String(grid[p.id] ?? "-").padEnd(5) : "out  ";
      lines.push((i === this.gridRow ? "> " : "  ") + name(p) + susp + cols.map((c) => c.cell(p).padEnd(5)).join(""));
    });
    lines.push("", "Columns are mission proposals by day, then B = banishment votes.",
      "* led · y/n voted for/against the team · ok/XX on a team that succeeded/failed · tm on a rejected team.",
      "Susp is your own score, 0 surely loyal to 10 surely a traitor; nobody else sees it.");
    return lines;
  }

  whisperLines(snap) {
    const lines = ["Overheard about the castle:"];
    const w = snap.whispers || [];
    if (!w.length) lines.push("  nothing yet. Guests talking in low voices can be overheard if you stand close.");
    for (const o of w) lines.push(...wrap(`  Day ${o.day}, ${o.place}. ${o.speaker} to ${o.to}: "${o.text}"`, 78));
    if (snap.conclaves?.length) {
      lines.push("", "The conclave in the turret:");
      for (const c of snap.conclaves) {
        lines.push(`  Night of day ${c.day}:`);
        for (const l of c.lines) lines.push(...wrap(`    ${l.speaker}: "${l.text}"`, 78));
      }
    }
    return lines;
  }

  toggleJournal() {
    if (!this.journal.visible && this.conversing) return;
    const show = !this.journal.visible;
    this.registry.set("journal", show);
    this.journal.setVisible(show);
    sfx.page();
    if (show) this.openPage();
  }

  openPage() {
    const snap = this.registry.get("snap");
    const me = snap?.me;
    this.journalRole.setText(me ? (me.role === "traitor" ? `You are a TRAITOR with ${listOf(me.fellows)}` : "You are LOYAL") : "");
    const titles = ["THE RECORD", "THE TABLE", "WHISPERS"];
    this.journalTitle.setText(titles[this.journalPage]);
    this.journalTabs.setText(titles.map((t, i) => (i === this.journalPage ? `[${t}]` : ` ${t} `)).join("   ") + "   (Tab)");
    if (!snap) { this.lines = ["(no game)"]; }
    else if (this.journalPage === 0) this.lines = this.recordLines(snap);
    else if (this.journalPage === 1) this.lines = this.gridLines(snap);
    else this.lines = this.whisperLines(snap);
    this.journalHint.setText(this.journalPage === 1 ? "↑↓ guest · ←→ suspicion · J close" : "↑↓ scroll · J close");
    this.journalOffset = this.journalPage === 0 ? Math.max(0, this.lines.length - 28) : 0;
    this.renderJournal();
  }

  moveGridRow(d) {
    const snap = this.registry.get("snap");
    if (!snap) return;
    const n = this.gridRows(snap).players.length;
    this.gridRow = Phaser.Math.Clamp(this.gridRow + d, 0, Math.max(0, n - 1));
    this.openPage();
  }

  nudgeSuspicion(d) {
    const snap = this.registry.get("snap");
    if (!snap) return;
    const p = this.gridRows(snap).players[this.gridRow];
    if (!p || !p.alive || p.id === snap.me.id) return;
    snap.grid ||= {};
    const next = Phaser.Math.Clamp((snap.grid[p.id] ?? 5) + d, 0, 10);
    snap.grid[p.id] = next;
    api.grid(p.id, next);
    this.openPage();
  }

  scrollJournal(d) {
    this.journalOffset = Phaser.Math.Clamp(this.journalOffset + d, 0, Math.max(0, this.lines.length - 28));
    this.renderJournal();
  }

  renderJournal() {
    this.journalText.setText(this.lines.slice(this.journalOffset, this.journalOffset + 28).join("\n"));
  }

  // ---- private conversation ---------------------------------------------

  openConversation({ npcId, speaker, place }) {
    if (this.registry.get("busy") || this.registry.get("journal") || this.conversing) return;
    this.registry.set("busy", true);
    this.conversing = true;
    this.awaitingReply = false;
    this.convo = { npcId, place };
    this.speakerText.setText(speaker);
    if (this.closeUp) this.closeUp.destroy();
    // Lips move while the guest's own words type out (not the bracketed
    // narration, not the "..." of a reply on its way); eyes drop while they think.
    this.closeUp = new CloseUp(this, npcId, place, () => {
      const page = this.pages[this.pageIndex] || "";
      return { talking: !!this.typing && !page.startsWith("(") && page !== "...", thinking: this.awaitingReply };
    });
    this.box.setVisible(true);
    sfx.greet();
    this.showLine(`(${speaker} looks up as you approach.)`);
  }

  showLine(text) {
    this.pages = this.chunkText(text, 5);
    this.pageIndex = 0;
    this.startPage();
  }

  chunkText(text, maxLines) {
    const lines = this.pageText.getWrappedText(text);
    const pages = [];
    for (let i = 0; i < lines.length; i += maxLines) {
      const page = lines.slice(i, i + maxLines).join("\n").trim();
      if (page) pages.push(page);
    }
    return pages.length ? pages : ["..."];
  }

  startPage() {
    const full = this.pages[this.pageIndex];
    this.pageText.setText("");
    this.moreMarker.setVisible(false);
    let i = 0;
    if (this.typing) this.typing.remove();
    this.typing = this.time.addEvent({
      delay: TYPE_MS, repeat: full.length - 1,
      // Narration in brackets has the narrator's voice; the rest is the guest's.
      callback: () => { i += 1; this.pageText.setText(full.slice(0, i)); sfx.blip(full.startsWith("(") ? "" : this.convo && this.convo.npcId, full[i - 1]); if (i >= full.length) this.finishPage(); },
    });
  }

  finishPage() {
    if (this.typing) { this.typing.remove(); this.typing = null; }
    this.pageText.setText(this.pages[this.pageIndex]);
    const last = this.pageIndex >= this.pages.length - 1;
    this.moreMarker.setVisible(!last);
    if (last && this.conversing && !this.awaitingReply) this.promptInput();
  }

  advance() {
    if (!this.conversing) return;
    if (this.typing) { this.finishPage(); return; }
    if (this.pageIndex < this.pages.length - 1) { this.pageIndex += 1; this.startPage(); }
  }

  async promptInput() {
    const text = await ask(this, { placeholder: "Say something… (Esc to step away)" });
    if (!this.conversing) return;
    if (text === null) { this.endConversation(); return; }
    this.awaitingReply = true;
    this.showLine("...");
    try {
      const { npcId, place } = this.convo;
      const data = await api.talk(npcId, text, place);
      this.awaitingReply = false;
      if (this.conversing) this.showLine(data.reply);
    } catch (e) {
      this.awaitingReply = false;
      if (this.conversing) this.showLine("(" + e.message + ")");
    }
  }

  endConversation() {
    if (!this.conversing) return;
    const { npcId } = this.convo;
    this.conversing = false;
    this.awaitingReply = false;
    this.convo = null;
    cancel();
    if (this.typing) { this.typing.remove(); this.typing = null; }
    this.box.setVisible(false);
    if (this.closeUp) { this.closeUp.destroy(); this.closeUp = null; }
    this.registry.set("busy", false);
    this.registry.set("busyCooldownUntil", this.time.now + 300);
    api.endTalk(npcId); // the guest reflects on what was said
  }
}
