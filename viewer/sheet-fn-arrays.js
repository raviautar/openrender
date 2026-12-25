// OpenRender sheets: functions for lookups and arrays. See sheet-values.js for what a function gets.

import { def, E, Ref, isErr, isRef, many, toArr, scalar, toNum, toStr, toBool, nums, lift, spread, firstErr, compareValues, lookupIn, textOf, wild } from "./sheet-values.js";
import { rowOf, rowLike, rowBeside } from "./sheet-kept.js";
import { colName, sheetRef, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";

const MAX_CELLS = 1e6;
const wide = { wide: true };

// ---------- helpers

// an argument as a whole number; left out or left empty it is dflt
function int(v, X, dflt) {
  if (v == null) return dflt;
  const n = toNum(scalar(v, X), X.locale);
  return isErr(n) ? n : Math.trunc(n);
}
function flag(v, X, dflt) { return v == null ? dflt : toBool(scalar(v, X)); }
// The rows and columns an argument has (a whole column read gives only its used rows), and one of its cells.
const shape = (v, t) => (isRef(v) ? [v.rows, v.cols] : [t.length, t[0]?.length || 0]);
const cell = (t, r, c) => t[r]?.[c] ?? null;
// A new array of R rows and C columns, or #NUM! when it is too large and #CALC! when nothing is in it.
function build(X, R, C, at) {
  if (R < 1 || C < 1) return E.CALC;
  if (R * C > MAX_CELLS) return E.NUM;
  X.step(R * (C * 2 + 4));
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => at(r, c)));
}
const flip = (t, X) => build(X, t[0]?.length || 0, t.length, (r, c) => cell(t, c, r));
const padWith = (v, X) => (v == null ? E.NA : scalar(v, X));
// the values of a single row or column as a list, or null for a block
function line(v, X) {
  const t = toArr(v, X), [R, C] = shape(v, t);
  return C === 1 ? t.map((r) => r[0] ?? null) : R === 1 ? t[0] : null;
}
// ---------- cutting

// [first, count] of the rows or columns TAKE and DROP leave, of n
const taken = (n, k) => (k == null ? [0, n] : k >= 0 ? [0, Math.min(k, n)] : [Math.max(0, n + k), Math.min(-k, n)]);
const dropped = (n, k) => (k == null ? [0, n] : k >= 0 ? [k, n - k] : [0, n + k]);
const cut = (part) => (a, X) => {
  const k = int(a[1], X, null), j = int(a[2], X, null); if (firstErr(k, j)) return firstErr(k, j);
  const v = a[0], t = isRef(v) ? null : toArr(v, X), [R, C] = shape(v, t);
  if (!isRef(v) && !many(v) && isErr(v)) return v;
  const [r, rows] = part(R, k), [c, cols] = part(C, j);
  if (rows < 1 || cols < 1) return E.CALC;
  if (isRef(v)) return new Ref(v.sheet, v.r1 + r, v.c1 + c, v.r1 + r + rows - 1, v.c1 + c + cols - 1);
  return build(X, rows, cols, (i, l) => cell(t, r + i, c + l));
};
def("TAKE", "array, rows, [columns]", "The first rows or columns, or the last ones with a negative number.", cut(taken), wide);
def("DROP", "array, rows, [columns]", "Leaves out the first rows or columns, or the last ones with a negative number.", cut(dropped), wide);

// the numbers of the rows or columns asked for, from 0
function picks(args, X, n) {
  const out = [];
  for (const a of args) for (const row of toArr(a, X)) for (const v of row) {
    const k = toNum(v, X.locale); if (isErr(k)) return k;
    const i = Math.trunc(k);
    if (!i || Math.abs(i) > n) return E.VALUE;
    out.push(i > 0 ? i - 1 : n + i);
  }
  return out;
}
def("CHOOSEROWS", "array, row_num1, [row_num2, …]", "The rows asked for, in that order.", (a, X) => {
  const t = toArr(a[0], X), [R, C] = shape(a[0], t), at = picks(a.slice(1), X, R);
  return isErr(at) ? at : build(X, at.length, C, (r, c) => cell(t, at[r], c));
}, wide);
def("CHOOSECOLS", "array, col_num1, [col_num2, …]", "The columns asked for, in that order.", (a, X) => {
  const t = toArr(a[0], X), [, C] = shape(a[0], t), at = picks(a.slice(1), X, C);
  return isErr(at) ? at : build(X, t.length, at.length, (r, c) => cell(t, r, at[c]));
}, wide);
def("TRIMRANGE", "range, [trim_rows], [trim_cols]", "Leaves out the empty rows and columns around the data: 1 before it, 2 after it, 3 both, 0 neither.", (a, X) => {
  const t = toArr(a[0], X), how = [int(a[1], X, 3), int(a[2], X, 3)]; if (firstErr(...how)) return firstErr(...how);
  if (how.some((k) => k < 0 || k > 3)) return E.VALUE;
  const C = t[0]?.length || 0, rows = t.map((row) => row.some((v) => v != null)), cols = Array(C).fill(false);
  for (const row of t) for (let c = 0; c < C; c++) if (row[c] != null) cols[c] = true;
  const ends = (has, k) => { const x = has.indexOf(true), y = has.lastIndexOf(true); return x < 0 ? null : [k & 1 ? x : 0, k & 2 ? y : has.length - 1]; };
  const r = ends(rows, how[0]), c = ends(cols, how[1]);
  return r ? build(X, r[1] - r[0] + 1, c[1] - c[0] + 1, (i, j) => cell(t, r[0] + i, c[0] + j)) : E.CALC;
}, wide);
def("ARRAY_CONSTRAIN", "range, rows, columns", "The first rows and columns of a range.", (a, X) => {
  const R = int(a[1], X, 0), C = int(a[2], X, 0); if (firstErr(R, C)) return firstErr(R, C);
  return R < 0 || C < 0 ? E.NUM : cut(taken)([a[0], R, C], X);
}, wide);

