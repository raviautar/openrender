// OpenRender sheets: what many formulas ask of the same cells, worked out once and kept with those cells: where each value
// stands (a VLOOKUP, MATCH or COUNTIF down 40,000 rows went through the whole list 40,000 times), the totals so far
// (=SUM(B$2:B900)), those up to a date (SUMIFS) and the numbers in order (RANK, LARGE). The engine hands the cells out
// (X.kept) while it works out a change, and drops them with all that is kept here as soon as one of them changes.
//
// What comes out is to the last digit what going through the cells gives. So whatever isn't plain goes through them: a
// range of a few cells, a table read along its rows, amounts whose sum in another order could round to another last digit
// (sumIn). test/sheet-kept.test.mjs holds the two ways against each other on random sheets.

import { E, Ref, Sum, isRef, isErr, toArr, scalar, nums, digits15, folded, numberOf, criterion, size, firstErr, lookupIn, halve, small, runOf, piecesOf, wild, toNum } from "./sheet-values.js";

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
  for (const all of [cells.places, cells.kinds, cells.sorted]) if (all) for (const [name, p] of all) if (p.n > n) all.delete(name);
  if (cells.order?.n > n) cells.order = null;
  if (cells.texts?.n > n) cells.texts = null;
  cells.groups = cells.lines = null;
  if (cells.rising?.n > n) { const p = cells.rising; p.n = n; p.top = Math.min(p.top, n); if (p.end >= n) p.end = Infinity; }
  if (cells.plain?.n > n) { const p = cells.plain; p.n = n; if (p.err >= n) p.err = Infinity; if (p.text >= n) p.text = Infinity; }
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
// The numbers of a column in order, and (rows) the row of each. null: go through the cells.
function sortedOf(k, X, rows = false) {
  const all = (k.cells.sorted ||= new Map());
  let p = all.get(k.n);
  if (!p) { if (all.size > 3) return null; all.set(k.n, (p = { n: k.n, list: null, rows: null })); }      // (a range that grows by the row is another one on each)
  if (!(rows ? p.rows : p.list)) {
    if (!later(p)) return null;
    const cells = k.cells.rows, at = [];
    for (let r = 0; r < k.n; r++) if (typeof cells[r][0] === "number") at.push(r);
    X.step(k.n + at.length * (rows ? 12 : 6));
    if (rows) { p.rows = Uint32Array.from(at).sort((a, b) => cells[a][0] - cells[b][0] || a - b); p.list = Float64Array.from(p.rows, (r) => cells[r][0]); } else p.list = Float64Array.from(at, (r) => cells[r][0]).sort();
  }
  return p;
}
// Where in a list in order a test that holds from one number on (or up to one) turns to `to`.
function turns(list, test, to) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (test(list[m]) === to) hi = m; else lo = m + 1; }
  return lo;
}
// The rows of a column where tests hold that ask for the numbers above or below one (a week of days: ">="&F1, "<"&F1+7),
// each {k: its cells, test, up}: of the column with the fewest {k, n, of: its tests, rows()}, or null. alone: only of a
// column with nothing but numbers.
function between(asks, X, alone = false) {
  const cols = new Map();
  for (const a of asks) {
    const p = sortedOf(a.k, X, true);
    if (!p || (alone && p.list.length < a.k.n)) continue;
    let g = cols.get(p);
    if (!g) cols.set(p, (g = { k: a.k, p, lo: 0, hi: p.list.length, of: [], rows: () => p.rows.slice(g.lo, g.hi).sort() }));
    if (a.up) g.lo = Math.max(g.lo, turns(p.list, a.test, true)); else g.hi = Math.min(g.hi, turns(p.list, a.test, false));
    g.of.push(a);
  }
  let best = null;
  for (const g of cols.values()) { g.n = Math.max(0, g.hi - g.lo); g.hi = g.lo + g.n; if (!best || g.n < best.n) best = g; }
  return best;
}
// The rows that meet some conditions by the numbers of one column in order, kept with that column: for a total up to a date,
// or a place in an order within a group. asks: every condition, {k, test, up: true for the numbers from one on, false for
// those up to one, else undefined, key: what it asks, rows, n: which rows can meet it, if that is known, and how many}.
// -> {g, lo, hi}: they are g.rows from lo to hi, or null: go through the cells. alone: only among numbers.
// AT: up to `few` rows are gone through, `held` are kept with a column; for rowsLike, `asked` patterns and a column of
// `long` letters before the threes are written down (a test has them small)
export const AT = { few: 64, held: 1e6, asked: 20, long: 5000 };
let ids = 0;
const nameOf = (cells) => (cells.id ||= ++ids);
const namesOf = (asks) => asks.map(({ k, key }) => `${nameOf(k.cells)} ${key.length} ${key}`).join();      // (by length: a text can have anything in it)
function grouped(asks, X, alone = false) {
  const { n } = asks[0].k;
  if (asks.some((a) => a.k.n !== n)) return null;
  for (const { k: { cells }, up } of asks) {
    if (up === undefined) continue;
    const on = (a) => a.k.cells === cells && a.up !== undefined, by = asks.filter((a) => !on(a)), own = cells.rows;
    const name = namesOf(by);
    let all = (cells.groups ||= { at: new Map(), held: 0 }), g = all.at.get(name);
    if (!g || g.n !== n || g.own !== own || by.some((a, i) => g.of[i] !== a.k.cells.rows)) {
      if (all.at.size > 4000) all = cells.groups = { at: new Map(), held: 0 };
      all.at.set(name, (g = { n, own, of: by.map((a) => a.k.cells.rows), rows: null, list: null, odd: false, sums: new Map() }));
    }
    if (!g.rows) {
      if (!later(g)) continue;
      const few = by.reduce((x, a) => (a.rows && (!x || a.n < x.n) ? a : x), null), some = few && few.rows(), m = some ? some.length : n, at = [];
      X.step(m * (1 + by.length));
      for (let i = 0; i < m; i++) {
        const r = some ? some[i] : i;
        if (!by.every((a) => a.test(a.k.cells.rows[r][0]))) continue;
        if (typeof own[r][0] === "number") at.push(r); else g.odd = true;
      }
      X.step(at.length * 12);
      g.rows = Uint32Array.from(at).sort((a, b) => own[a][0] - own[b][0] || a - b);
      g.list = Float64Array.from(g.rows, (r) => own[r][0]);
      if ((all.held += at.length) > AT.held) cells.groups = { at: new Map([[name, g]]), held: at.length };
    }
    if (alone && g.odd) continue;
    let lo = 0, hi = g.list.length;
    for (const a of asks) if (on(a)) { if (a.up) lo = Math.max(lo, turns(g.list, a.test, true)); else hi = Math.min(hi, turns(g.list, a.test, false)); }
    X.step(8);
    return { g, lo, hi: Math.max(lo, hi) };
  }
  return null;
}
// How far down a column its numbers go up, {top: the first of them}: there the numbers up to one are the rows down to one.
// null: not as far as the range goes.
function rising(k, X) {
  const p = (k.cells.rising ||= { n: 0, top: 0, end: Infinity }), { rows } = k.cells;
  if (p.end === Infinity && p.n < rows.length) X.step(rows.length - p.n);
  for (; p.n < rows.length && p.end === Infinity; p.n++) {
    const v = rows[p.n][0];
    if (typeof v !== "number") { if (p.top === p.n) p.top++; else p.end = p.n; } else if (p.n > p.top && v < rows[p.n - 1][0]) p.end = p.n;
  }
  return p.end >= k.n ? p : null;
}
// grouped, where the numbers go up as the rows go down (the dates of a ledger), or no condition asks for them: the rows
// stay in their order, so a range that is a row longer on each row goes on from the one above, and what is added up from
// the first one on is added up as ever.
function inRows(asks, X, alone = false) {
  const { n, cells } = asks[0].k, on = [], by = [];
  if (asks.some((a) => a.k.n !== n)) return null;
  for (const a of asks) { const p = a.up === undefined ? null : rising(a.k, X); if (p && !(alone && p.top)) on.push([a, p.top]); else by.push(a); }
  if (!on.length && asks.some((a) => a.up !== undefined)) return null;
  const name = namesOf(by);
  let all = (cells.lines ||= { at: new Map(), held: 0 }), g = all.at.get(name);
  if (!g || by.some((a, i) => g.of[i] !== a.k.cells.rows)) {
    if (all.at.size > 4000) all = cells.lines = { at: new Map(), held: 0 };
    all.at.set(name, (g = { down: true, n: 0, of: by.map((a) => a.k.cells.rows), rows: [], sums: new Map() }));
  }
  if (!g.n && !later(g)) return null;
  if (g.n < n) {
    const had = g.rows.length;
    X.step((n - g.n) * (1 + by.length));
    for (; g.n < n; g.n++) if (by.every((a) => a.test(a.k.cells.rows[g.n][0]))) g.rows.push(g.n);
    if ((all.held += g.rows.length - had) > AT.held) cells.lines = { at: new Map([[name, g]]), held: g.rows.length };
  }
  let from = 0, to = n;
  for (const [{ k, test, up }, top] of on) {
    let lo = top, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (test(k.cells.rows[m][0]) === up) hi = m; else lo = m + 1; }
    if (up) from = Math.max(from, lo); else { from = Math.max(from, top); to = Math.min(to, lo); }
  }
  X.step(8);
  const lo = before(g.rows, from);
  return { g, lo, hi: Math.max(lo, before(g.rows, to)) };
}
// What the numbers of a column come to in those rows, {n: how many, v}: to the last digit what adding them up row by row
// gives, or null when that isn't sure. Each way has the exact sum but for what its small part (Sum) rounds away, less than
// 2^-106 of all that was added for each two of the numbers; when no double's edge is that near, both round to the same.
const BITS = new DataView(new ArrayBuffer(8));
function sumIn({ g, lo, hi }, k, X) {
  const { rows } = k.cells;
  let t = g.sums.get(nameOf(k.cells));
  if (t?.own !== rows) g.sums.set(nameOf(k.cells), (t = { own: rows, sum: new Sum(), s: [0], c: [0], size: [0], count: [0], whole: true, bad: Infinity }));
  if (t.s.length <= hi) X.step((hi - t.s.length) * 3);
  for (let i = t.s.length - 1; i < hi; i++) {
    const v = rows[g.rows[i]][0], is = typeof v === "number";
    if (is) { t.sum.add(v); if (!Number.isInteger(v)) t.whole = false; } else if (t.bad > i && isErr(v)) t.bad = i;
    t.s.push(t.sum.s); t.c.push(t.sum.c); t.size.push(t.size[i] + (is ? Math.abs(v) : 0)); t.count.push(t.count[i] + (is ? 1 : 0));
  }
  if (t.bad < hi) return null;
  const n = t.count[hi] - t.count[lo], size = t.size[hi], a = t.s[hi], b = -t.s[lo], s = a + b;
  if (!n) return { n, v: 0 };
  if (g.down && !t.count[lo]) return { n, v: Sum.from(a, t.c[hi]).v };
  if (t.whole && size < 2 ** 53) return { n, v: s };
  const c = t.c[hi] - t.c[lo] + (Math.abs(a) >= Math.abs(b) ? a - s + b : b - s + a), v = s + c, left = Math.abs(s) >= Math.abs(c) ? s - v + c : c - v + s;
  BITS.setFloat64(0, v);
  const top = BITS.getUint32(0), e = (top >>> 20) & 2047, edge = 2 ** (e - 1023 - (top & 0xfffff || BITS.getUint32(4) ? 53 : 54));
  return e > 100 && e < 2047 && Math.abs(left) + 8 * hi * hi * 2 ** -106 * size < edge ? { n, v } : null;
}
// What a product comes to in those rows, p: {of: the cells it reads, key, at(row)}, added up as a formula does it: only from
// the first of them on, or in whole numbers. null: add it up.
function productIn({ g, lo, hi }, p, X) {
  let t = g.sums.get(p.key);
  if (!t || t.own.some((rows, i) => rows !== p.of[i].rows)) {
    if (g.sums.size > 40) g.sums.clear();
    g.sums.set(p.key, (t = { own: p.of.map((x) => x.rows), s: [0], size: [0], whole: true, asked: 0 }));
  }
  if (t.s.length < 2 && !later(t)) return null;
  if (t.s.length <= hi) X.step((hi - t.s.length) * 2 * p.of.length);
  for (let i = t.s.length - 1; i < hi; i++) { const v = p.at(g.rows[i]); if (!Number.isInteger(v)) t.whole = false; t.s.push(t.s[i] + v); t.size.push(t.size[i] + Math.abs(v)); }
  const v = t.s[hi] - t.s[lo];
  return Number.isFinite(t.size[hi]) && (g.down && !lo ? true : t.whole && t.size[hi] < 2 ** 53) ? v + 0 : null;
}
// The row of the next smaller number (mode -1) or the next larger one (1) in a column in any order, for a number that
// isn't in it (rowOf gave -1): the first of equal ones, or the last. -1: there is none; undefined: go through the cells.
export function rowBeside(ref, value, mode, X, last = false) {
  if (typeof value !== "number" || ref.cols !== 1) return undefined;
  const k = keptOf(ref, X);
  if (!k) return undefined;
  const p = sortedOf(k, X);
  if (!p) return undefined;
  let lo = 0, hi = p.list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (mode < 0 ? p.list[m] < value : p.list[m] <= value) lo = m + 1; else hi = m; }
  const found = p.list[mode < 0 ? lo - 1 : lo];
  X.step(8);
  return found === undefined ? -1 : rowOf(ref, 0, found, X, last);
}

