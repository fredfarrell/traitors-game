// The night reel: while the guests reflect and the traitors confer (a long
// wait on the server), show the living guests getting ready for bed, one
// vignette at a time, beside a reminder of the missions so far.
//
// The vignettes are painted every frame onto a 200x120 canvas (shown at 3x),
// in a finer style than the 16px castle sprites, then lit: a light map
// (dark room, warm pools round each flame) is multiplied over the scene.
// Guests are picked at random from everyone still in the castle, whatever
// their side, so the reel gives nothing away.

import { PALETTES, paletteKey } from "./art.js";
import { COLORS, FONT } from "./state.js";

const W = 200, H = 120, SCALE = 3;
const FRAME_X = 30, FRAME_Y = 34;
const DEPTH = 50;
const HOLD_MS = 8500;
const LONG_HAIR = new Set(["agnes", "cora", "elspeth", "greer", "isla"]);

const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

// ---- set dressing ---------------------------------------------------------

function stoneWall(c, floorY = 94) {
  R(c, 0, 0, W, floorY, "#4b4e57");
  for (let y = 0, row = 0; y < floorY; y += 10, row++) {
    R(c, 0, y + 9, W, 1, "#373941");
    for (let x = row % 2 ? 12 : 0; x < W; x += 24) R(c, x, y, 1, 9, "#373941");
    for (let x = (row * 17) % 29; x < W; x += 29) R(c, x + 3, y + 3, 2, 1, "#585b65");
  }
  R(c, 0, floorY, W, H - floorY, "#4a3222");
  for (let y = floorY; y < H; y += 6) R(c, 0, y, W, 1, "#3c2819");
  for (let x = 14; x < W; x += 38) R(c, x, floorY, 1, H - floorY, "#3c2819");
  R(c, 0, floorY - 2, W, 2, "#2e1d12"); // skirting
}

function tiledWall(c, floorY = 94) {
  R(c, 0, 0, W, floorY, "#5d7280");
  for (let y = 0; y < floorY; y += 10) R(c, 0, y, W, 1, "#7d93a1");
  for (let x = 0; x < W; x += 10) R(c, x, 0, 1, floorY, "#7d93a1");
  R(c, 0, 50, W, 3, "#3f5560"); // dado
  R(c, 0, floorY, W, H - floorY, "#3d3f47");
  for (let x = 0; x < W; x += 12) for (let y = floorY; y < H; y += 12) {
    if (((x + y - floorY) / 12) % 2 === 0) R(c, x, y, 12, 12, "#55585f");
  }
}

function rain(c, x, y, w, h, t, n = 14) {
  for (let i = 0; i < n; i++) {
    const px = x + ((i * i * 13 + i * 7 + t * 6) % w);
    const py = y + ((i * 53 + (i % 5) * 17 + t * (60 + (i % 3) * 14)) % (h - 3));
    R(c, px, py, 1, 3, "#6f83b3");
  }
}

function windowPane(c, x, y, w, h, t, flash = false) {
  R(c, x - 2, y - 2, w + 4, h + 4, "#2e1d12");
  R(c, x, y, w, h, flash ? "#b9c6ea" : "#141a2e");
  if (!flash) { R(c, x, y + h - 10, w, 10, "#0e1322"); R(c, x + 3, y + h - 14, w - 12, 4, "#0e1322"); } // far hills
  rain(c, x, y, w, h, t, Math.max(6, (w * h) / 110));
  R(c, x + (w >> 1), y, 1, h, "#2e1d12");
  R(c, x, y + (h >> 1), w, 1, "#2e1d12");
  R(c, x - 3, y + h + 2, w + 6, 2, "#5e4130"); // sill
}

function candle(c, x, y, t) {
  const f = Math.sin(t * 13 + x) > 0.2 ? 1 : 0;
  R(c, x - 3, y + 7, 7, 2, "#a8861f");
  R(c, x - 1, y + 1, 3, 6, "#efe6d0");
  R(c, x, y - 1, 1, 2, "#1c1c22");
  R(c, x - 1 + f, y - 4, 2, 3, "#f2b134");
  R(c, x + f, y - 6, 1, 2, "#ffe08a");
}

function tartan(c, x, y, w, h, base = "#7d2630", line = "#2f5d3a", dark = "#5a1c24") {
  R(c, x, y, w, h, base);
  for (let i = x + 4; i < x + w; i += 12) { R(c, i, y, 2, h, line); R(c, i + 5, y, 1, h, dark); }
  for (let j = y + 3; j < y + h; j += 9) { R(c, x, j, w, 2, line); R(c, x, j + 4, w, 1, dark); }
}

