import Phaser from "phaser";
import { makeAllArt } from "../art.js";
import { api } from "../api.js";
import { setSnap, lastDaySeq, COLORS, FONT } from "../state.js";

export default class BootScene extends Phaser.Scene {
  constructor() { super("boot"); }

  create() {
    makeAllArt(this);
    const msg = this.add.text(480, 320, "Loading...", { fontFamily: FONT, fontSize: "16px", color: COLORS.dim }).setOrigin(0.5);
    api.state().then((snap) => {
      if (snap.none) { this.scene.start("title"); return; }
      setSnap(this, snap);
      // After a refresh, today's events replay from the start of the day.
      this.registry.set("shownSeq", lastDaySeq(snap.events));
      this.scene.launch("ui");
      if (snap.view.phase === "over") this.scene.start("gameover");
      else if (snap.pending && snap.pending.type === "morning" && snap.me.alive) this.scene.start("castle");
      else this.scene.start("table");
    }).catch((e) => {
      msg.setText("Could not reach the game server.\n" + e.message + "\n\nIs `npm run dev` running?").setColor(COLORS.bad).setAlign("center");
    });
  }
}
