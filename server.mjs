#!/usr/bin/env node
// OpenRender: a small local server. No dependencies.
//
//   node server.mjs [port]           (default port 4321)
//
// Environment
//   PORT                     the port, when none is given
//   OPENRENDER_DATA          the data folder: artifacts, the trash, pins of pulled canvases
//                            (default ./data in a clone, ~/.openrender/data in an installed plugin)
//   OPENRENDER_CANVASES      the pulled canvases (default ./canvases), shown read-only
//   OPENRENDER_PUBLIC_URL    the address people open, when it is not http://localhost:<port> (a proxy, say)
//   OPENRENDER_ALLOWED_HOSTS more names to answer to, split by commas ("box.local, box.local:8080"). Otherwise only
//                            localhost, 127.0.0.1 and OPENRENDER_PUBLIC_URL's host are answered (lib/gate.mjs)
//   OPENRENDER_ACCESS_TOKEN  a token everyone has to show, for a server a proxy puts within others' reach (16
//                            characters or more; off by default). Browsers are asked for it once; the MCP server and
//                            the CLI send it when they have the same variable
//   OPENRENDER_USER          your name on comments, chat and versions (default You); its first letter is your avatar
//   OPENRENDER_USER_AVATAR   an https address of your photo, shown instead of the letter
//
// The server always listens on 127.0.0.1. The routes are listed in lib/http.mjs. Agents drive it with
// the MCP server (mcp/server.mjs) or the CLI (bin/openrender.mjs).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createApp } from "./lib/http.mjs";
import { keepTidy } from "./lib/tidy.mjs";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 4321;

// Where artifacts live when OPENRENDER_DATA is not set. An installed plugin sits in a cache folder that an update
// replaces, so its data goes to the home folder instead. A plugin installed while this was Open Artifacts
// keeps using ~/.open-artifacts/data until ~/.openrender exists.
export function defaultDataDir(root = ROOT) {
  if (process.env.OPENRENDER_DATA) return path.resolve(process.env.OPENRENDER_DATA);
  if (root.split(path.sep).join("/").includes("/.claude/plugins/")) {
    const old = path.join(os.homedir(), ".open-artifacts", "data");
    if (!fs.existsSync(path.join(os.homedir(), ".openrender")) && fs.existsSync(old)) return old;
    return path.join(os.homedir(), ".openrender", "data");
  }
  return path.join(root, "data");
}

export function defaultCanvasesDir(root = ROOT) {
  return path.resolve(process.env.OPENRENDER_CANVASES || path.join(root, "canvases"));
}

// The base of every link handed out: OPENRENDER_PUBLIC_URL when set, else http://localhost:<port>.
export function publicBase(port) {
  const pub = (process.env.OPENRENDER_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  return pub || `http://localhost:${port}`;
}

// ---------- one server per data folder
//
// <data>/.server.json {pid, port, url, started} says which process serves a data folder. start() takes it with an
// exclusive create before it listens (port and url are null while it starts), fills in the port once it listens,
// and removes it when it stops. A second server for the same folder, whose owner is alive, refuses to start and
// says where the running one is: two servers over one folder would each have their own edit lock. A lock left by
// a process that is gone is taken over.

export const LOCK_NAME = ".server.json";
export const lockPath = (dataDir) => path.join(dataDir, LOCK_NAME);

export function readLock(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(lockPath(dataDir), "utf8"));
    return j && typeof j === "object" && Number.isInteger(j.pid) ? j : null;
  } catch { return null; }
}

