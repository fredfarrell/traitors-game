// Procedural 8-bit art drawn onto canvas textures at boot. Palette: a cold
// Highland castle in a storm — grey stone, dark oak, tartan, candlelight,
// heather in the garden. Swap for a real tileset later without touching
// game logic.

export const T = 16;

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

// Index order must match TILE in map.js:
// 0 void, 1 floor, 2 wall, 3 rug, 4 garden, 5 path, 6 table, 7 bell,
// 8 stair, 9 shelf, 10 bed, 11 fountain, 12 hearth, 13 pew, 14 chair
const TILE_PAINTERS = [
  (c) => px(c, 0, 0, T, T, "#0d0d12"), // 0 void
  (c, r) => { // 1 flagstone floor
    px(c, 0, 0, T, T, "#7e8188");
    for (let i = 0; i < 5; i++) px(c, (r() * 15) | 0, (r() * 15) | 0, 1, 1, "#6f7278");
    px(c, 0, 7, T, 1, "#6a6d74"); px(c, 7, 0, 1, 8, "#6a6d74"); px(c, 11, 8, 1, 8, "#6a6d74");
    px(c, 0, 15, T, 1, "#66696f"); px(c, 15, 0, 1, T, "#66696f");
  },
  (c, r) => { // 2 stone wall, mortared blocks
    px(c, 0, 0, T, T, "#4b4e57");
    px(c, 0, 0, T, 1, "#5e616b");
    for (let y = 3; y < T; y += 4) px(c, 0, y, T, 1, "#363840");
    px(c, 5, 0, 1, 3, "#363840"); px(c, 11, 4, 1, 3, "#363840"); px(c, 3, 8, 1, 3, "#363840"); px(c, 9, 12, 1, 3, "#363840");
    for (let i = 0; i < 3; i++) px(c, (r() * 15) | 0, (r() * 15) | 0, 1, 1, "#595c66");
  },
  (c) => { // 3 tartan rug
    px(c, 0, 0, T, T, "#7d2630");
    for (let i = 0; i < T; i += 4) { px(c, i, 0, 1, T, "#2f5d3a"); px(c, 0, i, T, 1, "#2f5d3a"); }
    for (let i = 2; i < T; i += 4) { px(c, i, 0, 1, T, "#5a1c24"); px(c, 0, i, T, 1, "#5a1c24"); }
    px(c, 4, 4, 1, 1, "#d9c27a"); px(c, 12, 12, 1, 1, "#d9c27a"); px(c, 12, 4, 1, 1, "#d9c27a"); px(c, 4, 12, 1, 1, "#d9c27a");
  },
  (c, r) => { // 4 garden: wet grass and heather
    px(c, 0, 0, T, T, "#4f6b3a");
    for (let i = 0; i < 6; i++) px(c, (r() * 15) | 0, (r() * 15) | 0, 1, 2, "#405a2f");
    if (r() < 0.6) px(c, 2 + ((r() * 12) | 0), 2 + ((r() * 12) | 0), 2, 1, "#8a5c9c");
    if (r() < 0.4) px(c, 2 + ((r() * 12) | 0), 2 + ((r() * 12) | 0), 1, 1, "#b48ac2");
  },
  (c, r) => { // 5 gravel path
    px(c, 0, 0, T, T, "#9b968a");
    for (let i = 0; i < 7; i++) px(c, (r() * 15) | 0, (r() * 15) | 0, 1, 1, "#857f73");
    for (let i = 0; i < 3; i++) px(c, (r() * 15) | 0, (r() * 15) | 0, 1, 1, "#b0aa9c");
  },
  (c) => { // 6 the round table, dark oak with a candle
    px(c, 0, 0, T, T, "#4a3222");
    px(c, 0, 0, T, 1, "#5e4130"); px(c, 0, 5, T, 1, "#3c2819"); px(c, 0, 10, T, 1, "#3c2819");
    px(c, 7, 6, 2, 4, "#efe6d0"); px(c, 7, 5, 2, 1, "#f2b134"); px(c, 7, 4, 2, 1, "#ffe08a");
  },
  (c) => { // 7 the bell on its stand
    px(c, 0, 0, T, T, "#7e8188");
    px(c, 3, 13, 10, 2, "#3c2819"); px(c, 7, 2, 2, 11, "#3c2819");
    px(c, 4, 4, 8, 6, "#c9a227"); px(c, 5, 10, 6, 2, "#a8861f"); px(c, 7, 12, 2, 1, "#5e4130");
    px(c, 5, 5, 2, 2, "#e8c75a");
  },
  (c) => { // 8 cellar stair
    px(c, 0, 0, T, T, "#2a2c33");
    px(c, 2, 2, 12, 3, "#4b4e57"); px(c, 3, 6, 10, 3, "#3b3e46"); px(c, 4, 10, 8, 3, "#1a1b20");
  },
  (c) => { // 9 bookshelf
    px(c, 0, 0, T, T, "#4a3222");
    px(c, 1, 3, 14, 1, "#2e1d12"); px(c, 1, 9, 14, 1, "#2e1d12");
    const spines = ["#7d2630", "#2f5d3a", "#2f4f7a", "#b08d57", "#5b3a6e", "#8a5c9c"];
    for (let i = 0; i < 6; i++) { px(c, 2 + i * 2, 4, 2, 5, spines[i]); px(c, 2 + i * 2, 10, 2, 5, spines[(i + 3) % 6]); }
  },
  (c) => { // 10 bed
    px(c, 0, 0, T, T, "#7e8188");
    px(c, 2, 1, 12, 14, "#3c2819");
    px(c, 3, 2, 10, 4, "#efe6d0"); px(c, 3, 6, 10, 8, "#7d2630");
    px(c, 3, 8, 10, 1, "#2f5d3a");
  },
  (c, r) => { // 11 fountain
    px(c, 0, 0, T, T, "#9b968a");
    px(c, 1, 1, 14, 14, "#5e616b");
    px(c, 3, 3, 10, 10, "#2f4f7a");
    for (let i = 0; i < 4; i++) px(c, 4 + ((r() * 8) | 0), 4 + ((r() * 8) | 0), 2, 1, "#8fb4d9");
  },
  (c) => { // 12 hearth with a fire
    px(c, 0, 0, T, T, "#4b4e57");
    px(c, 2, 2, 12, 13, "#1a1b20");
    px(c, 4, 10, 8, 4, "#c9441e"); px(c, 5, 7, 6, 3, "#f2b134"); px(c, 7, 5, 2, 2, "#ffe08a");
    px(c, 3, 14, 10, 1, "#3c2819");
  },
  (c) => { // 13 chapel pew
    px(c, 0, 0, T, T, "#7e8188");
    px(c, 1, 4, 14, 3, "#4a3222"); px(c, 1, 7, 14, 5, "#5e4130"); px(c, 1, 12, 14, 1, "#3c2819");
  },
  (c) => { // 14 chair
    px(c, 0, 0, T, T, "#7e8188");
    px(c, 4, 2, 8, 3, "#4a3222"); px(c, 4, 5, 8, 6, "#5e4130"); px(c, 4, 11, 1, 4, "#3c2819"); px(c, 11, 11, 1, 4, "#3c2819");
  },
];

