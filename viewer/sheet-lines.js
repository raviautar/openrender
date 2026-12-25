// What each row of a block of a sheet is: a title over the table, the row that names the columns, an empty row, a note,
// a total, or a row of data. One reading, so sort, fill, Make table, Turn into and the import never disagree about which
// row names the columns or which rows are totals.
//
//   linesOf(sheet, g, value, names) -> {titles, head, ask?, from, kind(r), totals, runs}
//   fillCrosses(sheet, from, to, value, block) -> the total rows a fill down or up goes over
//   headedBlock(sheet, block, value) -> the block from its names row down, for a table
//   sortOps(sheet, g, value, c, desc, names) -> {ask?} or {ops, runs, head}: Sort by column c, as the menu does it
//     g        the block: {r1, c1, r2, c2}, 0-based
//     value    (r, c) => what a cell gives (a number, words, a date as a number, or nothing)
//     names    true or false once someone said whether the first row of two or more cells names the columns
//     titles   the rows of words over the names (or over the data when there are no names)
//     head     the row that names the columns, or null; ask: the row that may or may not, when nobody said
//     from     the first row under the titles and the names
//     kind(r)  "title" | "head" | "blank" | "note" | "total" | "data", for a row in g
//     totals   the total rows, in order
//     runs     [[r1, r2], ...]: the rows of data between the rest, two or more each, to be sorted each on its own
import { addr, refsIn, rangeText, colName } from "./sheet-formula.js";
import { headed, TOTAL, emptyBox } from "./sheet-op-parts.js";

const empty = (v) => v == null || v === "";

export function linesOf(sheet, g, value, names) {
  // (a row of empty tick boxes alone is an empty one)
  const filled = (r) => { let n = 0, some = g.c1 === g.c2; for (let c = g.c1; c <= g.c2; c++) { const v = value(r, c); if (!empty(v)) { n++; some ||= v !== false || !emptyBox(sheet.cells[addr(r, c)]); } } return some ? n : 0; };
  const words = (r) => { let n = 0, t = []; for (let c = g.c1; c <= g.c2; c++) { const v = value(r, c); if (empty(v)) continue; if (typeof v !== "string") return null; n++; t.push(v); } return t; };
  // the names: the first row of two or more cells, all words, over rows that have numbers under them
  let head = null, ask = null, from = g.r1;
  for (let r = g.r1; r <= g.r2; r++) {
    const n = filled(r);
    if (!n) continue;
    const w = words(r);
    if (n < 2 && g.c2 > g.c1) { if (w) continue; break; }      // a title over the table, or a lone number: the data start here (one column wide, a word is its name)
    if (!w) { from = r; break; }
    let h = headed({ ...g, r1: r }, value);
    // one column of words: a list, unless its first word is set apart in bold
    if (h === "maybe" && g.c1 === g.c2 && names == null) h = sheet.cells?.[addr(r, g.c1)]?.s?.b ? "yes" : "no";
    if (h === "yes" || (h === "maybe" && names === true)) { head = r; from = r + 1; } else if (h === "maybe" && names == null) { ask = r; from = r; } else from = r;
    break;
  }
  if (head == null && ask == null) {
    // no names: only the title lines over the first row with two cells stay
    for (from = g.r1; g.c2 > g.c1 && from <= g.r2 && filled(from) < 2 && (words(from) || !filled(from)); from++);      // one column: no titles
  }
  const titles = [];
  for (let r = g.r1; r < Math.min(from, head ?? ask ?? from); r++) if (filled(r)) titles.push(r);
  const at = (r, c) => sheet.cells?.[addr(r, c)];
  // a formula over two or more rows above it in its own column: SUM(F3:F11), =C4+C7+C10
  const sums = (r) => {
    for (let c = g.c1; c <= g.c2; c++) {
      const f = at(r, c)?.f; if (!f) continue;
      let refs; try { refs = refsIn(f); } catch { continue; }
      const own = refs.filter((x) => !x.sheet && x.range.c1 <= c && x.range.c2 >= c && x.range.r2 < r);
      if (own.some((x) => x.range.r2 > x.range.r1) || own.length > 1) return true;
    }
    return false;
  };
  const rows = [];
  for (let r = from; r <= g.r2; r++) rows.push(r);
  const counts = rows.map(filled).filter(Boolean).sort((a, b) => a - b), typical = counts[counts.length >> 1] || 0;
  // the first column the rows fill: a row with only that one filled is a row of the list (a task with no owner yet)
  let first = g.c2; for (const r of rows) for (let c = g.c1; c < first; c++) if (!empty(value(r, c))) { first = c; break; }
  const number = (r) => { for (let c = g.c1; c <= g.c2; c++) if (typeof value(r, c) === "number") return true; return false; };
  const kinds = new Map();
  for (const r of rows) {
    const n = filled(r);
    if (!n) { kinds.set(r, "blank"); continue; }
    const w = words(r);
    if (w && n === 1 && typical >= 2) {
      // a note: a line of words on its own, after an empty row or a total, in another column, or a sentence
      const prev = r > from ? kinds.get(r - 1) : "start", long = w[0].length > 30 && /\s/.test(w[0].trim());
      let at = g.c1; while (empty(value(r, at))) at++;
      if (prev === "blank" || prev === "total" || prev === "note" || at !== first || long) { kinds.set(r, "note"); continue; }
    }
    if (sums(r)) { kinds.set(r, "total"); continue; }
    // a total in words has a number to it: "Total Wine" with no cost yet is a vendor, not a total
    const said = []; for (let c = g.c1; c <= g.c2; c++) { const v = value(r, c); if (typeof v === "string") said.push(v); }
    kinds.set(r, TOTAL.test(said.join(" ")) && n < typical && number(r) ? "total" : "data");
  }
  // a lone line in the first column after an empty row, over rows of data, heads a group (Team B); then the one right
  // under the names does too (Team A). In a list without such groups it is a row like the others (a task with no owner).
  const heads = rows.filter((r) => kinds.get(r) === "note" && kinds.get(r - 1) === "blank" && kinds.get(r + 1) === "data");
  if (heads.length && kinds.get(from) === "data" && filled(from) === 1 && words(from) && kinds.get(from + 1) === "data") kinds.set(from, "note");
  const runs = [];
  let start = null;
  for (const r of rows) {
    if (kinds.get(r) !== "data") { if (start != null && r - 1 > start) runs.push([start, r - 1]); start = null; }
    else if (start == null) start = r;
  }
  if (start != null && g.r2 > start) runs.push([start, g.r2]);
  const kind = (r) => (r === head ? "head" : titles.includes(r) ? "title" : kinds.get(r) ?? (r < from ? "blank" : "data"));
  return { titles, head, ...(ask != null ? { ask } : {}), from, kind, totals: rows.filter((r) => kinds.get(r) === "total"), runs };
}

