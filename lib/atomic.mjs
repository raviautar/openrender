// Writing files so that a reader, a crash or a full disk never leaves half of one. No dependencies.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const tmpName = (file) => path.join(path.dirname(file), `.oa-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
const drop = (f) => { try { fs.unlinkSync(f); } catch {} };

// The bytes are on the disk, not only handed to it, before the name points at them: after a power cut the file is the
// old one or the new one, never an empty one. OPENRENDER_FSYNC=0 leaves that out (a folder nobody keeps: tests, or the
// hosted site's copy of what its database holds).
const synced = () => process.env.OPENRENDER_FSYNC !== "0";

function writeTmp(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  let fd = null;
  try {
    fd = fs.openSync(tmp, "wx", 0o666);
    fs.writeFileSync(fd, data);
    if (synced()) fs.fsyncSync(fd);
  } catch (e) {
    if (fd != null) { try { fs.closeSync(fd); } catch {} }
    drop(tmp);
    throw e;
  }
  fs.closeSync(fd);
  return tmp;
}

// Through a temporary file in the same folder.
export function writeAtomic(file, data) {
  const tmp = writeTmp(file, data);
  try { fs.renameSync(tmp, file); } catch (e) { drop(tmp); throw e; }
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
