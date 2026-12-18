import Phaser from "phaser";
import { api } from "../api.js";
import { ask } from "../input.js";
import { setSnap, listOf, COLORS, FONT } from "../state.js";
import { music, sfx } from "../audio.js";

const HARD_KEY = "traitors-hard";

const BLURB = [
  "A storm has closed the roads to Glenmorrow Castle. Nine guests, one long table,",
  "and three of you are traitors.",
  "",
  "Each day the leader names a team for a mission. Everyone votes. The team plays its",
  "cards in secret, and a single act of sabotage fails the mission. Then the round",
  "table: everyone speaks, everyone votes, and one guest is banished and unmasked.",
  "",
  "First to three missions wins. Talk to the guests in the morning. Trust nobody.",
].join("\n");

export default class TitleScene extends Phaser.Scene {
  constructor() { super("title"); }

  create() {
    this.add.text(480, 90, "TRAITORS", { fontFamily: FONT, fontSize: "56px", color: COLORS.bright, fontStyle: "bold" }).setOrigin(0.5);
    this.add.text(480, 140, "at Glenmorrow Castle", { fontFamily: FONT, fontSize: "20px", color: COLORS.gold }).setOrigin(0.5);
    this.add.text(480, 290, BLURB, { fontFamily: FONT, fontSize: "15px", color: COLORS.text, align: "center", lineSpacing: 6 }).setOrigin(0.5);
    this.status = this.add.text(480, 470, "Type your name and press Enter.", { fontFamily: FONT, fontSize: "17px", color: COLORS.gold }).setOrigin(0.5);
    this.add.text(480, 560, "arrows/WASD move · E talk and interact · J journal · M sound", { fontFamily: FONT, fontSize: "13px", color: COLORS.dim }).setOrigin(0.5);
    music.play("title");
    this.makeHardSwitch();
    this.askName();
  }

  // Hard mode: the other guests know the strategy notes. Click it, or press
  // Tab while typing your name; remembered between visits.
  makeHardSwitch() {
    this.hard = localStorage.getItem(HARD_KEY) === "1";
    this.hardText = this.add.text(480, 505, "", { fontFamily: FONT, fontSize: "14px", color: COLORS.dim })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    const show = () => this.hardText.setText(this.hard
      ? "Guests: SHARP (hard mode, they know the tricks)   ·   Tab to change"
      : "Guests: ordinary   ·   Tab for hard mode")
      .setColor(this.hard ? COLORS.bad : COLORS.dim);
    this.toggleHard = () => {
      if (!this.hardText.active) return;
      this.hard = !this.hard;
      localStorage.setItem(HARD_KEY, this.hard ? "1" : "0");
      sfx.click();
      show();
    };
    this.hardText.on("pointerdown", () => { this.toggleHard(); document.getElementById("chat-input")?.focus(); });
    this.onTab = (e) => { if (e.key === "Tab") { e.preventDefault(); this.toggleHard(); } };
    window.addEventListener("keydown", this.onTab, true);
    this.events.once("shutdown", () => window.removeEventListener("keydown", this.onTab, true));
    show();
  }

  async askName() {
    const name = await ask(this, { placeholder: "Your name", required: true });
    sfx.confirm();
    this.status.setText("Dealing the roles...");
    try {
      const snap = await api.newGame(name, { hardMode: this.hard });
      window.removeEventListener("keydown", this.onTab, true);
      this.hardText.destroy();
      setSnap(this, snap);
      this.registry.set("shownSeq", 0);
      this.showRole(snap);
    } catch (e) {
      this.status.setText("(" + e.message + ")  Try again.").setColor(COLORS.bad);
      this.time.delayedCall(800, () => { this.status.setColor(COLORS.gold); this.askName(); });
    }
  }

  showRole(snap) {
    const me = snap.me;
    const lines = me.role === "traitor"
      ? [`${me.id}, you are a TRAITOR.`, `Your fellow traitors are ${listOf(me.fellows)}.`, "Sabotage missions. Survive the round table. Trust only each other."]
      : [`${me.id}, you are LOYAL.`, "Three of the other guests are traitors.", "Find them before three missions fail."];
    this.status.setText(lines.join("\n")).setColor(me.role === "traitor" ? COLORS.bad : COLORS.good).setAlign("center");
    if (me.role === "traitor") sfx.roleTraitor(); else sfx.roleLoyal();
    const hint = this.add.text(480, 530, "Press E to enter the castle", { fontFamily: FONT, fontSize: "15px", color: COLORS.text }).setOrigin(0.5);
    this.tweens.add({ targets: hint, alpha: 0.3, yoyo: true, repeat: -1, duration: 700 });
    const go = () => { this.scene.launch("ui"); this.scene.start("castle"); };
    this.input.keyboard.once("keydown-E", go);
    this.input.keyboard.once("keydown-ENTER", go);
    this.input.keyboard.once("keydown-SPACE", go);
  }
}
