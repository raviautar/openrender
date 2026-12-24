// Claude Code's session id as the server sees it: a hash, the same in the MCP server (x-openrender-asker) and in its hooks
// (bin/at-work.mjs). And the mark that lets those hooks act at all: when its session first uses an OpenRender on this
// computer, the MCP server leaves a file named by that hash, holding only that server's address (touched at most once a
// minute after); the hook does nothing unless it finds one younger than a day, and sends only there. Marks older than a
// day are swept. OPENRENDER_AT_WORK=off turns the hooks off. The disk through lib/files.mjs. No dependencies.
import crypto from "node:crypto";
import fs from "./files.mjs";
import os from "node:os";
import path from "node:path";

export const askerOf = (id) => (typeof id === "string" && id.trim() ? crypto.createHash("sha256").update(`openrender ${id.trim()}`).digest("hex").slice(0, 32) : null);

export const AT_WORK_OFF = "OPENRENDER_AT_WORK";
export const atWorkOff = (env = process.env) => /^(off|0|no|false)$/i.test(String(env[AT_WORK_OFF] || "").trim());

const DAY = 24 * 60 * 60 * 1000;
const isAsker = (a) => typeof a === "string" && /^[0-9a-f]{32}$/.test(a);

// A cache folder, not ~/.openrender (whether that folder exists decides where the server keeps its data).
export function marksDir(env = process.env) {
  if (env.OPENRENDER_AT_WORK_DIR) return env.OPENRENDER_AT_WORK_DIR;
  const home = os.homedir();
  const base = process.platform === "darwin" ? path.join(home, "Library", "Caches")
    : process.platform === "win32" ? (env.LOCALAPPDATA || path.join(home, "AppData", "Local"))
    : (env.XDG_CACHE_HOME || path.join(home, ".cache"));
  return path.join(base, "openrender", "at-work");
}

let lastMark = { asker: null, base: null, at: 0 };
export function markSession(asker, url, env = process.env, now = Date.now()) {
  const base = localServer(url);
  if (!isAsker(asker) || !base || atWorkOff(env)) return false;
  if (lastMark.asker === asker && lastMark.base === base && now - lastMark.at < 60_000) return true;
  try {
    const dir = marksDir(env);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, asker);
    fs.writeFileSync(file, base);
    const t = new Date(now);
    fs.utimesSync(file, t, t);
    if (lastMark.asker !== asker) {
      for (const name of fs.readdirSync(dir)) {
        if (!isAsker(name) || name === asker) continue;
        try { const p = path.join(dir, name); if (now - fs.statSync(p).mtimeMs >= DAY) fs.unlinkSync(p); } catch {}
      }
    }
    lastMark = { asker, base, at: now };
    return true;
  } catch { return false; }
}

// The address of the OpenRender this session used, if it left its mark less than a day ago and it is on this computer.
export function marked(asker, env = process.env, now = Date.now()) {
  if (!isAsker(asker)) return null;
  try {
    const file = path.join(marksDir(env), asker);
    if (now - fs.statSync(file).mtimeMs >= DAY) return null;
    return localServer(fs.readFileSync(file, "utf8").slice(0, 200).trim());
  } catch { return null; }
}

// Only a server on this computer: 127.0.0.1, localhost or ::1. Anything else (a hosted one): null.
export function localServer(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return null;
    return u.origin;
  } catch { return null; }
}
