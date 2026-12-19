// OpenRender sheets: CSV and tab-separated text in and out. Shared by the page (copy and paste) and the server
// (import and export).

// Excel's own first line, sep=; says what separates the cells and is no row.
const SEP_LINE = /^\uFEFF?\s*"?sep=([^\w\s"]|\t)"?[,;\t ]*(?:\r\n?|\n|$)/i;

// The delimiter a text uses: what a sep= line says, else tab, comma or semicolon, whichever its first line with something
// in it has most of outside quotes (which may hold line breaks).
export function sniff(text) {
  const s = String(text), sep = SEP_LINE.exec(s);
  if (sep) return sep[1];
  let q = false, any = false;
  const n = { "\t": 0, ",": 0, ";": 0 };
  for (const ch of s) {
    if (ch === '"') { q = !q; any = true; } else if (q) continue;
    else if (ch === "\n" || ch === "\r") { if (any) break; } else if (ch in n) { n[ch]++; any = true; } else if (ch.trim() && ch !== "\uFEFF") any = true;
  }
  return n["\t"] ? "\t" : n[";"] > n[","] ? ";" : ",";
}

// Rows of fields. Quotes may hold delimiters, line breaks and doubled quotes.
export function parseDelimited(text, delim) {
  const s = (delim ? String(text) : String(text).replace(SEP_LINE, "")).replace(/^\uFEFF/, "");
  delim ||= sniff(text);
  const rows = [];
  let row = [], f = "", q = false, i = 0, quoted = false;
  while (i < s.length) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
      f += ch; i++; continue;
    }
    if (ch === '"' && f === "") { q = true; quoted = true; i++; continue; }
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
// For a sheet, where a ' in front is how a text that looks like a formula is typed: that one stays.
export const importCell = (s) => { const t = unguardCell(s); return typeof s === "string" && s[0] === "'" && t[0] !== "'" ? "'" + t : t; };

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
