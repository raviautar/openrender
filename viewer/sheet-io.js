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

export function toDelimited(rows, delim = ",") {
  const needs = new RegExp(`["\\r\\n${delim === "\t" ? "\\t" : delim}]`);
  return rows.map((r) => r.map((v) => {
    const s = v == null ? "" : String(v);
    return needs.test(s) || (delim === "," && /^\s|\s$/.test(s) && s.trim() !== s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delim)).join(delim === "\t" ? "\n" : "\r\n") + (delim === "\t" ? "" : "\r\n");
}
