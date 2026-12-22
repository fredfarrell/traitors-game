// Client for the game server. Before the first request it asks the server
// what it needs: online, an invite code (entered once; the server then
// remembers this browser with a cookie); and an Anthropic API key only if
// the server has none of its own. A key, if given, lives only in this
// browser's localStorage and travels as a header.

const KEY = "traitors-api-key";
const MODEL = "traitors-model";

let ready = null;
let needKey = false;

async function signIn(message) {
  for (let note = message; ;) {
    const code = window.prompt(note);
    if (code === null) throw new Error("An invite code is needed to play. Reload the page to enter one.");
    const resp = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.trim() }) });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok) return;
    note = `${data.error || "That did not work."} Enter your invite code:`;
  }
}

function setup() {
  return (ready ||= (async () => {
    const config = await (await fetch("/api/config")).json();
    needKey = config.needKey;
    if (config.hosted && !config.player) await signIn("Welcome to Glenmorrow. Enter your invite code:");
  })().catch((e) => { ready = null; throw e; }));
}

function getKey() {
  let key = localStorage.getItem(KEY) || "";
  if (!key && needKey) {
    key = (window.prompt("Enter your Anthropic API key (stored only in this browser). Leave blank to use the server's key:") || "").trim();
    if (key) localStorage.setItem(KEY, key);
    else localStorage.setItem(KEY, "-"); // remembered: use the server's key
  }
  return key === "-" ? "" : key;
}

async function call(path, body, method = "POST", retried = false) {
  await setup();
  const headers = { "content-type": "application/json" };
  const key = getKey();
  if (key) headers["x-api-key"] = key;
  const model = localStorage.getItem(MODEL);
  if (model) headers["x-model"] = model;
  const resp = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await resp.json();
  if (!resp.ok || data.error) {
    if (data.error === "invite" && !retried) {
      // the cookie has gone or the code was withdrawn: ask again, once
      await signIn("Your invite needs entering again. Enter your invite code:");
      return call(path, body, method, true);
    }
    if (data.error === "no_api_key") {
      localStorage.removeItem(KEY);
      throw new Error("The API key was rejected. Try again and enter a valid key.");
    }
    throw new Error(data.error || "request failed");
  }
  return data;
}

export const api = {
  state: () => call("/api/state", null, "GET"),
  newGame: (name, config) => call("/api/new", { name, config }),
  reset: () => call("/api/reset", {}),
  concede: () => call("/api/concede", {}),
  advance: (since) => call("/api/advance", { since }),
  act: (action) => call("/api/act", action),
  talk: (npcId, message, place) => call("/api/talk", { npcId, message, place }),
  endTalk: (npcId) => call("/api/talk/end", { npcId }).catch(() => {}),
  morning: () => call("/api/morning", {}),
  overhear: (chat, line) => call("/api/overhear", { chat, line }).catch(() => {}),
  grid: (name, score) => call("/api/grid", { name, score }).catch(() => {}),
};