function steam(c, x0, y0, t, wisps = 5, spread = 16, rise = 46) {
  for (let i = 0; i < wisps; i++) {
    for (let k = 0; k < 7; k++) {
      const up = (t * 7 + k * (rise / 7) + i * 9) % rise;
      const a = 0.5 * (1 - up / rise);
      const x = x0 + i * spread + Math.sin((up + i * 11) / 6) * 3;
      R(c, x, y0 - up, 2, 2, `rgba(232,238,246,${a.toFixed(2)})`);
    }
  }
}

// ---- people ---------------------------------------------------------------

// A head seen from the front, 14 wide: (x, y) is the top-left of the hair.
// `open` parts the lips (the castle close-up uses it while a guest speaks).
export function head(c, x, y, p, key, { closed = false, down = false, t = 0, open = false } = {}) {
  const skin = p.skin, dark = shade(p.skin, 0.72);
  const long = LONG_HAIR.has(key);
  if (long) { R(c, x - 1, y + 3, 3, 15, p.hair); R(c, x + 12, y + 3, 3, 15, p.hair); }
  if (key === "agnes") R(c, x + 5, y - 2, 4, 3, p.hair); // bun
  R(c, x + 1, y, 12, 5, p.hair);
  R(c, x, y + 2, 2, 6, p.hair); R(c, x + 12, y + 2, 2, 6, p.hair);
  R(c, x + 2, y + 4, 10, 9, skin);
  R(c, x + 3, y + 13, 8, 1, skin);
  R(c, x + 2, y + 4, 10, 1, shade(p.hair, 0.85));           // fringe shadow
  R(c, x + 1, y + 8, 1, 2, skin); R(c, x + 12, y + 8, 1, 2, skin); // ears
  const blink = closed || (t % 4.3) < 0.16;
  const ey = y + (down ? 9 : 8);
  if (blink) { R(c, x + 4, ey + 1, 2, 1, dark); R(c, x + 8, ey + 1, 2, 1, dark); }
  else {
    R(c, x + 4, ey, 2, 2, "#f4efe6"); R(c, x + 8, ey, 2, 2, "#f4efe6");
    R(c, x + 4 + (down ? 0 : 1), ey + (down ? 1 : 0), 1, 1, "#1c1c22"); R(c, x + 8 + (down ? 0 : 1), ey + (down ? 1 : 0), 1, 1, "#1c1c22");
    R(c, x + 4, ey - 1, 2, 1, shade(p.hair, 0.8)); R(c, x + 8, ey - 1, 2, 1, shade(p.hair, 0.8)); // brows
  }
  R(c, x + 7, y + 9, 1, 2, dark);                              // nose
  if (p.beard) { R(c, x + 2, y + 11, 10, 3, p.beard); R(c, x + 3, y + 14, 8, 1, p.beard); }
  if (open) { R(c, x + 6, y + 12, 3, 2, "#4a1e1e"); R(c, x + 6, y + 12, 3, 1, p.beard ? shade(p.skin, 0.6) : "#a0524a"); }
  else R(c, x + 6, y + 12, 3, 1, p.beard ? shade(p.skin, 0.6) : "#a0524a"); // mouth
  if (key === "agnes" || key === "dougal") {                   // spectacles
    const g = "#c0c8d0";
    R(c, x + 3, ey - 1, 4, 1, g); R(c, x + 3, ey + 2, 4, 1, g); R(c, x + 3, ey, 1, 2, g); R(c, x + 6, ey, 1, 2, g);
    R(c, x + 7, ey - 1, 4, 1, g); R(c, x + 7, ey + 2, 4, 1, g); R(c, x + 10, ey, 1, 2, g);
  }
}

// Shoulders and chest in a dressing gown, under a head at (x, y).
export function torso(c, x, y, p, h = 26) {
  R(c, x + 5, y + 14, 4, 2, shade(p.skin, 0.85));              // neck
  R(c, x - 4, y + 16, 22, 5, p.robe);
  R(c, x - 2, y + 21, 18, h - 5, p.robe);
  R(c, x + 4, y + 16, 2, h, p.trim); R(c, x + 8, y + 16, 2, h, p.trim); // lapels
  R(c, x + 6, y + 16, 2, 4, shade(p.skin, 0.9));
  R(c, x - 4, y + 16, 22, 1, shade(p.robe, 1.25));
}

// ---- the vignettes --------------------------------------------------------
// Each paints the scene for time t (seconds) and returns its light sources.

