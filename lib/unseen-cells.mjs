// OpenRender: lib/unseen.mjs for a sheet's cells. What an agent was shown of them moves along with the rows and columns
// anybody puts in, takes out or sorts (the sheet's list of moves: lib/sheets.mjs), so it is always held against the cell it
// was read in. No dependencies.
//
//   the list: {run, seq, know, tabs: Map(tab id -> Map(address -> {c, f, shown, unsure}))}
//     c: its words or its formula, null when it has none (or an unseen one was moved there); f: how it looks, as text
//     seq: the write the list is up to; know: the write up to which the agent knows where the cells are

import { applySheetOps, shiftIndex } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { othersSince, followOps, Lost } from "../viewer/sheet-follow.js";
import { parseAddr, parseRange, addr } from "../viewer/sheet-formula.js";

export const wordsIn = (c) => (c == null ? null : c.f != null ? `=${String(c.f).replace(/^=/, "")}` : c.v == null || c.v === "" ? null : JSON.stringify(c.v));
const lookOf = (c) => { if (c == null) return ""; const { v, f, ...more } = c; return Object.keys(more).length ? JSON.stringify(more) : ""; };
const shownAs = (c) => (c.f != null ? `=${String(c.f).replace(/^=/, "")}` : String(c.v));

// The cells as they are: {seq, run, cells: {tab: {address: cell}}}. A cell is replaced when it changes, never edited, so
// the copy can share them.
export function cellsOf(sheets, id) {
  const { seq, run, sheets: all } = sheets.read(id);
  return { seq, run, cells: Object.fromEntries(Object.entries(all).map(([sid, S]) => [sid, { ...S.cells }])) };
}

// Entries by address, as they are after these moves of their tab.
function along(map, sid, moves) {
  for (const m of moves) {
    if (m.sheet !== sid) continue;
    if (m.axis) {
      const out = new Map();
      for (const [a, e] of map) { const p = parseAddr(a), i = shiftIndex(m.axis === "rows" ? p.r : p.c, m.at, m.count); if (i != null) out.set(m.axis === "rows" ? addr(i, p.c) : addr(p.r, i), e); }
      map = out;
    } else if (m.order) {
      const to = new Map(m.order.map((from, i) => [m.at + from, m.at + i])), out = new Map();
      for (const [a, e] of map) { const p = parseAddr(a); out.set(p.c >= m.c1 && p.c <= m.c2 && to.has(p.r) ? addr(to.get(p.r), p.c) : a, e); }
      map = out;
    }
  }
  return map;
}
const since = (log, seq) => log.moves.filter((m) => m.seq > seq);
export function carried(S, log) {
  if (!S || S.run !== log.run || S.seq < log.from || S.seq > log.seq) return null;
  const moves = since(log, S.seq);
  if (moves.length) for (const [sid, map] of S.tabs) S.tabs.set(sid, along(map, sid, moves));
  S.seq = log.seq;
  return S;
}

// scope: {none} shows nothing; {sheet, range, cut} that range, a text longer than cut not whole; {only} no cells; else all.
export function lookCells(L, st, scope, log, me) {
  const S = L.sheet = carried(L.sheet, log) || { run: st.run, seq: st.seq, know: st.seq, tabs: new Map() };
  const g = scope.range ? parseRange(scope.range) : null;
  const inScope = (sid, a, c) => {
    if (scope.none || scope.only) return false;
    if (!scope.sheet) return true;
    const p = parseAddr(a);
    return sid === scope.sheet && (!g || (p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2)) && !(scope.cut && c && String(c.v ?? "").length > scope.cut);
  };
  for (const [sid, cells] of Object.entries(st.cells)) {
    if (!S.tabs.has(sid)) S.tabs.set(sid, new Map());
    const map = S.tabs.get(sid);
    for (const [a, cell] of Object.entries(cells)) {
      const e = { c: wordsIn(cell), f: lookOf(cell) }, was = map.get(a);
      if (e.c == null && !e.f) continue;
      if (inScope(sid, a, cell)) map.set(a, { ...e, shown: true, unsure: was?.shown && was.c !== e.c ? was.c != null || was.hidden || false : was?.c === e.c ? was.unsure : false });
      else if (!was) map.set(a, { ...e, shown: false });
    }
    for (const a of [...map.keys()]) if (!cells[a] && inScope(sid, a, null)) map.delete(a);
  }
  if (!scope.none && !scope.only) S.know = st.seq;
  S.me = me;
}

