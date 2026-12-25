// OpenRender sheets: undo takes back what a batch of ops changed, and only that. Whatever an agent or another person
// did meanwhile stays, also in the same cell (their value under your bold), table or chart.
//
// applySheetOps (sheet-ops.js) makes the undo list from these ops; the page sends them like any other:
//   undo.sheet {sheet, was, now, at?}   was and now hold just the parts the batch changed: {cells: {A1: cell | null},
//                                       cols: {B: {w} | null}, rows, frozen, tables: {<id>: table | null}, charts, cf,
//                                       merges: {"A1:B2": true | null}, protectedRanges, groups, views, sources}. A part goes back to what it was
//                                       where the sheet still has what the batch left there; at says where in its list a
//                                       part that is put back goes
//   undo.book {was, now}                the same for the workbook: {sheets: {<id>: {name, hidden, protected}}, names,
//                                       locale, timeZone}
//   undo.shift {sheet, axis, at, count} inserted rows or columns go (count < 0; refused when they hold something now),
//                                       deleted ones come back
//   undo.move {sheet, axis, at, count, to}   moved rows or columns go back: the count ones at at, in front of the one at to
//   undo.sort {sheet, at | rows, c1, c2 | cols, order}  the sorted rows go back, with what is in them now: the one at at + i to at + order[i]; rows
//                                       and cols name them one by one where they no longer lie together
//   undo.added {sheet, sum, entry}      an added sheet goes; refused when it was worked in since (sum: sheetSum) or
//                                       renamed, hidden or protected (entry: how it was in the book). data: what it
//                                       holds, when it has formulas or charts; sum follows it. with: the tabs that came
//                                       with it and go with it; used: how many formulas elsewhere already asked for a
//                                       tab of its name: those keep their words
//   undo.deleted {sheet, entry, after, data}   a deleted sheet comes back
// Undoing one gives the ops that do it again, so redo is as careful.

import { dict, own } from "./own.js";

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

// cur with what changed from was to now taken back, field by field; a field someone changed since stays.
export function revert(cur, was, now) {
  if (same(was, now)) return cur;
  if (same(cur, now)) return clone(was);
  if (!isObj(cur) || !isObj(was) || !isObj(now)) return cur;
  const out = { ...cur };
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const v = revert(own(cur, k), own(was, k), own(now, k));
    if (v == null) delete out[k]; else out[k] = v;
  }
  return out;
}
// A cell: what it holds (a value or a formula) is one thing, its format and style are others.
function revertCell(cur, was, now) {
  if (same(cur, now)) return clone(was);
  const part = (c) => { const { v, f, ...rest } = c || {}; return { holds: v == null && f == null ? null : [v ?? null, f ?? null], ...rest }; };
  const a = part(cur), b = part(was), c = part(now);
  for (const x of [a, b, c]) if (!x.s) x.s = {};
  const { holds, s, ...rest } = revert(a, b, c);
  const out = { ...(holds?.[1] != null ? { f: holds[1] } : holds?.[0] != null ? { v: holds[0] } : {}), ...rest, ...(s && Object.keys(s).length ? { s } : {}) };
  return Object.keys(out).length ? out : null;
}

// ---------- what changed, as the two sides of an undo.sheet or undo.book

const LISTS = ["tables", "charts", "cf", "merges", "protectedRanges", "groups", "views", "sources"];
const keyOf = (x) => (typeof x === "string" ? x : String(x?.id ?? JSON.stringify(x)));
function listMap(list) {
  const m = new Map();
  (list || []).forEach((x, i) => { let k = keyOf(x); while (m.has(k)) k += "#"; m.set(k, { x: typeof x === "string" ? true : x, i }); });
  return m;
}
const filled = (o) => Object.keys(o).length > 0;

