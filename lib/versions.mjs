// OpenRender versions of designs, whiteboards, decks and code renders. No dependencies.
//
//   <artifact>/.versions/index.json     the versions, oldest first: [{id, at, startedAt, author, authors, restoredFrom?}]
//   <artifact>/.versions/v/<v>.json     what a version holds: {files: {path: hash}}
//   <artifact>/.versions/blobs/<hash>   each file's bytes, once: versions that share a file share its blob
//
// What a version holds:
//   a design      project/canvas.json, every board file it lists, tweaks.json, and the files under assets/ its
//                 boards and canvas name
//   a whiteboard  whiteboard.json
//   a code render project/code.json and the file it names
//   a deck        project/deck.json (the slides, their order and notes), theme.css, every slide file, and the
//                 files under assets/ the slides name
//
// A code render makes one for every write of an agent, and when the author changes, so each rewrite can be compared.
// Otherwise a write makes a version, or adds to the last one while that one is less than a minute old: one version per
// minute of editing, naming everyone who wrote in it (the person, each agent). A restore is a version of its own.
// Old versions are thinned: every version of the last day, then the last of each hour for a week, then the last of
// each day. A blob no version names any more is removed. An artifact made before versions starts its history at
// its first change after.

import fs, { plainName } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { alone, marked, named, within } from "./version-mark.mjs";
import { StoreError, DECK_INDEX, safeRel } from "./store.mjs";
import { byName } from "../viewer/canvas-ops.js";
import { normalize as normalizeBoard } from "../viewer/board-ops.js";
import { normalizeDeck } from "../viewer/deck-ops.js";
import { sizeOf } from "../viewer/slide-layouts.js";
import { textHash } from "../viewer/board-source.js";
import { CODE_INDEX, normalizeCode, readCodeMeta, hashOf as codeHash } from "./code-files.mjs";
import { MOTION_FILE, readMotionText, hashOf as motionHash } from "./motion-files.mjs";
import { motionChanges } from "./motion-says.mjs";
import { countChanges } from "../viewer/code-diff.js";
import { writeAtomic, asOne, whenDone, readVersionIndex } from "./atomic.mjs";

const TWEAKS = "project/tweaks.json";

export const VERSIONED = ["design", "whiteboard", "slides", "code", "motion"];
export const VERSION_MS = 60 * 1000;
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const DIR = ".versions";
export const KEEP_NOTE = "Every version of the last day is kept, then one an hour for a week, then one a day.";

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
// The first version of an artifact that had none (keepFirst): as it was last changed, marked so no edit joins it. One
// made less than a minute ago doesn't need it, nor does a new one nobody wrote in. A copy does from the start; one made
// empty from another (origin.empty: a design out of a whiteboard) is new.
export const firstVersion = (a, id) => ({ id, at: a.updatedAt, startedAt: a.updatedAt, author: { name: "Earlier edits", kind: "file" }, authors: [{ name: "Earlier edits", kind: "file" }], first: true });
export const needsFirst = (a, t) => (!!a.origin && !a.origin.empty) || (t - Date.parse(a.createdAt) >= VERSION_MS && a.updatedAt !== a.createdAt);
const rid = () => "v" + crypto.randomBytes(5).toString("hex");
const sameAuthor = (a, b) => a && b && a.name === b.name && a.kind === b.kind;

