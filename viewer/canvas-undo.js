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

import { applyOps, applyInPlace, normalize, pageOfItem, siblingIndex, siblingsOf, OpError, BLANK_BOARD } from "./canvas-ops.js";
import { followOps, isLine } from "./connectors.js";
import { textHash } from "./board-source.js";
import { words3 } from "./words3.js";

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

// page: where a thing comes back whose own page is gone, the one being looked at.
export function undoOp(ops, left, page = null) {
  return { op: "undo.step", ops, ...(page != null ? { page } : {}), left: left.map((o) => {
    if (o.op !== "board.add" && o.op !== "board.html") return o;
    const { html, ...rest } = o;
    return { ...rest, hash: textHash(typeof html === "string" ? html : BLANK_BOARD) };
  }) };
}

// Whether an edit (its inverse) started from what the ops before it left, so the two can be undone as one: a nudge after
// someone else moved the thing is a step of its own.
export function followsOn(ops, inverse) {
  const L = leftBy(ops);
  return inverse.every((o) => {
    const was = L.things.get(keyOf(o))?.vals;
    return !was || !isObj(o.set) || Object.keys(o.set).every((f) => !(f in was) || same(o.set[f], was[f]));
  });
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
  const L = { things: new Map(), at: new Map(), order: null, noteOrder: null };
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
    case "page.move": L.at.set(o.id, o.at); break;
    case "order.set": if (Array.isArray(o.order)) L.order = o.order; if (Array.isArray(o.noteOrder)) L.noteOrder = o.noteOrder; break;
  }
}

