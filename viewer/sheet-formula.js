// OpenRender sheets: addresses, the formula tokenizer and parser, and references that move. Shared by the page
// and the server (no DOM, no Node).
//
//   colName(0) -> "A", colIndex("AB") -> 27, addr(r, c) -> "B4" (0-based r, c), parseAddr("B4") -> {r: 3, c: 1}
//   parseRange("A1:C3" | "B:B" | "2:5" | "A1") -> {r1, c1, r2, c2} (0-based, inclusive)
//   blocksOf(["A1", "B1", "A2", "B2"]) -> ["A1:B2"]: cells as the fewest ranges that go row by row
//   tokenize(text) -> tokens with start and end; parse(text) -> an AST (see parse below)
//   inBook(book, fn) -> what fn gives, the formulas it reads being that book's: A1:End ends at its range called End
//   rewriteRefs(text, fn) -> the formula with each reference fn returned text for replaced, the rest kept as typed
//   moveFormula(text, dr, dc) -> the formula copied dr rows and dc columns away (relative parts move)
//   shiftFormula(text, {sheet, axis, at, count, here}) -> the formula after rows or columns were inserted (count > 0)
//   or deleted (count < 0) on sheet; references into deleted cells become #REF!

// Two numbers that agree on the 15 digits spreadsheets count are equal, and their difference is 0: 0.1 + 0.2 = 0.3.
export const sameNumber = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-14 * Math.abs(a) && a.toPrecision(15) === b.toPrecision(15));

export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;

export function colName(c) {
  let s = "";
  c += 1;
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return s;
}
export function colIndex(name) {
  let n = 0;
  for (const ch of String(name).toUpperCase()) { const k = ch.charCodeAt(0) - 64; if (k < 1 || k > 26) return -1; n = n * 26 + k; }
  return n - 1;
}
export const addr = (r, c) => colName(c) + (r + 1);

const ADDR_RE = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})$/;
// A name as the files have it (B12), letter by letter: 480,000 of them are read each time a big sheet opens. null for any other.
function plainAddr(a) {
  const n = a.length;
  let i = 0, c = 0, r = 0, k = 0;
  for (; i < n && (k = a.charCodeAt(i)) >= 65 && k <= 90; i++) c = c * 26 + k - 64;
  if (!i || i > 3 || i === n || n - i > 7 || k === 48) return null;
  for (; i < n; i++) { k = a.charCodeAt(i); if (k < 48 || k > 57) return null; r = r * 10 + k - 48; }
  return c <= MAX_COLS && r <= MAX_ROWS ? { r: r - 1, c: c - 1 } : null;
}
export function parseAddr(a) {
  const p = typeof a === "string" ? plainAddr(a) : null;
  if (p) return p;
  const m = ADDR_RE.exec(String(a || "").trim());
  if (!m) return null;
  const c = colIndex(m[1]), r = Number(m[2]) - 1;
  if (c < 0 || c >= MAX_COLS || r < 0 || r >= MAX_ROWS) return null;
  return { r, c };
}

