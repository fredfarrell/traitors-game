// Glenmorrow Castle, hand-authored. One character per 16px tile.
// Legend: # wall  . floor  r rug  g garden  p path  t table (solid)
//         B bell (solid)  c cellar stair (solid)  s shelf (solid)  b bed (solid)
//         f fountain (solid)  h hearth (solid)  w pew (solid)  k chair (solid)
// Dependency-free so it can be validated with plain node.

export const TILE = {
  "#": 2, ".": 1, "r": 3, "g": 4, "p": 5, "t": 6, "B": 7, "c": 8, "s": 9, "b": 10, "f": 11, "h": 12, "w": 13, "k": 14,
};
export const SOLID = [0, 2, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export const MAP_ROWS = [
  "############################################",
  "#sssssssssss.#....h.........#..........h...#",
  "#...........s#..............#..............#",
  "#s..........s#..kk....kk....#..rrrrrrrrr...#",
  "#s..........s#..............#..rrrrrrrrr...#",
  "#s..........s#..kk....kk....#..rrrrrrrrr...#",
  "#s..........s#..............#..rrrrrrrrr...#",
  "#...........s#..............#..............#",
  "######.#######......##.######.####.#########",
  "#..........................................#",
  "#..........................................#",
  "#..........................................#",
  "#####.##############..#############.########",
  "#..........#..........B.........#..........#",
  "#h.........#....................#..www.www.#",
  "#..........#....................#..www.www.#",
  "#..........#........tttt........#..www.www.#",
  "#.......tt.#........tttt........#..www.www.#",
  "#.......tt.#........tttt........#..........#",
  "#..........#........tttt........#..........#",
  "#..........#....................#..........#",
  "#..........#....................#....k.....#",
  "#..........#....................#..........#",
  "#..........#....................#..........#",
  "######.#############..##############.#######",
  "#............#..............#ggggggpggggggg#",
  "#............#.b......b.....#ggggggpggggggg#",
  "#cc..........#..............#ggggggpggggggg#",
  "#...........................ggggggfffgggggg#",
  "#............#.b......b.....#ggggggpggggggg#",
  "#............#..............#ggggggpggggggg#",
  "############################################",
];

export const PLAYER_START = { x: 21, y: 21 };
export const BELL = { x: 22, y: 13 };

export const ROOMS = [
  { name: "Library",        x1: 1,  y1: 1,  x2: 12, y2: 7 },
  { name: "Drawing Room",   x1: 14, y1: 1,  x2: 27, y2: 7 },
  { name: "Long Gallery",   x1: 29, y1: 1,  x2: 42, y2: 7 },
  { name: "Corridor",       x1: 1,  y1: 9,  x2: 42, y2: 11 },
  { name: "Kitchens",       x1: 1,  y1: 13, x2: 10, y2: 23 },
  { name: "Great Hall",     x1: 12, y1: 13, x2: 31, y2: 23 },
  { name: "Chapel",         x1: 33, y1: 13, x2: 42, y2: 23 },
  { name: "Armoury",        x1: 1,  y1: 25, x2: 12, y2: 30 },
  { name: "Guest Wing",     x1: 14, y1: 25, x2: 27, y2: 30 },
  { name: "Garden",         x1: 29, y1: 25, x2: 42, y2: 30 },
];

// Where the AI guests spend the morning, in seat order (the human is seat 0).
export const HAUNTS = ["Library", "Kitchens", "Drawing Room", "Armoury", "Long Gallery", "Garden", "Chapel", "Guest Wing", "Corridor"];

export function roomAt(tx, ty) {
  const r = ROOMS.find((r) => tx >= r.x1 && tx <= r.x2 && ty >= r.y1 && ty <= r.y2);
  return r ? r.name : null;
}

export function roomNamed(name) {
  return ROOMS.find((r) => r.name === name);
}

export function walkable(tx, ty) {
  const row = MAP_ROWS[ty];
  if (!row || tx < 0 || tx >= row.length) return false;
  return !SOLID.includes(TILE[row[tx]]);
}

// A spot inside a room where a guest can stand, preferring the middle.
export function standIn(room, rng = Math.random) {
  const r = roomNamed(room);
  for (let i = 0; i < 100; i++) {
    const x = r.x1 + Math.floor(rng() * (r.x2 - r.x1 + 1));
    const y = r.y1 + Math.floor(rng() * (r.y2 - r.y1 + 1));
    if (walkable(x, y)) return { x, y };
  }
  return { x: r.x1, y: r.y1 };
}

export function validate() {
  const width = MAP_ROWS[0].length;
  MAP_ROWS.forEach((row, y) => {
    if (row.length !== width) throw new Error(`row ${y} has length ${row.length}, expected ${width}`);
    for (const ch of row) if (!(ch in TILE)) throw new Error(`row ${y}: unknown tile '${ch}'`);
  });
  if (!walkable(PLAYER_START.x, PLAYER_START.y)) throw new Error("player start is solid");
  const seen = new Set([`${PLAYER_START.x},${PLAYER_START.y}`]);
  const queue = [[PLAYER_START.x, PLAYER_START.y]];
  while (queue.length) {
    const [x, y] = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (!seen.has(k) && walkable(x + dx, y + dy)) { seen.add(k); queue.push([x + dx, y + dy]); }
    }
  }
  for (const r of ROOMS) {
    let reachable = false;
    for (let y = r.y1; y <= r.y2 && !reachable; y++) for (let x = r.x1; x <= r.x2; x++) if (seen.has(`${x},${y}`)) { reachable = true; break; }
    if (!reachable) throw new Error(`room ${r.name} is unreachable`);
  }
  const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen.has(`${BELL.x + dx},${BELL.y + dy}`));
  if (!near) throw new Error("the bell is unreachable");
  return `ok: ${width}x${MAP_ROWS.length} map, ${ROOMS.length} rooms, all reachable`;
}
