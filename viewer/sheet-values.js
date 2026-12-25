// OpenRender sheets: the values a formula works with, the helpers the functions share, and the list they go in. Shared
// by the page and the server. The functions: sheet-funcs.js (the common ones) and sheet-fn-*.js (the rest, by family).
//
// A value is a number, a string, a boolean, null (an empty cell, or an argument left empty), an error (FErr), a reference
// (Ref, a block of cells the engine reads), a 2D array (rows of values; a formula that ends in one spills it into the
// cells around) or a Lambda (what LAMBDA makes).
//
// def(name, args, desc, fn, opts): fn(args, X) gets its arguments worked out; one left out at the end is undefined, one
// left empty between commas is null. X is the engine's side:
//   X.read(ref) -> 2D array of the cells' values (null where empty); X.cellOf(ref) -> one value
//   X.now() -> a serial; X.locale; X.here {sheet, r, c}; X.rand() -> 0 to 1, the same on the page and the server
//   X.step(n)        says n more steps are about to be taken: a formula has so many, then it gives up (an exception that
//                    must not be caught). Reading cells and calling a Lambda count by themselves; say it before making
//                    an array or a text, or looping, larger than what was read
//   X.call(lambda, args) -> its value; X.hidden(sheet, r) -> 0 shown, 1 hidden by a filter, 2 hidden by hand
//   X.formulaAt(sheet, r, c) -> "=..." or null
// opts: {lazy: true} fn gets its arguments unread ({node, get()}); {volatile: true} worked out again on every change;
//   {shows: "date" | "time" | "datetime" | "percent" | "currency" | [argument numbers]} how a result without a format of
//   its own looks: as such, or as those arguments do; {wide: true} takes ranges whole, so an Excel file doesn't mark it

import { formatValue, parseInput, textNumber, readingAs, plainLetters, toSerial, fromSerial, dayParts, MAX_SERIAL, fullNumber, roundTo } from "./sheet-format.js";

export class FErr { constructor(code) { this.error = code; } toString() { return this.error; } }
const ERRS = new Map();
export const err = (code) => { let e = ERRS.get(code); if (!e) ERRS.set(code, (e = new FErr(code))); return e; };
export const isErr = (v) => v instanceof FErr;
export const E = { DIV0: err("#DIV/0!"), REF: err("#REF!"), NAME: err("#NAME?"), VALUE: err("#VALUE!"), NA: err("#N/A"), NUM: err("#NUM!"), SPILL: err("#SPILL!"), CYCLE: err("#CYCLE!"), ERROR: err("#ERROR!"), NULL: err("#NULL!"), CALC: err("#CALC!") };

export class Ref {
  constructor(sheet, r1, c1, r2 = r1, c2 = c1) { this.sheet = sheet; this.r1 = r1; this.c1 = c1; this.r2 = r2; this.c2 = c2; }
  get rows() { return this.r2 - this.r1 + 1; }
  get cols() { return this.c2 - this.c1 + 1; }
  get single() { return this.r1 === this.r2 && this.c1 === this.c2; }
}
export const isRef = (v) => v instanceof Ref;
// What LAMBDA makes: its parameters ([{name, opt}]), what it works out, the names it can see and the formula it is in; or
// a function of ours by its name (native), as in =BYROW(A1:C3,SUM).
export class Lambda { constructor(params, body, scope, rec, native = null) { this.params = params; this.body = body; this.scope = scope; this.rec = rec; this.native = native; } }
// an optional parameter that was not given
export const OMITTED = new Lambda([], null, null, null);
export const isArr = Array.isArray;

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
// The number a text reads as when it is typed in a cell (12.5, 1,200, 15%, $40, a date), or null. No number is written
// in more than LONG characters, so a long text costs nothing to look at.
// What the texts looked at last read as is kept: a condition looks at the same ones again and again.
const LONG = 1000, KEPT = 2000;
// Kept by the language it was read in, also where none is given: 1.234 in a Dutch book is not 1.234 in the next one.
const kept = (read, seen = new Map()) => (s, locale = readingAs()) => {
  if (s.length > LONG || !/\d/.test(s)) return null;
  const key = `${locale} ${s}`, had = seen.get(key);
  if (had !== undefined) return had;
  const n = read(s, locale);
  if (seen.size >= KEPT) seen.clear();
  seen.set(key, n);
  return n;
};
// Not a campaign, account or parcel number: past 15 digits two of them could be one number, so they are compared as texts.
function isLong(s) {
  const m = s.length > 15 && /^\D*(\d[\d\s.,]*)\D*$/.exec(s), d = m ? m[1].replace(/\D/g, "").replace(/^0+/, "") : "";
  return d.length > 15 && /[1-9]/.test(d.slice(15));
}
const readNum = kept((s, locale) => { const v = parseInput(s.trim(), locale).v; return typeof v === "number" ? v : null; });
const textNum = (s, locale) => (isLong(s) ? null : readNum(s, locale));
// In a sum, and wherever a function asks for a number: also 05 and MARCH 1, which a condition keeps apart from 5 and a day.
const numberIn = kept(textNumber);
export function toNum(v, locale) {
  if (typeof v === "number") return v;
  if (v == null) return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isErr(v)) return v;
  if (typeof v === "string") {
    return numberIn(v, locale) ?? E.VALUE;
  }
  return E.VALUE;
}
export function toStr(v, locale) {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return fullNumber(v, locale);
  if (isErr(v)) return v;
  return typeof v === "object" ? E.VALUE : String(v);
}
// A text a cell can hold: 32,767 characters, as in Excel, else #VALUE!.
export const longest = (s) => (typeof s === "string" && s.length > 32767 ? E.VALUE : s);
export function toBool(v) {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (v == null) return false;
  if (isErr(v)) return v;
  if (typeof v === "string") { const u = v.trim().toUpperCase(); if (u === "TRUE") return true; if (u === "FALSE") return false; }
  return E.VALUE;
}

