// OpenRender sheets: one reading of a table from any cell of it, for the chart, the pivot, colour rules and the dashboard
// (lib/turn-sheet.mjs), as sort reads it (viewer/sheet-lines.js): from its names row down, carried on past an empty row
// and past rows that add up the rows above ("Q1 subtotal", a SUM), while the rows under them are more of the same.
//
//   goesOn(engine, sid, g, r, {again}) -> the last row of more of the same rows under g (names row first) past the empty
//                                         row r, or -1. again: g already carries on past an empty row once
//   carriesOn(engine, sid, g, r) -> the last row of more of the same rows right under g from row r on, past rows that
//                                   add up ("Q1 subtotal"), with no empty row between; -1 when what stands there is other
//   tableFrom(engine, sid, sheet, r, c) -> the whole table around the cell, from its names row: {r1, c1, r2, c2}
//   dataRows(engine, sid, sheet, g, from) -> the rows of g from `from` on that are data: no empty row, no row of totals
//   textDay(v, locale, dmy) -> a date typed as text ("28-03-2026", "2026-03-28") as the day it is (a serial), or null
//   sameName(t) -> one key for names that differ only in capitals and spaces ("north", " North ")
//   spellings(values) -> Map(sameName -> the way to show it) for the names written in more than one way
//   tidyColumn(values, dayFmt, locale, isDay) -> a column as a dashboard reads it, numbers kept as text read as numbers (dayFmt: the format its dates show in,
//                                                or null; isDay(i): that cell is a date, shown as its text)

import { TOTAL } from "./sheet-op-parts.js";
import { isPercentFormat, formatValue, textDay } from "./sheet-format.js";

export { textDay };
import { regionAround, totalsRow } from "./sheet-ops.js";
import { headedBlock } from "./sheet-lines.js";

// a number kept as text ("950", "1.234,50"), read as one where the rows are numbers (tidyColumn); not one with a 0 in
// front (a code). Which mark is the decimal one: what the column's other numbers as text show ("1,5" can only be one
// and a half), else the sheet's language; "1,500" where the column shows both can be read two ways, and stays text.
const MARKED = /^[-+]?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:([.,])\d{3})+)(?:([.,])\d+)?$/;
function textNumber(t, mark) {
  const s = String(t).trim(), m = MARKED.exec(s);
  if (!m || (m[1] && m[2] && m[1] === m[2])) return null;
  const group = m[1] || "", dec = m[2] || "";
  // one mark, three digits after it, once: a thousands mark or a decimal one, as the column has it
  const one = !group && dec && /^[-+]?[1-9]\d{0,2}[.,]\d{3}$/.test(s);
  const asDec = group ? dec || (group === "," ? "." : ",") : one ? mark : dec;
  if (!asDec && !dec) return Number(s);
  if (one && !mark) return undefined;
  const sep = asDec === "," ? "." : ",";
  if (s.includes(asDec) && s.split(asDec).length > 2) return null;
  if (group && group !== sep) return null;
  return Number(s.split(sep).join("").replace(",", "."));
}
// the decimal mark a column's numbers as text show, by those that can only be read one way; null when they show both
function markOf(texts, locale) {
  let comma = 0, dot = 0;
  for (const t of texts) {
    const s = String(t).trim(), m = MARKED.exec(s);
    if (!m || /^[-+]?[1-9]\d{0,2}[.,]\d{3}$/.test(s)) continue;
    const dec = m[2] || (m[1] ? (m[1] === "," ? "." : ",") : "");
    if (dec === ",") comma++; else if (dec === ".") dot++;
  }
  if (comma && dot) return null;
  if (comma) return ",";
  if (dot) return ".";
  let own = ".";
  try { own = (1.5).toLocaleString(locale || "en-US").includes(",") ? "," : "."; } catch {}
  return own;
}
export const sameName = (t) => String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// Of names written in more than one way, the one to show: the way most write it; on a tie "West" over "WEST" and "west".
// -> Map(sameName -> that way), only for the names written in more than one way
export function spellings(values) {
  const ways = new Map();
  for (const v of values) { if (typeof v !== "string" || !v.trim()) continue; const k = sameName(v), w = ways.get(k) || new Map(); w.set(v.trim(), (w.get(v.trim()) || 0) + 1); ways.set(k, w); }
  const looks = (t) => (/^\p{Lu}/u.test(t) && t !== t.toUpperCase() ? 1 : 0), one = new Map();
  for (const [k, w] of ways) if (w.size > 1 || [...w.keys()].some((t) => t !== t.trim())) one.set(k, [...w].sort((a, b) => b[1] - a[1] || looks(b[0]) - looks(a[0]))[0][0]);
  return one;
}