function reading(c, t, p, key) {
  stoneWall(c, 100);
  windowPane(c, 12, 18, 26, 40, t);
  // bed from its foot: headboard, pillows, guest sitting up, tartan cover
  R(c, 48, 30, 104, 60, "#3c2819"); R(c, 52, 34, 96, 52, "#4a3222");
  R(c, 60, 40, 80, 2, "#5e4130"); R(c, 46, 26, 6, 70, "#2e1d12"); R(c, 148, 26, 6, 70, "#2e1d12");
  R(c, 60, 56, 80, 24, "#efe6d0"); R(c, 60, 56, 80, 2, "#ffffff"); R(c, 99, 58, 1, 20, "#d8cfb8");
  const hx = 93, hy = 42;
  torso(c, hx, hy, p, 24);
  head(c, hx, hy, p, key, { down: true, t });
  tartan(c, 46, 82, 108, 30);
  R(c, 46, 80, 108, 4, "#efe6d0");                             // turned-down sheet
  R(c, 44, 110, 112, 8, "#2e1d12");                            // foot of the bed
  // arms and the book
  R(c, 85, 60, 5, 14, p.robe); R(c, 110, 60, 5, 14, p.robe);
  R(c, 86, 72, 26, 2, "#2f4f7a"); R(c, 87, 62, 24, 11, "#f4efe6"); R(c, 99, 62, 1, 11, "#b9b09a");
  for (let i = 0; i < 4; i++) { R(c, 89, 64 + i * 2, 8, 1, "#b9b09a"); R(c, 102, 64 + i * 2, 7, 1, "#b9b09a"); }
  if ((t % 5.5) < 0.35) R(c, 98, 60, 3, 13, "#ffffff");        // a page turns
  R(c, 84, 70, 4, 4, p.skin); R(c, 110, 70, 4, 4, p.skin);
  // bedside table and candle
  R(c, 160, 78, 26, 3, "#5e4130"); R(c, 163, 81, 2, 22, "#3c2819"); R(c, 181, 81, 2, 22, "#3c2819");
  R(c, 176, 71, 6, 7, "#7d2630");                              // a second book, waiting
  candle(c, 168, 69, t);
  return [{ x: 168, y: 64, r: 86 }];
}

function bath(c, t, p, key) {
  tiledWall(c, 98);
  // dressing gown on its hook, in the guest's colours
  R(c, 24, 18, 4, 3, "#c0c8d0");
  R(c, 18, 21, 16, 42, p.robe); R(c, 24, 21, 4, 42, p.trim); R(c, 18, 40, 16, 2, p.trim); R(c, 16, 24, 3, 20, p.robe); R(c, 33, 24, 3, 20, p.robe);
  // towel rail
  R(c, 126, 26, 52, 2, "#c0c8d0"); R(c, 134, 28, 22, 26, "#efe6d0"); R(c, 134, 46, 22, 2, p.robe); R(c, 134, 50, 22, 1, p.robe);
  // the guest, eyes shut, up to the shoulders in suds
  const hx = 62, hy = 44;
  R(c, hx - 5, hy + 15, 24, 9, p.skin); R(c, hx - 5, hy + 15, 24, 1, shade(p.skin, 1.1));
  R(c, hx + 5, hy + 13, 4, 3, shade(p.skin, 0.85));
  head(c, hx, hy, p, key, { closed: true, t });
  // copper tub
  R(c, 46, 68, 108, 5, "#d08a4a"); R(c, 46, 68, 108, 1, "#f0b070");
  R(c, 50, 73, 100, 24, "#b06a34"); R(c, 54, 76, 92, 2, "#d9954f"); R(c, 50, 93, 100, 4, "#8a4f26");
  R(c, 56, 97, 7, 7, "#8a5a2a"); R(c, 137, 97, 7, 7, "#8a5a2a");
  for (let i = 0; i < 26; i++) {                               // suds along the rim
    const bx = 50 + ((i * 37) % 98), by = 63 + ((i * 13) % 5) + (Math.sin(t * 2 + i) > 0.6 ? -1 : 0);
    R(c, bx, by, 3 + (i % 3), 3, i % 4 ? "#f4f7fb" : "#d5e2ee");
  }
  steam(c, 70, 60, t, 5, 16, 50);
  // stool, candle, a bar of soap
  R(c, 160, 84, 22, 3, "#5e4130"); R(c, 162, 87, 2, 16, "#3c2819"); R(c, 178, 87, 2, 16, "#3c2819");
  R(c, 174, 81, 6, 3, "#e8d9a0");
  candle(c, 166, 75, t);
  return [{ x: 166, y: 70, r: 92 }];
}

