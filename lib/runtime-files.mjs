// OpenRender: the files a render keeps between visits. No dependencies. Who may ask for what is lib/runtime.mjs's.
//
//   <artifact>/.runtime/files/
//     blobs/<sha256>                        the bytes, once per render, never written again
//     blobs/<sha256>.preview                a small JPEG of a picture, made by a page
//     shared/<id>.json                      {v: 1, id, name, type, picture, size, hash, by, at}  seen by everyone
//     personal/<who>/<id>.json              each reader's own; who is "me" on this computer, or a visitor (v-...)
//     cleared/<ms>-<set>/set.json           who cleared it; beside it shared/ and personal/ with the entries an agent
//                                           deleted in one go, which can be put back for 30 days
//     in/<pid>-<random>.part                an upload under way
//
// An entry is what makes a file exist. An upload goes into in/, is synced, and then, in one go with no await: every
// check again, the part renamed to its blob, the entry written. So a server killed before the entry leaves a part or a
// blob nobody names (sweep takes it), never half a file, and two uploads can't both take the last room. A blob goes when
// no entry, live or cleared, names it; not while an entry can't be read, since that one may name it.
// Names and types are data in the entry: no path on the disk is made from what a sender says.
// What counts is the different blobs that entries name, cleared ones too: nothing is pushed out to make room.

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import { writeAtomic, syncDir, synced } from "./atomic.mjs";
import { DIR } from "./runtime-storage.mjs";
import { kindOf, cleanName, sizeWords, HEAD } from "./file-kind.mjs";

const MB = 1 << 20, HOUR = 3600_000;
export const FILE_LIMITS = {
  file: 20 * MB, svg: 2 * MB,                          // one file
  files: 5000, bytes: 1024 * MB,                       // a render, over everybody
  visitorsFiles: 1000, visitorsBytes: 200 * MB,        // of that, all visitors of the public address together
};
export const PREVIEW_MAX = 100 << 10;
const KEEP_MS = 30 * 24 * HOUR;                         // what an agent cleared can come back this long
const LEAVE = 2048 * MB, LEAVE_PART = 0.05;             // of the disk: this much, or this part of a small one
const ID = /^f[a-z0-9]{15}$/, ENTRY = /^f[a-z0-9]{15}\.json$/, HASH = /^[0-9a-f]{64}$/, WHO = /^(me|v-[A-Za-z0-9]{8,32})$/;
const SET = /^[a-z0-9]{8,24}$/, SET_DIR = /^(\d{10,16})-([a-z0-9]{8,24})$/;
const ABC = "abcdefghijklmnopqrstuvwxyz0123456789";
const letters = (n) => Array.from({ length: n }, () => ABC[crypto.randomInt(36)]).join("");
const newSet = () => letters(12);

function coded(status, code, message) {
  const e = new StoreError(status, message);
  e.data = { code };
  return e;
}
const count = (n) => n.toLocaleString("en-US");
const missing = (e) => e.code === "ENOENT" || e.code === "ENOTDIR";
const diskFull = (e) => e?.code === "ENOSPC" || e?.code === "EDQUOT";
const samePerson = (a, b) => a.kind === b.kind && (a.kind === "person" || (a.kind === "visitor" ? a.id === b.id : a.name === b.name));