// The texts of a column one after the other, in small letters, each between two \0: a word is found in all of them in one
// go. {all, rows: the row of each, at: where each starts}. null: go through the cells.
function textsOf(k, X) {
  const p = (k.cells.texts ||= { all: "\0", rows: [], at: [], n: 0 }), { rows } = k.cells;
  if (p.odd || (!p.n && !later(p))) return null;
  if (p.n < rows.length) {
    const more = [];
    let end = p.all.length;
    X.step((rows.length - p.n) * 4);
    for (; p.n < rows.length; p.n++) {
      const v = rows[p.n][0];
      if (typeof v !== "string") continue;
      if (v.includes("\0")) { p.odd = true; return null; }
      p.rows.push(p.n); p.at.push(end); end += v.length + 1;
      more.push(small(v), "\0");
    }
    p.all += more.join("");
  }
  X.step(8 + (p.threes ? 0 : p.all.length >> 8));
  return p;
}
// Every three letters in a row of those texts (\0 at both ends) and the texts that have them: {n: how many texts, from,
// list}, the ones of three letters at list[from[slot]]. Other letters can share a slot, so a text found by it is looked at.
const slotOf = (s, i) => (Math.imul(Math.imul(s.charCodeAt(i), 31) + s.charCodeAt(i + 1), 1009) + s.charCodeAt(i + 2)) & 65535;
function threesOf(p, X) {
  // (going through them all is quicker for a few patterns; texts that came since are gone through until they are many)
  p.went = (p.went || 0) + 1;
  const n = p.at.length, had = p.threes;
  if (had && n - had.n <= had.n / 8) return had;
  if (p.went <= AT.asked || p.all.length < AT.long) return null;
  X.step(p.all.length >> 1);
  const { all, at } = p, from = new Uint32Array(65537), end = (t) => (t + 1 < n ? at[t + 1] : all.length) - 2;
  for (let t = 0; t < n; t++) for (let i = at[t] - 1; i < end(t); i++) from[slotOf(all, i) + 1]++;
  for (let k = 0; k < 65536; k++) from[k + 1] += from[k];
  const list = new Uint32Array(from[65536]), next = from.slice(0, 65536);
  for (let t = 0; t < n; t++) for (let i = at[t] - 1; i < end(t); i++) list[next[slotOf(all, i)]++] = t;
  p.went = 0;
  return (p.threes = { n, from, list });
}
// which of the texts stands at a place of them all
const textAt = (p, i) => before(p.at, i + 1) - 1;
// The rows of a column whose texts fit a pattern, as many as `most`, or undefined.
function rowsLike(k, pattern, X, most = Infinity) {
  // (what isn't one run of letters: its longest one is looked for, and each text that has it tried)
  const whole = runOf(pattern), runs = whole === null ? piecesOf(pattern) : [whole], run = runs.reduce((a, b) => (b.length > a.length ? b : a), ""), fits = whole === null ? wild(pattern).test : null, p = run.length > 1 || (whole !== null && run) ? textsOf(k, X) : null;
  if (!p) return undefined;
  const out = [], cells = k.cells.rows, threes = run.length > 2 ? threesOf(p, X) : null;
  let tried = 0, from = 0;
  if (threes) {      // the texts with the three letters in a row the fewest have
    let a = 0, b = Infinity;
    for (const x of runs) for (let i = 0; i + 2 < x.length; i++) { const at = slotOf(x, i); if (threes.from[at + 1] - threes.from[at] < b - a) { a = threes.from[at]; b = threes.from[at + 1]; } }
    for (let i = a, was = -1; i < b; i++) {
      const t = threes.list[i];
      if (t === was) continue;
      was = t;
      if (p.rows[t] >= k.n) break;
      tried++;
      if (fits ? !fits(cells[p.rows[t]][0]) : !p.all.slice(p.at[t] - 1, t + 1 < p.at.length ? p.at[t + 1] : p.all.length).includes(run)) continue;
      out.push(p.rows[t]);
      if (out.length >= most) { X.step(tried * 2); return out; }
    }
    if (threes.n >= p.at.length) { X.step(tried * 2); return out; }
    from = p.at[threes.n] - 1;
  }
  for (let i = p.all.indexOf(run, from); i >= 0;) {
    const t = textAt(p, i + (run[0] === "\0" ? 1 : 0));
    if (p.rows[t] >= k.n) break;
    tried++;
    if (!fits || fits(cells[p.rows[t]][0])) out.push(p.rows[t]);
    if (out.length >= most) break;
    if (t + 1 >= p.at.length) break;
    i = p.all.indexOf(run, p.at[t + 1] - 1);
  }
  X.step(tried * 2);
  return out;
}
// The first row (or the last) of a column whose text fits a pattern; -1: none, undefined: go through the cells.
export function rowLike(ref, pattern, X, last = false) {
  const k = keptOf(ref, X);
  if (!k || (last && ref.cols !== 1)) return undefined;
  const rows = rowsLike(k, pattern, X, last ? Infinity : 1);
  return rows && (rows.at(-1) ?? -1);
}