function tea(c, t, p, key) {
  stoneWall(c, 98);
  windowPane(c, 160, 14, 28, 38, t);
  // the hearth
  R(c, 6, 40, 60, 58, "#5e616b"); R(c, 2, 35, 68, 6, "#3c2819"); R(c, 2, 35, 68, 1, "#5e4130");
  R(c, 16, 52, 40, 46, "#131318"); R(c, 20, 91, 32, 5, "#3c2819"); R(c, 24, 88, 24, 4, "#2e1d12");
  for (let i = 0; i < 7; i++) {
    const h = 9 + 9 * Math.abs(Math.sin(t * 4.1 + i * 1.9));
    R(c, 21 + i * 4, 90 - h, 4, h, "#c9441e");
    R(c, 22 + i * 4, 90 - h * 0.6, 3, h * 0.6, "#f2b134");
    if (i % 2) R(c, 23 + i * 4, 90 - h * 0.3, 1, h * 0.3, "#ffe08a");
  }
  R(c, 30, 26, 5, 9, "#a8861f"); R(c, 42, 28, 9, 7, "#2f4f7a"); // mantel things
  tartan(c, 62, 102, 116, 12);
  // wing chair
  R(c, 98, 36, 48, 54, "#2f5d3a"); R(c, 98, 36, 48, 2, "#3f7a4e"); R(c, 94, 42, 6, 40, "#274e31"); R(c, 144, 42, 6, 40, "#274e31");
  for (let i = 0; i < 3; i++) R(c, 108 + i * 13, 44 + (i % 2) * 8, 2, 2, "#1d3a25"); // buttons
  const sip = (t % 6) > 4.6;
  const hx = 115, hy = 42;
  torso(c, hx, hy, p, 28);
  head(c, hx, hy, p, key, { closed: sip, t });
  R(c, 92, 70, 12, 20, "#2f5d3a"); R(c, 140, 70, 12, 20, "#2f5d3a"); R(c, 92, 70, 12, 2, "#3f7a4e"); R(c, 140, 70, 12, 2, "#3f7a4e");
  R(c, 109, 84, 26, 9, p.robe); R(c, 111, 93, 9, 11, p.robe); R(c, 124, 93, 9, 11, p.robe); R(c, 121, 84, 2, 20, p.trim);
  R(c, 109, 104, 11, 3, p.trim); R(c, 124, 104, 11, 3, p.trim); // slippers
  R(c, 96, 90, 4, 12, "#2e1d12"); R(c, 144, 90, 4, 12, "#2e1d12");
  // arms, cup and saucer
  const cy = sip ? 57 : 68;
  R(c, 108, 60, 5, cy - 56 + 8, p.robe); R(c, 131, 60, 5, 14, p.robe);
  R(c, 131, 73, 5, 3, p.skin);
  R(c, 116, cy + 6, 12, 1, "#d8cfb8"); R(c, 118, cy, 8, 6, "#f7f1e1"); R(c, 126, cy + 1, 2, 3, "#f7f1e1"); R(c, 118, cy, 8, 1, "#7d2630");
  R(c, 112, cy + 4, 6, 3, p.skin);
  if (!sip) steam(c, 120, cy - 2, t, 2, 3, 14);
  // tea table
  R(c, 158, 80, 26, 3, "#5e4130"); R(c, 170, 83, 2, 19, "#3c2819"); R(c, 164, 100, 14, 2, "#3c2819");
  R(c, 163, 70, 13, 10, "#f7f1e1"); R(c, 166, 68, 7, 2, "#f7f1e1"); R(c, 169, 66, 2, 2, "#7d2630"); R(c, 176, 72, 4, 2, "#f7f1e1"); R(c, 160, 72, 3, 5, "#f7f1e1"); R(c, 163, 74, 13, 1, "#7d2630");
  steam(c, 178, 70, t, 1, 0, 12);
  return [{ x: 36, y: 80, r: 120, a: 1 }];
}

