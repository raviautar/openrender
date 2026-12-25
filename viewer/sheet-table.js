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
//   sameName(t) -> one key for names that differ only in capitals and spaces ("north", " North ", "65+" and "65 +")
//   spellings(values) -> Map(sameName -> the way to show it) for the names written in more than one way
//   dayFormat(fmts) -> {fmt, mixed}               the one format for a column of dates that has several
//   tidyColumn(values, dayFmt, locale, isDay, days) -> a column as a dashboard reads it, numbers kept as text read as numbers (dayFmt: the format its dates show in,
//                                                or null; isDay(i): that cell is a date, shown as its text; days(i): the day it is)

import { TOTAL } from "./sheet-op-parts.js";
import { isPercentFormat, formatValue, textDay, dateKind } from "./sheet-format.js";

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
  // more than 15 digits before the decimal mark is a code (a card, a booking, a campaign): a number would lose the last
  // ones, and two of them would be one
  if ((s.match(/\d/g) || []).length > 15 && s.replace(/[.,]\d{1,2}$|[.,]\d{4,}$/, "").replace(/\D/g, "").length > 15) return null;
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
export const sameName = (t) => String(t ?? "").trim().replace(/\s+/g, " ").replace(/ ?([+/&-]) ?/g, "$1").toLowerCase();
// Of names written in more than one way, the one to show: the way most write it; on a tie "West" over "WEST" and "west".
// -> Map(sameName -> that way), only for the names written in more than one way
export function spellings(values) {
  const ways = new Map();
  for (const v of values) { if (typeof v !== "string" || !v.trim()) continue; const k = sameName(v), w = ways.get(k) || new Map(); w.set(v.trim(), (w.get(v.trim()) || 0) + 1); ways.set(k, w); }
  const looks = (t) => (/^\p{Lu}/u.test(t) && t !== t.toUpperCase() ? 1 : 0), one = new Map();
  for (const [k, w] of ways) if (w.size > 1 || [...w.keys()].some((t) => t !== t.trim())) one.set(k, [...w].sort((a, b) => b[1] - a[1] || looks(b[0]) - looks(a[0]))[0][0]);
  return one;
}

