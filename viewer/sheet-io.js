// OpenRender sheets: CSV and tab-separated text in and out. Shared by the page (copy and paste) and the server
// (import and export).
import { dateKind, fromSerial } from "./sheet-format.js";

// Excel's own first line, sep=; says what separates the cells and is no row.
const SEP_LINE = /^\uFEFF?\s*"?sep=([^\w\s"]|\t)"?[,;\t ]*(?:\r\n?|\n|$)/i;

// The delimiter a text uses: what a sep= line says, else tab, comma or semicolon, whichever its first line with something
// in it has most of outside quotes (which may hold line breaks). A first line with none of them may be a title above the
// rows: then the lines after it say, when every one has as many as the next. A first line with commas and semicolons both
// (Datum;Bedrag, EUR) is cut at the one more of the lines after it have as many of; when that is the same, at the semicolon if its
// own commas have a space behind them and those under it stand between digits (12,50).
export function sniff(text) {
  const s = String(text), sep = SEP_LINE.exec(s);
  if (sep) return sep[1];
  const none = () => ({ "\t": 0, ",": 0, ";": 0, tight: false, loose: false });      // tight: a comma without a space behind it; loose: one not between digits
  let q = false, any = false, n = none();
  const lines = [], best = (c) => (c["\t"] ? "\t" : c[";"] > c[","] ? ";" : ","), of = (c) => c["\t"] + c[","] + c[";"], both = (c) => !c["\t"] && c[","] > 0 && c[";"] > 0;
  const cut = ([a, ...rest]) => {
    if (!both(a) || !rest.length) return best(a);
    const same = (d) => rest.filter((c) => c[d] === a[d]).length, semi = same(";"), comma = same(",");
    if (Math.max(semi, comma) * 2 <= rest.length) return best(a);
    return semi !== comma ? (semi > comma ? ";" : ",") : a.tight || rest.some((c) => c.loose) ? best(a) : ";";
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { q = !q; any = true; } else if (q) continue;
    else if (ch === "\n" || ch === "\r") {
      if (any) { lines.push(n); if ((of(lines[0]) && !both(lines[0])) || lines.length > 20) break; }
      any = false; n = none();
    } else if (ch === "\t" || ch === "," || ch === ";") {
      n[ch]++; any = true;
      if (ch === ",") { if (s[i + 1] !== " ") n.tight = true; if (!/\d/.test(s[i - 1] || "") || !/\d/.test(s[i + 1] || "")) n.loose = true; }
    } else if (ch.trim() && ch !== "\uFEFF") any = true;
  }
  if (any && lines.length <= 20 && (!lines.length || !of(lines[0]) || both(lines[0]))) lines.push(n);
  if (!lines.length) return best(n);
  const first = lines.findIndex(of), d = first > 0 ? cut(lines.slice(first)) : null;
  return d && lines.length > first + 1 && lines.slice(first).every((c) => c[d] === lines[first][d]) ? d : cut(lines);
}

