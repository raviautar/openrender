// The disk, as every module of lib/ and the hosted site's server reach it: node:fs, with one check in front.
//
// On a laptop nothing is kept in and this is node:fs as it is. The hosted site answers many people from one process, with
// each person's renders in a folder of their own, and a person writes what their own renders hold: names of versions, of
// artboards, of files. So there each request runs kept in: keepTo({own, read}, fn), and whatever fn does, now or later
// (timers, promises), reads and writes under `own` and only reads under `read`. A path is followed first, links and all:
// one that ends up anywhere else is refused, wherever its name came from.
//
//   keepTo({own: [dirs], read: [dirs], exports: dir}, fn)   run fn kept in; its exports are made in exports, under own
//   keepAll({own, read})                      from now on, what runs outside every keepTo is kept in these (they add up)
//
// Only what is listed below exists here: a function of node:fs somebody needs is added with its check, never around it.
// test/files.test.mjs holds that no module of lib/ imports node:fs itself. No dependencies.

import real from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";

// One for the whole process: the site's bundler may carry a copy of this file beside the one lib/ loads.
const S = (globalThis[Symbol.for("openrender.files")] ||= { now: new AsyncLocalStorage(), all: null });

const dirs = (list) => (list || []).map((d) => followed(path.resolve(d)) || path.resolve(d));
const rules = ({ own, read, exports = null }) => ({ own: dirs(own), read: dirs(read), exports });
const made = new WeakMap();      // the rules of a keepTo asked for again and again, worked out once

export function keepTo(keep, fn) {
  if (!made.has(keep)) made.set(keep, rules(keep));
  return S.now.run(made.get(keep), fn);
}
export function keepAll(keep) {
  const r = rules(keep), was = S.all || { own: [], read: [] };
  S.all = { own: [...new Set([...was.own, ...r.own])], read: [...new Set([...was.read, ...r.read])] };
}

// Where an export's work is put (a browser's profile, the picture it takes): the folder keepTo was given for it, one of
// the person's own, else the one every export on this machine shares.
export const exportsDir = () => (S.now.getStore() || S.all)?.exports || path.join(os.tmpdir(), "openrender-export");

// Where a path really is: the part of it that is there with every link followed, then the rest. null for a link to
// nowhere, since a write through it would land there.
function followed(p) {
  for (let at = p, rest = ""; ;) {
    try { return path.join(real.realpathSync.native(at), rest); } catch (e) {
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return null;
    }
    try { if (real.lstatSync(at).isSymbolicLink()) return null; } catch {}
    const up = path.dirname(at);
    if (up === at) return null;
    rest = path.join(path.basename(at), rest);
    at = up;
  }
}
const under = (dir, p) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

function allowed(p, write) {
  const keep = S.now.getStore() || S.all;
  if (!keep) return true;
  const name = p instanceof URL ? fileURLToPath(p) : Buffer.isBuffer(p) ? p.toString() : p;
  if (typeof name !== "string" || name.includes("\0")) return false;
  const at = followed(path.resolve(name));
  return at != null && (keep.own.some((d) => under(d, at)) || (!write && keep.read.some((d) => under(d, at))));
}
// Says nothing of where: the words of an error can reach the person who asked.
const refused = () => Object.assign(new Error("that file is outside this person's folder"), { code: "EACCES" });
const check = (p, write) => { if (!allowed(p, write)) throw refused(); };

// A name that is only a name: the id of a version or a change, the hash a blob goes by. A render's folder holds lists of
// them, and on the hosted site a person writes what their own folder holds: one with a way up in it ("../..") would be
// a place in somebody else's. Each is checked where it becomes a path.
export const plainName = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s);

const reads = (name) => (p, ...more) => { check(p, false); return real[name](p, ...more); };
const writes = (name) => (p, ...more) => { check(p, true); return real[name](p, ...more); };
// With a callback: the refusal goes there.
const later = (name, write) => (p, ...more) => {
  let ok = false;
  try { ok = allowed(p, typeof write === "function" ? write(more) : write); } catch {}
  if (!ok) return queueMicrotask(() => more.at(-1)(refused()));
  return real[name](p, ...more);
};
// Opened to be read only: "r", or numbers with nothing in them that writes.
const { O_WRONLY, O_RDWR, O_CREAT, O_TRUNC, O_APPEND } = real.constants;
const opensToWrite = ([flags]) => (typeof flags === "number" ? (flags & (O_WRONLY | O_RDWR | O_CREAT | O_TRUNC | O_APPEND)) !== 0 : typeof flags === "string" && flags !== "r");
const realpathSync = reads("realpathSync");
realpathSync.native = (p, ...more) => { check(p, false); return real.realpathSync.native(p, ...more); };

export default {
  constants: real.constants,
  existsSync: (p) => { try { return allowed(p, false) && real.existsSync(p); } catch { return false; } },
  readFileSync: (p, ...more) => { if (typeof p !== "number") check(p, false); return real.readFileSync(p, ...more); },
  statSync: reads("statSync"),
  lstatSync: reads("lstatSync"),
  readdirSync: reads("readdirSync"),
  accessSync: reads("accessSync"),
  realpathSync,
  watch: reads("watch"),
  writeFileSync: (p, ...more) => { if (typeof p !== "number") check(p, true); return real.writeFileSync(p, ...more); },
  mkdirSync: writes("mkdirSync"),
  mkdtempSync: writes("mkdtempSync"),
  unlinkSync: writes("unlinkSync"),
  rmSync: writes("rmSync"),
  rmdirSync: writes("rmdirSync"),
  openSync: (p, ...more) => { check(p, opensToWrite(more)); return real.openSync(p, ...more); },
  open: later("open", opensToWrite),
  rm: later("rm", true),
  renameSync: (from, to) => { check(from, true); check(to, true); return real.renameSync(from, to); },
  linkSync: (from, to) => { check(from, true); check(to, true); return real.linkSync(from, to); },
  copyFileSync: (from, to, ...more) => { check(from, false); check(to, true); return real.copyFileSync(from, to, ...more); },
  cpSync: (from, to, ...more) => { check(from, false); check(to, true); return real.cpSync(from, to, ...more); },
  statfsSync: reads("statfsSync"),
  utimesSync: writes("utimesSync"),
  // The same with promises: a refusal rejects.
  promises: {
    ...Object.fromEntries(["readFile", "readdir", "stat", "lstat", "statfs", "access"].map((name) => [name, async (p, ...more) => { check(p, false); return real.promises[name](p, ...more); }])),
    ...Object.fromEntries(["writeFile", "unlink", "mkdir", "rm"].map((name) => [name, async (p, ...more) => { check(p, true); return real.promises[name](p, ...more); }])),
    open: async (p, ...more) => { check(p, opensToWrite(more)); return real.promises.open(p, ...more); },
    copyFile: async (from, to, ...more) => { check(from, false); check(to, true); return real.promises.copyFile(from, to, ...more); },
    link: async (from, to) => { check(from, true); check(to, true); return real.promises.link(from, to); },
    rename: async (from, to) => { check(from, true); check(to, true); return real.promises.rename(from, to); },
  },
  // A stream only of a file that is open already (its path was checked then).
  createReadStream: (p, o) => { if (typeof o?.fd !== "number") check(p, false); return real.createReadStream(p, o); },
  // Of an open file: nothing left to follow.
  ...Object.fromEntries(["closeSync", "close", "readSync", "fstatSync", "fstat", "fsyncSync"].map((name) => [name, (fd, ...more) => real[name](fd, ...more)])),
};
