// OpenRender sheets: the common functions. Shared by the page and the server. The values they work with and the helpers
// they share are in sheet-values.js; sheet-fn-*.js holds the rest by family, and sheet-fns.js has all of them: the server
// and the tests import that one. The page's first look has these alone (sheet.js FNS brings the rest, before the first
// look of a sheet that asks for one of them).
//
// FUNCS[name] = {args, desc, fn(args, X)}; see sheet-values.js for what a function gets.

import { formatValue, toSerial, fromSerial, dayParts, roundTo, calendarOrder, isDateFormat, textDay, englishCode } from "./sheet-format.js";
import { F, def, Sum, sumOf, isErr, E, Ref, isRef, toArr, scalar, toNum, toStr, toBool, each, nums, eachNum, resized, least, most, many, lift, spread, firstErr, num1, asRead, finite, power, compareValues, wild, criterion, day, dateArgs, addMonths, lookupIn, longest } from "./sheet-values.js";
import { soFar, inOrder, lookUp, rowOf, rowLike, rowBeside, rowJoined, countOf, eachMatch, cellsOf } from "./sheet-kept.js";

export * from "./sheet-values.js";

// Math
// A range that many formulas ask about is gone through once (sheet-kept.js): soFar() and inOrder() below.
def("SUM", "value1, [value2, …]", "Adds numbers and the numbers in ranges.", (a, X) => {
  const had = soFar(a, "sum", X);
  if (had) return had.err || had.v;
  const s = new Sum();
  return eachNum(a, X, (n) => { s.add(n); }) || s.v;
});
// An argument left empty between commas is a 0 to these, as in Excel: =MAX(A1,) is the short way to write "not below zero".
const GAP = { gap: 0 };
def("AVERAGE", "value1, [value2, …]", "The mean of the numbers.", (a, X) => {
  const had = soFar(a, "sum", X), of = had && soFar(a, "count", X).v;
  if (had) return had.err || (of ? had.v / of : E.DIV0);
  const s = new Sum(); let k = 0;
  return eachNum(a, X, (n) => { s.add(n); k++; }) || (k ? s.v / k : E.DIV0);
}, GAP);
const extreme = (kind, better) => (a, X) => {
  const had = soFar(a, kind, X);
  if (had) return had.err || had.v || 0;
  let m = null;
  return eachNum(a, X, (n) => { if (m === null || better(n, m)) m = n; }) || m || 0;
};
def("MIN", "value1, [value2, …]", "The smallest number.", extreme("least", (n, m) => n < m), GAP);
def("MAX", "value1, [value2, …]", "The largest number.", extreme("most", (n, m) => n > m), GAP);
// Of a whole column the empty cells below the last row of its tab aren't counted, whatever other tabs the formula reads.
const ownPart = (a, X) => (isRef(a) ? X.own(a) : a);
const blanksIn = (a, X) => { if (isRef(a)) X.ends(a); return tally([ownPart(a, X)], X, (v) => v == null || v === ""); };
// How many values hold: in references and arrays by is, the others by own.
function tally(args, X, is, own = is) {
  let k = 0;
  for (const a of args) {
    if (isRef(a) || Array.isArray(a)) { for (const row of toArr(a, X)) for (let i = 0; i < row.length; i++) if (is(row[i])) k++; } else if (own(a)) k++;
  }
  return k;
}
def("COUNT", "value1, [value2, …]", "How many numbers there are.", (a, X) => soFar(a, "count", X)?.v ?? tally(a, X, (v) => typeof v === "number", (v) => v != null && !isErr(toNum(v))), GAP);
def("COUNTA", "value1, [value2, …]", "How many values are not empty.", (a, X) => soFar(a, "filled", X)?.v ?? tally(a, X, (v) => v != null), GAP);
def("COUNTBLANK", "range, [range2, …]", "How many cells in the range are empty.", (a, X) => a.find(isErr) || a.reduce((n, x) => n + blanksIn(x, X), 0), { keeps: true });
def("PRODUCT", "value1, [value2, …]", "Multiplies the numbers.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.length ? n.reduce((s, x) => s * x, 1) : 0; }, { keeps: true });
def("MEDIAN", "value1, [value2, …]", "The middle number.", (a, X) => { const n = inOrder(a, X); if (isErr(n)) return n; if (!n.length) return E.NUM; const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; }, GAP);
const kth = (at) => spread((i) => i === 1, (a, X) => { const n = inOrder([a[0]], X); if (isErr(n)) return n; const k = toNum(scalar(a[1], X)); return isErr(k) ? k : k >= 1 && k <= n.length ? n[at(Math.ceil(k), n.length)] : E.NUM; });
def("LARGE", "range, k", "The k-th largest number.", kth((k, n) => n - k));
def("SMALL", "range, k", "The k-th smallest number.", kth((k) => k - 1));
def("SUMPRODUCT", "array1, [array2, …]", "Multiplies the arrays item by item and adds the results.", (a, X) => {
  const arrs = a.map((x) => toArr(x, X));
  const R = arrs[0].length, C = arrs[0][0]?.length || 0;
  if (arrs.some((x) => x.length !== R || (x[0]?.length || 0) !== C)) return E.VALUE;
  let s = 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { let p = 1; for (const x of arrs) { const v = x[r][c]; if (isErr(v)) return v; p *= typeof v === "number" ? v : 0; } s += p; }
  return s;
});
def("ROUND", "value, [places]", "Rounds to a number of decimal places.", lift(([v, d]) => { const n = toNum(v), k = d == null ? 0 : toNum(d); return firstErr(n, k) || roundTo(n, Math.trunc(k), "half"); }, 2));
def("ROUNDUP", "value, [places]", "Rounds away from zero.", lift(([v, d]) => { const n = toNum(v), k = d == null ? 0 : toNum(d); return firstErr(n, k) || roundTo(n, Math.trunc(k), "up"); }, 2));
def("ROUNDDOWN", "value, [places]", "Rounds towards zero.", lift(([v, d]) => { const n = toNum(v), k = d == null ? 0 : toNum(d); return firstErr(n, k) || roundTo(n, Math.trunc(k), "down"); }, 2));
def("INT", "value", "Rounds down to a whole number.", num1((n) => Math.floor(asRead(n))));
def("ABS", "value", "The number without its sign.", num1((n) => Math.abs(n)));
def("SQRT", "value", "The square root.", num1((n) => (n < 0 ? E.NUM : Math.sqrt(n))));
def("MOD", "dividend, divisor", "The remainder after dividing.", lift(([a, b]) => { const x = toNum(a), y = toNum(b); if (firstErr(x, y)) return firstErr(x, y); if (y === 0) return E.DIV0; return x - y * Math.floor(x / y); }, 2));
def("POWER", "base, exponent", "A number raised to a power.", lift(([a, b]) => { const x = toNum(a), y = toNum(b); return firstErr(x, y) || power(x, y); }, 2));
def("EXP", "value", "e raised to a power.", num1((n) => finite(Math.exp(n))));
def("LN", "value", "The natural logarithm.", num1((n) => (n <= 0 ? E.NUM : Math.log(n))));
def("LOG10", "value", "The base-10 logarithm.", num1((n) => (n <= 0 ? E.NUM : Math.log10(n))));
def("PI", "", "The number π.", () => Math.PI);

// Conditional sums and counts
// Here and in the lookups a range that is an error itself (its tab or column deleted: =Gone!A:A is #REF!, or its name
// misspelt: #NAME?) is the answer, never 0 or "not found".
// The numbers in cells whose place meets the conditions, {n: how many, v: their sum}, or the first error among them.
function added(cells, args, X, from) {
  const s = cellsOf(cells, X), t = new Sum(), out = { n: 0, v: null };
  const wrong = eachMatch(args, X, from, (r, c) => { const v = s[r]?.[c]; if (isErr(v)) return v; if (typeof v === "number") { t.add(v); out.n++; } }, null, isRef(cells) ? { cells, take: (_, n, v) => { out.n = n; out.v = v; } } : null);
  out.v ??= t.v;
  return wrong || out;
}
const sumOnly = (x) => (isErr(x) ? x : x.v);
const KEEPS = { keeps: true };
def("SUMIF", "range, criterion, [sum_range]", "Adds the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  return firstErr(a[0], a[2]) || sumOnly(added(a[2] != null ? resized(a[2], a[0]) : a[0], a.slice(0, 2), X, 0));
}), KEEPS);
def("SUMIFS", "sum_range, range1, criterion1, [range2, criterion2, …]", "Adds the cells that meet every condition.", spread((i) => i > 0 && i % 2 === 0, (a, X) => {
  return sumOnly(added(a[0], a, X, 1));
}), KEEPS);
def("COUNTIF", "range, criterion", "Counts the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  if (isErr(a[0])) return a[0];
  const had = countOf(ownPart(a[0], X), criterion(scalar(a[1], X), X.locale), X);
  if (had !== undefined) return had;
  let k = 0;
  eachMatch(a.slice(0, 2), X, 0, () => { k++; }, ownPart);
  return k;
}), KEEPS);
def("COUNTIFS", "range1, criterion1, [range2, criterion2, …]", "Counts the cells that meet every condition.", spread((i) => i % 2 === 1, (a, X) => {
  let k = 0;
  return eachMatch(a, X, 0, () => { k++; }, ownPart, { take: (n) => { k = n; } }) || k;
}), KEEPS);
def("AVERAGEIF", "range, criterion, [average_range]", "The mean of the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  const gone = firstErr(a[0], a[2]), t = gone || added(a[2] != null ? resized(a[2], a[0]) : a[0], a.slice(0, 2), X, 0);
  return isErr(t) ? t : t.n ? t.v / t.n : E.DIV0;
}), KEEPS);