function writing(c, t, p, key) {
  stoneWall(c, 100);
  windowPane(c, 152, 14, 30, 42, t);
  // bookshelf
  R(c, 8, 12, 62, 78, "#3c2819"); R(c, 11, 15, 56, 72, "#2e1d12");
  const spines = ["#7d2630", "#2f5d3a", "#2f4f7a", "#b08d57", "#5b3a6e", "#8a5c9c", "#6b4a2f"];
  for (let row = 0; row < 4; row++) {
    R(c, 11, 31 + row * 18, 56, 2, "#3c2819");
    for (let i = 0, x = 13; x < 63; i++) {
      const w = 3 + ((i * 7 + row * 3) % 3), h = 11 + ((i * 5 + row) % 4);
      R(c, x, 31 + row * 18 - h, w, h, spines[(i + row * 2) % spines.length]);
      x += w + 1;
    }
  }
  // the guest at the desk, head bent to the page
  const hx = 93, hy = 46;
  R(c, 84, 50, 32, 40, "#4a3222"); R(c, 84, 50, 32, 2, "#5e4130"); // chair back
  torso(c, hx, hy, p, 26);
  head(c, hx, hy, p, key, { down: true, t });
  R(c, 28, 86, 144, 5, "#5e4130"); R(c, 28, 86, 144, 1, "#7a5a40");
  R(c, 32, 91, 136, 29, "#4a3222"); R(c, 32, 91, 136, 1, "#2e1d12");
  R(c, 40, 96, 44, 16, "#3c2819"); R(c, 116, 96, 44, 16, "#3c2819"); R(c, 60, 103, 4, 2, "#a8861f"); R(c, 136, 103, 4, 2, "#a8861f");
  // notebook, with the lines filling as the hand moves
  R(c, 88, 80, 30, 6, "#f4efe6"); R(c, 102, 80, 1, 6, "#b9b09a"); R(c, 87, 85, 32, 1, "#7d2630");
  const prog = (t * 2.2) % 12;
  for (let i = 0; i < 2; i++) R(c, 104, 81 + i * 2, Math.min(12, Math.max(0, prog - i * 5) * 2.4), 1, "#3a3a48");
  R(c, 90, 81, 10, 1, "#3a3a48"); R(c, 90, 83, 8, 1, "#3a3a48");
  const hxp = 106 + (prog % 5) * 2, hyp = 80 + (Math.sin(t * 9) > 0 ? 0 : 1);
  R(c, 80, 62, 5, 16, p.robe); R(c, 82, 78, 6, 4, p.skin);     // resting arm
  R(c, 110, 62, 5, 14, p.robe); R(c, hxp, hyp - 4, 6, 4, p.robe); R(c, hxp, hyp, 5, 3, p.skin);
  R(c, hxp + 1, hyp - 9, 1, 10, "#efe6d0"); R(c, hxp + 2, hyp - 13, 2, 7, "#efe6d0"); R(c, hxp + 4, hyp - 12, 1, 4, "#d8cfb8"); // quill
  R(c, 128, 80, 6, 6, "#1c1c22"); R(c, 129, 79, 4, 1, "#3a3a48"); // inkwell
  candle(c, 56, 77, t);
  return [{ x: 56, y: 72, r: 90 }];
}

function storm(c, t, p, key) {
  stoneWall(c, 104);
  const cyc = t % 7.5;
  const flash = (cyc > 5 && cyc < 5.12) || (cyc > 5.3 && cyc < 5.5);
  // tall window over the loch
  R(c, 62, 6, 76, 84, "#2e1d12");
  R(c, 66, 10, 68, 76, flash ? "#c3cff0" : "#141a2e");
  if (!flash) {
    R(c, 66, 58, 68, 6, "#0e1322"); R(c, 74, 54, 30, 4, "#0e1322"); R(c, 112, 52, 22, 6, "#0e1322");
    R(c, 66, 64, 68, 22, "#1a2340"); for (let i = 0; i < 6; i++) R(c, 70 + ((i * 23 + t * 4) % 58), 68 + i * 3, 6, 1, "#2a3760");
    R(c, 72, 16, 22, 5, "#1f2744"); R(c, 100, 22, 28, 6, "#1f2744"); // clouds
  } else {
    R(c, 66, 58, 68, 28, "#8e9cc4");
    const bolt = [[104, 10], [100, 22], [106, 24], [98, 40], [103, 42], [96, 58]];
    for (let i = 0; i < bolt.length - 1; i++) R(c, Math.min(bolt[i][0], bolt[i + 1][0]), bolt[i][1], Math.abs(bolt[i][0] - bolt[i + 1][0]) + 2, bolt[i + 1][1] - bolt[i][1], "#ffffff");
  }
  rain(c, 66, 10, 68, 76, t, 40);
  R(c, 99, 10, 2, 76, "#2e1d12"); R(c, 66, 34, 68, 2, "#2e1d12"); R(c, 66, 60, 68, 2, "#2e1d12");
  R(c, 58, 88, 84, 4, "#5e4130"); R(c, 58, 88, 84, 1, "#7a5a40");
  // curtains
  for (const x of [48, 134]) { tartan(c, x, 2, 18, 92, "#5a1c24", "#3a1218", "#7d2630"); R(c, x, 2, 18, 3, "#a8861f"); }
  // the guest from behind, a candle on the sill beside them
  const x = 110, y = 38, long = LONG_HAIR.has(key);
  R(c, x - 5, y + 15, 24, 6, p.robe); R(c, x - 3, y + 21, 20, 30, p.robe); R(c, x - 4, y + 51, 22, 52, p.robe);
  R(c, x - 4, y + 44, 22, 2, p.trim); R(c, x - 4, y + 100, 22, 2, p.trim);
  R(c, x - 7, y + 17, 5, 24, p.robe); R(c, x + 16, y + 17, 5, 24, p.robe); R(c, x - 7, y + 41, 4, 3, p.skin); R(c, x + 17, y + 41, 4, 3, p.skin);
  R(c, x + 5, y + 12, 4, 4, shade(p.skin, 0.8));
  R(c, x + 1, y, 12, 13, p.hair); R(c, x, y + 2, 14, 9, p.hair); R(c, x + 3, y + 1, 6, 1, shade(p.hair, 1.3));
  if (long) R(c, x, y + 10, 14, 12, p.hair);
  if (key === "agnes") R(c, x + 4, y - 2, 6, 4, p.hair);
  R(c, x - 2, y + 103, 9, 3, p.trim); R(c, x + 8, y + 103, 9, 3, p.trim);
  candle(c, 78, 79, t);
  return [{ x: 78, y: 74, r: 70 }, ...(flash ? [{ x: 100, y: 40, r: 170, rgb: "200,215,255", a: 1 }] : [])];
}