// a text in a cell: null for spaces, "n" a number or a day, "w" words; the same ones come again and again
const seen = new WeakMap();
function kindOfText(engine, v, locale) {
  let m = seen.get(engine);
  if (!m || m.size > 50000) seen.set(engine, m = new Map());
  let k = m.get(v);
  if (k === undefined) m.set(v, k = !v.trim() ? null : textDay(v, locale) != null || MARKED.test(v.trim()) ? "n" : "w");
  return k;
}
export function goesOn(engine, sid, g, r, { again = false } = {}) {
  const b = engine.bounds(sid), locale = (typeof engine.locale === "string" && engine.locale) || "en-US";
  const kind = (k, c) => {
    const v = engine.value(sid, k, c);
    if (v == null || v === "") return null;
    if (typeof v === "number") return isPercentFormat(engine.show(sid, k, c).fmt) ? "%" : "n";
    if (typeof v === "string") return kindOfText(engine, v, locale);
    return "?";
  };
  const empty = (k) => nothingIn(engine, sid, g, k);
  if (r + 1 >= b.rows || r - g.r1 < 2 || !empty(r) || empty(r + 1)) return -1;
  let e = r + 1; while (e + 1 < b.rows && !empty(e + 1)) e++;
  const said = (k) => { const w = []; for (let c = g.c1; c <= g.c2; c++) if (kind(k, c) === "w") w.push(engine.value(sid, k, c)); return w.join(" "); };
  const sums = (k) => TOTAL.test(said(k));
  // (the last ones of a long table say what its columns hold, and the first and last ones of a long block under it)
  const kinds = [], filled = [], used = [], also = [];
  for (let k = Math.max(g.r1 + 1, r - 250); k < r; k++) if (!empty(k) && !sums(k)) used.push(k);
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
    // what comes by in the column more often (amounts, some of them written as text) is no other table's
    also.push(new Set(Object.entries(n).filter(([, k]) => k >= 3 && k >= 0.02 * of).map(([x]) => x)));
  }
  // the rows under: each like the rows above, column by column; a row that adds them up ("Q2 subtotal", "TOTAL") may
  // stand among them, and doesn't count as one. An export of thousands of rows has a word for nothing here and there: under
  // many rows a few cells of another kind don't make another table, unless the first row is its names
  const like = (x, c) => x === kinds[c] || (kinds[c] === "*" && x === "w") || also[c]?.has(x);
  const long = used.length >= 20, names = () => { let w = 0, n = 0; for (let c = g.c1; c <= g.c2; c++) { const x = kind(r + 1, c); if (x === "w") { if (!like(x, c - g.c1)) w++; } else if (x) n++; } return w > 0 && !n; };
  // under a few rows one cell of another kind in four rows is let through (a word where a count is missing: "not counted"),
  // not in the first row under, nor where cells the rows above all have are empty; a named column with nothing in it yet
  // (Note) takes anything
  // the row above the empty one adds up all there is ("Total" under four subtotals, or under rows with other names than the
  // ones that follow): what stands under it is no more of it (the income under a list of costs, an offer not taken yet)
  const grand = () => {
    let mark = "."; try { mark = (1.5).toLocaleString(locale).includes(",") ? "," : "."; } catch {}
    const above = [...Array(r - g.r1 - 2)].map((_, i) => g.r1 + 1 + i).filter((k) => !empty(k)), plain = above.filter((k) => !sums(k)), under = [...Array(e - r - 1)].map((_, i) => r + 1 + i);
    const num = (k, c) => { const v = engine.value(sid, k, c); return typeof v === "number" ? v : typeof v === "string" ? textNumber(v, mark) ?? 0 : 0; };
    // the row k has the sum of the rows ks in column c, amounts kept as text counted in or not (a SUM leaves them out)
    const adds = (k, ks, c) => { const v = num(k, c), is = (x) => Math.abs(x - v) <= 1e-6 * Math.max(1, Math.abs(v)); return v !== 0 && (is(ks.reduce((x, q) => x + num(q, c), 0)) || is(ks.reduce((x, q) => x + (typeof engine.value(sid, q, c) === "number" ? num(q, c) : 0), 0))); };
    const cols = [...Array(g.c2 - g.c1 + 1)].map((_, i) => g.c1 + i), said = cols.filter((c) => num(r - 1, c) && kind(r - 1, c) !== "%" && plain.some((k) => num(k, c)));
    if (!said.length || !plain.length || !adds(r - 1, plain, said[0])) return false;
    // a group with a total of its own, whatever its name ("H1", "All"), is more of them
    if (under.length && cols.some((c) => adds(e, under, c))) return false;
    if (above.length - plain.length > 1) return true;
    const name = (k) => sameName(engine.value(sid, k, g.c1)), had = new Set(plain.map(name));
    return /^(grand |overall |eind)?(totals?|totaal|totalen|sum|summe|gesamt|som|insgesamt)\W*$/.test(name(r - 1)) && kind(r + 1, g.c1) === "w" && ![...under, e].some((k) => had.has(name(k)));
  };
  const free = (c) => kinds[c - g.c1] == null && kind(g.r1, c) != null;
  let rows = 0, odd = 0, cells = 0, bare = 0, holes = 0, own = false;
  if (long && names()) return -1;
  for (let k = r + 1; k <= e; k++) {
    if (long && k === r + 251 && e - k > 100) k = e - 100;
    if (sums(k)) { own = true; continue; }
    let numbers = 0;
    for (let c = g.c1; c <= g.c2; c++) { const x = kind(k, c); if (!x) { if (filled[c - g.c1]) holes++; continue; } cells++; if (!like(x, c - g.c1) && !(!long && free(c))) { if (!long && k === r + 1) return -1; odd++; } if (x !== "w") numbers++; }
    if (!numbers) { if (!long && (k === r + 1 || !odd)) return -1; bare++; }
    rows++;
  }
  if (long && rows && (odd > (rows < 20 ? 0.1 : 0.03) * cells || bare > 0.05 * rows || holes > 0.2 * rows * Math.max(1, filled.filter(Boolean).length))) return -1;
  if (!long && odd && (rows < 4 || odd * 4 > rows || bare * 4 > rows || holes)) return -1;
  if (rows && !own && sums(r - 1) && r - g.r1 < 2000 && grand()) return -1;
  if (!rows) return e === r + 1 ? e : -1;          // a total alone under the table, past an empty row
  if (e > r + 1) return e;
  return TOTAL.test(said(r + 1)) || (again && filled.every((f, i) => !f || kind(r + 1, g.c1 + i))) ? e : -1;
}

// An empty row of g: nothing in it, or nothing but empty tick boxes (a row put in between two others).
const nothingIn = (engine, sid, g, r) => { for (let c = g.c1; c <= g.c2; c++) { const v = engine.value(sid, r, c); if (v != null && (typeof v === "string" ? v.trim() : v !== false || g.c1 === g.c2)) return false; } return true; };

