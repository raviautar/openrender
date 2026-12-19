// OpenRender sheets: functions for text. See sheet-values.js for what a function gets.

import { F, def, E, isErr, toArr, scalar, toNum, toStr, toBool, lift, spread, firstErr } from "./sheet-values.js";
import { formatValue, parseInput, fullNumber, roundTo, loc } from "./sheet-format.js";

const MAX_TEXT = 32767;      // the longest text a cell holds
const MAX_CELLS = 1e6;
const fits = (s) => (typeof s === "string" && s.length > MAX_TEXT ? E.VALUE : s);

// A function of one text.
const text1 = (fn) => lift(([v], X) => { const s = toStr(v, X.locale); return isErr(s) ? s : fits(fn(s, X)); });
const whole = (v, X) => { const n = toNum(v, X.locale); return isErr(n) ? n : Math.trunc(n); };
// An argument left out or left empty between commas gets its default; an empty cell does not, it is 0.
const withDefaults = (defaults, fn) => (a, X) => fn(defaults.map((d, i) => (a[i] == null ? d : a[i])), X);
// An option that is 0 or 1.
const zeroOne = (v, X) => { const n = typeof v === "boolean" ? +v : whole(v, X); return isErr(n) || n === 0 || n === 1 ? n : E.VALUE; };

// ---------- characters

// what Windows-1252 has at 128 to 159; the places it leaves free keep their number
const CP1252 = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
def("CHAR", "number", "The character with a number from 1 to 255.", lift(([v], X) => {
  const n = whole(v, X); if (isErr(n)) return n;
  return n < 1 || n > 255 ? E.VALUE : n >= 128 && n < 160 ? CP1252[n - 128] : String.fromCharCode(n);
}));
def("CODE", "text", "The number of the first character, 1 to 255.", text1((s) => {
  if (!s) return E.VALUE;
  const at = CP1252.indexOf(s[0]), n = s.charCodeAt(0);
  return at >= 0 ? at + 128 : n < 256 ? n : 63;      // 63: ? stands for what the set does not have
}));
def("UNICHAR", "number", "The character with a Unicode number.", lift(([v], X) => {
  const n = whole(v, X); if (isErr(n)) return n;
  return n < 1 || n > 0x10ffff ? E.VALUE : (n >= 0xd800 && n < 0xe000) || n === 0xfffe || n === 0xffff ? E.NA : String.fromCodePoint(n);
}));
def("UNICODE", "text", "The Unicode number of the first character.", text1((s) => { const n = s.codePointAt(0); return n == null || (n >= 0xd800 && n < 0xe000) ? E.VALUE : n; }));
def("CLEAN", "text", "Without the characters that do not print.", text1((s) => s.replace(/[\x00-\x1f]/g, "")));
def("T", "value", "The value when it is text, else empty text.", lift(([v]) => (isErr(v) || typeof v === "string" ? v : "")));

// Half width Japanese letters and their full width ones: a mark for a voiced sound joins the letter before it.
const toWide = (s) => s.normalize("NFKC").replace(/\u3099/g, "゛").replace(/\u309a/g, "゜");
let narrow = null;
function narrowKana() {
  if (narrow) return narrow;
  narrow = new Map([["゛", "ﾞ"], ["゜", "ﾟ"]]);
  for (let c = 0xff61; c <= 0xff9d; c++) for (const mark of ["", "ﾞ", "ﾟ"]) { const half = String.fromCharCode(c) + mark, full = toWide(half); if (full.length === 1) narrow.set(full, half); }
  return narrow;
}
def("ASC", "text", "Full width letters made half width.", text1((s) => s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, " ").replace(/[\u3001-\u30fc]/g, (c) => narrowKana().get(c) ?? c)));
def("DBCS", "text", "Half width letters made full width.", text1((s) => s.replace(/[\uff61-\uff9f]+/g, toWide).replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "\u3000")));

// The functions that count bytes: as in Excel, a character is two only where the sheet's language is written with
// double byte characters, and none of ours is.
for (const [name, desc] of [["FINDB", "Where text starts, in bytes (case matters)."], ["SEARCHB", "Where text starts, in bytes (any case, * and ?)."]]) def(name, "search_for, text, [start]", desc, (a, X) => F[name.slice(0, -1)].fn(a, X));
def("LEFTB", "text, [bytes]", "The first bytes of a text.", (a, X) => F.LEFT.fn(a, X));
def("RIGHTB", "text, [bytes]", "The last bytes of a text.", (a, X) => F.RIGHT.fn(a, X));
def("MIDB", "text, start, bytes", "Bytes from the middle.", (a, X) => F.MID.fn(a, X));
def("LENB", "text", "How many bytes.", (a, X) => F.LEN.fn(a, X));

const replace = lift(([t, at, n, by], X) => {
  const s = toStr(t, X.locale), a = whole(at, X), k = whole(n, X), r = toStr(by, X.locale); if (firstErr(s, a, k, r)) return firstErr(s, a, k, r);
  return a < 1 || k < 0 ? E.VALUE : fits(s.slice(0, a - 1) + r + s.slice(a - 1 + k));
}, 4);
def("REPLACE", "text, start, count, new_text", "Puts new text in the place of some characters.", replace);
def("REPLACEB", "text, start, bytes, new_text", "Puts new text in the place of some bytes.", replace);
def("ENCODEURL", "text", "Text made safe to put in a web address.", text1((s) => { try { return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()); } catch { return E.VALUE; } }));

// ---------- numbers as text, and text as numbers

