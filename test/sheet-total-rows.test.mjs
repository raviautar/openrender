// Which rows at the bottom of a list are totals (lastDataRow): charts, sorting, filters, pivot tables and a dashboard made
// from a sheet leave those out, and never a row of the list itself.
import test from "node:test";
import assert from "node:assert/strict";
import { lastDataRow } from "../viewer/sheet-ops.js";

// rows from row 2 on, under a header: the last row of data as a row number
const last = (...rows) => {
  const cells = {}; rows.forEach((r, i) => r.forEach((v, c) => { if (v != null) cells["ABCD"[c] + (i + 2)] = typeof v === "string" && v.startsWith("=") ? { f: v } : { v }; }));
  return lastDataRow({ cells }, { r1: 0, c1: 0, r2: rows.length, c2: rows[0].length - 1 }, 1) + 1;
};
const months = (f) => Array.from({ length: 8 }, (_, i) => ["M" + (i + 1), 10 + i, f(i + 2)]);

test("a column that averages or sums the rows before its own is data in every row", () => {
  assert.equal(last(...months((r) => (r < 5 ? null : `=AVERAGE(B${r - 3}:B${r - 1})`))), 9);
  assert.equal(last(...months((r) => (r < 4 ? null : `=SUM(B$2:B${r - 1})`))), 9);
  assert.equal(last(...months((r) => (r < 4 ? null : `=AVERAGE(B$2:B${r - 1})`))), 9);
  // the column itself goes on from its last rows
  const own = Array.from({ length: 8 }, (_, i) => ["M" + (i + 1), i < 5 ? 10 + i : `=AVERAGE(B${i - 1}:B${i + 1})`]);
  assert.equal(last(...own), 9);
  // one forecast over another column, beside a number of its own
  assert.equal(last(["M1", 1, null], ["M2", 2, null], ["M3", 3, null], ["M4", 4, "=AVERAGE(B2:B4)"]), 5);
});

test("totals, averages, counts and a total over subtotals stay totals", () => {
  const list = [["a", 1, 4], ["b", 2, 5], ["c", 3, 6]];
  assert.equal(last(...list, ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]), 4);
  assert.equal(last(...list, ["Total", "=SUM(B2:B4)", null], ["Average", "=AVERAGE(B2:B4)", null], ["Highest", "=MAX(B2:B4)", null]), 4);
  assert.equal(last(...list, ["Subtotal", "=SUM(B2:B4)", null], ["Tax", "=B5*0.2", null], ["Total", "=SUM(B5:B6)", null]), 6);
  assert.equal(last(...list, ["=COUNTA(A2:A4)", null, null]), 4);
  assert.equal(last(...list, ["Total", null, "=SUM(B2:C4)"]), 4);
  assert.equal(last(...list, ["Share", "=SUM(C2:C4)", null]), 4);          // nothing typed in the row: it is about the rows above
  // under a column that slides, the total row is still one
  assert.equal(last(...months((r) => (r < 5 ? null : `=AVERAGE(B${r - 3}:B${r - 1})`)), ["Total", "=SUM(B2:B9)", null]), 9);
  // a filled-in running total and a running average take their own row in
  assert.equal(last(...months((r) => `=SUM(B$2:B${r})`)), 9);
  assert.equal(last(["a", 1], ["b", "=B2+1"], ["c", "=B3+1"]), 4);
});
