// A daily ceiling on what the server's API key may spend, for when friends
// play on your account. TRAITORS_DAILY_CAP is in US dollars (unset: no
// ceiling, as on your own machine). The day's estimated spend is kept in
// data/spend.json so a restart does not reset it. Days run on UTC.
//
// Once the ceiling is reached the guests' calls stop: the game carries on
// with the scripted bots standing in, and a conversation says the castle
// has gone quiet until tomorrow.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILE = path.join(process.env.TRAITORS_DATA || path.join(ROOT, "data"), "spend.json");
const cap = () => Number(process.env.TRAITORS_DAILY_CAP) || 0;
const today = () => new Date().toISOString().slice(0, 10);

let tally = { day: today(), dollars: 0 };
try { tally = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { /* first run */ }

function roll() { if (tally.day !== today()) tally = { day: today(), dollars: 0 }; }

export function overBudget() {
  if (!cap()) return false;
  roll();
  return tally.dollars >= cap();
}

export function noteSpend(dollars) {
  if (!cap() || !dollars) return;
  roll();
  tally.dollars += dollars;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(tally));
  } catch (e) { console.warn("spend.json:", e.message); }
}

export function spendToday() { roll(); return { day: tally.day, dollars: tally.dollars, cap: cap() }; }