// Every value of the arguments, flat: from references and arrays as they are; direct arguments as given, and one left
// out between commas is gap: 0, as in Excel, or null where texts are joined.
export function* each(args, X, gap = 0) {
  for (const a of args) {
    if (isRef(a) || isArr(a)) { for (const row of toArr(a, X)) for (const v of row) yield { v, ref: true }; }
    else yield { v: a === null ? gap : a, ref: false };
  }
}
// Adds up so that the last digits stay right however many there are: 40,000 amounts of two decimals came to 13397381.5899999.
// What each addition rounds away is kept apart and added at the end (Neumaier's way).
export class Sum {
  constructor() { this.s = 0; this.c = 0; }
  static from(s, c) { const t = new Sum(); t.s = s; t.c = c; return t; }
  add(v) { const s = this.s, t = s + v; this.c += Math.abs(s) >= Math.abs(v) ? s - t + v : v - t + s; this.s = t; }
  get v() { const t = this.s + this.c; return Number.isFinite(t) ? t : this.s; }
}

export const sumOf = (list) => { const t = new Sum(); for (const v of list) t.add(v); return t.v; };

// Numbers for SUM and the like: in references only numbers count; typed arguments are coerced.
export function nums(args, X) { const out = []; return eachNum(args, X, (n) => { out.push(n); }) || out; }
// fn(number) for each of them, in order; gives the first error there is.
export function eachNum(args, X, fn) {
  for (const a of args) {
    if (isRef(a) || isArr(a)) {
      const t = toArr(a, X);
      for (let r = 0; r < t.length; r++) for (let row = t[r], i = 0; i < row.length; i++) { const v = row[i]; if (typeof v === "number") fn(v); else if (isErr(v)) return v; }
      continue;
    }
    if (a == null) continue;
    const n = toNum(a, X.locale);
    if (isErr(n)) return n;
    fn(n);
  }
  return null;
}

// The smallest and the largest of a list of any length (a call takes only so many arguments, a range has more cells).
export const least = (n) => n.reduce((a, b) => (b < a ? b : a));
export const most = (n) => n.reduce((a, b) => (b > a ? b : a));

// What an array gives at row r and column c of a grid at least its size: its one row or column repeats, an empty cell
// is null, and past its end is #N/A.
export function pick(arr, r, c) {
  const row = arr[arr.length === 1 ? 0 : r], v = row?.[row.length === 1 ? 0 : c];
  return v === undefined ? E.NA : v;
}
export const many = (a) => isArr(a) || (isRef(a) && !a.single);

// The steps a text takes to go through.
export const weight = (v) => (typeof v === "string" ? v.length >> 3 : 0);

