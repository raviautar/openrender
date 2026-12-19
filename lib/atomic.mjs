// Writing files so that a reader, a crash or a full disk never leaves half of one. No dependencies.

import fs, { plainName } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";

const tmpName = (file) => path.join(path.dirname(file), `.oa-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
const drop = (f) => { try { fs.unlinkSync(f); } catch {} };

// The bytes are on the disk, not only handed to it, before the name points at them: after a power cut the file is the
// old one or the new one, never an empty one. It costs some milliseconds each, so it is for what a person made: a
// history's files and artifact.json (which every change touches) go without (sync: false), and OPENRENDER_FSYNC=0 leaves
// it out everywhere (the hosted site's copy of what its database holds).
export const synced = () => process.env.OPENRENDER_FSYNC !== "0";
const ASIDE = /[\\/]\.[a-z-]*(history|versions|kept|drafts)[\\/]/;

function writeTmp(file, data, sync = true) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  let fd = null;
  try {
    fd = fs.openSync(tmp, "wx", 0o666);
    fs.writeFileSync(fd, data);
    if (sync && synced() && !ASIDE.test(file)) fs.fsyncSync(fd);
  } catch (e) {
    if (fd != null) { try { fs.closeSync(fd); } catch {} }
    drop(tmp);
    throw e;
  }
  fs.closeSync(fd);
  return tmp;
}

// Through a temporary file in the same folder.
export function writeAtomic(file, data, { sync = true } = {}) {
  const tmp = writeTmp(file, data, sync);
  try { fs.renameSync(tmp, file); } catch (e) { drop(tmp); throw e; }
}

// A folder's own list of names on the disk: after it, a file renamed into it is still there after a power cut. Not every
// system can, and then the file's bytes are safe all the same.
export function syncDir(dir) {
  if (!synced()) return;
  try { const fd = fs.openSync(dir, "r"); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch {}
}

// Written out now, in its place when place() is called; drop() takes away one that wasn't placed.
export function writeLater(file, data, { sync = true } = {}) {
  let tmp = writeTmp(file, data, sync);
  return {
    place() { fs.renameSync(tmp, file); tmp = null; },
    drop() { if (tmp) drop(tmp); tmp = null; },
  };
}

// Several files as one change: [{file, data}], data null to remove it. Every new file is written out first (a full
// disk stops it there, with nothing changed), then they take their places in order; when one can't, the ones before
// it go back to what they were. Give the index that names the others last.
export function writeAll(list) {
  const todo = [];
  try {
    for (const { file, data } of list) todo.push({ file, tmp: data == null ? null : writeTmp(file, data), old: null, done: false });
  } catch (e) { for (const t of todo) if (t.tmp) drop(t.tmp); throw e; }
  try {
    for (const t of todo) {
      const keep = tmpName(t.file);
      try { fs.linkSync(t.file, keep); t.old = keep; } catch (e) {
        // Nothing there to keep, or a disk with no hard links: a copy does.
        if (e.code !== "ENOENT") { fs.copyFileSync(t.file, keep); t.old = keep; }
      }
      if (t.tmp) fs.renameSync(t.tmp, t.file);
      else if (t.old) fs.unlinkSync(t.file);
      t.done = true;
    }
  } catch (e) {
    for (const t of todo.slice().reverse()) {
      if (t.tmp) drop(t.tmp);
      if (!t.done) { if (t.old) drop(t.old); continue; }
      try { if (t.old) fs.renameSync(t.old, t.file); else fs.unlinkSync(t.file); } catch {}
    }
    throw e;
  }
  for (const t of todo) if (t.old) drop(t.old);
}

// ---------- reading what will be written again
//
// Read, change, write: a file that could not be read must never look like one that isn't there, or the write after it
// would replace everything in it with a fresh start.

// The bytes, or null when there is no such file. Anything else that goes wrong (too many open files, no permission) throws.
export function readIf(file) {
  try { return fs.readFileSync(file); } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
}

// A JSON file for a change to it: its value, or fallback when there is none. One that isn't JSON (a hand edit gone
// wrong) is set aside beside it first, as .<name>.unreadable-<time>, so the write that follows loses nothing.
export function readToChange(file, fallback) {
  const buf = readIf(file);
  if (buf == null) return fallback;
  try { return JSON.parse(buf.toString("utf8")); } catch {
    if (buf.toString("utf8").trim()) fs.copyFileSync(file, path.join(path.dirname(file), `.${path.basename(file)}.unreadable-${Date.now()}`));
    return fallback;
  }
}

// The list of versions in <dir>/index.json. When that isn't JSON any more it is worked out again from the versions
// themselves (<from>/<id>.json, by their time), so no history is dropped with it. live: the newest version has no file of
// its own (it is the artifact as it is), so the rebuilt list ends with one for that.
export function readVersionIndex(file, from, { live = false } = {}) {
  const buf = readIf(file);
  if (buf == null) return [];
  try { const v = JSON.parse(buf.toString("utf8")); if (Array.isArray(v)) return v.filter((x) => plainName(x?.id)); } catch {}
  let names = [];
  try { names = fs.readdirSync(from); } catch {}
  const made = (id, at) => ({ id, at, startedAt: at, author: { name: "Unknown", kind: "file" } });
  const list = names.filter((n) => /^v[A-Za-z0-9]+\.json$/.test(n)).map((n) => made(n.slice(0, -5), fs.statSync(path.join(from, n)).mtime.toISOString()))
    .sort((a, b) => a.at.localeCompare(b.at));
  // Its name and time hold from one read to the next, and no write joins it.
  if (live && list.length) list.push(made(`${list.at(-1).id}now`, new Date(Date.parse(list.at(-1).at) + 1).toISOString()));
  return list;
}
