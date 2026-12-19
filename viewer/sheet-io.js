// OpenRender sheets: CSV and tab-separated text in and out. Shared by the page (copy and paste) and the server
// (import and export).

// The delimiter a text uses: tab, comma or semicolon, whichever its first line has most of outside quotes.
export function sniff(text) {
  const line = String(text).split(/\r?\n/, 1)[0] || "";
  let q = false;
  const n = { "\t": 0, ",": 0, ";": 0 };
  for (const ch of line) { if (ch === '"') q = !q; else if (!q && ch in n) n[ch]++; }
  return n["\t"] ? "\t" : n[";"] > n[","] ? ";" : ",";
}

// Rows of fields. Quotes may hold delimiters, line breaks and doubled quotes.
export function parseDelimited(text, delim = sniff(text)) {
  const s = String(text).replace(/^﻿/, "");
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