// a number with this many decimals (fewer than 0 rounds tens, hundreds), as a format shows it
const shown = (n, places, group, X) => { X.step(50); return formatValue(roundTo(n, places), (group ? "#,##0" : "0") + (places > 0 ? "." + "0".repeat(places) : ""), X.locale).text; };
def("FIXED", "number, [decimals], [no_commas]", "A number as text with this many decimals.", withDefaults([0, 2, false], lift(([v, d, plain], X) => {
  const n = toNum(v, X.locale), p = whole(d, X), bare = toBool(plain); if (firstErr(n, p, bare)) return firstErr(n, p, bare);
  return p > 127 ? E.VALUE : shown(n, p, !bare, X);
}, 3)));
// where the currency sign stands: before the number, or after it
const MONEY = { "en-US": (s, neg) => (neg ? `($${s})` : `$${s}`), "nl-NL": (s, neg) => `€ ${neg ? "-" : ""}${s}`, "de-DE": (s, neg) => `${neg ? "-" : ""}${s} €`, "fr-FR": (s, neg) => `${neg ? "-" : ""}${s} €` };
def("DOLLAR", "number, [decimals]", "A number as text in the sheet's currency.", withDefaults([0, 2], lift(([v, d], X) => {
  const n = toNum(v, X.locale), p = whole(d, X); if (firstErr(n, p)) return firstErr(n, p);
  if (p > 127) return E.VALUE;
  const as = loc(X.locale) === loc("en-US") ? MONEY["en-US"] : MONEY[X.locale] || ((s, neg) => `${neg ? "-" : ""}${loc(X.locale).cur}${s}`);
  return as(shown(Math.abs(n), p, true, X), roundTo(n, p) < 0);
}, 2)));
def("NUMBERVALUE", "text, [decimal_separator], [group_separator]", "Text as a number, whatever signs it uses for decimals and thousands.", (a, X) => lift(([t, d, g], X) => {
  const s0 = toStr(t, X.locale), L = loc(X.locale), dec = d === undefined ? L.dec : toStr(d, X.locale), grp = g === undefined ? L.group : toStr(g, X.locale);
  if (firstErr(s0, dec, grp)) return firstErr(s0, dec, grp);
  if (!dec || !grp || (d !== undefined && g !== undefined && dec[0] === grp[0])) return E.VALUE;
  let s = s0.replace(/\s/g, "");
  const pct = /%*$/.exec(s)[0].length, at = s.indexOf(dec[0]);
  s = s.slice(0, s.length - pct);
  if (!s) return pct ? E.VALUE : 0;
  const before = at < 0 ? s : s.slice(0, at), after = at < 0 ? "" : s.slice(at + 1);
  if (grp[0] !== dec[0] && after.includes(grp[0])) return E.VALUE;
  s = (grp[0] === dec[0] ? before : before.split(grp[0]).join("")) + (at < 0 ? "" : "." + after);
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return E.VALUE;
  const n = Number(s) / 100 ** pct;
  return Number.isFinite(n) ? n : E.VALUE;
}, 3)([a[0], a[1] ?? undefined, a[2] ?? undefined], X));

// A value as text; strict: as it would stand in a formula.
const asText = (v, strict, X) => (isErr(v) ? v.error : strict && typeof v === "string" ? `"${v.replace(/"/g, '""')}"` : strict && typeof v === "number" ? fullNumber(v) : toStr(v, X.locale));
def("VALUETOTEXT", "value, [format]", "A value as text. Format: 1 as it would stand in a formula.", withDefaults([null, 0], lift(([v, f], X) => { const strict = zeroOne(f, X); return isErr(strict) ? strict : fits(asText(v, strict, X)); }, 2)));
def("ARRAYTOTEXT", "array, [format]", "All the values of a range as one text. Format: 1 as it would stand in a formula.", (a, X) => {
  const strict = zeroOne(scalar(a[1] ?? 0, X), X); if (isErr(strict)) return strict;
  const rows = toArr(a[0], X).map((row) => row.map((v) => asText(v, strict, X)));
  return fits(strict ? `{${rows.map((r) => r.join(",")).join(";")}}` : rows.flat().join(", "));
}, { wide: true });

// ---------- Thai

const THAI = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"], THAI_PLACES = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
function thai(digits) {
  digits = digits.replace(/^0+/, "");
  const head = digits.slice(0, -6), tail = digits.slice(-6);
  let out = head ? thai(head) + "ล้าน" : "";
  for (let i = 0; i < tail.length; i++) {
    const d = +tail[i], place = tail.length - 1 - i;
    if (!d) continue;
    out += place === 0 && d === 1 && digits.length > 1 ? "เอ็ด" : place === 1 && d < 3 ? (d === 2 ? "ยี่สิบ" : "สิบ") : THAI[d] + THAI_PLACES[place];
  }
  return out;
}
def("BAHTTEXT", "number", "An amount in Thai words, in baht.", lift(([v], X) => {
  const n = toNum(v, X.locale); if (isErr(n)) return n;
  if (Math.abs(n) >= 1e21) return E.VALUE;
  const [baht, satang] = roundTo(Math.abs(n), 2).toFixed(2).split("."), b = thai(baht), s = thai(satang);
  return (roundTo(n, 2) < 0 ? "ลบ" : "") + (b || !s ? (b || THAI[0]) + "บาท" : "") + (s ? s + "สตางค์" : "ถ้วน");
}));

// ---------- splitting and joining

