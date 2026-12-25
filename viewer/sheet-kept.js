// OpenRender sheets: what many formulas ask of the same cells, worked out once and kept with those cells: where each value
// stands (a VLOOKUP, MATCH or COUNTIF down 40,000 rows went through the whole list 40,000 times), the totals so far
// (=SUM(B$2:B900)) and the numbers in order (RANK, LARGE). The engine hands the cells out (X.kept) while it works out a
// change, and drops them with all that is kept here as soon as one of them changes.
//
// What comes out is to the last digit what going through the cells gives. So whatever isn't plain goes through them: a
// pattern with * or ?, a range of a few cells, a table read along its rows. test/sheet-kept.test.mjs holds the two ways
// against each other on random sheets.

import { E, Sum, isRef, isErr, toArr, scalar, nums, digits15, folded, numberOf, criterion, size, firstErr, lookupIn, halve } from "./sheet-values.js";

// The cells of a range many formulas read, {cells: {rows}, n}: the first n of the rows are its own. null: a small one.
function keptOf(ref, X) {
  const k = isRef(ref) ? X.kept?.(ref) : null;
  return k && k.n > 1 ? k : null;
}
// For one or two formulas going through the cells is quicker than writing down where everything stands.
const later = (list) => (list.asked = (list.asked || 0) + 1) > 2;

// The rows from n on changed: they go, with what goes by them.
export function forget(cells, n) {
  const had = cells.rows.length;
  if (n >= had) return;
  cells.text *= n / had;
  cells.rows = cells.rows.slice(0, n);
  cells.out = false;
  for (const all of [cells.places, cells.kinds]) if (all) for (const [name, p] of all) if (p.n > n) all.delete(name);
  if (cells.order?.n > n) cells.order = null;
  for (const [kind, t] of Object.entries(cells.soFar || {})) if (t.at.length > n) {
    t.at.length = n;
    // (a sum goes on from its two parts, not from what they come to)
    if (kind === "sum") { t.parts.length = n * 2; t.v = n ? Sum.from(t.parts[n * 2 - 2], t.parts[n * 2 - 1]) : null; }
    else t.v = n ? t.at[n - 1] : SO_FAR[kind][0];
    if (t.bad >= n) { t.err = null; t.bad = Infinity; }
  }
}

// ---------- where each value stands

// Values that are equal have one key: text in any case, numbers by the 15 digits they show (loose: the keys whose numbers
// differ after those, so each of them is looked at).
const keyOf = (v) => (typeof v === "number" ? digits15(v) : typeof v === "string" ? folded(v) : v);
// By key the row a value stands in, or its rows in order. as: "values", or "texts": the texts that read as a number, by
// that number. null: go through the cells.
function placesOf(k, c, as, X) {
  const all = (k.cells.places ||= new Map()), name = as + c;
  let p = all.get(name);
  if (!p) all.set(name, (p = { at: new Map(), loose: new Set(), n: 0 }));
  if (p.odd || (as === "values" && !p.n && !later(p))) return null;
  const { rows } = k.cells;
  if (p.n < rows.length) X.step((rows.length - p.n) * 4);
  for (; p.n < rows.length; p.n++) {
    let v = rows[p.n][c];
    if (v == null) continue;
    if (Number.isNaN(v)) { p.odd = true; return null; }
    if (as === "texts" && (typeof v !== "string" || (v = numberOf(v, X.locale)) == null)) continue;
    const key = keyOf(v), had = p.at.get(key);
    if (typeof v === "number" && key !== v) p.loose.add(key);
    if (had === undefined) p.at.set(key, p.n); else if (typeof had === "number") p.at.set(key, [had, p.n]); else had.push(p.n);
  }
  return p;
}
// How many rows of a list in order come before row n.
function before(list, n) {
  if (!list.length || list[list.length - 1] < n) return list.length;
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < n) lo = m + 1; else hi = m; }
  return lo;
}
const NONE = [];
const listed = (g) => (g === undefined ? NONE : typeof g === "number" ? [g] : g);
const sure = (p, value) => typeof value !== "number" || (keyOf(value) === value && !p.loose.has(value));