// ---------- reshaping

def("TRANSPOSE", "array", "Rows become columns and columns become rows.", (a, X) => (many(a[0]) ? flip(toArr(a[0], X), X) : a[0]), wide);
def("EXPAND", "array, rows, [columns], [pad_with]", "The array made larger, filled with #N/A or a value of your own.", (a, X) => {
  const t = toArr(a[0], X), [R0, C0] = shape(a[0], t), R = int(a[1], X, R0), C = int(a[2], X, C0), pad = padWith(a[3], X);
  if (firstErr(R, C)) return firstErr(R, C);
  return R < R0 || C < C0 ? E.VALUE : build(X, R, C, (r, c) => (r < R0 && c < C0 ? cell(t, r, c) : pad));
}, wide);
def("VSTACK", "array1, [array2, …]", "Ranges under each other.", (a, X) => {
  const ts = a.map((v) => toArr(v, X)), rows = ts.reduce((n, t) => n + t.length, 0), C = ts.reduce((n, t) => Math.max(n, t[0]?.length || 0), 0);
  if (rows * C > MAX_CELLS) return E.NUM;
  const all = ts.flat();
  return build(X, rows, C, (r, c) => (c < all[r].length ? all[r][c] : E.NA));
}, wide);
def("HSTACK", "array1, [array2, …]", "Ranges beside each other.", (a, X) => {
  const ts = a.map((v) => toArr(v, X)), R = ts.reduce((n, t) => Math.max(n, t.length), 0), at = [];
  for (const t of ts) for (let c = 0; c < (t[0]?.length || 0); c++) at.push([t, c]);
  return build(X, R, at.length, (r, c) => { const [t, k] = at[c]; return r < t.length ? t[r][k] : E.NA; });
}, wide);
function unrolled(a, X) {
  const t = toArr(a[0], X), skip = int(a[1], X, 0), byCol = flag(a[2], X, false); if (firstErr(skip, byCol)) return firstErr(skip, byCol);
  if (skip < 0 || skip > 3) return E.VALUE;
  const all = byCol ? (t[0] || []).flatMap((_, c) => t.map((row) => row[c])) : t.flat();
  const out = skip ? all.filter((v) => !(skip & 1 && v == null) && !(skip & 2 && isErr(v))) : all;
  return out.length ? out : E.CALC;
}
def("TOCOL", "array, [ignore], [scan_by_column]", "All the values in one column. Ignore: 1 empty cells, 2 errors, 3 both.", (a, X) => { const v = unrolled(a, X); return isErr(v) ? v : build(X, v.length, 1, (r) => v[r]); }, wide);
def("TOROW", "array, [ignore], [scan_by_column]", "All the values in one row. Ignore: 1 empty cells, 2 errors, 3 both.", (a, X) => { const v = unrolled(a, X); return isErr(v) ? v : build(X, 1, v.length, (r, c) => v[c]); }, wide);
def("FLATTEN", "range1, [range2, …]", "All the values of the ranges in one column.", (a, X) => { const all = a.flatMap((v) => toArr(v, X).flat()); return build(X, all.length, 1, (r) => all[r]); }, wide);
const wrap = (turned) => (a, X) => {
  const v = line(a[0], X), n = int(a[1], X, 0), pad = padWith(a[2], X);
  if (isErr(n)) return n;
  if (!v) return E.VALUE;
  if (n < 1) return E.NUM;
  const len = Math.min(n, v.length), runs = Math.ceil(v.length / len), at = (run, i) => (run * len + i < v.length ? v[run * len + i] : pad);
  return turned ? build(X, len, runs, (r, c) => at(c, r)) : build(X, runs, len, at);
};
def("WRAPROWS", "vector, wrap_count, [pad_with]", "A row or column of values laid out in rows of so many.", wrap(false), wide);
def("WRAPCOLS", "vector, wrap_count, [pad_with]", "A row or column of values laid out in columns of so many.", wrap(true), wide);