// small letters, one for one, so that places stay the same
const fold = (s) => (/^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : Array.from({ length: s.length }, (_, i) => { const c = s[i].toLowerCase(); return c.length === 1 ? c : s[i]; }).join(""));
// The delimiters an argument names (one, or a range of them), or an error.
function delimiters(v, X, anyCase) {
  const out = [];
  for (const row of toArr(v, X)) for (const x of row) { const s = toStr(x, X.locale); if (isErr(s)) return s; out.push(anyCase ? fold(s) : s); }
  X.step(out.length * 8);
  return [...new Set(out)].sort((a, b) => b.length - a.length);      // the longest first where two start at the same place
}
// Where the delimiters stand in a text, [start, end] one after another; back: from the end, the last one first.
function* places(s, ds, back = false) {
  // where each one stands next: looked up again only once it is passed
  const next = ds.map(() => (back ? Infinity : -1));
  for (let edge = back ? s.length : 0; ;) {
    let best = -1;
    ds.forEach((d, k) => {
      if (!back && next[k] < edge) { const i = s.indexOf(d, edge); next[k] = i < 0 ? Infinity : i; }
      if (back && next[k] + d.length > edge) next[k] = d.length > edge ? -Infinity : s.lastIndexOf(d, edge - d.length);
      if (back && next[k] < 0) next[k] = -Infinity;
      if (Math.abs(next[k]) !== Infinity && (best < 0 || (back ? next[k] + d.length > next[best] + ds[best].length : next[k] < next[best]))) best = k;
    });
    if (best < 0) return;
    const at = [next[best], next[best] + ds[best].length];
    yield at;
    edge = back ? at[0] : at[1];
  }
}
const around = (after) => spread((i) => i === 0 || (i > 1 && i < 5), (a, X) => {
  const t = scalar(a[0], X), s = toStr(t, X.locale), n = a[2] == null ? 1 : whole(scalar(a[2], X), X), anyCase = zeroOne(scalar(a[3] ?? 0, X), X), end = zeroOne(scalar(a[4] ?? 0, X), X);
  if (firstErr(s, n, anyCase, end)) return firstErr(s, n, anyCase, end);
  const ds = delimiters(a[1], X, anyCase); if (isErr(ds)) return ds;
  if (!s && !after) return "";
  if (!n || Math.abs(n) > s.length) return E.VALUE;
  let hit = null;
  if (ds.includes("")) hit = n > 0 ? [0, 0] : [s.length, s.length];
  else {
    X.step(ds.length * (s.length / 16 + 8));
    let k = 0;
    for (const at of places(anyCase ? fold(s) : s, ds, n < 0)) if (++k === Math.abs(n)) { hit = at; break; }
    if (!hit && end && k + 1 === Math.abs(n)) hit = n > 0 ? [s.length, s.length] : [0, 0];
  }
  return hit ? (after ? s.slice(hit[1]) : s.slice(0, hit[0])) : a[5] == null ? E.NA : scalar(a[5], X);
});
def("TEXTBEFORE", "text, delimiter, [instance], [match_mode], [match_end], [if_not_found]", "The text before a delimiter; a negative instance counts from the end.", around(false));
def("TEXTAFTER", "text, delimiter, [instance], [match_mode], [match_end], [if_not_found]", "The text after a delimiter; a negative instance counts from the end.", around(true));

function pieces(s, ds, anyCase) {
  const out = [];
  let from = 0;
  for (const [a, b] of places(anyCase ? fold(s) : s, ds)) { out.push(s.slice(from, a)); from = b; }
  out.push(s.slice(from));
  return out;
}
def("TEXTSPLIT", "text, col_delimiter, [row_delimiter], [ignore_empty], [match_mode], [pad_with]", "Splits text into columns and rows at delimiters.", spread((i) => i === 0, (a, X) => {
  const s = toStr(scalar(a[0], X), X.locale), skip = toBool(scalar(a[3] ?? false, X)), anyCase = zeroOne(scalar(a[4] ?? 0, X), X); if (firstErr(s, skip, anyCase)) return firstErr(s, skip, anyCase);
  const cols = a[1] == null ? null : delimiters(a[1], X, anyCase), rows = a[2] == null ? null : delimiters(a[2], X, anyCase); if (firstErr(cols, rows)) return firstErr(cols, rows);
  if ((!cols && !rows) || cols?.includes("") || rows?.includes("")) return E.VALUE;
  X.step(((cols?.length || 0) + (rows?.length || 0)) * (s.length + 8));
  let out = rows ? pieces(s, rows, anyCase) : [s];
  if (skip) out = out.filter(Boolean);
  out = out.map((r) => { const p = cols ? pieces(r, cols, anyCase) : [r]; return skip ? p.filter(Boolean) : p; });
  if (skip) out = out.filter((r) => r.length);
  if (!out.length) return E.CALC;
  const C = out.reduce((n, r) => Math.max(n, r.length), 0), pad = a[5] == null ? E.NA : scalar(a[5], X);
  if (out.length * C > MAX_CELLS) return E.NUM;
  X.step(out.length * C);
  return out.map((r) => Array.from({ length: C }, (_, c) => (c < r.length ? r[c] : pad)));
}));
def("SPLIT", "text, delimiter, [split_by_each], [remove_empty_text]", "Splits text into cells at each character of the delimiter.", (a, X) => {
  const d = toStr(scalar(a[1], X), X.locale), each = toBool(scalar(a[2] ?? true, X)), skip = toBool(scalar(a[3] ?? true, X)); if (firstErr(d, each, skip)) return firstErr(d, each, skip);
  if (!d) return E.VALUE;
  const ds = each ? [...new Set(d)] : [d], list = toArr(a[0], X).flat();
  const rows = list.map((v) => {
    const s = toStr(v, X.locale); if (isErr(s)) return [s];
    X.step(ds.length * (s.length + 8));
    const p = pieces(s, ds, false);
    // what reads as a number or a date becomes one, as when it is typed
    return (skip ? p.filter(Boolean) : p).map((x) => { const n = /\d/.test(x) ? parseInput(x.trim(), X.locale).v : null; return typeof n === "number" ? n : x; });
  });
  const C = rows.reduce((n, r) => Math.max(n, r.length), 0);
  if (!C) return E.VALUE;
  if (rows.length * C > MAX_CELLS) return E.NUM;
  X.step(rows.length * C);
  return rows.map((r) => Array.from({ length: C }, (_, c) => r[c] ?? null));
});
def("JOIN", "delimiter, value1, [value2, …]", "Joins the values of rows or columns with a delimiter between them.", (a, X) => {
  const d = toStr(scalar(a[0], X), X.locale), out = []; if (isErr(d)) return d;
  let length = 0;
  for (const v of a.slice(1)) {
    const t = toArr(v, X);
    if (t.length > 1 && t[0].length > 1) return E.VALUE;
    for (const row of t) for (const x of row) { const s = toStr(x, X.locale); if (isErr(s)) return s; out.push(s); length += s.length + d.length; if (length > MAX_TEXT + d.length) return E.VALUE; }
  }
  return out.join(d);
}, { wide: true });

