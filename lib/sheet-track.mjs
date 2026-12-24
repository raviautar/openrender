// Where a cell or a range read from a sheet at one moment is now: a number or a chart on a slide (viewer/sheet-figures.js,
// viewer/chart-from.js) keeps the moment it was read ({run, seq} of the sheet's moves, lib/sheets.mjs), and follows its
// cells from there through rows and columns put in, taken out and moved, and rows sorted, the way the sheet's own formulas
// follow theirs. A tab is kept by its id, so a new name changes nothing.
//
//   track(moves, {sheet: id, range}) -> {sheet, range} where it is now, or {gone: why}
//
// moves: the moves made since, oldest first, as othersSince (viewer/sheet-follow.js) gives them.

import { parseRange, rangeText, shiftIndex } from "../viewer/sheet-formula.js";
import { shiftRangeText } from "../viewer/sheet-ops.js";

const WHAT = { rows: ["row", "rows"], cols: ["column", "columns"] };

export function track(moves, { sheet, range }) {
  let g = parseRange(range);
  if (!g) return { gone: `${range} is not a range` };
  const one = g.r1 === g.r2 && g.c1 === g.c2;
  for (const m of moves) {
    if (m.sheet !== sheet) continue;
    if (m.order) {
      // A sort takes a row along: a cell, or a range within one row, goes with it; a block of rows stays where it is and
      // holds the same cells in another order, as a formula over it does.
      if (g.r1 === g.r2 && g.r1 >= m.at && g.r1 < m.at + m.count && g.c1 >= m.c1 && g.c2 <= m.c2) {
        const r = m.at + m.order.indexOf(g.r1 - m.at);
        g = { ...g, r1: r, r2: r };
      }
      continue;
    }
    if (m.axis == null) continue;
    if (one) {
      const k = m.axis === "rows" ? "r1" : "c1", i = shiftIndex(g[k], m.at, m.count, m.to ?? null);
      if (i == null) return { gone: `its ${WHAT[m.axis][0]} was deleted` };
      g = m.axis === "rows" ? { ...g, r1: i, r2: i } : { ...g, c1: i, c2: i };
      continue;
    }
    const t = shiftRangeText(rangeText(g), m.axis, m.at, m.count, m.to ?? null);
    if (t == null) return { gone: `its ${WHAT[m.axis][1]} were deleted` };
    g = parseRange(t);
  }
  return { sheet, range: rangeText(g) };
}
