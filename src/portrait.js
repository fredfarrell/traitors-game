// The close-up: when the player talks to a guest in the castle, a framed
// head-and-shoulders portrait of them, against the room they are standing
// in, sits above the conversation box. Painted every frame like the night
// reel (same heads, drawn three times larger), so the guest blinks, moves
// their lips while their words are typed out, and looks down while thinking.

import { PALETTES, paletteKey } from "./art.js";
import { head, torso, shade } from "./night.js";

export const CW = 96, CH = 72, CSCALE = 4;

const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };

// ---- the rooms behind them (1 unit = 1 canvas pixel) --------------------------

function stone(c, base = "#5a5d66", line = "#45474f") {
  R(c, 0, 0, CW, CH, base);
  for (let y = 0, row = 0; y < CH; y += 8, row++) {
    R(c, 0, y + 7, CW, 1, line);
    for (let x = row % 2 ? 9 : 0; x < CW; x += 18) R(c, x, y, 1, 7, line);
  }
}

function panelling(c, wood = "#5e4130", dark = "#4a3222", light = "#6e4e3a") {
  R(c, 0, 0, CW, CH, wood);
  for (let x = 2; x < CW; x += 16) { R(c, x, 4, 12, 26, dark); R(c, x + 1, 5, 10, 24, light); R(c, x, 36, 12, 30, dark); R(c, x + 1, 37, 10, 28, light); }
  R(c, 0, 32, CW, 2, dark);
}

function frame(c, x, y, w, h, inner) {
  R(c, x - 2, y - 2, w + 4, h + 4, "#a8861f");
  R(c, x - 1, y - 1, w + 2, h + 2, "#7a5f17");
  R(c, x, y, w, h, inner);
}

function torch(c, x, y, t) {
  R(c, x, y + 4, 3, 8, "#3a3a44"); R(c, x - 1, y + 3, 5, 2, "#3a3a44");
  const f = Math.sin(t * 12 + x) > 0 ? 1 : 0;
  R(c, x, y - 1 + f, 3, 4, "#f2b134"); R(c, x + 1, y - 3 + f, 1, 2, "#ffe08a");
}

const BACKDROPS = {
  "Library": (c) => {
    R(c, 0, 0, CW, CH, "#3c2819");
    for (let y = 2; y < CH; y += 14) {
      R(c, 0, y + 11, CW, 2, "#2e1d12");
      for (let x = 1, i = 0; x < CW - 2; i++) {
        const w = 2 + ((i * 7 + y) % 3), h = 7 + ((i * 5 + y) % 4);
        R(c, x, y + 11 - h, w, h, ["#7d2630", "#2f5d3a", "#3b4b8f", "#8a6a2a", "#5b3a6e"][(i + y) % 5]);
        R(c, x, y + 12 - h, w, 1, "#d9c9a0");
        x += w + 1;
      }
    }
  },
  "Drawing Room": (c) => { panelling(c); frame(c, 6, 6, 18, 14, "#3f5560"); R(c, 8, 14, 14, 6, "#2f5d3a"); frame(c, 74, 8, 14, 18, "#5b3a6e"); },
  "Long Gallery": (c) => {
    R(c, 0, 0, CW, CH, "#6b2a30"); for (let x = 0; x < CW; x += 6) R(c, x, 0, 1, CH, "#5e2329");
    frame(c, 5, 8, 14, 20, "#2b2320"); R(c, 9, 12, 6, 6, "#c9a27a"); R(c, 8, 19, 8, 9, "#26262c");
    frame(c, 77, 8, 14, 20, "#2b2320"); R(c, 81, 12, 6, 6, "#c9a27a"); R(c, 80, 19, 8, 9, "#7d2630");
  },
  "Corridor": (c, t) => { stone(c); torch(c, 8, 18, t); torch(c, 85, 18, t); },
  "Guest Wing": (c) => { R(c, 0, 0, CW, CH, "#4f5d48"); for (let x = 3; x < CW; x += 10) for (let y = 3; y < CH; y += 10) R(c, x, y, 2, 2, "#66755e"); R(c, 0, 40, CW, 2, "#3b4636"); frame(c, 76, 10, 12, 10, "#8aa0b8"); },
  "Kitchens": (c) => {
    R(c, 0, 0, CW, CH, "#cfc6b0"); for (let y = 0; y < CH; y += 6) R(c, 0, y, CW, 1, "#b8ae96"); for (let x = 0; x < CW; x += 6) R(c, x, 0, 1, CH, "#b8ae96");
    R(c, 0, 20, CW, 2, "#5e4130");
    for (const x of [5, 15, 78, 87]) { R(c, x + 2, 12, 1, 8, "#3a3a44"); R(c, x, 20, 6, 5, "#b5652d"); R(c, x - 1, 22, 8, 1, "#8a4b20"); }
  },
  "Great Hall": (c, t) => { stone(c, "#4b4e57", "#373941"); R(c, 6, 0, 14, 30, "#7d2630"); R(c, 6, 30, 7, 4, "#7d2630"); R(c, 10, 10, 6, 6, "#d4af37"); R(c, 76, 0, 14, 30, "#274a73"); R(c, 83, 30, 7, 4, "#274a73"); R(c, 80, 10, 6, 6, "#e8ecef"); torch(c, 12, 44, t); torch(c, 82, 44, t); },
  "Chapel": (c, t) => {
    stone(c, "#5d5a62", "#48464e");
    for (const x0 of [6, 74]) {
      R(c, x0, 6, 16, 36, "#2e2a30");
      const glow = 0.85 + 0.15 * Math.sin(t * 0.6 + x0);
      ["#a8232e", "#2f4f9a", "#d4af37", "#2f7f4a"].forEach((col, i) => R(c, x0 + 2 + (i % 2) * 6, 8 + Math.floor(i / 2) * 16, 6, 14, col));
      R(c, x0 + 7, 8, 2, 32, "#2e2a30"); R(c, x0 + 2, 23, 12, 2, "#2e2a30");
      R(c, x0 + 2, 8, 12, 32, `rgba(255,240,210,${(0.15 * glow).toFixed(2)})`);
    }
  },
  "Armoury": (c) => {
    stone(c, "#55585f", "#404249");
    for (const x0 of [4, 72]) { R(c, x0 + 9, 8, 2, 30, "#c0c8d0"); R(c, x0 + 6, 30, 8, 2, "#7a5230"); R(c, x0 + 3, 8, 14, 2, "#c0c8d0"); }
    R(c, 75, 40, 12, 14, "#7d2630"); R(c, 78, 43, 6, 8, "#d4af37");
  },
  "Garden": (c, t) => {
    R(c, 0, 0, CW, 30, "#8fb3d9"); R(c, 0, 22, CW, 8, "#a9c4e0");
    const cx = (t * 2) % (CW + 30) - 20; R(c, cx, 6, 16, 4, "#eef2f6"); R(c, cx + 4, 4, 8, 2, "#eef2f6");
    R(c, 0, 26, CW, CH - 26, "#2f5d3a");
    for (let x = 0; x < CW; x += 5) for (let y = 28; y < CH; y += 5) R(c, x + ((y / 5) % 2) * 2, y, 2, 2, "#3f7a4a");
    for (const [x, y] of [[8, 40], [84, 36], [14, 56], [80, 58]]) { R(c, x, y, 2, 2, "#d9a441"); R(c, x + 1, y - 1, 1, 1, "#a8232e"); }
  },
};

