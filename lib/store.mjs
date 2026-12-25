// OpenRender store: artifacts as plain folders on disk. No dependencies.
//
//   <data>/artifacts/<id>/artifact.json    {id, type, title, createdAt, updatedAt, openedAt, pinned, folder?, archivedAt?}
//   <data>/artifacts/<id>/.artifact.json   the same as it was last named, filed or pinned, for when that one can't be read
//   <data>/artifacts/<id>/project/...       a design: canvas.json and one <board>.dc.html per board
//   <data>/artifacts/<id>/whiteboard.json   a whiteboard: pages and items (viewer/board-ops.js)
//   <data>/artifacts/<id>/doc.json, doc/    a doc: its tabs of Markdown (lib/docs.mjs)
//   <data>/artifacts/<id>/project/sheet.json, project/sheets/   a sheet: the workbook and one file per sheet (lib/sheets.mjs)
//   <data>/artifacts/<id>/project/dash/, datasets/, files/   a dashboard (lib/dash.mjs, lib/dash-files.mjs)
//   <data>/artifacts/<id>/project/code.json, project/<file>   a code render: its kind, and the text itself (lib/code-files.mjs)
//   <data>/artifacts/<id>/project/motion.json, assets/   an animation: its scenes and what moves in them (lib/motion-files.mjs)
//   <data>/artifacts/<id>/comments.json     comments and chat (lib/comments.mjs)
//   <data>/artifacts/<id>/.kept/<key>/...   files replaced or deleted through the files API, for a while
//   <data>/overlay/<name>.json              pinned, openedAt, folder and archivedAt for a pulled canvas (never written in canvases/)
//   <data>/overlay/<name>/comments.json     a pulled canvas's comments
//   <data>/cache/thumbs/                    board thumbnails (lib/thumbs.mjs)
//   <data>/trash/<id>-<time>/               a deleted artifact, until it's restored or deleted for good
//
// A pulled canvas in <canvases>/<name>/ is a read-only design artifact with id <name>.
// Every write to an artifact's content or title bumps its updatedAt.

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { OpError, BLANK_BOARD, byName, invertOps } from "../viewer/canvas-ops.js";
import { dict, own } from "../viewer/own.js";
import { applyEdits } from "../viewer/canvas-undo.js";
import { boxOf, route, spreadSides } from "../viewer/board-geom.js";
import { applyBoardOps, normalize as normalizeBoard, emptyBoard, ordered as boardOrder } from "../viewer/board-ops.js";
import { undoOf as undoOfBoard } from "../viewer/board-undo.js";
import { plainRefs } from "../viewer/page-refs.js";
import { textHash } from "../viewer/board-source.js";
import { readTweaksFile, normalizeTweaks, fitValue, TweakError, cssOf } from "../viewer/tweaks.js";
import { writeNewDoc, docPreview, previewFiles } from "./doc-files.mjs";
import { applyDeckOps, asMeant, normalizeDeck, emptyDeck, withAsides, liftAside, SLIDE_FILE } from "../viewer/deck-ops.js";
import { themeCss, sizeOf, groundVars } from "../viewer/slide-layouts.js";
import { writeNewSheet, sheetPreview, modelKey as sheetKey, BOOK as SHEET_BOOK } from "./sheet-files.mjs";
import { writeNewDash, dashPreview, dashKey, DASH_INDEX, BLOBS_DIR } from "./dash-files.mjs";
import { writeNewDs, dsPreview, dsKey, DS_INDEX } from "./ds.mjs";
import { LOOK_NOW } from "../viewer/ds-compile.js";
import { writeNewCode, codePreview, codeKey, readCodeMeta, CODE_INDEX } from "./code-files.mjs";
import { writeNewMotion, motionPreview, motionKey, MOTION_FILE } from "./motion-files.mjs";
import { languageOf } from "../viewer/code-langs.js";
import { KINDS as CODE_KINDS, kindOf as codeKindOf } from "../viewer/code-kinds.js";
import { iconFrom } from "../viewer/emoji.js";
import { ownIcon } from "../viewer/render-icon.js";
import { writeAtomic, writeAll, readIf, readToChange } from "./atomic.mjs";
import { contentHash, sameBase } from "./base.mjs";
import { whyNotWrite, whyNotDelete, whyNotCanvas } from "./owned.mjs";

export const TYPES = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system", "code", "motion"];
export const CREATABLE = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system", "code", "motion"];
// Other names a type is asked for by.
export const TYPE_ALIASES = dict({ dashboard: "data", deck: "slides", spreadsheet: "sheet", animation: "motion", document: "doc", ds: "design-system", designsystem: "design-system", design_system: "design-system", "design system": "design-system" });
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const FROM_SHEET = /data-oa-(chart|from)/;      // a slide's chart or number that may be from a sheet
const BOARD_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.dc\.html$/;
export const DEFAULT_TITLE = dict({ design: "Untitled design", whiteboard: "Untitled whiteboard", doc: "Untitled document", slides: "Untitled presentation", sheet: "Untitled spreadsheet", data: "Untitled dashboard", "design-system": "Untitled design system", code: "Untitled code", motion: "Untitled animation" });
// Whether nobody named it yet: it has the name above, or the one the hosted site gives a new one, its kind and the time
// it was made ("Dashboard, 25 Dec 15:06", site/app/(app)/new-render.tsx).
const MADE_AT = dict({ design: "Design", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system" });
export const unnamed = (type, title) => title === DEFAULT_TITLE[type] || (!!MADE_AT[type] && String(title).startsWith(`${MADE_AT[type]}, `) && /, \d{1,2} [A-Z][a-z]{2,3} \d{2}:\d{2}$/.test(title) && String(title).split(", ").length === 2);
// A code render is named for its kind.
const CODE_TITLE = dict({ html: "Untitled page", react: "Untitled component", svg: "Untitled SVG", mermaid: "Untitled diagram", part: "Untitled part", code: "Untitled code" });
export const DECK_INDEX = "project/deck.json";

export class StoreError extends Error {
  // data goes along in the answer. again: not now, the same request may do later. gone: the artifact itself isn't there.
  constructor(status, message, data = null) { super(message); this.status = status; if (data) this.data = data; }
}

// A write refused because what it replaces changed since its writer read it (lib/base.mjs).
export class StaleError extends StoreError {
  constructor(what, cur, extra = {}) {
    super(409, `${what} changed since it was read, so nothing was written; read it again and make your change on top`);
    this.data = { hash: contentHash(cur), ...extra };
  }
}

export function newId() {
  let out = "";
  while (out.length < 12) {
    for (const b of crypto.randomBytes(16)) {
      if (b < 232 && out.length < 12) out += B58[b % 58];   // 232 = 4 * 58: no bias
    }
  }
  return out;
}

// A file path inside an artifact, as given by a caller: relative, forward slashes, no "..", no dot files.
export function safeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || rel.includes("\\")) return null;
  if (rel.startsWith("/")) return null;
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.startsWith("."))) return null;
  return parts.join("/");
}