// ---------- regular expressions
//
// They come from people, and a browser's own can take forever on a pattern such as (a+)+b. So they are matched here:
// a pattern becomes a short program, the program tries one way after another (as Excel's PCRE2 does, with the same
// answers), and a place in the program that failed at a place in the text is never tried there again. That keeps the
// work to the text's length times the pattern's. Only a pattern that looks back at a group (\1) can't keep that record:
// it has a number of steps to take, and then it is #VALUE!.
//
// What a pattern may have: . [...] [[:alpha:]] \d \w \s \h \v \R \b \B \A \z \Z ^ $, \p{L}, \x41, \x{1F600},
// \Q...\E, groups (...) (?:...) (?<name>...) (?P<name>...), (?i) (?m) (?s) (?x), | * + ? {2,5} with ? (as few as it can)
// or + (never gives back), (?>...), (?=...) (?!...) (?<=...) (?<!...), \1 \k<name>. Anything else is #VALUE!.

const RE_STEPS = 5e6, RE_PROGRAM = 5000;
class BadPattern extends Error {}
const POSIX = { alpha: "a-zA-Z", digit: "0-9", alnum: "a-zA-Z0-9", upper: "A-Z", lower: "a-z", space: "\\s", blank: " \\t", punct: "!-\\/:-@\\[-`\\{-~", xdigit: "0-9A-Fa-f", word: "\\w", cntrl: "\\x00-\\x1f\\x7f", print: " -~", graph: "!-~" };
const BLANKS = " \\t\\xa0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000", BREAKS = "\\n\\x0b\\f\\r\\x85\\u2028\\u2029";
const CONTROL = { n: 10, r: 13, t: 9, f: 12, e: 27, a: 7 };

// A test for one character, from a class as the browser writes it; what it said is kept.
function charTest(src, icase) {
  let re;
  try { re = new RegExp(`^${src}$`, icase ? "ui" : "u"); } catch { throw new BadPattern(); }
  const known = new Map();
  return (cp) => { let v = known.get(cp); if (v === undefined) { v = re.test(String.fromCodePoint(cp)); if (known.size < 5000) known.set(cp, v); } return v; };
}