// The first row (or the last) of column c of a range where a value stands, as compareValues has it; -1 when it is nowhere,
// undefined when the cells have to be gone through.
export function rowOf(ref, c, value, X, last = false) {
  if (value == null || typeof value === "object" || Number.isNaN(value)) return undefined;
  const k = keptOf(ref, X), p = k && placesOf(k, c, "values", X);
  if (!p) return undefined;
  const g = p.at.get(keyOf(value));
  if (g === undefined) return -1;
  if (sure(p, value)) {
    if (typeof g === "number") return g < k.n ? g : -1;
    return last ? g[before(g, k.n) - 1] ?? -1 : g[0] < k.n ? g[0] : -1;
  }
  const rows = listed(g).filter((r) => r < k.n && k.cells.rows[r][c] === value);
  return (last ? rows.at(-1) : rows[0]) ?? -1;
}
// The same in a sorted column, as lookupIn has it: the last of the largest up to a value (mode 1), or of the smallest down to it (-1).
function nearest(ref, c, value, mode, X) {
  if (typeof value === "object") return undefined;
  const k = keptOf(ref, X);
  if (!k) return undefined;
  const all = (k.cells.kinds ||= new Map()), { rows } = k.cells;
  let p = all.get(c);
  if (!p) all.set(c, (p = { number: [], string: [], boolean: [], n: 0 }));
  if (!p.n && !later(p)) return undefined;
  if (p.n < rows.length) X.step((rows.length - p.n) * 2);
  for (; p.n < rows.length; p.n++) { const v = rows[p.n][c]; if (v != null) p[typeof v]?.push(p.n); }
  const at = p[typeof value];
  return halve(at, before(at, k.n), (r) => rows[r][c], value, mode);
}
// Where a value stands in the first column of a range (along: in its row, when it has one row): lookupIn, by what is kept
// where that can be.
export function lookUp(range, value, mode, X, along = false) {
  const key = value ?? 0;
  const at = mode ? nearest(range, 0, key, mode, X) : typeof key === "string" && /[*?~]/.test(key) ? undefined : rowOf(range, 0, key, X);
  if (at !== undefined) { X.step(8); return at; }
  const t = toArr(range, X);
  return lookupIn(along && t.length < 2 ? t[0] || [] : t.map((r) => r[0]), key, mode);
}

// ---------- conditions

// The rows under a condition that asks for one value (criterion's `one`): their lists by place, and whether each is one.
function asked(k, test, X) {
  const p = test.one === undefined ? null : placesOf(k, 0, "values", X);
  if (!p) return null;
  const key = keyOf(test.one), had = listed(p.at.get(key)), texts = typeof test.one === "number" ? listed(placesOf(k, 0, "texts", X).at.get(key)) : test.also === undefined ? NONE : listed(p.at.get(keyOf(test.also)));
  return { lists: [had, texts], sure: !texts.length && sure(p, test.one), n: before(had, k.n) + before(texts, k.n) };
}
function rowsOf(k, test, { lists, sure, n }) {
  const [had, texts] = lists.map((l) => (before(l, k.n) === l.length ? l : l.slice(0, before(l, k.n))));
  const rows = texts.length ? [...had, ...texts].sort((a, b) => a - b) : had;
  return sure || !n ? rows : rows.filter((r) => test(k.cells.rows[r][0]));
}
// How many cells of a column meet a condition, or undefined when they have to be gone through.
export function countOf(ref, test, X) {
  const k = isRef(ref) && ref.cols === 1 ? keptOf(ref, X) : null;
  if (!k) return undefined;
  if (test.side) {      // ">5": the numbers that do stand at one end of them all in order
    if (!k.cells.order && !later(k.cells)) return undefined;
    const { list } = ordered(k, X);
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (test(list[m]) === test.side > 0) hi = m; else lo = m + 1; }
    return test.side > 0 ? list.length - lo : lo;
  }
  const q = asked(k, test, X);
  if (!q) return undefined;
  X.step(8);
  return q.sure ? q.n : rowsOf(k, test, q).length;
}
// fn(row, column) for each cell where every condition holds, row by row, until it gives something, which is given back.
// args: ranges and conditions in turn from index from on, every range as large as args[0]. A range that is an error itself
// (its tab or column deleted: =Gone!A:A is #REF!, or its name misspelt: #NAME?) is the answer, never "none".
// part(range, X), for what counts cells: what is read of each.
export function eachMatch(args, X, from, fn, part = null) {
  const gone = firstErr(...args.filter((_, i) => i < from || (i - from) % 2 === 0));
  if (gone) return gone;
  if ((args.length - from) % 2) return E.VALUE;      // a range without its condition: one left half written, or a comma too many
  const refs = [], tests = [];
  for (let i = from; i < args.length; i += 2) {
    if (size(args[i]) !== size(args[0])) return E.VALUE;
    refs.push(part ? part(args[i], X) : args[i]); tests.push(criterion(scalar(args[i + 1], X), X.locale));
  }
  if (!refs.length) return E.VALUE;
  if (part && tests.every((t) => t(null))) args.forEach((x) => { if (isRef(x)) X.ends(x); });
  // by the condition the fewest rows meet, of those that ask for one value
  let best = null;
  if (refs.every((x) => isRef(x) && x.cols === 1)) refs.forEach((x, i) => {
    const k = tests[i].one === undefined ? null : keptOf(x, X), q = k && asked(k, tests[i], X);
    if (q && (!best || q.n < best.q.n)) best = { k, q, i };
  });
  if (best) {
    const rows = rowsOf(best.k, tests[best.i], best.q), rest = tests.map((t, i) => [t, i]).filter(([, i]) => i !== best.i).map(([t, i]) => [t, cellsOf(refs[i], X)]);
    X.step(8 + rows.length * refs.length);
    for (const r of rows) {
      if (!rest.every(([t, cells]) => t(cells[r]?.[0] ?? null))) continue;
      const out = fn(r, 0);
      if (out !== undefined) return out;
    }
    return undefined;
  }
  const lists = refs.map((x) => { const t = toArr(x, X); X.step(t.length * (t[0]?.length || 0)); return t; });
  const R = Math.max(...lists.map((t) => t.length)), C = lists[0][0]?.length || 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!tests.every((t, i) => t(lists[i][r]?.[c] ?? null))) continue;
    const out = fn(r, c);
    if (out !== undefined) return out;
  }
  return undefined;
}
// The rows of a range to look something up in: there may be more of them than it has.
export const cellsOf = (range, X) => keptOf(range, X)?.cells.rows ?? toArr(range, X);