// The turret, where the traitors meet. Seen from the human's place at the
// table: the fellows (one or two) stand across it in their dressing gowns,
// a single candle between them, the storm at the slit window behind.
function turret(c, t, fellows) {
  stoneWall(c, 104);
  for (let x = 0; x < 36; x += 1) {                              // the walls curve away into the dark
    const a = (0.55 * (36 - x)) / 36;
    R(c, x, 0, 1, 104, `rgba(10,10,16,${a.toFixed(2)})`); R(c, W - 1 - x, 0, 1, 104, `rgba(10,10,16,${a.toFixed(2)})`);
  }
  const cyc = t % 9;
  const flash = (cyc > 6.2 && cyc < 6.32) || (cyc > 6.5 && cyc < 6.62);
  R(c, 90, 4, 20, 46, "#2e1d12"); R(c, 94, 0, 12, 8, "#2e1d12");    // arched slit window
  R(c, 92, 8, 16, 40, flash ? "#c3cff0" : "#141a2e"); R(c, 95, 4, 10, 6, flash ? "#c3cff0" : "#141a2e");
  if (!flash) R(c, 92, 40, 16, 8, "#0e1322");
  rain(c, 92, 6, 16, 42, t, 10);
  R(c, 99, 4, 2, 44, "#2e1d12");
  // iron sconce, unlit, and a coil of rope: nobody comes up here by day
  R(c, 30, 30, 3, 12, "#3a3a44"); R(c, 28, 28, 7, 3, "#3a3a44");
  R(c, 160, 70, 14, 10, "#6b5a3a"); R(c, 163, 73, 8, 4, "#4a3222");
  // the fellows, behind the table
  const spots = fellows.length === 1 ? [93] : fellows.length === 2 ? [58, 128] : [40, 93, 146];
  fellows.forEach((id, i) => {
    const key = paletteKey(id), p = PALETTES[key];
    const hx = spots[i], hy = 34 + (i % 2) * 3;
    torso(c, hx, hy, p, 42);
    R(c, hx - 8, hy + 18, 5, 26, p.robe); R(c, hx + 17, hy + 18, 5, 26, p.robe); // arms folded in
    R(c, hx - 2, hy + 40, 18, 5, p.robe); R(c, hx + 1, hy + 42, 12, 4, p.skin);
    head(c, hx, hy, p, key, { t: t + i * 1.7 });
  });
  // the round table, its near edge at the bottom of the frame
  R(c, 20, 86, 160, 6, "#5e4130"); R(c, 10, 92, 180, 8, "#4a3222"); R(c, 4, 100, 192, 20, "#3c2819");
  R(c, 20, 86, 160, 1, "#7a5a40");
  R(c, 60, 96, 80, 1, "#2e1d12");                               // grain
  const wax = 2 + Math.floor((t / 40) % 4);
  R(c, 97, 84 - wax, 6, 6 + wax, "#efe6d0"); R(c, 95, 90, 10, 3, "#a8861f");
  candle(c, 100, 78 - wax, t);
  R(c, 40, 93, 10, 6, "#1c1c22"); R(c, 41, 92, 8, 1, "#3a3a48");  // an inkwell nobody has used
  R(c, 140, 94, 22, 4, "#f4efe6"); R(c, 142, 95, 18, 1, "#b9b09a"); // a folded note
  return [{ x: 100, y: 72, r: 100 }, ...(flash ? [{ x: 100, y: 20, r: 150, rgb: "200,215,255", a: 1 }] : [])];
}

export const VIGNETTES = [
  { paint: reading, lines: ["$ reads a few pages before sleep.", "$ cannot put the book down. Or cannot sleep."] },
  { paint: bath, lines: ["$ soaks the day away.", "$ runs a bath and thinks it all over."] },
  { paint: tea, lines: ["$ takes a last cup of tea by the fire.", "$ sits up late by the hearth."] },
  { paint: writing, lines: ["$ writes up the day while it is fresh.", "$ goes back over the votes, line by line."] },
  { paint: storm, lines: ["$ watches the storm come in over the loch.", "$ stands a long while at the window."] },
];