// What changed in a design from one version to the next, in a few words: "2 artboards moved · 1 artboard edited ·
// page “Power test” added". a, b: the canvases (a null: the first version); fa, fb: their manifests (a board's file
// whose bytes changed was edited inside). Empty when nothing a person would name changed.
export function designChanges(a, b, fa = {}, fb = {}, boardDir = "project/") {
  if (!b) return "";
  if (!a) return "First version";
  const parts = [];
  const count = (n, what, verb) => { if (n) parts.push(`${n} ${what}${n === 1 ? "" : "s"} ${verb}`); };
  const pageName = (c, id) => (c.pages || []).find((p) => p.id === id)?.name || id;
  const pa = new Set((a.pages || []).map((p) => p.id)), pb = new Set((b.pages || []).map((p) => p.id));
  for (const p of b.pages || []) if (!pa.has(p.id)) parts.push(`page “${p.name || p.id}” added`);
  for (const p of a.pages || []) if (!pb.has(p.id)) parts.push(`page “${p.name || p.id}” removed`);
  for (const p of b.pages || []) {
    const was = (a.pages || []).find((q) => q.id === p.id);
    if (was && was.name !== p.name) parts.push(`page “${was.name}” renamed “${p.name}”`);
  }
  const ba = a.boards || {}, bb = b.boards || {};
  let added = 0, removed = 0, moved = 0, resized = 0, renamed = 0, edited = 0, paged = 0;
  for (const f of Object.keys(bb)) {
    const x = ba[f], y = bb[f];
    if (!x) { added++; continue; }
    if ((x.page ?? null) !== (y.page ?? null)) paged++;
    else if (x.x !== y.x || x.y !== y.y) moved++;
    if (x.w !== y.w || x.h !== y.h) resized++;
    if ((x.title || "") !== (y.title || "")) renamed++;
    const rel = boardDir + f;
    if (fa[rel] && fb[rel] && fa[rel] !== fb[rel]) edited++;
  }
  for (const f of Object.keys(ba)) if (!bb[f]) removed++;
  count(added, "artboard", "added"); count(removed, "artboard", "removed"); count(edited, "artboard", "edited");
  count(moved, "artboard", "moved"); count(paged, "artboard", "moved to another page"); count(resized, "artboard", "resized"); count(renamed, "artboard", "renamed");
  const na = a.notes || {}, nb = b.notes || {};
  let nAdd = 0, nDel = 0, nChg = 0;
  for (const id of Object.keys(nb)) { if (!na[id]) nAdd++; else if (JSON.stringify(na[id]) !== JSON.stringify(nb[id])) nChg++; }
  for (const id of Object.keys(na)) if (!nb[id]) nDel++;
  count(nAdd, "note", "added"); count(nDel, "note", "removed"); count(nChg, "note", "changed");
  // Where, when it all happened on one page.
  const where = new Set();
  for (const f of Object.keys({ ...ba, ...bb })) if (JSON.stringify(ba[f]) !== JSON.stringify(bb[f]) || (fa[boardDir + f] !== fb[boardDir + f])) where.add((bb[f] || ba[f]).page ?? null);
  for (const id of Object.keys({ ...na, ...nb })) if (JSON.stringify(na[id]) !== JSON.stringify(nb[id])) where.add((nb[id] || na[id]).page ?? null);
  where.delete(null);
  const shown = parts.slice(0, 3).join(" · ") + (parts.length > 3 ? ` and ${parts.length - 3} more` : "");
  if (!shown) return "";
  return where.size === 1 ? `${shown}, on ${pageName(b, [...where][0])}` : shown;
}

// Which versions stay: the newest always, every one of the last day, then the newest of each hour up to a week,
// then the newest of each day; and every one somebody gave a name. index is oldest first; so is what comes back.
export function thinVersions(index, t) {
  const keep = new Set();
  const hours = new Set(), days = new Set();
  for (let i = index.length - 1; i >= 0; i--) {
    const v = index[i];
    const at = Date.parse(v.at) || 0, age = t - at;
    if (i === index.length - 1 || age < DAY || v.name) { keep.add(v.id); continue; }
    const bucket = age < 7 * DAY ? `h${Math.floor(at / HOUR)}` : `d${Math.floor(at / DAY)}`;
    const set = bucket[0] === "h" ? hours : days;
    if (set.has(bucket)) continue;
    set.add(bucket);
    keep.add(v.id);
  }
  return index.filter((v) => keep.has(v.id));
}

// Paths under assets/ that a text names: "assets/x.png", "../assets/x.png", "./assets/x.png".
function assetsNamed(text, out) {
  for (const m of text.matchAll(/(?:^|[^\w/.-])(?:\.{1,2}\/)*assets\/([A-Za-z0-9][\w.@%+-]{0,160})/g)) {
    let name = m[1];
    try { name = decodeURIComponent(name); } catch {}
    if (!name.includes("/") && !name.startsWith(".")) out.add("assets/" + name);
  }
}