// ---------- sorting

// The places of n items in order of their keys ([list, 1 or -1], the first one first); empty cells go last either way.
function order(n, keys, X) {
  X.step(n * Math.ceil(Math.log2(n + 1)));
  const cmp = (x, y) => {
    for (const [list, dir] of keys) {
      const p = list[x], q = list[y], k = p == null || q == null ? (p == null) - (q == null) : dir * compareValues(p, q);
      if (k) return k;
    }
    return 0;
  };
  return { at: Array.from({ length: n }, (_, i) => i).sort(cmp), cmp };
}
def("SORTBY", "array, by_array1, [sort_order1], [by_array2, sort_order2, …]", "The rows in the order of other ranges: 1 smallest first, -1 largest first.", (a, X) => {
  const t = toArr(a[0], X), R = t.length, C = t[0]?.length || 0, keys = [];
  let cols = null;      // whether the columns are sorted, not the rows
  for (let i = 1; i < a.length; i += 2) {
    const by = toArr(a[i], X), r = by.length, c = by[0]?.length || 0, dir = int(a[i + 1], X, 1); if (isErr(dir)) return dir;
    if (dir !== 1 && dir !== -1) return E.VALUE;
    const across = c === 1 && r === R ? false : r === 1 && c === C ? true : null;
    if (across == null || (cols != null && across !== cols)) return E.VALUE;
    cols = across;
    keys.push([across ? by[0] : by.map((x) => x[0]), dir]);
  }
  const { at } = order(cols ? C : R, keys, X);
  return cols ? build(X, R, C, (r, c) => t[r][at[c]]) : at.map((r) => t[r]);
}, wide);
def("SORTN", "range, [n], [display_ties_mode], [sort_column1, is_ascending1, …]", "The first n rows after sorting. Ties: 0 exactly n, 1 and those equal to the last, 2 without repeats, 3 with all repeats.", (a, X) => {
  const t = toArr(a[0], X), n = int(a[1], X, 1), ties = int(a[2], X, 0); if (firstErr(n, ties)) return firstErr(n, ties);
  if (n < 1 || ties < 0 || ties > 3) return E.VALUE;
  const C = t[0]?.length || 0, keys = [];
  for (let i = 3; i < a.length; i += 2) {
    const up = flag(a[i + 1], X, true); if (isErr(up)) return up;
    let list;
    if (many(a[i])) { const by = toArr(a[i], X); if (by.length !== t.length || by[0].length !== 1) return E.VALUE; list = by.map((r) => r[0]); }
    else { const k = int(a[i], X, 0); if (isErr(k)) return k; if (k < 1 || k > C) return E.VALUE; list = t.map((r) => r[k - 1]); }
    keys.push([list, up ? 1 : -1]);
  }
  if (!keys.length) for (let c = 0; c < C; c++) keys.push([t.map((r) => r[c]), 1]);
  const { at, cmp } = order(t.length, keys, X), out = [];
  let kinds = 0;
  for (let i = 0; i < at.length; i++) {
    const again = i > 0 && cmp(at[i - 1], at[i]) === 0;
    if (!again) kinds++;
    if (ties === 0 ? i >= n : ties === 1 ? i >= n && !again : kinds > n) break;
    if (ties !== 2 || !again) out.push(t[at[i]]);
  }
  return out;
}, wide);
def("COUNTUNIQUE", "value1, [value2, …]", "How many different values there are.", (a, X) => {
  const seen = new Set();
  for (const v of a) for (const row of toArr(v, X)) for (const x of row) if (x != null) seen.add(isErr(x) ? x : typeof x === "string" ? "s" + x.toLowerCase() : x);
  return seen.size;
}, wide);
def("PERCENTOF", "data_subset, data_all", "How much of a total a part of it is.", (a, X) => {
  const part = nums([a[0]], X), all = nums([a[1]], X); if (firstErr(part, all)) return firstErr(part, all);
  const sum = (n) => n.reduce((s, x) => s + x, 0), total = sum(all);
  return total ? sum(part) / total : E.DIV0;
}, { wide: true, shows: "percent" });

// ---------- lookups