// Where a value stands in the first column of a range (along: in its row, when it has one row): lookupIn, by what is kept
// where that can be.
export function lookUp(range, value, mode, X, along = false) {
  const key = value ?? 0;
  const at = mode ? nearest(range, 0, key, mode, X) : Array.isArray(range) ? (/[*?~]/.test(key) ? undefined : rowJoined(range, key, X)) : typeof key === "string" && /[*?~]/.test(key) ? rowLike(range, key, X) : rowOf(range, 0, key, X);
  if (at !== undefined) { X.step(8); return at; }
  const t = toArr(range, X);
  return lookupIn(along && t.length < 2 ? t[0] || [] : t.map((r) => r[0]), key, mode);
}

// ---------- conditions

// What a condition asks, as a text no other one has; null: something else than a value.
const saidBy = (v) => (isErr(v) ? `e${v.error}` : v === null || typeof v !== "object" ? `${typeof v}${v}` : null);
// The rows under a condition that asks for one value (criterion's `one`): their lists by place, and whether each is one.
function asked(k, test, X) {
  if (test.like !== undefined) { const rows = rowsLike(k, test.like, X); return rows ? { lists: [rows, NONE], sure: true, n: rows.length } : null; }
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
// part(range, X), for what counts cells: what is read of each. all: {cells, take}: for a total, when it can be had without
// going through the rows, take(how many rows, how many numbers in cells there, their sum) in place of fn.
export function eachMatch(args, X, from, fn, part = null, all = null) {
  const gone = firstErr(...args.filter((_, i) => i < from || (i - from) % 2 === 0));
  if (gone) return gone;
  if ((args.length - from) % 2) return E.VALUE;      // a range without its condition: one left half written, or a comma too many
  const refs = [], tests = [], keys = [];
  for (let i = from; i < args.length; i += 2) {
    if (size(args[i]) !== size(args[0])) return E.VALUE;
    const is = scalar(args[i + 1], X);
    refs.push(part ? part(args[i], X) : args[i]); tests.push(criterion(is, X.locale)); keys.push(saidBy(is));
  }
  if (!refs.length) return E.VALUE;
  if (part && tests.every((t) => t(null))) args.forEach((x) => { if (isRef(x)) X.ends(x); });
  // by the condition the fewest rows meet, of those that ask for one value
  let best = null;
  const known = [];
  const narrow = refs.every((x) => isRef(x) && x.cols === 1);
  if (narrow) refs.forEach((x, i) => {
    const k = tests[i].one === undefined && tests[i].like === undefined ? null : keptOf(x, X), q = k && asked(k, tests[i], X);
    if (q) known[i] = { rows: () => rowsOf(k, tests[i], q), n: q.n };
    if (q && (!best || q.n < best.q.n)) best = { k, q, i };
  });
  // or by the numbers between two, where fewer stand there
  const sides = refs.flatMap((x, i) => { const { side } = tests[i], k = narrow && side ? keptOf(x, X) : null; return k ? [{ k, test: tests[i], up: side > 0, i }] : []; });
  const near = sides.length ? between(sides, X) : null, few = near && near.n < (best ? best.q.n : near.k.n / 2) ? near : null;
  const most = few ? few.n : best ? best.q.n : (all && narrow && keptOf(refs[0], X)?.n) || 0;
  if (all && most > AT.few) {
    const asks = refs.map((x, i) => ({ k: keptOf(x, X), test: tests[i], up: tests[i].side ? tests[i].side > 0 : undefined, key: keys[i], ...known[i] })), to = all.cells && keptOf(all.cells, X);
    const got = asks.every((a) => a.k && a.key !== null) && (!all.cells || (to && all.cells.cols === 1 && to.n >= asks[0].k.n)) ? inRows(asks, X) || grouped(asks, X) : null, sum = got && to && sumIn(got, to, X);
    if (got && (sum || !to)) { all.take(got.hi - got.lo, sum?.n, sum?.v); return undefined; }
  }
  if (best || few) {
    const by = few ? few.of.map((a) => a.i) : [best.i], rows = few ? few.rows() : rowsOf(best.k, tests[best.i], best.q), rest = tests.map((t, i) => [t, i]).filter(([, i]) => !by.includes(i)).map(([t, i]) => [t, cellsOf(refs[i], X)]);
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

// ---------- SUMPRODUCT of conditions and columns

// =SUMPRODUCT((A$2:A$9000=A2)*(C$2:C$9000="Paid")*B$2:B$9000) on every row: only the rows where a value asked for stands
// are gone through, as for SUMIFS; without such a condition every row, but no list is made of any step. What is in one:
// columns as long as each other, comparisons of one with a single value, and numbers, multiplied. Anything else, an error
// or a text to multiply is left to what works out any formula.
const PLANS = new WeakMap(), ASKS = new Set(["=", "<>", "<", ">", "<=", ">="]);
const single = (n) => ["num", "str", "bool"].includes(n.t) || (n.t === "ref" && n.sheetTo == null) || ((n.t === "neg" || n.t === "pct") && single(n.a)) || (n.t === "bin" && single(n.a) && single(n.b)) || (n.t === "fn" && n.name === "DATE" && n.args.every(single));
const column = (n) => n.t === "range" && n.sheetTo == null;
function planOf(n) {
  if (n.t === "bin" && n.op === "*") { const a = planOf(n.a), b = planOf(n.b); return a && b && { a, b }; }
  if (n.t === "neg" && n.a.t === "neg") { const a = planOf(n.a.a); return a && { ...a, plus: true }; }
  if (n.t === "bin" && ASKS.has(n.op)) return column(n.a) && single(n.b) ? { op: n.op, of: n.a, is: n.b } : column(n.b) && single(n.a) ? { op: n.op, of: n.b, is: n.a, turned: true } : null;
  return column(n) ? { of: n } : single(n) ? { is: n } : null;
}
// How far a column is without an error, and without a text.
function plainOf(k, X) {
  const p = (k.cells.plain ||= { n: 0, err: Infinity, text: Infinity }), { rows } = k.cells;
  if (p.n < rows.length) X.step(rows.length - p.n);
  for (; p.n < rows.length; p.n++) { const v = rows[p.n][0]; if (typeof v === "string") { if (p.text > p.n) p.text = p.n; } else if (p.err > p.n && isErr(v)) p.err = p.n; }
  return p;
}
// What the plans of some arguments ask of their columns: {n: their rows, tall: as the formula has them, made: what each
// argument gives in a row, count: how many rows are left by a condition for one value or for numbers above or below one,
// rows(): which (null: the first ones), parts: how many columns are read, alike: {n, one} when the rows that count are n and
// each gives what row `one` gives}. null: as any formula.
function readPlans(plans, valueOf, X) {
  let n = null, tall = null, parts = 0, best = null;
  const sides = [], asks = [], of = [];
  // at: what a part gives in a row where every condition holds, null: 1; key: that, as a text
  const named = (f, key, at) => Object.assign(f, { key, at });
  const column = (at) => {
    const ref = valueOf(at), k = isRef(ref) && ref.cols === 1 && (tall ??= ref.rows) === ref.rows ? keptOf(ref, X) : null;
    parts++;
    return k && (n ??= k.n) === k.n && plainOf(k, X).err >= n ? { ...k, ref } : null;
  };
  const one = (at) => { const v = valueOf(at); return isRef(v) ? (v.single ? X.cellOf(v) : E.VALUE) : Array.isArray(v) ? E.VALUE : v; };
  // what a part gives in a row, or null
  const make = (p, alone) => {
    if (p.a) { const a = make(p.a), b = a && make(p.b); return b && named((r) => a(r) * b(r), `(${a.key}*${b.key})`, a.at && b.at ? (r) => a.at(r) * b.at(r) : a.at || b.at); }
    if (p.op) {
      const k = column(p.of), v = k && one(p.is);
      if (!k || isErr(v)) return null;
      const { rows } = k.cells, holds = p.turned ? (x) => X.op(p.op, v, x) : (x) => X.op(p.op, x, v);
      if (holds(null)) X.ends(k.ref);      // (an empty cell can be what is asked for)
      const ask = { k, test: holds, key: `${p.op}${p.turned ? "<" : ""}${saidBy(v)}` };
      asks.push(ask);
      // (numbers this long are alike by their first 15 digits, which their places don't go by)
      if (p.op === "=" && v && !(typeof v === "number" && !(Math.abs(v) < 1e15))) {
        const at = placesOf(k, 0, "values", X), list = at && listed(at.at.get(keyOf(v))), count = list && before(list, n);
        if (list) { ask.rows = () => list.slice(0, count); ask.n = count; }
        if (list && (!best || count < best.count)) best = { list, count };
      } else if (p.op[0] !== "=" && p.op !== "<>") { ask.up = (p.op[0] === ">") !== !!p.turned; sides.push(ask); }
      return named((r) => (holds(rows[r][0]) ? 1 : 0), "1", null);
    }
    if (p.of) {
      const k = column(p.of);
      if (!k) return null;
      const { rows } = k.cells, own = alone && !p.plus, name = `${own ? "a" : "c"}${nameOf(k.cells)}`;
      of.push(k.cells);
      // (a column that is an argument by itself: what is no number in it is 0)
      const at = own ? (r) => { const v = rows[r][0]; return typeof v === "number" ? v : 0; } : plainOf(k, X).text < n ? null : (r) => { const v = rows[r][0]; return typeof v === "number" ? v : v == null ? 0 : toNum(v, X.locale); };
      return at && named(at, name, at);
    }
    const v = toNum(one(p.is), X.locale), at = () => v;
    return isErr(v) ? null : named(at, `n${v}`, at);
  };
  const made = [];
  for (const p of plans) { const f = make(p, true); if (!f) return null; made.push(f); }
  if (n === null) return null;
  // (a text or an empty cell is above or below a number too: only in a column of numbers alone)
  const near = sides.length ? between(sides, X, true) : null;
  const few = near && near.n < (best ? best.count : n / 2);
  return { n, tall, made, parts, asks, of, count: few ? near.n : best ? best.count : n, rows: () => (few ? near.rows() : best && best.list), alike: near && near.of.length === parts ? { n: near.n, one: near.p.rows[near.lo] } : null };
}
const plansOf = (node, args, plan) => { let p = PLANS.get(node); if (!p) PLANS.set(node, (p = args.map(plan))); return p.length && !p.includes(null) ? p : null; };
const long = (p) => (p.a ? long(p.a) || long(p.b) : !!p.of), asks = (p) => (p.a ? asks(p.a) && asks(p.b) : !!p.op);
// node: the function in the formula, valueOf(node): what a part of it gives. undefined: work it out as any other.
export function productOf(node, valueOf, X) {
  // (conditions alone, not multiplied, count as nothing; numbers alone are no list)
  const plans = plansOf(node, node.args, (a) => { const p = planOf(a); return p && long(p) && (p.a || p.plus || !p.op) ? p : null; }), q = plans && readPlans(plans, valueOf, X);
  if (!q) return undefined;
  const { made, count, alike } = q, give = (r) => { let p = 1; for (const f of made) p *= f(r); return p; };
  // how many rows are above a number, for a rank
  if (alike) { X.step(8); const p = alike.n ? give(alike.one) : 0; if (Number.isInteger(p) && Math.abs(p * alike.n) < 1e15) return p * alike.n; }
  // and how many of a group
  if (count > AT.few && q.asks.length) {
    const only = !q.of.length, got = inRows(q.asks, X, true) || (only && q.asks.some((a) => a.up !== undefined) ? grouped(q.asks, X, true) : null), m = got && got.hi - got.lo;
    if (m === 0) return 0;
    if (got && only) { const p = give(got.g.rows[got.lo]); if (Number.isInteger(p) && Math.abs(p * m) < 1e15) return p * m; }
    const all = got && !only ? productIn(got, { of: q.of, key: made.map((f) => f.key).join(), at: (r) => { let p = 1; for (const f of made) if (f.at) p *= f.at(r); return p; } }, X) : null;
    if (all !== null) return all;
  }
  X.step(8 + count * q.parts);
  const list = q.rows();
  let s = 0;
  for (let i = 0; i < count; i++) s += give(list ? list[i] : i);
  return s;
}
// The rows where conditions hold, {rows, q}: all of them, or the first (one: 1) or the last (-1) alone; from: a range that
// has to be as long. null: work it out as any other. num: they give 1 and 0, multiplied or with -- before them, else TRUE and FALSE.
function where(node, by, from, num, one, valueOf, X) {
  const plans = plansOf(node, [by], (a) => { const p = planOf(a); return p && asks(p) ? p : null; });
  if (!plans || (num !== null && num !== !!(plans[0].a || plans[0].plus)) || (from && !isRef(from))) return null;
  const q = readPlans(plans, valueOf, X);
  if (!q || (from && from.rows !== q.tall) || q.tall < 2) return null;
  const [holds] = q.made, list = q.rows(), rows = [];
  let tried = 0;
  while (tried < q.count) { const i = one < 0 ? q.count - 1 - tried : tried, r = list ? list[i] : i; tried++; if (holds(r)) { rows.push(r); if (one) break; } }
  X.step(8 + tried * q.parts);
  return { rows, q };
}
// ... with the cells of a range in them, as FILTER gives them
function cellsWhere(node, by, of, valueOf, X) {
  const from = valueOf(of), got = where(node, by, from, null, 0, valueOf, X), k = got && keptOf(from, X);
  if (!k || k.n !== got.q.n) return null;
  X.step(got.rows.length * from.cols);
  return got.rows.map((r) => k.cells.rows[r].slice());
}
const isNum = (n, v) => n?.t === "num" && n.v === v, plainValue = (n) => !n || n.t === "str" || n.t === "num";
// A lookup by conditions: =MATCH(1,(A$2:A$9000=E2)*(B$2:B$9000=F2),0), the same XLOOKUP, =LOOKUP(2,1/(A$2:A$9000=E2),C$2:C$9000)
// for the last one, or =FILTER(C$2:C$9000,A$2:A$9000=E2). undefined: work it out as any other.
export function whereOf(node, valueOf, X) {
  const { name, args } = node, [key, by, third, fourth] = args, n = args.length;
  if (name === "FILTER") {
    const rows = (n === 2 || n === 3) && plainValue(third) ? cellsWhere(node, by, key, valueOf, X) : null;
    return rows ? (rows.length ? rows : third ? valueOf(third) : E.NA) : undefined;
  }
  if (name === "LOOKUP") {
    const from = n === 3 && key.t === "num" && key.v >= 1 && by.t === "bin" && by.op === "/" && isNum(by.a, 1) ? valueOf(third) : null;
    const got = isRef(from) && from.cols === 1 ? where(node, by.b, from, null, -1, valueOf, X) : null;
    return !got ? undefined : got.rows.length ? X.cellOf(new Ref(from.sheet, from.r1 + got.rows[0], from.c1)) : E.NA;
  }
  const one = isNum(key, 1), first = (one || (key?.t === "bool" && key.v === true)) && (by?.t === "bin" || by?.t === "neg");
  if (!first || (name === "MATCH" ? n !== 3 || !isNum(third, 0) : n < 3 || n > 4)) return undefined;
  const from = name === "MATCH" ? null : valueOf(third), got = where(node, by, from, one, 1, valueOf, X);
  if (!got) return undefined;
  const [r] = got.rows;
  if (r === undefined) return (from && fourth && fourth.t !== "blank" ? valueOf(fourth) : null) ?? E.NA;
  return from ? X.uses(new Ref(from.sheet, from.r1 + r, from.c1, from.r1 + r, from.c2)) : r + 1;
}
// =SUM(IF(A$2:A$9000=E2,C$2:C$9000)): what SUM and its like get of the IF, without the FALSE for every other row. undefined: as any other.
export function ifOf(node, valueOf, X) {
  const [is] = node.args, rows = is.t === "fn" && node.args.length === 1 && is.args.length === 2 && is.args[1].t === "range" ? cellsWhere(is, is.args[0], is.args[1], valueOf, X) : null;
  return rows ? (rows.length ? rows : [[false]]) : undefined;
}

// Columns joined by &, as =MATCH(E2&F2,A$2:A$9000&B$2:B$9000,0) has them on every row, are joined once (the engine keeps
// them): the row a text stands in, the first or the last; -1: nowhere, undefined: go through them.
export const joined = new WeakMap();
export function rowJoined(list, value, X, last = false) {
  const j = Array.isArray(list) && typeof value === "string" ? joined.get(list) : null;
  if (!j) return undefined;
  const side = last ? "last" : "first";
  if (!j[side]) {
    if (!later(j)) return undefined;
    const at = (j[side] = new Map());
    X.step(list.length * 4);
    list.forEach(([v], r) => { if (typeof v === "string") { const key = folded(v); if (last || !at.has(key)) at.set(key, r); } });
  }
  X.step(8);
  return j[side].get(folded(value)) ?? -1;
}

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
