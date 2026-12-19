// OpenRender designs: an undo or a redo takes back only what its own step did. What an agent or another tab changed
// since stays: a note they moved or wrote in, a board they filled, a page they put something on.
//
//   undoOp(ops, left)            the op that does it: ops are the step's inverse (or, for a redo, the step itself), left
//                                the ops it takes back, which say what was there when they were done
//   expandUndo(canvas, ops, {defaultPage, hashOf}) -> {ops, kept}
//                                plain canvas ops for the canvas as it is by then, and the keys ("n:<id>", "b:<file>",
//                                "p:<page id>") left as they are because someone else changed them
//   applyEdits(canvas, ops, how) both, with arrows following what they hold (connectors.js), applied:
//                                applyOps' answer with {ops, kept}
//
// The page shows it and the server does it again on the file as it is there, so an edit that lands in between is
// safe too. hashOf(file) is the hash of a board's file now (the server's); without it a board's file counts as it was.
//
// An update's fields go back where they still are as the step left them; a thing's place and size go back together or
// not at all. A thing the step added goes only if nobody changed it since. One that can't be done at all is an OpError.

import { applyOps, applyInPlace, normalize, pageOfItem, OpError, BLANK_BOARD } from "./canvas-ops.js";
import { followOps, isLine } from "./connectors.js";
import { textHash } from "./board-source.js";

const PLACE = ["x", "y", "w", "h", "x2", "y2", "d", "maxW", "from", "to", "page"];
const CHANGED = "it was changed since";
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

export function undoOp(ops, left) {
  return { op: "undo.step", ops, left: left.map((o) => {
    if (o.op !== "board.add" && o.op !== "board.html") return o;
    const { html, ...rest } = o;
    return { ...rest, hash: textHash(typeof html === "string" ? html : BLANK_BOARD) };
  }) };
}

// The key of the thing an op is about, or null.
function keyOf(o) {
  const kind = String(o?.op || "").split(".")[0];
  if (kind === "note") return o.id == null ? null : "n:" + o.id;
  if (kind === "board") return "b:" + o.file;
  if (kind === "page") { const id = o.op === "page.add" ? o.page?.id : o.id; return id == null ? null : "p:" + id; }
  return null;
}
const pageName = (set) => (typeof set?.name === "string" ? { ...set, name: set.name.replace(/\s+/g, " ").trim().slice(0, 200) } : set);

// What a list of ops left: key -> {vals: the fields it set, whole: all of them (it made the thing), hash?}.
function leftBy(ops) {
  const L = { things: new Map(), order: null, noteOrder: null };
  for (const o of ops) take(L, o);
  return L;
}
function take(L, o) {
  const k = keyOf(o), T = L.things;
  switch (o?.op) {
    case "note.add": T.set(k, { whole: true, vals: clone(o.note) || {} }); break;
    case "board.add": T.set(k, { whole: true, vals: clone(o.entry) || {}, hash: o.hash }); break;
    case "page.add": T.set(k, { whole: true, vals: pageName(clone(o.page)) || {} }); break;
    case "note.update": case "board.update": case "page.update": {
      const t = T.get(k) || { whole: false, vals: {} };
      t.vals = { ...t.vals, ...clone(o.op === "page.update" ? pageName(o.set) : o.set) };
      T.set(k, t);
      break;
    }
    case "board.html": { const t = T.get(k) || { whole: false, vals: {} }; t.hash = o.hash; T.set(k, t); break; }
    case "order.set": if (o.order) L.order = o.order; if (o.noteOrder) L.noteOrder = o.noteOrder; break;
  }
}

// Whether a thing the step made is still as it left it.
function untouched(now, was, { hashOf, file } = {}) {
  if (!was?.whole) return false;
  // An arrow stuck to something goes where that goes: its place is not its own.
  const skip = isLine(now) && (now.from || now.to) ? new Set(PLACE) : null;
  for (const k of new Set([...Object.keys(now), ...Object.keys(was.vals)])) {
    if (skip?.has(k) || (k === "page" && was.vals.page === undefined)) continue;
    if (!same(now[k], was.vals[k])) return false;
  }
  return sameFile(was, hashOf, file);
}
function sameFile(was, hashOf, file) {
  if (!file || !hashOf || !was?.hash) return true;
  const h = hashOf(file);
  return h == null || h === was.hash;
}

// Two lists name the things they share in the same order.
function sameOrder(now, was) {
  const a = new Set(now), b = new Set(was);
  return same(now.filter((x) => b.has(x)), was.filter((x) => a.has(x)));
}