export function openRuntimeFiles({ store, env = process.env, now = Date.now, statfs = fs.statfsSync, limits = {} }) {
  const L = { ...FILE_LIMITS, ...limits };
  const base = (id) => { store.get(id); return path.join(store.rootOf(id), DIR, "files"); };
  const dirOf = (root, scope, who) => {
    if (scope === "shared") return path.join(root, "shared");
    if (scope === "personal" && WHO.test(who || "")) return path.join(root, "personal", who);
    throw coded(400, "bad_scope", "The scope is personal or shared.");
  };
  function writable(id) {
    if (store.get(id).readOnly) throw coded(403, "read_only", "This render is read-only, so it can't keep files.");
  }

  // ---------- what is there

  // Every folder as it was last read, for the renders last used; listed again when its time changed. An entry is never
  // written over, so one that was read is not read again.
  const seen = new Map();          // root -> Map(dir -> {mtime, items, bad})
  function cacheOf(root) {
    const c = seen.get(root) || new Map();
    seen.delete(root); seen.set(root, c);
    if (seen.size > 30) seen.delete(seen.keys().next().value);
    return c;
  }
  // A folder that isn't there is empty. One that can't be read now (too many open files) is an error, never empty.
  const names = (dir) => { try { return fs.readdirSync(dir); } catch (e) { if (missing(e)) return []; throw e; } };
  const timeOf = (dir) => { try { return fs.statSync(dir).mtimeMs; } catch (e) { if (missing(e)) return null; throw e; } };
  function readEntry(file) {
    let e;
    try { e = JSON.parse(fs.readFileSync(file, "utf8")); } catch (x) { if (missing(x)) return null; if (x instanceof SyntaxError) return false; throw x; }
    if (!e || e.v !== 1 || `${e.id}.json` !== path.basename(file) || !HASH.test(e.hash) || !Number.isSafeInteger(e.size) || e.size < 1 || !["person", "agent", "visitor"].includes(e.by?.kind)) return false;
    return { ...e, name: cleanName(e.name), type: /^[a-z]+\/[a-z0-9.+-]+$/.test(e.type) ? e.type : "application/octet-stream", picture: e.picture === true, at: String(e.at || "") };
  }
  // items: id -> entry (in blobs/: name -> true); bad: how many entries nobody can read.
  function folder(root, dir, read = (n) => (ENTRY.test(n) ? readEntry(path.join(dir, n)) : null)) {
    const c = cacheOf(root), mtime = timeOf(dir), hit = c.get(dir);
    if (hit && hit.mtime === mtime) return hit;
    const got = { mtime, items: new Map(), bad: 0 };
    if (mtime == null) { c.delete(dir); return got; }
    for (const n of names(dir)) {
      const key = n.replace(/\.json$/, ""), e = hit?.items.get(key) || read(n);
      if (e) got.items.set(key, e); else if (e === false) got.bad++;
    }
    c.set(dir, got);
    return got;
  }
  // After a write of ours: the folders' times alone don't tell on a disk that counts them in whole seconds. What was read
  // of them still holds, so this costs only a look at the names.
  const stale = (root) => { for (const f of seen.get(root)?.values() || []) f.mtime = NaN; };
  const blobsOf = (root) => folder(root, path.join(root, "blobs"), () => true).items;

  function under(root, top) {      // top: the root itself, or a cleared set
    const out = [];
    let bad = 0;
    const take = (scope, who) => {
      const dir = dirOf(top, scope, who), f = folder(root, dir);
      bad += f.bad;
      for (const e of f.items.values()) out.push({ e, scope, who: scope === "personal" ? who : null, dir });
    };
    take("shared");
    for (const who of names(path.join(top, "personal"))) if (WHO.test(who)) take("personal", who);
    return { items: out, bad };
  }
  // The sets an agent cleared that can still come back, newest first.
  function setsOf(root) {
    const out = [];
    for (const n of names(path.join(root, "cleared"))) {
      const m = SET_DIR.exec(n);
      if (!m || now() - Number(m[1]) > KEEP_MS) continue;
      const dir = path.join(root, "cleared", n), got = under(root, dir);
      out.push({ set: m[2], ms: Number(m[1]), dir, ...got });
    }
    return out.sort((a, b) => b.ms - a.ms);
  }
  // Everything entries name. live and held hold only those whose bytes are there too; named: every hash, or null when
  // an entry can't be read and so nobody knows.
  function look(id) {
    const root = base(id);
    const cur = under(root, root), sets = setsOf(root), blobs = blobsOf(root);
    const here = (x) => blobs.has(x.e.hash);
    const all = [...cur.items, ...sets.flatMap((s) => s.items)];
    return {
      root, blobs, sets: sets.map((s) => ({ ...s, items: s.items.filter(here) })), live: cur.items.filter(here), held: all.filter(here), all,
      named: cur.bad || sets.some((s) => s.bad) ? null : new Set(all.map((x) => x.e.hash)),
    };
  }
  // So many files, and what their different bytes take.
  function sum(list) {
    const sizes = new Map(list.map((x) => [x.e.hash, x.e.size]));
    return { files: list.length, bytes: [...sizes.values()].reduce((n, s) => n + s, 0) };
  }
  const byVisitor = (x) => x.e.by.kind === "visitor";

  // Takes away the blobs of these hashes that no entry names any more.
  function dropUnnamed(id, hashes) {
    const { root, named, blobs } = look(id);
    if (!named) return;
    for (const h of new Set(hashes)) if (!named.has(h)) for (const n of [h, `${h}.preview`]) if (blobs.has(n)) fs.rmSync(path.join(root, "blobs", n), { force: true });
    stale(root);
  }

  // ---------- room

  // What the disk has free and what is left alone of it: macOS and every other program on it start to fail with no room
  // left, and OpenRender's own saves share it. null: this disk doesn't say.
  function disk(id) {
    try {
      const s = statfs(store.rootOf(id)), set = env.OPENRENDER_DISK_FREE_MB;
      const leave = set != null && set !== "" && Number(set) >= 0 ? Number(set) * MB : Math.min(LEAVE, s.blocks * s.bsize * LEAVE_PART);
      const free = s.bavail * s.bsize;
      return Number.isFinite(free) && Number.isFinite(leave) ? { free, leave } : null;
    } catch { return null; }
  }
  const diskWords = (d, what) => (d ? `This computer has ${sizeWords(d.free)} free and OpenRender leaves ${sizeWords(d.leave)} of it alone, so ${what}.` : `This computer is out of room, so ${what}.`);
  function noDisk(d, name, visitor) {
    return coded(507, "disk", visitor ? `The computer this runs on is out of room, so ${name} wasn't kept.` : `${diskWords(d, `${name} wasn't kept`)} Make some room, then try again.`);
  }
  const tooBig = (name, size) => coded(413, "too_big", `${name} is ${size == null ? `over ${sizeWords(L.file)}` : sizeWords(size, { up: true })}. A file can be at most ${sizeWords(L.file)}.`);

  // Throws when a file doesn't fit. hash: null before its bytes are known; then one that may be there already (the same
  // size) is let through, to be judged when it is in. inside: its bytes are on the disk already, in the part.
  function fits(id, at, { size, hash = null, name, visitor, inside = false }) {
    if (hash == null && at.held.some((x) => x.e.size === size)) return;
    const total = sum(at.held), isNew = !at.held.some((x) => x.e.hash === hash);
    const cleared = { files: at.held.length - at.live.length, bytes: total.bytes - sum(at.live).bytes };
    const full = (keeps, part, as) => coded(413, "full", `This render keeps ${keeps} files, ${part && !visitor ? `${part} cleared and still to be put back. Delete some for good in Details, Storage.` : `as ${as} as it can.${visitor ? "" : " Delete some first."}`}`);
    if (total.files >= L.files) throw full(count(L.files), cleared.files && `${count(cleared.files)} of them`, "many");
    if (isNew && total.bytes + size > L.bytes) throw full(`${sizeWords(L.bytes)} of`, cleared.bytes && `${sizeWords(cleared.bytes)} of it`, "much");
    if (visitor) {
      const theirs = at.held.filter(byVisitor), sumOf = sum(theirs);
      if (theirs.length >= L.visitorsFiles || (!theirs.some((x) => x.e.hash === hash) && sumOf.bytes + size > L.visitorsBytes)) throw coded(413, "full", "Visitors have filled the room this render has for them.");
    }
    if (!isNew) return;
    const d = disk(id);
    if (d && inside) d.free += size;
    if (d && d.free - size < d.leave) throw noDisk(d, name, visitor);
  }
  // What this reader may still add.
  function room(id, at, visitor) {
    const total = sum(at.held), theirs = visitor ? at.held.filter(byVisitor) : [], d = disk(id);
    if (total.files >= L.files || (visitor && theirs.length >= L.visitorsFiles)) return 0;
    return Math.max(0, Math.min(L.bytes - total.bytes, visitor ? L.visitorsBytes - sum(theirs).bytes : Infinity, d ? d.free - d.leave : Infinity));
  }

  // ---------- adding

  const coming = new Set();        // the parts being written now
  const CANCELLED = () => coded(499, "cancelled", "Adding the file was cancelled.");

  // The body into a file: hashed and counted on the way, one piece in memory at a time, synced at its end.
  async function receive(req, file, name, signal) {
    const fh = await fs.promises.open(file, "wx", 0o600);
    const hash = crypto.createHash("sha256"), head = [];
    let size = 0, kept = 0, writing = Promise.resolve();
    try {
      await new Promise((resolve, reject) => {
        let over = false;
        const end = (done, v) => {
          if (over) return;
          over = true;
          req.off("data", data); req.off("end", whole); req.off("close", gone); req.off("error", gone); signal?.removeEventListener("abort", stop);
          done(v);
        };
        const data = (c) => {
          size += c.length;
          if (size > L.file) return end(reject, tooBig(name, null));
          hash.update(c);
          if (kept < HEAD) { head.push(Buffer.from(c.subarray(0, HEAD - kept))); kept += head.at(-1).length; }
          req.pause();
          writing = fh.writeFile(c).then(() => { if (!over) req.resume(); }, (e) => end(reject, e));
        };
        const whole = () => end(resolve);
        const gone = () => end(reject, CANCELLED());
        const stop = () => end(reject, CANCELLED());
        req.on("data", data); req.on("end", whole); req.on("close", gone); req.on("error", gone);
        signal?.addEventListener("abort", stop);
        if (signal?.aborted || req.destroyed) stop();
      });
      await writing;
      if (synced()) await fh.sync();
    } finally { await writing; await fh.close(); }
    return { size, hash: hash.digest("hex"), head: Buffer.concat(head) };
  }

  // by: {kind: person | agent, name} or {kind: "visitor", id}; who: whose personal files. still(): throws when it may no
  // longer be added (the permission ended while it came in). -> {file, scope, already?}
  async function add(id, req, { name: given, scope, who, by, signal, still = () => {} }) {
    writable(id);
    const root = base(id), name = cleanName(given), visitor = by.kind === "visitor";
    dirOf(root, scope, who);
    const said = /^\d+$/.test(req.headers["content-length"] || "") ? Number(req.headers["content-length"]) : null;
    if (said > L.file) throw tooBig(name, said);
    if (said === 0) throw coded(400, "empty", `${name} is empty.`);
    if (said != null) fits(id, look(id), { size: said, name, visitor });
    const part = path.join(root, "in", `${process.pid}-${letters(12)}.part`);
    coming.add(part);
    try {
      fs.mkdirSync(path.dirname(part), { recursive: true });
      const got = await receive(req, part, name, signal);
      still();
      return commit(id, part, got, { name, scope, who, by, visitor });
    } catch (e) {
      if (diskFull(e)) { const d = disk(id); throw noDisk(d && d.free < d.leave ? d : null, name, visitor); }      // else a quota, say
      throw e;
    } finally { coming.delete(part); fs.rmSync(part, { force: true }); }
  }
  // Everything is looked at again here, with no await before the entry is written.
  function commit(id, part, { size, hash, head }, { name, scope, who, by, visitor }) {
    writable(id);
    if (!size) throw coded(400, "empty", `${name} is empty.`);
    const { type, picture } = kindOf(head, name);
    if (type === "image/svg+xml" && size > L.svg) throw coded(413, "too_big", `${name} is ${sizeWords(size, { up: true })}. An SVG can be at most ${sizeWords(L.svg)}.`);
    const at = look(id), { root } = at, dir = dirOf(root, scope, who), blobs = path.join(root, "blobs");
    const there = at.live.find((x) => x.dir === dir && x.e.hash === hash && x.e.name === name && samePerson(x.e.by, by));
    if (there) return { ...there, already: true };
    fits(id, at, { size, hash, name, visitor, inside: true });
    let fid;
    do fid = `f${letters(15)}`; while (at.all.some((x) => x.e.id === fid));
    const e = { v: 1, id: fid, name, type, picture, size, hash, by, at: new Date(now()).toISOString() };
    const same = at.all.filter((x) => x.e.hash === hash), file = path.join(blobs, hash);
    fs.mkdirSync(blobs, { recursive: true });
    try {
      // One that nobody names may be what a crash left: ours takes its place.
      let whole = false;
      try { whole = same.length > 0 && fs.statSync(file).size === size; } catch {}
      if (!whole) { fs.renameSync(part, file); syncDir(blobs); }
      // A preview only visitors stand behind says nothing about somebody else's file.
      if (!same.some((x) => !byVisitor(x)) && !(same.length && same.every((x) => samePerson(x.e.by, by)))) fs.rmSync(`${file}.preview`, { force: true });
      writeAtomic(path.join(dir, `${fid}.json`), JSON.stringify(e) + "\n");
      syncDir(dir);
      stale(root);
    } catch (x) { stale(root); dropUnnamed(id, [hash]); throw x; }
    return { e, scope, who: scope === "personal" ? who : null, dir };
  }

  // ---------- reading

  // who: the reader it is for, or null for the person's own look at everybody's. An id that isn't theirs isn't there.
  function find(id, fid, who) {
    if (!ID.test(fid || "")) return null;
    return look(id).live.find((x) => x.e.id === fid && (x.scope === "shared" || who == null || x.who === who)) || null;
  }
  const none = () => coded(404, "no_file", "That file isn't here, or isn't yours to open.");
  // The entry with the path of its bytes, whole.
  function open(id, fid, who, { preview = false } = {}) {
    const x = find(id, fid, who);
    if (!x) throw none();
    const file = path.join(base(id), "blobs", x.e.hash + (preview ? ".preview" : ""));
    let st = null;
    try { st = fs.statSync(file); } catch {}
    if (preview && !st) throw coded(404, "no_preview", "There is no small picture of that file yet.");
    if (!st || (!preview && st.size !== x.e.size)) throw none();
    return { ...x, file };
  }

  // Newest first, as the given reader sees them.
  const newest = (a, b) => (a.e.at < b.e.at ? 1 : a.e.at > b.e.at ? -1 : a.e.id < b.e.id ? -1 : 1);
  function view(x, who) {
    const { e } = x, own = e.by.kind === "visitor" ? e.by.id === who : e.by.kind === "person" && who === "me";
    return {
      id: e.id, name: e.name, type: e.type, size: e.size, at: e.at, shared: x.scope === "shared",
      by: own ? "you" : e.by.kind === "person" ? "owner" : e.by.kind, canDelete: who === "me" || own, picture: e.picture,
    };
  }
  function list(id, scope, who, { access = "yes" } = {}) {
    const at = look(id), dir = dirOf(at.root, scope, who), files = at.live.filter((x) => x.dir === dir);
    return { files: access === "yes" ? files.sort(newest).map((x) => view(x, who)) : [], shared: scope === "shared", access, kept: files.length, used: sum(at.live).bytes, room: room(id, at, who !== "me") };
  }
  // For the person: everybody's, what agents cleared, and the room there is.
  function listAll(id) {
    const at = look(id);
    return {
      files: at.live.sort(newest).map((x) => ({ ...view(x, "me"), scope: x.scope, byName: byVisitor(x) ? null : x.e.by.name || null })),
      visitors: sum(at.live.filter((x) => x.who && x.who !== "me")), total: sum(at.live),
      limits: { file: L.file, svg: L.svg, files: L.files, bytes: L.bytes }, free: disk(id)?.free ?? null,
      cleared: at.sets.filter((s) => s.items.length).map((s) => ({ set: s.set, ...sum(s.items), at: new Date(s.ms).toISOString(), until: new Date(s.ms + KEEP_MS).toISOString(), by: clearedBy(s.dir) })),
    };
  }
  const clearedBy = (dir) => { try { return String(JSON.parse(fs.readFileSync(path.join(dir, "set.json"), "utf8")).by || "An agent"); } catch { return "An agent"; } };
  function summary(id) {
    const { live } = look(id);
    return { personal: sum(live.filter((x) => x.who === "me")), shared: sum(live.filter((x) => x.scope === "shared")), visitors: sum(live.filter((x) => x.who && x.who !== "me")), limit: { files: L.files, bytes: L.bytes } };
  }
  const kept = (id) => sum(look(id).live);

  // ---------- previews

  function checkPreview(id, fid, who) {
    const x = find(id, fid, who);
    if (!x) throw none();
    if (!x.e.picture) throw coded(400, "bad_request", "Only a picture has a small one.");
    if (who !== "me" && who != null && x.e.by.id !== who) throw coded(403, "not_allowed", "Only the person who added it can do that.");
    return x;
  }
  // The first one stays. It belongs to the bytes, so a visitor's is kept only where nobody else has the same ones.
  function setPreview(id, fid, who, data) {
    const x = checkPreview(id, fid, who);
    if (!(data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)) throw coded(400, "bad_request", "A small picture is a JPEG.");
    const at = look(id), d = disk(id), dir = path.join(at.root, "blobs");
    if (at.blobs.has(`${x.e.hash}.preview`) || (d && d.free - data.length < d.leave)) return;
    if (who !== "me" && who != null && at.all.some((y) => y.e.hash === x.e.hash && y.e.by.id !== who)) return;
    writeAtomic(path.join(dir, `${x.e.hash}.preview`), data);
    stale(at.root);
  }

  // ---------- deleting, and putting back what an agent deleted

  // set: the token of one call of an agent; everything it deletes goes together.
  function setFolder(root, set, by) {
    const had = setsOf(root).find((s) => s.set === set);
    if (had) return had;
    const ms = now(), dir = path.join(root, "cleared", `${ms}-${set}`);
    writeAtomic(path.join(dir, "set.json"), JSON.stringify({ v: 1, by: by.name || "An agent" }) + "\n");
    return { set, ms, dir };
  }
  // keep: {by, set?} puts them aside for 30 days, else they are gone.
  function take(id, list, keep) {
    writable(id);
    const root = base(id);
    if (keep?.set != null && !SET.test(keep.set)) throw coded(400, "bad_request", "set is 8 to 24 small letters and digits.");
    const to = keep && list.length ? setFolder(root, keep.set ?? newSet(), keep.by) : null;
    for (const x of list) {
      const file = path.join(x.dir, `${x.e.id}.json`);
      if (to) move(file, dirOf(to.dir, x.scope, x.who)); else fs.rmSync(file, { force: true });
    }
    for (const dir of new Set(list.map((x) => x.dir))) tidy(dir);
    stale(root);
    if (!to) dropUnnamed(id, list.map((x) => x.e.hash));
    return { ...sum(list), ...(to ? { set: to.set, until: new Date(to.ms + KEEP_MS).toISOString() } : {}) };
  }
  function move(file, dir) {
    fs.mkdirSync(dir, { recursive: true });
    try { fs.renameSync(file, path.join(dir, path.basename(file))); } catch (e) { if (!missing(e)) throw e; }
  }
  // A reader's folder with nothing in it goes.
  const tidy = (dir) => { if (path.basename(path.dirname(dir)) === "personal") try { fs.rmdirSync(dir); } catch {} };

  function remove(id, fid, who, keep = null) {
    writable(id);
    const x = find(id, fid, who);
    if (!x) return { id: String(fid), deleted: false };
    if (!view(x, who ?? "me").canDelete) throw coded(403, "not_allowed", "Only the person who added it can delete it.");
    const { set, until } = take(id, [x], keep);
    return { id: x.e.id, deleted: true, scope: x.scope, ...(set ? { set, until } : {}) };
  }
  const PARTS = { personal: (x) => x.who === "me", shared: (x) => x.scope === "shared", visitors: (x) => !!x.who && x.who !== "me", all: () => true };
  // shown: the list the person decided by, "<how many>.<the newest's id>" of everybody's files: others that came since stay.
  function clear(id, scope, keep = null, { shown = null } = {}) {
    if (!Object.hasOwn(PARTS, scope || "")) throw coded(400, "bad_scope", "The scope is personal, shared, visitors or all.");
    const { live } = look(id), list = live.filter(PARTS[scope]);
    if (shown != null && shown !== `${live.length}.${live.sort(newest)[0]?.e.id || ""}`) throw coded(409, "changed", "The files changed while you were looking. Nothing was deleted.");
    const { files, bytes, ...set } = take(id, list, keep);
    return { cleared: files, bytes, scopes: [...new Set(list.map((x) => x.scope))], ...set };
  }
  const oneSet = (id, set) => {
    const s = look(id).sets.find((x) => (set == null ? x.items.length : x.set === set));
    if (!s) throw coded(404, "no_file", "There is nothing left to put back.");
    return s;
  };
  // The newest set, or the one named. A file whose id is there again stays as it is there.
  function putBack(id, set = null) {
    writable(id);
    const s = oneSet(id, set), { root, live } = look(id), there = new Set(live.map((x) => x.e.id));
    const back = s.items.filter((x) => !there.has(x.e.id));
    for (const x of back) move(path.join(x.dir, `${x.e.id}.json`), dirOf(root, x.scope, x.who));
    fs.rmSync(s.dir, { recursive: true, force: true });
    stale(root);
    dropUnnamed(id, s.items.map((x) => x.e.hash));
    return { back: back.length, ...(back.length < s.items.length ? { kept: s.items.length - back.length } : {}), scopes: [...new Set(back.map((x) => x.scope))] };
  }
  function forgetSet(id, set) {
    writable(id);
    const s = oneSet(id, set);
    fs.rmSync(s.dir, { recursive: true, force: true });
    stale(base(id));
    dropUnnamed(id, s.items.map((x) => x.e.hash));
    const { files, bytes } = sum(s.items);
    return { cleared: files, bytes };
  }

  // ---------- leftovers

  // What a killed server left: parts, blobs no entry names and half-written entries, an hour old or more, so nothing
  // another server is still at goes; and the sets whose 30 days are over. Once per render and start, and when asked.
  // A copy under way has blobs before it has their entries: it waits.
  const swept = new Set(), copying = new Set();
  function sweep(id, { again = false } = {}) {
    if (copying.has(id) || (swept.has(id) && !again)) return;
    swept.add(id);
    const root = base(id);
    if (timeOf(root) == null || store.get(id).readOnly) return;
    try {
      const old = (f) => { try { return now() - fs.statSync(f).mtimeMs > HOUR; } catch { return false; } };
      const drop = (dir, which) => { for (const n of names(dir)) { const f = path.join(dir, n); if (which(n, f) && old(f)) fs.rmSync(f, { force: true }); } };
      for (const n of names(path.join(root, "cleared"))) { const m = SET_DIR.exec(n); if (m && now() - Number(m[1]) > KEEP_MS) fs.rmSync(path.join(root, "cleared", n), { recursive: true, force: true }); }
      drop(path.join(root, "in"), (n, f) => !coming.has(f));
      for (const dir of [path.join(root, "shared"), ...names(path.join(root, "personal")).map((w) => path.join(root, "personal", w))]) drop(dir, (n) => n.startsWith(".oa-tmp-"));
      const { named } = look(id);
      if (named) drop(path.join(root, "blobs"), (n) => !named.has(n.replace(/\.preview$/, "")));
    } catch (e) { console.error(`files of ${id}:`, e.message); }
  }

  // ---------- a copy, and the trash

  // The shared files for a render just duplicated, with the same ids, so its saved data still finds them: blobs first,
  // then their entries. Nothing here is ever written over, so a hard link does for a copy; a disk that has none copies,
  // when there is room. -> {copied, left, error?}, or null when there is nothing to say.
  async function copyShared(from, to) {
    if (timeOf(base(from)) == null) return null;
    const { live, root, blobs } = look(from), shared = live.filter((x) => x.scope === "shared"), own = live.filter((x) => x.who === "me").length;
    if (!shared.length) return own ? { copied: 0, left: own } : null;
    const dst = base(to);
    let copied = 0, asked = false;
    const carry = async (rel) => {
      const a = path.join(root, rel), b = path.join(dst, rel);
      try { await fs.promises.link(a, b); return true; } catch (e) { if (e.code === "ENOENT") return false; }
      const d = asked ? null : disk(to);
      asked = true;
      if (d && d.free - sum(shared).bytes < d.leave) throw Object.assign(new Error("no room"), { code: "ENOSPC" });
      try { await fs.promises.copyFile(a, b, fs.constants.COPYFILE_FICLONE); } catch (e) { if (e.code === "ENOENT") return false; throw e; }
      if (synced()) { const fh = await fs.promises.open(b, "r+"); try { await fh.sync(); } finally { await fh.close(); } }
      return true;
    };
    copying.add(to);
    try {
      for (const d of ["blobs", "shared"]) fs.mkdirSync(path.join(dst, d), { recursive: true });
      const came = new Set();
      for (const h of new Set(shared.map((x) => x.e.hash))) {
        if (!(await carry(path.join("blobs", h)))) continue;
        came.add(h);
        if (blobs.has(`${h}.preview`)) await carry(path.join("blobs", `${h}.preview`));
      }
      syncDir(path.join(dst, "blobs"));
      for (const x of shared) if (came.has(x.e.hash) && await carry(path.join("shared", `${x.e.id}.json`))) copied++;
      return { copied, left: own };
    } catch (e) {
      if (!diskFull(e)) console.error(e);
      fs.rmSync(dst, { recursive: true, force: true });
      return { copied: 0, left: shared.length + own, error: diskFull(e) ? `${diskWords(disk(to), "the files didn't come along")} They stay with the original.` : "The files didn't come along. They stay with the original." };
    } finally { copying.delete(to); stale(dst); }
  }
  // How many files a render's folder keeps, one in the trash too.
  function countIn(folder) {
    const at = path.join(folder, DIR, "files");
    const n = (dir) => names(dir).filter((x) => ENTRY.test(x)).length;
    try { return n(path.join(at, "shared")) + names(path.join(at, "personal")).reduce((s, w) => s + n(path.join(at, "personal", w)), 0); } catch { return 0; }
  }

  return { add, open, view, list, listAll, summary, kept, checkPreview, setPreview, remove, clear, putBack, sets: (id) => look(id).sets.filter((s) => s.items.length), forgetSet, sweep, copyShared, countIn };
}