function shuffled(a, rand = Math.random) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function seededRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// Which bedtime scene each guest keeps for the whole game: a fixed, seeded
// deal across every seat, so Greer is at the window every night whoever
// is still alive. Exported for the preview page and tests.
export function sceneFor(snap) {
  const rand = seededRandom(snap.seed || 0);
  const seats = [...snap.view.players].sort((a, b) => a.seat - b.seat);
  const deal = shuffled(VIGNETTES, rand);
  const out = {};
  seats.forEach((p, i) => { out[p.id] = deal[i % deal.length]; });
  return out;
}

export const REEL_W = W, REEL_H = H;

// Paint one vignette for guest `id` at time t onto a 200x120 2D context,
// then light it: `l` is a scratch context of the same size for the light
// map (a dim blue room, with a warm pool round each flame).
export function paintVignette(c, l, vignette, id, t) {
  const key = paletteKey(id);
  c.globalCompositeOperation = "source-over";
  const lights = vignette.paint(c, t, PALETTES[key], key);
  lightScene(c, l, lights, t);
}

// The turret with `fellows` (guest ids) across the table.
export function paintTurret(c, l, fellows, t) {
  c.globalCompositeOperation = "source-over";
  lightScene(c, l, turret(c, t, fellows), t);
}

function lightScene(c, l, lights, t) {
  l.globalCompositeOperation = "source-over";
  l.fillStyle = "#525788";
  l.fillRect(0, 0, W, H);
  l.globalCompositeOperation = "lighter";
  for (const s of lights) {
    const r = s.r * (1 + 0.035 * Math.sin(t * 11 + s.x) + 0.02 * Math.sin(t * 23));
    const grad = l.createRadialGradient(s.x, s.y, 2, s.x, s.y, r);
    const rgb = s.rgb || "255,196,120";
    grad.addColorStop(0, `rgba(${rgb},${s.a ?? 0.95})`);
    grad.addColorStop(0.45, `rgba(${rgb},${(s.a ?? 0.95) * 0.45})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    l.fillStyle = grad;
    l.fillRect(0, 0, W, H);
  }
  c.globalCompositeOperation = "multiply";
  c.drawImage(l.canvas, 0, 0);
  c.globalCompositeOperation = "source-over";
}

// ---- the reel -------------------------------------------------------------

// A framed, lit 200x120 picture over the top of the table: the common part
// of the night reel and the turret.
class Tableau {
  constructor(scene, key, frameX) {
    this.scene = scene;
    this.objects = [];
    this.t0 = scene.time.now;
    this.stopped = false;
    this.frameX = frameX;
    const add = (this.add = (o) => { o.setDepth(DEPTH + this.objects.length * 0.01); this.objects.push(o); return o; });

    if (!scene.textures.exists(key)) scene.textures.createCanvas(key, W, H);
    this.canvas = scene.textures.get(key);
    this.ctx = this.canvas.getContext();
    this.lightCanvas = document.createElement("canvas");
    this.lightCanvas.width = W; this.lightCanvas.height = H;
    this.light = this.lightCanvas.getContext("2d");

    add(scene.add.rectangle(480, 202, 960, 404, 0x0d0d12, 1));
    const frame = add(scene.add.graphics());
    frame.fillStyle(0x000000, 1).fillRect(frameX - 4, FRAME_Y - 4, W * SCALE + 8, H * SCALE + 8);
    frame.lineStyle(2, 0xb08d57, 1).strokeRect(frameX - 4, FRAME_Y - 4, W * SCALE + 8, H * SCALE + 8);
    this.image = add(scene.add.image(frameX, FRAME_Y, key).setOrigin(0).setScale(SCALE).setAlpha(0));
    this.caption = add(scene.add.text(frameX + 14, FRAME_Y + H * SCALE - 12, "", {
      fontFamily: FONT, fontSize: "16px", color: COLORS.text, fontStyle: "italic", wordWrap: { width: W * SCALE - 28 },
    }).setOrigin(0, 1).setShadow(0, 2, "#000000", 4, true, true).setAlpha(0));
  }

  get t() { return (this.scene.time.now - this.t0) / 1000; }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.cycle) this.cycle.remove();
    if (this.tick) this.tick.remove();
    this.scene.tweens.killTweensOf([this.image, this.caption]);
    for (const o of this.objects) o.destroy();
    this.objects = [];
  }
}

// The conclave as the human traitor sees it: the fellows across the table.
export class TurretView extends Tableau {
  constructor(scene, fellows, caption) {
    super(scene, "turret", (960 - W * SCALE) / 2);
    this.fellows = fellows;
    this.caption.setText(caption);
    this.paint();
    this.tick = scene.time.addEvent({ delay: 110, loop: true, callback: () => this.paint() });
    scene.tweens.add({ targets: [this.image, this.caption], alpha: 1, duration: 700 });
  }

  paint() {
    if (this.stopped) return;
    paintTurret(this.ctx, this.light, this.fellows, this.t);
    this.canvas.refresh();
  }
}

export class NightReel extends Tableau {
  constructor(scene, snap) {
    super(scene, "night-reel", FRAME_X);
    const add = this.add;
    this.buildSummary(snap, add);

    // who we look in on: every living guest but you, in a random order,
    // each in the scene they keep all game
    const guests = shuffled(snap.view.players.filter((p) => p.alive && p.id !== snap.me.id).map((p) => p.id));
    const scenes = sceneFor(snap);
    this.shots = guests.map((id) => ({ id, v: scenes[id] }));
    this.index = -1;
    if (this.shots.length) {
      this.next();
      this.cycle = scene.time.addEvent({ delay: HOLD_MS, loop: true, callback: () => this.next() });
      this.tick = scene.time.addEvent({ delay: 110, loop: true, callback: () => this.paint() });
    }
  }

  buildSummary(snap, add) {
    const s = this.scene, v = snap.view;
    const X = 652, PW = 288;
    const g = add(s.add.graphics());
    g.fillStyle(COLORS.panel, 0.95).fillRect(X - 10, FRAME_Y - 4, PW + 6, H * SCALE + 8);
    g.lineStyle(2, 0xb08d57, 1).strokeRect(X - 10, FRAME_Y - 4, PW + 6, H * SCALE + 8);
    const text = (x, y, str, color, extra = {}) => add(s.add.text(x, y, str, { fontFamily: FONT, fontSize: "13px", color, wordWrap: { width: PW - 12 }, lineSpacing: 3, ...extra }));
    text(X, FRAME_Y + 8, "THE MISSIONS SO FAR", COLORS.gold, { fontStyle: "bold", fontSize: "14px" });
    text(X, FRAME_Y + 28, `loyal ${v.score.loyal}  ·  traitors ${v.score.traitor}  ·  first to ${v.config.missionsToWin}`, COLORS.dim, { fontSize: "12px" });
    let y = FRAME_Y + 56;
    const done = v.missions.filter((m) => m.result);
    if (!done.length) { text(X, y, "No mission has been played yet.", COLORS.dim); y += 24; }
    done.forEach((m, i) => {
      const forfeit = m.result === "rejected";
      text(X, y, `${i + 1}. Day ${m.day}, led by ${m.leader}`, COLORS.dim, { fontSize: "12px" });
      const team = text(X + 12, y + 17, forfeit ? "No team was agreed" : m.team.join(", "), COLORS.text);
      const ry = y + 19 + team.height;
      if (m.result === "success") text(X + 12, ry, "SUCCESS", COLORS.good, { fontStyle: "bold" });
      else text(X + 12, ry, forfeit ? "FORFEIT · three rejections" : `FAILED · ${m.sabotages} sabotage${m.sabotages === 1 ? "" : "s"}`, COLORS.bad, { fontStyle: "bold" });
      y = ry + 26;
    });
    const gone = [
      ...v.banished.filter((b) => b.id).map((b) => ({ day: b.day, line: `Day ${b.day}: ${b.id} banished, ${b.role}`, bad: b.role === "traitor" })),
      ...(v.murdered || []).map((m) => ({ day: m.day + 0.5, line: `Night ${m.day}: ${m.id} murdered, loyal`, bad: false })),
    ].sort((a, b) => a.day - b.day);
    if (gone.length && y < FRAME_Y + H * SCALE - 40) {
      text(X, y + 2, "GONE FROM THE CASTLE", COLORS.gold, { fontStyle: "bold", fontSize: "12px" });
      y += 22;
      for (const o of gone) {
        if (y > FRAME_Y + H * SCALE - 16) break;
        text(X + 12, y, o.line, o.bad ? COLORS.bad : COLORS.text, { fontSize: "12px" });
        y += 17;
      }
    }
  }

  // Fade to the next guest. `jump` picks a shot directly (used by tests).
  next(jump = null) {
    if (this.stopped) return;
    const swap = () => {
      this.index = jump ?? (this.index + 1) % this.shots.length;
      const shot = this.shots[this.index];
      const lines = shot.v.lines;
      this.caption.setText(lines[Math.floor(Math.random() * lines.length)].replace("$", shot.id));
      this.paint();
      this.scene.tweens.add({ targets: [this.image, this.caption], alpha: 1, duration: 500 });
    };
    if (this.index < 0) { swap(); return; }
    this.scene.tweens.add({ targets: [this.image, this.caption], alpha: 0, duration: 400, onComplete: () => { if (!this.stopped) swap(); } });
  }

  paint() {
    if (this.stopped || this.index < 0) return;
    const shot = this.shots[this.index];
    paintVignette(this.ctx, this.light, shot.v, shot.id, this.t);
    this.canvas.refresh();
  }
}