// The pattern read into a tree: {t: "char", cp | test}, "cat", "alt", "rep", "group", "look", "atomic", "ref", "at" (a place).
function parsePattern(src, icase) {
  let p = 0, groups = 0, depth = 0;
  const names = new Map(), refs = [];
  const bad = () => { throw new BadPattern(); };
  const eat = (s) => src.startsWith(s, p) && ((p += s.length), true);
  const hex = (re) => { re.lastIndex = p; const m = re.exec(src); if (!m) bad(); p += m[0].length; const n = parseInt(m[1] ?? m[2], 16); return n > 0x10ffff ? bad() : n; };
  const set = (cls, f) => ({ t: "char", test: charTest(cls, f.i) });
  const one = (cp, f) => { const ch = String.fromCodePoint(cp); return f.i && ch.toLowerCase() !== ch.toUpperCase() ? set(`\\u{${cp.toString(16)}}`, f) : { t: "char", cp }; };
  const next = () => { const cp = src.codePointAt(p); p += cp > 0xffff ? 2 : 1; return cp; };
  // an escape that names a set of characters, as the inside of a class and whether it is everything else; or null
  function shorthand() {
    const c = src[p];
    if (/[dDwWsS]/.test(c)) { p++; return ["\\" + c, false]; }
    if (/[hH]/.test(c)) { p++; return [BLANKS, c === "H"]; }
    if (/[vV]/.test(c)) { p++; return [BREAKS, c === "V"]; }
    if (c === "N") { p++; return ["\\n", true]; }
    if (c === "p" || c === "P") {
      const m = /[pP](?:\{(\^?)([A-Za-z_=& ]+)\}|([LMNPSZC]))/y; m.lastIndex = p;
      const x = m.exec(src); if (!x) bad();
      p += x[0].length;
      const name = x[2] ?? x[3], not = (c === "P") !== (x[1] === "^");
      return [`\\${not ? "P" : "p"}{${/^(?:Any|ASCII|Alphabetic|Uppercase|Lowercase|White_Space|L[ultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[cfosn]?)$/.test(name) ? name : `Script=${name}`}}`, false];
    }
    return null;
  }
  // an escape that is one character, or null
  function single(inClass) {
    const c = src[p];
    if (c === "x") { p++; return hex(/\{([0-9a-f]{1,6})\}|([0-9a-f]{1,2})/iy); }
    if (c === "0") { const m = /^0[0-7]{0,2}/.exec(src.slice(p, p + 3))[0]; p += m.length; return parseInt(m, 8); }
    if (c === "b" && inClass) { p++; return 8; }
    if (CONTROL[c]) { p++; return CONTROL[c]; }
    if (c == null || /[A-Za-z0-9]/.test(c)) return null;
    return next();
  }
  const inSet = (cp) => `\\u{${cp.toString(16)}}`;
  function classOf(f) {
    const not = eat("^");
    let out = "", first = true;
    for (; ; first = false) {
      if (p >= src.length) bad();
      if (src[p] === "]" && !first) { p++; break; }
      const px = /\[:(\^?)([a-z]+):\]/y; px.lastIndex = p;
      const m = px.exec(src);
      if (m) {
        if (!POSIX[m[2]]) bad();
        p += m[0].length;
        if (m[1]) { if (!/^(digit|space|word)$/.test(m[2])) bad(); out += { digit: "\\D", space: "\\S", word: "\\W" }[m[2]]; } else out += POSIX[m[2]];
        continue;
      }
      let cp;
      if (eat("\\")) {
        if (eat("E")) continue;
        const sh = shorthand();
        if (sh) { if (sh[1]) bad(); out += sh[0]; continue; }
        cp = single(true);
        if (cp == null) bad();
      } else cp = next();
      if (src[p] === "-" && src[p + 1] !== "]" && p + 1 < src.length) {
        const back = p++;
        let to;
        if (eat("\\")) { if (/[dDwWsShHvVpPN]/.test(src[p])) { p = back; out += inSet(cp); p++; out += "\\-"; continue; } to = single(true); if (to == null) bad(); } else if (src.startsWith("[:", p)) { out += inSet(cp) + "\\-"; continue; } else to = next();
        if (to < cp) bad();
        out += `${inSet(cp)}-${inSet(to)}`;
      } else out += inSet(cp);
    }
    return set(`[${not ? "^" : ""}${out}]`, f);
  }
  function quantifier() {
    const m = /[*+?]|\{(\d{1,5})(?:(,)(\d{0,5}))?\}/y; m.lastIndex = p;
    const x = m.exec(src);
    if (!x) return null;
    p += x[0].length;
    const ch = x[0], q = ch === "*" ? [0, Infinity] : ch === "+" ? [1, Infinity] : ch === "?" ? [0, 1] : [+x[1], x[2] ? (x[3] ? +x[3] : Infinity) : +x[1]];
    if (q[0] > q[1]) bad();
    return { min: q[0], max: q[1], how: eat("?") ? "few" : eat("+") ? "keep" : "many" };
  }
  function flagsAt(f) {
    const m = /\?(\^?)([imsxnJU]*)(?:-([imsxn]*))?([:)])/y; m.lastIndex = p;
    const x = m.exec(src);
    if (!x || /[nJU]/.test(x[2])) return null;
    p += x[0].length;
    const g = x[1] ? { i: false, m: false, s: false, x: false } : { ...f };
    for (const c of x[2]) g[c] = true;
    for (const c of x[3] || "") g[c] = false;
    return { f: g, rest: x[4] === ")" };
  }
  // the ways of a group, up to its bracket
  function ways(f) {
    if (++depth > 200) bad();
    const alts = [];
    let seq = [];
    while (p < src.length && src[p] !== ")") {
      if (eat("|")) { alts.push(seq); seq = []; continue; }
      if (f.x) { if (/\s/.test(src[p])) { p++; continue; } if (src[p] === "#") { while (p < src.length && src[p] !== "\n") p++; continue; } }
      if (src.startsWith("(?#", p)) { const e = src.indexOf(")", p); if (e < 0) bad(); p = e + 1; continue; }
      if (eat("\\Q")) { const e = src.indexOf("\\E", p), stop = e < 0 ? src.length : e; while (p < stop) seq.push(one(next(), f)); p = e < 0 ? stop : e + 2; }
      else {
        if (eat("\\E")) continue;
        const a = atom(f);
        if (a.flags) { f = a.flags; continue; }
        seq.push(a);
      }
      while (f.x && /\s/.test(src[p] || "")) p++;
      const q = seq.length ? quantifier() : null;
      if (q) { const a = seq.pop(); if (a.t === "at") bad(); const rep = { t: "rep", a, ...q }; seq.push(q.how === "keep" ? { t: "atomic", a: { ...rep, how: "many" } } : rep); }
    }
    alts.push(seq);
    depth--;
    const cats = alts.map((list) => ({ t: "cat", list }));
    return cats.length === 1 ? cats[0] : { t: "alt", list: cats };
  }
  function atom(f) {
    const c = src[p];
    if (c === "(") {
      p++;
      const close = (n) => { if (!eat(")")) bad(); return n; };
      if (src[p] === "*") bad();
      if (src[p] !== "?") { const g = ++groups; return close({ t: "group", g, a: ways(f) }); }
      for (const [open, behind, not] of [["?=", false, false], ["?!", false, true], ["?<=", true, false], ["?<!", true, true]]) if (eat(open)) return close({ t: "look", behind, not, a: ways(f) });
      if (eat("?>")) return close({ t: "atomic", a: ways(f) });
      const m = /\?P?<([A-Za-z_]\w*)>|\?'([A-Za-z_]\w*)'/y; m.lastIndex = p;
      const x = m.exec(src);
      if (x) { p += x[0].length; const g = ++groups, name = x[1] ?? x[2]; if (names.has(name)) bad(); names.set(name, g); return close({ t: "group", g, a: ways(f) }); }
      const fl = flagsAt(f); if (!fl) bad();
      return fl.rest ? { flags: fl.f } : close(ways(fl.f));
    }
    if (/[*+?]/.test(c)) bad();
    if (c === "[") { p++; return classOf(f); }
    if (c === ".") { p++; return f.s ? { t: "char", test: () => true } : { t: "char", test: (cp) => cp !== 10 }; }
    if (c === "^") { p++; return { t: "at", k: f.m ? "line" : "start" }; }
    if (c === "$") { p++; return { t: "at", k: f.m ? "lineEnd" : "endish" }; }
    if (c !== "\\") return one(next(), f);
    p++;
    const e = src[p], place = { b: "word", B: "notWord", A: "start", Z: "endish", z: "end" }[e];
    if (place) { p++; return { t: "at", k: place }; }
    if (e === "R") { p++; return { t: "atomic", a: { t: "alt", list: [{ t: "cat", list: [{ t: "char", cp: 13 }, { t: "char", cp: 10 }] }, set(`[${BREAKS}]`, f)] } }; }
    const back = /(?:([1-9]\d?)|g\{?(\d{1,2})\}?|k[{<']([A-Za-z_]\w*)[}>']|g\{([A-Za-z_]\w*)\})/y; back.lastIndex = p;
    const b = back.exec(src);
    if (b) { p += b[0].length; const r = { t: "ref", g: +(b[1] ?? b[2] ?? 0), name: b[3] ?? b[4], i: f.i }; refs.push(r); return r; }
    const sh = shorthand();
    if (sh) return set(`[${sh[1] ? "^" : ""}${sh[0]}]`, f);
    const cp = single(false);
    return cp == null ? bad() : one(cp, f);
  }
  const tree = ways({ i: icase, m: false, s: false, x: false });
  if (p < src.length) bad();
  for (const r of refs) { if (r.name) r.g = names.get(r.name); if (!r.g || r.g > groups) bad(); }
  return { tree, groups, names, refs: refs.length > 0 };
}

