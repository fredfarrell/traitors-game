// The game server: one game at a time, saved to data/save.json after every
// change so a page refresh (or a server restart) carries on where it was.

import "./env.js";
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GameSession, envConfig } from "./game/session.js";
import { DEFAULT_MODEL } from "./ai/llm.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = process.env.TRAITORS_DATA || path.join(ROOT, "data"); // a test server can keep its own save
const SAVE = path.join(DATA, "save.json");
const PORT = process.env.PORT || 5300;

const app = express();
app.use(express.json({ limit: "1mb" }));

// ---- personas and persistence --------------------------------------------

async function loadPersonas() {
  const dir = path.join(__dirname, "personas");
  const out = {};
  for (const f of await fs.readdir(dir)) {
    if (f.endsWith(".md")) out[f.replace(/\.md$/, "").toLowerCase()] = await fs.readFile(path.join(dir, f), "utf8");
  }
  return out;
}
const personas = await loadPersonas();

let session = null;
try {
  session = GameSession.restore(JSON.parse(await fs.readFile(SAVE, "utf8")), personas);
  console.log(`Resumed game: day ${session.state.day}, phase ${session.state.phase}.`);
} catch { /* no save yet */ }

async function save() {
  await fs.mkdir(DATA, { recursive: true });
  const tmp = SAVE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(session), "utf8");
  await fs.rename(tmp, SAVE);
}

// Requests that move the game are serialised: the client may fire advance
// repeatedly, and two steps running at once would corrupt the state.
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

function configure(req) {
  if (!session) throw new Error("no game in progress");
  session.apiKey = req.get("x-api-key") || process.env.ANTHROPIC_API_KEY || undefined;
  session.model = req.get("x-model") || session.model || DEFAULT_MODEL;
  session.warnings = session.warnings || [];
}

const fail = (res, e, code = 400) => res.status(code).json({ error: e.message || String(e) });

// ---- routes ---------------------------------------------------------------

app.get("/api/state", (_req, res) => {
  if (!session) return res.json({ none: true });
  res.json(session.snapshot());
});

app.post("/api/new", async (req, res) => {
  try {
    await serial(async () => {
      session = GameSession.create({ humanName: req.body.name, personas, config: { ...envConfig(), ...(req.body.config || {}) }, model: req.get("x-model") || DEFAULT_MODEL });
      await save();
    });
    res.json(session.snapshot());
  } catch (e) { fail(res, e); }
});

app.post("/api/reset", async (_req, res) => {
  await serial(async () => {
    session = null;
    // Keep the finished game for later analysis rather than throwing it away.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      await fs.mkdir(path.join(DATA, "games"), { recursive: true });
      await fs.rename(SAVE, path.join(DATA, "games", `${stamp}.json`));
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
let busy = 0;
function runAhead() {
  busy += 1;
  serial(async () => {
    const s = session;
    try {
      if (!s || s.pending || s.state.phase === "over") return;
      await s.advance();
      if (s === session) await save();
      if (s === session && !s.pending && s.events.at(-1)?.type === "night") {
        await s.advance();
        if (s === session) await save();
      }
    } catch (e) {
      console.warn("run-ahead:", e.message); // the client's own advance will retry and report it
    } finally {
      busy -= 1;
    }
  });
}

// Run the game until the human is needed or something new happened. If the
// run-ahead already produced something the client has not seen, that is
// returned at once, without waiting behind a run-ahead still in progress
// (which will produce the next events itself, so no new one is started).
app.post("/api/advance", async (req, res) => {
  try {
    const since = Number(req.body?.since);
    if (busy && session && Number.isFinite(since) && session.events.length > since) {
      return res.json({ ...session.snapshot(), fresh: session.events.slice(since) });
    }
    const out = await serial(async () => {
      configure(req);
      const since = Number(req.body?.since ?? session.events.length);
      if (session.events.length <= since && !session.pending) {
        await session.advance();
        await save();
      }
      return { ...session.snapshot(), fresh: session.events.slice(since) };
    });
    res.json(out);
    runAhead();
  } catch (e) { fail(res, e, 500); }
});

// The human's answer to the pending request, then run on as above.
app.post("/api/act", async (req, res) => {
  try {
    const out = await serial(async () => {
      configure(req);
      const since = session.events.length;
      session.act(req.body);
      await session.advance();
      await save();
      return { ...session.snapshot(), fresh: session.events.slice(since) };
    });
    res.json(out);
    runAhead();
  } catch (e) { fail(res, e); }
});

app.post("/api/talk", async (req, res) => {
  try {
    const reply = await serial(async () => {
      configure(req);
      const r = await session.talk(req.body.npcId, req.body.message, req.body.place);
      await save();
      return r;
    });
    res.json({ reply });
  } catch (e) {
    const msg = e.message || String(e);
    fail(res, { message: /authentication|api key|401/i.test(msg) ? "no_api_key" : msg }, 500);
  }
});

// The castle polls this through the morning: it starts the guests' own
// conversations if they have not begun and returns them as they grow.
app.post("/api/morning", async (req, res) => {
  try {
    const out = await serial(async () => {
      configure(req);
      session.startMorning();
      if (session.dirty) { session.dirty = false; await save(); }
      return session.morningInfo();
    });
    res.json(out);
  } catch (e) { fail(res, e, 500); }
});

// The human stood close enough to catch a line.
app.post("/api/overhear", async (req, res) => {
  try {
    const heard = await serial(async () => {
      const h = session.overhear(Number(req.body.chat), Number(req.body.line));
      if (h) await save();
      return h;
    });
    res.json({ heard });
  } catch (e) { fail(res, e); }
});

// The human's own suspicion score for a guest, kept in the journal.
app.post("/api/grid", async (req, res) => {
  try {
    await serial(async () => { session.setGrid(String(req.body.name), req.body.score); await save(); });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

app.post("/api/talk/end", async (req, res) => {
  try {
    await serial(async () => {
      configure(req);
      await session.endTalk(req.body.npcId);
      await save();
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e, 500); }
});

app.use(express.static(path.join(ROOT, "dist")));

app.listen(PORT, () => console.log(`Traitors server on http://localhost:${PORT}`));
