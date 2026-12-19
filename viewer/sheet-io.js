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
// gets a ' in front, which they and our own import read as "this is text". A plain negative number, amount, percent or
// time stays as it is (-5, -$1,234.50, -12%, -1:30).
const RISKY = /^[\s]*[=+\-@\uff1d\uff0b\uff0d\uff20]/;
const PLAIN = /^\s*[+-]?\s?[$€£¥]?\s?[+-]?(\d[\d\s.,:]*|[.,]\d+)(e[+-]?\d+)?\s?[%$€£¥]?\s*$/i;
const risky = (s) => RISKY.test(s) && !(s.length <= 64 && PLAIN.test(s));
export const guardCell = (s) => (risky(s) ? "'" + s : s);
// ...and back: only a ' that guards something is taken off ('tis stays).
export const unguardCell = (s) => (typeof s === "string" && s[0] === "'" && risky(s.slice(1)) ? s.slice(1) : s);

export function toDelimited(rows, delim = ",") {
  const needs = new RegExp(`["\\r\\n${delim === "\t" ? "\\t" : delim}]`);
  return rows.map((r) => r.map((v) => {
    const s = v == null ? "" : guardCell(String(v));
    return needs.test(s) || (delim === "," && /^\s|\s$/.test(s) && s.trim() !== s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delim)).join(delim === "\t" ? "\n" : "\r\n") + (delim === "\t" ? "" : "\r\n");
}