function inside(base, rel) {
  const p = path.resolve(base, rel);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

// A name that is a hash of what it names, or a pulled canvas's UUID.
export const isBlobId = (s) => /^(?:[0-9a-f]{16,64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(s);

// Whether a file really lies in `root` once links are followed: the file itself, or the folder it would be made in.
// The root may be a link (a data folder kept elsewhere); what it holds may not lead out of it.
export function staysIn(root, file) {
  let base;
  try { base = fs.realpathSync(root); } catch { return false; }
  for (let p = file; ; p = path.dirname(p)) {
    let real;
    try { real = fs.realpathSync(p); } catch {
      // A link to nowhere would be followed by a write; a name that isn't there yet is judged by its folder.
      try { fs.lstatSync(p); return false; } catch {}
      if (path.dirname(p) === p) return false;
      continue;
    }
    return real === base || real.startsWith(base + path.sep);
  }
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

const now = () => new Date().toISOString();

export function emptyCanvas(title) {
  return {
    title, v: 1,
    pages: [{ id: "p1", name: "Page 1" }],
    launch: { page: "p1" },
    boards: {}, order: [], notes: {}, noteOrder: [],
  };
}

export function openStore({ dataDir, canvasesDir }) {
  const ART = path.join(dataDir, "artifacts");
  const TRASH = path.join(dataDir, "trash");
  const OVERLAY = path.join(dataDir, "overlay");
  fs.mkdirSync(ART, { recursive: true });

  const api = {};
  // Paths the store itself wrote a moment ago, so a file watcher can tell them from outside edits.
  const recent = new Map();   // "<id>/<rel>" or "<id>" -> time
  const noteWrite = (id, rel) => {
    const t = Date.now();
    recent.set(id, t);
    if (rel) recent.set(`${id}/${rel}`, t);
    if (recent.size > 2000) for (const [k, v] of recent) if (t - v > 5000) recent.delete(k);
    api.onNote?.(id, rel);       // lib/agent-changes.mjs reads the file as it still is
  };
  // A watcher can hear of a write late (a busy machine): then the file's own time says it was this write, made
  // right after the store noted it, not a later edit from outside.
  const wroteRecently = (id, rel, ms = 1000) => {
    const t = recent.get(rel ? `${id}/${rel}` : id);
    if (t == null) return false;
    if (Date.now() - t < ms) return true;
    // Only for a while: a watcher is late by seconds, not minutes. Past that, a file that keeps an old time (cp -p,
    // rsync -a, an unzip) is an edit from outside, even when its time falls in this write's window.
    if (!rel || Date.now() - t > 10000) return false;
    try {
      const m = fs.statSync(path.join(ART, id, rel)).mtimeMs;
      return m >= t - 2000 && m <= t + 500;      // noted just before the write, or just after (noteTree)
    } catch { return false; }
  };

  const ownDir = (id) => path.join(ART, id);
  // Every file the store just wrote into an artifact's folder (a new one, a copy), each noted as its own write.
  const noteTree = (id) => {
    const dir = ownDir(id);
    let files = [];
    try { files = fs.readdirSync(dir, { recursive: true }); } catch { return; }
    for (const f of files) {
      const rel = String(f).split(path.sep).join("/");
      if (rel.split("/").some((p) => p.startsWith("."))) continue;
      try { if (fs.statSync(path.join(dir, f)).isFile()) noteWrite(id, rel); } catch {}
    }
  };
  const isOwn = (id) => ID_RE.test(id) && (fs.existsSync(path.join(ownDir(id), "artifact.json")) || !!typeIn(ownDir(id)));

  function pulledIndex(name) {
    const a = path.join(canvasesDir, name, "project", "canvas.json");
    if (fs.existsSync(a)) return "project/canvas.json";
    if (fs.existsSync(path.join(canvasesDir, name, "canvas.json"))) return "canvas.json";
    return null;
  }
  const isPulled = (id) => ID_RE.test(id) && !isOwn(id) && !!canvasesDir && pulledIndex(id) != null;

  function pulledNames() {
    if (!canvasesDir || !fs.existsSync(canvasesDir)) return [];
    return fs.readdirSync(canvasesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && ID_RE.test(d.name) && pulledIndex(d.name) && !isOwn(d.name))
      .map((d) => d.name);
  }

  // The ids deleted for good, the newest last: a page that still holds edits of one hears they can't be saved any more.
  const PURGED = path.join(TRASH, ".purged.json"), MAX_PURGED = 2000;
  const purgedIds = () => { const l = readJson(PURGED, []); return Array.isArray(l) ? l : []; };
  // The folder of all of them gone from under a running server: a disk that was pulled out, a synced folder that moved.
  // It is not that the renders were deleted, and nothing may be made in its place: that would be out of sight as soon as
  // the folder is back. Asked before every request (lib/http.mjs); each one goes on by itself when it is there again.
  let away = false;
  function here() {
    const there = fs.existsSync(ART);
    if (away === there) { away = !there; console.error(there ? `openrender: ${ART} is back` : `openrender: ${ART} isn't there; waiting for it`); }
    if (there) return;
    throw new StoreError(503, "the folder with all the renders isn't there right now (a disk that isn't attached, or a folder that was moved): nothing is deleted, and this works again once it is back", { away: true });
  }
  const noSuch = (id) => (here(), new StoreError(404, `no artifact ${id}`, { gone: true, ...(listTrash().some((t) => t.id === id) ? { trashed: true } : purgedIds().includes(id) ? { forGood: true } : {}) }));

  // The folder that holds an artifact's files.
  function rootOf(id) {
    if (isOwn(id)) return ownDir(id);
    if (isPulled(id)) return path.join(canvasesDir, id);
    throw noSuch(id);
  }

  function indexOf(id, type) {
    if (type === "slides") return DECK_INDEX;
    if (type === "sheet") return SHEET_BOOK;
    if (type === "data") return DASH_INDEX;
    if (type === "design-system") return DS_INDEX;
    if (type === "code") return CODE_INDEX;
    if (type === "motion") return MOTION_FILE;
    if (type !== "design") return null;
    if (isPulled(id)) return pulledIndex(id);
    return "project/canvas.json";
  }

  // Where the person put it: a folder (lib/folders.mjs) and the archive.
  const placed = (m) => ({ ...(typeof m.folder === "string" ? { folder: m.folder } : {}), ...(m.archivedAt ? { archivedAt: m.archivedAt } : {}) });

  // artifact.json as it is. One that can't be read (cut off by a power cut, a slip in a hand edit) or isn't there (a folder
  // put here by hand) breaks only itself: the copy beside it says what the render is, else the files there do.
  // unread: the next write sets it aside first.
  const SAFE = ".artifact.json";
  const HOLDS = { doc: "doc.json", whiteboard: "whiteboard.json", slides: DECK_INDEX, sheet: SHEET_BOOK, data: DASH_INDEX, "design-system": DS_INDEX, code: CODE_INDEX, motion: MOTION_FILE, design: "project/canvas.json" };
  const typeIn = (dir) => Object.entries(HOLDS).find(([, rel]) => fs.existsSync(path.join(dir, rel)))?.[0] || null;
  function metaIn(dir, id) {
    const file = path.join(dir, "artifact.json"), m = readJson(file);
    if (m && typeof m === "object") return m;
    let text = "", at = null;
    try { text = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code !== "ENOENT") return null; }
    try { at = fs.statSync(text ? file : dir); } catch { return null; }
    const unread = /[^\s\0]/.test(text) ? { unread: true } : {}, updatedAt = at.mtime.toISOString();
    const safe = readJson(path.join(dir, SAFE));
    if (TYPES.includes(safe?.type)) return { ...safe, id, updatedAt, ...unread };
    const type = typeIn(dir);
    if (!type) return null;
    const named = { design: "project/canvas.json", doc: "doc.json", data: "project/dash/meta.json", "design-system": DS_INDEX }[type], title = named && readJson(path.join(dir, named))?.title;
    return { id, type, title: (typeof title === "string" && title) || DEFAULT_TITLE[type], createdAt: at.birthtime.toISOString(), updatedAt, ...unread };
  }
  const ownMeta = (id) => metaIn(ownDir(id), id);
  // Both, the copy first: whichever a crash cuts off, the other one is whole.
  const keepMeta = (id, m) => { if (process.env.OPENRENDER_FSYNC !== "0") writeAtomic(path.join(ownDir(id), SAFE), JSON.stringify(m)); };

  function readMeta(id) {
    if (isOwn(id)) {
      const m = ownMeta(id);
      if (!m) throw new StoreError(500, `artifact ${id} has an unreadable artifact.json`);
      return {
        id, type: m.type || "design", title: m.title || DEFAULT_TITLE[m.type] || id,
        createdAt: m.createdAt || null, updatedAt: m.updatedAt || m.createdAt || null,
        openedAt: m.openedAt || null, pinned: !!m.pinned, readOnly: false,
        ...(m.origin ? { origin: m.origin } : {}),
        ...(m.made ? { made: m.made } : {}),
        ...(typeof m.session === "string" ? { session: m.session } : {}),
        ...(typeof m.agent === "string" ? { agent: m.agent } : {}),
        ...(typeof m.about === "string" ? { about: m.about } : {}),
        ...(ownIcon(m) ? { icon: ownIcon(m) } : {}),
        ...(m.thumbnail ? { thumbnail: m.thumbnail } : {}),
        ...(m.designSystem ? { designSystem: m.designSystem, ...(m.systemLook ? { systemLook: m.systemLook } : {}) } : {}),
        ...(m.loads && typeof m.loads === "object" && !Array.isArray(m.loads) ? { loads: m.loads } : {}),
        ...(m.type === "code" ? codeMeta(id) : {}),
        ...placed(m),
      };
    }
    if (isPulled(id)) {
      const dir = path.join(canvasesDir, id);
      const source = readJson(path.join(dir, "source.json"), {});
      const canvas = readJson(path.join(dir, pulledIndex(id)), {});
      const ov = readJson(path.join(OVERLAY, id + ".json"), {});
      let mtime = null;
      try { mtime = fs.statSync(path.join(dir, pulledIndex(id))).mtime.toISOString(); } catch {}
      const pulledAt = source.pulledAt ? new Date(source.pulledAt).toISOString() : mtime;
      return {
        id, type: "design", title: canvas.title || source.title || id,
        createdAt: pulledAt, updatedAt: pulledAt, openedAt: ov.openedAt || null, pinned: !!ov.pinned,
        readOnly: true, source: { url: source.url || null, version: source.version || null, pulledAt: source.pulledAt || null },
        ...placed(ov),
      };
    }
    throw noSuch(id);
  }

  const codeMeta = (id) => { const c = readCodeMeta(ownDir(id)); return { kind: c.kind, language: c.language }; };

  function writeMeta(id, patch, { bump = true } = {}) {
    const file = path.join(ownDir(id), "artifact.json");
    const m = ownMeta(id);
    if (!m) throw new StoreError(500, `artifact ${id} has an unreadable artifact.json`);   // never a fresh one over it
    if (m.unread) { readToChange(file, null); delete m.unread; }      // set aside beside it
    Object.assign(m, patch);
    if (bump) m.updatedAt = now();
    noteWrite(id, "artifact.json");
    if (Object.keys(patch).some((k) => k !== "openedAt") || !fs.existsSync(path.join(ownDir(id), SAFE))) keepMeta(id, m);
    writeAtomic(file, JSON.stringify(m, null, 2) + "\n", { sync: !!Object.keys(patch).length });
    return readMeta(id);
  }

  // made: the page's own id for the request that made it, so one asked again finds it (lib/http.mjs import).
  const markMade = (id, mid) => writeMeta(id, { made: mid }, { bump: false });

  function writeOverlay(id, patch) {
    const file = path.join(OVERLAY, id + ".json");
    const ov = readToChange(file, {});
    Object.assign(ov, patch);
    writeAtomic(file, JSON.stringify(ov, null, 2) + "\n");
    return readMeta(id);
  }

  function ensureWritable(id) {
    if (isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
    if (!isOwn(id)) throw noSuch(id);
  }
  // Right before what an artifact holds changes: lib/versions.mjs keeps it as it is, when no version does yet.
  let first = () => {};
  function ensureChange(id) {
    ensureWritable(id);
    first(id);
  }

  // ---------- previews: the first page as boxes in 0..1, for a card thumbnail

  const previewCache = new Map();   // id -> {key, preview}
  function preview(id, meta) {
    if (meta.type === "doc") {
      const dir = rootOf(id);
      const { file } = previewFiles(dir);
      let key = "";
      try { const a = fs.statSync(file), b = fs.statSync(path.join(dir, "doc.json")); key = `${file}:${a.mtimeMs}:${a.size}:${b.mtimeMs}`; } catch {}
      const hit = previewCache.get(id);
      if (hit && key && hit.key === key) return hit.preview;
      const p = docPreview(dir);
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type === "sheet") {
      const dir = rootOf(id);
      const key = sheetKey(dir);
      const hit = previewCache.get(id);
      if (hit && key && hit.key === key) return hit.preview;
      const p = sheetPreview(dir, api.sheetInHand?.(id, key));      // (lib/sheets.mjs)
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type === "data") {
      const dir = rootOf(id);
      const key = dashKey(dir);
      const hit = previewCache.get(id);
      if (hit && hit.key === key) return hit.preview;
      const p = dashPreview(dir);
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type === "design-system") {
      const dir = rootOf(id);
      const key = dsKey(dir);
      const hit = previewCache.get(id);
      if (hit && hit.key === key) return hit.preview;
      const p = dsPreview(dir);
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type === "motion") {
      const dir = rootOf(id), key = motionKey(dir), hit = previewCache.get(id);
      if (hit && hit.key === key) return hit.preview;
      const p = motionPreview(dir);
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type === "code") {
      const dir = rootOf(id);
      const key = codeKey(dir);
      const hit = previewCache.get(id);
      if (hit && hit.key === key) return hit.preview;
      const p = codePreview(dir);
      previewCache.set(id, { key, preview: p });
      return p;
    }
    if (meta.type !== "design" && meta.type !== "whiteboard") return null;
    const file = meta.type === "design" ? path.join(rootOf(id), indexOf(id, "design")) : path.join(rootOf(id), "whiteboard.json");
    let st;
    try { st = fs.statSync(file); } catch { return { aspect: 1, boxes: [] }; }
    const key = `${file}:${st.mtimeMs}:${st.size}`;
    const hit = previewCache.get(id);
    if (hit && hit.key === key) return hit.preview;
    const p = meta.type === "design" ? computePreview(readJson(file, {})) : computePreview(boardAsCanvas(readJson(file, {})));
    previewCache.set(id, { key, preview: p });
    return p;
  }

  // ---------- made together: the renders one agent session made. lib/http.mjs says which session asks (session.of); what
  // is kept is a short name made from it, so the session's own never shows. A person's request has none.
  // name: the agent's own (Claude Code), for "Claude Code is making ..." on his open pages (viewer/tabs.js).
  const session = { of: () => null, name: () => null };
  const madeBy = () => {
    const s = session.of();
    if (!s) return {};
    const name = session.name();
    return { session: "s" + crypto.createHash("sha256").update(s).digest("hex").slice(0, 12), ...(typeof name === "string" && name.trim() ? { agent: name.trim().slice(0, 60) } : {}) };
  };
  // The others of its session and itself, as they were made; none when it was made alone or by a person.
  function together(id) {
    const { session: s } = get(id);
    if (!s) return [];
    const out = [];
    for (const d of fs.readdirSync(ART, { withFileTypes: true })) {
      if (!d.isDirectory() || !isOwn(d.name)) continue;
      const m = readJson(path.join(ownDir(d.name), "artifact.json"));
      if (m?.session === s) { try { out.push(readMeta(d.name)); } catch {} }
    }
    return out.length > 1 ? out.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id)) : [];
  }
  // A render's relations (the Related list on its page): made, the renders made from it (copies, and what it was turned
  // into); together, the others its agent session made; used, on a design system, the renders that use it. Each as it was
  // made, oldest first; not those in the trash. One look at every render's artifact.json (and a dashboard's look).
  function related(id) {
    const { session: s, type } = get(id);
    const made = [], together = [], used = [], system = type === "design-system";
    for (const d of fs.readdirSync(ART, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name === id || !isOwn(d.name)) continue;
      const m = readJson(path.join(ownDir(d.name), "artifact.json"));
      const from = m?.origin?.duplicatedFrom === id, mate = !!s && m?.session === s;
      const uses = system && (m?.designSystem === id || (m?.type === "data" && readJson(path.join(ownDir(d.name), "project", "dash", "look.json"))?.system?.designSystem === id));
      if (!from && !mate && !uses) continue;
      let meta;
      try { meta = readMeta(d.name); } catch { continue; }
      if (from) made.push(meta);
      if (mate) together.push(meta);
      if (uses) used.push(meta);
    }
    const order = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id);
    return { made: made.sort(order), together: together.sort(order), used: used.sort(order) };
  }

  // ---------- the public API

  // Every own render's artifact.json alone, without its card: what agents made lately (lib/made.mjs).
  function metas() {
    const out = [];
    for (const d of fs.readdirSync(ART, { withFileTypes: true })) if (d.isDirectory() && isOwn(d.name)) { try { out.push(readMeta(d.name)); } catch {} }
    return out;
  }
  function list() {
    const ids = [];
    for (const d of fs.readdirSync(ART, { withFileTypes: true })) {
      if (d.isDirectory() && isOwn(d.name)) ids.push(d.name);
    }
    ids.push(...pulledNames());
    const out = [];
    for (const id of ids) {
      try {
        const m = readMeta(id);
        let p = { aspect: 1, boxes: [] };
        try { p = preview(id, m); } catch (e) { console.error(`card of ${id}:`, e.message); }      // it is listed all the same
        out.push({ ...m, preview: p });
      } catch { /* a broken folder is skipped, not fatal */ }
    }
    const recency = (a) => Math.max(Date.parse(a.openedAt || 0) || 0, Date.parse(a.updatedAt || 0) || 0);
    return out.sort((a, b) => recency(b) - recency(a) || a.title.localeCompare(b.title));
  }

  function get(id) {
    if (!ID_RE.test(id)) throw noSuch(id);
    const m = readMeta(id);
    return { ...m, index: indexOf(id, m.type) };
  }

  // A new render's folder, filled by fill(dir) under a name no list shows and given its own once it is whole: what a full
  // disk or a crash stops on the way is never half a render in the list (lib/tidy.mjs clears it away).
  const ASIDE = `.new-${process.pid}-`;
  function madeAside(id, meta, fill) {
    const dir = path.join(ART, ASIDE + id);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fill(dir);
      writeAtomic(path.join(dir, SAFE), JSON.stringify(meta));
      writeAtomic(path.join(dir, "artifact.json"), JSON.stringify(meta, null, 2) + "\n");
      fs.renameSync(dir, ownDir(id));
    } catch (e) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} throw e; }
  }
  // A render just made that isn't to stay, not even in the trash: what filled it didn't go through.
  function unmake(id) {
    ensureWritable(id);
    noteWrite(id);
    previewCache.delete(id);
    fs.rmSync(ownDir(id), { recursive: true, force: true });
  }

  // origin: what it was made from ({duplicatedFrom, title}), as a copy's (empty: true, made empty from it); folder: the one it goes in.
  // timeZone: a sheet's, the one of the person who makes it. about: what it will show, in a line, by the agent that makes
  // it: its page says it under the title until something is there (viewer/tabs.js initMaking).
  function create({ type, title, kind, language, about = null, origin = null, folder = null, timeZone = null } = {}) {
    // A code render's kind can stand for the type: create({type: "react"}).
    if (typeof type === "string" && !TYPES.includes(type) && codeKindOf(type)) { kind ??= codeKindOf(type); type = "code"; }
    if (typeof type === "string" && TYPE_ALIASES[type]) type = TYPE_ALIASES[type];
    if (!TYPES.includes(type)) throw new StoreError(400, `unknown type ${JSON.stringify(type)}; one of ${TYPES.join(", ")}`);
    if (!CREATABLE.includes(type)) throw new StoreError(400, `${type} is not yet supported; create a design, a whiteboard, a doc, slides, a sheet, a dashboard, a design system, code or motion`);
    if (type === "code") {
      const k = kind == null ? "code" : codeKindOf(kind);
      if (!k) throw new StoreError(400, `unknown kind ${JSON.stringify(kind)}; a code render is one of ${Object.keys(CODE_KINDS).join(", ")}`);
      kind = k;
      if (k === "code" && language != null && !languageOf(language)) throw new StoreError(400, `unknown language ${JSON.stringify(language)}; a name or an extension, like python or .py`);
    }
    title = cleanTitle(title ?? (type === "code" ? CODE_TITLE[kind] : DEFAULT_TITLE[type]));
    let id;
    do id = newId(); while (fs.existsSync(ownDir(id)) || (canvasesDir && fs.existsSync(path.join(canvasesDir, id))));
    const t = now();
    noteWrite(id);
    const meta = { id, type, title, createdAt: t, updatedAt: t, openedAt: null, pinned: false, ...(origin ? { origin } : {}), ...(folder ? { folder } : {}), ...madeBy() };
    if (meta.session && typeof about === "string" && about.trim()) meta.about = about.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 240);
    madeAside(id, meta, (dir) => {
      if (type === "design") {
        writeAtomic(path.join(dir, "project", "canvas.json"), JSON.stringify(emptyCanvas(title), null, 2) + "\n");
      } else if (type === "doc") {
        writeNewDoc(dir, title);
      } else if (type === "sheet") {
        writeNewSheet(dir, timeZone);
      } else if (type === "data") {
        writeNewDash(dir, title);
      } else if (type === "design-system") {
        writeNewDs(dir, title);
      } else if (type === "code") {
        writeNewCode(dir, { kind, language });
      } else if (type === "motion") {
        writeNewMotion(dir);
      } else if (type === "slides") {
        writeAtomic(path.join(dir, "project", "deck.json"), JSON.stringify(emptyDeck(), null, 2) + "\n");
        writeAtomic(path.join(dir, "project", "theme.css"), themeCss());
      } else {
        writeAtomic(path.join(dir, "whiteboard.json"), JSON.stringify(emptyBoard(), null, 2) + "\n");
      }
    });
    noteTree(id);       // its files are the store's own: no "Edited on disk" version for a new artifact
    return get(id);
  }

  function update(id, patch = {}) {
    const known = ["title", "pinned", "thumbnail", "designSystem", "systemLook", "folder", "archived", "loads", "icon"];
    const bad = Object.keys(patch).filter((k) => !known.includes(k));
    if (bad.length) throw new StoreError(400, `cannot change ${bad.join(", ")}; only title, icon, pinned, folder, archived, thumbnail, designSystem, systemLook and loads`);
    let meta = get(id);
    if (patch.systemLook === "now") patch = { ...patch, systemLook: LOOK_NOW };
    else if (patch.systemLook != null && !(Number.isInteger(patch.systemLook) && patch.systemLook >= 1 && patch.systemLook <= LOOK_NOW)) throw new StoreError(400, "systemLook is \"now\" for the look its design system gives now, or null for the one it had before");
    // A web page's files linked to it by hand (lib/code.mjs beside): {"style.css": "<id of a code render>" | null (the
    // link taken off)}, added to the ones it has.
    if ("loads" in patch) {
      const l = patch.loads, FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.[A-Za-z0-9]{1,16}$/;
      if (!l || typeof l !== "object" || Array.isArray(l) || Object.keys(l).length > 50) throw new StoreError(400, "loads is {file name: the id of a code render, or null}");
      for (const [k, v] of Object.entries(l)) if (!FILE.test(k) || (v !== null && (typeof v !== "string" || !ID_RE.test(v)))) throw new StoreError(400, FILE.test(k) ? `loads: ${JSON.stringify(k)} takes a render's id, or null` : `${JSON.stringify(k)} is no name a page can load: title the file as the page does, like style.css or app.js`);
      if (meta.type !== "code") throw new StoreError(400, `${id} is a ${meta.type}, not a web page: page is the id of one made with create_code`);
      ensureWritable(id);
      const now = { ...(meta.loads || {}) };
      for (const [k, v] of Object.entries(l)) { if (v === null) delete now[k.toLowerCase()]; else now[k.toLowerCase()] = v; }
      meta = writeMeta(id, { loads: Object.keys(now).length ? now : undefined }, { bump: false });
    }
    if ("title" in patch) {
      ensureWritable(id);
      meta = writeMeta(id, { title: cleanTitle(patch.title) });
    }
    // Its own icon (viewer/render-icon.js): one emoji, or a word for one; null or "": its kind's again. Not an edit of it.
    if ("icon" in patch) {
      ensureWritable(id);
      const none = patch.icon === null || patch.icon === "", ic = none ? undefined : iconFrom(patch.icon);
      if (!none && !ic) throw new StoreError(400, `icon is one emoji, or a word for one (chart, map, rocket), or null; got ${JSON.stringify(patch.icon)?.slice(0, 60)}`);
      meta = writeMeta(id, { icon: ic }, { bump: false });
    }
    if ("pinned" in patch) {
      if (typeof patch.pinned !== "boolean") throw new StoreError(400, "pinned must be true or false");
      meta = meta.readOnly ? writeOverlay(id, { pinned: patch.pinned }) : writeMeta(id, { pinned: patch.pinned }, { bump: false });
    }
    // Its folder (null: none; lib/http.mjs checks the folder is there) and the archive. Neither is a change to it.
    if ("folder" in patch) {
      if (patch.folder !== null && (typeof patch.folder !== "string" || !ID_RE.test(patch.folder))) throw new StoreError(400, "folder is a folder's id, or null");
      const set = { folder: patch.folder || undefined };
      meta = meta.readOnly ? writeOverlay(id, set) : writeMeta(id, set, { bump: false });
    }
    if ("archived" in patch) {
      if (typeof patch.archived !== "boolean") throw new StoreError(400, "archived must be true or false");
      const set = { archivedAt: patch.archived ? meta.archivedAt || now() : undefined };
      meta = meta.readOnly ? writeOverlay(id, set) : writeMeta(id, set, { bump: false });
    }
    // The board the gallery card shows (null: the page as boxes again).
    if ("thumbnail" in patch) {
      ensureWritable(id);
      const f = patch.thumbnail;
      const okFile = f === null || (typeof f === "string" && (meta.type === "design" ? !!readCanvas(id).canvas.boards?.[f]
        : meta.type === "slides" ? readDeck(id).deck.slides.some((s) => s.file === f || s.id === f) : false));
      if (!okFile) throw new StoreError(400, meta.type === "slides" ? "thumbnail is one of the deck's slides (its file or id), or null" : "thumbnail is the file of one of the design's boards, or null");
      if (meta.type === "slides" && f) patch = { ...patch, thumbnail: readDeck(id).deck.slides.find((s) => s.file === f || s.id === f).file };
      meta = writeMeta(id, { thumbnail: patch.thumbnail || undefined }, { bump: false });
    }
    // The design system a design or a deck uses (null: none): its tokens.css loads in every board and slide.
    if ("designSystem" in patch) {
      ensureWritable(id);
      const ds = patch.designSystem;
      if (!["design", "slides", "motion", "code", "whiteboard", "doc", "sheet"].includes(meta.type)) throw new StoreError(400, meta.type === "data" ? `a dashboard takes a design system through its look: edit_dashboard {"op": "update", "path": "dash/look", "data": {"system": {"designSystem": ${JSON.stringify(ds)}}}}` : `a ${meta.type} takes no design system; designs, decks, docs, sheets, whiteboards, animations, web pages and dashboards do`);
      // Of the code renders only what runs as a page has styles for it to come first in.
      const plain = meta.type === "code" && { svg: "an SVG", mermaid: "a Mermaid diagram", part: "a 3D part", code: "a code file" }[codeMeta(id).kind];
      if (ds !== null && plain) throw new StoreError(400, `${plain} takes no design system; among code renders a web page and a React component do. Write the system's colours in it as values`);
      if (ds !== null) {
        if (typeof ds !== "string" || !ID_RE.test(ds)) throw new StoreError(400, "designSystem is a design system's id, or null");
        let d;
        try { d = get(ds); } catch { throw new StoreError(400, `no design system ${ds}`); }
        if (d.type !== "design-system") throw new StoreError(400, `${ds} is a ${d.type}, not a design system`);
      }
      // systemLook: by which rules it takes the system's look (LOOK_NOW): today's when it is put on one, and kept while it is
      // on that one. An Undo gives back the number it had (null: from before they were counted).
      const look = "systemLook" in patch ? patch.systemLook : ds === (meta.designSystem ?? null) ? meta.systemLook : LOOK_NOW;
      meta = writeMeta(id, { designSystem: ds || undefined, systemLook: (ds && look) || undefined });
    } else if ("systemLook" in patch) {
      ensureWritable(id);
      if (!meta.designSystem) throw new StoreError(400, "systemLook goes with a render that is on a design system");
      meta = writeMeta(id, { systemLook: patch.systemLook || undefined });
    }
    return { ...meta, index: indexOf(id, meta.type) };
  }

  function markOpened(id) {
    const meta = get(id);
    const t = now();
    const m = meta.readOnly ? writeOverlay(id, { openedAt: t }) : writeMeta(id, { openedAt: t }, { bump: false });
    return { ...m, index: indexOf(id, m.type) };
  }

  function remove(id) {
    ensureWritable(id);
    fs.mkdirSync(TRASH, { recursive: true });
    const to = path.join(TRASH, `${id}-${Date.now()}`);
    noteWrite(id);
    fs.renameSync(ownDir(id), to);
    previewCache.delete(id);
    return { id, trash: to, trashId: path.basename(to) };
  }

  // The trash: each deleted artifact is a folder <id>-<ms> under <data>/trash, versions and all.
  const TRASH_RE = /^([A-Za-z0-9][A-Za-z0-9._-]{0,63})-(\d{10,})$/;
  function trashEntry(name) {
    const mt = TRASH_RE.exec(name);
    if (!mt) return null;
    const m = metaIn(path.join(TRASH, name), mt[1]);
    if (!m) return null;
    return {
      trashId: name, id: mt[1], type: m.type || "design", title: m.title || DEFAULT_TITLE[m.type] || mt[1],
      deletedAt: new Date(Number(mt[2])).toISOString(), updatedAt: m.updatedAt || m.createdAt || null,
    };
  }

  function listTrash() {
    if (!fs.existsSync(TRASH)) return [];
    const out = [];
    for (const d of fs.readdirSync(TRASH, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const e = trashEntry(d.name);
      if (e) out.push(e);
    }
    return out.sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt));
  }

  function trashDirOf(trashId) {
    if (typeof trashId !== "string" || !TRASH_RE.test(trashId) || !trashEntry(trashId)) {
      throw new StoreError(404, "That render isn't in the Trash any more");
    }
    return path.join(TRASH, trashId);
  }

  // Brings a deleted artifact back under its own id (a new id when that one is taken meanwhile).
  function restore(trashId) {
    const dir = trashDirOf(trashId);
    let id = trashEntry(trashId).id;
    if (fs.existsSync(ownDir(id)) || isPulled(id)) { do id = newId(); while (fs.existsSync(ownDir(id))); }
    noteWrite(id);
    fs.renameSync(dir, ownDir(id));
    if (readJson(path.join(ownDir(id), "artifact.json"))?.id !== id) writeMeta(id, { id }, { bump: false });
    previewCache.delete(id);
    return get(id);
  }

  // Deletes it for good: the one delete that can't be undone.
  // It leaves the Trash in one step (a rename out of its list) before its files are removed, so a failure on the way
  // never leaves half a render in the Trash: what's left is removed by the next purge.
  function purge(trashId) {
    const dir = trashDirOf(trashId), { id } = trashEntry(trashId);
    const going = path.join(TRASH, `.going-${trashId}`);
    fs.renameSync(dir, going);
    for (const d of fs.readdirSync(TRASH)) {
      if (!d.startsWith(".going-")) continue;
      try { fs.rmSync(path.join(TRASH, d), { recursive: true, force: true }); } catch (e) { console.error(`OpenRender: left in the trash folder for next time: ${d} (${e.message})`); }
    }
    try { writeAtomic(PURGED, JSON.stringify([...purgedIds().filter((x) => x !== id), id].slice(-MAX_PURGED))); } catch (e) { console.error(e); }
    return { trashId, purged: true };
  }

  function duplicate(id) {
    const src = get(id);
    let nid;
    do nid = newId(); while (fs.existsSync(ownDir(nid)));
    const from = rootOf(id);
    noteWrite(nid);
    const t = now();
    const meta = {
      id: nid, type: src.type, title: cleanTitle(`${src.title} (copy)`), createdAt: t, updatedAt: t,
      openedAt: null, pinned: false,
      origin: { duplicatedFrom: id, title: src.title, ...(src.readOnly ? src.source : {}) },
      ...(src.folder ? { folder: src.folder } : {}),       // beside the original
      ...(src.designSystem ? { designSystem: src.designSystem, ...(src.systemLook ? { systemLook: src.systemLook } : {}) } : {}),
      ...(src.icon ? { icon: src.icon } : {}),
      ...(src.thumbnail && typeof src.thumbnail === "string" ? { thumbnail: src.thumbnail } : {}),
      ...madeBy(),       // (whoever makes the copy, not who made the original)
    };
    madeAside(nid, meta, (to) => {
      fs.cpSync(from, to, {
        recursive: true,
        filter: (f) => {
          const rel = path.relative(from, f);
          if (!rel) return true;
          const base = path.basename(f);
          // A pulled canvas's source.json says where the pull came from; the copy keeps that in artifact.json.
          // Comments stay with the original.
          // So do the timer and, on a dashboard, what each reader saved for themselves and how it ran: the copy never has.
          // The libraries kept beside a web page go along (lib/code-libs.mjs).
          if (src.type === "code" && rel.split(path.sep)[0] === ".libs") return true;
          return !base.startsWith(".") && !(src.readOnly && rel === "source.json") && rel !== "comments.json" && rel !== "timer.json"
            && !(src.type === "data" && ["project/rows/data/users", "project/report"].includes(rel.split(path.sep).join("/")));
        },
      });
      // The code folder a design system is synced from is the original's: its next sync goes there (lib/ds-sync.mjs).
      if (src.type === "design-system") {
        const f = path.join(to, "project", "design-system.json");
        let j = null;
        try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
        if (j?.source) { delete j.source; writeAtomic(f, JSON.stringify(j, null, 2) + "\n"); }
      }
    });
    noteTree(nid);
    return get(nid);
  }

  function filePath(id, rel) {
    const r = safeRel(rel);
    if (!r) throw new StoreError(400, `bad path ${JSON.stringify(rel)}: a path in a render is like assets/logo.png, with no / in front and no name that starts with a dot`);
    const root = rootOf(id);
    const f = inside(root, r);
    if (!f) throw new StoreError(400, `bad path ${JSON.stringify(rel)}`);
    if (!staysIn(root, f)) throw new StoreError(403, `${rel} is a link out of ${id}'s folder`);
    return { root, rel: r, file: f };
  }

  function readFile(id, rel) {
    const { file } = filePath(id, rel);
    let st;
    try { st = fs.statSync(file); } catch { throw new StoreError(404, `no file ${rel} in ${id}`); }
    if (!st.isFile()) throw new StoreError(404, `no file ${rel} in ${id}`);
    return { file, size: st.size };
  }

  // artifact.json under any spelling the disk takes for it (a Mac's doesn't tell Artifact.json apart).
  function isMeta(id, rel, file) {
    if (/^artifact\.json$/i.test(rel)) return true;
    try { const a = fs.statSync(file), b = fs.statSync(path.join(ownDir(id), "artifact.json")); return a.ino === b.ino && a.dev === b.dev; } catch { return false; }
  }

  // base: what the writer last read (lib/base.mjs). keep: the bytes it replaces are kept for a while (keptFiles).
  // more: one of many for a render still being made, whose last file is written without it: waiting for the disk, and
  // saying the render changed, is done once and not for each.
  function writeFile(id, rel, data, { base = null, keep = false, more = false } = {}) {
    ensureChange(id);
    const { rel: r, file } = filePath(id, rel);
    if (isMeta(id, r, file)) throw new StoreError(400, "artifact.json is kept by OpenRender; change the title or pin through the API");
    const type = readMeta(id).type;
    const no = whyNotWrite(type, r, data);
    if (no) throw new StoreError(no.status, no.message);
    const cur = currentBytes(file, rel);
    if (base != null && !sameBase(base, cur)) throw new StaleError(r, cur, { path: r });
    const hash = contentHash(data);
    const kept = keep && cur && contentHash(cur) !== hash ? keepFile(id, r, "replaced") : null;
    noteWrite(id, r);
    writeAtomic(file, data, { sync: !more });
    if (!more) touch(id);
    if (SEQ_FILES.includes(r)) bumpSeq(id);
    return { id, path: r, size: data.length, hash, ...(kept ? { kept } : {}) };
  }

  // Refused as writeFile and deleteFile (data null) refuse it, for a type that writes the file its own way (lib/http.mjs).
  function mayWrite(id, rel, data) {
    const type = readMeta(id).type, no = data == null ? whyNotDelete(type, rel) : whyNotWrite(type, rel, data);
    if (no) throw new StoreError(no.status, no.message);
  }

  // An agent's canvas.json, held to what the ops are held to.
  function mayCanvas(id, rel, data) {
    const { rel: r, file } = filePath(id, rel), no = whyNotCanvas(r, data, currentBytes(file, rel));
    if (no) throw new StoreError(no.status, no.message);
  }

  function deleteFile(id, rel, { base = null, keep = false } = {}) {
    ensureChange(id);
    const { rel: r, file } = filePath(id, rel);
    if (isMeta(id, r, file)) throw new StoreError(400, "artifact.json is kept by OpenRender; delete the artifact instead");
    const no = whyNotDelete(readMeta(id).type, r);
    if (no) throw new StoreError(no.status, no.message);
    const cur = currentBytes(file, rel);
    if (!cur) throw new StoreError(404, `no file ${rel} in ${id}`);
    if (base != null && !sameBase(base, cur)) throw new StaleError(r, cur, { path: r });
    const kept = keep ? keepFile(id, r, "deleted") : null;
    noteWrite(id, r);
    fs.unlinkSync(file);
    touch(id);
    return { id, path: r, deleted: true, ...(kept ? { kept } : {}) };
  }

  // A file's bytes now, null when there is none.
  function currentBytes(file, rel) {
    try { return readIf(file); } catch (e) {
      if (e.code === "EISDIR") throw new StoreError(400, `${rel} is a folder`);
      throw e;
    }
  }

  // ---------- files replaced or deleted through the files API: kept for 30 days, the newest hundred up to 50 MB
  // (OPENRENDER_KEPT_MB), so one gone by mistake comes back. (What the pages and the tools write has versions; a file written or deleted by its path may
  // be one no version holds.)

  const KEPT = ".kept";
  const KEPT_RE = /^(\d{10,})-(replaced|deleted)-[0-9a-f]{6}$/;
  const keptDir = (id) => path.join(ownDir(id), KEPT);

  function keepFile(id, r, why) {
    const key = `${Date.now()}-${why}-${crypto.randomBytes(3).toString("hex")}`;
    const to = path.join(keptDir(id), key, r);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(ownDir(id), r), to, fs.constants.COPYFILE_FICLONE);
    const all = keptFiles(id), old = Date.now() - 30 * 86400000;
    const most = (Number(process.env.OPENRENDER_KEPT_MB) || 50) * 1048576;
    let size = 0;
    for (const [i, k] of all.entries()) if ((size += k.size) && i > 0 && (i >= 100 || size > most || Date.parse(k.at) < old)) fs.rmSync(path.join(keptDir(id), k.key), { recursive: true, force: true });
    return key;
  }

  // Newest first: [{key, path, why, at, size}]
  function keptFiles(id) {
    let names = [];
    if (isOwn(id)) { try { names = fs.readdirSync(keptDir(id)); } catch {} } else get(id);
    const out = [];
    for (const key of names) {
      const m = KEPT_RE.exec(key);
      if (!m) continue;
      const dir = path.join(keptDir(id), key);
      const f = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).find((e) => e.isFile());
      if (!f) continue;
      const full = path.join(f.parentPath ?? f.path, f.name);
      out.push({ key, path: path.relative(dir, full).split(path.sep).join("/"), why: m[2], at: new Date(Number(m[1])).toISOString(), size: fs.statSync(full).size });
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  function keptFile(id, key) {
    const k = keptFiles(id).find((x) => x.key === key);
    if (!k) throw new StoreError(404, `nothing kept called ${key}`);
    return { ...k, data: fs.readFileSync(path.join(keptDir(id), key, k.path)) };
  }

  // ---------- a design's canvas: read it whole, or change it with operations (viewer/canvas-ops.js)
  //
  // seq counts the canvas writes this server made per artifact, so a page can tell whether a canvas it read is
  // older than an edit it was told about. rev is a hash of the file as it is on disk.

  const SEQ_FILES = ["project/canvas.json", "whiteboard.json", DECK_INDEX];
  const seqs = new Map();
  const bumpSeq = (id) => { const s = (seqs.get(id) || 0) + 1; seqs.set(id, s); return s; };
  const revOf = contentHash;

  function designIndex(id) {
    const meta = get(id);
    if (meta.type !== "design") throw new StoreError(400, `${id} is a ${meta.type}; canvas edits work on designs`);
    const rel = meta.index;
    return { rel, file: path.join(rootOf(id), rel), dir: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/") + 1) : "" };
  }

  // A board goes by its file's name, and that becomes a path: one that leads out of the design is no board of it.
  function ownBoards(canvas) {
    for (const f of Object.keys(canvas?.boards || {})) if (!safeRel(f)) delete canvas.boards[f];
    return canvas;
  }
  function fileIn(root, file) {
    const f = safeRel(file) && inside(path.resolve(root), file);
    if (!f) throw new StoreError(400, `bad path ${JSON.stringify(file)}`);
    return f;
  }

  function readCanvas(id) {
    const { file } = designIndex(id);
    let buf;
    try { buf = fs.readFileSync(file); } catch { throw new StoreError(404, `${id} has no canvas`); }
    let canvas;
    try { canvas = ownBoards(byName(JSON.parse(buf.toString("utf8")))); } catch { throw new StoreError(409, `this design can't be read right now (canvas.json isn't complete)`, { again: true }); }
    return { rev: revOf(buf), seq: seqs.get(id) || 0, canvas };
  }

  // Read, apply, write, all in one go: nothing else runs on this server between the read and the write, so
  // two editors' ops land one after the other and neither is lost. A bad op refuses the whole batch.
  function canvasOps(id, ops, { base } = {}) {
    ensureChange(id);
    const { rel, file, dir } = designIndex(id);
    let buf;
    try { buf = fs.readFileSync(file); } catch { throw new StoreError(404, `${id} has no canvas`); }
    let canvas;
    try { canvas = ownBoards(byName(JSON.parse(buf.toString("utf8")))); } catch { throw new StoreError(409, `this design can't be read right now (canvas.json isn't complete); try again`, { again: true }); }
    const prev = revOf(buf);
    // A board file written with base (the hash of the text it was made from) is refused when the file changed
    // since: whoever wrote it reads it again and makes their change on top.
    for (const op of Array.isArray(ops) ? ops : []) {
      if (!["board.html", "board.remove"].includes(op?.op) || op.base == null || typeof op.file !== "string" || !BOARD_FILE_RE.test(op.file)) continue;
      const cur = currentBytes(path.join(path.dirname(file), op.file), op.file) ?? "";
      if (!sameBase(op.base, cur)) throw new StaleError(op.file, cur, { file: op.file });
    }
    let out;
    // Arrows stuck to a note or a board follow it, whoever moves it (an agent's edit too).
    // A page's undo leaves what others changed since, a board's file too (canvas-undo.js).
    const hashOf = (f) => { try { return BOARD_FILE_RE.test(f) ? textHash(fs.readFileSync(path.join(path.dirname(file), f), "utf8")) : null; } catch { return null; } };
    try { out = applyEdits(canvas, ops, { defaultPage: canvas.launch?.page, hashOf }); } catch (e) {
      if (e instanceof OpError) throw new StoreError(400, e.message);
      throw e;
    }
    // The page that deleted something hadn't seen all of it: the ops that bring back what really went.
    const undo = out.results.some((r) => r?.late) ? invertOps(canvas, out.ops, (f) => { try { return fs.readFileSync(path.join(path.dirname(file), f), "utf8"); } catch { return undefined; } }) : null;
    api.asks?.(id, "design", canvas, out.canvas, { ops, ...filesOf(dir, (f) => path.join(path.dirname(file), f), out.files, ops.filter((o) => o.base != null).map((o) => o.file)) });
    // The boards, then the canvas that lists them, then the boards it no longer does: all of it or none.
    const changed = [], batch = [];
    for (const [f, html] of out.files.write) {
      const target = path.join(path.dirname(file), f);
      if (html == null && fs.existsSync(target)) continue;
      batch.push({ file: target, data: html ?? BLANK_BOARD });
      changed.push(dir + f);
    }
    const data = JSON.stringify(out.canvas, null, 2) + "\n";
    batch.push({ file, data });
    for (const f of out.files.remove) {
      const target = path.join(path.dirname(file), f);
      if (!fs.existsSync(target)) continue;
      batch.push({ file: target, data: null });
      changed.push(dir + f);
    }
    for (const r of [...changed, rel]) noteWrite(id, r);
    writeAll(batch);
    touch(id);
    const rev = revOf(Buffer.from(data));
    // What is gone now and where it last was, for its comments' pins (lib/comments.mjs left).
    const gone = [...left(canvas.boards, out.canvas.boards, "file"), ...left(canvas.notes, out.canvas.notes, "id")];
    return { id, path: rel, rev, prev, seq: bumpSeq(id), stale: base != null && base !== prev, results: out.results, files: changed, ...(out.kept.length ? { kept: out.kept } : {}), ...(undo ? { undo } : {}), ...(gone.length ? { gone } : {}) };
  }

  // For lib/unseen.mjs: the files that go or are written with an index, as they are and as they will be. based: the ones whose
  // writer said what they read of them, so that is checked already.
  const filesOf = (dir, at, { write, remove }, based, more = []) => ({
    based: [...based.map((f) => `file ${dir}${f}`), ...more],
    files: Object.fromEntries([...[...write].filter(([, html]) => html != null), ...[...remove].map((f) => [f, null])].map(([f, html]) => [dir + f, { was: readIf(at(f)), is: html }])),
  });

  const left = (was, is, key) => Object.entries(was || {}).filter(([k, it]) => it && !is?.[k]).map(([k, { x, y, page }]) => ({ [key]: k, x, y, page }));

  // ---------- a design's tweaks (viewer/tweaks.js): project/tweaks.json

  function tweaksPath(id) {
    const { rel } = designIndex(id);
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/") + 1) : "";
    return { rel: dir + "tweaks.json", file: path.join(rootOf(id), dir, "tweaks.json") };
  }

  function readTweaks(id) {
    const { rel, file } = tweaksPath(id);
    let json = null;
    try { json = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    return { ...readTweaksFile(json), path: rel };
  }

  function writeTweaks(id, t) {
    const { rel, file } = tweaksPath(id);
    readToChange(file, null);      // one that isn't JSON is set aside; one that can't be read stops here
    noteWrite(id, rel);
    writeAtomic(file, JSON.stringify({ v: 1, tweaks: t.tweaks, values: t.values }, null, 2) + "\n");
    touch(id);
    return { ...t, path: rel };
  }

  // The agent's list. A value the person turned stays, unless the agent changed that tweak's own value or type.
  function setTweaks(id, list) {
    ensureChange(id);
    let tweaks;
    try { tweaks = normalizeTweaks(list); } catch (e) { if (e instanceof TweakError) throw new StoreError(400, e.message); throw e; }
    const old = readTweaks(id);
    const values = {};
    for (const t of tweaks) {
      const was = old.tweaks.find((o) => o.id === t.id);
      if (!was || was.type !== t.type || JSON.stringify(was.value) !== JSON.stringify(t.value) || !(t.id in old.values)) continue;
      const v = fitValue(t, old.values[t.id]);
      if (v != null) values[t.id] = v;
    }
    api.asks?.(id, "tweaks", old, { tweaks, values });
    return writeTweaks(id, { v: 1, tweaks, values });
  }

  // The person's values: {values: {id: value}} merges (null drops one), {reset: true} puts back the agent's.
  function setTweakValues(id, { values, reset } = {}) {
    ensureChange(id);
    const t = readTweaks(id);
    if (reset) t.values = {};
    for (const [k, v] of Object.entries(values && typeof values === "object" ? values : {})) {
      const tw = t.tweaks.find((x) => x.id === k);
      if (!tw) throw new StoreError(400, `no tweak ${k}`);
      if (v == null) { delete t.values[k]; continue; }
      const f = fitValue(tw, v);
      if (f == null) throw new StoreError(400, `${JSON.stringify(v)} does not fit tweak ${k} (${tw.type})`);
      t.values[k] = f;
    }
    return writeTweaks(id, t);
  }

  // ---------- a whiteboard: read it whole (a v1 file reads as v2), or change it with operations (board-ops.js)

  function boardFileOf(id) {
    const meta = get(id);
    if (meta.type !== "whiteboard") throw new StoreError(400, `${id} is a ${meta.type}; whiteboard edits work on whiteboards`);
    return path.join(rootOf(id), "whiteboard.json");
  }

  function readBoard(id) {
    const file = boardFileOf(id);
    let buf;
    try { buf = fs.readFileSync(file); } catch { return { rev: null, seq: seqs.get(id) || 0, board: normalizeBoard(emptyBoard()) }; }
    let board;
    try { board = JSON.parse(buf.toString("utf8")); } catch { throw new StoreError(409, `this whiteboard can't be read right now (whiteboard.json isn't complete)`, { again: true }); }
    return { rev: revOf(buf), seq: seqs.get(id) || 0, board: normalizeBoard(board) };
  }

  function boardOps(id, ops, { base } = {}) {
    ensureChange(id);
    const file = boardFileOf(id);
    const buf = readIf(file);
    let board = emptyBoard();
    if (buf) {
      try { board = JSON.parse(buf.toString("utf8")); } catch { throw new StoreError(409, `this whiteboard can't be read right now (whiteboard.json isn't complete); try again`, { again: true }); }
    }
    const prev = buf ? revOf(buf) : null;
    let out;
    try { out = applyBoardOps(board, ops, { stale: base != null && base !== prev }); } catch (e) {
      if (e instanceof OpError) throw new StoreError(400, e.message);
      throw e;
    }
    api.asks?.(id, "whiteboard", normalizeBoard(board), out.board, { ops });
    const data = JSON.stringify(out.board, null, 2) + "\n";
    noteWrite(id, "whiteboard.json");
    writeAtomic(file, data);
    touch(id);
    const gone = left(board.items, out.board.items, "item");
    return { id, path: "whiteboard.json", rev: revOf(Buffer.from(data)), prev, seq: bumpSeq(id), stale: base != null && base !== prev, results: out.results, ...(gone.length ? { gone } : {}),
      // Something went that its writer hadn't seen: how to take it back with that in it, as the page's own step can't know.
      ...(out.results.some((r) => r?.late) ? { undo: undoOfBoard(normalizeBoard(board), out.board) } : {}) };
  }

  // ---------- a deck of slides (viewer/deck-ops.js): project/deck.json and one project/<slide>.html per slide

  function deckDir(id) {
    const meta = get(id);
    if (meta.type !== "slides") throw new StoreError(400, `${id} is a ${meta.type}; deck edits work on slides`);
    return path.join(rootOf(id), "project");
  }

  function readSlideText(dir, file) {
    if (!SLIDE_FILE.test(file) && file !== "theme.css") return null;
    try { return fs.readFileSync(path.join(dir, file), "utf8"); } catch { return null; }
  }

  // {rev, seq, deck, hashes: {file: textHash of its text}, theme: hash of theme.css, w, h}
  // fromSheets: the files of the slides with a chart or a number that may be from a sheet, so the page reads only those for
  // it (viewer/chart-line.js).
  const TEXTS_MAX = 4e6;
  // withTexts: every slide's text too ({file: text}), as long as the answer stays under TEXTS_MAX: in bytes, as it is sent
  // (the hosted site can send 4.5 MB at once). One left out is read as its file.
  function readDeck(id, { withTexts = false } = {}) {
    const dir = deckDir(id);
    let buf = null, raw = emptyDeck();
    try { buf = fs.readFileSync(path.join(dir, "deck.json")); } catch {}
    if (buf) {
      try { raw = JSON.parse(buf.toString("utf8")); } catch { throw new StoreError(409, `this deck can't be read right now (deck.json isn't complete)`, { again: true }); }
    }
    const texts = new Map();
    const deck = withAsides(normalizeDeck(raw), (f) => { texts.set(f, readSlideText(dir, f)); return texts.get(f); });
    const hashes = {};
    const fromSheets = [];
    for (const s of deck.slides) { const t = texts.get(s.file); hashes[s.file] = t == null ? null : textHash(t); if (t && FROM_SHEET.test(t)) fromSheets.push(s.file); }
    let theme = null;
    try { theme = textHash(fs.readFileSync(path.join(dir, "theme.css"), "utf8")); } catch {}
    const { w, h } = sizeOf(deck.size);
    let all = null;
    if (withTexts) {
      const size = (x) => Buffer.byteLength(JSON.stringify(x));
      let room = TEXTS_MAX - size(deck) - size(hashes);
      all = {};
      for (const s of deck.slides) { const t = texts.get(s.file); if (t == null || t.length > room) continue; const n = size(t) + s.file.length + 4; if (n > room) continue; all[s.file] = t; room -= n; }
    }
    return { rev: buf ? revOf(buf) : null, seq: seqs.get(id) || 0, deck, hashes, fromSheets, theme, w, h, ...(all ? { texts: all } : {}) };
  }

  // Read, apply, write in one go, like canvasOps. A slide.html op with base is refused (409) when its file changed
  // since that text was read: whoever wrote it reads the slide again and makes their change on top.
  function deckOps(id, ops, { base } = {}) {
    ensureChange(id);
    if (Array.isArray(ops)) ops = ops.map(asMeant);
    const dir = deckDir(id);
    const file = path.join(dir, "deck.json");
    const buf = readIf(file);
    let raw = emptyDeck();
    if (buf) {
      try { raw = JSON.parse(buf.toString("utf8")); } catch { throw new StoreError(409, `this deck can't be read right now (deck.json isn't complete); try again`, { again: true }); }
    }
    const prev = buf ? revOf(buf) : null;
    const before = withAsides(normalizeDeck(raw), (f) => readSlideText(dir, f));
    for (const op of Array.isArray(ops) ? ops : []) {
      if (!(["slide.html", "slide.remove"].includes(op?.op) && op.base != null) && !(op?.op === "slide.update" && op.notesBase != null)) continue;
      const ref = op.slide ?? op.file;
      const s = before.slides.find((x) => x.id === ref || x.file === ref);
      if (!s) continue;
      if (op.op === "slide.update") {
        if (!sameBase(op.notesBase, s.notes || "")) throw new StaleError(`${s.id}'s notes`, s.notes || "", { slide: s.id, notes: s.notes || "" });
        continue;
      }
      const cur = currentBytes(path.join(dir, s.file), s.file) ?? "";
      if (!sameBase(op.base, cur)) throw new StaleError(s.file, cur, { slide: s.id, file: s.file, hash: textHash(cur.toString("utf8")) });
    }
    let out;
    try { out = applyDeckOps(before, ops, { read: (f) => readSlideText(dir, f) }); } catch (e) {
      if (e instanceof OpError) throw new StoreError(400, e.message);
      throw e;
    }
    // Notes written anew: the slide's own aside goes from its file, or its words would come back into them.
    for (const op of ops) {
      if (op?.op !== "slide.update" || !("notes" in op)) continue;
      const s = out.deck.slides.find((x) => x.id === op.slide || x.file === op.slide);
      const t = s && (out.files.write.get(s.file) ?? readSlideText(dir, s.file));
      if (t && /<aside/i.test(t)) { const l = liftAside(t); if (l.html !== t) out.files.write.set(s.file, l.html); }
    }
    // Whatever the ops made of it, only a slide's file in this folder is written or removed.
    for (const f of [...out.files.write.keys(), ...out.files.remove]) if (!SLIDE_FILE.test(f) && !(f === "theme.css" && out.files.write.has(f))) throw new StoreError(400, "a slide file is a name ending in .html");
    // A slide's file is asked about where its words may go; a new size or notes lifted out of it only rewrite it.
    const whole = new Set(ops.filter((o) => /^slide\.(html|layout)$/.test(o?.op)).map((o) => before.slides.find((s) => s.id === (o.slide ?? o.file) || s.file === (o.slide ?? o.file))?.file));
    api.asks?.(id, "slides", before, out.deck, { ops, ...filesOf("project/", (f) => path.join(dir, f), { write: new Map([...out.files.write].filter(([f]) => whole.has(f))), remove: out.files.remove },
      ops.filter((o) => o?.base != null).map((o) => before.slides.find((s) => s.id === (o.slide ?? o.file) || s.file === (o.slide ?? o.file))?.file), ops.filter((o) => o?.notesBase != null).map((o) => `slide ${before.slides.find((s) => s.id === o.slide || s.file === o.slide)?.id}\tnotes`)) });
    // The slides, then the deck that lists them, then the ones it no longer does: all of it or none.
    const changed = [], batch = [];
    for (const [f, html] of out.files.write) { batch.push({ file: path.join(dir, f), data: html }); changed.push("project/" + f); }
    const data = JSON.stringify(out.deck, null, 2) + "\n";
    batch.push({ file, data });
    for (const f of out.files.remove) {
      if (!fs.existsSync(path.join(dir, f))) continue;
      batch.push({ file: path.join(dir, f), data: null });
      changed.push("project/" + f);
    }
    for (const r of [...changed, DECK_INDEX]) noteWrite(id, r);
    writeAll(batch);
    touch(id);
    const hashes = {}, bases = {};
    for (const s of out.deck.slides) { const t = out.files.write.get(s.file) ?? readSlideText(dir, s.file); hashes[s.file] = t == null ? null : textHash(t); bases[s.file] = contentHash(t); }
    return { id, path: DECK_INDEX, rev: revOf(Buffer.from(data)), prev, seq: bumpSeq(id), stale: base != null && base !== prev, results: out.results, files: changed, deck: out.deck, hashes, bases };
  }

  // The deck's look the board shim sets on every slide: its background, and light text on a dark one.
  function deckVars(id) {
    try {
      const bg = readDeck(id).deck.background;
      let theme = null;
      try { theme = fs.readFileSync(path.join(deckDir(id), "theme.css"), "utf8"); } catch {}
      return { "slide-bg": bg, ...groundVars(bg, theme) };
    } catch { return null; }
  }

  // Each board's background colour, read from its file without running it: the first background set on the
  // screen's outer element, on body or on html. The canvas shows it in place of a board too small to draw.
  const bgCache = new Map();   // file path -> {key, bg}
  function boardBackgrounds(id) {
    const { canvas } = readCanvas(id);
    const { dir } = designIndex(id);
    const root = rootOf(id);
    const out = {};
    // A colour that comes from a tweak (var(--accent, #fff)) reads as the tweak is set now.
    let vars = {};
    try { const t = readTweaks(id); if (t.tweaks.length) vars = cssOf(t.tweaks, t.values).vars; } catch {}
    const vkey = JSON.stringify(vars);
    for (const f of Object.keys(canvas.boards || {})) {
      const file = path.join(root, dir, f);
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      const key = `${st.size}:${st.mtimeMs}:${vkey}`;
      let hit = bgCache.get(file);
      if (!hit || hit.key !== key) {
        let html = "";
        try { html = fs.readFileSync(file, "utf8").slice(0, 200000); } catch {}
        hit = { key, bg: backgroundOf(html, vars) };
        bgCache.set(file, hit);
      }
      if (hit.bg) out[f] = hit.bg;
    }
    return out;
  }

  // updatedAt after a content change; used for API writes and for edits made straight on disk.
  // ---------- the shared timer (lib/timer.mjs): read as it stands, written without bumping updatedAt

  function readTimer(id) {
    get(id);
    return readJson(path.join(rootOf(id), "timer.json"), null);
  }
  function writeTimer(id, t) {
    ensureWritable(id);
    noteWrite(id, "timer.json");
    writeAtomic(path.join(ownDir(id), "timer.json"), JSON.stringify(t, null, 2) + "\n");
    return t;
  }

  // ---------- the board an artifact shows on its gallery card

  function thumbnailOf(id, file) {
    try {
      if (get(id).type === "slides") {
        const { deck, w, h } = readDeck(id);
        const s = deck.slides.find((x) => x.file === file) || deck.slides[0];
        if (!s) return null;
        return { board: s.file, slide: s.id, w, h, src: `/a/${encodeURIComponent(id)}/files/project/${encodeURIComponent(s.file)}` };
      }
      const { canvas } = readCanvas(id);
      const b = canvas.boards?.[file];
      if (!b) return null;
      const { dir } = designIndex(id);
      return { board: file, w: Math.round(b.w), h: Math.round(b.h), src: `/a/${encodeURIComponent(id)}/files/${(dir + file).split("/").map(encodeURIComponent).join("/")}` };
    } catch { return null; }
  }

  function touch(id) {
    if (!isOwn(id)) return;
    try { writeMeta(id, {}); } catch {}
  }

  function listFiles(id) {
    const root = rootOf(id);
    const out = [];
    const walk = (dir) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (d.name.startsWith(".")) continue;
        const f = path.join(dir, d.name);
        if (d.isDirectory()) walk(f);
        else if (d.isFile()) out.push({ path: path.relative(root, f).split(path.sep).join("/"), size: fs.statSync(f).size });
      }
    };
    walk(root);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  // Images a board names as /_blob/<asset id>: asset ids are content hashes, so one map over every artifact.
  let blobs = null;
  function look() {
    blobs = new Map();
    const dirs = [];
    for (const n of pulledNames()) dirs.push(path.join(canvasesDir, n, "assets"));
    for (const d of fs.readdirSync(ART)) dirs.push(path.join(ART, d, "assets"), path.join(ART, d, BLOBS_DIR));
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) if (!f.startsWith(".")) blobs.set(f.replace(/\.[^.]+$/, ""), path.join(dir, f));
    }
  }
  function findBlob(assetId) {
    if (!blobs) look();
    let f = blobs.get(assetId);
    if (!f || !fs.existsSync(f)) { look(); f = blobs.get(assetId); }
    return f || null;
  }
  // The same for what leaves the app or is judged by its name: only a name that is a hash (or a pulled canvas's UUID), so a
  // guessed word finds nothing, and only a file that is inside its own render.
  const sharedBlob = (assetId) => ownedBlob(isBlobId(assetId) ? findBlob(assetId) : null);
  // The same for many names at once: the folders are read now, and not again for every name that isn't there.
  function sharedBlobs() {
    look();
    const now = blobs;
    return (assetId) => ownedBlob(isBlobId(assetId) ? now.get(assetId) : null);
  }
  function ownedBlob(f) {
    if (!f) return null;
    const base = f.startsWith(ART + path.sep) ? ART : canvasesDir;
    return staysIn(path.join(base, path.relative(base, f).split(path.sep)[0]), f) ? f : null;
  }

  // Several files of one artifact as one change: [[rel, bytes | null]], the index that names the others last.
  function putFiles(id, files) {
    ensureChange(id);
    const list = files.map(([rel, data]) => ({ rel: filePath(id, rel).rel, file: filePath(id, rel).file, data }));
    for (const f of list) noteWrite(id, f.rel);
    writeAll(list.map(({ file, data }) => ({ file, data })));
    touch(id);
    if (list.some((f) => SEQ_FILES.includes(f.rel))) bumpSeq(id);
  }

  // Where a design's boards and notes, or a whiteboard's items, are now; and what of it is gone later: as the gone of
  // canvasOps and boardOps, for a write that puts the whole index back (a version, an undo).
  function spots(id) {
    const type = get(id).type;
    try {
      const j = type === "design" ? readCanvas(id).canvas : type === "whiteboard" ? readBoard(id).board : null;
      return j && { boards: j.boards, notes: j.notes, items: j.items };
    } catch { return null; }
  }
  function goneSince(id, was) {
    const now = was && spots(id);
    return now ? [...left(was.boards, now.boards, "file"), ...left(was.notes, now.notes, "id"), ...left(was.items, now.items, "item")] : [];
  }

  return Object.assign(api, {
    here,
    spots, goneSince, mayWrite, mayCanvas, putFiles, seqOf: (id) => ({ seq: seqs.get(id) || 0 }),
    dataDir, canvasesDir, artifactsDir: ART, trashDir: TRASH,
    beforeChange: (fn) => { first = fn; },
    list, metas, get, create, unmake, update, markOpened, remove, duplicate, markMade, together, related, session, listTrash, restore, purge,
    readFile, writeFile, deleteFile, keepFile, keptFiles, keptFile, listFiles, rootOf, findBlob, sharedBlob, sharedBlobs, touch, readCanvas, canvasOps, boardBackgrounds,
    readBoard, boardOps, readTweaks, setTweaks, setTweakValues, tweaksFile: (id) => tweaksPath(id).file,
    readTimer, writeTimer, thumbnailOf, readDeck, deckOps, deckVars,
    slideFile: (id, file) => fileIn(deckDir(id), file),
    isOwn, isPulled, wroteRecently, noteWrite, preview: (id) => preview(id, readMeta(id)),
    boardFile: (id, file) => { const { dir } = designIndex(id); return fileIn(path.join(rootOf(id), dir), file); },
    // Said made from src after all (lib/http.mjs guesses): as create's origin would have it.
    madeFrom: (id, src) => { const m = get(id); if (!m.origin) writeMeta(id, { origin: { duplicatedFrom: src.id, title: src.title, empty: true } }, { bump: false }); return get(id); },
  });
}

