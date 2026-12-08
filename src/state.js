// Small helpers shared by the scenes.

export function setSnap(scene, snap) {
  scene.registry.set("snap", snap);
}

export function lastDaySeq(events) {
  let s = 0;
  for (const e of events) if (e.type === "day") s = e.seq;
  return s;
}

export function listOf(ids) {
  if (!ids || !ids.length) return "nobody";
  if (ids.length === 1) return ids[0];
  return ids.slice(0, -1).join(", ") + " and " + ids[ids.length - 1];
}

export const COLORS = {
  text: "#e8e4da", dim: "#8a90a2", gold: "#b08d57", bright: "#d4af37",
  good: "#6fbf73", bad: "#d96c6c", panel: 0x101018,
};

export const FONT = "monospace";