export function openVersions({ store, emit = () => {}, user = "You", now = () => Date.now() }) {
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };
  const hashCache = new Map();   // absolute path -> {key, hash}
  const assetCache = new Map();  // absolute path -> {key, names}: the assets a board names, read again only when it changes

  // The assets a file names, or null when it isn't there. Every edit records a version, so a design's boards are
  // looked at on each one: only a board that changed (mtime, size) is read.
  function assetsIn(file) {
    let st;
    try { st = fs.statSync(file); } catch { return null; }
    if (!st.isFile()) return null;
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = assetCache.get(file);
    if (hit && hit.key === key) return hit.names;
    let t;
    try { t = fs.readFileSync(file, "utf8"); } catch { return null; }
    const set = new Set();
    assetsNamed(t, set);
    const names = [...set];
    assetCache.set(file, { key, names });
    if (assetCache.size > 20000) assetCache.clear();
    return names;
  }
  const fresh = new Map();       // "<dir>\0<version>" -> the blobs that version made, while it is the newest

  function authorOf(body = {}) {
    if (body.as === "agent") return { name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent", kind: "agent" };
    return { ...person };
  }

  // The artifact, when it keeps versions here: an own design, whiteboard or deck.
  function kept(id) {
    let a;
    try { a = store.get(id); } catch { return null; }
    if (!VERSIONED.includes(a.type) || a.readOnly) return null;
    return { a, dir: store.rootOf(id) };
  }
  function folder(id) {
    const a = store.get(id);
    if (!VERSIONED.includes(a.type)) throw new StoreError(400, `${id} is a ${a.type}; its versions are under its own path`);
    return { a, dir: store.rootOf(id) };
  }
  const vdir = (dir) => path.join(dir, DIR);
  const readIndex = (dir) => readVersionIndex(path.join(vdir(dir), "index.json"), path.join(vdir(dir), "v"));
  const writeIndex = (dir, index) => writeAtomic(path.join(vdir(dir), "index.json"), JSON.stringify(index, null, 1));
  const manifestFile = (dir, vid) => path.join(vdir(dir), "v", `${vid}.json`);
  // {rel: hash}: only files inside the render, each by the name of a blob.
  const readManifest = (dir, vid) => {
    const files = readJson(manifestFile(dir, vid), null)?.files;
    return files ? Object.fromEntries(Object.entries(files).filter(([rel, h]) => safeRel(rel) && plainName(h))) : null;
  };
  const blobFile = (dir, hash) => path.join(vdir(dir), "blobs", hash);

  function hashOf(file) {
    let st;
    try { st = fs.statSync(file); } catch { return null; }
    if (!st.isFile()) return null;
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = hashCache.get(file);
    if (hit && hit.key === key) return hit.hash;
    const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
    hashCache.set(file, { key, hash });
    if (hashCache.size > 20000) hashCache.clear();
    return hash;
  }

  // The files a version of this artifact holds, as they are now: [rel].
  function filesOf(type, dir) {
    const out = new Set();
    const text = (rel) => { try { return fs.readFileSync(path.join(dir, rel), "utf8"); } catch { return null; } };
    if (type === "whiteboard") {
      if (fs.existsSync(path.join(dir, "whiteboard.json"))) out.add("whiteboard.json");
      return [...out];
    }
    if (type === "code") {
      const rel = "project/" + readCodeMeta(dir).file;
      if (fs.existsSync(path.join(dir, rel))) out.add(CODE_INDEX).add(rel);
      return [...out].filter((r) => fs.existsSync(path.join(dir, r)));
    }
    const named = new Set();
    if (type === "design") {
      const raw = text("project/canvas.json");
      if (raw == null) return [];
      out.add("project/canvas.json");
      assetsNamed(raw, named);
      let c = {};
      try { c = JSON.parse(raw); } catch {}
      for (const f of Object.keys(c.boards || {})) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.dc\.html$/.test(f)) continue;
        const names = assetsIn(path.join(dir, "project", f));
        if (names == null) continue;
        out.add("project/" + f);
        for (const n of names) named.add(n);
      }
      if (fs.existsSync(path.join(dir, "project", "tweaks.json"))) out.add("project/tweaks.json");
    } else if (type === "motion") {
      const raw = text(MOTION_FILE);
      if (raw == null) return [];
      out.add(MOTION_FILE);
      assetsNamed(raw, named);
    } else if (type === "slides") {
      const raw = text(DECK_INDEX);
      if (raw == null) return [];
      out.add(DECK_INDEX);
      let d = {};
      try { d = normalizeDeck(JSON.parse(raw)); } catch {}
      if (fs.existsSync(path.join(dir, "project", "theme.css"))) out.add("project/theme.css");
      for (const s of d.slides || []) {
        const t = text("project/" + s.file);
        if (t == null) continue;
        out.add("project/" + s.file);
        assetsNamed(t, named);
      }
    }
    for (const rel of named) if (fs.existsSync(path.join(dir, rel))) out.add(rel);
    return [...out].sort();
  }

  function manifestNow(type, dir) {
    const files = {};
    for (const rel of filesOf(type, dir)) {
      const h = hashOf(path.join(dir, rel));
      if (h) files[rel] = h;
    }
    return files;
  }

  // Each file's bytes in the blob store, once; a cheap copy where the disk can share them. Returns the hashes it wrote.
  // When one can't be kept (a full disk) there is no version: putting back one that lacks a board would take the board away.
  function keepBlobs(dir, files) {
    const made = new Set();
    for (const [rel, h] of Object.entries(files)) {
      const from = path.join(dir, rel), to = blobFile(dir, h);
      let size;
      try { size = fs.statSync(from).size; } catch { delete files[rel]; continue; }
      try { if (fs.statSync(to).size === size) continue; } catch {}        // (one a power cut left empty is copied again)
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const tmp = to + `.tmp-${process.pid}`;
      try {
        fs.copyFileSync(from, tmp, fs.constants.COPYFILE_FICLONE);
        // The file may have changed between hashing and copying: what was copied is what is kept.
        const got = crypto.createHash("sha1").update(fs.readFileSync(tmp)).digest("hex");
        files[rel] = got;
        fs.renameSync(tmp, blobFile(dir, got));
        made.add(got);
      } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
    }
    return made;
  }

  const sameFiles = (a, b) => {
    if (!a || !b) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
  };

  // After a write: the artifact as it is now becomes the newest version, or joins the last one while that one is
  // less than a minute old. Nothing changed, nothing made. Returns the version's id, or null.
  // apart: this write may take something of the person's away (it replaced or removed something whole), so what they did
  // in the last minute stays a version of its own instead of being written over in it.
  function record(id, author = person, extra = {}, { apart = false } = {}) {
    const k = kept(id);
    if (!k) return null;
    const { a, dir } = k;
    extra = marked(store, extra);
    const files = manifestNow(a.type, dir);
    if (!Object.keys(files).length) return null;
    const index = readIndex(dir);
    const last = index.at(-1);
    const t = now(), iso = new Date(t).toISOString();
    const lastFiles = last ? readManifest(dir, last.id) : null;
    if (!alone(extra) && sameFiles(files, lastFiles)) return last.id;
    const made = keepBlobs(dir, files), gone = [];
    let v;
    // A code render's versions are one author's: an agent's every write is its own.
    const oneAuthor = a.type === "code" && last && (author.kind === "agent" || !sameAuthor(last.author, author));
    const own = apart && last && (last.authors?.length ? last.authors : [last.author]).some((x) => x && x.kind !== "agent");
    if (last && lastFiles && !oneAuthor && !own && !alone(extra) && !alone(last) && within(t, last.startedAt || last.at, VERSION_MS)) {
      // Back to what the version before held (a change and its undo in the same minute): no version for nothing.
      const prev = index.at(-2);
      if (prev && sameFiles(files, readManifest(dir, prev.id))) {
        index.pop();
        writeIndex(dir, index);
        for (const k of fresh.keys()) if (k.startsWith(dir + "\0")) fresh.delete(k);
        whenDone(() => { try { fs.unlinkSync(manifestFile(dir, last.id)); } catch {} gc(dir, index); });
        return prev.id;
      }
      v = last;
      // A file's text from earlier in this minute that nothing else holds: its blob was made in this version and
      // no older version can name it (it would have existed then), so it goes once this is written, not at the next sweep.
      const mine = fresh.get(dir + "\0" + v.id);
      const keepNow = new Set(Object.values(files));
      if (mine) for (const h of Object.values(lastFiles)) if (mine.has(h) && !keepNow.has(h)) { gone.push(h); mine.delete(h); }
      for (const h of made) (mine || fresh.set(dir + "\0" + v.id, new Set()).get(dir + "\0" + v.id)).add(h);
      v.at = iso;
      const list = Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author];
      if (!list.some((x) => sameAuthor(x, author))) list.push({ name: author.name, kind: author.kind });
      v.authors = list;
    } else {
      v = { id: rid(), at: iso, startedAt: iso, author: { name: author.name, kind: author.kind }, authors: [{ name: author.name, kind: author.kind }], ...extra };
      index.push(v);
      for (const k of fresh.keys()) if (k.startsWith(dir + "\0")) fresh.delete(k);
      fresh.set(dir + "\0" + v.id, made);
    }
    writeAtomic(manifestFile(dir, v.id), JSON.stringify({ files }));
    const thinned = thinVersions(index, t);
    writeIndex(dir, thinned);
    whenDone(() => {
      for (const h of gone) { try { fs.unlinkSync(blobFile(dir, h)); } catch {} }
      if (thinned.length === index.length) return;
      const keep = new Set(thinned.map((x) => x.id));
      for (const x of index) if (!keep.has(x.id)) { try { fs.unlinkSync(manifestFile(dir, x.id)); } catch {} }
      gc(dir, thinned);
    });
    return v.id;
  }

  // Right before a change to one that keeps no version yet (it was made before there were versions, or copied in by
  // hand): as it is now becomes its first version, so that change can be taken back.
  function keepFirst(id) {
    if (store.making) return;        // still being made (agent-changes.mjs asNew)
    const k = kept(id);
    if (!k || fs.existsSync(path.join(vdir(k.dir), "index.json")) || !needsFirst(k.a, now())) return;
    const { a, dir } = k;
    if (readIndex(dir).length) return;
    const files = manifestNow(a.type, dir);
    if (!Object.keys(files).length) return;
    keepBlobs(dir, files);
    const v = firstVersion(a, rid());
    writeAtomic(manifestFile(dir, v.id), JSON.stringify({ files }));
    writeIndex(dir, [v]);
  }
  store.beforeChange((id) => { try { keepFirst(id); } catch (e) { console.error(e); } });      // never stops the change

  // Blobs no kept version names go. When what a version names can't be read (on the hosted site, a file that didn't come
  // down), none do: nobody knows what is its.
  function gc(dir, index = readIndex(dir)) {
    const used = new Set();
    for (const v of index) {
      const names = readManifest(dir, v.id);
      if (!names) return 0;
      for (const h of Object.values(names)) used.add(h);
    }
    let removed = 0;
    let names = [];
    try { names = fs.readdirSync(path.join(vdir(dir), "blobs")); } catch {}
    for (const n of names) {
      if (used.has(n) || n.includes(".tmp-")) continue;
      try { fs.unlinkSync(blobFile(dir, n)); removed++; } catch {}
    }
    return removed;
  }

  // Newest first; a design's versions say what changed in them (designChanges), from the version before.
  const canvasCache = new Map();   // blob hash -> parsed canvas
  function canvasOf(dir, files, rel) {
    const h = files?.[rel];
    if (!h) return null;
    if (!canvasCache.has(h)) {
      let c = null;
      try { c = byName(JSON.parse(fs.readFileSync(blobFile(dir, h), "utf8"))); } catch {}
      if (canvasCache.size > 400) canvasCache.clear();
      canvasCache.set(h, c);
    }
    return canvasCache.get(h);
  }
  function list(id) {
    const { a, dir } = folder(id);
    const index = readIndex(dir);
    let changes = null;
    if (a.type === "design") {
      const rel = a.index || "project/canvas.json";
      const boardDir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/") + 1) : "";
      changes = new Map();
      let prev = null, prevFiles = null;
      for (const v of index) {
        const files = readManifest(dir, v.id);
        const c = canvasOf(dir, files, rel);
        try { changes.set(v.id, v.restoredFrom ? "" : designChanges(prev, c, prevFiles || {}, files || {}, boardDir)); } catch {}
        if (c) { prev = c; prevFiles = files; }
      }
    }
    if (a.type === "motion") {
      changes = new Map();
      let prev = null;
      for (const v of index) { const h = readManifest(dir, v.id)?.[MOTION_FILE]; if (h) { if (!v.restoredFrom) changes.set(v.id, motionChanges(prev && blobText(dir, prev), blobText(dir, h), `${prev}:${h}`)); prev = h; } }
    }
    if (a.type === "code") {
      changes = new Map();
      let prev = null;
      for (const v of index) {
        const files = readManifest(dir, v.id);
        if (files) { if (!v.restoredFrom) changes.set(v.id, codeChanges(dir, prev, files)); prev = files; }
      }
    }
    return index.slice().reverse().map((v, k) => ({ ...v, current: k === 0, ...(changes?.get(v.id) ? { changes: changes.get(v.id) } : {}) }));
  }
  // "12 lines added, 3 removed": a code render's text against the version before. Worked out once per pair.
  const pairCache = new Map();
  const textRel = (files) => Object.keys(files || {}).find((r) => r !== CODE_INDEX) || null;
  function codeChanges(dir, before, after) {
    if (!before) return "First version";
    const ra = textRel(before), rb = textRel(after);
    const key = `${before[ra]}:${after[rb]}:${ra === rb}`;
    if (!pairCache.has(key)) {
      let said = "";
      if (before[ra] !== after[rb]) {
        const { added, removed } = countChanges(blobText(dir, before[ra]) || "", blobText(dir, after[rb]) || "");
        const n = (x) => `${x} line${x === 1 ? "" : "s"}`;
        said = [added ? `${n(added)} added` : "", removed ? `${added ? removed : n(removed)} removed` : ""].filter(Boolean).join(", ") || "Line ends changed";
      }
      if (ra !== rb) said = [`now ${rb.replace("project/", "")}`, said].filter(Boolean).join(", ");
      if (pairCache.size > 2000) pairCache.clear();
      pairCache.set(key, said);
    }
    return pairCache.get(key);
  }
  const count = (id) => { try { return readIndex(folder(id).dir).length; } catch { return 0; } };

  function find(id, vid) {
    const { a, dir } = folder(id);
    const index = readIndex(dir);
    const k = index.findIndex((v) => v.id === vid);
    if (k < 0) throw new StoreError(404, `no version ${vid}`);
    const files = readManifest(dir, vid);
    if (!files) throw new StoreError(404, `version ${vid} has no saved copy`);
    return { a, dir, v: index[k], current: k === index.length - 1, files };
  }
  const blobText = (dir, h) => { try { return fs.readFileSync(blobFile(dir, h), "utf8"); } catch { return null; } };

  // One version: when, who, its files, and the artifact as it was, in the shape the live API reads it.
  function get(id, vid) {
    const { a, dir, v, current, files } = find(id, vid);
    const out = { ...v, current, type: a.type, files: Object.keys(files) };
    if (a.type === "design") {
      const raw = files["project/canvas.json"] ? blobText(dir, files["project/canvas.json"]) : null;
      let canvas = null;
      try { canvas = byName(JSON.parse(raw)); } catch {}
      out.canvas = { rev: files["project/canvas.json"]?.slice(0, 12) || null, seq: 0, canvas };
    } else if (a.type === "whiteboard") {
      let board = null;
      try { board = normalizeBoard(JSON.parse(blobText(dir, files["whiteboard.json"]))); } catch {}
      out.board = { rev: files["whiteboard.json"]?.slice(0, 12) || null, seq: 0, board };
    } else if (a.type === "motion") {
      const text = blobText(dir, files[MOTION_FILE]) || "";
      out.motion = { text, hash: motionHash(text), motion: readMotionText(text).motion };
    } else if (a.type === "code") {
      let j = null;
      try { j = JSON.parse(blobText(dir, files[CODE_INDEX])); } catch {}
      const c = normalizeCode(j), rel = textRel(files);
      const text = (rel && blobText(dir, files[rel])) || "";
      out.code = { kind: c.kind, language: c.language, file: c.file, text, hash: codeHash(text) };
    } else {
      let deck = null;
      try { deck = normalizeDeck(JSON.parse(blobText(dir, files[DECK_INDEX]))); } catch {}
      const hashes = {};
      for (const s of deck?.slides || []) { const t = files["project/" + s.file] ? blobText(dir, files["project/" + s.file]) : null; hashes[s.file] = t == null ? null : textHash(t); }
      const { w, h } = sizeOf(deck?.size);
      out.deck = { rev: files[DECK_INDEX]?.slice(0, 12) || null, seq: 0, deck, hashes, theme: null, w, h };
    }
    return out;
  }

  // A file as it was in a version, for its page: the blob, or null when the version doesn't hold it.
  function fileOf(id, vid, rel) {
    const { dir, files } = find(id, vid);
    const h = files[rel];
    if (!h) return null;
    const f = blobFile(dir, h);
    return fs.existsSync(f) ? f : null;
  }

  // Bring a version back: its files are written over the artifact's (board and slide files it doesn't hold go;
  // assets stay), then that is a new version, so nothing is lost. All of it, or nothing when the disk refuses any.
  const restore = (...a) => asOne(() => putBack(...a));
  function putBack(id, vid, author = person) {
    const { a, dir, current, files } = find(id, vid);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    if (current) return { restored: vid, version: vid, unchanged: true };
    const before = filesOf(a.type, dir);
    const wrote = [], removed = [];
    // Board and slide files first, the index last, so a page that reads the index finds its files.
    const index = a.type === "design" ? "project/canvas.json" : a.type === "slides" ? DECK_INDEX : a.type === "code" ? CODE_INDEX : a.type === "motion" ? MOTION_FILE : "whiteboard.json";
    const order = Object.keys(files).sort((x, y) => (x === index) - (y === index));
    // all of them read before the first is written: half a version is none
    const back = [];
    for (const rel of order) {
      const h = files[rel];
      if (hashOf(path.join(dir, rel)) === h) continue;
      try {
        const buf = fs.readFileSync(blobFile(dir, h));
        if (crypto.createHash("sha1").update(buf).digest("hex") !== h) throw new Error("not what was kept");      // cut off by a power cut
        back.push([rel, buf]);
      } catch { throw new StoreError(503, `Nothing was restored: ${rel} of that version can't be read just now. Try again in a moment.`); }
    }
    // A board or a slide that version lists and has no copy of (an older one, kept on a full disk) stays as it is now.
    const was = a.type === "design" ? canvasOf(dir, files, index) : a.type === "slides" && files[index] ? readJson(blobFile(dir, files[index])) : null;
    const listed = new Set([...Object.keys(was?.boards || {}), ...(Array.isArray(was?.slides) ? was.slides : []).map((x) => x?.file)].map((f) => `project/${f}`));
    for (const [rel, buf] of back) { store.writeFile(id, rel, buf); wrote.push(rel); }
    for (const rel of before) {
      if (rel in files || rel.startsWith("assets/") || listed.has(rel)) continue;
      // putFiles, not deleteFile: that one refuses what OpenRender keeps itself, such as a design's tweaks.
      store.putFiles(id, [[rel, null]]);
      removed.push(rel);
    }
    const nv = record(id, author, { restoredFrom: vid });
    const changedFiles = [...wrote, ...removed].filter((r) => r !== index);
    emit({ type: "changed", id, path: index, files: changedFiles, version: nv, restored: vid });
    if (changedFiles.includes(TWEAKS)) emit({ type: "changed", id, path: TWEAKS, version: nv });      // an open page reads them by their own event
    return { restored: vid, version: nv, wrote, removed };
  }

  // A name for a version, or none ("").
  function nameVersion(id, vid, name) {
    const { dir } = folder(id), index = readIndex(dir), v = named(index, vid, name, (status, words) => { throw new StoreError(status, words); });
    writeIndex(dir, index);
    emit({ type: "versions", id, version: vid });
    return { id: vid, ...(v.name ? { name: v.name } : {}) };
  }

  // How many there are and when the newest was last written: from the index alone, so the hosted site needs no old version for it.
  function brief(id) { const index = readIndex(folder(id).dir); return { count: index.length, last: index.at(-1)?.at || null }; }

  return { person, authorOf, record, list, count, brief, get, nameVersion, fileOf, restore, gc, filesOf: (id) => { const k = folder(id); return filesOf(k.a.type, k.dir); },
    // Whether a version of this artifact holds that file.
    holds: (id, rel) => { const k = kept(id); return !!k && filesOf(k.a.type, k.dir).includes(rel); } };
}