// Logic
// These work out only the branch they give, so a LAMBDA that calls itself comes to an end.
const choose = ([c, y, n]) => { const b = toBool(c); if (isErr(b)) return b; return b ? (y === undefined ? true : y) : (n === undefined ? false : n); };
const lazily = (name, args, desc, fn, opts) => def(name, args, desc, fn, { lazy: true, ...opts });
lazily("IF", "condition, value_if_true, [value_if_false]", "One value when the condition holds, another when not.", (a, X) => {
  const c = a[0].get();
  if (many(c)) return lift(choose, 3)([c, a[1].get(), a[2] ? a[2].get() : undefined], X);
  const b = toBool(scalar(c, X));
  return isErr(b) ? b : b ? a[1].get() : a[2] ? a[2].get() : false;
});
lazily("IFS", "condition1, value1, [condition2, value2, …]", "The value for the first condition that holds.", (a, X) => {
  for (let i = 0; i + 1 < a.length; i += 2) {
    const c = a[i].get();
    if (many(c)) { const rest = a.slice(i).map((x, k) => (k ? x.get() : c)); return lift((v) => { for (let k = 0; k < v.length; k += 2) { const b = toBool(v[k]); if (isErr(b)) return b; if (b) return v[k + 1]; } return E.NA; }, rest.length)(rest, X); }
    const b = toBool(scalar(c, X)); if (isErr(b)) return b; if (b) return a[i + 1].get();
  }
  return E.NA;
});
// without a second argument it's empty then, as in Google Sheets
const unless = (bad) => (a, X) => {
  const v = a[0].get();
  if (!a[1]) return many(v) ? lift(([x]) => (bad(x) ? null : x))([v], X) : bad(scalar(v, X)) ? null : v;
  return many(v) ? lift(([x, y]) => (bad(x) ? y ?? 0 : x), 2)([v, a[1].get()], X) : bad(scalar(v, X)) ? a[1].get() ?? 0 : v;
};
lazily("IFERROR", "value, [value_if_error]", "The value, or another (nothing when left out) when it is an error.", unless(isErr));
lazily("IFNA", "value, [value_if_na]", "The value, or another (nothing when left out) when it is #N/A.", unless((v) => v === E.NA));
const bools = (a, X) => { const out = []; for (const { v, ref } of each(a, X, null)) { if (isErr(v)) return v; if (ref && (v == null || typeof v === "string")) continue; const b = toBool(v); if (isErr(b)) return b; out.push(b); } return out; };
def("AND", "logical1, [logical2, …]", "TRUE when every condition is true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.every(Boolean) : E.VALUE; });
def("OR", "logical1, [logical2, …]", "TRUE when any condition is true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.some(Boolean) : E.VALUE; });
def("XOR", "logical1, [logical2, …]", "TRUE when an odd number of conditions are true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.filter(Boolean).length % 2 === 1 : E.VALUE; });
def("NOT", "logical", "TRUE when the condition is false, FALSE when it is true.", lift(([v]) => { const b = toBool(v); return isErr(b) ? b : !b; }));
def("TRUE", "", "The value TRUE.", () => true);
def("FALSE", "", "The value FALSE.", () => false);
lazily("CHOOSE", "index, choice1, [choice2, …]", "The choice at the index.", (a, X) => {
  const at = a[0].get();
  if (many(at)) return lift(([i, ...c]) => { const k = toNum(i); return isErr(k) ? k : k >= 1 && k < c.length + 1 ? c[Math.trunc(k) - 1] : E.VALUE; }, a.length)([at, ...a.slice(1).map((x) => x.get())], X);
  const i = toNum(scalar(at, X)); if (isErr(i)) return i;
  const k = Math.trunc(i); return k >= 1 && k < a.length ? a[k].get() : E.VALUE;
});

// Information
def("ISBLANK", "value", "TRUE when the cell is empty.", lift(([v]) => v == null));
def("ISNUMBER", "value", "TRUE for a number.", lift(([v]) => typeof v === "number"));
def("ISTEXT", "value", "TRUE for text.", lift(([v]) => typeof v === "string"));
def("ISERROR", "value", "TRUE for any error.", lift(([v]) => isErr(v)));
def("ISNA", "value", "TRUE for #N/A.", lift(([v]) => v === E.NA));
def("NA", "", "The error #N/A.", () => E.NA);
const count = (n, X) => { X.step(n * 4); return Array.from({ length: n }, (_, i) => i); };
def("ROWS", "range", "How many rows the range has.", (a, X) => (isErr(a[0]) ? a[0] : isRef(a[0]) ? a[0].rows : toArr(a[0], X).length));
def("COLUMNS", "range", "How many columns the range has.", (a, X) => (isErr(a[0]) ? a[0] : isRef(a[0]) ? a[0].cols : toArr(a[0], X)[0]?.length || 0));
// (A whole column or row counts as far as the sheet is filled.)
def("ROW", "[cell]", "The row number.", (a, X) => (!isRef(a[0]) ? X.here.r + 1 : a[0].rows === 1 ? a[0].r1 + 1 : count(X.size(a[0]).rows, X).map((r) => [a[0].r1 + r + 1])));
def("COLUMN", "[cell]", "The column number.", (a, X) => (!isRef(a[0]) ? X.here.c + 1 : a[0].cols === 1 ? a[0].c1 + 1 : [count(X.size(a[0]).cols, X).map((c) => a[0].c1 + c + 1)]));

// Lookups
def("VLOOKUP", "search_key, range, index, [is_sorted]", "Looks down the first column and gives the value in another column.", spread((i) => i === 0 || i === 2, (a, X) => {
  const key = scalar(a[0], X); if (firstErr(key, a[1])) return firstErr(key, a[1]);
  const t = cellsOf(a[1], X), idx = toNum(scalar(a[2], X)); if (isErr(idx)) return idx;
  const sorted = a[3] === undefined ? true : toBool(scalar(a[3], X));
  if (isErr(sorted)) return sorted;
  if (idx < 1) return E.VALUE;
  if (Math.trunc(idx) > (t[0]?.length || 0)) return E.REF;
  const i = lookUp(a[1], key, sorted ? 1 : 0, X);
  return i < 0 ? E.NA : t[i][Math.trunc(idx) - 1] ?? null;
}));
def("HLOOKUP", "search_key, range, index, [is_sorted]", "Looks along the first row and gives the value in another row.", spread((i) => i === 0 || i === 2, (a, X) => {
  const key = scalar(a[0], X); if (firstErr(key, a[1])) return firstErr(key, a[1]);
  const t = toArr(a[1], X), idx = toNum(scalar(a[2], X)); if (isErr(idx)) return idx;
  const sorted = a[3] === undefined ? true : toBool(scalar(a[3], X));
  if (isErr(sorted)) return sorted;
  if (idx < 1) return E.VALUE;
  if (Math.trunc(idx) > t.length) return E.REF;
  const i = lookupIn(t[0] || [], key, sorted ? 1 : 0);
  return i < 0 ? E.NA : t[Math.trunc(idx) - 1][i] ?? null;
}));
// A lookup goes along one row or column and gives from cells that lie just as long beside it: anything else is a slip in a
// range, and would give the figure of another row. A whole column next to a list worked out from one ends where that ends.
const sizeOf = (v, X) => { if (isRef(v)) return [v.rows, v.cols]; const t = toArr(v, X); return [t.length, t[0]?.length || 0]; };
const endless = (v) => isRef(v) && (v.rows > 200000 || v.cols > 2000);
function lookupFault(from, into, match, search, X) {
  const bad = firstErr(from, into, match, search); if (bad) return bad;
  const [R, C] = sizeOf(from, X), [r, c] = sizeOf(into, X);
  if ((R > 1 && C > 1) || ![-1, 0, 1, 2].includes(match) || ![-2, -1, 1, 2].includes(search)) return E.VALUE;
  if ((endless(from) && !isRef(into)) || (endless(into) && !isRef(from))) return null;
  return (R > 1 ? r === R : C > 1 ? c === C : r === 1 || c === 1) ? null : E.VALUE;
}
def("XLOOKUP", "search_key, lookup_range, result_range, [if_not_found], [match_mode], [search_mode]", "Finds a value and gives what sits beside it.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X); if (isErr(key)) return key;
  const mm = a[4] == null ? 0 : toNum(scalar(a[4], X)), sm = a[5] == null ? 1 : toNum(scalar(a[5], X));
  const fault = lookupFault(a[1], a[2], mm, sm, X); if (fault) return fault;
  // by the place kept for each value of a column, where it stands in one
  let row = !isRef(a[2]) ? undefined : mm !== 2 || typeof key !== "string" ? rowOf(a[1], 0, key, X, sm < 0) : isRef(a[1]) && a[1].cols === 1 && /[*?~]/.test(key) ? rowLike(a[1], key, X, sm < 0) : undefined;
  let none = row === -1 && mm !== 1 && mm !== -1;
  if (row === -1 && !none && isRef(a[1])) { row = rowBeside(a[1], key, mm, X, sm < 0); none = row === -1; }
  const to = row === undefined ? null : X.size(a[2]);
  if (none) { X.step(8); return a[3] != null ? a[3] : E.NA; }
  if (row >= 0 && to.rows > 1 && row < to.rows) {
    X.step(8);
    const at = new Ref(a[2].sheet, a[2].r1 + row, a[2].c1, a[2].r1 + row, a[2].c1 + to.cols - 1);
    return X.uses(at);
  }
  const beside = mm === 0 && Array.isArray(a[1]) && isRef(a[2]) && a[2].rows > 1 ? rowJoined(a[1], key, X, sm < 0) : undefined;
  if (beside === -1) return a[3] != null ? a[3] : E.NA;
  if (beside !== undefined && beside < a[2].rows) return X.uses(new Ref(a[2].sheet, a[2].r1 + beside, a[2].c1, a[2].r1 + beside, a[2].c2));
  const look = toArr(a[1], X), res = toArr(a[2], X);
  const vertical = look.length > 1 || (look[0]?.length || 0) === 1;
  const list = vertical ? look.map((r) => r[0]) : look[0];
  let i = -1;
  const order = sm < 0 ? [...list.keys()].reverse() : [...list.keys()];
  if (mm === 2 && typeof key === "string") { const re = wild(key); i = order.find((k) => typeof list[k] === "string" && re.test(list[k])) ?? -1; }
  else {
    i = order.find((k) => list[k] != null && compareValues(list[k], key) === 0 && typeof list[k] === typeof key) ?? -1;
    if (i < 0 && (mm === -1 || mm === 1)) {
      let best = -1;
      for (const k of order) {
        const v = list[k]; if (v == null || typeof v !== typeof key) continue;
        const c = compareValues(v, key);
        if (mm === -1 && c < 0 && (best < 0 || compareValues(v, list[best]) > 0)) best = k;
        if (mm === 1 && c > 0 && (best < 0 || compareValues(v, list[best]) < 0)) best = k;
      }
      i = best;
    }
  }
  if (i < 0) return a[3] != null ? a[3] : E.NA;
  if (vertical && (isRef(a[2]) ? a[2].rows : res.length) === 1 && list.length > 1) return E.VALUE;
  // cells of the sheet stay cells, so SUM(XLOOKUP(…):XLOOKUP(…)) adds up what is between them
  if (isRef(a[2]) && i < (vertical ? a[2].rows : a[2].cols)) { const g = a[2]; return X.uses(vertical ? new Ref(g.sheet, g.r1 + i, g.c1, g.r1 + i, g.c2) : new Ref(g.sheet, g.r1, g.c1 + i, g.r2, g.c1 + i)); }
  if (vertical) return !res[i] ? E.VALUE : res[i].length === 1 ? res[i][0] : [res[i]];
  return res.map((r) => [r[i] ?? null]).length === 1 ? res[0][i] ?? null : res.map((r) => [r[i] ?? null]);
}));
def("MATCH", "search_key, range, [type]", "The position of a value in a row or column.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X); if (firstErr(key, a[1])) return firstErr(key, a[1]);
  if (sizeOf(a[1], X).every((n) => n > 1)) return E.NA;
  const type = a[2] === undefined ? 1 : toNum(scalar(a[2], X)); if (isErr(type)) return type;
  const i = lookUp(a[1], key, type > 0 ? 1 : type < 0 ? -1 : 0, X, true);
  return i < 0 ? E.NA : i + 1;
}));
def("INDEX", "range, row, [column], [area]", "The value at a row and column of the range.", spread((i) => i === 1 || i === 2, (a, X) => {
  if (isErr(a[0])) return a[0];
  if (a[3] != null && toNum(scalar(a[3], X)) !== 1) return E.REF;       // there is one area
  const r = a[1] == null ? 0 : toNum(scalar(a[1], X)), c = a[2] == null ? 0 : toNum(scalar(a[2], X));
  if (firstErr(r, c)) return firstErr(r, c);
  if (isRef(a[0])) {
    const g = a[0];
    let row = Math.trunc(r), col = Math.trunc(c);
    if (g.rows === 1 && a[2] == null) { col = row; row = 1; }
    if (row < 0 || col < 0 || row > g.rows || col > g.cols) return E.REF;
    if (row === 0 && col === 0) return g;
    return X.uses(row === 0 ? new Ref(g.sheet, g.r1, g.c1 + col - 1, g.r2, g.c1 + col - 1) : col === 0 ? new Ref(g.sheet, g.r1 + row - 1, g.c1, g.r1 + row - 1, g.c2) : new Ref(g.sheet, g.r1 + row - 1, g.c1 + col - 1));
  }
  const t = toArr(a[0], X);
  let row = Math.trunc(r), col = Math.trunc(c);
  if (t.length === 1 && a[2] == null) { col = row; row = 1; }
  if (row < 0 || col < 0 || row > t.length || col > (t[0]?.length || 0)) return E.REF;
  const rows = row ? [t[row - 1]] : t;
  return row && col ? rows[0][col - 1] : col ? rows.map((x) => [x[col - 1]]) : rows;
}));