export function goesOn(engine, sid, g, r, { again = false } = {}) {
  const b = engine.bounds(sid), locale = (typeof engine.locale === "string" && engine.locale) || "en-US";
  const kind = (k, c) => {
    const v = engine.value(sid, k, c);
    if (v == null || v === "") return null;
    if (typeof v === "number") return isPercentFormat(engine.show(sid, k, c).fmt) ? "%" : "n";
    if (typeof v === "string") return !v.trim() ? null : textDay(v, locale) != null || MARKED.test(v.trim()) ? "n" : "w";
    return "?";
  };
  const empty = (k) => { for (let c = g.c1; c <= g.c2; c++) if (kind(k, c)) return false; return true; };
  if (r + 1 >= b.rows || r - g.r1 < 2 || !empty(r) || empty(r + 1)) return -1;
  let e = r + 1; while (e + 1 < b.rows && !empty(e + 1)) e++;
  const said = (k) => { const w = []; for (let c = g.c1; c <= g.c2; c++) if (kind(k, c) === "w") w.push(engine.value(sid, k, c)); return w.join(" "); };
  const sums = (k) => TOTAL.test(said(k));
  const kinds = [], filled = [], used = [];
  for (let k = g.r1 + 1; k < r; k++) if (!empty(k) && !sums(k)) used.push(k);
  if (r - g.r1 < 3 && used.length) return -1;
  // a header with only its grand total under it: the numbers go where the total has them, the words anywhere ("*")
  if (!used.length) {
    const top = [...Array(r - g.r1 - 1)].map((_, i) => g.r1 + 1 + i).filter((k) => !empty(k));
    for (let c = g.c1; c <= g.c2; c++) { const x = top.map((k) => kind(k, c)).find((y) => y && y !== "w"); kinds.push(x || "*"); filled.push(false); }
  }
  else for (let c = g.c1; c <= g.c2; c++) {
    const n = {}; let of = 0;
    for (const k of used) { const x = kind(k, c); if (x) { n[x] = (n[x] || 0) + 1; of++; } }
    kinds.push(Object.entries(n).sort((p, q) => q[1] - p[1])[0]?.[0] || null);
    filled.push(of >= 0.9 * used.length);
  }
  // the rows under: each like the rows above, column by column; a row that adds them up ("Q2 subtotal", "TOTAL") may
  // stand among them, and doesn't count as one
  let rows = 0;
  for (let k = r + 1; k <= e; k++) {
    if (sums(k)) continue;
    let numbers = 0;
    for (let c = g.c1; c <= g.c2; c++) { const x = kind(k, c); if (!x) continue; if (x !== kinds[c - g.c1] && !(kinds[c - g.c1] === "*" && x === "w")) return -1; if (x !== "w") numbers++; }
    if (!numbers) return -1;
    rows++;
  }
  if (!rows) return e === r + 1 ? e : -1;          // a total alone under the table, past an empty row
  if (e > r + 1) return e;
  return TOTAL.test(said(r + 1)) || (again && filled.every((f, i) => !f || kind(r + 1, g.c1 + i))) ? e : -1;
}

// A table that stops at a row of totals while the same columns go on under it (a table made of the Q1 rows, then "Q1
// subtotal" and the Q2 rows): those rows, down to the last of them. Each row under it is like the rows of g column by
// column, or adds up ("Q2 subtotal", "TOTAL"); at least one is data.
export function carriesOn(engine, sid, g, r) {
  const b = engine.bounds(sid), locale = (typeof engine.locale === "string" && engine.locale) || "en-US";
  const kind = (k, c) => {
    const v = engine.value(sid, k, c);
    if (v == null || v === "") return null;
    if (typeof v === "number") return isPercentFormat(engine.show(sid, k, c).fmt) ? "%" : "n";
    if (typeof v === "string") return !v.trim() ? null : textDay(v, locale) != null || MARKED.test(v.trim()) ? "n" : "w";
    return "?";
  };
  const empty = (k) => { for (let c = g.c1; c <= g.c2; c++) if (kind(k, c)) return false; return true; };
  if (r >= b.rows || r - g.r1 < 3 || empty(r)) return -1;
  const said = (k) => { const w = []; for (let c = g.c1; c <= g.c2; c++) if (kind(k, c) === "w") w.push(engine.value(sid, k, c)); return w.join(" "); };
  const sums = (k) => TOTAL.test(said(k));
  const kinds = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const n = {};
    for (let k = g.r1 + 1; k < r; k++) { const x = sums(k) ? null : kind(k, c); if (x) n[x] = (n[x] || 0) + 1; }
    kinds.push(Object.entries(n).sort((p, q) => q[1] - p[1])[0]?.[0] || null);
  }
  let e = r - 1, rows = 0;
  for (let k = r; k < b.rows && !empty(k); k++) {
    if (!sums(k)) {
      let numbers = 0;
      for (let c = g.c1; c <= g.c2; c++) { const x = kind(k, c); if (!x) continue; if (x !== kinds[c - g.c1]) return rows ? e : -1; if (x !== "w") numbers++; }
      if (!numbers) return rows ? e : -1;
      rows++;
    }
    e = k;
  }
  return rows ? e : -1;
}