def("LOOKUP", "lookup_value, lookup_vector, [result_vector]", "Finds a value in a sorted row or column, or the nearest smaller one, and gives what sits beside it.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X); if (firstErr(key, a[1], a[2])) return firstErr(key, a[1], a[2]);
  const t = toArr(a[1], X), [R, C] = shape(a[1], t), across = C > R;
  const i = lookupIn(across ? t[0] : t.map((r) => r[0]), key, 1);
  let out;
  if (a[2] === undefined) out = across ? t.at(-1) : t.map((r) => r.at(-1));
  else if (!(out = line(a[2], X))) return E.VALUE;
  return i < 0 || (!isRef(a[2]) && i >= out.length) ? E.NA : out[i] ?? null;
}));
def("XMATCH", "lookup_value, lookup_array, [match_mode], [search_mode]", "The position of a value in a row or column. Match: 0 exact, -1 or the next smaller, 1 or the next larger, 2 with * and ?.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X), mode = int(a[2], X, 0), search = int(a[3], X, 1); if (firstErr(key, a[1], mode, search)) return firstErr(key, a[1], mode, search);
  // by the place kept for each value of a column
  const kept = isRef(a[1]) && a[1].cols === 1 && Math.abs(search) === 1, like = mode === 2 && typeof key === "string" && /[*?~]/.test(key);
  let at = !kept ? undefined : like ? rowLike(a[1], key, X, search < 0) : Math.abs(mode) < 2 ? rowOf(a[1], 0, key, X, search < 0) : undefined;
  const near = at === -1 && Math.abs(mode) === 1;
  if (near) at = rowBeside(a[1], key, mode, X, search < 0);
  if (at !== undefined) { X.step(8); return at < 0 ? E.NA : at + 1; }
  const list = line(a[1], X);
  if (!list || ![-1, 0, 1, 2].includes(mode) || ![1, -1, 2, -2].includes(search) || (mode === 2 && Math.abs(search) === 2)) return E.VALUE;
  const n = list.length, alike = (v) => (key == null ? v == null : v != null && typeof v === typeof key);
  const is = mode === 2 && typeof key === "string" && /[*?~]/.test(key) ? wild(key).test : (v) => key == null || compareValues(v, key) === 0;
  if (Math.abs(search) === 2) {
    // sorted: the first place that is not before the key, in the order the list has (empty cells stand at the end)
    const dir = search / 2;
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] != null && dir * compareValues(list[mid], key) < 0) lo = mid + 1; else hi = mid; }
    if (lo < n && alike(list[lo]) && is(list[lo])) return lo + 1;
    const i = mode === 0 ? -1 : mode === dir ? lo : lo - 1;
    return i >= 0 && i < n && alike(list[i]) ? i + 1 : E.NA;
  }
  X.step(n / 4);
  let best = -1;
  for (let k = 0; k < n; k++) {
    const i = search < 0 ? n - 1 - k : k, v = list[i];
    if (!alike(v)) continue;
    if (is(v)) return i + 1;
    if ((mode === 1 || mode === -1) && mode * compareValues(v, key) > 0 && (best < 0 || mode * compareValues(v, list[best]) < 0)) best = i;
  }
  return best < 0 ? E.NA : best + 1;
}));

// ---------- references

def("ADDRESS", "row, column, [absolute], [a1], [sheet]", "A cell's address as text. Absolute: 1 both, 2 the row, 3 the column, 4 neither.", (a, X) => lift(([r, c, abs, a1, sheet], X) => {
  const R = int(r, X, 0), C = int(c, X, 0), k = int(abs, X, 0), letters = toBool(a1), s = toStr(sheet, X.locale);
  if (firstErr(R, C, k, letters, s)) return firstErr(R, C, k, letters, s);
  if (R < 1 || R > MAX_ROWS || C < 1 || C > MAX_COLS || k < 1 || k > 4) return E.VALUE;
  const row = k < 3, col = k % 2 === 1;      // what stays put when the formula is copied
  const cell = letters ? (col ? "$" : "") + colName(C - 1) + (row ? "$" : "") + R : `R${row ? R : `[${R}]`}C${col ? C : `[${C}]`}`;
  return a[4] === undefined ? cell : `${s && sheetRef(s)}!${cell}`;
}, 5)([a[0], a[1], a[2] ?? 1, a[3] ?? true, a[4] ?? null], X));
def("AREAS", "reference", "How many ranges a reference has.", (a) => (isErr(a[0]) ? a[0] : isRef(a[0]) ? 1 : a[0]?.areas || E.VALUE), wide);
def("HYPERLINK", "link, [name]", "A link, shown by its name.", (a, X) => {
  if (!a.some(many)) { const s = textOf(a[0], X); return isErr(s) ? s : a.length > 1 ? scalar(a[1], X) : s; }
  return lift(([link, name], X) => { const s = toStr(link, X.locale); return isErr(s) ? s : a.length > 1 ? name : s; }, 2)(a, X);
});