// Rows of fields. Quotes may hold delimiters, line breaks and doubled quotes. One that is never closed (a file cut off,
// a 5" that starts a cell) takes all the rest of the file into its cell; with seen it is a mark like any other instead, and
// seen.open is the row it is in, for whoever brings the file in to say so.
export function parseDelimited(text, delim, seen = null) {
  const s = (delim ? String(text) : String(text).replace(SEP_LINE, "")).replace(/^\uFEFF/, "");
  delim ||= sniff(text);
  const rows = [];
  let row = [], f = "", q = false, i = 0, quoted = false, from = 0, back = 0;
  while (i < s.length || (q && seen && back <= s.length * 3)) {
    if (i >= s.length) { seen.open ??= rows.length + 1; back += s.length - from; q = quoted = false; f = '"'; i = from + 1; continue; }
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
      f += ch; i++; continue;
    }
    if (ch === '"' && f === "") { q = true; quoted = true; from = i; i++; continue; }
    if (ch === delim) { row.push(f); f = ""; quoted = false; i++; continue; }
    if (ch === "\r" || ch === "\n") {
      row.push(f); rows.push(row); row = []; f = ""; quoted = false;
      i += ch === "\r" && s[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    f += ch; i++;
  }
  if (f !== "" || quoted || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// Excel, Numbers and Google Sheets run a cell of a CSV that starts with = + - or @ as a formula, so a text that does
// gets a ' in front, which stops that (some show the '); our own import takes it off again. So does what follows a ;,
// a tab or a line break inside a text: where ; separates a CSV's cells (Excel in German, Dutch or French) it starts a cell too.
// What can't do anything stays as it is: plain numbers, amounts and times (-5, -$1,234.50, -12.3K, -5 kr, -1:30),
// a phone number, a dash on its own, "- a list item" and @a.name.
const RISKY = /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]/;
const PLAIN = /^[+-]?\s?\p{Sc}?\s?[+-]?(\d[\d\s.,:]*|[.,]\d+)(e[+-]?\d+)?\s?[%\p{L}\p{Sc}]{0,4}$/iu;
const INERT = /^([+-]+|\+[\d\s().-]+|[+-]{1,2}\s[^=(|!]*|@[\p{L}\d_][\p{L}\d_.-]*)$/u;
const risky = (s) => {
  if (!RISKY.test(s)) return false;
  const t = s.trim();
  return !(t.length <= 64 && PLAIN.test(t)) && !INERT.test(t);
};
const perPart = (s, f) => (/[;\t\r\n]/.test(s) ? s.split(/([;\t\r\n])/).map((x, i) => (i % 2 ? x : f(x))).join("") : f(s));
export const guardCell = (s) => perPart(s, (x) => (risky(x) ? "'" + x : x));
// ...and back: only a ' that guards something is taken off ('tis stays).
export const unguardCell = (s) => (typeof s === "string" && s.includes("'") ? perPart(s, (x) => (x[0] === "'" && risky(x.slice(1)) ? x.slice(1) : x)) : s);
// For a sheet, where a ' in front is how a text is typed: the one of a text that looks like a formula stays, and a code that
// a number can't hold gets one: 0031 would come in as 31, and a card's sixteen digits with the last ones changed.
// So does a phone number (+31612345678 would lose its +), and a word that starts with one ('s-Hertogenbosch, 't Hof).
const CODE = /^\s*(0\d+|\d{16,}|\+\d{10,15})\s*$/, WORD = /^'\p{L}/u;
export const importCell = (s) => {
  if (typeof s === "string" && (CODE.test(s) || WORD.test(s))) return "'" + s;
  const t = unguardCell(s);
  return typeof s === "string" && s[0] === "'" && t[0] !== "'" ? "'" + t : t;
};

// A CSV somebody saves says which letters it is written in (a byte order mark) when it has more than plain ones: without it
// Excel shows € as â‚¬.
export const csvFile = (text) => (/[^\x00-\x7f]/.test(text) ? "\ufeff" + text : text);

// A day in a CSV: 2026-04-03 (with its time, 2026-04-03 09:30). 03-04-2026 is 3 April in a Dutch Excel and 4 March in an
// English one; the year first reads as the same day in both, and in our own import. null for what isn't a day.
export function csvDay(shown) {
  if (typeof shown?.value !== "number" || dateKind(shown.fmt) !== "date") return null;
  const p2 = (n) => String(n).padStart(2, "0"), t = fromSerial(shown.value), d = `${t.y}-${p2(t.m)}-${p2(t.d)}`;
  return /h/i.test(String(shown.fmt).replace(/"[^"]*"/g, "")) ? `${d} ${p2(t.H)}:${p2(t.M)}${t.S ? `:${p2(t.S)}` : ""}` : d;
}
export function toDelimited(rows, delim = ",") {
  const needs = delim === "\t" ? /["\r\n\t]/ : /["\r\n\t,;]/;
  return rows.map((r) => r.map((v) => {
    const s = v == null ? "" : guardCell(String(v));
    return needs.test(s) || (delim === "," && /^\s|\s$/.test(s) && s.trim() !== s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delim)).join(delim === "\t" ? "\n" : "\r\n") + (delim === "\t" ? "" : "\r\n");
}

// What a cell is, beside what it shows, in the HTML table a copy puts on the clipboard: the attributes of its <td>, and
// the cell they give back in another sheet ({v, fmt?}; null for a table from elsewhere).
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const copiedCell = (v, fmt) => (v == null || v === "" || typeof v === "object" ? "" : ` data-or-v="${attr(JSON.stringify(v))}"${fmt && fmt !== "General" ? ` data-or-f="${attr(fmt)}"` : ""}`);
export function pastedCell(v, fmt) {
  let x; try { x = JSON.parse(v); } catch { return null; }
  if (!["string", "number", "boolean"].includes(typeof x) || (typeof x === "number" && !Number.isFinite(x))) return null;
  return { v: x, ...(typeof fmt === "string" && fmt && fmt.length <= 200 ? { fmt } : {}) };
}