// ---------- totals so far, and the numbers in order

const SO_FAR = {
  sum: [null, (s, v) => { s ||= new Sum(); if (typeof v === "number") s.add(v); return s; }, (s) => s?.v ?? 0],
  count: [0, (k, v) => (typeof v === "number" ? k + 1 : k)],
  filled: [0, (k, v) => (v != null ? k + 1 : k)],
  least: [null, (m, v) => (typeof v === "number" && (m === null || v < m) ? v : m)],
  most: [null, (m, v) => (typeof v === "number" && (m === null || v > m) ? v : m)],
};
// What the cells of a range come to, {v, err: the first error in them}, or undefined: the first rows of a longer one kept
// (=SUM(B$2:B900) under =SUM(B$2:B899)) have theirs by the row.
export function soFar(args, kind, X) {
  const k = args.length === 1 ? keptOf(args[0], X) : null;
  if (!k) return undefined;
  const all = (k.cells.soFar ||= {}), { rows } = k.cells, [from, add, say] = SO_FAR[kind], t = (all[kind] ||= { at: [], v: from, err: null, bad: Infinity });
  X.step(2 + rows.length - t.at.length);
  while (t.at.length < rows.length) {
    for (const v of rows[t.at.length]) { t.v = add(t.v, v); if (!t.err && isErr(v)) { t.err = v; t.bad = t.at.length; } }
    t.at.push(say ? say(t.v) : t.v);
    if (kind === "sum") (t.parts ||= []).push(t.v.s, t.v.c);
  }
  return { v: t.at[k.n - 1], err: t.bad < k.n ? t.err : null };
}
function ordered(k, X) {
  const had = k.cells.order;
  if (had?.n === k.n) { X.step(8); return had; }
  const list = [];
  let err = null;
  for (let r = 0; r < k.n; r++) for (const v of k.cells.rows[r]) { if (typeof v === "number") list.push(v); else if (!err && isErr(v)) err = v; }
  X.step(k.n + list.length * 6);
  return (k.cells.order = { n: k.n, list: Float64Array.from(list).sort(), err });
}
// The numbers of the arguments, the smallest first, or the first error in them. Who gets the list never writes in it.
export function inOrder(args, X) {
  const k = args.length === 1 ? keptOf(args[0], X) : null;
  if (k) { const o = ordered(k, X); return o.err || o.list; }
  const n = nums(args, X);
  if (isErr(n)) return n;
  X.step(n.length * 6);
  return Float64Array.from(n).sort();
}
