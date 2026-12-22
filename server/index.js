// The game server. Each player has one game, saved after every change so a
// page refresh (or a server restart) carries on where it was. On your own
// machine there is a single player and the game lives in data/save.json;
// online, friends sign in with an invite code (see players.js) and each has
// their own game under data/players/<name>/.

import "./env.js";
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GameSession, envConfig } from "./game/session.js";
import { DEFAULT_MODEL } from "./ai/llm.js";
import { hosted, invites, playerOf, setPlayerCookie, tooManyTries, noteFailedTry } from "./players.js";
import { spendToday } from "./ai/spend.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = process.env.TRAITORS_DATA || path.join(ROOT, "data"); // a test server can keep its own save
const PORT = process.env.PORT || 5300;

if (hosted && (process.env.TRAITORS_MOCK || process.env.TRAITORS_BRIDGE)) {
  console.warn("Warning: TRAITORS_MOCK or TRAITORS_BRIDGE is set on a server with invites; the guests will not use the API.");
}

const app = express();
app.set("trust proxy", 1); // behind the host's proxy and Cloudflare: req.secure and req.ip are the visitor's
app.use(express.json({ limit: "1mb" }));

// ---- personas ---------------------------------------------------------------

async function loadPersonas() {
  const dir = path.join(__dirname, "personas");
  const out = {};
  for (const f of await fs.readdir(dir)) {
    if (f.endsWith(".md")) out[f.replace(/\.md$/, "").toLowerCase()] = await fs.readFile(path.join(dir, f), "utf8");
  }
  return out;
}
const personas = await loadPersonas();

// ---- players and their games ---------------------------------------------------
// A table holds one player's game, the queue that serialises the requests
// that move it (the client may fire advance repeatedly, and two steps running
// at once would corrupt the state) and the count of run-aheads in flight.

const tables = new Map();

async function tableOf(name) {
  if (tables.has(name)) return tables.get(name);
  const dir = name === "local" ? DATA : path.join(DATA, "players", name);
  const t = { name, dir, file: path.join(dir, "save.json"), session: null, chain: Promise.resolve(), busy: 0 };
  try {
    t.session = GameSession.restore(JSON.parse(await fs.readFile(t.file, "utf8")), personas);
    console.log(`Resumed ${name}'s game: day ${t.session.state.day}, phase ${t.session.state.phase}.`);
  } catch { /* no save yet */ }
  tables.set(name, t);
  return t;
}

async function save(t) {
  if (!t.session) return;
  await fs.mkdir(t.dir, { recursive: true });
  const tmp = t.file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(t.session), "utf8");
  await fs.rename(tmp, t.file);
}

function serial(t, fn) {
  const run = t.chain.then(fn, fn);
  t.chain = run.catch(() => {});
  return run;
}

function configure(t, req) {
  const s = t.session;
  if (!s) throw new Error("no game in progress");
  s.apiKey = req.get("x-api-key") || process.env.ANTHROPIC_API_KEY || undefined;
  s.model = req.get("x-model") || s.model || DEFAULT_MODEL;
  s.warnings = s.warnings || [];
}

const fail = (res, e, code = 400) => res.status(code).json({ error: e.message || String(e) });

// What the client needs before anything else: whether to ask for an invite
// code, and whether to ask for an API key (only if the server has none).
app.get("/api/config", (req, res) => {
  res.json({ hosted, player: playerOf(req), needKey: !process.env.ANTHROPIC_API_KEY && !process.env.TRAITORS_MOCK && !process.env.TRAITORS_BRIDGE });
});

app.post("/api/login", (req, res) => {
  if (!hosted) return res.json({ player: "local" });
  const ip = req.ip || "?";
  if (tooManyTries(ip)) return res.status(429).json({ error: "Too many wrong codes. Try again in an hour." });
  const name = invites.get(String(req.body?.code || "").trim());
  if (!name) { noteFailedTry(ip); return res.status(403).json({ error: "That invite code is not recognised." }); }
  setPlayerCookie(req, res, name);
  res.json({ player: name });
});

// Every other /api route needs a player; it finds their table on req.table.
app.use("/api", async (req, res, next) => {
  const name = playerOf(req);
  if (!name) return res.status(401).json({ error: "invite" });
  try { req.table = await tableOf(name); next(); } catch (e) { fail(res, e, 500); }
});

// ---- routes ---------------------------------------------------------------

app.get("/api/state", (req, res) => {
  const s = req.table.session;
  if (!s) return res.json({ none: true });
  res.json(s.snapshot());
});

app.get("/api/spend", (_req, res) => res.json(spendToday()));

app.post("/api/new", async (req, res) => {
  const t = req.table;
  try {
    await serial(t, async () => {
      t.session = GameSession.create({ humanName: req.body.name, personas, config: { ...envConfig(), ...(req.body.config || {}) }, model: req.get("x-model") || DEFAULT_MODEL });
      await save(t);
    });
    res.json(t.session.snapshot());
  } catch (e) { fail(res, e); }
});

app.post("/api/reset", async (req, res) => {
  const t = req.table;
  await serial(t, async () => {
    t.session = null;
    // Keep the finished game for later analysis rather than throwing it away.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      await fs.mkdir(path.join(t.dir, "games"), { recursive: true });
      await fs.rename(t.file, path.join(t.dir, "games", `${stamp}.json`));
    } catch {}
  });
  res.json({ ok: true });
});