// A plain colour (#hex, rgb(), hsl() or a name), or null for anything else (a gradient, a variable, an image).
const COLOR = /^(#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([^()]*\)|[a-z]{3,20})$/i;
function colorOf(v, vars = {}) {
  v = String(v || "").slice(0, 2000).replace(/!important/i, "").trim();
  if (v.length > 400) return null;      // (no colour)
  // var(--name, fallback): the tweak value when there is one, else the fallback.
  for (let i = 0; i < 5 && /var\(/.test(v); i++) {
    v = v.replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/, (m, name, fb) => (own(vars, name) != null ? String(vars[name]) : (fb || "").trim()));
  }
  if (!COLOR.test(v) || /^(transparent|none|inherit|initial|unset|currentcolor)$/i.test(v)) return null;
  return v;
}
const BG = /background(?:-color)?\s*:\s*([^;"'}]+)/i;
// The first style="…" in a tag that isn't a script, a style sheet, a link or a meta, with its quotes; in one pass.
function firstStyle(html) {
  const tags = /<(?!script|style|link|meta)[a-z][\w-]*\b/gi, styles = /\bstyle\s*=\s*("[^"]*"|'[^']*')/gi;
  let style = null;
  for (let tag; (tag = tags.exec(html));) {
    const at = tags.lastIndex, end = html.indexOf(">", at);
    if (!style || style.index < at) { styles.lastIndex = at; if (!(style = styles.exec(html))) return null; }
    if (end < 0 || style.index < end) return style[1];
    tags.lastIndex = end;
  }
  return null;
}
export function backgroundOf(html, vars = {}) {
  const helmetEnd = html.search(/<\/helmet>/i);
  const bodyStart = html.search(/<body[^>]*>/i);
  const body = helmetEnd >= 0 ? html.slice(helmetEnd) : bodyStart >= 0 ? html.slice(bodyStart + 5) : html;
  // The screen's outer element: the first tag with a style after the helmet.
  const first = firstStyle(body), fromFirst = first && colorOf((first.match(BG) || [])[1], vars);
  if (fromFirst) return fromFirst;
  for (const sel of ["body", "html"]) {
    for (const rule of html.matchAll(new RegExp(`(?<=^|[}\\s,>])${sel}\\s*(?:,[^{}]{0,1000})?\\{([^}]{0,4000})`, "gi"))) {
      const c = colorOf((rule[1].match(BG) || [])[1], vars);
      if (c) return c;
    }
  }
  return null;
}

function cleanTitle(t) {
  if (typeof t !== "string") throw new StoreError(400, "title must be text");
  t = t.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  if (!t) throw new StoreError(400, "title must not be empty");
  if (t.length > 200) throw new StoreError(400, "A title can be at most 200 characters");
  return t;
}

// ---------- preview boxes

const MAX_BOXES = 400;

// The first page of a canvas as boxes in 0..1 of its extent (both axes by the same scale, so the
// shape holds). aspect = width / height of the extent.
export function computePreview(c) {
  if (!c || typeof c !== "object") c = {};
  const pages = Array.isArray(c.pages) ? c.pages : [];
  const pageId = pages[0]?.id;
  const onPage = (item) => (item.page ?? pageId) === pageId;
  const raw = [];
  const boards = c.boards || {};
  const order = (Array.isArray(c.order) ? c.order : []).filter((f) => boards[f]);
  const seen = new Set(order);
  for (const f of order.concat(Object.keys(boards).filter((f) => !seen.has(f)))) {
    const b = boards[f];
    if (!onPage(b) || !num(b.x, b.y, b.w, b.h)) continue;
    raw.push({ kind: "board", x: b.x, y: b.y, w: b.w, h: b.h });
  }
  for (const n of Object.values(c.notes || {})) {
    if (!n || !onPage(n) || !num(n.x, n.y)) continue;
    const kind = n.kind || "sticky";
    if (kind === "sticky") {
      if (!n.text) continue;
      const size = Number(n.size) || 20, w = Number(n.w) || 240;
      const charsPerLine = Math.max(1, Math.floor((w - 24) / (size * 0.52)));
      const lines = String(n.text).split("\n").reduce((s, l) => s + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
      raw.push({ kind: "sticky", x: n.x, y: n.y, w, h: lines * size * 1.4 + 20, fill: n.fill || "yellow", lines: Math.min(5, lines) });
    } else if (kind === "title1") {
      const size = Number(n.size) || 75;
      const w = Math.min(Number(n.maxW) || Infinity, String(n.text || "").length * size * 0.55);
      raw.push({ kind: "title", x: n.x, y: n.y, w: w || size, h: size * 1.2 });
    } else if ((kind === "arrow" || kind === "line") && num(n.x2, n.y2)) {
      raw.push({ kind, x: n.x, y: n.y, x2: n.x2, y2: n.y2, ...(Array.isArray(n.via) && n.via.length > 2 ? { via: n.via } : {}) });
    } else if (kind === "sticker" && num(n.w, n.h)) {
      raw.push({ kind, x: n.x, y: n.y, w: n.w, h: n.h, name: n.name });
    } else if (kind === "image" && num(n.w, n.h)) {
      raw.push({ kind: "rect", x: n.x, y: n.y, w: n.w, h: n.h, fill: "#d9e1ee" });
    } else if ((kind === "rect" || kind === "oval") && num(n.w, n.h)) {
      raw.push({ kind: kind === "oval" ? "oval" : "rect", x: n.x, y: n.y, w: n.w, h: n.h, fill: typeof n.fill === "string" ? n.fill : "", ...(n.lines > 0 ? { lines: Math.min(5, Math.round(n.lines)) } : {}) });
    } else if ((kind === "pen" || kind === "stroke") && typeof n.d === "string" && num(n.w, n.h)) {
      // A pen stroke (a design's pen, a whiteboard's): a few of its points, so a drawn page isn't a blank card.
      const pts = strokePoints(n.d);
      const ink = typeof n.color === "string" ? n.color : typeof n.css?.stroke === "string" ? n.css.stroke : "";
      if (pts.length > 1) raw.push({ kind: "stroke", x: n.x, y: n.y, w: n.w, h: n.h, pts, fill: ink });
    }
  }
  if (!raw.length) return { aspect: 1, boxes: [] };
  // A page drawn all over keeps its card small: about 2400 points in all, fewer a stroke the more strokes there are.
  const strokes = raw.filter((r) => r.pts);
  const per = Math.max(3, Math.min(24, Math.floor(2400 / Math.max(1, strokes.length))));
  for (const r of strokes) if (r.pts.length > per) r.pts = pickPoints(r.pts, per);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of raw) {
    const xs = r.via ? r.via.map((p) => p.x) : r.x2 != null ? [r.x, r.x2] : [r.x, r.x + r.w];
    const ys = r.via ? r.via.map((p) => p.y) : r.y2 != null ? [r.y, r.y2] : [r.y, r.y + r.h];
    x0 = Math.min(x0, ...xs); x1 = Math.max(x1, ...xs); y0 = Math.min(y0, ...ys); y1 = Math.max(y1, ...ys);
  }
  const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0), s = Math.max(W, H);
  const r4 = (v) => Math.round(v * 10000) / 10000;
  // Boards first, then the largest notes, if a page has more than a thumbnail can show.
  const kept = raw.length > MAX_BOXES ? raw.filter((r) => r.kind === "board").concat(raw.filter((r) => r.kind !== "board")).slice(0, MAX_BOXES) : raw;
  const boxes = kept.map((r) => {
    const o = { kind: r.kind, x: r4((r.x - x0) / s), y: r4((r.y - y0) / s) };
    if (r.pts) {
      const r3 = (v) => Math.round(v * 1000) / 1000;
      o.d = "M" + r.pts.map(([px, py]) => `${r3((r.x + px - x0) / s)} ${r3((r.y + py - y0) / s)}`).join(" L");
    }
    if (r.x2 != null) { o.x2 = r4((r.x2 - x0) / s); o.y2 = r4((r.y2 - y0) / s); o.w = r4((r.x2 - r.x) / s); o.h = r4((r.y2 - r.y) / s); }
    else { o.w = r4(r.w / s); o.h = r4(r.h / s); }
    if (r.via) o.d = "M" + r.via.map((p) => `${r4((p.x - x0) / s)} ${r4((p.y - y0) / s)}`).join(" L");
    if (r.name) o.name = r.name;
    if (r.fill) o.fill = r.fill;
    if (r.lines) o.lines = r.lines;
    return o;
  });
  return { aspect: r4(W / H), width: r4(W / s), height: r4(H / s), boxes };
}

// A stroke's path ("M x y L x y ...", relative to its item) as at most 24 points, evenly picked, the last one kept.
function strokePoints(d) {
  const n = String(d).slice(0, 200000).match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) || [];
  const pts = [];
  for (let i = 0; i + 1 < n.length; i += 2) if (Number.isFinite(n[i]) && Number.isFinite(n[i + 1])) pts.push([n[i], n[i + 1]]);
  return pickPoints(pts, 24);
}
function pickPoints(pts, k) {
  if (pts.length <= k) return pts;
  const step = (pts.length - 1) / (k - 1);
  return Array.from({ length: k }, (_, i) => pts[Math.round(i * step)]);
}

function num(...v) { return v.every((x) => typeof x === "number" && Number.isFinite(x)); }

// A whiteboard's first page drawn with the preview's kinds: stickies, shapes as boxes, sections as pale boxes,
// text as a title bar, stickers as they are, connectors by the way they take on the board.
// How many lines some words take in a box this wide, for a card to show them as lines (at most 5; 0 without words).
function linesOf(text, w, size) {
  const t = String(text || "").trim();
  if (!t) return 0;
  const per = Math.max(1, Math.floor((Number(w) - 24) / (size * 0.52)) || 1);
  return Math.min(5, t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / per)), 0));
}

