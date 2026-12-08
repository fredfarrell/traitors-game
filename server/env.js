// Loads .env from the project root into process.env if it exists, so the
// API key can live in a file that never goes near a terminal or a prompt.
// Import this first: llm.js reads the environment when it loads.
//
// Forgiving on purpose: UTF-8 or UTF-16 (Notepad's "Unicode"), with or
// without a byte-order mark, KEY=VALUE lines, and a bare `sk-ant-...` line
// is taken as ANTHROPIC_API_KEY.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");

function decode(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return buf.subarray(2).swap16().toString("utf16le");
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8");
  // UTF-16 LE without a mark: every other byte is zero in ASCII text
  if (buf.length >= 4 && buf[1] === 0 && buf[3] === 0) return buf.toString("utf16le");
  return buf.toString("utf8");
}

try {
  const text = decode(fs.readFileSync(file));
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith("#")) continue;
    let key, value;
    const eq = line.indexOf("=");
    if (eq > 0) {
      key = line.slice(0, eq).trim();
      value = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
    } else if (line.startsWith("sk-ant-")) {
      key = "ANTHROPIC_API_KEY";
      value = line;
    } else continue;
    if (!(key in process.env)) process.env[key] = value;
  }
} catch {
  // no .env: the key comes from the shell or the browser instead
}
