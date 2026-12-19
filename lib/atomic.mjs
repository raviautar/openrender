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

function writeTmp(file, data, sync = true, mode = 0o666) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  let fd = null;
  try {
    fd = fs.openSync(tmp, "wx", mode);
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
export function writeAtomic(file, data, { sync = true, mode } = {}) {
  const tmp = writeTmp(file, data, sync, mode);
  try { put(tmp, file); } catch (e) { drop(tmp); throw e; }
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
    for (const { file, data } of list) todo.push({ file, tmp: data == null ? null : writeTmp(file, data) });
    asOne(() => { for (const t of todo) { if (t.tmp) { put(t.tmp, t.file); t.tmp = null; } else removeFile(t.file); } });
  } catch (e) { for (const t of todo) if (t.tmp) drop(t.tmp); throw e; }
}

// A file taken away; nothing when there is none. In a change that fails it comes back.
export function removeFile(file) {
  if (!group) { try { fs.unlinkSync(file); } catch (e) { if (e.code !== "ENOENT") throw e; } return; }
  const old = tmpName(file);
  try { fs.renameSync(file, old); } catch (e) { if (e.code === "ENOENT") return; throw e; }
  group.push({ file, old });
}

// ---------- several writes as one change
//
// Everything fn writes and removes through this file, or none of it: when it throws (a disk that filled up on the way),
// what it wrote is put back as it was, the last first, and it throws the same. What is refused is never in all the same:
// its writer would do it a second time. fn answers at once, not with a promise. One inside another goes with the outer one.
let group = null;         // what has been written so far: [{file, old: the file as it was | null}], and {then: what comes after}
export function asOne(fn) {
  const outer = group, mine = group = [];
  try {
    const out = fn();
    if (outer) outer.push(...mine);
    else { group = null; for (const t of mine) if (t.old) drop(t.old); for (const t of mine) if (t.then) { try { t.then(); } catch (e) { console.error(e); } } }
    return out;
  } catch (e) {
    for (const t of mine.reverse()) if (t.file) { try { if (t.old) fs.renameSync(t.old, t.file); else fs.unlinkSync(t.file); } catch {} }
    throw e;
  } finally { group = outer; }
}

// Once the change under way is through, else now: clearing up what it left without use. Never when it fails.
export function whenDone(fn) { if (group) group.push({ then: fn }); else fn(); }

// A file written out takes its place; in a change, what was there is kept beside it until the change is over.
function put(tmp, file) {
  if (!group) return fs.renameSync(tmp, file);
  let old = tmpName(file);
  try { fs.linkSync(file, old); } catch (e) {
    // Nothing there to keep, or a disk with no hard links: a copy does.
    if (e.code === "ENOENT") old = null; else { try { fs.copyFileSync(file, old); } catch (x) { drop(old); throw x; } }
  }
  try { fs.renameSync(tmp, file); } catch (e) { if (old) drop(old); throw e; }
  group.push({ file, old });
}

// A disk that won't take a write, in words a person can do something with: {status, message}; null for anything else.
export function diskError(e) {
  if (["ENOSPC", "EDQUOT"].includes(e?.code)) return { status: 507, message: "the disk is full" };
  if (["EACCES", "EPERM", "EROFS"].includes(e?.code)) return { status: 500, message: "OpenRender isn't allowed to write in its data folder" };
  if (["EMFILE", "ENFILE", "EBUSY", "EIO", "EAGAIN"].includes(e?.code)) return { status: 503, message: "the disk is busy" };
  return null;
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