// Whether a process is alive and is a Node process (a pid reused by another program after a restart is not ours).
export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); } catch (e) { if (e.code !== "EPERM") return false; }
  if (pid === process.pid || process.platform === "win32") return true;
  try {
    const comm = execFileSync("ps", ["-p", String(pid), "-o", "comm="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return /node/i.test(comm);
  } catch { return true; }   // no ps: trust kill(0)
}

// The lock's owner, when it is alive: {pid, port, url, started}; else null.
export function liveOwner(dataDir) {
  const l = readLock(dataDir);
  return l && processAlive(l.pid) ? l : null;
}

const held = new Set();       // lock files this process holds (a second start() here over the same folder is refused too)

function ownedError(l, dataDir) {
  const where = l.url ? `at ${l.url}` : "(it is still starting)";
  const e = new Error(`OpenRender already runs for this data folder ${where} (pid ${l.pid}); data in ${dataDir}`);
  e.code = "EOWNED";
  e.url = l.url || null;
  e.pid = l.pid;
  e.port = l.port ?? null;
  return e;
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const age = (f) => { try { return Math.abs(Date.now() - fs.statSync(f).mtimeMs); } catch { return 0; } };

function takeLock(dataDir) {
  const file = lockPath(dataDir), taking = file + ".taking";
  const mine = JSON.stringify({ pid: process.pid, port: null, url: null, started: new Date().toISOString() }, null, 2) + "\n";
  for (let i = 0; i < 200; i++) {
    try {
      fs.writeFileSync(file, mine, { flag: "wx" });
      held.add(file);
      return file;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const l = readLock(dataDir);
    if (l && (l.pid !== process.pid || held.has(file)) && processAlive(l.pid)) throw ownedError(l, dataDir);
    // Made a moment ago and nothing in it yet: the one who made it is writing it.
    if (!l && age(file) < 2000) { pause(50); continue; }
    // Stale (its process is gone, or a lock this process left without holding it): taken over by one at a time, who
    // looks again and puts its own in that place, so two that start together can't each throw out the other's.
    try { fs.mkdirSync(taking); } catch (e) {
      if (e.code !== "EEXIST") throw e;
      if (age(taking) > 10000) { try { fs.rmdirSync(taking); } catch {} } else pause(50);
      continue;
    }
    try {
      const is = readLock(dataDir);
      if (fs.existsSync(file) && is?.pid === l?.pid && is?.started === l?.started) {
        fs.writeFileSync(file + `.${process.pid}.tmp`, mine);
        fs.renameSync(file + `.${process.pid}.tmp`, file);
        held.add(file);
        return file;
      }
    } finally { try { fs.rmdirSync(taking); } catch {} }
  }
  throw ownedError(readLock(dataDir) || { pid: 0 }, dataDir);
}

function writeLock(file, data) {
  const tmp = file + `.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

function dropLock(file) {
  if (!held.has(file)) return;
  held.delete(file);
  try {
    const l = JSON.parse(fs.readFileSync(file, "utf8"));
    if (l.pid === process.pid) fs.unlinkSync(file);
  } catch {}
}
process.once("exit", () => { for (const f of [...held]) dropLock(f); });

// Start the server. Resolves once it listens, with {server, store, hub, close, port, url, publicUrl}.
// port 0 picks a free one. log() gets one line when it is up (the MCP server sends it to stderr).
// Rejects with code "EOWNED" (and url, pid, port) when another live server holds the data folder.
export function start({
  port = DEFAULT_PORT, host = HOST, dataDir = defaultDataDir(), canvasesDir = defaultCanvasesDir(),
  watch = true, log = (line) => console.log(line),
} = {}) {
  let lock;
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) {
    return Promise.reject(Object.assign(new Error(`The data folder ${dataDir} isn't there and can't be made (${e.code}). If it is on another disk, attach that first.`), { code: "ENODATA" }));
  }
  try { lock = takeLock(dataDir); } catch (e) { return Promise.reject(e); }
  let app;
  try { app = createApp({ root: ROOT, dataDir, canvasesDir, watch }); } catch (e) { dropLock(lock); return Promise.reject(e); }
  return new Promise((resolve, reject) => {
    const onError = (e) => { app.close().finally(() => { dropLock(lock); reject(e); }); };
    app.server.once("error", onError);
    app.server.listen(port, host, () => {
      app.server.off("error", onError);
      const actual = app.server.address().port;
      const all = app.store.list();
      const pulled = all.filter((a) => a.readOnly).length;
      const own = all.length - pulled;
      const url = `http://${host}:${actual}`;
      const publicUrl = publicBase(actual);
      let started = new Date().toISOString();
      try { started = readLock(dataDir)?.started || started; } catch {}
      try { writeLock(lock, { pid: process.pid, port: actual, url, started }); } catch {}
      log(`OpenRender on ${publicUrl}  (${own} artifact${own === 1 ? "" : "s"}, ${pulled} pulled canvas${pulled === 1 ? "" : "es"}; data in ${dataDir})`);
      const enough = keepTidy({ dataDir });
      const close = () => { enough(); return app.close().finally(() => dropLock(lock)); };
      resolve({ ...app, close, port: actual, url, publicUrl, dataDir, canvasesDir });
    });
  });
}

// Run as `node server.mjs` (or through the openrender bin link).
const self = (() => {
  try { return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1] || "")).href; } catch { return false; }
})();
if (self) {
  // Something nobody waited for went wrong (a disk with no room, a browser that went away): said in the log, and the
  // server goes on for everybody else.
  process.on("unhandledRejection", (e) => console.error(e));
  const port = Number(process.argv[2] || process.env.PORT || DEFAULT_PORT);
  start({ port }).then((app) => {
    // Stop cleanly (thumbnail browsers included) when asked to.
    const stop = () => app.close().finally(() => process.exit(0));
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  }).catch((e) => {
    console.error(e.code === "EADDRINUSE" ? `OpenRender: port ${port} is in use; pass another one: node server.mjs 5000`
      : /^OPENRENDER_ACCESS_TOKEN/.test(e.message) ? `OpenRender: ${e.message}`
      : e.code === "ENODATA" ? `OpenRender: ${e.message}`
      : e.code === "EOWNED" ? `${e.message}. Open that one, or stop it first.` : e);
    process.exit(1);
  });
}