export function makeTiles(scene) {
  const canvas = scene.textures.createCanvas("tiles", T * TILE_PAINTERS.length, T);
  const ctx = canvas.getContext();
  TILE_PAINTERS.forEach((paint, i) => {
    ctx.save();
    ctx.translate(i * T, 0);
    paint(ctx, rng(i + 11));
    ctx.restore();
  });
  canvas.refresh();
}

// ---- characters --------------------------------------------------------

export const PALETTES = {
  player:  { skin: "#e0a86e", hair: "#2b2320", robe: "#3b4b8f", trim: "#d4af37" },
  agnes:   { skin: "#e8c39e", hair: "#c9c9c9", robe: "#5b3a6e", trim: "#efe6d0" },
  bram:    { skin: "#e0906a", hair: "#8a4b2a", robe: "#6b4a2f", trim: "#d9a441", beard: "#8a4b2a" },
  cora:    { skin: "#e8b98a", hair: "#2b2b35", robe: "#2f7f7a", trim: "#efe6d0" },
  dougal:  { skin: "#d9a066", hair: "#6d6d6d", robe: "#3f4b3a", trim: "#8a8a8a" },
  elspeth: { skin: "#e8c39e", hair: "#d9a441", robe: "#a8232e", trim: "#d4af37" },
  fergus:  { skin: "#c98d5a", hair: "#4a3a28", robe: "#4f5d33", trim: "#7a5230", beard: "#4a3a28" },
  greer:   { skin: "#e0a86e", hair: "#1f1f28", robe: "#26262c", trim: "#c0c8d0" },
  hamish:  { skin: "#e0906a", hair: "#b35a2a", robe: "#274a73", trim: "#e8ecef" },
  isla:    { skin: "#e8c39e", hair: "#3a2a20", robe: "#7a4a8f", trim: "#c9a25f" },
  guest:   { skin: "#e0a86e", hair: "#3a332c", robe: "#6e6558", trim: "#a09070" },
};

