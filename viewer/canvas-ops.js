// OpenRender canvas operations: edits to a design's canvas.json as a list of small operations. The server
// applies them to the latest canvas.json (lib/store.mjs), and the browser applies the same ones to what it shows
// right away and keeps their inverses for undo. So a person and an agent editing at once never overwrite each
// other: each sends what it changed, not the whole file. Plain JavaScript, runs in Node and browsers.
//
//   note.add     {id?, note, at?}          a note; an id is made when none is given; at = place in noteOrder
//   note.update  {id, set, was?}           shallow merge; a null value removes the key. was: {text?, label?}, the words the
//                                           writer began from: words someone wrote meanwhile stay with these (words3.js),
//                                           refused when both changed the same ones
//   note.remove  {id, was?}                when its words changed since was, the result says so (note)
//   board.add    {file, entry, html?, at?} a board's place and, with html, its file (a blank board otherwise)
//   board.update {file, set}               shallow merge; null removes
//   board.remove {file, base?}             also removes its file; base: as board.html's
//   board.html   {file, html, base?}       the board's file; with base (textHash of the text it was made from,
//                                           viewer/board-source.js) the server refuses it if the file changed since
//   page.add     {page, at?}               page = {id?, name}
//   page.update  {id, set}                 shallow merge; null removes (not id)
//   page.remove  {id, force?}              refused while the page holds boards or notes, unless force (then they go too)
//   page.move    {id, at}                  moves a page to place `at` in the list (from 0)
//   order.set    {order?, noteOrder?}      stacking, bottom to top; names that aren't there are skipped,
//                                           ones left out keep their place after the given ones
//
//   undo.step    {ops, left, page?}        a page's undo or redo, which leaves what others changed since (canvas-undo.js)
//
// Boards and notes with the same `group` (any text) are selected and moved together; ungrouping removes it.
// A locked board or note (locked: true) can't be moved, resized or removed: an update that touches its place
// or size is refused unless it only sets `locked`.

import { dict, badKey, own } from "./own.js";
import { words3 } from "./words3.js";

export class OpError extends Error {}

export const OP_NAMES = ["note.add", "note.update", "note.remove", "board.add", "board.update", "board.remove",
  "board.html", "page.add", "page.update", "page.remove", "page.move", "order.set"];

// ---------- pages as a tree: a page may name a parent page (whiteboards nest pages; a design's have no parent).
// The list is kept in tree order: each page comes right before its subpages, siblings in their own order.

const parentIn = (pages, p) => (p.parent != null && p.parent !== p.id && pages.some((q) => q.id === p.parent) ? p.parent : null);

