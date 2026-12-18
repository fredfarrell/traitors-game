// Client for the game server. The API key lives only in this browser's
// localStorage and travels as a header; the server falls back to its own
// environment if none is sent.

const KEY = "traitors-api-key";
const MODEL = "traitors-model";

function getKey() {
  let key = localStorage.getItem(KEY) || "";
  if (!key) {
    key = (window.prompt("Enter your Anthropic API key (stored only in this browser). Leave blank to use the server's key:") || "").trim();
    if (key) localStorage.setItem(KEY, key);
    else localStorage.setItem(KEY, "-"); // remembered: use the server's key
  }
  return key === "-" ? "" : key;
}

async function call(path, body, method = "POST") {
  const headers = { "content-type": "application/json" };
  const key = getKey();
  if (key) headers["x-api-key"] = key;
  const model = localStorage.getItem(MODEL);
  if (model) headers["x-model"] = model;
  const resp = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await resp.json();
  if (!resp.ok || data.error) {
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
  advance: (since) => call("/api/advance", { since }),
  act: (action) => call("/api/act", action),
  talk: (npcId, message, place) => call("/api/talk", { npcId, message, place }),
  endTalk: (npcId) => call("/api/talk/end", { npcId }).catch(() => {}),
  morning: () => call("/api/morning", {}),
  overhear: (chat, line) => call("/api/overhear", { chat, line }).catch(() => {}),
  grid: (name, score) => call("/api/grid", { name, score }).catch(() => {}),
};