// Map a function over arrays given where it takes one value: =LEN(A1:A3) gives three lengths.
export function lift(fn, argc = 1) {
  // a long text it makes is as much work as it has characters
  const one = (vs, X) => { const out = fn(vs, X), n = weight(out); if (n > 8) X.step(n); return out; };
  return (args, X) => {
    const vals = args.map((a, i) => (i >= argc ? a : many(a) ? toArr(a, X) : scalar(a, X)));
    const arrs = vals.slice(0, argc).filter(isArr);
    const each = vals.reduce((n, v) => n + weight(v), 0);
    if (!arrs.length) { if (each) X.step(each); return one(vals, X); }
    const R = Math.max(...arrs.map((a) => a.length)), C = Math.max(...arrs.map((a) => a[0]?.length || 0));
    X.step(R * C * (8 + each));
    const out = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        let more = 0;
        const vs = vals.map((v, i) => { if (i >= argc || !isArr(v)) return v; const x = pick(v, r, c); more += weight(x); return x; });
        if (more) X.step(more);
        row.push(one(vs, X));
      }
      out.push(row);
    }
    return out;
  };
}
// The same for a function that takes ranges and one value side by side: an array where at(i) holds gives one result per
// item (=SUMIF(A:A,{"x","y"},B:B), =LARGE(A:A,{1,2,3})).
// A list of references (INDIRECT of several texts: =SUMPRODUCT(SUMIF(INDIRECT({"Jan","Feb"}&"!D:D"),"Rent",…))) gives one
// result per reference too, wherever it stands; elsewhere each one is its cell's value (the engine's run()).
export const isRefList = (a) => isArr(a) && a.refs === true;
export const spread = (at, fn) => Object.assign((args, X) => {
  const lifted = args.map((a, i) => (isRefList(a) ? a : at(i) && many(a) && toArr(a, X))), arrs = lifted.filter(Boolean);
  if (!arrs.length) return fn(args, X);
  const R = Math.max(...arrs.map((a) => a.length)), C = Math.max(...arrs.map((a) => a[0]?.length || 0));
  // every item goes through the arrays that are no reference again
  const each = 10 + args.reduce((n, a, i) => n + (!lifted[i] && isArr(a) ? a.length * (a[0]?.length || 0) : 0), 0) / 2;
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => { X.step(each); const vs = args.map((a, i) => (lifted[i] ? pick(lifted[i], r, c) : a)), bad = vs.find((v, i) => isRefList(args[i]) && isErr(v)); return bad || scalar(fn(vs, X), X); }));
}, { refLists: true });
export const firstErr = (...v) => v.find(isErr);
export const num1 = (fn) => lift(([a], X) => { const n = toNum(a, X.locale); return isErr(n) ? n : fn(n); });
// 0 to the power 0 has no answer, and to a power below 0 it is a division by 0.
export const power = (a, b) => (a === 0 && b <= 0 ? (b === 0 ? E.NUM : E.DIV0) : finite(Math.pow(a, b)));
// A number as its 15 digits read: 0.29 * 100 is 29 to the person who sees it, not the 28.999999999999996 that binary
// fractions make of it, so INT gives 29.
export const asRead = (n) => (Number.isInteger(n) || Math.abs(n) >= 1e14 ? n : Number(n.toPrecision(15)));
// Two numbers that are the same in 15 digits (whole numbers in all of theirs).
export const digits15 = (n) => (Number.isInteger(n) ? n : Number(n.toPrecision(15)));
export const alike = (a, b) => a === b || (Math.abs(a - b) < 1e-14 * Math.abs(a) && digits15(a) === digits15(b));
export const finite = (n) => (Number.isFinite(n) ? n : E.NUM);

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
  if (typeof a === "string") return compareTexts(a, b);
  if (typeof a === "boolean") return (a ? 1 : 0) - (b ? 1 : 0);
  if (a == null) return 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

// Letters with accents stand with the letter they are (Émile between Eline and Frank), and after it where all else is equal.
function compareTexts(a, b) {
  const x = a.toLowerCase(), y = b.toLowerCase();
  if (x === y) return 0;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  if (!(x.charCodeAt(i) > 127 || y.charCodeAt(i) > 127)) return x < y ? -1 : 1;
  const p = plainLetters(x), q = plainLetters(y);
  return p < q ? -1 : p > q ? 1 : x < y ? -1 : 1;
}

// ---------- criteria (SUMIF, COUNTIF): 5, ">=10", "<>done", "a*", "=x"

