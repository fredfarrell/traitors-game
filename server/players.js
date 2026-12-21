// Who is playing. On your own computer there is one player and one game
// (data/save.json), as always. When the server is put online for friends,
// TRAITORS_INVITES lists invite codes and the names they belong to:
//
//   TRAITORS_INVITES=fred:oak-lantern-42,alice:grey-heron-17
//
// A friend enters their code once; the browser then keeps a signed cookie
// with their name (TRAITORS_SECRET signs it, so it cannot be forged), and
// each name has its own game under data/players/<name>/. Removing a code
// from the list locks that friend out at their next request.

import crypto from "node:crypto";

const COOKIE = "traitors_player";
const YEAR = 365 * 24 * 3600;

export function parseInvites(text = process.env.TRAITORS_INVITES || "") {
  const byCode = new Map();
  for (const part of text.split(",")) {
    const i = part.indexOf(":");
    if (i < 1) continue;
    const name = part.slice(0, i).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const code = part.slice(i + 1).trim();
    if (name && code) byCode.set(code, name);
  }
  return byCode;
}

export const invites = parseInvites();
export const hosted = invites.size > 0;

const secret = process.env.TRAITORS_SECRET || "";
if (hosted && secret.length < 16) {
  console.error("TRAITORS_INVITES is set but TRAITORS_SECRET is missing or shorter than 16 characters; refusing to start.");
  process.exit(1);
}

const sign = (name) => crypto.createHmac("sha256", secret).update(name).digest("base64url");

function cookieValue(req) {
  for (const part of (req.get("cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
}

// The player behind a request: "local" on your own machine, the invited
// name online, or null if they have not entered a valid code.
export function playerOf(req) {
  if (!hosted) return "local";
  const v = cookieValue(req);
  if (!v) return null;
  const dot = v.lastIndexOf(".");
  if (dot < 1) return null;
  const name = v.slice(0, dot), mac = Buffer.from(v.slice(dot + 1)), want = Buffer.from(sign(name));
  if (mac.length !== want.length || !crypto.timingSafeEqual(mac, want)) return null;
  return [...invites.values()].includes(name) ? name : null;
}

export function setPlayerCookie(req, res, name) {
  const secure = req.secure ? "; Secure" : "";
  res.set("Set-Cookie", `${COOKIE}=${encodeURIComponent(`${name}.${sign(name)}`)}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure}`);
}

// A guessed code costs a try; ten wrong tries an hour per address is plenty
// for a friend with a typo and useless for anyone guessing.
const tries = new Map();
export function tooManyTries(ip) {
  const now = Date.now();
  const t = (tries.get(ip) || []).filter((x) => now - x < 3600_000);
  tries.set(ip, t);
  return t.length >= 10;
}
export function noteFailedTry(ip) { (tries.get(ip) || tries.set(ip, []).get(ip)).push(Date.now()); }