// How many characters a part always takes (what a look back needs), or null when that differs.
function fixedLength(n) {
  if (n.t === "char") return 1;
  if (n.t === "at" || n.t === "look") return 0;
  if (n.t === "cat") return n.list.reduce((s, x) => { const k = fixedLength(x); return s == null || k == null ? null : s + k; }, 0);
  if (n.t === "alt") { const ks = n.list.map(fixedLength); return ks.every((k) => k === ks[0]) ? ks[0] : null; }
  if (n.t === "rep") { const k = fixedLength(n.a); return k == null || n.min !== n.max ? null : k * n.min; }
  return n.t === "ref" ? null : fixedLength(n.a);
}

// The tree as a program: lists of steps, [what, ...]. "split" goes on at its first place and comes back for the second.
const CHAR = 0, TEST = 1, SPLIT = 2, JUMP = 3, SAVE = 4, AT = 5, LOOK = 6, REF = 7, MOVED = 8, DONE = 9;
function compilePattern(src, icase) {
  const { tree, groups, names, refs } = parsePattern(src, icase);
  let total = 0, slots = 2 * groups + 2;
  function program(tree) {
    const code = [];
    let splits = 0;
    const put = (...step) => { if (++total > RE_PROGRAM) throw new BadPattern(); code.push(step); return code.length - 1; };
    const split = () => put(SPLIT, 0, 0, splits++);
    const aim = (at, first, second) => { code[at][1] = first; code[at][2] = second; };
    // a choice between going on with the body and leaving it
    const choose = (at, few, leave) => (few ? aim(at, leave, at + 1) : aim(at, at + 1, leave));
    function emit(n) {
      switch (n.t) {
        case "char": if (n.test) put(TEST, n.test); else put(CHAR, n.cp); return;
        case "at": put(AT, n.k); return;
        case "cat": n.list.forEach(emit); return;
        case "group": put(SAVE, 2 * n.g); emit(n.a); put(SAVE, 2 * n.g + 1); return;
        case "ref": put(REF, n.g, n.i); return;
        case "alt": {
          const outs = [];
          n.list.forEach((x, i) => {
            if (i === n.list.length - 1) { emit(x); return; }
            const s = split(); emit(x); outs.push(put(JUMP, 0)); aim(s, s + 1, code.length);
          });
          for (const o of outs) code[o][1] = code.length;
          return;
        }
        case "rep": {
          for (let i = 0; i < n.min; i++) { if (++total > RE_PROGRAM) throw new BadPattern(); emit(n.a); }
          const few = n.how === "few";
          if (n.max === Infinity) {
            const s = split(), slot = refs ? slots++ : 0;
            if (refs) put(SAVE, slot);
            emit(n.a);
            if (refs) put(MOVED, slot);      // a turn that took nothing ends the loop
            put(JUMP, s); choose(s, few, code.length);
          } else {
            const at = [];
            for (let i = n.min; i < n.max; i++) { at.push(split()); emit(n.a); }
            for (const s of at) choose(s, few, code.length);
          }
          return;
        }
        case "look": {
          const ways = n.behind ? (n.a.t === "alt" ? n.a.list : [n.a]).map((x) => { const k = fixedLength(x); if (k == null) throw new BadPattern(); return [program(x), k]; }) : [[program(n.a), 0]];
          put(LOOK, ways, n.not, false);
          return;
        }
        case "atomic": put(LOOK, [[program(n.a), 0]], false, true); return;
      }
    }
    emit(tree);
    put(DONE);
    return { code, splits, id: ids++ };
  }
  let ids = 0;
  const main = program(tree);
  return { main, ids, groups, names, memo: !refs, slots };
}

const wordAt = (s, i) => /\w/.test(s[i] || "");
const PLACES = {
  start: (s, i) => i === 0, end: (s, i) => i === s.length, endish: (s, i) => i === s.length || (i === s.length - 1 && s[i] === "\n"),
  line: (s, i) => i === 0 || (s[i - 1] === "\n" && i < s.length), lineEnd: (s, i) => i === s.length || s[i] === "\n",
  word: (s, i) => wordAt(s, i - 1) !== wordAt(s, i), notWord: (s, i) => wordAt(s, i - 1) === wordAt(s, i),
};

