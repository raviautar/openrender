// Whether a newer OpenRender is already on this computer, said in one line: on the home page (GET /api/info, newer) and
// with the agent's first answer (mcp/server.mjs). No call to anywhere: only what is on the disk.
//
//   newerOnDisk(root) -> {now, newer, how} or null
//       root: the folder this OpenRender runs from.
//       The plugin from GitHub runs from <plugins>/cache/<marketplace>/<plugin>/<version>; Claude Code keeps the
//       marketplace's own copy in <plugins>/marketplaces/<marketplace>, which it refreshes by itself. A higher number
//       there: "claude plugin update <plugin>@<marketplace>", then a new session.
//       A clone: the package.json of what it last fetched (git show @{u}:package.json, from its own objects, no fetch).
//       A higher number there: git pull, then start it again.
//   newerLine(n, {server}) -> the line, or ""

import fs from "./files.mjs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const numbers = (v) => (/^\d+\.\d+\.\d+/.test(String(v || "")) ? String(v).match(/^(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number) : null);
// -1, 0 or 1; null when either isn't a version.
export function compareVersions(a, b) {
  const x = numbers(a), y = numbers(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
const versionIn = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")).version || null; } catch { return null; } };

export function newerOnDisk(root, { git = "git" } = {}) {
  const now = versionIn(path.join(root, "package.json"));
  if (!now) return null;
  const parts = path.resolve(root).split(path.sep);
  const at = parts.lastIndexOf("cache");
  if (at > 0 && parts[at - 1] === "plugins" && parts.length === at + 4) {
    const [mkt, plugin] = parts.slice(at + 1, at + 3), plugins = parts.slice(0, at).join(path.sep) || path.sep;
    const copy = path.join(plugins, "marketplaces", mkt);
    const newer = versionIn(path.join(copy, ".claude-plugin", "plugin.json")) || versionIn(path.join(copy, "package.json"));
    return compareVersions(newer, now) === 1 ? { now, newer, how: "plugin", update: `claude plugin update ${plugin}@${mkt}` } : null;
  }
  if (!fs.existsSync(path.join(root, ".git"))) return null;
  let fetched = null;
  try {
    const text = execFileSync(git, ["-C", root, "show", "@{u}:package.json"], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    fetched = JSON.parse(text).version;
  } catch { return null; }
  return compareVersions(fetched, now) === 1 ? { now, newer: fetched, how: "clone", root } : null;
}

// server: said on the home page of the server itself (start it again), not to an agent (a new session starts it).
export function newerLine(n, { server = false } = {}) {
  if (!n) return "";
  if (n.how === "plugin") return `OpenRender ${n.newer} is out, this is ${n.now}: ${n.update}, then a new session.`;
  return `OpenRender ${n.newer} is in your clone's last fetch, this runs ${n.now}: git pull, then ${server ? "start node server.mjs again" : "a new session"}.`;
}
