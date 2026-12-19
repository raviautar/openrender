// OpenRender sheets: the values a formula works with and its functions. Shared by the page and the server.
//
// A value is a number, a string, a boolean, null (an empty cell), an error (FErr), a reference (Ref, a block of
// cells the engine reads) or a 2D array (rows of values; a formula that ends in one spills it into the cells around).
// FUNCS[name] = {args, desc, fn(args, X)}: args are evaluated (values, Refs or arrays); X is the engine's context:
//   X.read(ref) -> 2D array of the cells' values, X.cellOf(ref) -> one value, X.now() -> a serial, X.locale,
//   X.here {sheet, r, c}

import { formatValue, parseInput, toSerial, fromSerial, MAX_SERIAL, fullNumber, roundTo } from "./sheet-format.js";
import { calendarOrder } from "./sheet-format.js";
import { MAX_ROWS, MAX_COLS } from "./sheet-formula.js";

export class FErr { constructor(code) { this.error = code; } toString() { return this.error; } }
const ERRS = new Map();
export const err = (code) => { let e = ERRS.get(code); if (!e) ERRS.set(code, (e = new FErr(code))); return e; };
export const isErr = (v) => v instanceof FErr;
export const E = { DIV0: err("#DIV/0!"), REF: err("#REF!"), NAME: err("#NAME?"), VALUE: err("#VALUE!"), NA: err("#N/A"), NUM: err("#NUM!"), SPILL: err("#SPILL!"), CYCLE: err("#CYCLE!"), ERROR: err("#ERROR!"), NULL: err("#NULL!") };

export class Ref {
  constructor(sheet, r1, c1, r2 = r1, c2 = c1) { this.sheet = sheet; this.r1 = r1; this.c1 = c1; this.r2 = r2; this.c2 = c2; }
  get rows() { return this.r2 - this.r1 + 1; }
  get cols() { return this.c2 - this.c1 + 1; }
  get single() { return this.r1 === this.r2 && this.c1 === this.c2; }
}
export const isRef = (v) => v instanceof Ref;
const isArr = Array.isArray;

// ---------- coercion

export function toArr(v, X) {
  if (isRef(v)) return X.read(v);
  if (isArr(v)) return v;
  return [[v]];
}
export function scalar(v, X) {
  if (isRef(v)) return v.single ? X.cellOf(v) : X.read(v)[0]?.[0] ?? null;
  if (isArr(v)) return v[0]?.[0] ?? null;
  return v;
}
// The number a text reads as when it is typed in a cell (12.5, 1,200, 15%, $40, a date), or null.
function textNum(s, locale) {
  const v = /\d/.test(s) ? parseInput(s.trim(), locale).v : null;
  return typeof v === "number" ? v : null;
}
export function toNum(v, locale) {
  if (typeof v === "number") return v;
  if (v == null) return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isErr(v)) return v;
  if (typeof v === "string") {
    const n = textNum(v, locale);
    if (n != null) return n;
    return E.VALUE;
  }
  return E.VALUE;
}
export function toStr(v, locale) {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return fullNumber(v, locale);
  if (isErr(v)) return v;
  return String(v);
}
export function toBool(v) {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (v == null) return false;
  if (isErr(v)) return v;
  if (typeof v === "string") { const u = v.trim().toUpperCase(); if (u === "TRUE") return true; if (u === "FALSE") return false; }
  return E.VALUE;
}

// Every value of the arguments, flat: from references and arrays as they are; direct arguments as given.
function* each(args, X) {
  for (const a of args) {
    if (isRef(a) || isArr(a)) { for (const row of toArr(a, X)) for (const v of row) yield { v, ref: true }; }
    else yield { v: a, ref: false };
  }
}
// Numbers for SUM and the like: in references only numbers count; typed arguments are coerced.
function nums(args, X) {
  const out = [];
  for (const { v, ref } of each(args, X)) {
    if (isErr(v)) return v;
    if (ref) { if (typeof v === "number") out.push(v); continue; }
    if (v == null) continue;
    const n = toNum(v, X.locale);
    if (isErr(n)) return n;
    out.push(n);
  }
  return out;
}

// The smallest and the largest of a list of any length (a call takes only so many arguments, a range has more cells).
const least = (n) => n.reduce((a, b) => (b < a ? b : a));
const most = (n) => n.reduce((a, b) => (b > a ? b : a));

// What an array gives at row r and column c of a grid at least its size: its one row or column repeats, an empty cell
// is null, and past its end is #N/A.
export function pick(arr, r, c) {
  const row = arr[arr.length === 1 ? 0 : r], v = row?.[row.length === 1 ? 0 : c];
  return v === undefined ? E.NA : v;
}
const many = (a) => isArr(a) || (isRef(a) && !a.single);

// Map a function over arrays given where it takes one value: =LEN(A1:A3) gives three lengths.
function lift(fn, argc = 1) {
  return (args, X) => {
    const vals = args.map((a, i) => (i >= argc ? a : many(a) ? toArr(a, X) : scalar(a, X)));
    const arrs = vals.slice(0, argc).filter(isArr);
    if (!arrs.length) return fn(vals, X);
    const R = Math.max(...arrs.map((a) => a.length)), C = Math.max(...arrs.map((a) => a[0]?.length || 0));
    const out = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        const vs = vals.map((v, i) => (i < argc && isArr(v) ? pick(v, r, c) : v));
        row.push(fn(vs, X));
      }
      out.push(row);
    }
    return out;
  };
}
// The same for a function that takes ranges and one value side by side: an array where at(i) holds gives one result per
// item (=SUMIF(A:A,{"x","y"},B:B), =LARGE(A:A,{1,2,3})). The ranges are read once.
const spread = (at, fn) => (args, X) => {
  const lifted = args.map((a, i) => at(i) && many(a) && toArr(a, X)), arrs = lifted.filter(Boolean);
  if (!arrs.length) return fn(args, X);
  const reads = new Map();
  const once = Object.create(X, { read: { value: (ref) => { let v = reads.get(ref); if (!v) reads.set(ref, (v = X.read(ref))); return v; } } });
  const R = Math.max(...arrs.map((a) => a.length)), C = Math.max(...arrs.map((a) => a[0]?.length || 0));
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => scalar(fn(args.map((a, i) => (lifted[i] ? pick(lifted[i], r, c) : a)), once), X)));
};
const firstErr = (...v) => v.find(isErr);
const num1 = (fn) => lift(([a], X) => { const n = toNum(a, X.locale); return isErr(n) ? n : fn(n); });
const finite = (n) => (Number.isFinite(n) ? n : E.NUM);

