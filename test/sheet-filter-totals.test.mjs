// A total row isn't a filter value and a filter doesn't hide it (sheet-ops.js totalRowsIn), as a spreadsheet's own total
// row: a total that adds up rows of the table, or one labelled Total. A vendor called "Total Wine" is a row like the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, filteredRows, totalRowsIn } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";

const ROWS = [["Region", "Rep", "Sales"], ["North", "Bo", 180], ["North", "Ann", 120], ["North total", "", "=SUM(C2:C3)"], ["South", "Dirk", 250], ["South", "Total Wine", 150], ["South total", "", "=SUM(C5:C6)"], ["Grand total", "", "=C4+C7"]];

function sheet() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: ROWS }, { op: "table.add", range: "A1:C8", own: true }]);
  const e = createEngine(m);
  return { m, S: m.sheets.s1, show: (sid, r, c) => e.show(sid, r, c) };
}

test("the totals of a table: by what they add up, or by their label", () => {
  const { S, show } = sheet();
  assert.deepEqual([...totalRowsIn(S, "s1", { r1: 0, c1: 0, r2: 7, c2: 2 }, 1, 7, show)], [3, 6, 7]);
});

test("filtered by region, the totals stay and the other region's rows go", () => {
  const { m, S, show } = sheet();
  applySheetOps(m, [{ op: "filter.set", col: "A", values: ["North"] }]);
  assert.deepEqual([...filteredRows(S, "s1", show)].sort((a, b) => a - b), [4, 5]);
});

test("a vendor called Total Wine is filtered like any row", () => {
  const { m, S, show } = sheet();
  applySheetOps(m, [{ op: "filter.set", col: "B", values: ["Bo"] }]);
  assert.ok(filteredRows(S, "s1", show).has(5));
});
