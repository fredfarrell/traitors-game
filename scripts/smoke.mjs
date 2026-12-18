// Browser smoke test: plays the game through the real client against the
// dev servers (npm run dev, ideally with TRAITORS_MOCK=1 on the server so
// no API calls are made). Screenshots land in scripts/shots/.
//
//   node scripts/smoke.mjs [days=2] [url=http://localhost:5173/] [role]
//
// With role=traitor (or loyal) new games are dealt until the human has that
// role, so the turret and the murder vote can be exercised.

import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "shots");
await fs.mkdir(OUT, { recursive: true });
const maxDays = Number(process.argv[2] || 2);
const url = process.argv[3] || "http://localhost:5173/";
const wantRole = process.argv[4] || "";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const errors = [];
page.on("dialog", (d) => d.accept(""));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("response", async (r) => {
  if (r.status() >= 400 && r.url().includes("/api/")) {
    let body = ""; try { body = (await r.text()).slice(0, 200); } catch {}
    const msg = `${r.status()} ${r.request().method()} ${r.url()} ${body}`;
    errors.push(msg);
    console.log(`  !! ${msg}`);
  } else if (r.status() >= 400) {
    errors.push(`${r.status()} ${r.url()}`); // a missing asset: say which
  }
});
let n = 0;
// Each screenshot also notes the music playing, so the run ends with the
// order the tracks came in (title, castle, table...).
const tracks = [];
const shot = async (name) => {
  const s = await page.evaluate(() => window.__audio && window.__audio.status()).catch(() => null);
  if (s && s.track && tracks[tracks.length - 1] !== s.track) tracks.push(s.track);
  return page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, "0")}-${name}.png`) });
};
const wait = (ms) => page.waitForTimeout(ms);

for (let deal = 0; deal < 40; deal++) {
  await fetch(new URL("/api/reset", url), { method: "POST" }).catch(() => {});
  await page.goto(url);
  await page.waitForSelector("#chat-input-row.active", { timeout: 15000 });
  if (!deal) await shot("title");
  await page.fill("#chat-input", "Morgan");
  await page.keyboard.press("Enter");
  await wait(1500);
  const role = await page.evaluate(() => window.__game.registry.get("snap")?.me.role);
  console.log(`dealt: Morgan is ${role}`);
  if (!wantRole || role === wantRole) break;
}
await shot("role");
await page.keyboard.press("e");
await wait(1500);
await shot("castle");

// the guests' own conversations: stand next to a pair and listen
await wait(3500);
const pair = await page.evaluate(() => {
  const s = window.__game.scene.getScene("castle");
  const c = s.chats[0];
  return c ? { a: c.a, b: c.b, place: c.place, lines: c.lines.length, done: c.done } : null;
});
console.log("first conversation:", JSON.stringify(pair));
if (pair && pair.lines) {
  await page.evaluate(() => {
    const s = window.__game.scene.getScene("castle");
    const c = s.chats[0];
    const npc = s.npcById(c.lines[c.lines.length - 1].speaker);
    s.player.body.reset(npc.x + 14, npc.y + 4);
  });
  await wait(1500);
  await shot("overhear");
  const heard = await page.evaluate(() => (window.__game.registry.get("snap").whispers || []).length);
  console.log("overheard lines:", heard);
}

// the journal's three pages
await page.keyboard.press("j"); await wait(400); await shot("journal-record");
await page.keyboard.press("Tab"); await wait(300);
await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); await wait(300);
await shot("journal-table");
await page.keyboard.press("Tab"); await wait(300); await shot("journal-whispers");
await page.keyboard.press("j"); await wait(400);

// walk up to the first guest and talk
await page.evaluate(() => {
  const s = window.__game.scene.getScene("castle");
  const npc = s.npcs.getChildren()[0];
  npc.target = null; npc.waitUntil = Infinity; npc.body.reset(npc.x, npc.y);
  s.player.body.reset(npc.x + 13, npc.y);
});
await wait(300);
await page.keyboard.press("e");
await wait(900);
await shot("talk-open");
await page.waitForSelector("#chat-input-row.active", { timeout: 5000 });
await page.fill("#chat-input", "Who do you think we can trust?");
await page.keyboard.press("Enter");
await wait(2500);
await shot("talk-reply");
await page.keyboard.press("Escape");
await wait(600);

async function ringBell() {
  await page.evaluate(() => {
    const s = window.__game.scene.getScene("castle");
    s.player.body.reset(22 * 16 + 8, 14 * 16 + 8);
  });
  await wait(300);
  await page.keyboard.press("e");
  await wait(2000);
}
await ringBell();
await shot("table-start");

let days = 1;
let lastBody = "";
for (let i = 0; i < 400; i++) {
  const st = await page.evaluate(() => {
    const g = window.__game;
    const active = ["castle", "table", "gameover", "title"].find((k) => g.scene.isActive(k));
    const t = g.scene.getScene("table");
    const typing = !!document.querySelector("#chat-input-row.active");
    const buttons = (t && t.buttons ? t.buttons : []).filter((b) => b.input && b.input.enabled).map((b) => b.text.trim());
    const snap = g.registry.get("snap");
    return {
      active, typing, buttons, picking: !!(t && t.onSeatClick),
      pending: snap && snap.pending ? snap.pending : null,
      body: t && t.bodyText ? t.bodyText.text.slice(0, 90) : "",
      speaker: t && t.speakerText ? t.speakerText.text : "",
      phase: snap ? snap.view.phase : "?", day: snap ? snap.view.day : 0,
    };
  });
  const line = `${st.speaker}: ${st.body}`;
  if (line !== lastBody && st.body) { console.log(`[${st.phase}${st.pending ? "/" + st.pending.type : ""}${st.typing ? " typing" : ""}] ${line}`); lastBody = line; }

  if (st.active === "gameover") { await shot("gameover"); console.log("GAME OVER"); break; }
  if (st.active === "castle") {
    if (st.day > maxDays) { console.log(`Stopping after day ${st.day - 1}.`); break; }
    if (st.day !== days) {
      days = st.day;
      await wait(3000);
      await shot(`castle-day${st.day}`);
      await page.keyboard.press("j"); await page.keyboard.press("Tab"); await wait(300); await shot(`journal-table-day${st.day}`);
      await page.keyboard.press("Tab"); await wait(300); await shot(`journal-whispers-day${st.day}`);
      await page.keyboard.press("j"); await wait(300);
      await ringBell();
    }
    else await wait(500);
    continue;
  }
  if (st.active !== "table") { await wait(400); continue; }

  if (st.typing) {
    if (st.pending && st.pending.type === "statement") {
      await page.fill("#chat-input", "I trust nobody yet, but whoever was on that mission has explaining to do.");
      await page.keyboard.press("Enter");
    } else if (st.pending && st.pending.type === "conclave" && st.pending.turnsLeft >= 4) {
      // one or two lines in the turret, then retire
      await shot("turret");
      await page.fill("#chat-input", st.pending.turnsLeft === 5 ? "Who do we steer the table towards tomorrow?" : "Agreed. I will back whoever you name.");
      await page.keyboard.press("Enter");
    } else {
      await page.keyboard.press("Escape");
    }
    await wait(300);
    continue;
  }
  if (st.picking && st.pending) {
    await shot(`pick-${st.pending.type}`);
    await page.evaluate((p) => {
      const t = window.__game.scene.getScene("table");
      const count = p.type === "propose" ? p.size : 1;
      for (const id of p.candidates.slice(0, count)) t.onSeatClick(id);
      const confirm = t.buttons.find((b) => b.text.includes("Confirm") && b.input && b.input.enabled);
      if (confirm) confirm.emit("pointerdown");
    }, st.pending);
    await wait(300);
    continue;
  }
  if (st.buttons.length) {
    await shot(`buttons-${st.pending ? st.pending.type : "x"}`);
    await page.evaluate(() => {
      const t = window.__game.scene.getScene("table");
      const b = t.buttons.find((b) => b.input && b.input.enabled);
      b.emit("pointerdown");
    });
    await wait(300);
    continue;
  }
  if (i % 12 === 0) await shot(`table-${st.phase}`);
  await page.keyboard.press("Space");
  await wait(350);
}

const record = await page.evaluate(() => window.__game.registry.get("snap")?.record || "");
console.log("\n--- record ---\n" + record.slice(-1500));
console.log(`\nmusic: ${tracks.join(" > ") || "(none)"}`);
console.log(`${errors.length} console errors`);
for (const e of errors.slice(0, 10)) console.log("  " + e);
await browser.close();
