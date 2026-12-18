// Renders every music track and the sound effects to WAV files in
// scripts/sounds/, through the real client in a headless browser, and
// prints each file's peak level (silence or clipping shows up here).
//
//   node scripts/audio-render.mjs [url=http://localhost:5173/] [seconds=24]

import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "sounds");
await fs.mkdir(OUT, { recursive: true });
const url = process.argv[2] || "http://localhost:5173/";
const secs = Number(process.argv[3] || 24);

const TRACKS = ["title", "castle", "table", "roundtable", "night", "turret", "victory", "defeat"];
const SFX = {
  "sfx-table": ["vote", "approve", "reject", "card", "sabotage", "success", "fail", "tie"],
  "sfx-drama": ["banish", "unmaskTraitor", "unmaskLoyal", "murder", "roleTraitor", "roleLoyal"],
  "sfx-castle": ["bell", "greet", "toast", "page", "click", "confirm"],
  "voices": ["blip::Day two. The bell has rung.", "blip:Agnes:Let's be clear about this.", "blip:Bram:I'd put myself on it.", "blip:Cora:Okay, the record, honestly.", "blip:Dougal:Aye. Same hands.", "blip:Elspeth:Darlings, really.", "blip:Fergus:Mind who went in the night.", "blip:Greer:I asked for reasons.", "blip:Hamish:Fair dealing, that.", "blip:Isla:Say that again slowly."],
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => window.__audio, null, { timeout: 15000 });

async function save(name, fn, arg) {
  const { b64, peak } = await page.evaluate(async ([fn, arg]) => {
    const { bytes, peak } = await window.__audio[fn](...arg);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { b64: btoa(s), peak };
  }, [fn, arg]);
  const file = path.join(OUT, name + ".wav");
  await fs.writeFile(file, Buffer.from(b64, "base64"));
  const flag = peak < 0.02 ? "  SILENT?" : peak > 0.99 ? "  CLIPPING" : "";
  console.log(`${name.padEnd(12)} peak ${peak.toFixed(2)}${flag}`);
}

for (const t of TRACKS) await save("music-" + t, "renderTrack", [t, secs]);
for (const [name, list] of Object.entries(SFX)) await save(name, "renderSfx", [list, name === "voices" ? 2.4 : 1.6]);
await browser.close();
if (errors.length) { console.log("page errors:\n  " + errors.join("\n  ")); process.exit(1); }
console.log(`Written to ${path.relative(process.cwd(), OUT)}/`);