// Text
def("CONCAT", "value1, [value2, …]", "Joins values into one text.", (a, X) => { let s = ""; for (const { v } of each(a, X, null)) { if (isErr(v)) return v; s += toStr(v, X.locale); if (s.length > 32767) return E.VALUE; } return s; });
def("CONCATENATE", "value1, [value2, …]", "Joins values into one text.", (a, X) => F.CONCAT.fn(a, X));
def("TEXTJOIN", "delimiter, ignore_empty, value1, [value2, …]", "Joins values with the same text between each, like a comma.", (a, X) => {
  // several texts to put between go round: {", ","; "}
  const between = toArr(a[0], X).flat().map((v) => toStr(v, X.locale)), skip = toBool(scalar(a[1], X));
  if (firstErr(...between)) return firstErr(...between);
  const parts = [];
  for (const { v } of each(a.slice(2), X, null)) { if (isErr(v)) return v; const s = toStr(v, X.locale); if (skip && s === "") continue; parts.push(s); }
  const put = (k) => between[k % between.length] ?? "";
  return parts.reduce((n, s, k) => n + s.length + put(k).length, 0) > 40000 ? E.VALUE : longest(between.length > 1 ? parts.map((s, k) => (k ? put(k - 1) : "") + s).join("") : parts.join(put(0)));
});
def("LEFT", "text, [count]", "The first characters.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = n === undefined ? 1 : toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 ? E.VALUE : s.slice(0, k); }, 2));
def("RIGHT", "text, [count]", "The last characters.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = n === undefined ? 1 : toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 ? E.VALUE : s.slice(Math.max(0, s.length - Math.trunc(k))); }, 2));
def("MID", "text, start, count", "Characters from the middle.", lift(([t, st, n], X) => { const s = toStr(t, X.locale), a0 = toNum(st), k = toNum(n); if (firstErr(s, a0, k)) return firstErr(s, a0, k); return a0 < 1 || k < 0 ? E.VALUE : s.substr(a0 - 1, k); }, 3));
def("LEN", "text", "How many characters.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.length; }));
def("UPPER", "text", "In capitals.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toUpperCase(); }));
def("LOWER", "text", "In small letters.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toLowerCase(); }));
// O'Neil and D'Angelo, but It's: after an apostrophe a capital only where one letter stands before it
def("PROPER", "text", "Each word with a capital.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toLowerCase().replace(/(?<!\p{L}|\p{L}\p{L}['\u2019])\p{L}/gu, (m) => m.toUpperCase()); }));
def("TRIM", "text", "Without extra spaces.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.replace(/ +/g, " ").trim(); }));
def("SUBSTITUTE", "text, search_for, replace_with, [occurrence]", "Replaces text.", lift(([t, f, r, n], X) => {
  const s = toStr(t, X.locale), a0 = toStr(f, X.locale), b = toStr(r, X.locale);
  if (firstErr(s, a0, b)) return firstErr(s, a0, b);
  if (!a0) return s;
  if (n == null) {
    const parts = s.split(a0);
    return s.length + (parts.length - 1) * (b.length - a0.length) > 32767 ? E.VALUE : parts.join(b);
  }
  const k = toNum(n); if (isErr(k)) return k;
  if (k < 1) return E.VALUE;
  let idx = -1;
  for (let i = 1; i <= k; i++) { idx = s.indexOf(a0, idx + 1); if (idx < 0) return s; }
  return s.slice(0, idx) + b + s.slice(idx + a0.length);
}, 4));
def("FIND", "search_for, text, [start]", "Where text starts (case matters).", lift(([f, t, st], X) => { const a0 = toStr(f, X.locale), s = toStr(t, X.locale), k = st == null ? 1 : toNum(st); if (firstErr(a0, s, k)) return firstErr(a0, s, k); const i = s.indexOf(a0, k - 1); return i < 0 || k < 1 || k > s.length + 1 ? E.VALUE : i + 1; }, 3));
def("SEARCH", "search_for, text, [start]", "Where text starts (any case, * and ?).", lift(([f, t, st], X) => {
  const a0 = toStr(f, X.locale), s = toStr(t, X.locale), k = st == null ? 1 : Math.trunc(toNum(st)) || 0;
  if (firstErr(a0, s)) return firstErr(a0, s);
  if (k < 1 || k > s.length + 1) return E.VALUE;
  const i = wild(a0).find(s.slice(k - 1));
  return i < 0 ? E.VALUE : i + k;
}, 3));
def("TEXT", "value, format", "A number as text in a format.", lift(([v, f], X) => { const fs = toStr(f, X.locale); if (firstErr(v, fs)) return firstErr(v, fs); X.step(50 + fs.length); const n = typeof v === "string" ? toNum(v, X.locale) : v ?? 0; if (!fs && typeof n === "number") return ""; const code = englishCode(fs, X.locale, { point: !X.ownWords }), out = formatValue(isErr(n) ? v : n, code, X.locale, X.ownWords || code !== fs ? null : "en"); return out.error ? E.VALUE : out.text; }, 2));
def("VALUE", "text", "Text that reads as a number, as that number.", lift(([v], X) => (typeof v === "boolean" ? E.VALUE : toNum(v, X.locale))));
def("REPT", "text, times", "Text repeated.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 || s.length * k > 32767.5 ? E.VALUE : s.repeat(Math.trunc(k)); }, 2));
def("EXACT", "text1, text2", "TRUE when two texts are the same, case and all.", lift(([a, b], X) => { const s = toStr(a, X.locale), t = toStr(b, X.locale); return firstErr(s, t) || s === t; }, 2));

// Dates
def("TODAY", "", "Today's date.", (a, X) => Math.floor(X.now()), { volatile: true });
def("NOW", "", "The date and time now.", (a, X) => X.now(), { volatile: true });
def("DATE", "year, month, day", "A date from its parts.", lift(([y, m, d]) => {
  const Y = toNum(y), M = toNum(m), D = toNum(d);
  if (firstErr(Y, M, D)) return firstErr(Y, M, D);
  let yy = Math.trunc(Y); if (yy < 1900) yy += 1900;
  const t = Date.UTC(yy, Math.trunc(M) - 1, Math.trunc(D));
  const s = (t - Date.UTC(1899, 11, 30)) / 86400000;
  return day(s);
}, 3));
def("YEAR", "date", "The year of a date.", lift(([v], X) => { const t = dateArgs(v, X); return isErr(t) ? t : t.y; }));
def("MONTH", "date", "The month of a date, 1 to 12.", lift(([v], X) => { const t = dateArgs(v, X); return isErr(t) ? t : t.m; }));
def("DAY", "date", "The day of the month.", lift(([v], X) => { const t = dateArgs(v, X); return isErr(t) ? t : t.d; }));
def("WEEKDAY", "date, [type]", "The day of the week: 1 (Sunday) to 7 by default.", lift(([v, ty], X) => {
  const t = dateArgs(v, X); if (isErr(t)) return t;
  const k = ty == null ? 1 : toNum(ty); if (isErr(k)) return k;
  if (k === 1) return t.wd + 1;
  if (k === 2) return ((t.wd + 6) % 7) + 1;
  if (k === 3) return (t.wd + 6) % 7;
  if (k >= 11 && k <= 17) return ((t.wd + 17 - Math.trunc(k)) % 7) + 1;      // 11: the week starts on Monday, ... 17: on Sunday
  return E.NUM;
}, 2));
def("EDATE", "start_date, months", "The date that many months later, or earlier with a minus.", lift(([s, m], X) => { const a0 = toNum(s, X.locale), k = toNum(m); return firstErr(a0, k, day(a0)) || day(addMonths(a0, Math.trunc(k))); }, 2));
def("EOMONTH", "start_date, months", "The last day of the month that many months later. 0 is this month.", lift(([s, m], X) => {
  const a0 = toNum(s, X.locale), k = toNum(m); if (firstErr(a0, k, day(a0))) return firstErr(a0, k, day(a0));
  const t = dayParts(a0);
  const total = t.y * 12 + (t.m - 1) + Math.trunc(k);
  const y = Math.floor(total / 12), mo = total % 12 + 1;
  return day(toSerial(y, mo, new Date(Date.UTC(y, mo, 0)).getUTCDate()));
}, 2));
def("DATEDIF", "start_date, end_date, unit", "The time between two dates: \"Y\", \"M\", \"D\", \"MD\", \"YM\" or \"YD\".", lift(([s, e, u], X) => {
  let a0 = toNum(s, X.locale), b = toNum(e, X.locale); if (firstErr(a0, b, day(a0), day(b))) return firstErr(a0, b, day(a0), day(b));
  a0 = Math.floor(a0); b = Math.floor(b);
  if (b < a0) return E.NUM;
  const x = fromSerial(a0), y = fromSerial(b);
  const unit = String(u || "").toUpperCase();
  let months = (y.y - x.y) * 12 + (y.m - x.m);
  if (y.d < x.d) months--;
  if (unit === "D") return b - a0;
  if (unit === "M") return months;
  if (unit === "Y") return Math.floor(months / 12);
  if (unit === "YM") return months % 12;
  if (unit === "MD") return b - addMonths(a0, months);      // the days left after the whole months
  if (unit === "YD") { let start = toSerial(y.y, x.m, x.d); if (start > b) start = toSerial(y.y - 1, x.m, x.d); return b - start; }
  return E.NUM;
}, 3));

// Arrays that spill
def("SEQUENCE", "rows, [columns], [start], [step]", "A grid of numbers in order.", (a, X) => {
  const R = a[0] == null ? 1 : toNum(scalar(a[0], X)), C = a[1] == null ? 1 : toNum(scalar(a[1], X)), st = a[2] == null ? 1 : toNum(scalar(a[2], X)), sp = a[3] == null ? 1 : toNum(scalar(a[3], X));
  if (firstErr(R, C, st, sp)) return firstErr(R, C, st, sp);
  if (R < 1 || C < 1 || R * C > 1e6) return E.VALUE;
  X.step(R * (C * 20 + 4));
  const out = [];
  for (let r = 0; r < Math.trunc(R); r++) { const row = []; for (let c = 0; c < Math.trunc(C); c++) row.push(st + (r * Math.trunc(C) + c) * sp); out.push(row); }
  return out;
});
def("UNIQUE", "range, [by_column], [exactly_once]", "The rows without repeats.", (a, X) => {
  let t = toArr(a[0], X);
  const byCol = a[1] != null && toBool(scalar(a[1], X)) === true, once = a[2] != null && toBool(scalar(a[2], X)) === true;
  if (byCol) t = t[0].map((_, c) => t.map((r) => r[c]));
  const key = (row) => JSON.stringify(row.map((v) => (typeof v === "string" ? v.toLowerCase() : isErr(v) ? v.error : v)));
  X.step(t.length * (10 + (t[0]?.length || 0)));
  const count = new Map();
  for (const row of t) count.set(key(row), (count.get(key(row)) || 0) + 1);
  const seen = new Set(), out = [];
  for (const row of t) { const k = key(row); if (seen.has(k)) continue; seen.add(k); if (once && count.get(k) > 1) continue; out.push(row); }
  if (!out.length) return E.VALUE;
  return byCol ? out[0].map((_, r) => out.map((col) => col[r])) : out;
});
def("SORT", "range, [sort_column], [order], [by_column or sort_column2], [order2, …]", "The rows in order: order 1 or TRUE smallest first, -1 or FALSE largest first.", (a, X) => {
  let t = toArr(a[0], X);
  // Google Sheets has TRUE or FALSE for the order, more columns after it, and cells as long as the range for a column.
  // Excel has several columns and orders in arrays, and TRUE at the end to put columns in order.
  const plain = (v) => (v == null || many(v) ? null : scalar(v, X)), google = a.length > 4 || (typeof plain(a[2]) === "boolean" && typeof plain(a[3]) !== "boolean");
  const byCol = !google && a[3] != null && toBool(scalar(a[3], X)) === true;
  if (byCol) t = t[0].map((_, c) => t.map((r) => r[c]));
  const keys = [];
  for (let i = 1; i < (google ? Math.max(a.length, 2) : 2); i += 2) {
    const own = many(a[i]) && (google || isRef(a[i])) ? toArr(a[i], X) : null, beside = own && !byCol && own.length === t.length && t.length > 1 && own[0].length === 1;
    const cols = beside ? [own.map((r) => r[0])] : a[i] == null ? [1] : toArr(a[i], X).flat().map((v) => toNum(v));
    const dirs = a[i + 1] == null ? [1] : toArr(a[i + 1], X).flat().map((v) => (v == null ? 1 : toNum(v)));
    const bad = [...cols, ...dirs].find(isErr); if (bad) return bad;
    cols.forEach((k, n) => {
      const d = dirs.length === 1 ? dirs[0] : dirs[n] ?? 1, at = Math.trunc(k) - 1;
      keys.push({ of: beside ? k : at >= 0 && at < (t[0]?.length || 0) ? t.map((r) => r[at]) : null, dir: d > 0 ? 1 : -1 });
    });
  }
  if (keys.some((k) => !k.of)) return E.VALUE;
  X.step(t.length * 8 * keys.length);
  // empty cells go last either way
  const order = t.map((_, i) => i).sort((x, y) => {
    for (const { of, dir } of keys) {
      const p = of[x], q = of[y];
      const c = p == null || q == null ? (p == null) - (q == null) : dir * compareValues(p, q);
      if (c) return c;
    }
    return x - y;
  });
  t = order.map((i) => t[i].slice());
  return byCol ? t[0].map((_, r) => t.map((col) => col[r])) : t;
});
def("FILTER", "range, condition, [condition2, …], [if_empty]", "The rows where every condition holds.", (a, X) => {
  const t = toArr(a[0], X), cond = toArr(a[1], X);
  const wide = cond[0]?.length || 0, byRows = wide === 1 && cond.length === t.length;
  if (!byRows && !(cond.length === 1 && wide === (t[0]?.length || 0))) return E.VALUE;
  const line = (c) => (byRows ? c.map((r) => r[0]) : c[0]);
  const all = [line(cond)];
  let none;
  // Google Sheets takes more conditions, Excel what to give when nothing is left: one as long as the first that holds
  // no words is a condition
  for (let i = 2; i < a.length; i++) {
    const c = many(a[i]) || (typeof a[i] === "boolean" && cond.length === 1 && wide === 1) ? toArr(a[i], X) : null;
    if (c && c.length === cond.length && (c[0]?.length || 0) === wide && !line(c).some((v) => typeof v === "string")) all.push(line(c));
    else if (i === a.length - 1) none = a[i]; else return E.VALUE;
  }
  X.step(t.length * all.length);
  const keep = all[0].map((_, i) => { let yes = true; for (const c of all) { const b = toBool(c[i]); if (isErr(b)) return b; yes &&= b; } return yes; });
  const bad = keep.find(isErr); if (bad) return bad;
  const out = byRows ? t.filter((_, r) => keep[r]) : t.map((row) => row.filter((_, c) => keep[c]));
  if (!out[0]?.length) out.length = 0;
  if (!out.length) return none !== undefined ? none : E.NA;
  return out;
});

// ---------- PIVOT: a pivot table in one formula that spills, in the argument order Claude's sheets write:
//   =PIVOT(column field | empty, kind, range, kind, range, ...)
// kind: "rows" (a row field), a summary of a value field ("sum", "count", "counta", "countunique", "average", "min",
// "max", "percent"), "filter" (a field that only filters), "cols" (a column field, in place of the first argument).
// After a field, its options as pairs too: "order" "asc" | "desc" (a row or column field), "by" "week" | "month" |
// "quarter" | "year" (a row or column field of dates: one row or column per week, month, quarter or year), "sort" "asc" |
// "desc" (rows by this value), "heading" "text" (the header's words), and on a filter "keep" {values} or "match"
// "condition". Each range is one column of the data with its header in the first cell. The result: a header row, one row
// per value of the row fields, then a bold Total row under them (where Excel and Google Sheets have it); with a column
// field, the total column then one column per value of it.

export const PIVOT_VALUE_KINDS = ["sum", "count", "counta", "countunique", "average", "min", "max", "percent"];
const ADDS = new Set(["sum", "average", "min", "max", "percent"]);
const PIVOT_OPTS = ["order", "sort", "heading", "keep", "match", "by"];
export const PIVOT_GROUPS = ["week", "month", "quarter", "year"];
// a date's week (its Monday, shown "Week of Jan 5, 2026", so a week over New Year stays one week), month (its first
// day, shown "Jan 2026"), quarter ("2026 Q1") or year; anything else stays as it is
function grouped(f) {
  const by = f.group;
  f.data = f.data.map((v) => {
    // what isn't a date says so: no date at all, or a date kept as text
    if (v == null || v === "") return "(no date)";
    if (typeof v === "string") return `${v} (text)`;
    if (typeof v !== "number" || !Number.isFinite(v)) return v;
    const t = fromSerial(v);
    if (by === "week") { const day = Math.floor(v); return day - ((new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() + 6) % 7); }
    return by === "month" ? toSerial(t.y, t.m, 1) : by === "quarter" ? `${t.y} Q${Math.ceil(t.m / 3)}` : t.y;
  });
  f.fmtBy = by === "week" ? '"Week of "mmm d, yyyy' : by === "month" ? "mmm yyyy" : by === "year" ? "0" : null;
}
const PIVOT_LABEL = { sum: "Sum of", count: "Count of", counta: "Count of", countunique: "Distinct count of", average: "Average of", min: "Smallest of", max: "Largest of", percent: "% of total of" };
export const pivotLabel = (by, name) => `${PIVOT_LABEL[by] || "Sum of"} ${name}`;
const pkey = (v) => (v == null || v === "" ? "" : typeof v === "string" ? "s:" + v.toLowerCase() : isErr(v) ? "e:" + v.error : typeof v + ":" + v);

export function pivotCompute(a, X) {
  const fields = [];
  let col = null, last = null;
  const field = (kind, arg) => {
    if (!isRef(arg)) return E.VALUE;
    const t = X.read(arg);
    const f = { kind, ref: arg, head: t[0]?.[0] ?? null, data: t.slice(1).map((r) => r[0] ?? null) };
    // a column of dates: one typed as text among them ("28-03-2026") is that day, in its row and its month
    const fmt = (kind === "rows" || kind === "cols" || kind === "filter") && X.fmtAt?.(arg);
    if (fmt && isDateFormat(fmt)) { const dmy = /^\W*d/i.test(fmt) ? true : /^\W*m/i.test(fmt) ? false : null; f.data = f.data.map((v) => (typeof v === "string" ? textDay(v, X.locale, dmy) ?? v : v)); }
    return f;
  };
  if (a[0] != null) { col = field("cols", a[0]); if (isErr(col)) return col; last = col; }
  for (let i = 1; i < a.length; i += 2) {
    const kind = String(scalar(a[i], X) ?? "").trim().toLowerCase();
    const arg = a[i + 1];
    if (PIVOT_OPTS.includes(kind)) {
      if (!last) return E.VALUE;
      if (kind === "keep") last.keep = toArr(arg, X).flat();
      else if (kind === "by") { const v = String(scalar(arg, X) ?? "").trim().toLowerCase(); if ((last.kind !== "rows" && last.kind !== "cols") || !PIVOT_GROUPS.includes(v)) return E.VALUE; last.group = v; }
      else { const v = scalar(arg, X); last[kind] = v == null ? "" : isErr(v) ? v : String(v); }
      continue;
    }
    if (kind !== "rows" && kind !== "cols" && kind !== "filter" && !PIVOT_VALUE_KINDS.includes(kind)) return E.VALUE;
    const f = field(kind, arg);
    if (isErr(f)) return f;
    if (kind === "cols") { if (col) return E.VALUE; col = f; } else fields.push(f);
    last = f;
  }
  for (const f of [...fields, ...(col ? [col] : [])]) if (f.group) grouped(f);
  const rowsF = fields.filter((f) => f.kind === "rows"), filters = fields.filter((f) => f.kind === "filter");
  let valsF = fields.filter((f) => PIVOT_VALUE_KINDS.includes(f.kind));
  if (col && valsF.length > 1) valsF = valsF.slice(0, 1);
  const all = [...fields, ...(col ? [col] : [])];
  const n = Math.max(0, ...all.map((f) => f.data.length));
  X.step(n * (all.length + 1) * 10);
  const name = (f) => (f.heading ? f.heading : toStr(f.head, X.locale));
  // which rows count: not empty, and kept by every filter
  const tests = filters.map((f) => {
    if (f.keep) { const ks = new Set(f.keep.map(pkey)); return (v) => ks.has(pkey(v)); }
    if (f.match != null && f.match !== "") { const t = criterion(f.match, X.locale); return (v) => t(v); }
    return () => true;
  });
  const rowsIn = [];
  // a row of its source that adds up the others (Q1 subtotal, TOTAL) is not counted again
  const sums = X.totalsIn?.(all.map((f) => f.ref).filter(isRef)) || null;
  for (let i = 0; i < n; i++) {
    if (all.every((f) => f.data[i] == null || f.data[i] === "")) continue;
    if (sums?.has(i)) continue;
    if (filters.some((f, k) => !tests[k](f.data[i] ?? null))) continue;
    rowsIn.push(i);
  }
  // the distinct values of a field, in its order
  const distinct = (f, idx) => {
    const seen = new Map();
    for (const i of idx) { const v = f.data[i] ?? null; const k = pkey(v); if (!seen.has(k)) seen.set(k, v); }
    const blank = (v) => v == null || v === "";
    const named = [...seen.values()].filter((v) => !blank(v)), list = named.sort(calendarOrder(named, X.locale) || compareValues);
    if (String(f.order || "").toLowerCase() === "desc") list.reverse();
    return [...list, ...[...seen.values()].filter(blank)];
  };
  const agg = (f, idx, grand) => {
    if (!idx.length) return null;
    const vs = idx.map((i) => f.data[i] ?? null);
    const ns = vs.filter((v) => typeof v === "number");
    // an error among what is added up is the answer, as in a SUM of the same rows
    if (ADDS.has(f.kind)) { const bad = vs.find(isErr); if (bad) return bad; }
    switch (f.kind) {
      case "sum": return sumOf(ns);
      case "count": return ns.length;
      case "counta": return vs.filter((v) => v != null && v !== "").length;
      case "countunique": return new Set(vs.filter((v) => v != null && v !== "").map(pkey)).size;
      case "average": return ns.length ? sumOf(ns) / ns.length : null;
      case "min": return ns.length ? least(ns) : null;
      case "max": return ns.length ? most(ns) : null;
      case "percent": return isErr(grand) ? grand : grand ? sumOf(ns) / grand : null;
    }
    return null;
  };
  const grandOf = (f) => (f.kind === "percent" ? rowsIn.map((i) => f.data[i]).find(isErr) || sumOf(rowsIn.map((i) => f.data[i]).filter((v) => typeof v === "number")) : 0);
  const grands = valsF.map(grandOf);
  // groups: one per combination of the row fields' values
  const groups = new Map();
  for (const i of rowsIn) {
    const keys = rowsF.map((f) => f.data[i] ?? null);
    const k = keys.map(pkey).join("\u0001");
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { keys, idx: [] }));
    g.idx.push(i);
  }
  const orders = rowsF.map((f) => new Map(distinct(f, rowsIn).map((v, i) => [pkey(v), i])));
  for (const g of groups.values()) g.at = g.keys.map((v, j) => orders[j].get(pkey(v)));
  let list = [...groups.values()].sort((x, y) => {
    for (let j = 0; j < rowsF.length; j++) { const d = x.at[j] - y.at[j]; if (d) return d; }
    return 0;
  });
  const sorter = valsF.findIndex((f) => /^(asc|desc)$/i.test(String(f.sort || "")));
  if (sorter >= 0) {
    const f = valsF[sorter], down = String(f.sort).toLowerCase() === "desc";
    const val = new Map(list.map((g) => [g, agg(f, g.idx, grands[sorter])]));
    list = list.map((g, i) => [g, i]).sort((x, y) => {
      const a1 = val.get(x[0]), b1 = val.get(y[0]);
      if (isErr(a1) || isErr(b1)) return isErr(a1) && isErr(b1) ? x[1] - y[1] : isErr(a1) ? 1 : -1;
      if (a1 == null && b1 == null) return x[1] - y[1];
      if (a1 == null) return 1;
      if (b1 == null) return -1;
      return (down ? b1 - a1 : a1 - b1) || x[1] - y[1];
    }).map((x) => x[0]);
  }
  const lead = rowsF.length ? rowsF.map(name) : [""];
  const pad = (first) => [first, ...Array(lead.length - 1).fill(null)];
  const fmtOf = (f) => (f.fmtBy !== undefined ? f.fmtBy : X.fmtAt ? X.fmtAt(f.ref) : null);
  const valFmt = (f) => (f.kind === "percent" ? "0.00%" : ["count", "counta", "countunique"].includes(f.kind) ? null : fmtOf(f));
  const out = [];
  let colFmt, headFmt;
  if (col && valsF.length) {
    const v = valsF[0];
    const ckeys = distinct(col, rowsIn);
    const place = new Map(ckeys.map((ck, k) => [pkey(ck), k]));
    const byCol = (idx) => { const at = ckeys.map(() => []); for (const i of idx) at[place.get(pkey(col.data[i] ?? null))].push(i); return at; };
    X.step((list.length + 2) * (ckeys.length + lead.length) * 10);
    out.push([...lead, v.heading || pivotLabel(v.kind, toStr(v.head, X.locale)), ...ckeys.map((k) => (k == null ? "" : k))]);
    if (rowsF.length) for (const g of list) out.push([...g.keys, agg(v, g.idx, grands[0]), ...byCol(g.idx).map((idx) => agg(v, idx, grands[0]))]);
    out.push([...pad("Total"), agg(v, rowsIn, grands[0]), ...byCol(rowsIn).map((idx) => agg(v, idx, grands[0]))]);
    colFmt = [...rowsF.map(fmtOf), ...Array(ckeys.length + 1).fill(valFmt(v))];
    headFmt = [...lead.map(() => null), null, ...ckeys.map(() => fmtOf(col))];
  } else {
    out.push([...lead, ...valsF.map((f) => f.heading || pivotLabel(f.kind, toStr(f.head, X.locale)))]);
    if (rowsF.length) for (const g of list) out.push([...g.keys, ...valsF.map((f, k) => agg(f, g.idx, grands[k]))]);
    if (valsF.length || !rowsF.length) out.push([...pad("Total"), ...valsF.map((f, k) => agg(f, rowsIn, grands[k]))]);
    colFmt = [...(rowsF.length ? rowsF.map(fmtOf) : [null]), ...valsF.map(valFmt)];
    headFmt = colFmt.map(() => null);
  }
  for (const row of out) for (let c = 0; c < row.length; c++) if (row[c] === undefined) row[c] = null;
  out.meta = { pivot: true, bold: 1, total: valsF.length || !rowsF.length ? out.length - 1 : -1, colFmt, headFmt };
  return out;
}
def("PIVOT", "column_field, kind, range, [kind, range, …]", "A pivot table: row fields, values summed (or counted, averaged…) and filters, with a Total row.", (a, X) => pivotCompute(a, X));

export const FUNCS = F;
// sheet-fns.js says here that every function is in, before anything that imports it runs; then: what waits for that.
export const MORE = { in: false, then: [] };
const COMMON = new Set(Object.keys(F)), CALL = /([a-z_][\w.]*)\s*\(/gi;
// Whether a formula, or the text of some, calls anything but the functions above.
export const more = (f) => { CALL.lastIndex = 0; for (let m; (m = CALL.exec(f)); ) if (!COMMON.has(m[1].toUpperCase())) return true; return false; };
// The same of a book ({book, sheets}): its formulas, its names and its rules.
export function asksMore({ book, sheets }) {
  if (more(JSON.stringify(book.names || ""))) return true;
  for (const { cells, rows, cols, ...S } of Object.values(sheets)) {
    for (const a in cells) { const f = cells[a]?.f; if (f && more(f)) return true; }
    if (more(JSON.stringify(S))) return true;
  }
  return false;
}

// The functions there were before arguments were counted: a sheet may hold one with an argument too many or too few, and
// its answer stays. Not for SUMIF, COUNTIF, AVERAGEIF and DATE: what they gave for a second condition or a day left out was
// a plausible figure and a wrong one. (IRR and NETWORKDAYS: sheet-fns.js)
for (const name of "SUM AVERAGE MIN MAX COUNT COUNTA COUNTBLANK PRODUCT MEDIAN LARGE SMALL SUMPRODUCT ROUND ROUNDUP ROUNDDOWN INT ABS SQRT MOD POWER EXP LN LOG10 PI SUMIFS COUNTIFS IF IFS IFERROR IFNA AND OR XOR NOT TRUE FALSE CHOOSE ISBLANK ISNUMBER ISTEXT ISERROR ISNA NA ROWS COLUMNS ROW COLUMN VLOOKUP HLOOKUP XLOOKUP MATCH INDEX CONCAT CONCATENATE TEXTJOIN LEFT RIGHT MID LEN UPPER LOWER PROPER TRIM SUBSTITUTE FIND SEARCH TEXT VALUE REPT EXACT TODAY NOW YEAR MONTH DAY WEEKDAY EDATE EOMONTH DATEDIF SEQUENCE UNIQUE SORT FILTER PIVOT".split(" ")) F[name].loose = true;