// A pattern with * (any text), ? (one character) and ~ (the next one as it is) -> {test(text): all of it fits,
// find(text): where a part that fits starts, or -1}. Any case. It never tries a place twice: no pattern takes long.
// Made once a pattern (a SEARCH of 60 rules down 4,800 rows asks for the same few hundred thousands of times); one without
// * ? or ~ is a plain look for its text.
const WILD = new Map();
export function wild(pattern) {
  let w = WILD.get(pattern);
  if (w) return w;
  if (!/[*?~]/.test(pattern)) { const low = small(pattern); w = { test: (text) => small(text) === low, find: (text) => small(text).indexOf(low) }; }
  else w = wildOf(pattern);
  if (WILD.size >= 1000) WILD.clear();
  WILD.set(pattern, w);
  return w;
}
function wildOf(pattern) {
  const parts = [[]];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "~" && /[*?~]/.test(pattern[i + 1] || "")) parts.at(-1).push(small(pattern[++i]));
    else if (ch === "*") parts.push([]);
    else parts.at(-1).push(ch === "?" ? null : small(ch));
  }
  const at = (s, part, i) => i + part.length <= s.length && part.every((ch, k) => ch === null || ch === s[i + k]);
  const next = (s, part, i) => { for (; i + part.length <= s.length; i++) if (at(s, part, i)) return i; return -1; };
  // the parts from k on, each at its first place after the one before -> where the last one ends
  const rest = (s, k, i, end) => { for (; k < end; k++) { const j = next(s, parts[k], i); if (j < 0) return -1; i = j + parts[k].length; } return i; };
  return {
    test(text) {
      const s = small(text), last = parts.length - 1;
      if (!at(s, parts[0], 0)) return false;
      if (!last) return s.length === parts[0].length;
      const i = rest(s, 1, parts[0].length, last), j = s.length - parts[last].length;
      return i >= 0 && j >= i && at(s, parts[last], j);
    },
    find(text) {
      const s = small(text), i = next(s, parts[0], 0);
      return i >= 0 && rest(s, 1, i + parts[0].length, parts.length) >= 0 ? i : -1;
    },
  };
}
// A pattern that only asks for one run of letters (*word*, word*, *word), as sheet-kept.js looks for it in a column's
// texts written one after the other between two \0: that run, with the \0 where the text has to start or end. Else null.
export function runOf(pattern) {
  const parts = [""];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "?" || ch === "\0") return null;
    if (ch === "~" && /[*?~]/.test(pattern[i + 1] || "")) parts[parts.length - 1] += pattern[++i];
    else if (ch === "*") parts.push(""); else parts[parts.length - 1] += ch;
  }
  const words = parts.filter(Boolean);
  return words.length !== 1 ? null : (parts[0] ? "\0" : "") + small(words[0]) + (parts.at(-1) ? "\0" : "");
}
// The longest run of letters any text has that fits a pattern (mug *blue?: "\0mug "), to look for it first; "" when it asks for none.
export function pieceOf(pattern) {
  const parts = ["\0"];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\0") return "";
    if (ch === "*" || ch === "?") parts.push(""); else parts[parts.length - 1] += small(ch === "~" && /[*?~]/.test(pattern[i + 1] || "") ? pattern[++i] : ch);
  }
  parts[parts.length - 1] += "\0";
  return parts.reduce((a, b) => (b.length > a.length ? b : a)).replace(/^\0$/, "");
}
// In small letters, as long as it was ("İ" has two).
export function small(s) { const t = s.toLowerCase(); return t.length === s.length ? t : s.split("").map((c) => (c.toLowerCase().length === 1 ? c.toLowerCase() : c)).join(""); }
// A test for one cell. An equals condition on a number also takes text that reads as that number; "=" and "<>" alone ask
// whether the cell is empty, "" also takes empty text; an empty criterion cell is 0. A number joined to a sign has the 15
// digits a text gets (">="&A1 with 9:15 in A1 is ">=0.385416666666667", a hair above 9:15), so those are what is compared.
// The test says what it goes by, for sheet-kept.js: `one`, the only value it takes (`also`: or this number), or `side`, 1 when it takes the numbers
// from one on up and -1 when it takes those down from one, or `like`, the pattern a text has to fit.
const only = (one, test) => Object.assign(test, { one });
export function criterion(c, locale) {
  if (isErr(c) || typeof c === "boolean") return only(c, (v) => v === c);
  if (typeof c !== "string") return only(c ?? 0, equals(c ?? 0, locale));
  const [, op, rhs] = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(c);
  if (rhs === "") return op === "=" ? (v) => v == null : op === "<>" ? (v) => v != null : op ? () => false : (v) => v == null || v === "";
  const n = readNum(rhs, locale);
  const bool = /^(true|false)$/i.test(rhs), want = n ?? (bool ? rhs.toLowerCase() === "true" : rhs);
  if (n != null && op && op !== "=" && op !== "<>") return Object.assign((v) => typeof v === "number" && cmpOp(op, alike(v, n) ? 0 : v - n), { side: op[0] === ">" ? 1 : -1 });
  if (op && op !== "=" && op !== "<>") return (v) => typeof v === typeof want && cmpOp(op, compareValues(v, want));
  const text = n != null && isLong(rhs) && sameText(rhs);
  const is = text ? Object.assign(only(rhs, (v) => (typeof v === "number" ? alike(v, n) : text(v))), { also: n }) : n != null ? only(n,(v) => (typeof v === "number" ? alike(v, n) : typeof v === "string" && textNum(v, locale) === n))
    : bool ? only(want, (v) => v === want) : ERRS.has(rhs.toUpperCase()) ? only(err(rhs.toUpperCase()), (v) => v === err(rhs.toUpperCase())) : sameText(rhs);
  return op === "<>" ? (v) => !is(v) : is;
}
export const equals = (n, locale) => (v) => v === n || (typeof v === "string" && textNum(v, locale) === n);
// The number a text reads as in a condition, or null.
export const numberOf = (s, locale) => textNum(s, locale);
// Texts that are equal, whatever their capitals, are one when folded.
export const folded = (s) => s.toLowerCase();
export function sameText(s) {
  const re = /[*?~]/.test(s) ? wild(s) : null, low = folded(s);
  // in small letters a text is as long as it was, or longer
  return re ? Object.assign((v) => typeof v === "string" && re.test(v), { like: s }) : only(s, (v) => typeof v === "string" && v.length <= low.length && folded(v) === low);
}
export const cmpOp = (op, k) => (op === "<" ? k < 0 : op === ">" ? k > 0 : op === "<=" ? k <= 0 : op === ">=" ? k >= 0 : op === "=" ? k === 0 : k !== 0);