// "A1:C3", "B:B", "2:5", "A1" -> {r1, c1, r2, c2}, sorted; null when it is not a range.
export function parseRange(s) {
  s = String(s || "").trim().replace(/\$/g, "");
  const parts = s.split(":");
  if (parts.length === 1) { const a = parseAddr(parts[0]); return a ? { r1: a.r, c1: a.c, r2: a.r, c2: a.c } : null; }
  if (parts.length !== 2) return null;
  const [x, y] = parts;
  const a = parseAddr(x), b = parseAddr(y);
  if (a && b) return { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
  if (/^[A-Za-z]{1,3}$/.test(x) && /^[A-Za-z]{1,3}$/.test(y)) {
    const c1 = colIndex(x), c2 = colIndex(y);
    if (c1 < 0 || c2 < 0 || c1 >= MAX_COLS || c2 >= MAX_COLS) return null;
    return { r1: 0, c1: Math.min(c1, c2), r2: MAX_ROWS - 1, c2: Math.max(c1, c2) };
  }
  if (/^[0-9]{1,7}$/.test(x) && /^[0-9]{1,7}$/.test(y)) {
    const r1 = Number(x) - 1, r2 = Number(y) - 1;
    if (r1 < 0 || r2 < 0 || r1 >= MAX_ROWS || r2 >= MAX_ROWS) return null;
    return { r1: Math.min(r1, r2), c1: 0, r2: Math.max(r1, r2), c2: MAX_COLS - 1 };
  }
  return null;
}
export function rangeText({ r1, c1, r2, c2 }) {
  if (r1 === 0 && r2 === MAX_ROWS - 1) return `${colName(c1)}:${colName(c2)}`;
  if (c1 === 0 && c2 === MAX_COLS - 1) return `${r1 + 1}:${r2 + 1}`;
  return r1 === r2 && c1 === c2 ? addr(r1, c1) : `${addr(r1, c1)}:${addr(r2, c2)}`;
}
// Cells as as few ranges as there are blocks of them: ["A1", "B1", "A2", "B2", "D4"] -> ["A1:B2", "D4"].
export function blocksOf(cells) {
  const at = [...cells].map(parseAddr).filter(Boolean).sort((a, b) => a.r - b.r || a.c - b.c);
  const runs = [];
  for (const p of at) { const last = runs.at(-1); if (last && last.r1 === p.r && last.c2 >= p.c - 1) last.c2 = p.c; else runs.push({ r1: p.r, c1: p.c, r2: p.r, c2: p.c }); }
  // a run right under one with the same columns is the same block
  const out = [], open = new Map();
  for (const g of runs) {
    const k = `${g.c1}:${g.c2}`, up = open.get(k);
    if (up && up.r2 === g.r1 - 1) up.r2 = g.r1; else { open.set(k, g); out.push(g); }
  }
  return out.map(rangeText);
}
export const inRange = (g, r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;

// A sheet's name as a formula writes it: quoted when it is not a plain word.
export function sheetRef(name) {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseAddr(name) && !/^(TRUE|FALSE)$/i.test(name) ? name : `'${String(name).replace(/'/g, "''")}'`;
}

// A table's cells by their name: Table1[Amount], Table1[[#This Row],[Amount]] ... t: {sheet, g, header, totals, cols}, the
// table; at: {sheet, r}, where the formula is. null when it has no such column. A cell of the formula's own row is one of
// the row it is copied to, too.
function tableCells(t, inner, at) {
  const lower = (s) => String(s).toLowerCase();
  let here = false;
  const un = (s) => s.replace(/'(.)/g, "$1").trim();
  const items = inner.includes("[") ? [...inner.matchAll(/([,:]?)\s*\[((?:[^\[\]']|'.)*)\]/g)].map((m) => [m[1], un(m[2])]) : inner.trim() ? [["", un(inner)]] : [];
  const head = t.g.r1, r1 = t.g.r1 + t.header, r2 = t.g.r2 - t.totals;
  let lo = null, hi = null, c1 = null, c2 = null;
  const rows = (a, b) => { lo = lo == null ? a : Math.min(lo, a); hi = hi == null ? b : Math.max(hi, b); };
  for (let [sep, x] of items) {
    if (x.startsWith("@")) { rows(at.r, at.r); here = true; x = un(x.slice(1).replace(/^\s*\[(.*)\]\s*$/, "$1")); if (!x) continue; }
    const k = lower(x);
    if (k === "#all") rows(t.g.r1, t.g.r2); else if (k === "#data") rows(r1, r2); else if (k === "#headers") rows(head, head); else if (k === "#totals") rows(t.g.r2, t.g.r2); else if (k === "#this row") { rows(at.r, at.r); here = true; }
    else {
      const i = t.cols.findIndex((n) => lower(n) === k);
      if (i < 0) return null;
      if (c1 == null) c1 = c2 = t.g.c1 + i; else if (sep === ":") c2 = t.g.c1 + i; else { c1 = Math.min(c1, t.g.c1 + i); c2 = Math.max(c2, t.g.c1 + i); }
    }
  }
  const g = { r1: lo ?? r1, r2: hi ?? r2, c1: c1 ?? t.g.c1, c2: c2 ?? t.g.c2 };
  const cell = (r, c) => `$${colName(c)}${here && g.r1 === g.r2 ? "" : "$"}${r + 1}`;
  return `${lower(t.sheet) === lower(at.sheet) ? "" : sheetRef(t.sheet) + "!"}${cell(g.r1, g.c1)}${g.r1 === g.r2 && g.c1 === g.c2 ? "" : ":" + cell(g.r2, g.c2)}`;
}
const TABLE_RE = /"(?:[^"]|"")*"|'(?:[^']|'')*'!|([\p{L}_\\][\p{L}\p{N}_.\\?]*)?\[((?:[^\[\]']|'.|\[(?:[^\[\]']|'.)*\])*)\]/gu;
// The formula with every Table1[Amount] in it as cells. find(name, in small letters): the table; [@Amount] is one of own, the
// table the formula stands in. What names no table or no column of it stays.
export function tableRefs(s, find, at, own = null) {
  return s.replace(TABLE_RE, (m, name, inner) => {
    if (inner == null || (name == null && !/^\s*@/.test(inner))) return m;
    const t = name == null ? own : find(name.toLowerCase());
    return (t && tableCells(t, inner, at)) ?? m;
  });
}

// ---------- tokens

export const ERRORS = ["#DIV/0!", "#REF!", "#NAME?", "#VALUE!", "#N/A", "#NUM!", "#NULL!", "#SPILL!", "#CALC!", "#CYCLE!", "#ERROR!"];
const ERR_RE = /(#DIV\/0!|#REF!|#NAME\?|#VALUE!|#N\/A|#NUM!|#NULL!|#SPILL!|#CALC!|#CYCLE!|#ERROR!)/iy;
const CELL = "\\$?[A-Za-z]{1,3}\\$?[0-9]{1,7}";
const COLS = "\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}";
const ROWS = "\\$?[0-9]{1,7}:\\$?[0-9]{1,7}";
const SHEET = "(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!";
// a run of tabs (a 3D reference): Jan:Dec!C2, 'Jan 2025:Dec 2025'!C2
const SHEETS = "(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*)(?::([A-Za-z_][A-Za-z0-9_.]*))?)!";
const REF_RE = new RegExp(`(?:${SHEETS})?(?:(${CELL}(?::${CELL})?)|(${COLS})|(${ROWS}))`, "y");
// from a cell to the end of its column or row, as Google Sheets writes it: A2:A, A2:C, C2:2
const OPEN_RE = new RegExp(`(?:${SHEETS})?(${CELL}:\\$?(?:[A-Za-z]{1,3}|[0-9]{1,7}))(?![A-Za-z0-9_(.!\\\\$:])`, "y");
const SHEET_REF_ERR = new RegExp(`${SHEET}#REF!`, "iy");
// a range without the empty cells at its start (A1.:A9), its end (A1:.A9) or both (A1.:.A9)
const END = `(?:${CELL}|\\$?[A-Za-z]{1,3}|\\$?[0-9]{1,7})`;
const TRIM_RE = new RegExp(`(?:${SHEETS})?(${END})(\\.:\\.?|:\\.)(${END})(?![A-Za-z0-9_(.!\\\\$:])`, "y");
const TRIMS = [":", ".:", ":.", ".:."];
const NUM_RE = /(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/y;
const IDENT_RE = /[\p{L}_\\][\p{L}\p{N}_.\\]*/uy;
const AFTER_REF = /[A-Za-z0-9_(.!\\]/;
const PART_RE = /^(\$?)([A-Za-z]{1,3})?(\$?)([0-9]{1,7})?$/;
const at = (re, s, i) => { re.lastIndex = i; return re.exec(s); };

// One reference's parts: each end with its absolute flags.
function refParts(body) {
  const ends = body.split(":");
  return ends.map((e) => {
    const m = PART_RE.exec(e);
    return { ac: !!(m[2] && m[1]), c: m[2] ? colIndex(m[2]) : null, ar: !!(m[4] && (m[2] ? m[3] : m[1])), r: m[4] ? Number(m[4]) - 1 : null };
  });
}

// The short words a LET or a LAMBDA in this text gives a value to: A1:x is up to what x is there, not to column X.
function ownWords(s) {
  const out = new Set();
  if (/\b(?:LET|LAMBDA)\s*\(/i.test(s)) for (const m of s.matchAll(/(?<=[(,]\s*)[A-Za-z]{1,3}(?=\s*,)/g)) out.add(m[0].toLowerCase());
  return out;
}

// The book whose formulas are being read: in one with a range called End, A1:End goes to where End is and not to the end of
// column END. What reads or rewrites a book's formulas does it inside inBook(book, fn), and fn is done when it returns (it
// waits for nothing); a page, which has one book, says so once with bookHere(() => its book). A book without a list of
// names (one put together from its tabs) says nothing about them: the one it is read in still holds.
let book = () => null;
export function bookHere(is) { book = is; }
export function inBook(is, fn) {
  if (!is?.names) return fn();
  const was = book;
  book = () => is;
  try { return fn(); } finally { book = was; }
}
const SHORT = /^[A-Za-z]{1,3}$/;
const isShortName = (word) => { for (const n in book()?.names) if (n.length === word.length && n.toLowerCase() === word) return true; return false; };
// A formula whose range ends in one of the names of the book at hand, once they are gone: A1:(End). It says #NAME? then, and
// reads as before when there is an End again; as A1:End it would go to the end of column END.
export function bracketNames(text) {
  let out = "", last = 0;
  const toks = tokenize(text);
  toks.forEach((t, i) => {
    if (t.type !== "name" || toks[i - 1]?.type !== "colon" || toks[i - 2]?.kind !== "cell" || !isShortName(t.name.toLowerCase())) return;
    out += `${text.slice(last, t.start)}(${t.text})`;
    last = t.end;
  });
  return out + text.slice(last);
}
// Only the names that can be taken for a column: for what reads many formulas of one book.
export const shortNames = (of) => ({ names: Object.fromEntries(Object.entries(of?.names || {}).filter(([n]) => SHORT.test(n))) });
// What a formula that was read is kept by: its text, with the names that change how it reads.
export function readKey(text) {
  if (!text.includes(":")) return text;
  const short = Object.keys(book()?.names || {}).filter((n) => SHORT.test(n));
  return short.length ? `${short.join(" ").toLowerCase()}\n${text}` : text;
}

export function tokenize(text) {
  const s = String(text ?? "");
  const words = s.includes(":") ? ownWords(s) : null, trims = s.includes(":.") || s.includes(".:");
  const out = [];
  let i = s.startsWith("=") ? 1 : 0;
  const push = (type, start, end, extra) => { const t = { type, text: s.slice(start, end), start, end }; if (extra) Object.assign(t, extra); out.push(t); };
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\n" || ch === "\t" || ch === "\r") { let j = i; while (j < s.length && /\s/.test(s[j])) j++; push("ws", i, j); i = j; continue; }
    if (ch === '"') {
      let j = i + 1, v = "";
      for (;;) {
        if (j >= s.length) break;
        if (s[j] === '"') { if (s[j + 1] === '"') { v += '"'; j += 2; continue; } j++; break; }
        v += s[j++];
      }
      push("str", i, j, { value: v, open: s[j - 1] !== '"' || j - 1 === i });
      i = j; continue;
    }
    if (ch === "#") {
      // A1# is all that A1 spills; #REF!# is what is left of it when A1 is deleted
      const last = out.at(-1), m = at(ERR_RE, s, i);
      if (!m && last?.end === i && (last.type === "rp" || (last.type === "ref" && last.kind === "cell") || last.value === "#REF!" && last.type === "err")) { push("hash", i, i + 1); i++; continue; }
      if (m) { push("err", i, i + m[0].length, { value: m[0].toUpperCase() }); i += m[0].length; continue; }
    }
    // A reference, unless what follows makes it a name or a function (LOG10( is a function, not column LOG row 10).
    const tm = trims && at(TRIM_RE, s, i);
    if (tm) {
      const parts = refParts(`${tm[4]}:${tm[6]}`), [a, b] = parts, sheet = tm[1] != null ? tm[1].replace(/''/g, "'") : tm[2] ?? null;
      const kind = a.c != null && a.r != null ? (b.c != null && b.r != null ? "range" : "open") : a.c != null && b.r == null ? "cols" : a.r != null && b.c == null ? "rows" : null;
      if (kind && parts.every((p) => (p.c == null || (p.c >= 0 && p.c < MAX_COLS)) && (p.r == null || (p.r >= 0 && p.r < MAX_ROWS)))) {
        push("ref", i, i + tm[0].length, { sheet, ...(tm[3] != null ? { sheetTo: tm[3] } : {}), kind, parts, trim: TRIMS.indexOf(tm[5]), quoted: tm[1] != null });
        i += tm[0].length; continue;
      }
    }
    let rm = words && at(OPEN_RE, s, i);
    const last = rm && rm[4].slice(rm[4].indexOf(":") + 1).toLowerCase(), open = !!rm && !words.has(last) && !isShortName(last);
    if (!open) rm = at(REF_RE, s, i);
    if (rm) {
      const end = i + rm[0].length;
      const next = s[end] || "";
      if (!AFTER_REF.test(next)) {
        const body = rm[4] || rm[5] || rm[6];
        const parts = refParts(body);
        const quoted = rm[1] != null ? rm[1].replace(/''/g, "'") : null, cut = quoted?.indexOf(":") ?? -1;
        const sheet = quoted != null ? (cut > 0 ? quoted.slice(0, cut) : quoted) : rm[2] != null ? rm[2] : null;
        const sheetTo = cut > 0 ? quoted.slice(cut + 1) : rm[3] != null ? rm[3] : null;
        const kind = open ? "open" : rm[4] ? (parts.length > 1 ? "range" : "cell") : rm[5] ? "cols" : "rows";
        const okCols = parts.every((p) => p.c == null || (p.c >= 0 && p.c < MAX_COLS));
        const okRows = parts.every((p) => p.r == null || (p.r >= 0 && p.r < MAX_ROWS));
        if (okCols && okRows) { push("ref", i, end, { sheet, ...(sheetTo != null ? { sheetTo } : {}), kind, parts, quoted: rm[1] != null }); i = end; continue; }
      }
    }
    // A sheet name followed by #REF! (a reference that was deleted)
    const sr = (ch === "'" || /[A-Za-z_]/.test(ch)) && at(SHEET_REF_ERR, s, i);
    if (sr) { push("err", i, i + sr[0].length, { value: "#REF!" }); i += sr[0].length; continue; }
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      const m = at(NUM_RE, s, i);
      if (m) { push("num", i, i + m[0].length, { value: Number(m[0]) }); i += m[0].length; continue; }
    }
    const id = at(IDENT_RE, s, i);
    if (id) {
      const end = i + id[0].length;
      let j = end;
      while (s[j] === " ") j++;
      if (s[j] === "(") push("fn", i, end, { name: id[0].toUpperCase() });
      else if (/^(TRUE|FALSE)$/i.test(id[0])) push("bool", i, end, { value: id[0].toUpperCase() === "TRUE" });
      else push("name", i, end, { name: id[0] });
      i = end; continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>") { push("op", i, i + 2); i += 2; continue; }
    if ("+-*/^&=<>%@".includes(ch)) { push("op", i, i + 1); i++; continue; }
    if (ch === "(") { push("lp", i, i + 1); i++; continue; }
    if (ch === ")") { push("rp", i, i + 1); i++; continue; }
    if (ch === ",") { push("comma", i, i + 1); i++; continue; }
    if (ch === ";") { push("semi", i, i + 1); i++; continue; }
    if (ch === "{") { push("lb", i, i + 1); i++; continue; }
    if (ch === "}") { push("rb", i, i + 1); i++; continue; }
    if (ch === ":") { push("colon", i, i + 1); i++; continue; }
    push("bad", i, i + 1);
    i++;
  }
  return out;
}

// ---------- the parser
//
// Nodes: {t: "num"|"str"|"bool"|"err", v}, {t: "ref", sheet, r, c} (one cell), {t: "range", sheet, r1, c1, r2, c2},
// {t: "name", name, opt?}, {t: "fn", name, args}, {t: "bin", op, a, b}, {t: "neg", a}, {t: "pct", a}, {t: "arr", rows},
// {t: "call", f, args} (LAMBDA(x,x+1)(5)), {t: "spill", a} (A1#), {t: "one", a} (@A1:A9, the cell in line with the formula's),
// {t: "span", a, b} (A1:INDEX(B:B,5)), {t: "cross", a, b} (B2:B9 3:3, the cells in both), {t: "union", list} ((A1,C1:C3)).
// Precedence, lowest first: comparison, &, + -, * /, ^, unary minus, %, then the ones that join references.

export class ParseError extends Error {}
// the functions that can give cells rather than values
const REF_FNS = new Set(["INDEX", "OFFSET", "INDIRECT", "IF", "IFS", "CHOOSE", "SWITCH", "XLOOKUP"]);

export function refRange(tok) {
  const [a, b] = tok.parts;
  if (tok.kind === "cell") return { r1: a.r, c1: a.c, r2: a.r, c2: a.c };
  if (tok.kind === "range") return { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
  if (tok.kind === "open") return b.r == null ? { r1: a.r, c1: Math.min(a.c, b.c), r2: MAX_ROWS - 1, c2: Math.max(a.c, b.c) } : { r1: Math.min(a.r, b.r), c1: a.c, r2: Math.max(a.r, b.r), c2: MAX_COLS - 1 };
  if (tok.kind === "cols") return { r1: 0, c1: Math.min(a.c, b.c), r2: MAX_ROWS - 1, c2: Math.max(a.c, b.c) };
  return { r1: Math.min(a.r, b.r), c1: 0, r2: Math.max(a.r, b.r), c2: MAX_COLS - 1 };
}

// A formula as a person or an agent wrote it, in the form it is kept in: commas between arguments, points in numbers.
// dec: the decimal mark of the sheet's language. With a ; between arguments, as where numbers have a decimal comma, a
// comma between digits is that comma and {1\2;3\4} has \ between columns; without one it is only outside every function
// (=A1*1,5), as ROUND(1,5) may be either. typed: a person's own words in the page's editor, where it is also that comma
// where a second argument makes no sense: after a sum or a sign in a function that adds up (=SUM(A1*1,21)) or in one that
// takes one number (=INT(2,5)), if every comma in the formula is such a one. An agent, a file and the API write commas
// between arguments, so =SUM(A1*2,10) from them has two. The marks an Excel file puts before a newer function (_xlfn.XLOOKUP) go. A formula in that form already stays as it is
// (=SUM(A1*2;5) is kept as =SUM(A1*2, 5), so that it does).
const ADDS_UP = new Set(["SUM", "SUMPRODUCT", "AVERAGE"]), ONE_NUMBER = new Set(["ABS", "INT", "SQRT", "EXP", "LN", "SIGN"]);
export function ownForm(text, dec = ".", { typed = false, apart = false } = {}) {
  const s = String(text);
  if (!s.startsWith("=") || !(s.includes(";") || (dec === "," && s.includes(",")) || /_xl/i.test(s))) return s;
  // what is in quotes stays; each other piece with the brackets it stands in: "f" a function's, "(" a plain one, "{" an array
  const parts = [];
  const names = [];      // the function each open bracket is of, "" for another bracket
  let i = 0, stack = "", semi = false, last = "", said = "";
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"' || ch === "'") { let j = i + 1; while (j < s.length && s[j] !== ch) j++; parts.push({ s: s.slice(i, j + 1) }); i = j + 1; last = ch; continue; }
    if (ch === "(") { const of = /[\p{L}\p{N}_.)]/u.test(last); stack += of ? "f" : "("; names.push(of ? said.toUpperCase() : ""); }
    else if (ch === "{") { stack += "{"; names.push(""); }
    const word = /^[\p{L}\p{N}_.$]+/u.exec(s.slice(i, i + 300))?.[0] ?? ch;
    parts.push({ s: word, in: stack, fn: names.at(-1) ?? "", plain: true });
    if (ch === ";" && !stack.includes("{")) semi = true;
    if (ch === ")" || ch === "}") { stack = stack.slice(0, -1); names.pop(); }
    i += word.length;
    if (word.trim()) { last = word.at(-1); said = word; }
  }
  const digits = (p) => !!p?.plain && /^\d+$/.test(p.s), slashes = semi && parts.some((p) => p.plain && p.s === "\\" && p.in.includes("{"));
  // a comma (or ;) with digits on both sides, where a number is far likelier than a second argument
  const inNumber = (p, k) => {
    if (!digits(parts[k - 1]) || !/^\d+(?:[eE]\d*)?$/.test(parts[k + 1]?.plain ? parts[k + 1].s : "")) return false;
    if (!p.in.includes("f")) return true;
    if (!typed && !apart) return false;
    if (ONE_NUMBER.has(p.fn)) return true;
    let b = k - 2; while (parts[b]?.plain && !parts[b].s.trim()) b--;
    return (ADDS_UP.has(p.fn) || p.in.endsWith("(")) && !!parts[b]?.plain && /[-+*/^&=<>]/.test(parts[b].s);
  };
  if (apart) return parts.map((p, k) => (p.plain && p.s === "," && p.in.includes("f") && inNumber(p, k) ? ", " : p.s)).join("");
  const every = dec === "," && !semi && !parts.some((p) => p.plain && /^\d*\.\d+$/.test(p.s)) && parts.every((p, k) => !p.plain || p.s !== "," || p.in.includes("{") || inNumber(p, k));
  return parts.map((p, k) => {
    if (!p.plain) return p.s;
    const array = p.in.includes("{");
    if (p.s === ";") return array ? p.s : dec === "," && p.in.includes("f") && inNumber(p, k) ? ", " : ",";
    if (p.s === "," && every && !array) return ".";
    if (p.s === "\\" && array && semi) return ",";
    if (p.s === "," && /^\d+(?:[eE]\d*)?$/.test(parts[k + 1]?.plain ? parts[k + 1].s : "")) {
      const before = parts[k - 1], at = array ? semi && (slashes || dec === ",") : semi || (dec === "," && !p.in.includes("f"));
      if (at && (digits(before) || (semi && !array && before?.plain && /[-+*/^&=<>;(]/.test(before.s)))) return ".";
    }
    return p.s.replace(/^(?:_xlfn\.|_xlws\.|_xludf\.|_xlpm\.|_xleta\.)+(?=.)/i, "");
  }).join("");
}

// A kept formula as its editor shows it: where its comma between two arguments would be read as a decimal comma once it is
// typed again (=SUM(A1*2,10) in a Dutch sheet), a space after it says that it isn't.
export const editForm = (f, dec) => (dec === "," && f.includes(",") ? ownForm(f, dec, { apart: true }) : f);

// A formula kept while a decimal comma in it was taken for the one between two arguments: =SUM(B1*1,21) in a Dutch, German or
// French sheet, typed before that was read as meant, counts 21 as a number of its own. -> {f: with the number whole, two: "1,21",
// keep: the same formula with a space there, which says it is two}, or null. The formula stays as it is until somebody says.
const commas = new Map();
export function commaMeant(f, dec) {
  if (dec !== "," || typeof f !== "string" || !/\d,\d/.test(f)) return null;
  let was = commas.get(f);
  if (was === undefined) {
    const one = ownForm(f, dec, { typed: true }), at = one !== f && one.length === f.length ? [...f].findIndex((ch, i) => ch !== one[i]) : -1;
    was = at < 0 ? null : { f: one, two: /\d*$/.exec(f.slice(0, at))[0] + "," + /^\d*/.exec(f.slice(at + 1))[0], keep: editForm(f, dec) };
    if (commas.size > 5000) commas.clear();
    commas.set(f, was);
  }
  return was;
}

// "A2:A" or "C2:2" as text -> its range, or null.
export function parseOpen(s) { const [t, more] = tokenize(`=${String(s).trim()}`); return t?.kind === "open" && !more ? refRange(t) : null; }

// What a formula has that doesn't belong there, with the way it goes for the two that come up most.
const odd = (t) => `unexpected ${t.text}${t.text === ";" ? " (arguments go with commas)" : t.text === "[" ? " (no table and column of that name: give the cells, like B2:B9)" : ""}`;
// written: a reference's node has it as it was typed too (as: "$E$1"), for who writes a part of the formula again.
export function parse(text, { written = false } = {}) {
  const all = tokenize(text), toks = all.filter((t) => t.type !== "ws");
  const apart = new Set();      // what stands after a space
  all.forEach((t, i) => { if (all[i - 1]?.type === "ws") apart.add(t); });
  let p = 0;
  const peek = () => toks[p];
  const take = () => toks[p++];
  const isOp = (t, ...ops) => t && t.type === "op" && ops.includes(t.text);
  const expect = (type) => { const t = take(); if (!t || t.type !== type) throw new ParseError(`expected ${type === "rp" ? ")" : type}`); return t; };

  function compare() {
    let a = concat();
    while (isOp(peek(), "=", "<>", "<", ">", "<=", ">=")) { const op = take().text; a = { t: "bin", op, a, b: concat() }; }
    return a;
  }
  function concat() {
    let a = add();
    while (isOp(peek(), "&")) { take(); a = { t: "bin", op: "&", a, b: add() }; }
    return a;
  }
  function add() {
    let a = mul();
    while (isOp(peek(), "+", "-")) { const op = take().text; a = { t: "bin", op, a, b: mul() }; }
    return a;
  }
  function mul() {
    let a = pow();
    while (isOp(peek(), "*", "/")) { const op = take().text; a = { t: "bin", op, a, b: pow() }; }
    return a;
  }
  function pow() {
    let a = unary();
    while (isOp(peek(), "^")) { take(); a = { t: "bin", op: "^", a, b: unary() }; }
    return a;
  }
  function unary() {
    if (isOp(peek(), "-")) { take(); return { t: "neg", a: unary() }; }
    if (isOp(peek(), "+")) { take(); return unary(); }
    return postfix();
  }
  function postfix() {
    let a = joined();
    while (isOp(peek(), "%")) { take(); a = { t: "pct", a }; }
    return a;
  }
  const isRef = (n) => ["ref", "range", "name", "span", "cross", "union", "spill"].includes(n.t) || (n.t === "fn" && REF_FNS.has(n.name));
  function joined() {
    let a = spanned();
    while (isRef(a) && apart.has(peek()) && (peek().type === "ref" || ((peek().type === "name" || (peek().type === "fn" && REF_FNS.has(peek().name)))))) a = { t: "cross", a, b: spanned() };
    return a;
  }
  function spanned() {
    let a = called();
    while (peek()?.type === "colon") { take(); a = { t: "span", a, b: called() }; }
    return a;
  }
  function called() {
    let a = primary();
    for (;;) {
      if (peek()?.type === "hash") { take(); a = { t: "spill", a }; }
      else if (peek()?.type === "lp" && !apart.has(peek()) && ["fn", "call", "group", "name"].includes(a.t)) { take(); a = { t: "call", f: a, args: argList() }; }
      else return a.t === "group" ? a.a : a;
    }
  }
  function argList() {
    const args = [];
    if (peek()?.type === "rp") { take(); return args; }
    for (;;) {
      if (peek()?.type === "comma" || peek()?.type === "rp") args.push({ t: "blank" });
      else args.push(compare());
      const n = take();
      if (!n) throw new ParseError("missing )");
      if (n.type === "rp") return args;
      if (n.type !== "comma") throw new ParseError(odd(n));
    }
  }
  const constant = (e) => ["num", "str", "bool", "err"].includes(e.t) || (e.t === "neg" && constant(e.a));
  function primary() {
    const t = take();
    if (!t) throw new ParseError("the formula ends too soon");
    if (t.type === "num") return { t: "num", v: t.value };
    if (t.type === "str") return { t: "str", v: t.value };
    if (t.type === "bool") return { t: "bool", v: t.value };
    if (t.type === "err") return { t: "err", v: t.value };
    if (t.type === "ref") {
      const g = refRange(t);
      const to = { ...(t.sheetTo != null ? { sheetTo: t.sheetTo } : {}), ...(written ? { as: refTokenText({ ...t, trim: 0 }) } : {}) };
      if (t.kind === "cell") return { t: "ref", sheet: t.sheet, ...to, r: g.r1, c: g.c1 };
      const range = { t: "range", sheet: t.sheet, ...to, ...g }, how = { t: "num", v: t.trim };
      return t.trim ? { t: "fn", name: "TRIMRANGE", args: [range, how, how] } : range;
    }
    if (t.type === "name") return { t: "name", name: t.name };
    if (t.type === "fn") {
      expect("lp");
      return { t: "fn", name: t.name, args: argList() };
    }
    if (t.type === "lp") {
      const e = compare();
      if (peek()?.type !== "comma") { expect("rp"); return { t: "group", a: e }; }
      const list = [e];
      while (peek()?.type === "comma") { take(); list.push(compare()); }
      expect("rp");
      if (!list.every(isRef)) throw new ParseError("unexpected ,");
      return { t: "union", list };
    }
    if (isOp(t, "@")) return { t: "one", a: called() };
    // an argument a LAMBDA can do without: [name]
    if (t.text === "[" && peek()?.type === "name" && toks[p + 1]?.text === "]") { const n = take(); take(); return { t: "name", name: n.name, opt: true }; }
    if (t.type === "lb") {
      const rows = [[]];
      let made = false;
      for (;;) {
        const n = peek();
        if (!n) throw new ParseError("missing }");
        if (n.type === "rb") { take(); break; }
        if (n.type === "comma") { take(); continue; }
        if (n.type === "semi") { take(); rows.push([]); continue; }
        const e = compare();
        if (!constant(e)) made = true;
        rows[rows.length - 1].push(e);
      }
      // {A2:A3;A4:A5} and {A2:A9,C2:C9*2}: ranges put under and beside each other, as Google Sheets has it
      const put = (name, args) => (args.length === 1 ? args[0] : { t: "fn", name, args });
      return made ? put("VSTACK", rows.filter((r) => r.length).map((r) => put("HSTACK", r))) : { t: "arr", rows };
    }
    throw new ParseError(odd(t));
  }

  if (!toks.length) throw new ParseError("the formula is empty");
  const ast = compare();
  if (p < toks.length) throw new ParseError(odd(toks[p]));
  return ast;
}

// ---------- rewriting references, keeping everything else as typed

function partText(p) {
  return (p.c != null ? (p.ac ? "$" : "") + colName(p.c) : "") + (p.r != null ? (p.ar ? "$" : "") + (p.r + 1) : "");
}
export function refTokenText(tok) {
  const both = tok.sheetTo != null && `${tok.sheet}:${tok.sheetTo}`;
  const sheet = both ? (sheetRef(tok.sheet) === tok.sheet && sheetRef(tok.sheetTo) === tok.sheetTo ? both : `'${both.replace(/'/g, "''")}'`) + "!" : tok.sheet != null ? sheetRef(tok.sheet) + "!" : "";
  return sheet + tok.parts.map(partText).join(TRIMS[tok.trim || 0]);
}

// fn(tok) -> new text for the reference, or undefined to keep it.
export function rewriteRefs(text, fn) {
  const s = String(text);
  if (!s.startsWith("=")) return s;
  let out = "", last = 0;
  for (const t of tokenize(s)) {
    if (t.type !== "ref") continue;
    const nt = fn(t);
    if (nt == null) continue;
    out += s.slice(last, t.start) + nt;
    last = t.end;
  }
  return out + s.slice(last);
}

// A formula copied dr rows down and dc columns right: relative parts move; a part pushed off the sheet is #REF!.
export function moveFormula(text, dr, dc) {
  if (!dr && !dc) return text;
  return rewriteRefs(text, (t) => {
    let bad = false;
    const parts = t.parts.map((p) => {
      const q = { ...p };
      if (q.r != null && !q.ar) { q.r += dr; if (q.r < 0 || q.r >= MAX_ROWS) bad = true; }
      if (q.c != null && !q.ac) { q.c += dc; if (q.c < 0 || q.c >= MAX_COLS) bad = true; }
      return q;
    });
    if (bad) return (t.sheet != null ? sheetRef(t.sheet) + "!" : "") + "#REF!";
    return refTokenText({ ...t, parts });
  });
}

// A formula copied from the cell `from` to the cell `to` with its block turned, rows to columns (Paste special, Transposed),
// as Excel does it: a cell two to the left of the formula is two above it now, A:A is a row, $A$1 stays. A reference
// fixed one way only ($A1), or a range with one end fixed ($B$2:B5), would read other cells either way it was turned: it
// goes on reading the ones it read.
export function turnFormula(text, from, to) {
  return rewriteRefs(text, (t) => {
    if (t.parts.some((p) => p.ar || p.ac)) return undefined;
    const parts = t.parts.map((p) => ({ ac: false, ar: false, r: p.c == null ? null : to.r + p.c - from.c, c: p.r == null ? null : to.c + p.r - from.r }));
    if (parts.some((p) => (p.r != null && (p.r < 0 || p.r >= MAX_ROWS)) || (p.c != null && (p.c < 0 || p.c >= MAX_COLS)))) return (t.sheet != null ? sheetRef(t.sheet) + "!" : "") + "#REF!";
    return refTokenText({ ...t, parts });
  });
}

// ---------- rows or columns put in, taken out or moved. A shift is {axis, at, count}: count > 0 put in, < 0 taken out;
// with to as well, the count ones at at go in front of the one that was at to.

// Where index i is after it; null when it was taken out.
export function shiftIndex(i, at, count, to = null) {
  if (to != null) {
    if (i >= at && i < at + count) return to <= at ? to + i - at : to - count + i - at;
    return to <= at ? (i >= to && i < at ? i + count : i) : i >= at + count && i < to ? i - count : i;
  }
  if (count > 0) return i >= at ? i + count : i;
  return i >= at - count ? i + count : i >= at ? null : i;
}
// Where lo to hi is after a move. It goes along when all of it moves, stays when rows only change places in it, takes
// in what lands between its ends, and else is what did not move of it.
export function moveSpan(lo, hi, at, count, to) {
  const end = at + count, f = (i) => shiftIndex(i, at, count, to), first = lo >= at && lo < end ? end : lo, last = hi >= at && hi < end ? at - 1 : hi;
  if (first > last) return [f(lo), f(hi)];
  return at >= lo && end - 1 <= hi && to >= lo && to <= hi + 1 ? [lo, hi] : [f(first), f(last)];
}

// The formula after a shift of the sheet named sheet. here: the name of the sheet the formula sits on (its plain
// references point there).
export function shiftFormula(text, { sheet, axis, at, count, to = null, here }) {
  return rewriteRefs(text, (t) => {
    // (a run of tabs, Jan:Dec!C2, stays as it is: rows put in on one tab don't move what the others hold)
    const target = t.sheet != null ? t.sheet : here;
    if (t.sheetTo != null || String(target).toLowerCase() !== String(sheet).toLowerCase()) return undefined;
    const key = axis === "rows" ? "r" : "c";
    if (t.kind === (axis === "rows" ? "cols" : "rows")) return undefined;   // whole columns don't move on rows
    const parts = t.parts.map((p) => ({ ...p }));
    const prefix = t.sheet != null ? sheetRef(t.sheet) + "!" : "";
    // A2:A has a first row and no last one: what is taken out of it leaves the rest
    if (t.kind === "open" && parts[1][key] == null) {
      const p = parts[0], i = to != null ? moveSpan(p[key], key === "r" ? MAX_ROWS - 1 : MAX_COLS - 1, at, count, to)[0] : shiftIndex(p[key], at, count) ?? at;
      if (i === p[key]) return undefined;
      p[key] = i;
      return i >= (key === "r" ? MAX_ROWS : MAX_COLS) ? prefix + "#REF!" : refTokenText({ ...t, parts });
    }
    if (to != null) {
      if (t.kind === "cell") { const i = shiftIndex(parts[0][key], at, count, to); if (i === parts[0][key]) return undefined; parts[0][key] = i; return refTokenText({ ...t, parts }); }
      const [a, b] = parts[0][key] <= parts[1][key] ? parts : [parts[1], parts[0]], [lo, hi] = moveSpan(a[key], b[key], at, count, to);
      if (lo === a[key] && hi === b[key]) return undefined;
      a[key] = lo; b[key] = hi;
      return refTokenText({ ...t, parts });
    }
    if (count > 0) {
      let changed = false;
      if (parts.length === 1 || t.kind === "cell") {
        const p = parts[0];
        if (p[key] != null && p[key] >= at) { p[key] += count; changed = true; }
      } else {
        const [a, b] = parts;
        const lo = Math.min(a[key], b[key]), hi = Math.max(a[key], b[key]);
        // A range grows when rows go in inside it; it moves when they go in above it.
        for (const p of [a, b]) {
          if (p[key] == null) continue;
          if (p[key] === lo && lo >= at) { p[key] += count; changed = true; }
          else if (p[key] === hi && hi >= at) { p[key] += count; changed = true; }
        }
      }
      if (!changed) return undefined;
      if (parts.some((p) => p[key] != null && p[key] >= (key === "r" ? MAX_ROWS : MAX_COLS))) return prefix + "#REF!";
      return refTokenText({ ...t, parts });
    }
    const n = -count, end = at + n;           // [at, end) deleted
    if (t.kind === "cell") {
      const p = parts[0];
      if (p[key] >= end) { p[key] -= n; return refTokenText({ ...t, parts }); }
      if (p[key] >= at) return prefix + "#REF!";
      return undefined;
    }
    const [a, b] = parts;
    const first = a[key] <= b[key] ? a : b, second = first === a ? b : a;
    let lo = first[key], hi = second[key];
    if (lo >= at && hi < end) return prefix + "#REF!";
    const nlo = lo >= end ? lo - n : lo >= at ? at : lo;
    const nhi = hi >= end ? hi - n : hi >= at ? at - 1 : hi;
    if (nlo === lo && nhi === hi) return undefined;
    first[key] = nlo; second[key] = nhi;
    return refTokenText({ ...t, parts });
  });
}

// A run of shifts of one kind at once (viewer/sheet-ops.js shiftRun), the same as one block at a time: marks, sorted, are
// the rows (or columns) taken out, or with put where the new ones are after. index(i): where i goes; null when it went.
export function runIndex(marks, put = false) {
  const count = (list, x, orEqual) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (orEqual ? list[m] <= x : list[m] < x) lo = m + 1; else hi = m; } return lo; };
  if (!put) { const gone = new Set(marks); return (i) => (gone.has(i) ? null : i - count(marks, i, false)); }
  const before = marks.map((p, k) => p - k);          // a new one goes in front of what was at p - k
  return (i) => i + count(before, i, true);
}
export function shiftFormulaRun(text, { sheet, axis, here, marks, put = false, index = runIndex(marks, put) }) {
  const gone = put ? null : new Set(marks), key = axis === "rows" ? "r" : "c", max = key === "r" ? MAX_ROWS : MAX_COLS;
  const kept = (i, step) => { while (gone.has(i)) i += step; return i; };
  return rewriteRefs(text, (t) => {
    // (a run of tabs, Jan:Dec!C2, stays as it is: rows put in on one tab don't move what the others hold)
    const target = t.sheet != null ? t.sheet : here;
    if (t.sheetTo != null || String(target).toLowerCase() !== String(sheet).toLowerCase()) return undefined;
    if (t.kind === (axis === "rows" ? "cols" : "rows")) return undefined;
    const parts = t.parts.map((p) => ({ ...p }));
    const prefix = t.sheet != null ? sheetRef(t.sheet) + "!" : "";
    let changed = false;
    const set = (p, i) => { if (i !== p[key]) { p[key] = i; changed = true; } };
    if (put) {
      for (const p of parts.length === 1 || t.kind === "cell" ? [parts[0]] : parts) if (p[key] != null) set(p, index(p[key]));
      if (!changed) return undefined;
      return parts.some((p) => p[key] != null && p[key] >= max) ? prefix + "#REF!" : refTokenText({ ...t, parts });
    }
    if (t.kind === "cell") { const i = index(parts[0][key]); if (i == null) return prefix + "#REF!"; set(parts[0], i); return changed ? refTokenText({ ...t, parts }) : undefined; }
    const [a, b] = parts;
    if (t.kind === "open" && b[key] == null) { set(a, index(kept(a[key], 1))); return changed ? refTokenText({ ...t, parts }) : undefined; }
    if (!b || a[key] == null || b[key] == null) return undefined;
    const first = a[key] <= b[key] ? a : b, second = first === a ? b : a, lo = kept(first[key], 1), hi = kept(second[key], -1);
    if (lo > hi) return prefix + "#REF!";
    set(first, index(lo)); set(second, index(hi));
    return changed ? refTokenText({ ...t, parts }) : undefined;
  });
}

// A sheet renamed: formulas that name it follow.
export function renameSheetIn(text, from, to) {
  return rewriteRefs(text, (t) => {
    const low = String(from).toLowerCase(), first = t.sheet?.toLowerCase() === low, last = t.sheetTo?.toLowerCase() === low;
    if (t.sheet == null || (!first && !last)) return undefined;
    return refTokenText({ ...t, ...(first ? { sheet: to } : {}), ...(last ? { sheetTo: to } : {}) });
  });
}

// A sheet deleted: references to it become #REF!.
export function dropSheetIn(text, name) {
  return rewriteRefs(text, (t) => {
    const low = String(name).toLowerCase();
    if (t.sheet == null || (t.sheet.toLowerCase() !== low && t.sheetTo?.toLowerCase() !== low)) return undefined;
    return "#REF!";
  });
}

// The references in a formula, for colouring them while it is typed: [{start, end, sheet, range}] in order.
export function refsIn(text) {
  const out = [];
  for (const t of tokenize(text)) if (t.type === "ref") out.push({ start: t.start, end: t.end, sheet: t.sheet, range: refRange(t), text: t.text });
  return out;
}