// A table that stops at a row of totals while the same columns go on under it (a table made of the Q1 rows, then "Q1
// subtotal" and the Q2 rows): those rows, down to the last of them. Each row under it is like the rows of g column by
// column, or adds up ("Q2 subtotal", "TOTAL"); at least one is data.
export function carriesOn(engine, sid, g, r) {
  const b = engine.bounds(sid), locale = (typeof engine.locale === "string" && engine.locale) || "en-US";
  const kind = (k, c) => {
    const v = engine.value(sid, k, c);
    if (v == null || v === "") return null;
    if (typeof v === "number") return isPercentFormat(engine.show(sid, k, c).fmt) ? "%" : "n";
    if (typeof v === "string") return kindOfText(engine, v, locale);
    return "?";
  };
  const empty = (k) => nothingIn(engine, sid, g, k);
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
  // up: the block over the empty row, when it carries on into this one (own: where the topmost block found so far ends)
  for (let n = 0, own = g.r2; n < 1000 && g.r1 >= 2; n++) {
    const above = g.r1 - 2;
    let at = -1;
    for (let cc = g.c1; cc <= g.c2 && at < 0; cc++) if (has(above, cc) && !has(g.r1 - 1, cc)) at = cc;
    if (at < 0) break;
    const u = regionAround(sheet, above, at);
    if (u.r2 !== above) break;
    const h = headed(u);
    let e = goesOn(engine, sid, h, u.r2 + 1);
    if (e < own) {
      // the block over may carry on past more than one empty row
      let to = e; for (let k = 0; to >= 0 && to < own && k < 1000; k++) to = goesOn(engine, sid, { ...h, r2: to }, to + 1, { again: true });
      e = to;
    }
    if (e < own) break;
    own = u.r2;
    g = { r1: u.r1, c1: Math.min(u.c1, g.c1), r2: Math.max(e, g.r2), c2: Math.max(u.c2, g.c2) };
  }
  g = headed(g);
  // down: more of the same past an empty row, as often as it goes on
  for (let again = false, e, k = 0; k < 1000 && (e = goesOn(engine, sid, g, g.r2 + 1, { again })) >= 0; again = true, k++) g = { ...g, r2: e };
  return { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2 };
}

// The rows of g from `from` on that are data: not an empty row (in g's columns), not a row of totals (a word for a total,
// or a formula adding up the rows above: totalsRow, as Make table and the grow of totals read it).
export function dataRows(engine, sid, sheet, g, from = g.r1) {
  const out = [];
  for (let r = from; r <= g.r2; r++) {
    if (nothingIn(engine, sid, g, r)) continue;
    if (!totalsRow(sheet, r, g.c1, g.c2, (y, c) => engine.value(sid, y, c))) out.push(r);
  }
  return out;
}

// A column as a dashboard reads it, the same when it is made and when it runs: in a column of dates (dayFmt, the format
// they show in) a date typed as text is written as they are, so it falls in its month; names that differ only in
// capitals and spaces are written one way, so "north" is no group of its own beside North. values: the cells as
// shown (a date as its text), each kept as it is when nothing of this applies.
// The one way a column's dates are written on a dashboard, from the formats its cells have: Map(format -> how many). With
// one format, that; with more, the most used one that names the day, the month and the year (16 Aug says no year), else
// the year first. A column with times among its dates keeps each cell's own.
export function dayFormat(fmts) {
  const all = [...fmts].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  if (all.length < 2) return { fmt: all[0] || null, mixed: false };
  if (!all.every((f) => dateKind(f) === "date" && !/h/i.test(f))) return { fmt: all[0], mixed: false };
  return { fmt: all.find((f) => /d/i.test(f) && /m/i.test(f) && /y/i.test(f) && !/ddd/i.test(f)) || "yyyy-mm-dd", mixed: true };
}
export function tidyColumn(values, dayFmt = null, locale = "en-US", isDay = () => false, days = null) {
  let out = values;
  // (isDay(i): the cell is a date already, shown as its text: written the one way too, or 31-12-2026 and 2026-12-31 are two
  // days on the dashboard; one typed as text is read)
  const dmy = /^\W*d/i.test(dayFmt || "") ? true : /^\W*m/i.test(dayFmt || "") ? false : null;
  if (dayFmt) out = out.map((v, i) => { const d = isDay(i) ? days?.(i) ?? null : typeof v === "string" ? textDay(v, locale, dmy) : null; return d == null ? v : formatValue(d, dayFmt, locale).text; });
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