// Every page with its depth, in tree order. A parent that is gone (or a loop) makes a page a top page.
export function pageTree(pages) {
  const out = [], seen = new Set();
  const kids = new Map();
  for (const p of pages) {
    const par = parentIn(pages, p);
    if (!kids.has(par)) kids.set(par, []);
    kids.get(par).push(p);
  }
  const walk = (par, depth) => {
    for (const p of kids.get(par) || []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({ page: p, depth });
      walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const p of pages) if (!seen.has(p.id)) { seen.add(p.id); out.push({ page: p, depth: 0 }); walk(p.id, 1); }
  return out;
}

// The page and every page under it, in tree order.
export function subtreeIds(pages, id) {
  const tree = pageTree(pages);
  const i = tree.findIndex((t) => t.page.id === id);
  if (i < 0) return [];
  const out = [id];
  for (let j = i + 1; j < tree.length && tree[j].depth > tree[i].depth; j++) out.push(tree[j].page.id);
  return out;
}

export const siblingsOf = (pages, id) => {
  const p = pages.find((q) => q.id === id);
  if (!p) return [];
  const par = parentIn(pages, p);
  return pages.filter((q) => parentIn(pages, q) === par);
};

// The list in tree order (a list without parents stays as it is).
export function tidyPages(pages) {
  if (!pages.some((p) => p.parent != null)) return pages;
  return pageTree(pages).map((t) => t.page);
}

// Move a page (with its subpages) to place `at` among its siblings.
export function movePageIn(pages, id, at) {
  const sibs = siblingsOf(pages, id).filter((q) => q.id !== id);
  const block = new Set(subtreeIds(pages, id));
  const moving = pages.filter((q) => block.has(q.id));
  const rest = pages.filter((q) => !block.has(q.id));
  const n = Math.max(0, Math.min(sibs.length, Math.round(at)));
  let idx;
  if (n < sibs.length) idx = rest.findIndex((q) => q.id === sibs[n].id);
  else if (sibs.length) {
    const lastBlock = new Set(subtreeIds(rest, sibs[sibs.length - 1].id));
    idx = Math.max(...rest.map((q, i) => (lastBlock.has(q.id) ? i : -1))) + 1;
  } else idx = rest.length;
  return tidyPages([...rest.slice(0, idx), ...moving, ...rest.slice(idx)]);
}

export const siblingIndex = (pages, id) => siblingsOf(pages, id).findIndex((q) => q.id === id);
// a sticky has no kind
export const NOTE_KINDS = ["title1", "arrow", "line", "rect", "oval", "pen", "image"];

// The notes that turn into each other in place (a sticky has no kind): same id, so its comments and the arrows stuck to
// it stay; same place, words, size of words and colour.
export const BOX_KINDS = ["sticky", "title1", "rect", "oval"];
const OWN = {
  sticky: ["text", "w", "size", "fill", "color", "bold", "italic"], title1: ["text", "size", "maxW", "color", "bold", "italic"],
  rect: ["w", "h", "fill", "css", "radius", "text", "size", "ink", "bold", "italic", "behind"], oval: ["w", "h", "fill", "css", "text", "size", "ink", "bold", "italic", "behind"],
};
const EVERY = ["kind", "x", "y", "page", "group", "locked"];
// The set of a note.update that turns n into kind to ("sticky", "title"/"title1", "rect", "oval"), or null when it can't.
// h: how tall it is drawn, where the page knows (a sticky is as tall as its words); else it is reckoned from them.
export function retype(n, to, h = null) {
  const from = n?.kind || "sticky";
  to = to === "title" ? "title1" : to || "sticky";
  if (!BOX_KINDS.includes(from) || !BOX_KINDS.includes(to)) return null;
  if (from === to) return {};
  const set = { kind: to === "sticky" ? null : to };
  for (const k of Object.keys(n)) if (!EVERY.includes(k) && !OWN[to].includes(k)) set[k] = null;
  const box = (k) => k === "rect" || k === "oval", text = String(n.text || ""), lines = text.split("\n");
  const size = Number(n.size) || (from === "title1" ? 75 : from === "sticky" ? 20 : 15);
  const wide = Number(n.w) || Number(n.maxW) || Math.max(...lines.map((l) => l.length)) * size * 0.56 + 24;
  if (box(to)) {
    set.w = Math.round(wide);
    if (!(n.h > 0)) {
      const per = Math.max(1, Math.floor((wide - 24) / (size * 0.52)));
      set.h = Math.round(h > 0 ? h : lines.reduce((t, l) => t + Math.max(1, Math.ceil(l.length / per)), 0) * size * 1.35 + 24);
    }
    if (!n.size && text) set.size = size;
    // a sticky's or a text's words colour is color; a box's is ink (its color is its old fill)
    if (n.color) { set.ink = n.color; set.color = null; }
    if (from === "sticky" && !n.fill) set.fill = "yellow";
  } else {
    if (box(from)) {
      const fill = n.fill ?? n.color;
      set.color = n.ink || null;
      if (to === "sticky") set.fill = fill && fill !== "transparent" && (STICKY_FILL_NAMES.includes(fill) || /^#[0-9a-f]{3,8}$/i.test(fill)) ? (fill === "yellow" ? null : fill) : null;
    }
    if (to === "sticky") set.w = Math.round(wide);
    if (to === "title1" && n.w) set.maxW = Math.round(Number(n.w));
    if (!n.size && from !== "title1" && to === "title1") set.size = size;
  }
  for (const k of Object.keys(set)) if (set[k] === undefined) delete set[k];
  return set;
}
const STICKY_FILL_NAMES = ["yellow", "gray", "red", "orange", "green", "teal", "blue", "purple", "pink"];
export const BOARD_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.dc\.html$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const MOVE_KEYS = ["x", "y", "w", "h", "x2", "y2", "d", "maxW", "page"];
const NUM_KEYS = ["x", "y", "w", "h", "x2", "y2", "size", "maxW", "radius"];
const MAX_OPS = 2000;

// The file a board made without html gets: a white page that loads the board shim.
export const BLANK_BOARD = `<!doctype html>
<html><head><meta charset="utf-8"><script src="./support.js"></script></head>
<body>
<x-dc><helmet><style>html,body{margin:0;height:100%}body{background:#fff;color:#111827;font-family:system-ui,-apple-system,Segoe UI,sans-serif}</style></helmet></x-dc>
</body></html>
`;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function randomId(n = 10) {
  const bytes = new Uint8Array(n);
  globalThis.crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += B58[b % 58];
  return s;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// A canvas as it was read, its boards and notes looked up by their names alone (own.js).
export function byName(c) {
  for (const k of ["boards", "notes"]) if (isObj(c?.[k])) dict(c[k]);
  return c;
}

// pages, boards, order, notes and noteOrder, there and of the right shape.
export function normalize(c) {
  if (!isObj(c)) c = {};
  if (!Array.isArray(c.pages)) c.pages = [];
  if (!isObj(c.boards)) c.boards = {};
  if (!Array.isArray(c.order)) c.order = [];
  if (!isObj(c.notes)) c.notes = {};
  if (!Array.isArray(c.noteOrder)) c.noteOrder = [];
  if (!c.pages.length) c.pages.push({ id: "p1", name: "Page 1" });
  return byName(c);
}

const firstPage = (c) => c.pages[0]?.id;
export const pageOfItem = (c, item) => item?.page ?? firstPage(c);

function fail(i, op, msg) {
  throw new OpError(`op ${i + 1} (${op?.op ?? "?"}): ${msg}`);
}

function checkKeys(i, op, obj, what) {
  for (const k of Object.keys(obj)) {
    if (badKey(k)) fail(i, op, `${what} can't have a key named ${k}`);
  }
}

function checkPage(i, op, c, page) {
  if (page === undefined) return;
  if (typeof page !== "string" || !c.pages.some((p) => p.id === page)) fail(i, op, `no page ${JSON.stringify(page)}`);
}

function checkNote(i, op, c, n) {
  if (!isObj(n)) fail(i, op, "a note is an object");
  checkKeys(i, op, n, "a note");
  for (const k of NUM_KEYS) if (k in n && !isNum(n[k])) fail(i, op, `${k} must be a number`);
  if (!isNum(n.x) || !isNum(n.y)) fail(i, op, "a note needs x and y");
  if ("kind" in n && !NOTE_KINDS.includes(n.kind)) fail(i, op, `kind is one of ${NOTE_KINDS.join(", ")} (a sticky has none)`);
  for (const k of ["text", "fill", "color", "ink", "d"]) if (k in n && typeof n[k] !== "string") fail(i, op, `${k} must be text`);
  // An arrow's or a line's ends stuck to a note or a board (viewer/connectors.js).
  for (const k of ["from", "to"]) if (k in n && (typeof n[k] !== "string" || !/^[nb]:./.test(n[k]))) fail(i, op, `${k} is "n:<note id>" or "b:<board file>"`);
  for (const k of ["bold", "italic", "locked", "behind"]) if (k in n && typeof n[k] !== "boolean") fail(i, op, `${k} must be true or false`);
  if ("group" in n && typeof n.group !== "string") fail(i, op, "group must be text");
  if ("css" in n && (!isObj(n.css) || Object.values(n.css).some((v) => typeof v !== "string" && !isNum(v)))) fail(i, op, "css maps names to text or numbers");
  checkPage(i, op, c, n.page);
  const kind = n.kind || "sticky";
  if ((kind === "sticky" || kind === "title1") && typeof n.text !== "string") fail(i, op, `a ${kind === "title1" ? "text" : "sticky"} needs text`);
  if ((kind === "arrow" || kind === "line") && (!isNum(n.x2) || !isNum(n.y2))) fail(i, op, `an ${kind} needs x2 and y2`);
  // A picture's file is one of the design's own assets (or another design's, kept under its hash): never an address.
  if ("src" in n && (typeof n.src !== "string" || !/^assets\/[A-Za-z0-9][\w .,@%+()'-]{0,160}$/.test(n.src))) fail(i, op, "src is a file in the design's assets, like assets/photo.png");
  if (kind === "image" && !n.src) fail(i, op, "a picture needs src, its file in the design's assets");
  if ("alt" in n && typeof n.alt !== "string") fail(i, op, "alt must be text");
  if ((kind === "rect" || kind === "oval" || kind === "image") && !(n.w > 0 && n.h > 0)) fail(i, op, `a ${kind === "image" ? "picture" : kind} needs w and h above 0`);
  if (kind === "pen" && !n.d) fail(i, op, "a pen stroke needs d");
  if (kind === "sticky" && "w" in n && !(n.w > 0)) fail(i, op, "w must be above 0");
  if ("size" in n && !(n.size > 0)) fail(i, op, "size must be above 0");
}

function checkBoard(i, op, c, b) {
  if (!isObj(b)) fail(i, op, "board.add is {file, entry: {x, y, w, h, title?, page?}, html?}: entry is needed");
  checkKeys(i, op, b, "a board");
  for (const k of ["x", "y", "w", "h"]) if (!isNum(b[k])) fail(i, op, `a board needs ${k} as a number`);
  if (!(b.w > 0 && b.h > 0)) fail(i, op, "a board's w and h must be above 0");
  if ("radius" in b && !isNum(b.radius)) fail(i, op, "radius must be a number");
  if ("title" in b && typeof b.title !== "string") fail(i, op, "title must be text");
  if ("group" in b && typeof b.group !== "string") fail(i, op, "group must be text");
  for (const k of ["is_interactive", "locked", "handmade"]) if (k in b && typeof b[k] !== "boolean") fail(i, op, `${k} must be true or false`);
  checkPage(i, op, c, b.page);
}

// Why a board or a note can't stand in canvas.json as it is, or null: for a canvas written whole (lib/owned.mjs).
export function whyNotItem(c, what, key, item) {
  try {
    if (what === "board") { checkFile(0, {}, key); checkBoard(0, {}, c, item); } else checkNote(0, {}, c, item);
    return null;
  } catch (e) { return e.message.replace(/^op 1 \(\?\): /, ""); }
}

function checkFile(i, op, file) {
  if (typeof file !== "string" || !BOARD_FILE.test(file)) fail(i, op, `bad board file ${JSON.stringify(file)}: letters, digits, dot, dash, underscore, ending in .dc.html`);
}

function checkSet(i, op, set) {
  if (!isObj(set)) fail(i, op, "set is an object");
  checkKeys(i, op, set, "set");
}

export function merge(target, set) {
  for (const [k, v] of Object.entries(set)) {
    if (v === null) delete target[k];
    else target[k] = clone(v);
  }
}

// An update to a locked item that does more than set `locked` may not touch its place or size.
function lockRefuses(item, set) {
  if (!item.locked) return false;
  const keys = Object.keys(set);
  if (keys.length === 1 && keys[0] === "locked") return false;
  return keys.some((k) => MOVE_KEYS.includes(k));
}

export function insertAt(list, value, at) {
  const out = list.filter((v) => v !== value);
  const i = isNum(at) ? Math.max(0, Math.min(out.length, Math.round(at))) : out.length;
  out.splice(i, 0, value);
  return out;
}

// Random, never p<count+1>: a page removed and then undone must not find its id taken by one added meanwhile
// (its comments and the undo would land on the new page).
function nextPageId(c) {
  let id;
  do id = "pg" + randomId(6); while (c.pages.some((p) => p.id === id));
  return id;
}

function onPage(c, pageId) {
  const boards = Object.keys(c.boards).filter((f) => pageOfItem(c, c.boards[f]) === pageId);
  const notes = Object.keys(c.notes).filter((k) => c.notes[k] && pageOfItem(c, c.notes[k]) === pageId);
  return { boards, notes };
}

const wordsOfNote = (n) => [n?.text, n?.label].filter((t) => typeof t === "string" && t).join(" ");
const isLineNote = (n) => n?.kind === "arrow" || n?.kind === "line";
// An artboard's file is another now than the one whose hash its remover has. Only the server can tell (hashOf).
const changedSince = (ctx, file, was) => { const now = typeof was === "string" ? ctx.hashOf?.(file) : null; return now != null && now !== was; };
// What somebody who takes a page away saw on it (page.remove was): each note's words, each artboard's file by its hash.
export function shownOn(c, pageId, hashes = {}) {
  const { boards, notes } = onPage(c, pageId);
  return Object.fromEntries([...notes.map((k) => [`n:${k}`, wordsOfNote(c.notes[k])]), ...boards.map((f) => [`b:${f}`, hashes[f] ?? null])]);
}

// One op, on c in place. ctx.files: {write: Map(file -> html|null), remove: Set(file)}.
function applyOne(c, op, i, ctx) {
  if (!isObj(op)) fail(i, op, "an op is an object");
  switch (op.op) {
    case "note.add": {
      let id = op.id;
      if (id === undefined) { do id = "n" + randomId(); while (c.notes[id]); }
      if (typeof id !== "string" || !ID.test(id)) fail(i, op, `bad note id ${JSON.stringify(id)}`);
      if (c.notes[id]) fail(i, op, `note ${id} is already there`);
      const n = clone(op.note);
      checkNote(i, op, c, n);
      if (n.page === undefined) n.page = ctx.defaultPage ?? firstPage(c);
      c.notes[id] = n;
      c.noteOrder = insertAt(c.noteOrder, id, op.at);
      return { id };
    }
    case "note.update": {
      const n = c.notes[op.id];
      if (!n) fail(i, op, `no note ${JSON.stringify(op.id)}`);
      checkSet(i, op, op.set);
      if ("kind" in op.set && !(BOX_KINDS.includes(n.kind || "sticky") && BOX_KINDS.includes(op.set.kind || "sticky"))) fail(i, op, "only a sticky, a text, a rect and an oval turn into each other");
      if (lockRefuses(n, op.set)) fail(i, op, `note ${op.id} is locked`);
      const next = clone(n), set = { ...op.set };
      let merged = false;
      for (const f of ["text", "label"]) {
        const from = isObj(op.was) ? op.was[f] : undefined, cur = n[f] ?? "";
        if (typeof from !== "string" || typeof set[f] !== "string" || cur === from) continue;
        const both = words3(from, set[f], typeof cur === "string" ? cur : "");
        if (both == null) fail(i, op, `${op.id}'s words were changed meanwhile to “${String(cur).slice(0, 80)}”; nothing was written`);
        set[f] = both;
        merged = true;
      }
      merge(next, set);
      checkNote(i, op, c, next);
      c.notes[op.id] = next;
      return { id: op.id, ...(merged ? { merged: true } : {}) };
    }
    case "note.remove": {
      const n = c.notes[op.id];
      if (!n) fail(i, op, `no note ${JSON.stringify(op.id)}`);
      if (n.locked) fail(i, op, `note ${op.id} is locked`);
      const since = isObj(op.was) && ["text", "label"].some((f) => typeof op.was[f] === "string" && (n[f] ?? "") !== op.was[f]);
      delete c.notes[op.id];
      c.noteOrder = c.noteOrder.filter((k) => k !== op.id);
      return { id: op.id, ...(since ? { note: `${op.id} went with words written since you saw it (“${String(n.text ?? n.label ?? "").slice(0, 60)}”); Undo brings it back`, late: true } : {}) };
    }
    case "board.add": {
      checkFile(i, op, op.file);
      if (c.boards[op.file]) fail(i, op, `board ${op.file} is already there`);
      const b = clone(op.entry);
      checkBoard(i, op, c, b);
      if (op.html !== undefined && typeof op.html !== "string") fail(i, op, "html must be text");
      if (b.page === undefined) b.page = ctx.defaultPage ?? firstPage(c);
      c.boards[op.file] = b;
      c.order = insertAt(c.order, op.file, op.at);
      ctx.files.remove.delete(op.file);
      ctx.files.write.set(op.file, op.html ?? null);
      return { file: op.file };
    }
    case "board.update": {
      checkFile(i, op, op.file);
      const b = c.boards[op.file];
      if (!b) fail(i, op, `no board ${op.file}`);
      checkSet(i, op, op.set);
      if (lockRefuses(b, op.set)) fail(i, op, `board ${op.file} is locked`);
      const next = clone(b);
      merge(next, op.set);
      checkBoard(i, op, c, next);
      c.boards[op.file] = next;
      return { file: op.file };
    }
    case "board.remove": {
      checkFile(i, op, op.file);
      const b = c.boards[op.file];
      if (!b) fail(i, op, `no board ${op.file}`);
      if (b.locked) fail(i, op, `board ${op.file} is locked`);
      const since = isObj(op.was) && changedSince(ctx, op.file, op.was.html);
      delete c.boards[op.file];
      c.order = c.order.filter((f) => f !== op.file);
      ctx.files.write.delete(op.file);
      ctx.files.remove.add(op.file);
      return { file: op.file, ...(since ? { note: `“${b.title || op.file.replace(/\.dc\.html$/, "")}” went with a change made in it since you saw it; Undo brings it back`, late: true } : {}) };
    }
    case "board.html": {
      checkFile(i, op, op.file);
      if (!c.boards[op.file]) fail(i, op, `no board ${op.file}`);
      if (typeof op.html !== "string") fail(i, op, "html must be text");
      ctx.files.write.set(op.file, op.html);
      return { file: op.file };
    }
    case "page.add": {
      const p = clone(op.page);
      if (!isObj(p)) fail(i, op, "page is an object: {id?, name}");
      checkKeys(i, op, p, "a page");
      if (p.id === undefined) p.id = nextPageId(c);
      if (typeof p.id !== "string" || !ID.test(p.id)) fail(i, op, `bad page id ${JSON.stringify(p.id)}`);
      if (c.pages.some((q) => q.id === p.id)) fail(i, op, `page ${p.id} is already there`);
      if (typeof p.name !== "string" || !p.name.trim()) fail(i, op, "a page needs a name");
      p.name = p.name.replace(/\s+/g, " ").trim().slice(0, 200);
      const at = isNum(op.at) ? Math.max(0, Math.min(c.pages.length, Math.round(op.at))) : c.pages.length;
      // Boards and notes without a page sit on the first page; keep them there if a page goes before it.
      if (at === 0) {
        const first = firstPage(c);
        for (const b of Object.values(c.boards)) if (b.page === undefined) b.page = first;
        for (const n of Object.values(c.notes)) if (n && n.page === undefined) n.page = first;
      }
      c.pages.splice(at, 0, p);
      // launch: true makes it the page the design opens on (an undone delete of that page puts it back).
      if (op.launch === true) c.launch = { ...c.launch, page: p.id };
      return { id: p.id };
    }
    case "page.update": {
      const p = c.pages.find((q) => q.id === op.id);
      if (!p) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      checkSet(i, op, op.set);
      if ("id" in op.set) fail(i, op, "a page's id can't change");
      const next = clone(p);
      merge(next, op.set);
      if (typeof next.name !== "string" || !next.name.trim()) fail(i, op, "a page needs a name");
      next.name = next.name.replace(/\s+/g, " ").trim().slice(0, 200);
      c.pages[c.pages.indexOf(p)] = next;
      return { id: op.id };
    }
    case "page.remove": {
      const idx = c.pages.findIndex((q) => q.id === op.id);
      if (idx < 0) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      if (c.pages.length === 1) fail(i, op, "a design keeps at least one page");
      const held = onPage(c, op.id);
      const count = held.boards.length + held.notes.length;
      if (count && op.force !== true) {
        fail(i, op, `page ${op.id} holds ${held.boards.length} board${held.boards.length === 1 ? "" : "s"} and ${held.notes.length} note${held.notes.length === 1 ? "" : "s"}; pass force: true to remove them too`);
      }
      // What the remover hadn't seen yet goes with it, and is said (was: shownOn).
      const late = isObj(op.was) ? [
        ...held.notes.filter((k) => wordsOfNote(c.notes[k]) !== own(op.was, `n:${k}`) && (wordsOfNote(c.notes[k]) || !isLineNote(c.notes[k]))).map((k) => wordsOfNote(c.notes[k])),
        ...held.boards.filter((f) => { const was = own(op.was, `b:${f}`); return was === undefined || changedSince(ctx, f, was); }).map((f) => c.boards[f].title || ""),
      ] : [];
      for (const f of held.boards) {
        delete c.boards[f];
        ctx.files.write.delete(f);
        ctx.files.remove.add(f);
      }
      for (const k of held.notes) delete c.notes[k];
      c.order = c.order.filter((f) => c.boards[f]);
      c.noteOrder = c.noteOrder.filter((k) => c.notes[k]);
      // Items without a page sat on the first page; if that was this one, they went with it above.
      c.pages.splice(idx, 1);
      if (c.launch?.page === op.id) c.launch = { ...c.launch, page: c.pages[0].id };
      const what = late.filter(Boolean).join(", ").slice(0, 60);
      return { id: op.id, removed: count, ...(late.length ? { note: `The page went with ${late.length === 1 ? "something" : `${late.length} things`} put, written or changed on it since${what ? ` (“${what}”)` : ""}; Undo brings it back`, late: true } : {}) };
    }
    case "page.move": {
      if (!c.pages.some((q) => q.id === op.id)) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      if (!isNum(op.at)) fail(i, op, "at is the page's new place in the list, from 0");
      const first = firstPage(c);
      c.pages = movePageIn(c.pages, op.id, op.at);
      // Boards and notes without a page sat on the first page; keep them there.
      if (c.pages[0].id !== first) {
        for (const b of Object.values(c.boards)) if (b.page === undefined) b.page = first;
        for (const n of Object.values(c.notes)) if (n && n.page === undefined) n.page = first;
      }
      return { id: op.id };
    }
    case "order.set": {
      if (op.order === undefined && op.noteOrder === undefined) fail(i, op, "give order, noteOrder or both");
      const reorder = (given, prev, exists, what) => {
        if (!Array.isArray(given) || given.some((v) => typeof v !== "string")) fail(i, op, `${what} is a list of names`);
        if (new Set(given).size !== given.length) fail(i, op, `${what} names something twice`);
        const kept = given.filter(exists);
        const seen = new Set(kept);
        return kept.concat(prev.filter((v) => !seen.has(v) && exists(v)));
      };
      if (op.order !== undefined) c.order = reorder(op.order, c.order, (f) => !!c.boards[f], "order");
      if (op.noteOrder !== undefined) c.noteOrder = reorder(op.noteOrder, c.noteOrder, (k) => !!c.notes[k], "noteOrder");
      return {};
    }
    default:
      fail(i, op, `unknown op; one of ${OP_NAMES.join(", ")}`);
  }
}

// One op on c in place, as applyOps does it; ctx = {files: {write: Map, remove: Set}, defaultPage} (canvas-undo.js).
export const applyInPlace = (c, op, ctx) => applyOne(c, op, 0, ctx);

// Apply ops in order to a copy of the canvas. All or nothing: the first bad op throws an OpError and the
// canvas given is left as it was. Returns {canvas, results, files: {write: Map, remove: Set}}.
// A note's words as a page shows them (canvas) go along with a change to them or its delete (was), so words someone wrote
// meanwhile that the page hasn't shown yet are kept with these, or said (note.update, note.remove).
export function withWas(canvas, o) {
  if (o?.was || (o?.op !== "note.update" && o?.op !== "note.remove")) return o;
  const n = canvas?.notes?.[o.id];
  if (!n) return o;
  const fields = ["text", "label"].filter((f) => (o.op === "note.remove" ? typeof n[f] === "string" : o.set && typeof o.set[f] === "string"));
  return fields.length ? { ...o, was: Object.fromEntries(fields.map((f) => [f, typeof n[f] === "string" ? n[f] : ""])) } : o;
}

export function applyOps(canvas, ops, { defaultPage, hashOf } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new OpError("ops is a list of one or more operations");
  if (ops.length > MAX_OPS) throw new OpError(`at most ${MAX_OPS} ops at once`);
  const c = normalize(clone(canvas));
  const ctx = { files: { write: new Map(), remove: new Set() }, defaultPage, hashOf };
  const results = ops.map((op, i) => applyOne(c, op, i, ctx));
  return { canvas: c, results, files: ctx.files };
}

// The ops that undo `ops` on `canvas`, in the order to apply them. htmlOf(file) gives a board's current file
// (for boards the ops remove); without it the undone board comes back blank.
export function invertOps(canvas, ops, htmlOf = () => undefined) {
  const c = normalize(clone(canvas));
  const ctx = { files: { write: new Map(), remove: new Set() } };
  const undo = [];
  ops.forEach((op, i) => {
    const inv = [];
    switch (op?.op) {
      // like page.add: its id is known once applied
      case "note.add": break;
      case "note.update": {
        const n = c.notes[op.id] || {};
        inv.push({ op: "note.update", id: op.id, set: prevValues(n, op.set) });
        break;
      }
      case "note.remove": {
        // Back on the page it was on, also when it named none (the first page): not the page being looked at.
        const n = c.notes[op.id];
        const pg = n && pageOfItem(c, n);
        inv.push({ op: "note.add", id: op.id, note: n && pg != null ? { ...clone(n), page: pg } : clone(n), at: c.noteOrder.indexOf(op.id) });
        break;
      }
      // A locked one can't be removed: undoing its add unlocks it first (a duplicated page with a locked board).
      case "board.add":
        if (op.entry?.locked) inv.push({ op: "board.update", file: op.file, set: { locked: null } });
        inv.push({ op: "board.remove", file: op.file });
        break;
      case "board.update": inv.push({ op: "board.update", file: op.file, set: prevValues(c.boards[op.file] || {}, op.set) }); break;
      case "board.remove": inv.push(boardBack(c, op.file, htmlOf)); break;
      case "board.html": {
        const html = htmlOf(op.file);
        if (html !== undefined) inv.push({ op: "board.html", file: op.file, html });
        break;
      }
      // its id is known once applied: see below
      case "page.add": break;
      case "page.update": {
        const p = c.pages.find((q) => q.id === op.id) || {};
        inv.push({ op: "page.update", id: op.id, set: prevValues(p, op.set) });
        break;
      }
      case "page.remove": {
        const idx = c.pages.findIndex((q) => q.id === op.id);
        const held = onPage(c, op.id);
        inv.push({ op: "page.add", page: clone(c.pages[idx]), at: idx, ...(c.launch?.page === op.id ? { launch: true } : {}) });
        for (const f of c.order.filter((f) => held.boards.includes(f))) inv.push(boardBack(c, f, htmlOf, op.id));
        for (const k of c.noteOrder.filter((k) => held.notes.includes(k))) {
          inv.push({ op: "note.add", id: k, note: { ...clone(c.notes[k]), page: op.id }, at: c.noteOrder.indexOf(k) });
        }
        // (Ones a file written by hand doesn't list in its order.)
        for (const f of held.boards) if (!c.order.includes(f)) { const { at, ...back } = boardBack(c, f, htmlOf, op.id); inv.push(back); }
        for (const k of held.notes) if (!c.noteOrder.includes(k)) inv.push({ op: "note.add", id: k, note: { ...clone(c.notes[k]), page: op.id } });
        break;
      }
      case "page.move": inv.push({ op: "page.move", id: op.id, at: siblingIndex(c.pages, op.id) }); break;
      case "order.set": {
        const o = { op: "order.set" };
        if (op.order !== undefined) o.order = c.order.slice();
        if (op.noteOrder !== undefined) o.noteOrder = c.noteOrder.slice();
        inv.push(o);
        break;
      }
    }
    const r = applyOne(c, op, i, ctx);
    if (op?.op === "page.add") inv.push({ op: "page.remove", id: r.id });
    if (op?.op === "note.add") {
      if (op.note?.locked) inv.push({ op: "note.update", id: r.id, set: { locked: null } });
      inv.push({ op: "note.remove", id: r.id });
    }
    undo.push(inv);
  });
  return undo.reverse().flat();
}

export function prevValues(item, set) {
  const prev = {};
  for (const k of Object.keys(set || {})) prev[k] = Object.hasOwn(item, k) ? clone(item[k]) : null;
  return prev;
}

// The ops that copy a page right after it: "<name> copy", with its boards (their files copied under new names, and
// links between them pointing at the copies) and its notes, under new ids. htmls: {file: html} of the page's
// boards (a board left out gets a blank file). Returns {ops, page: the new page's id}.
// into: the canvas of another design it goes to: there it comes after the pages, and boards keep the names that are free.
// taken: more board files that are there already.
export function duplicatePageOps(canvas, pageId, htmls = {}, { pageIdOf = () => "pg" + randomId(6), noteIdOf = () => "n" + randomId(), into = null, taken: there = [] } = {}) {
  const c = normalize(clone(canvas)), to = into ? normalize(clone(into)) : c;
  const idx = c.pages.findIndex((p) => p.id === pageId);
  if (idx < 0) throw new OpError(`no page ${JSON.stringify(pageId)}`);
  const src = c.pages[idx];
  let pid;
  do pid = pageIdOf(); while (to.pages.some((p) => p.id === pid));
  const names = new Set(to.pages.map((p) => p.name));
  let name = `${src.name} copy`;
  for (let n = 2; names.has(name); n++) name = `${src.name} copy ${n}`;
  const ops = [{ op: "page.add", page: { id: pid, name }, at: into ? to.pages.length : idx + 1 }];
  const files = c.order.filter((f) => c.boards[f] && pageOfItem(c, c.boards[f]) === pageId)
    .concat(Object.keys(c.boards).filter((f) => !c.order.includes(f) && pageOfItem(c, c.boards[f]) === pageId));
  // (Home and home are one file on a Mac's disk.)
  const taken = new Set([...Object.keys(to.boards), ...there].map((f) => f.toLowerCase()));
  const renamed = new Map();
  for (const f of files) {
    const base = f.replace(/\.dc\.html$/, "").replace(/-copy(-\d+)?$/, "").slice(0, 60);
    let nf = into && !taken.has(f.toLowerCase()) ? f : `${base}-copy.dc.html`;
    for (let n = 2; taken.has(nf.toLowerCase()); n++) nf = `${base}-copy-${n}.dc.html`;
    taken.add(nf.toLowerCase());
    renamed.set(f, nf);
  }
  const relink = (html) => relinkNames(html, renamed);
  for (const f of files) {
    // A copy keeps the name it showed (an untitled board showed its file's), so a link by name finds it on its page.
    const entry = { ...clone(c.boards[f]), page: pid };
    if (entry.title == null) entry.title = f.replace(/\.dc\.html$/, "");
    const html = htmls[f];
    ops.push({ op: "board.add", file: renamed.get(f), entry, ...(typeof html === "string" ? { html: relink(html) } : {}) });
  }
  const notes = c.noteOrder.filter((k) => c.notes[k] && pageOfItem(c, c.notes[k]) === pageId)
    .concat(Object.keys(c.notes).filter((k) => c.notes[k] && !c.noteOrder.includes(k) && pageOfItem(c, c.notes[k]) === pageId));
  // Arrows on the copy stick to the copies (an end on something not copied lets go), and groups are the copy's own.
  const keyMap = new Map(files.map((f) => ["b:" + f, "b:" + renamed.get(f)]));
  const nids = new Map();
  for (const k of notes) {
    let nid;
    do nid = noteIdOf(); while (c.notes[nid] || to.notes[nid]);
    c.notes[nid] = true;
    nids.set(k, nid);
    keyMap.set("n:" + k, "n:" + nid);
  }
  const groups = new Map();
  const regroup = (it) => { if (it.group) { if (!groups.has(it.group)) groups.set(it.group, "g" + randomId(8)); it.group = groups.get(it.group); } };
  for (const op of ops) if (op.op === "board.add") regroup(op.entry);
  for (const k of notes) {
    const note = { ...clone(c.notes[k]), page: pid };
    for (const end of ["from", "to"]) if (note[end] != null) { const to = keyMap.get(note[end]); if (to) note[end] = to; else delete note[end]; }
    regroup(note);
    ops.push({ op: "note.add", id: nids.get(k), note });
  }
  return { ops, page: pid };
}

function boardBack(c, file, htmlOf, page) {
  const entry = clone(c.boards[file]);
  if (page) entry.page = page;
  else if (entry && pageOfItem(c, entry) != null) entry.page = pageOfItem(c, entry);
  const op = { op: "board.add", file, entry, at: c.order.indexOf(file) };
  const html = htmlOf(file);
  if (html !== undefined) op.html = html;
  return op;
}

// The pages a list of ops touched (in the canvas after them, or before for what they removed) and the boards
// and notes still there afterwards, as "b:<file>" and "n:<id>" keys.
// A board's links to boards copied with it follow the copies: renamed is Map(old file -> new file).
// Whole names only: "a.dc.html" renamed must not touch a link to "data.dc.html" (a #play-a.dc.html link counts).
export function relinkNames(html, renamed) {
  if (!renamed.size) return html;
  // One pass, longest names first: a name a copy was given is never renamed again by a later one.
  const alt = [...renamed.keys()].sort((a, b) => b.length - a.length).map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return html.replace(new RegExp(`(^|[^\\w.-]|#play-)(${alt})`, "g"), (m, pre, f) => pre + renamed.get(f));
}

export function changedBy(ops, before, after) {
  const pages = [], keys = [];
  const addPage = (p) => { if (p != null && !pages.includes(p)) pages.push(p); };
  const addKey = (k) => { if (!keys.includes(k)) keys.push(k); };
  for (const o of ops || []) {
    const kind = String(o.op || "");
    if (kind.startsWith("board.")) {
      const now = after.boards?.[o.file], was = before.boards?.[o.file];
      if (now) { addPage(pageOfItem(after, now)); addKey("b:" + o.file); }
      else if (was) addPage(pageOfItem(before, was));
    } else if (kind.startsWith("note.")) {
      const now = o.id != null ? after.notes?.[o.id] : null, was = o.id != null ? before.notes?.[o.id] : null;
      if (now) { addPage(pageOfItem(after, now)); addKey("n:" + o.id); }
      else if (was) addPage(pageOfItem(before, was));
    } else if (kind === "page.add") {
      if (o.page?.id && (after.pages || []).some((p) => p.id === o.page.id)) addPage(o.page.id);
    } else if (kind === "page.update" || kind === "page.move") {
      if ((after.pages || []).some((p) => p.id === o.id)) addPage(o.id);
    }
  }
  return { pages, keys };
}