// Whether these ops name cells where they were, not where they are: what moved, in words, or null.
export function movedSince(S, log, ops, book) {
  if (!S || !Array.isArray(ops) || !ops.every((o) => o && typeof o.op === "string")) return null;
  if (S.run !== log.run || S.know < log.from || S.know > log.seq) return "the cells you read may be elsewhere";
  if (S.know === log.seq || !since(log, S.know).length) return null;
  // Every word and number in an op, for a cell, a range, a column or a formula may stand at any depth (values, by, cells).
  const words = (o, out = []) => { for (const [k, v] of Object.entries(o)) if (v && typeof v === "object") { if (k === "cells" && o.op === "cells.put") out.push(...Object.keys(v)); words(v, out); } else if (k !== "sheet" && k !== "fromSheet" && (typeof v === "string" || typeof v === "number")) out.push(String(v)); return out; };
  try {
    const moves = othersSince(log.moves, { seq: S.know, by: [S.me] });
    if (!moves) return "the cells you read may be elsewhere";
    if (!moves.length) return null;
    const r = followOps(ops, moves, book), out = new Set(r.gone.slice(0, 4).map((a) => `${a} is gone`));
    if (r.ops.length === ops.length) ops.forEach((o, i) => { const a = words(o), b = words(r.ops[i]); if (a.length !== b.length) out.add("the cells you name are elsewhere"); else a.forEach((x, j) => { if (x !== b[j]) out.add(`${x.slice(0, 80)} is ${b[j].slice(0, 80)} now`); }); });
    else if (!out.size || r.ops.length > ops.length) out.add("the cells you name are elsewhere");
    return out.size ? [...out].slice(0, 6).join(", ") : null;
  } catch (e) {
    if (e instanceof Lost) return e.message;
    return null;      // an op that can't be: the sheet says so itself
  }
}