// Run-ahead: once a reply has gone to the client, the game takes its next
// step in the background, so the next guest is already thinking while the
// player reads the last line. It goes through the same queue as everything
// else and stops wherever the player is needed. Only one step at a time, so
// it never gets further ahead than the event the player is reading.
// The one exception is nightfall: the "night" event costs nothing to make,
// so the guests' night (reflections, conclave, murder) is started straight
// after it, while the player is still reading the votes.
function runAhead(t) {
  t.busy += 1;
  serial(t, async () => {
    const s = t.session;
    try {
      if (!s || s.pending || s.state.phase === "over") return;
      await s.advance();
      if (s === t.session) await save(t);
      if (s === t.session && !s.pending && s.events.at(-1)?.type === "night") {
        await s.advance();
        if (s === t.session) await save(t);
      }
    } catch (e) {
      console.warn(`run-ahead (${t.name}):`, e.message); // the client's own advance will retry and report it
    } finally {
      t.busy -= 1;
    }
  });
}

// Run the game until the human is needed or something new happened. If the
// run-ahead already produced something the client has not seen, that is
// returned at once, without waiting behind a run-ahead still in progress
// (which will produce the next events itself, so no new one is started).
app.post("/api/advance", async (req, res) => {
  const t = req.table;
  try {
    const since = Number(req.body?.since);
    if (t.busy && t.session && Number.isFinite(since) && t.session.events.length > since) {
      return res.json({ ...t.session.snapshot(), fresh: t.session.events.slice(since) });
    }
    const out = await serial(t, async () => {
      configure(t, req);
      const s = t.session;
      const since = Number(req.body?.since ?? s.events.length);
      if (s.events.length <= since && !s.pending) {
        await s.advance();
        await save(t);
      }
      return { ...s.snapshot(), fresh: s.events.slice(since) };
    });
    res.json(out);
    runAhead(t);
  } catch (e) { fail(res, e, 500); }
});

// The human's answer to the pending request, then run on as above.
app.post("/api/act", async (req, res) => {
  const t = req.table;
  try {
    const out = await serial(t, async () => {
      configure(t, req);
      const s = t.session;
      const since = s.events.length;
      s.act(req.body);
      await s.advance();
      await save(t);
      return { ...s.snapshot(), fresh: s.events.slice(since) };
    });
    res.json(out);
    runAhead(t);
  } catch (e) { fail(res, e); }
});

// The player gives up: the other side wins. Queued behind any run-ahead step.
app.post("/api/concede", async (req, res) => {
  const t = req.table;
  try {
    const out = await serial(t, async () => {
      const s = t.session;
      if (!s) throw new Error("no game in progress");
      const since = s.events.length;
      s.concede();
      await save(t);
      return { ...s.snapshot(), fresh: s.events.slice(since) };
    });
    res.json(out);
  } catch (e) { fail(res, e); }
});

app.post("/api/talk", async (req, res) => {
  const t = req.table;
  try {
    const reply = await serial(t, async () => {
      configure(t, req);
      const r = await t.session.talk(req.body.npcId, req.body.message, req.body.place);
      await save(t);
      return r;
    });
    res.json({ reply });
  } catch (e) {
    const msg = e.message || String(e);
    fail(res, { message: /authentication|api key|401/i.test(msg) ? "no_api_key" : /daily budget/.test(msg) ? "The castle has gone quiet for today (the daily budget is spent). Try again tomorrow." : msg }, 500);
  }
});

// The castle polls this through the morning: it starts the guests' own
// conversations if they have not begun and returns them as they grow.
app.post("/api/morning", async (req, res) => {
  const t = req.table;
  try {
    const out = await serial(t, async () => {
      configure(t, req);
      t.session.startMorning();
      if (t.session.dirty) { t.session.dirty = false; await save(t); }
      return t.session.morningInfo();
    });
    res.json(out);
  } catch (e) { fail(res, e, 500); }
});

// The human stood close enough to catch a line.
app.post("/api/overhear", async (req, res) => {
  const t = req.table;
  try {
    const heard = await serial(t, async () => {
      if (!t.session) throw new Error("no game in progress");
      const h = t.session.overhear(Number(req.body.chat), Number(req.body.line));
      if (h) await save(t);
      return h;
    });
    res.json({ heard });
  } catch (e) { fail(res, e); }
});

// The human's own suspicion score for a guest, kept in the journal.
app.post("/api/grid", async (req, res) => {
  const t = req.table;
  try {
    await serial(t, async () => {
      if (!t.session) throw new Error("no game in progress");
      t.session.setGrid(String(req.body.name), req.body.score);
      await save(t);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

app.post("/api/talk/end", async (req, res) => {
  const t = req.table;
  try {
    await serial(t, async () => {
      configure(t, req);
      await t.session.endTalk(req.body.npcId);
      await save(t);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e, 500); }
});

app.use(express.static(path.join(ROOT, "dist")));

// Resume the local game at start-up, as before, so a crash mid-night is noticed.
if (!hosted) await tableOf("local");

app.listen(PORT, () => console.log(`Traitors server on http://localhost:${PORT}${hosted ? ` (${invites.size} invites)` : ""}`));