class TooLong extends Error {}
// A search through one text: next(from) -> the groups' places [start, end, start1, end1, ...] (-1 when a group took no part), or null.
function searcher(re, s, X) {
  const n = s.length + 1, seen = [];
  let steps = 0;
  const spend = () => { X.step(1000); if ((steps += 1000) > RE_STEPS) throw new TooLong(); };
  let fuel = 1000;
  // the ways already tried, by place in the program and in the text
  const record = (prog) => {
    let r = seen[prog.id];
    if (!r) {
      if (prog.splits * n > 3e7) throw new TooLong();
      X.step(prog.splits * n / 20);
      r = seen[prog.id] = { marks: new Uint8Array(prog.splits * n), turn: 1 };
    }
    return r;
  };
  const renew = (prog) => { const r = seen[prog.id]; if (r && ++r.turn > 255) { r.marks.fill(0); r.turn = 1; } };
  // runs a program at a place; its end, or -1. The groups it finds stay in caps.
  function run(prog, i, caps) {
    const { code } = prog, rec = re.memo ? record(prog) : null, stack = [];
    let pc = 0;
    for (;;) {
      if (--fuel < 0) { fuel = 1000; spend(); }
      const op = code[pc];
      let ok = true;
      switch (op[0]) {
        case CHAR: case TEST: {
          const cp = i < s.length ? s.codePointAt(i) : -1;
          if (cp < 0 || (op[0] === CHAR ? cp !== op[1] : !op[1](cp))) ok = false; else { i += cp > 0xffff ? 2 : 1; pc++; }
          break;
        }
        case SPLIT: {
          if (rec) { const k = op[3] * n + i; if (rec.marks[k] === rec.turn) { ok = false; break; } rec.marks[k] = rec.turn; }
          stack.push(op[2], i); pc = op[1];
          break;
        }
        case JUMP: pc = op[1]; break;
        case SAVE: stack.push(-op[1] - 1, caps[op[1]]); caps[op[1]] = i; pc++; break;
        case AT: if (PLACES[op[1]](s, i)) pc++; else ok = false; break;
        case MOVED: if (caps[op[1]] === i) ok = false; else pc++; break;
        case REF: {
          const a = caps[2 * op[1]], b = caps[2 * op[1] + 1];
          if (a < 0 || b < 0) { ok = false; break; }
          const want = s.slice(a, b), got = s.slice(i, i + b - a);
          fuel -= (b - a) >> 3;
          if (op[2] ? fold(want) !== fold(got) : want !== got) ok = false; else { i += b - a; pc++; }
          break;
        }
        case LOOK: {
          const [, ways, not, moves] = op, inner = caps.slice();
          let end = -1;
          fuel -= caps.length >> 2;
          for (const [prog, back] of ways) {
            let at = i;
            for (let k = 0; k < back && at >= 0; k++) at -= at > 1 && s.charCodeAt(at - 1) >> 10 === 0x37 && s.charCodeAt(at - 2) >> 10 === 0x36 ? 2 : 1;
            if (at < 0) continue;
            const e = run(prog, at, inner);
            if (e >= 0) renew(prog);
            if (e >= 0 && (!back || e === i)) { end = e; break; }
          }
          if ((end >= 0) === not) { ok = false; break; }
          if (!not) for (let k = 0; k < caps.length; k++) if (caps[k] !== inner[k]) { stack.push(-k - 1, caps[k]); caps[k] = inner[k]; }
          if (moves) i = end;
          pc++;
          break;
        }
        case DONE: return i;
      }
      while (!ok) {
        if (!stack.length) return -1;
        const at = stack.pop(), k = stack.pop();
        if (k < 0) caps[-k - 1] = at; else { pc = k; i = at; ok = true; }
      }
    }
  }
  return (from) => {
    renew(re.main);
    for (let i = from; i <= s.length; i++) {
      if (i > 0 && s.charCodeAt(i) >> 10 === 0x37 && s.charCodeAt(i - 1) >> 10 === 0x36) continue;      // never in the middle of a character
      const caps = new Array(re.slots).fill(-1), end = run(re.main, i, caps);
      if (end >= 0) { caps[0] = i; caps[1] = end; return caps; }
    }
    return null;
  };
}
// Every match, up to max of them.
function matches(re, s, X, max = Infinity) {
  const next = searcher(re, s, X), out = [];
  for (let from = 0; out.length < max && from <= s.length;) {
    const m = next(from);
    if (!m) break;
    out.push(m);
    from = m[1] > m[0] ? m[1] : m[1] + (s.codePointAt(m[1]) > 0xffff ? 2 : 1);
  }
  return out;
}
const patterns = new Map();
function pattern(src, icase) {
  const key = (icase ? "i" : "c") + src;
  let re = patterns.get(key);
  if (re === undefined) {
    try { re = src.length > 2000 ? null : compilePattern(src, icase); } catch (e) { if (!(e instanceof BadPattern)) throw e; re = null; }
    if (patterns.size >= 100) patterns.clear();
    patterns.set(key, re);
  }
  return re;
}
// A function over a text and a pattern: what fn makes of them, #VALUE! for a pattern that can't be read or takes too long.
const withPattern = (s, src, icase, X, fn) => {
  if (firstErr(s, src, icase)) return firstErr(s, src, icase);
  const re = s.length > MAX_TEXT ? null : pattern(src, icase === 1);
  if (!re) return E.VALUE;
  X.step(src.length + 40);
  try { return fn(re); } catch (e) { if (e instanceof TooLong) return E.VALUE; throw e; }
};
const group = (s, m, g) => (m[2 * g] < 0 || m[2 * g + 1] < 0 ? "" : s.slice(m[2 * g], m[2 * g + 1]));