// Whether a thing the step made is still as it left it.
function untouched(now, was, { hashOf, file } = {}) {
  if (!was?.whole) return false;
  // An arrow's end stuck to something goes where that goes: its place is not its own.
  const skip = isLine(now) ? new Set([...(now.from ? ["x", "y"] : []), ...(now.to ? ["x2", "y2"] : [])]) : null;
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

// The list a step had, with what came in since where it is now: after the same one as it is.
function putBack(now, want) {
  const there = new Set(now), given = new Set(want), out = want.filter((x) => there.has(x));
  now.forEach((x, i) => { if (!given.has(x)) out.splice(i ? out.indexOf(now[i - 1]) + 1 : 0, 0, x); });
  return out;
}
// Two lists name the things they share in the same order.
function sameOrder(now, was) {
  const a = new Set(now), b = new Set(was);
  return same(now.filter((x) => b.has(x)), was.filter((x) => a.has(x)));
}

function expandStep(c, op, ctx, { defaultPage, hashOf }) {
  if (!Array.isArray(op.ops) || !Array.isArray(op.left)) throw new OpError("undo.step needs ops and left, lists of ops");
  if (![...op.ops, ...op.left].every(isObj)) throw new OpError("undo.step's ops and left are lists of ops");
  const L = leftBy(op.left), out = [], kept = new Set();
  const hasPage = (id) => c.pages.some((p) => p.id === id);
  const home = () => [op.page, defaultPage].find((id) => id != null && hasPage(id)) ?? c.pages[0].id;
  const thing = (o) => (o.op === "note.update" ? c.notes[o.id] : o.op === "board.update" ? c.boards[o.file] : c.pages.find((p) => p.id === o.id));
  // Locked by someone since: it stays where it is.
  const lockedSince = (it, set, was) => it.locked && !("locked" in was && same(it.locked, was.locked)) && !("locked" in set && Object.keys(set).length === 1);
  const placeKept = (it, set, was) => {
    const place = Object.keys(set).filter((f) => PLACE.includes(f));
    return place.length > 0 && (place.some((f) => f in was && !same(it[f], was[f])) || !!lockedSince(it, set, was));
  };
  // What stays where it is now (someone moved, locked or deleted it): an arrow that had only gone along with it stays too.
  const stay = new Set(), met = new Set();
  for (const o of op.ops) {
    if ((o.op !== "note.update" && o.op !== "board.update") || !isObj(o.set) || met.has(keyOf(o))) continue;
    met.add(keyOf(o));
    const it = thing(o);
    if (!it || placeKept(it, o.set, L.things.get(keyOf(o))?.vals || {})) stay.add(keyOf(o));
  }
  const put = (o, k) => {
    try { applyInPlace(c, o, ctx); } catch (e) { if (!(e instanceof OpError)) throw e; kept.add(k); return false; }
    out.push(o);
    return true;
  };
  for (const o of op.ops) {
    const k = keyOf(o);
    switch (o?.op) {
      case "note.update": case "board.update": case "page.update": {
        const it = thing(o);
        if (!it || !isObj(o.set)) { kept.add(k); break; }
        const was = L.things.get(k)?.vals || {};
        const theirs = (f) => f in was && !same(it[f], was[f]);
        const set = { ...o.set };
        const place = Object.keys(set).filter((f) => PLACE.includes(f));
        if (placeKept(it, set, was)) { for (const f of place) delete set[f]; kept.add(k); }
        for (const f of Object.keys(set)) {
          if (place.includes(f) || !theirs(f)) continue;
          // Words someone wrote since: only the step's own come out, theirs stay (words3.js).
          const back = (f === "text" || f === "label") && typeof it[f] === "string" && typeof was[f] === "string" ? words3(was[f], set[f] ?? "", it[f]) : null;
          if (back != null) set[f] = back; else { delete set[f]; kept.add(k); }
        }
        // Back to a page that is gone: it stays on the one it is on.
        if (set.page != null && !hasPage(set.page)) { delete set.page; kept.add(k); }
        if (o.op === "note.update" && isLine(it)) for (const [end, ...at] of [["from", "x", "y"], ["to", "x2", "y2"]]) {
          if (stay.has(it[end]) && !(end in set) && at.some((f) => f in set)) { for (const f of at) delete set[f]; kept.add(k); }
        }
        // (what it says its writer saw was for back then: these words are put together with today's already)
        const { was: _was, ...now } = o;
        if (Object.keys(set).length) put({ ...now, set }, k);
        take(L, { ...o, set });      // (what stays as someone else has it stays so for the rest of the step)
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
        const pg = o[what].page, { html, ...bare } = o, h = html != null && hashOf ? hashOf(o.file) : null;
        // A file of that name written meanwhile: the board comes back with that, not with the old one over it.
        const back = h != null && h !== textHash(html) ? bare : o;
        if (back !== o) kept.add(k);
        put(pg != null && !hasPage(pg) ? { ...back, [what]: { ...o[what], page: home() } } : back, k);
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
      case "page.move": {
        if (!hasPage(o.id)) break;
        const was = L.at.get(o.id);
        if (was != null && siblingIndex(c.pages, o.id) !== Math.max(0, Math.min(was, siblingsOf(c.pages, o.id).length - 1))) { kept.add(k); break; }
        put(o, k);
        take(L, o);
        break;
      }
      case "order.set": {
        const n = { op: "order.set" };
        for (const list of ["order", "noteOrder"]) {
          if (!Array.isArray(o[list])) continue;
          if (!L[list] || sameOrder(c[list], L[list])) n[list] = putBack(c[list], o[list]); else kept.add("order");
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
// moved): the other four still move.
export function withoutGone(canvas, ops) {
  const has = { note: new Set(Object.keys(canvas.notes || {})), board: new Set(Object.keys(canvas.boards || {})) };
  return ops.filter((o) => {
    const [kind, what] = String(o?.op).split(".");
    if (!has[kind]) return true;
    const name = kind === "note" ? o.id : o.file;
    if (what === "add") { has[kind].add(name); return true; }
    return has[kind].has(name);
  });
}

export function applyEdits(canvas, ops, { defaultPage, hashOf } = {}) {
  const r = expandUndo(canvas, ops, { defaultPage, hashOf });
  const plain = followOps(canvas, r.ops);
  return { ...applyOps(canvas, plain, { defaultPage, hashOf }), ops: plain, kept: r.kept };
}