export function paletteKey(id) {
  const k = String(id).toLowerCase();
  return PALETTES[k] ? k : "guest";
}

export function makeCharacter(scene, key, p) {
  const canvas = scene.textures.createCanvas("char-" + key, T, T);
  const c = canvas.getContext();
  px(c, 4, 2, 8, 2, p.hair);                    // hair top
  px(c, 4, 4, 1, 2, p.hair); px(c, 11, 4, 1, 2, p.hair); // hair sides
  px(c, 5, 4, 6, 4, p.skin);                    // face
  px(c, 6, 6, 1, 1, "#1c1c22"); px(c, 9, 6, 1, 1, "#1c1c22"); // eyes
  if (p.beard) px(c, 5, 7, 6, 1, p.beard);
  px(c, 4, 8, 8, 5, p.robe);                    // body
  px(c, 3, 8, 1, 4, p.robe); px(c, 12, 8, 1, 4, p.robe);      // arms
  px(c, 4, 10, 8, 1, p.trim);                   // sash
  px(c, 5, 13, 2, 2, "#2a2620"); px(c, 9, 13, 2, 2, "#2a2620"); // legs
  canvas.refresh();
}

// Mission cards for the table scene: face down, success, sabotage.
function makeCards(scene) {
  const back = scene.textures.createCanvas("card-back", 12, 16).getContext();
  px(back, 0, 0, 12, 16, "#2f4f7a"); px(back, 1, 1, 10, 14, "#3b5f8f"); px(back, 3, 3, 6, 10, "#2f4f7a");
  scene.textures.get("card-back").refresh();
  const ok = scene.textures.createCanvas("card-success", 12, 16).getContext();
  px(ok, 0, 0, 12, 16, "#efe6d0"); px(ok, 1, 1, 10, 14, "#f7f1e1"); px(ok, 3, 8, 2, 2, "#2f5d3a"); px(ok, 5, 10, 2, 2, "#2f5d3a"); px(ok, 7, 6, 2, 4, "#2f5d3a");
  scene.textures.get("card-success").refresh();
  const bad = scene.textures.createCanvas("card-sabotage", 12, 16).getContext();
  px(bad, 0, 0, 12, 16, "#1a1b20"); px(bad, 1, 1, 10, 14, "#2a1216"); px(bad, 3, 4, 6, 1, "#c9441e"); px(bad, 5, 5, 2, 6, "#c9441e"); px(bad, 3, 11, 6, 1, "#c9441e");
  scene.textures.get("card-sabotage").refresh();
}

// A small empty chair for banished seats at the table.
function makeChair(scene) {
  const c = scene.textures.createCanvas("chair-empty", T, T).getContext();
  px(c, 4, 2, 8, 3, "#3c2819"); px(c, 4, 5, 8, 6, "#4a3222"); px(c, 4, 11, 1, 4, "#2e1d12"); px(c, 11, 11, 1, 4, "#2e1d12");
  scene.textures.get("chair-empty").refresh();
}

export function makeAllArt(scene) {
  makeTiles(scene);
  for (const [key, palette] of Object.entries(PALETTES)) makeCharacter(scene, key, palette);
  makeCards(scene);
  makeChair(scene);
}