// The block around a cell, from the names row of the table it is in down to its last row: blocks over and under it past
// an empty row join it when they carry on its rows (goesOn), so a cell under the blank row reads the same table as one
// over it. null on an empty cell with nothing around it.
export function tableFrom(engine, sid, sheet, r, c) {
  const value = (rr, cc) => engine.value(sid, rr, cc);
  const has = (rr, cc) => { const v = value(rr, cc); return v != null && v !== ""; };
  let g = regionAround(sheet, r, c);
  if (g.r1 === g.r2 && g.c1 === g.c2 && !has(r, c)) return null;
  const headed = (x) => headedBlock(sheet, x, value);
  // up: the block over the empty row, when it carries on into this one
  for (let n = 0; n < 50 && g.r1 >= 2; n++) {
    const above = g.r1 - 2;
    let at = -1;
    for (let cc = g.c1; cc <= g.c2 && at < 0; cc++) if (has(above, cc) && !has(g.r1 - 1, cc)) at = cc;
    if (at < 0) break;
    const u = regionAround(sheet, above, at);
    if (u.r2 !== above) break;
    const h = headed(u);
    let e = goesOn(engine, sid, h, u.r2 + 1);
    if (e < g.r2) {
      // the block over may carry on past more than one empty row
      let to = e; for (let k = 0; to >= 0 && to < g.r2 && k < 50; k++) to = goesOn(engine, sid, { ...h, r2: to }, to + 1, { again: true });
      e = to;
    }
    if (e < g.r2) break;
    g = { r1: u.r1, c1: Math.min(u.c1, g.c1), r2: Math.max(e, g.r2), c2: Math.max(u.c2, g.c2) };
  }
  g = headed(g);
  // down: more of the same past an empty row, as often as it goes on
  for (let again = false, e, k = 0; k < 50 && (e = goesOn(engine, sid, g, g.r2 + 1, { again })) >= 0; again = true, k++) g = { ...g, r2: e };
  return { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2 };
}

// The rows of g from `from` on that are data: not an empty row (in g's columns), not a row of totals (a word for a total,
// or a formula adding up the rows above: totalsRow, as Make table and the grow of totals read it).
export function dataRows(engine, sid, sheet, g, from = g.r1) {
  const out = [];
  for (let r = from; r <= g.r2; r++) {
    let any = false;
    for (let c = g.c1; c <= g.c2 && !any; c++) { const v = engine.value(sid, r, c); any = v != null && v !== ""; }
    if (any && !totalsRow(sheet, r, g.c1, g.c2)) out.push(r);
  }
  return out;
}

// A column as a dashboard reads it, the same when it is made and when it runs: in a column of dates (dayFmt, the format
// they show in) a date typed as text is written as they are, so it falls in its month; names that differ only in
// capitals and spaces are written one way, so "north" is no group of its own beside North. values: the cells as
// shown (a date as its text), each kept as it is when nothing of this applies.
export function tidyColumn(values, dayFmt = null, locale = "en-US", isDay = () => false) {
  let out = values;
  // (isDay(i): the cell is a date already, shown as its text; only one typed as text is read)
  const dmy = /^\W*d/i.test(dayFmt || "") ? true : /^\W*m/i.test(dayFmt || "") ? false : null;
  if (dayFmt) out = out.map((v, i) => { const d = typeof v === "string" && !isDay(i) ? textDay(v, locale, dmy) : null; return d == null ? v : formatValue(d, dayFmt, locale).text; });
  // numbers kept as text in a column of numbers ("950" typed as text, a file read as text): numbers, as a sheet's own
  // SUM leaves them out but a person counts them; not with a 0 in front (a code)
  else {
    const mark = markOf(out.filter((v) => typeof v === "string"), locale);
    const num = (v) => (typeof v === "string" ? textNumber(v, mark) : null);
    const filled = out.filter((v) => v != null && v !== ""), texts = filled.filter((v) => num(v) != null).length, two = filled.filter((v) => num(v) === undefined), nums = filled.filter((v) => typeof v === "number").length;
    if (texts && texts + two.length + nums >= 0.8 * filled.length) {
      out = out.map((v) => num(v) ?? v);
      // (and which it left as text, as they can be read two ways: the page says so)
      if (two.length) Object.defineProperty(out, "twoWays", { value: two });
    }
  }
  const one = spellings(out);
  return one.size ? out.map((v) => (typeof v === "string" && one.has(sameName(v)) ? one.get(sameName(v)) : v)) : out;
}