function expandStep(c, op, ctx, { defaultPage, hashOf }) {
  if (!Array.isArray(op.ops) || !Array.isArray(op.left)) throw new OpError("undo.step needs ops and left, lists of ops");
  const L = leftBy(op.left), out = [], kept = new Set();
  const hasPage = (id) => c.pages.some((p) => p.id === id);
  const put = (o, k) => {
    try { applyInPlace(c, o, ctx); } catch (e) { if (!(e instanceof OpError)) throw e; kept.add(k); return false; }
    out.push(o);
    return true;
  };
  for (const o of op.ops) {
    const k = keyOf(o);
    switch (o?.op) {
      case "note.update": case "board.update": case "page.update": {
        const it = o.op === "note.update" ? c.notes[o.id] : o.op === "board.update" ? c.boards[o.file] : c.pages.find((p) => p.id === o.id);
        if (!it || !isObj(o.set)) { kept.add(k); break; }
        const was = L.things.get(k)?.vals || {};
        const theirs = (f) => f in was && !same(it[f], was[f]);
        const set = { ...o.set };
        const place = Object.keys(set).filter((f) => PLACE.includes(f));
        // Locked by someone since: it stays where it is.
        const locked = it.locked && !("locked" in was && same(it.locked, was.locked)) && !("locked" in set && Object.keys(set).length === 1);
        if (place.some(theirs) || (locked && place.length)) { for (const f of place) delete set[f]; kept.add(k); }
        for (const f of Object.keys(set)) if (!place.includes(f) && theirs(f)) { delete set[f]; kept.add(k); }
        // Back to a page that is gone: it stays on the one it is on.
        if (set.page != null && !hasPage(set.page)) { delete set.page; kept.add(k); }
        if (Object.keys(set).length) put({ ...o, set }, k);
        take(L, o);
        break;
      }
      case "note.remove": case "board.remove": {
        const it = o.op === "note.remove" ? c.notes[o.id] : c.boards[o.file];
        if (!it) break;      // gone already
        const was = L.things.get(k);
        if (!untouched(it, was, { hashOf, file: o.file })) { kept.add(k); break; }
        // (The step that made it left it locked: it is unlocked by now, by the op before this one.)
        put(o, k);
        break;
      }
      case "note.add": case "board.add": {
        const what = o.op === "note.add" ? "note" : "entry", there = o.op === "note.add" ? c.notes[o.id] : c.boards[o.file];
        if (there || !isObj(o[what])) { kept.add(k); break; }
        const pg = o[what].page;
        put(pg != null && !hasPage(pg) ? { ...o, [what]: { ...o[what], page: hasPage(defaultPage) ? defaultPage : c.pages[0].id } } : o, k);
        break;
      }
      case "board.html": {
        if (!c.boards[o.file] || !sameFile(L.things.get(k), hashOf, o.file)) { kept.add(k); break; }
        put(o, k);
        break;
      }
      case "page.remove": {
        const p = c.pages.find((q) => q.id === o.id);
        if (!p) break;
        // A page goes whole or not at all: never with something on it the step didn't put there, or that was changed since.
        const boards = Object.keys(c.boards).filter((f) => pageOfItem(c, c.boards[f]) === o.id);
        const notes = Object.keys(c.notes).filter((id) => c.notes[id] && pageOfItem(c, c.notes[id]) === o.id);
        if (!untouched(p, L.things.get(k)) || ((boards.length || notes.length) && o.force !== true)
          || !boards.every((f) => untouched(c.boards[f], L.things.get("b:" + f), { hashOf, file: f }))
          || !notes.every((id) => untouched(c.notes[id], L.things.get("n:" + id)))
          || !put(o, k)) throw new OpError(CHANGED);
        break;
      }
      case "page.add": if (hasPage(o.page?.id)) kept.add(k); else put(o, k); break;
      case "page.move": if (hasPage(o.id)) put(o, k); break;
      case "order.set": {
        const n = { op: "order.set" };
        for (const list of ["order", "noteOrder"]) {
          if (!Array.isArray(o[list])) continue;
          if (!L[list] || sameOrder(c[list], L[list])) n[list] = o[list]; else kept.add("order");
        }
        if (n.order || n.noteOrder) put(n, "order");
        take(L, o);
        break;
      }
      default: throw new OpError(`undo.step can't hold ${JSON.stringify(o?.op ?? null)}`);
    }
  }
  if (!out.length) throw new OpError(CHANGED);
  return { ops: out, kept: [...kept] };
}

const isStep = (o) => o?.op === "undo.step";
export function expandUndo(canvas, ops, { defaultPage, hashOf } = {}) {
  if (!Array.isArray(ops) || !ops.some(isStep)) return { ops, kept: [] };
  const c = normalize(clone(canvas)), ctx = { files: { write: new Map(), remove: new Set() }, defaultPage };
  const out = [], kept = [];
  for (const o of ops) {
    if (isStep(o)) { const r = expandStep(c, o, ctx, { defaultPage, hashOf }); out.push(...r.ops); kept.push(...r.kept); } else { applyInPlace(c, o, ctx); out.push(o); }
  }
  return { ops: out, kept };
}

// The ops left when those on a note or a board that isn't there any more go (an agent deleted one of five things being
// moved): the other four still move. sent: these went to the server before and its answer was lost, so what they add and
// is there already went through (an id is random: it is this one).
export function withoutGone(canvas, ops, { sent = false } = {}) {
  const has = { note: new Set(Object.keys(canvas.notes || {})), board: new Set(Object.keys(canvas.boards || {})) };
  const was = { note: new Set(has.note), board: new Set(has.board), page: new Set((canvas.pages || []).map((p) => p.id)) };
  return ops.filter((o) => {
    const [kind, what] = String(o?.op).split(".");
    if (sent && what === "add" && was[kind]?.has(kind === "page" ? o.page?.id : kind === "note" ? o.id : o.file)) return false;
    if (!has[kind]) return true;
    const name = kind === "note" ? o.id : o.file;
    if (what === "add") { has[kind].add(name); return true; }
    return has[kind].has(name);
  });
}

export function applyEdits(canvas, ops, { defaultPage, hashOf } = {}) {
  const r = expandUndo(canvas, ops, { defaultPage, hashOf });
  const plain = followOps(canvas, r.ops);
  return { ...applyOps(canvas, plain, { defaultPage }), ops: plain, kept: r.kept };
}