// ---------- comparison, as spreadsheets order values: numbers < text < booleans; text ignores case

export function compareValues(a, b) {
  const rank = (v) => (v == null ? 0 : typeof v === "number" ? 1 : typeof v === "string" ? 2 : typeof v === "boolean" ? 3 : 4);
  if (a == null && typeof b === "number") a = 0;
  if (b == null && typeof a === "number") b = 0;
  if (a == null && typeof b === "string") a = "";
  if (b == null && typeof a === "string") b = "";
  if (a == null && typeof b === "boolean") a = false;
  if (b == null && typeof a === "boolean") b = false;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "string") { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  if (typeof a === "boolean") return (a ? 1 : 0) - (b ? 1 : 0);
  if (a == null) return 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------- criteria (SUMIF, COUNTIF): 5, ">=10", "<>done", "a*", "=x"

function wildRe(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "~" && /[*?~]/.test(s[i + 1] || "")) { i++; out += s[i] === "~" ? "~" : "\\" + s[i]; continue; }
    out += ch === "*" ? ".*" : ch === "?" ? "." : ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`, "is");
}
// A test for one cell. An equals condition on a number also takes text that reads as that number; "=" and "<>" alone ask
// whether the cell is empty, "" also takes empty text; an empty criterion cell is 0.
export function criterion(c, locale) {
  if (isErr(c)) return (v) => v === c;
  if (typeof c === "boolean") return (v) => v === c;
  if (typeof c !== "string") return equals(c ?? 0, locale);
  const [, op, rhs] = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(c);
  if (rhs === "") return op === "=" ? (v) => v == null : op === "<>" ? (v) => v != null : op ? () => false : (v) => v == null || v === "";
  const n = textNum(rhs, locale);
  const bool = /^(true|false)$/i.test(rhs), want = n ?? (bool ? rhs.toLowerCase() === "true" : rhs);
  if (op && op !== "=" && op !== "<>") return (v) => typeof v === typeof want && cmpOp(op, compareValues(v, want));
  const is = n != null ? equals(n, locale) : bool ? (v) => v === want : ERRS.has(rhs.toUpperCase()) ? (v) => v === err(rhs.toUpperCase()) : sameText(rhs);
  return op === "<>" ? (v) => !is(v) : is;
}
const equals = (n, locale) => (v) => v === n || (typeof v === "string" && textNum(v, locale) === n);
function sameText(s) {
  const re = /[*?~]/.test(s) ? wildRe(s) : null, low = s.toLowerCase();
  return (v) => typeof v === "string" && (re ? re.test(v) : v.toLowerCase() === low);
}
const cmpOp = (op, k) => (op === "<" ? k < 0 : op === ">" ? k > 0 : op === "<=" ? k <= 0 : op === ">=" ? k >= 0 : op === "=" ? k === 0 : k !== 0);

const size = (v) => (isRef(v) ? `${v.rows}x${v.cols}` : isArr(v) ? `${v.length}x${v[0]?.length || 0}` : "1x1");
function ifsCollect(args, X, from) {
  // pairs of (range, criterion) starting at index from; every range has the first one's size
  const pairs = [];
  for (let i = from; i + 1 < args.length; i += 2) {
    if (size(args[i]) !== size(args[0])) return E.VALUE;
    pairs.push([toArr(args[i], X), criterion(scalar(args[i + 1], X), X.locale)]);
  }
  return pairs;
}
function matchAll(pairs, r, c) { return pairs.every(([arr, test]) => test(arr[r]?.[c] ?? null)); }

// ---------- dates

// a day the sheet has (0 to the end of the year 9999), or #NUM!
const day = (n) => (n >= 0 && n < MAX_SERIAL ? n : E.NUM);
function dateArgs(v, X) { const n = toNum(v, X.locale); if (isErr(n)) return n; return isErr(day(n)) ? E.NUM : fromSerial(n); }
function addMonths(serial, months) {
  const t = fromSerial(serial);
  const total = t.y * 12 + (t.m - 1) + months;
  const y = Math.floor(total / 12), m = total % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return toSerial(y, m, Math.min(t.d, last));
}

// ---------- lookups

function lookupIn(list, value, mode) {
  // mode 0: exact (wildcards for text), 1: the last of the largest <= value (sorted ascending), -1: the last of the
  // smallest >= value (sorted descending). Only cells of the value's own kind are looked at: blanks, errors and the
  // other kinds are passed over wherever they stand. An empty cell looks for 0.
  value ??= 0;
  const same = (v) => v != null && typeof v === typeof value;
  if (mode === 0) {
    const re = typeof value === "string" && /[*?~]/.test(value) ? wildRe(value) : null;
    return list.findIndex((v) => same(v) && (re ? re.test(v) : compareValues(v, value) === 0));
  }
  const at = [];
  for (let i = 0; i < list.length; i++) if (same(list[i])) at.push(i);
  // binary search, as spreadsheets do on sorted data
  let lo = 0, hi = at.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (compareValues(list[at[mid]], value) * mode <= 0) { best = at[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

// ---------- text

function textOf(v, X) { const s = toStr(scalar(v, X), X?.locale); return s; }

// ---------- the functions

const F = {};
const def = (name, args, desc, fn) => { F[name] = { args, desc, fn }; };

// Math
def("SUM", "value1, [value2, …]", "Adds numbers and the numbers in ranges.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.reduce((s, x) => s + x, 0); });
def("AVERAGE", "value1, [value2, …]", "The mean of the numbers.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.length ? n.reduce((s, x) => s + x, 0) / n.length : E.DIV0; });
def("MIN", "value1, [value2, …]", "The smallest number.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.length ? least(n) : 0; });
def("MAX", "value1, [value2, …]", "The largest number.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.length ? most(n) : 0; });
def("COUNT", "value1, [value2, …]", "How many numbers there are.", (a, X) => { let k = 0; for (const { v, ref } of each(a, X)) { if (typeof v === "number" || (!ref && v != null && !isErr(toNum(v)))) k++; } return k; });
def("COUNTA", "value1, [value2, …]", "How many values are not empty.", (a, X) => { let k = 0; for (const { v } of each(a, X)) if (v != null) k++; return k; });
def("COUNTBLANK", "range", "How many cells in the range are empty.", (a, X) => { let k = 0; for (const { v } of each(a.slice(0, 1), X)) if (v == null || v === "") k++; return k; });
def("PRODUCT", "value1, [value2, …]", "Multiplies the numbers.", (a, X) => { const n = nums(a, X); return isErr(n) ? n : n.length ? n.reduce((s, x) => s * x, 1) : 0; });
def("MEDIAN", "value1, [value2, …]", "The middle number.", (a, X) => { const n = nums(a, X); if (isErr(n)) return n; if (!n.length) return E.NUM; n.sort((x, y) => x - y); const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; });
def("LARGE", "range, k", "The k-th largest number.", spread((i) => i === 1, (a, X) => { const n = nums([a[0]], X); if (isErr(n)) return n; const k = toNum(scalar(a[1], X)); if (isErr(k)) return k; n.sort((x, y) => y - x); return k >= 1 && k <= n.length ? n[Math.ceil(k) - 1] : E.NUM; }));
def("SMALL", "range, k", "The k-th smallest number.", spread((i) => i === 1, (a, X) => { const n = nums([a[0]], X); if (isErr(n)) return n; const k = toNum(scalar(a[1], X)); if (isErr(k)) return k; n.sort((x, y) => x - y); return k >= 1 && k <= n.length ? n[Math.ceil(k) - 1] : E.NUM; }));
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
def("INT", "value", "Rounds down to a whole number.", num1((n) => Math.floor(n)));
def("ABS", "value", "The number without its sign.", num1((n) => Math.abs(n)));
def("SQRT", "value", "The square root.", num1((n) => (n < 0 ? E.NUM : Math.sqrt(n))));
def("MOD", "dividend, divisor", "The remainder after dividing.", lift(([a, b]) => { const x = toNum(a), y = toNum(b); if (firstErr(x, y)) return firstErr(x, y); if (y === 0) return E.DIV0; return x - y * Math.floor(x / y); }, 2));
def("POWER", "base, exponent", "A number raised to a power.", lift(([a, b]) => { const x = toNum(a), y = toNum(b); return firstErr(x, y) || finite(Math.pow(x, y)); }, 2));
def("EXP", "value", "e raised to a power.", num1((n) => finite(Math.exp(n))));
def("LN", "value", "The natural logarithm.", num1((n) => (n <= 0 ? E.NUM : Math.log(n))));
def("LOG10", "value", "The base-10 logarithm.", num1((n) => (n <= 0 ? E.NUM : Math.log10(n))));
def("PI", "", "The number π.", () => Math.PI);

// Money: loans, savings and returns, in Excel's argument order and signs: what you pay is negative, what you get is
// positive. type 1: payments at the start of each period. Every one works on arrays, so =PPMT(r, SEQUENCE(12), 12, -p) spills.
// need: how many arguments it can't do without.
const money = (argc, need, fn) => {
  const one = lift((v, X) => { const n = v.map((x, i) => (x == null && i >= need ? null : toNum(x, X.locale))); const bad = n.find(isErr); if (bad) return bad; const out = fn(...n); return isErr(out) ? out : finite(out + 0); }, argc);
  return (a, X) => (a.length < need || a.length > argc ? E.VALUE : one(a, X));
};
const due = (type) => (type ? 1 : 0);
// what n periods of interest make of 1, less 1; exact where the rate is tiny
const grown = (r, n) => (r > -1 ? Math.expm1(n * Math.log1p(r)) : Math.pow(1 + r, n) - 1);
const payment = (r, n, pv, fv, type) => {
  if (!n) return E.NUM;
  if (!r) return -(pv + fv) / n;
  const g = grown(r, n);
  return g ? -(pv * (g + 1) + fv) * r / ((1 + r * due(type)) * g) : E.NUM;
};
const future = (r, n, pmt, pv, type) => (r ? -(pv * (grown(r, n) + 1) + pmt * (1 + r * due(type)) * grown(r, n) / r) : -(pv + pmt * n));
// the interest in payment k: the rate over what is still owed before it
const interest = (r, k, n, pv, fv, type) => {
  if (k < 1 || k > n) return E.NUM;
  const pmt = payment(r, n, pv, fv, type);
  if (isErr(pmt)) return pmt;
  if (due(type)) return k < 2 ? 0 : (future(r, k - 2, pmt, pv, 1) - pmt) * r;
  return future(r, k - 1, pmt, pv, 0) * r;
};
def("PMT", "rate, periods, present_value, [future_value], [type]", "The payment each period that pays off a loan, =PMT(5%/12, 60, -80000), or saves up to a future value. type 1: at the start of each period.", money(5, 3, (r, n, pv, fv, type) => payment(r, n, pv, fv ?? 0, type)));
def("IPMT", "rate, period, periods, present_value, [future_value], [type]", "The interest in one payment of a loan.", money(6, 4, (r, k, n, pv, fv, type) => interest(r, k, n, pv, fv ?? 0, type)));
def("PPMT", "rate, period, periods, present_value, [future_value], [type]", "What one payment takes off the loan itself.", money(6, 4, (r, k, n, pv, fv, type) => { const i = interest(r, k, n, pv, fv ?? 0, type); return isErr(i) ? i : payment(r, n, pv, fv ?? 0, type) - i; }));
def("PV", "rate, periods, payment, [future_value], [type]", "What payments to come are worth now.", money(5, 3, (r, n, pmt, fv, type) => {
  if (!r) return -((fv ?? 0) + pmt * n);
  if (r === -1) return E.NUM;
  const g = grown(r, n);
  return -((fv ?? 0) + pmt * (1 + r * due(type)) * g / r) / (g + 1);
}));
def("FV", "rate, periods, payment, [present_value], [type]", "What payments and a start amount grow to.", money(5, 3, (r, n, pmt, pv, type) => future(r, n, pmt, pv ?? 0, type)));
def("NPER", "rate, payment, present_value, [future_value], [type]", "How many payments it takes.", money(5, 3, (r, pmt, pv, fv, type) => {
  if (!r) return pmt ? -(pv + (fv ?? 0)) / pmt : E.NUM;
  if (r <= -1) return E.NUM;
  const z = pmt * (1 + r * due(type)) / r, k = (z - (fv ?? 0)) / (z + pv);
  return k > 0 ? Math.log(k) / Math.log1p(r) : E.NUM;
}));
// Where f is 0 near x, or #NUM!: Newton's steps, then halving between two points of a net around it with f on either side.
// The net goes from a loss of nearly all of it to a thousandfold.
function rootOf(f, x) {
  let r = x;
  for (let i = 0; i < 60 && r > -1; i++) {
    const h = Math.max(1e-7, Math.abs(r) * 1e-7), y = f(r), d = (f(r + h) - f(r - h)) / (2 * h), next = r - y / d;
    if (y === 0) return r;
    if (!Number.isFinite(next) || next <= -1) break;
    if (Math.abs(next - r) < 1e-12 * Math.max(1, Math.abs(r))) return next;
    r = next;
  }
  const net = [-0.9999, -0.99, -0.95, -0.9, -0.8, -0.7, -0.6, -0.5, -0.4, -0.3, -0.2, -0.1, -0.05, -0.02, -0.005, 0.0005, 0.005, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 5, 10, 100, 1000];
  let best = null;
  for (let i = 1; i < net.length; i++) if (f(net[i - 1]) * f(net[i]) <= 0 && (!best || Math.abs(net[i] - x) < Math.abs(best[1] - x))) best = [net[i - 1], net[i]];
  if (!best) return E.NUM;
  let [lo, hi] = best;
  for (let i = 0; i < 200 && hi - lo > 1e-15; i++) { const mid = (lo + hi) / 2; if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}
def("RATE", "periods, payment, present_value, [future_value], [type], [guess]", "The interest rate of each period.", money(6, 3, (n, pmt, pv, fv, type, guess) => {
  if (n <= 0 || (guess ?? 0.1) <= -1) return E.NUM;
  // something has to come in and something go out
  const flows = [pv, pmt, fv ?? 0];
  if (!flows.some((v) => v > 0) || !flows.some((v) => v < 0)) return E.NUM;
  return rootOf((r) => future(r, n, pmt, pv, type) - (fv ?? 0), guess ?? 0.1);
}));
// NPV counts from the end of the first period; text and empty cells in the ranges are left out, as Excel does.
const worth = (r, list, from) => list.reduce((s, v, i) => s + v / Math.pow(1 + r, i + from), 0);
def("NPV", "rate, value1, [value2, …]", "What amounts at the end of each period are worth now. An amount paid today goes outside: =NPV(8%, B2:B6) + B1.", spread((i) => i === 0, (a, X) => {
  if (a.length < 2) return E.VALUE;
  const r = toNum(scalar(a[0], X), X.locale), n = nums(a.slice(1), X);
  return firstErr(r, n) || (r === -1 ? E.DIV0 : finite(worth(r, n, 1)));
}));
def("IRR", "values, [guess]", "The return of amounts paid (negative) and got (positive), one each period.", (a, X) => {
  const n = nums(a.slice(0, 1), X), g = a[1] == null ? 0.1 : toNum(scalar(a[1], X), X.locale);
  if (firstErr(n, g)) return firstErr(n, g);
  return g > -1 && n.some((v) => v > 0) && n.some((v) => v < 0) ? rootOf((r) => worth(r, n, 0), g) : E.NUM;
});

// Conditional sums and counts
// The cells SUMIF adds: from sum_range's first cell, as many as the tested range has (the engine's depsOf reads the same).
const resized = (to, like) => (isRef(to) && isRef(like) ? new Ref(to.sheet, to.r1, to.c1, to.r1 + like.rows - 1, to.c1 + like.cols - 1) : to);
def("SUMIF", "range, criterion, [sum_range]", "Adds the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  const r = toArr(a[0], X), test = criterion(scalar(a[1], X), X.locale), s = a[2] != null ? toArr(resized(a[2], a[0]), X) : r;
  let t = 0;
  for (let i = 0; i < r.length; i++) for (let j = 0; j < r[i].length; j++) if (test(r[i][j])) { const v = s[i]?.[j]; if (isErr(v)) return v; if (typeof v === "number") t += v; }
  return t;
}));
def("SUMIFS", "sum_range, range1, criterion1, [range2, criterion2, …]", "Adds the cells that meet every condition.", spread((i) => i > 0 && i % 2 === 0, (a, X) => {
  const s = toArr(a[0], X), pairs = ifsCollect(a, X, 1);
  if (isErr(pairs)) return pairs;
  let t = 0;
  for (let i = 0; i < s.length; i++) for (let j = 0; j < s[i].length; j++) if (matchAll(pairs, i, j)) { const v = s[i][j]; if (isErr(v)) return v; if (typeof v === "number") t += v; }
  return t;
}));
def("COUNTIF", "range, criterion", "Counts the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  const r = toArr(a[0], X), test = criterion(scalar(a[1], X), X.locale);
  let k = 0;
  for (const row of r) for (const v of row) if (test(v)) k++;
  return k;
}));
def("COUNTIFS", "range1, criterion1, [range2, criterion2, …]", "Counts the cells that meet every condition.", spread((i) => i % 2 === 1, (a, X) => {
  const pairs = ifsCollect(a, X, 0);
  if (isErr(pairs) || !pairs.length) return E.VALUE;
  let k = 0;
  const R = Math.max(...pairs.map((p) => p[0].length)), C = pairs[0][0][0]?.length || 0;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) if (matchAll(pairs, i, j)) k++;
  return k;
}));
def("AVERAGEIF", "range, criterion, [average_range]", "The mean of the cells that meet a condition.", spread((i) => i === 1, (a, X) => {
  const r = toArr(a[0], X), test = criterion(scalar(a[1], X), X.locale), s = a[2] != null ? toArr(resized(a[2], a[0]), X) : r;
  let t = 0, k = 0;
  for (let i = 0; i < r.length; i++) for (let j = 0; j < r[i].length; j++) if (test(r[i][j])) { const v = s[i]?.[j]; if (isErr(v)) return v; if (typeof v === "number") { t += v; k++; } }
  return k ? t / k : E.DIV0;
}));

// Logic
const choose = ([c, y, n]) => { const b = toBool(c); if (isErr(b)) return b; return b ? (y === undefined ? true : y) : (n === undefined ? false : n); };
def("IF", "condition, value_if_true, [value_if_false]", "One value when the condition holds, another when not.", (a, X) => (many(a[0]) ? lift(choose, 3)(a, X) : choose([scalar(a[0], X), a[1], a[2]])));
def("IFS", "condition1, value1, [condition2, value2, …]", "The value for the first condition that holds.", (a, X) => {
  for (let i = 0; i + 1 < a.length; i += 2) { const b = toBool(scalar(a[i], X)); if (isErr(b)) return b; if (b) return a[i + 1]; }
  return E.NA;
});
def("IFERROR", "value, value_if_error", "The value, or another when it is an error.", (a, X) => { const v = a[0]; if (many(v)) return lift(([x, y]) => (isErr(x) ? y ?? 0 : x), 2)([v, a[1]], X); const s = scalar(v, X); return isErr(s) ? (a[1] === undefined ? 0 : a[1]) : v; });
def("IFNA", "value, value_if_na", "The value, or another when it is #N/A.", (a, X) => { if (many(a[0])) return lift(([x, y]) => (x === E.NA ? y ?? 0 : x), 2)(a, X); return scalar(a[0], X) === E.NA ? a[1] : a[0]; });
const bools = (a, X) => { const out = []; for (const { v, ref } of each(a, X)) { if (isErr(v)) return v; if (ref && (v == null || typeof v === "string")) continue; const b = toBool(v); if (isErr(b)) return b; out.push(b); } return out; };
def("AND", "logical1, [logical2, …]", "TRUE when every condition is true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.every(Boolean) : E.VALUE; });
def("OR", "logical1, [logical2, …]", "TRUE when any condition is true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.some(Boolean) : E.VALUE; });
def("XOR", "logical1, [logical2, …]", "TRUE when an odd number of conditions are true.", (a, X) => { const b = bools(a, X); return isErr(b) ? b : b.length ? b.filter(Boolean).length % 2 === 1 : E.VALUE; });
def("NOT", "logical", "TRUE when the condition is false, FALSE when it is true.", lift(([v]) => { const b = toBool(v); return isErr(b) ? b : !b; }));
def("TRUE", "", "The value TRUE.", () => true);
def("FALSE", "", "The value FALSE.", () => false);
def("CHOOSE", "index, choice1, [choice2, …]", "The choice at the index.", (a, X) => { const i = toNum(scalar(a[0], X)); if (isErr(i)) return i; const k = Math.trunc(i); return k >= 1 && k < a.length ? a[k] : E.VALUE; });

// Information
def("ISBLANK", "value", "TRUE when the cell is empty.", lift(([v]) => v == null));
def("ISNUMBER", "value", "TRUE for a number.", lift(([v]) => typeof v === "number"));
def("ISTEXT", "value", "TRUE for text.", lift(([v]) => typeof v === "string"));
def("ISERROR", "value", "TRUE for any error.", lift(([v]) => isErr(v)));
def("ISNA", "value", "TRUE for #N/A.", lift(([v]) => v === E.NA));
def("NA", "", "The error #N/A.", () => E.NA);
def("ROWS", "range", "How many rows the range has.", (a, X) => (isRef(a[0]) ? a[0].rows : toArr(a[0], X).length));
def("COLUMNS", "range", "How many columns the range has.", (a, X) => (isRef(a[0]) ? a[0].cols : toArr(a[0], X)[0]?.length || 0));
// (A whole column or row counts as far as the sheet is filled, which is why it is read; see shapeOnly in sheet-engine.js.)
const upTo = (from, n) => Array.from({ length: n }, (_, i) => from + i + 1);
def("ROW", "[cell]", "The row number.", (a, X) => (!isRef(a[0]) ? X.here.r + 1 : a[0].rows === 1 ? a[0].r1 + 1 : upTo(a[0].r1, a[0].r2 === MAX_ROWS - 1 ? toArr(a[0], X).length : a[0].rows).map((n) => [n])));
def("COLUMN", "[cell]", "The column number.", (a, X) => (!isRef(a[0]) ? X.here.c + 1 : a[0].cols === 1 ? a[0].c1 + 1 : [upTo(a[0].c1, a[0].c2 === MAX_COLS - 1 ? toArr(a[0], X)[0].length : a[0].cols)]));

// Lookups
def("VLOOKUP", "search_key, range, index, [is_sorted]", "Looks down the first column and gives the value in another column.", spread((i) => i === 0 || i === 2, (a, X) => {
  const key = scalar(a[0], X); if (isErr(key)) return key;
  const t = toArr(a[1], X), idx = toNum(scalar(a[2], X)); if (isErr(idx)) return idx;
  const sorted = a[3] === undefined ? true : toBool(scalar(a[3], X));
  if (isErr(sorted)) return sorted;
  if (idx < 1) return E.VALUE;
  if (Math.trunc(idx) > (t[0]?.length || 0)) return E.REF;
  const i = lookupIn(t.map((r) => r[0]), key, sorted ? 1 : 0);
  return i < 0 ? E.NA : t[i][Math.trunc(idx) - 1] ?? null;
}));
def("HLOOKUP", "search_key, range, index, [is_sorted]", "Looks along the first row and gives the value in another row.", spread((i) => i === 0 || i === 2, (a, X) => {
  const key = scalar(a[0], X); if (isErr(key)) return key;
  const t = toArr(a[1], X), idx = toNum(scalar(a[2], X)); if (isErr(idx)) return idx;
  const sorted = a[3] === undefined ? true : toBool(scalar(a[3], X));
  if (isErr(sorted)) return sorted;
  if (idx < 1) return E.VALUE;
  if (Math.trunc(idx) > t.length) return E.REF;
  const i = lookupIn(t[0] || [], key, sorted ? 1 : 0);
  return i < 0 ? E.NA : t[Math.trunc(idx) - 1][i] ?? null;
}));
def("XLOOKUP", "search_key, lookup_range, result_range, [if_not_found], [match_mode], [search_mode]", "Finds a value and gives what sits beside it.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X); if (isErr(key)) return key;
  const look = toArr(a[1], X), res = toArr(a[2], X);
  const vertical = look.length > 1 || (look[0]?.length || 0) === 1;
  const list = vertical ? look.map((r) => r[0]) : look[0];
  const mm = a[4] == null ? 0 : toNum(scalar(a[4], X)), sm = a[5] == null ? 1 : toNum(scalar(a[5], X));
  let i = -1;
  const order = sm < 0 ? [...list.keys()].reverse() : [...list.keys()];
  if (mm === 2 && typeof key === "string") { const re = wildRe(key); i = order.find((k) => typeof list[k] === "string" && re.test(list[k])) ?? -1; }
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
  if (vertical) return res.length === 1 && list.length > 1 ? E.VALUE : res[i]?.length === 1 ? res[i][0] : [res[i] || []];
  return res.map((r) => [r[i] ?? null]).length === 1 ? res[0][i] ?? null : res.map((r) => [r[i] ?? null]);
}));
def("MATCH", "search_key, range, [type]", "The position of a value in a row or column.", spread((i) => i === 0, (a, X) => {
  const key = scalar(a[0], X); if (isErr(key)) return key;
  const t = toArr(a[1], X);
  const list = t.length > 1 ? t.map((r) => r[0]) : t[0] || [];
  const type = a[2] === undefined ? 1 : toNum(scalar(a[2], X)); if (isErr(type)) return type;
  const i = lookupIn(list, key, type > 0 ? 1 : type < 0 ? -1 : 0);
  return i < 0 ? E.NA : i + 1;
}));
def("INDEX", "range, row, [column]", "The value at a row and column of the range.", spread((i) => i === 1 || i === 2, (a, X) => {
  const r = a[1] == null ? 0 : toNum(scalar(a[1], X)), c = a[2] == null ? 0 : toNum(scalar(a[2], X));
  if (firstErr(r, c)) return firstErr(r, c);
  if (isRef(a[0])) {
    const g = a[0];
    let row = Math.trunc(r), col = Math.trunc(c);
    if (g.rows === 1 && a[2] == null) { col = row; row = 1; }
    if (row < 0 || col < 0 || row > g.rows || col > g.cols) return E.REF;
    if (row === 0 && col === 0) return g;
    if (row === 0) return new Ref(g.sheet, g.r1, g.c1 + col - 1, g.r2, g.c1 + col - 1);
    if (col === 0) return g.cols === 1 ? new Ref(g.sheet, g.r1 + row - 1, g.c1) : new Ref(g.sheet, g.r1 + row - 1, g.c1, g.r1 + row - 1, g.c2);
    return new Ref(g.sheet, g.r1 + row - 1, g.c1 + col - 1);
  }
  const t = toArr(a[0], X);
  let row = Math.trunc(r), col = Math.trunc(c);
  if (t.length === 1 && a[2] == null) { col = row; row = 1; }
  if (row < 0 || col < 0 || row > t.length || col > (t[0]?.length || 0)) return E.REF;
  const rows = row ? [t[row - 1]] : t;
  return row && col ? rows[0][col - 1] : col ? rows.map((x) => [x[col - 1]]) : rows;
}));

// Text
def("CONCAT", "value1, [value2, …]", "Joins values into one text.", (a, X) => { let s = ""; for (const { v } of each(a, X)) { if (isErr(v)) return v; s += toStr(v, X.locale); } return s; });
def("CONCATENATE", "value1, [value2, …]", "Joins values into one text.", (a, X) => F.CONCAT.fn(a, X));
def("TEXTJOIN", "delimiter, ignore_empty, value1, [value2, …]", "Joins values with the same text between each, like a comma.", (a, X) => {
  const d = textOf(a[0], X), skip = toBool(scalar(a[1], X));
  const parts = [];
  for (const { v } of each(a.slice(2), X)) { if (isErr(v)) return v; const s = toStr(v, X.locale); if (skip && s === "") continue; parts.push(s); }
  return parts.join(d);
});
def("LEFT", "text, [count]", "The first characters.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = n == null ? 1 : toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 ? E.VALUE : s.slice(0, k); }, 2));
def("RIGHT", "text, [count]", "The last characters.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = n == null ? 1 : toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 ? E.VALUE : s.slice(Math.max(0, s.length - Math.trunc(k))); }, 2));
def("MID", "text, start, count", "Characters from the middle.", lift(([t, st, n], X) => { const s = toStr(t, X.locale), a0 = toNum(st), k = toNum(n); if (firstErr(s, a0, k)) return firstErr(s, a0, k); return a0 < 1 || k < 0 ? E.VALUE : s.substr(a0 - 1, k); }, 3));
def("LEN", "text", "How many characters.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.length; }));
def("UPPER", "text", "In capitals.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toUpperCase(); }));
def("LOWER", "text", "In small letters.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toLowerCase(); }));
def("PROPER", "text", "Each word with a capital.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.toLowerCase().replace(/(^|[^\p{L}'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()); }));
def("TRIM", "text", "Without extra spaces.", lift(([t], X) => { const s = toStr(t, X.locale); return isErr(s) ? s : s.replace(/ +/g, " ").trim(); }));
def("SUBSTITUTE", "text, search_for, replace_with, [occurrence]", "Replaces text.", lift(([t, f, r, n], X) => {
  const s = toStr(t, X.locale), a0 = toStr(f, X.locale), b = toStr(r, X.locale);
  if (firstErr(s, a0, b)) return firstErr(s, a0, b);
  if (!a0) return s;
  if (n == null) return s.split(a0).join(b);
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
  const re = new RegExp(wildRe(a0).source.slice(1, -1), "is");
  const m = re.exec(s.slice(k - 1));
  return m ? m.index + k : E.VALUE;
}, 3));
def("TEXT", "value, format", "A number as text in a format.", lift(([v, f], X) => { const fs = toStr(f, X.locale); if (firstErr(v, fs)) return firstErr(v, fs); const n = typeof v === "string" ? toNum(v, X.locale) : v ?? 0; const out = formatValue(isErr(n) ? v : n, fs, X.locale); return out.error ? E.VALUE : out.text; }, 2));
def("VALUE", "text", "Text that reads as a number, as that number.", lift(([v], X) => (typeof v === "boolean" ? E.VALUE : toNum(v, X.locale))));
def("REPT", "text, times", "Text repeated.", lift(([t, n], X) => { const s = toStr(t, X.locale), k = toNum(n); if (firstErr(s, k)) return firstErr(s, k); return k < 0 ? E.VALUE : s.repeat(Math.trunc(k)); }, 2));
def("EXACT", "text1, text2", "TRUE when two texts are the same, case and all.", lift(([a, b], X) => { const s = toStr(a, X.locale), t = toStr(b, X.locale); return firstErr(s, t) || s === t; }, 2));

// Dates
def("TODAY", "", "Today's date.", (a, X) => Math.floor(X.now()));
def("NOW", "", "The date and time now.", (a, X) => X.now());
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
  const t = fromSerial(a0);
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
def("NETWORKDAYS", "start_date, end_date, [holidays]", "Working days (Monday to Friday) between two dates, both counted.", (a, X) => {
  const s = toNum(scalar(a[0], X), X.locale), e = toNum(scalar(a[1], X), X.locale); if (firstErr(s, e, day(s), day(e))) return firstErr(s, e, day(s), day(e));
  const hol = new Set();
  if (a[2] != null) for (const row of toArr(a[2], X)) for (const v of row) if (typeof v === "number") hol.add(Math.floor(v));
  const lo = Math.floor(Math.min(s, e)), hi = Math.floor(Math.max(s, e));
  let k = 0;
  for (let d = lo; d <= hi; d++) { const wd = fromSerial(d).wd; if (wd !== 0 && wd !== 6 && !hol.has(d)) k++; }
  return s <= e ? k : -k;
});

// Arrays that spill
def("SEQUENCE", "rows, [columns], [start], [step]", "A grid of numbers in order.", (a, X) => {
  const R = toNum(scalar(a[0], X)), C = a[1] == null ? 1 : toNum(scalar(a[1], X)), st = a[2] == null ? 1 : toNum(scalar(a[2], X)), sp = a[3] == null ? 1 : toNum(scalar(a[3], X));
  if (firstErr(R, C, st, sp)) return firstErr(R, C, st, sp);
  if (R < 1 || C < 1 || R * C > 1e6) return E.VALUE;
  const out = [];
  for (let r = 0; r < Math.trunc(R); r++) { const row = []; for (let c = 0; c < Math.trunc(C); c++) row.push(st + (r * Math.trunc(C) + c) * sp); out.push(row); }
  return out;
});
def("UNIQUE", "range, [by_column], [exactly_once]", "The rows without repeats.", (a, X) => {
  let t = toArr(a[0], X);
  const byCol = a[1] != null && toBool(scalar(a[1], X)) === true, once = a[2] != null && toBool(scalar(a[2], X)) === true;
  if (byCol) t = t[0].map((_, c) => t.map((r) => r[c]));
  const key = (row) => JSON.stringify(row.map((v) => (typeof v === "string" ? v.toLowerCase() : isErr(v) ? v.error : v)));
  const count = new Map();
  for (const row of t) count.set(key(row), (count.get(key(row)) || 0) + 1);
  const seen = new Set(), out = [];
  for (const row of t) { const k = key(row); if (seen.has(k)) continue; seen.add(k); if (once && count.get(k) > 1) continue; out.push(row); }
  if (!out.length) return E.VALUE;
  return byCol ? out[0].map((_, r) => out.map((col) => col[r])) : out;
});
def("SORT", "range, [sort_index], [order], [by_column]", "The rows in order: order 1 smallest first, -1 largest first.", (a, X) => {
  let t = toArr(a[0], X).map((r) => r.slice());
  // one column to sort by, or several in an array, each with its order; empty cells go last either way
  const nsOf = (v) => (v == null ? [1] : toArr(v, X).flat().map((x) => toNum(x)));
  const idx = nsOf(a[1]), ord = nsOf(a[2]);
  const byCol = a[3] != null && toBool(scalar(a[3], X)) === true;
  const bad = [...idx, ...ord].find(isErr); if (bad) return bad;
  if (byCol) t = t[0].map((_, c) => t.map((r) => r[c]));
  const keys = idx.map((k, i) => [Math.trunc(k) - 1, (ord.length === 1 ? ord[0] : ord[i] ?? 1) < 0 ? -1 : 1]);
  if (keys.some(([k]) => k < 0 || k >= (t[0]?.length || 0))) return E.VALUE;
  t.sort((x, y) => {
    for (const [k, dir] of keys) {
      const p = x[k], q = y[k];
      const c = p == null || q == null ? (p == null) - (q == null) : dir * compareValues(p, q);
      if (c) return c;
    }
    return 0;
  });
  return byCol ? t[0].map((_, r) => t.map((col) => col[r])) : t;
});
def("FILTER", "range, condition, [if_empty]", "The rows where the condition holds.", (a, X) => {
  const t = toArr(a[0], X), cond = toArr(a[1], X);
  const wide = cond[0]?.length || 0, byRows = wide === 1 && cond.length === t.length;
  if (!byRows && !(cond.length === 1 && wide === (t[0]?.length || 0))) return E.VALUE;
  const keep = (byRows ? cond.map((r) => r[0]) : cond[0]).map(toBool);
  const bad = keep.find(isErr); if (bad) return bad;
  const out = byRows ? t.filter((_, r) => keep[r]) : t.map((row) => row.filter((_, c) => keep[c]));
  if (!out[0]?.length) out.length = 0;
  if (!out.length) return a[2] !== undefined ? a[2] : E.NA;
  return out;
});

// ---------- PIVOT: a pivot table in one formula that spills, in the argument order Claude's sheets write:
//   =PIVOT(column field | empty, kind, range, kind, range, ...)
// kind: "rows" (a row field), a summary of a value field ("sum", "count", "counta", "countunique", "average", "min",
// "max", "percent"), "filter" (a field that only filters), "cols" (a column field, in place of the first argument).
// After a field, its options as pairs too: "order" "asc" | "desc" (a row or column field), "sort" "asc" | "desc" (rows
// by this value), "heading" "text" (the header's words), and on a filter "keep" {values} or "match" "condition".
// Each range is one column of the data with its header in the first cell. The result: a header row, a bold Total row,
// then one row per value of the row fields; with a column field, the total column then one column per value of it.

export const PIVOT_VALUE_KINDS = ["sum", "count", "counta", "countunique", "average", "min", "max", "percent"];
const PIVOT_OPTS = ["order", "sort", "heading", "keep", "match"];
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
    return f;
  };
  if (a[0] != null) { col = field("cols", a[0]); if (isErr(col)) return col; last = col; }
  for (let i = 1; i < a.length; i += 2) {
    const kind = String(scalar(a[i], X) ?? "").trim().toLowerCase();
    const arg = a[i + 1];
    if (PIVOT_OPTS.includes(kind)) {
      if (!last) return E.VALUE;
      if (kind === "keep") last.keep = toArr(arg, X).flat();
      else { const v = scalar(arg, X); last[kind] = v == null ? "" : isErr(v) ? v : String(v); }
      continue;
    }
    if (kind !== "rows" && kind !== "cols" && kind !== "filter" && !PIVOT_VALUE_KINDS.includes(kind)) return E.VALUE;
    const f = field(kind, arg);
    if (isErr(f)) return f;
    if (kind === "cols") { if (col) return E.VALUE; col = f; } else fields.push(f);
    last = f;
  }
  const rowsF = fields.filter((f) => f.kind === "rows"), filters = fields.filter((f) => f.kind === "filter");
  let valsF = fields.filter((f) => PIVOT_VALUE_KINDS.includes(f.kind));
  if (col && valsF.length > 1) valsF = valsF.slice(0, 1);
  const all = [...fields, ...(col ? [col] : [])];
  const n = Math.max(0, ...all.map((f) => f.data.length));
  const name = (f) => (f.heading ? f.heading : toStr(f.head, X.locale));
  // which rows count: not empty, and kept by every filter
  const tests = filters.map((f) => {
    if (f.keep) { const ks = new Set(f.keep.map(pkey)); return (v) => ks.has(pkey(v)); }
    if (f.match != null && f.match !== "") { const t = criterion(f.match, X.locale); return (v) => t(v); }
    return () => true;
  });
  const rowsIn = [];
  for (let i = 0; i < n; i++) {
    if (all.every((f) => f.data[i] == null || f.data[i] === "")) continue;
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
    switch (f.kind) {
      case "sum": return ns.reduce((s, x) => s + x, 0);
      case "count": return ns.length;
      case "counta": return vs.filter((v) => v != null && v !== "").length;
      case "countunique": return new Set(vs.filter((v) => v != null && v !== "").map(pkey)).size;
      case "average": return ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : null;
      case "min": return ns.length ? least(ns) : null;
      case "max": return ns.length ? most(ns) : null;
      case "percent": { const s = ns.reduce((t, x) => t + x, 0); return grand ? s / grand : null; }
    }
    return null;
  };
  const grandOf = (f) => (f.kind === "percent" ? rowsIn.reduce((s, i) => s + (typeof f.data[i] === "number" ? f.data[i] : 0), 0) : 0);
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
  const orders = rowsF.map((f) => distinct(f, rowsIn).map(pkey));
  let list = [...groups.values()].sort((x, y) => {
    for (let j = 0; j < rowsF.length; j++) { const d = orders[j].indexOf(pkey(x.keys[j])) - orders[j].indexOf(pkey(y.keys[j])); if (d) return d; }
    return 0;
  });
  const sorter = valsF.findIndex((f) => /^(asc|desc)$/i.test(String(f.sort || "")));
  if (sorter >= 0) {
    const f = valsF[sorter], down = String(f.sort).toLowerCase() === "desc";
    const val = new Map(list.map((g) => [g, agg(f, g.idx, grands[sorter])]));
    list = list.map((g, i) => [g, i]).sort((x, y) => {
      const a1 = val.get(x[0]), b1 = val.get(y[0]);
      if (a1 == null && b1 == null) return x[1] - y[1];
      if (a1 == null) return 1;
      if (b1 == null) return -1;
      return (down ? b1 - a1 : a1 - b1) || x[1] - y[1];
    }).map((x) => x[0]);
  }
  const lead = rowsF.length ? rowsF.map(name) : [""];
  const pad = (first) => [first, ...Array(lead.length - 1).fill(null)];
  const fmtOf = (f) => (X.fmtAt ? X.fmtAt(f.ref) : null);
  const valFmt = (f) => (f.kind === "percent" ? "0.00%" : ["count", "counta", "countunique"].includes(f.kind) ? null : fmtOf(f));
  const out = [];
  let colFmt, headFmt;
  if (col && valsF.length) {
    const v = valsF[0];
    const ckeys = distinct(col, rowsIn);
    const byCol = (idx) => ckeys.map((ck) => idx.filter((i) => pkey(col.data[i] ?? null) === pkey(ck)));
    out.push([...lead, v.heading || pivotLabel(v.kind, toStr(v.head, X.locale)), ...ckeys.map((k) => (k == null ? "" : k))]);
    out.push([...pad("Total"), agg(v, rowsIn, grands[0]), ...byCol(rowsIn).map((idx) => agg(v, idx, grands[0]))]);
    if (rowsF.length) for (const g of list) out.push([...g.keys, agg(v, g.idx, grands[0]), ...byCol(g.idx).map((idx) => agg(v, idx, grands[0]))]);
    colFmt = [...rowsF.map(fmtOf), ...Array(ckeys.length + 1).fill(valFmt(v))];
    headFmt = [...lead.map(() => null), null, ...ckeys.map(() => fmtOf(col))];
  } else {
    out.push([...lead, ...valsF.map((f) => f.heading || pivotLabel(f.kind, toStr(f.head, X.locale)))]);
    if (valsF.length || !rowsF.length) out.push([...pad("Total"), ...valsF.map((f, k) => agg(f, rowsIn, grands[k]))]);
    if (rowsF.length) for (const g of list) out.push([...g.keys, ...valsF.map((f, k) => agg(f, g.idx, grands[k]))]);
    colFmt = [...(rowsF.length ? rowsF.map(fmtOf) : [null]), ...valsF.map(valFmt)];
    headFmt = colFmt.map(() => null);
  }
  for (const row of out) for (let c = 0; c < row.length; c++) if (row[c] === undefined) row[c] = null;
  out.meta = { pivot: true, bold: valsF.length || !rowsF.length ? 2 : 1, colFmt, headFmt };
  return out;
}
def("PIVOT", "column_field, kind, range, [kind, range, …]", "A pivot table: row fields, values summed (or counted, averaged…) and filters, with a Total row.", (a, X) => pivotCompute(a, X));

export const FUNCS = F;
export const FUNC_NAMES = Object.keys(F).sort();
