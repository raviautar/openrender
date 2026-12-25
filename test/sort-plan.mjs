import { linesOf } from "../viewer/sheet-lines.js";

// How to sort the rows of g without moving what isn't data: the runs of data rows that sortLines finds (sheet-lines.js).
//   -> {head: the names row or null, runs: [[r1, r2], ...], ask?: the row that may or may not name the columns}
export function sortPlan(sheet, g, value, names) {
  const { head, runs, ask } = linesOf(sheet, g, value, names);
  return { head, runs, ...(ask != null ? { ask } : {}) };
}