// ---- the portrait ---------------------------------------------------------------

// Paint guest `id` in `place` at time t. `talking` moves the lips; `thinking`
// drops the eyes.
export function paintCloseUp(c, id, place, t, { talking = false, thinking = false } = {}) {
  const key = paletteKey(id), p = PALETTES[key];
  (BACKDROPS[place] || BACKDROPS.Corridor)(c, t);
  // the room a little darker and a soft shadow behind them, so they stand off the wall
  c.fillStyle = "rgba(0,0,0,0.18)"; c.fillRect(0, 0, CW, CH);
  c.fillStyle = "rgba(0,0,0,0.25)";
  c.beginPath(); c.ellipse(CW / 2 + 3, CH - 4, 34, 40, 0, 0, Math.PI * 2); c.fill();
  c.save();
  c.scale(3, 3);
  const hx = 9, hy = 3 + (talking ? Math.round(Math.sin(t * 9) * 0.3) : 0);
  torso(c, hx, hy, p, 12);
  R(c, hx - 4, hy + 16, 22, 1, shade(p.robe, 1.25));
  // lips move in a ragged rhythm, not a metronome
  const open = talking && Math.sin(t * 17) + Math.sin(t * 29) > 0.2;
  head(c, hx, hy, p, key, { t, down: thinking, open });
  c.restore();
  // a dark edge, like an old miniature
  const g = c.createRadialGradient(CW / 2, CH / 2, CH * 0.45, CW / 2, CH / 2, CW * 0.7);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.45)");
  c.fillStyle = g; c.fillRect(0, 0, CW, CH);
}

// The framed close-up in a scene, redrawn ten times a second. `mood()` is
// asked each frame for { talking, thinking }.
export class CloseUp {
  constructor(scene, id, place, mood, { x = (960 - CW * CSCALE) / 2, y = 94, depth = -1 } = {}) {
    this.scene = scene;
    this.id = id;
    this.place = place;
    this.mood = mood;
    this.t0 = scene.time.now;
    if (!scene.textures.exists("closeup")) scene.textures.createCanvas("closeup", CW, CH);
    this.canvas = scene.textures.get("closeup");
    this.ctx = this.canvas.getContext();
    const w = CW * CSCALE, h = CH * CSCALE;
    this.shade = scene.add.rectangle(480, 0, 960, 390, 0x0d0d12, 0.55).setOrigin(0.5, 0).setDepth(depth - 0.1);
    this.frame = scene.add.graphics().setDepth(depth);
    this.frame.fillStyle(0x000000, 1).fillRect(x - 4, y - 4, w + 8, h + 8);
    this.frame.lineStyle(2, 0xb08d57, 1).strokeRect(x - 4, y - 4, w + 8, h + 8);
    this.image = scene.add.image(x, y, "closeup").setOrigin(0).setScale(CSCALE).setDepth(depth + 0.01);
    this.objects = [this.shade, this.frame, this.image];
    for (const o of this.objects) o.setAlpha(0);
    this.paint();
    this.tick = scene.time.addEvent({ delay: 90, loop: true, callback: () => this.paint() });
    scene.tweens.add({ targets: this.objects, alpha: 1, duration: 250 });
  }

  paint() {
    if (this.stopped) return;
    const t = (this.scene.time.now - this.t0) / 1000;
    paintCloseUp(this.ctx, this.id, this.place, t, this.mood() || {});
    this.canvas.refresh();
  }

  destroy() {
    this.stopped = true;
    if (this.tick) { this.tick.remove(); this.tick = null; }
    this.scene.tweens.killTweensOf(this.objects);
    for (const o of this.objects) o.destroy();
    this.objects = [];
  }
}