// What these ops would take away that the agent hasn't seen: {found, after: the book as it would be, shifted}; null when they
// can't be made.
export function askCells(L, model, ops, log, { opts = {} } = {}) {
  const S = carried(L?.sheet, log), after = { book: structuredClone(model.book), sheets: {} };
  for (const [sid, { cells, ...rest }] of Object.entries(model.sheets)) after.sheets[sid] = { ...structuredClone(rest), cells: { ...cells } };
  let e = null, changed;
  const engine = new Proxy({}, { get: (_, k) => (k === "rebuild" || k === "touch" ? () => { e = null; } : (e ||= createEngine(after))[k]) });
  // what grows along with rows written under the data is not the agent's doing to those cells: not asked about
  const own = ops.map((o) => (o && /^cells\.(set|fill|copy)$/.test(o.op) ? { ...o, grow: false } : o));
  try { ({ changed } = applySheetOps(after, own, { ...opts, engine, undo: false })); } catch { return null; }
  const found = [], many = model.book.sheets.length > 1, sorts = changed.sorts.length > 0, cut = ops.some((o) => o.op === "cells.copy" && o.cut);
  const follows = changed.shifts.length > 0 || changed.renames.length > 0 || changed.structure.size > 0 || sorts || cut;
  // Sorted or moved: what is still somewhere is not lost.
  const held = new Map();
  if (sorts || cut) for (const [m, by] of [[model, 1], [after, -1]]) for (const X of Object.values(m.sheets)) for (const c of Object.values(X.cells)) { const w = wordsIn(c); if (w) held.set(w, (held.get(w) || 0) + by); }
  for (const s of model.book.sheets) {
    const cells = model.sheets[s.id].cells, X = after.book.sheets.some((x) => x.id === s.id) ? after.sheets[s.id] : null, seen = S?.tabs.get(s.id);
    const shifts = changed.shifts.filter((m) => m.sheet === s.id), name = (a) => `${a}${many ? ` on “${s.name}”` : ""}`;
    const to = (a) => { let { r, c } = parseAddr(a); for (const m of shifts) { const i = shiftIndex(m.axis === "rows" ? r : c, m.at, m.count); if (i == null) return null; if (m.axis === "rows") r = i; else c = i; } return addr(r, c); };
    for (const [a, cell] of Object.entries(cells)) {
      const at = X && (shifts.length ? to(a) : a), next = at && X.cells[at];
      if (next === cell) continue;
      const w = wordsIn(cell), n = wordsIn(next), was = seen?.get(a);
      if (w != null && w !== n && !(follows && cell.f != null && next?.f != null) && !((sorts || cut) && (cell.f != null || !((held.get(w) || 0) > 0)))) {
        const fresh = !was || was.c !== w;
        // A whole sheet that is taken out, with words in it that were there at the read but not shown: said, not refused.
        if (fresh || !was.shown || was.unsure) found.push({ key: `cell ${s.id}!${a}`, part: name(a), now: shownAs(cell), word: true, tell: !fresh && (was.shown || !X) });
        continue;
      }
      const f = lookOf(cell);
      if (!sorts && !cut && next && was?.f !== f && lookOf(next) !== f && (f || was)) found.push({ key: `look ${s.id}!${a}`, part: `how ${name(a)} looks`, now: f || "plain", word: false, tell: !was });
    }
    if (seen && X && !sorts && !cut) for (const [a, was] of seen) {
      if (!was.shown || was.c == null || wordsIn(cells[a]) != null) continue;
      const at = shifts.length ? to(a) : a, next = at && X.cells[at], n = wordsIn(next);
      if (n != null && next !== cells[a]) found.push({ key: `cell ${s.id}!${a}`, part: name(a), now: null, word: true, tell: false });
    }
  }
  return { found, after, shifted: follows || (S ? since(log, S.know).length > 0 : false) };
}

// After a write of the agent's: what differs from the cells before it is its doing, so it knows it.
export function knowCells(L, before, after, log, me) {
  const S = L.sheet = carried(L.sheet, log) || { run: after.run, seq: after.seq, know: after.seq, tabs: new Map() };
  S.me = me;
  const mine = before.run === after.run ? log.moves.filter((m) => m.seq > before.seq) : [];
  for (const [sid, cells] of Object.entries(after.cells)) {
    if (!S.tabs.has(sid)) S.tabs.set(sid, new Map());
    const map = S.tabs.get(sid), was = along(new Map(Object.entries(before.cells[sid] || {})), sid, mine), hidden = new Set();
    // Unseen words that went from their place by this write, maybe to another.
    for (const [a, c] of was) { const w = wordsIn(c); if (w != null && wordsIn(cells[a]) !== w && map.get(a)?.c !== w) hidden.add(w); }
    for (const [a, c] of Object.entries(cells)) {
      const o = was.get(a), w = wordsIn(c), f = lookOf(c), e = map.get(a);
      if (o === c || (wordsIn(o) === w && lookOf(o) === f)) continue;
      const next = e ? { ...e } : { c: wordsIn(o), f: lookOf(o), shown: false };
      if (wordsIn(o) !== w) Object.assign(next, { c: hidden.has(w) ? null : w, hidden: hidden.has(w), shown: true, unsure: false });
      if (lookOf(o) !== f) next.f = f;
      map.set(a, next);
    }
    for (const a of was.keys()) if (!cells[a]) map.delete(a);
  }
  let others = [];
  try { others = othersSince(log.moves, { seq: S.know, by: [me] }); } catch { others = null; }
  if (others && !others.length) S.know = after.seq;
}