// cells: the addresses to compare; meta: the rest too.
export function diffSheet(was, now, { cells = [], meta = true } = {}) {
  const w = {}, n = {}, at = {};
  const put = (kind, k, a, b) => { (w[kind] ||= {})[k] = clone(a) ?? null; (n[kind] ||= {})[k] = clone(b) ?? null; };
  for (const a of cells) if (!same(was.cells[a], now.cells[a])) put("cells", a, was.cells[a], now.cells[a]);
  if (meta) {
    for (const kind of ["cols", "rows", "frozen"]) {
      const a = was[kind] || {}, b = now[kind] || {};
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) put(kind, k, a[k], b[k]);
    }
    for (const kind of LISTS) {
      const a = listMap(was[kind]), b = listMap(now[kind]);
      for (const k of new Set([...a.keys(), ...b.keys()])) {
        const x = a.get(k), y = b.get(k);
        if (same(x?.x, y?.x)) continue;
        put(kind, k, x?.x, y?.x);
        if (x && !y) (at[kind] ||= {})[k] = x.i;
      }
    }
  }
  return filled(w) ? { was: w, now: n, ...(filled(at) ? { at } : {}) } : null;
}
const bookParts = (b) => ({
  sheets: Object.fromEntries(b.sheets.map(({ id, ...s }) => [id, s])), names: dict({ ...b.names }), locale: b.locale ?? null, timeZone: b.timeZone ?? null, words: b.words ?? null,
});
export function diffBook(was, now) {
  const a = bookParts(was), b = bookParts(now), w = {}, n = {};
  for (const kind of ["sheets", "names"]) for (const k of new Set([...Object.keys(a[kind]), ...Object.keys(b[kind])])) {
    if (same(a[kind][k], b[kind][k]) || (kind === "sheets" && (!a.sheets[k] || !b.sheets[k]))) continue;
    (w[kind] ||= {})[k] = a[kind][k] ?? null; (n[kind] ||= {})[k] = b[kind][k] ?? null;
  }
  for (const k of ["locale", "timeZone", "words"]) if ((a[k] ?? null) !== (b[k] ?? null)) { w[k] = a[k] ?? null; n[k] = b[k] ?? null; }
  return filled(w) ? { was: w, now: n } : null;
}

// ---------- taking it back

// S gets the parts of op back. setCell(a, cell) and meta() are told before a change; fits(kind, value) says whether a
// part that was gone may come back (a merge over one made since may not). Returns whether anything changed.
export function undoSheet(S, op, { setCell, meta, fits = () => true }) {
  const was = op.was || {}, now = op.now || {};
  let any = false;
  const each = (kind, fn) => { for (const k of new Set([...Object.keys(was[kind] || {}), ...Object.keys(now[kind] || {})])) fn(k, own(was[kind], k) ?? null, own(now[kind], k) ?? null); };
  each("cells", (a, w, n) => {
    const cur = S.cells[a] ?? null, next = revertCell(cur, w, n);
    if (!same(cur, next)) { any = true; setCell(a, next); }
  });
  let told = false;
  const tell = () => { any = true; if (!told) { told = true; meta(); } };
  const copied = new Set();      // (once for all of them: the heights of 40,000 rows, copied for each, took 4 s)
  for (const kind of ["cols", "rows", "frozen"]) each(kind, (k, w, n) => {
    const cur = S[kind]?.[k] ?? null, next = kind === "frozen" ? revert(cur ?? 0, w ?? 0, n ?? 0) : revert(cur ?? {}, w ?? {}, n ?? {});
    if (same(cur ?? (kind === "frozen" ? 0 : {}), next)) return;
    tell();
    if (!copied.has(kind)) { copied.add(kind); S[kind] = { ...S[kind] }; }
    if ((isObj(next) && !filled(next)) || (k === "colsSet" && !next)) delete S[kind][k]; else S[kind][k] = next;
  });
  // What goes, goes first, then what only changes: a part that comes back may take the place either leaves.
  for (const kind of LISTS) for (const turn of ["goes", "changes", "comes"]) each(kind, (k, w, n) => {
    if (turn !== (w == null ? "goes" : n == null ? "comes" : "changes")) return;
    const map = listMap(S[kind]), cur = map.get(k);
    const next = revert(cur?.x ?? null, w, n);
    if (same(cur?.x ?? null, next)) return;
    if (next != null && !cur && !fits(kind, next === true ? k : next)) return;
    tell();
    const list = (S[kind] || []).slice();
    if (next == null) list.splice(cur.i, 1);
    else if (cur) list[cur.i] = next === true ? k : next;
    else list.splice(Math.min(op.at?.[kind]?.[k] ?? list.length, list.length), 0, next === true ? k : next);
    S[kind] = list;
  });
  return any;
}
export function undoBook(book, op, nameFree) {
  const was = op.was || {}, now = op.now || {};
  let any = false;
  const each = (kind, fn) => { for (const k of new Set([...Object.keys(was[kind] || {}), ...Object.keys(now[kind] || {})])) fn(k, own(was[kind], k) ?? null, own(now[kind], k) ?? null); };
  each("sheets", (id, w, n) => {
    const i = book.sheets.findIndex((s) => s.id === id);
    if (i < 0) return;
    const { id: _, ...cur } = book.sheets[i];
    const next = revert(cur, w, n);
    if (!next || same(cur, next) || (next.name !== cur.name && !nameFree(next.name, id))) return;
    any = true;
    book.sheets[i] = { id, ...next };
  });
  each("names", (k, w, n) => {
    const cur = own(book.names, k) ?? null, next = revert(cur, w, n);
    if (same(cur, next)) return;
    any = true;
    if (next == null) delete book.names[k]; else book.names[k] = next;
  });
  for (const k of ["locale", "timeZone", "words"]) if (k in was || k in now) {
    const next = revert(book[k] ?? null, was[k] ?? null, now[k] ?? null);
    if (next !== (book[k] ?? null)) { any = true; if (next == null && k === "words") delete book[k]; else book[k] = next; }
  }
  return any;
}