// The total rows a fill down or up from `from` to `to` goes over, in the block b around where it starts: they stay as
// they are, as the formula filled down from an order isn't the total's.
export function fillCrosses(sheet, from, to, value, b) {
  if (to.c1 !== from.c1 || to.c2 !== from.c2) return [];
  const g = { r1: Math.min(b.r1, to.r1), r2: Math.max(b.r2, to.r2), c1: Math.min(b.c1, to.c1), c2: Math.max(b.c2, to.c2) };
  return linesOf(sheet, g, value).totals.filter((r) => r >= to.r1 && r <= to.r2 && (r < from.r1 || r > from.r2));
}

// A block from its names row down: the title lines over it are not part of a table made of it.
export function headedBlock(sheet, b, value) {
  const lines = linesOf(sheet, b, value, true);
  const r1 = lines.head ?? lines.from;
  return r1 > b.r1 && r1 < b.r2 ? { ...b, r1 } : b;
}

// Sort the rows of g by column c: each run of data rows on its own, titles, names, empty rows, notes and totals where they
// are. {ask: row} when nobody said whether that row names the columns; a list nothing can be told of is sorted whole.
export function sortOps(sheet, g, value, c, desc, names) {
  const plan = linesOf(sheet, g, value, names);
  if (plan.ask != null) return { ask: plan.ask };
  let runs = plan.runs;
  if (!runs.length) { const r1 = plan.head != null ? plan.head + 1 : plan.from; runs = g.r2 > r1 ? [[r1, g.r2]] : []; }
  return { head: plan.head, runs, ops: runs.map(([r1, r2]) => ({ op: "sort", range: rangeText({ r1, r2, c1: g.c1, c2: g.c2 }), header: false, by: [{ col: colName(c), desc }] })) };
}