export function boardAsCanvas(raw) {
  const b = normalizeBoard(raw);
  const notes = {}, noteOrder = [];
  const first = b.pages[0].id;
  const ids = boardOrder(b).filter((id) => (b.items[id].page ?? first) === first);
  const boxFor = (id) => { const t = b.items[id]; return t && num(t.x, t.y) ? boxOf(t, id) : null; };
  const spread = spreadSides(ids.filter((id) => b.items[id].kind === "connector").map((id) => [id, b.items[id]]));
  const solid = ids.filter((id) => !["section", "connector"].includes(b.items[id].kind)).map((id) => ({ id, ...boxFor(id) })).filter((x) => num(x.x, x.y, x.w, x.h));
  for (const id of ids) {
    const it = b.items[id];
    let n = null;
    if (it.kind === "sticky") n = { kind: "rect", x: it.x, y: it.y, w: it.w, h: it.h, fill: it.fill === "grey" ? "gray" : it.fill || "yellow", lines: linesOf(it.text, it.w, 16) };
    else if (it.kind === "shape") n = { kind: it.shape === "ellipse" || it.shape === "cloud" ? "oval" : "rect", x: it.x, y: it.y, w: it.w, h: it.h, fill: it.fill === "grey" ? "gray" : it.fill, lines: linesOf(it.text, it.w, it.textSize || 16) };
    else if (it.kind === "section") n = { kind: "rect", x: it.x, y: it.y, w: it.w, h: it.h, fill: "#f4f6fa" };
    else if (["image", "pagecard", "table", "video"].includes(it.kind)) n = { kind: "rect", x: it.x, y: it.y, w: it.w, h: it.h, fill: "#d9e1ee" };
    else if (it.kind === "stroke" && typeof it.d === "string") n = { kind: "stroke", x: it.x, y: it.y, w: it.w, h: it.h, d: it.d, color: it.tool === "highlighter" ? "" : it.color };
    else if (it.kind === "text" && it.text) n = { kind: "title1", x: it.x, y: it.y, text: plainRefs(it.text, (pid) => b.pages.find((p) => p.id === pid)?.name), size: it.size || 16, maxW: it.w };
    else if (it.kind === "connector") {
      const side = spread.get(id), end = (e) => (e?.item ? boxFor(e.item) : e && num(e.x, e.y));
      const pts = end(it.from) && end(it.to) ? route(side ? { ...it, from: { ...it.from, side }, to: { ...it.to, side } } : it, boxFor, solid) : null;
      if (pts?.length > 1 && pts.every((p) => num(p.x, p.y))) n = { kind: "line", x: pts[0].x, y: pts[0].y, x2: pts.at(-1).x, y2: pts.at(-1).y, via: pts.map((p) => ({ x: p.x, y: p.y })) };
    } else if (it.kind === "sticker" && typeof it.name === "string") {
      n = { kind: "sticker", ...boxFor(id), name: it.name };
    }
    if (n && (n.kind === "line" || num(n.x, n.y))) { notes[id] = n; noteOrder.push(id); }
  }
  return { pages: [{ id: first }], boards: {}, order: [], notes, noteOrder };
}
