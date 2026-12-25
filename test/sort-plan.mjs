import { colName, rangeText } from "../viewer/sheet-formula.js";
import { linesOf } from "../viewer/sheet-lines.js";

// How to sort the rows of g without moving what isn't data: the runs of data rows that sortLines finds (sheet-lines.js).
//   -> {head: the names row or null, runs: [[r1, r2], ...], ask?: the row that may or may not name the columns}
export function sortPlan(sheet, g, value, names) {
  const { head, runs, ask } = linesOf(sheet, g, value, names);
  return { head, runs, ...(ask != null ? { ask } : {}) };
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