// ---------- a change known only by its two ends

// only: the ids of the tabs that can have changed, of those there before and after; all of them when not said.
export function undoBetween(before, after, only = null) {
  const out = [];
  const has = (m, id) => m.book.sheets.some((s) => s.id === id);
  for (const s of before.book.sheets) {
    if (!has(after, s.id) || (only && !only.includes(s.id))) continue;
    const B = before.sheets[s.id], A = after.sheets[s.id];
    const d = diffSheet(B, A, { cells: new Set([...Object.keys(B.cells), ...Object.keys(A.cells)]) });
    if (d) out.push({ op: "undo.sheet", sheet: s.id, ...d });
  }
  // Names let go of a sheet before it goes, and a sheet goes before another takes its name, while one is left to show.
  const d = diffBook(before.book, after.book);
  if (d) out.push({ op: "undo.book", ...d });
  const gone = before.book.sheets.map(({ id, ...entry }, i) => (has(after, id) ? null : { op: "undo.deleted", sheet: id, entry, at: i, after: before.book.sheets[i - 1]?.id ?? null, data: clone(before.sheets[id]) })).filter(Boolean);
  const added = after.book.sheets.filter((s) => !has(before, s.id)).map((s) => ({ op: "undo.added", sheet: s.id, sum: sheetSum(after.sheets[s.id]) }));
  out.push(...(before.book.sheets.some((s) => !s.hidden && has(after, s.id)) ? [...added, ...gone] : [...gone, ...added]));
  const order = (a, b) => a.book.sheets.filter((s) => has(b, s.id)).map((s) => s.id).join();
  if (order(before, after) !== order(after, before)) before.book.sheets.forEach(({ id }, i) => out.push({ op: "sheet.move", sheet: id, to: i, after: before.book.sheets[i - 1]?.id ?? null }));
  return out;
}
// A file that came into the workbook, as one step to take back: its tabs go together, the empty one they took the place of
// comes back under its own name, and a tab it filled is emptied where it holds what the file put there.
// used(ids): how many formulas elsewhere name each of its tabs (sheet-ops.js usedBy).
export function importUndo(before, after, only, used = () => new Map()) {
  const ops = undoBetween(before, after, only), added = ops.filter((o) => o.op === "undo.added"), ids = added.map((o) => o.sheet), n = added.length ? used(ids) : new Map();
  for (const o of added) {
    const { id, ...entry } = after.book.sheets.find((s) => s.id === o.sheet), S = after.sheets[id], cells = Object.values(S.cells);
    o.entry = entry;
    if (ids.length > 1) o.with = ids;
    if (n.get(id)) o.used = n.get(id);
    if ((S.charts?.length || cells.some((c) => c.f)) && cells.length < 200000) o.data = clone(S);      // as undoOf in sheet-ops.js
  }
  for (const o of ops.filter((x) => x.op === "undo.deleted")) {
    const name = o.entry.name, taken = (x) => after.book.sheets.some((s) => s.name.toLowerCase() === x.toLowerCase());
    if (!taken(name)) continue;
    let k = 2; while (taken(`${name} ${k}`)) k++;
    o.entry = { ...o.entry, name: `${name} ${k}` };
    ops.push({ op: "sheet.rename", sheet: o.sheet, name });
  }
  return ops;
}

// What a sheet holds, as a short text: two that differ give different ones.
export function sheetSum(S) {
  const bag = (o) => Object.keys(o || {}).sort().map((k) => [k, sorted(o[k])]).filter(([, v]) => v != null && !(isObj(v) && !filled(v)));
  const text = JSON.stringify([bag(S.cells), bag(S.cols), bag(S.rows), S.frozen?.rows || 0, S.frozen?.cols || 0, ...LISTS.map((k) => (S[k] || []).map(sorted))]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + text.length.toString(36);
}
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