def("REGEXTEST", "text, pattern, [case_sensitivity]", "TRUE when a part of the text matches a regular expression. Case: 1 any case.", withDefaults(["", "", 0], lift(([t, p, c], X) => {
  const s = toStr(t, X.locale);
  return withPattern(s, toStr(p, X.locale), zeroOne(c, X), X, (re) => matches(re, s, X, 1).length > 0);
}, 3)));
def("REGEXMATCH", "text, pattern", "TRUE when a part of the text matches a regular expression.", lift(([t, p], X) => {
  if (firstErr(t, p)) return firstErr(t, p);
  if ((t != null && typeof t !== "string") || typeof p !== "string") return E.VALUE;
  return withPattern(t ?? "", p, 0, X, (re) => matches(re, t ?? "", X, 1).length > 0);
}, 2));
def("REGEXEXTRACT", "text, pattern, [return_mode], [case_sensitivity]", "The part of the text that matches a regular expression. Mode: 1 every match, 2 the groups of the first one.", spread((i) => i < 2, (a, X) => {
  const s = toStr(scalar(a[0], X), X.locale), mode = whole(scalar(a[2] ?? 0, X), X);
  if (isErr(mode) || mode < 0 || mode > 2) return isErr(mode) ? mode : E.VALUE;
  return withPattern(s, toStr(scalar(a[1], X), X.locale), zeroOne(scalar(a[3] ?? 0, X), X), X, (re) => {
    const all = matches(re, s, X, mode === 1 ? Infinity : 1);
    if (!all.length) return E.NA;
    if (mode === 0) return group(s, all[0], 0);
    if (mode === 1) return [all.map((m) => group(s, m, 0))];
    return re.groups ? [Array.from({ length: re.groups }, (_, g) => group(s, all[0], g + 1))] : E.NA;
  });
}));
// The new text of a match: $1 ${1} ${name} are its groups, $0 all of it, $$ a dollar sign; \U \L put what follows in
// capitals or small letters up to \E, \u \l only the next character.
function readReplacement(by, re) {
  const parts = [], token = /\$\$|\$(?:(\d{1,2})|\{(\w+)\})|\\([ULEul])|\\([nrt])|\\([^A-Za-z0-9])|[^$\\]+|[\s\S]/g;
  for (const m of by.matchAll(token)) {
    const name = m[1] ?? m[2];
    if (name != null) { const g = /^\d+$/.test(name) ? +name : re.names.get(name); if (g == null || g > re.groups) return null; parts.push({ g }); }
    else if (m[3]) parts.push({ turn: m[3] });
    else parts.push({ text: m[0] === "$$" ? "$" : m[4] ? { n: "\n", r: "\r", t: "\t" }[m[4]] : m[5] ?? m[0] });
  }
  return parts;
}
function replacement(parts, s, m) {
  let out = "", all = "", once = "";
  for (const x of parts) {
    if (x.turn) { if (/[ULE]/.test(x.turn)) { all = x.turn; once = ""; } else once = x.turn; continue; }
    let t = x.text ?? group(s, m, x.g);
    if (!t) continue;
    if (all === "U") t = t.toUpperCase(); else if (all === "L") t = t.toLowerCase();
    if (once) { const ch = String.fromCodePoint(t.codePointAt(0)); t = (once === "u" ? ch.toUpperCase() : ch.toLowerCase()) + t.slice(ch.length); once = ""; }
    out += t;
  }
  return out;
}
def("REGEXREPLACE", "text, pattern, replacement, [occurrence], [case_sensitivity]", "Replaces what matches a regular expression; $1 is its first group.", withDefaults(["", "", "", 0, 0], lift(([t, p, r, k, c], X) => {
  const s = toStr(t, X.locale), by = toStr(r, X.locale), nth = whole(k, X); if (firstErr(s, by, nth)) return firstErr(s, by, nth);
  return withPattern(s, toStr(p, X.locale), zeroOne(c, X), X, (re) => {
    const parts = readReplacement(by, re); if (!parts) return E.VALUE;
    let all = matches(re, s, X, nth > 0 ? nth : Infinity);
    if (nth) all = [all.at(nth > 0 ? nth - 1 : nth)].filter(Boolean);
    let out = "", from = 0;
    for (const m of all) {
      const put = replacement(parts, s, m);
      X.step(put.length);
      out += s.slice(from, m[0]) + put; from = m[1];
      if (out.length > MAX_TEXT) return E.VALUE;
    }
    return fits(out + s.slice(from));
  });
}, 5)));

// ---------- addresses

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,20}(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/i;
def("ISEMAIL", "value", "TRUE for an email address.", lift(([v]) => {
  if (isErr(v)) return v;
  if (typeof v !== "string" || v.length > 254) return false;
  const at = v.lastIndexOf("@"), name = v.slice(0, at);
  return at > 0 && name.length <= 64 && /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/i.test(name) && !/^\.|\.\.|\.$/.test(name) && HOST.test(v.slice(at + 1));
}));
def("ISURL", "value", "TRUE for a web address.", lift(([v]) => {
  if (isErr(v)) return v;
  if (typeof v !== "string" || v.length > 2083 || /\s/.test(v)) return false;
  if (/^mailto:/i.test(v)) return F.ISEMAIL.fn([v.slice(7).split("?")[0]], {});
  const m = /^(?:(?:https?|ftp):\/\/(?:[^@/?#]*@)?)?([^:/?#@]+)(?::\d{1,5})?(?:[/?#].*)?$/i.exec(v);
  return !!m && (HOST.test(m[1]) || (/^[a-z]+:/i.test(v) && (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(m[1]) || /^localhost$/i.test(m[1]))));
}));
