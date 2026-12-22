import Phaser from "phaser";
import { api } from "../api.js";
import { COLORS, FONT } from "../state.js";
import { music } from "../audio.js";

export default class GameOverScene extends Phaser.Scene {
  constructor() { super("gameover"); }

  create() {
    const snap = this.registry.get("snap");
    const over = [...snap.events].reverse().find((e) => e.type === "over") || { winner: snap.view.winner, roles: {}, score: snap.view.score };
    const me = snap.me;
    const won = over.winner === me.role;
    this.game.events.emit("ui:prompt", null);
    music.play(won ? "victory" : "defeat");

    this.add.text(480, 110, over.winner === "loyal" ? "THE LOYAL WIN" : "THE TRAITORS WIN", {
      fontFamily: FONT, fontSize: "44px", color: over.winner === "loyal" ? COLORS.good : COLORS.bad, fontStyle: "bold",
    }).setOrigin(0.5);
    this.add.text(480, 165, over.conceded ? "You conceded." : won ? "Your side carried the day." : "Your side was undone.", { fontFamily: FONT, fontSize: "18px", color: COLORS.text }).setOrigin(0.5);
    const why = over.allBanished ? "Every traitor has been banished. " : over.parity ? "The traitors are as many as the loyal guests left. " : "";
    this.add.text(480, 200, `${why}Missions: loyal ${over.score.loyal}, traitors ${over.score.traitor}`, { fontFamily: FONT, fontSize: "15px", color: COLORS.dim }).setOrigin(0.5);

    const players = snap.view.players;
    const killed = new Set((snap.view.murdered || []).map((m) => m.id));
    const lines = players.map((p) => {
      const role = over.roles[p.id] || p.role || "?";
      return `${p.id.padEnd(10)} ${role.toUpperCase().padEnd(8)} ${p.alive ? "" : killed.has(p.id) ? "murdered" : "banished"}`;
    });
    this.add.text(480, 350, lines.join("\n"), { fontFamily: FONT, fontSize: "17px", color: COLORS.text, lineSpacing: 8 }).setOrigin(0.5);

    const hint = this.add.text(480, 540, "Press R for a new game · J to read the record", { fontFamily: FONT, fontSize: "15px", color: COLORS.gold }).setOrigin(0.5);
    this.tweens.add({ targets: hint, alpha: 0.4, yoyo: true, repeat: -1, duration: 800 });
    this.input.keyboard.on("keydown-R", async () => {
      try { await api.reset(); } catch {}
      location.reload();
    });
  }
}