export const size = (v) => (isRef(v) ? `${v.rows}x${v.cols}` : isArr(v) ? `${v.length}x${v[0]?.length || 0}` : "1x1");

// The cells SUMIF adds: from sum_range's first cell, as many as the tested range has (the engine's depsOf reads the same).
export const resized = (to, like) => (isRef(to) && isRef(like) ? new Ref(to.sheet, to.r1, to.c1, to.r1 + like.rows - 1, to.c1 + like.cols - 1) : to);

// ---------- dates

// a day the sheet has (0 to the end of the year 9999), or #NUM!
export const day = (n) => (n >= 0 && n < MAX_SERIAL ? n : E.NUM);
export function dateArgs(v, X) { const n = toNum(v, X.locale); if (isErr(n)) return n; return isErr(day(n)) ? E.NUM : dayParts(n); }
export function addMonths(serial, months) {
  const t = dayParts(serial);
  const total = t.y * 12 + (t.m - 1) + months;
  const y = Math.floor(total / 12), m = total % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return toSerial(y, m, Math.min(t.d, last));
}

// ---------- lookups

export function lookupIn(list, value, mode) {
  // mode 0: exact (wildcards for text), 1: the last of the largest <= value (sorted ascending), -1: the last of the
  // smallest >= value (sorted descending). Only cells of the value's own kind are looked at: blanks, errors and the
  // other kinds are passed over wherever they stand. An empty cell looks for 0.
  value ??= 0;
  const same = (v) => v != null && typeof v === typeof value;
  if (mode === 0) {
    const re = typeof value === "string" && /[*?~]/.test(value) ? wild(value) : null;
    return list.findIndex((v) => same(v) && (re ? re.test(v) : compareValues(v, value) === 0));
  }
  const at = [];
  for (let i = 0; i < list.length; i++) if (same(list[i])) at.push(i);
  return halve(at, at.length, (i) => list[i], value, mode);
}
// Binary search, as spreadsheets do on sorted data, among the first n of the places at.
export function halve(at, n, valueOf, value, mode) {
  let lo = 0, hi = n - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (compareValues(valueOf(at[mid]), value) * mode <= 0) { best = at[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

// ---------- text

export function textOf(v, X) { const s = toStr(scalar(v, X), X?.locale); return s; }

// ---------- the list of functions

export const F = {};
// args: the signature shown while typing, optional ones in brackets: "value, [places]"; "…" when more may follow.
// desc: one short line. fn(args, X): see the top. opts.lazy: fn gets the arguments unread ({node, get()}), for functions
// that read only some of them or make names (IF, LET, LAMBDA). opts.gap: what an argument left empty between commas is (else null).
// opts.keeps: what it gives goes by the values of its arguments alone (and the rows a filter hides), so the same question
// about the same range is answered once until a cell changes; not for one that asks where a cell is or how it looks.
export const def = (name, args, desc, fn, opts = null) => { F[name] = { args, desc, fn, ...(opts || {}) }; };

// How many arguments a function takes, from its signature: "value, [places]" -> [1, 2].
export function argRange(f) {
  if (f.count) return f.count;
  const list = f.args.split(",").map((x) => x.trim()).filter(Boolean), opt = list.findIndex((x) => x.startsWith("["));
  return (f.count = [opt < 0 ? list.length : opt, /…/.test(f.args) ? Infinity : list.length]);
}
