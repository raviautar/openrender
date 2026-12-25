// Which rows count as totals (viewer/sheet-totals.js): the number says it, not the word alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, filteredRows } from "../viewer/sheet-ops.js";
import "../viewer/sheet-fns.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData } from "../viewer/sheet-chart.js";
import { totalRow } from "../viewer/sheet-totals.js";

const book = (rows, more = []) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows, grow: false }, ...more]); return m; };
const totals = (rows) => { const m = book(rows), e = createEngine(m); return rows.map((x, r) => (totalRow(m.sheets.s1, r, 0, Math.max(...rows.map((y) => y.length)) - 1, { value: (y, c) => e.value("s1", y, c) }) ? r + 1 : 0)).filter(Boolean); };
const pivot = (rows, by, of) => { const m = book(rows), e = createEngine(m); return e.evalAll(`=PIVOT(,"rows",${by},"sum",${of})`, "s1", 40, 20); };

test("a colleague called Max, a rating Average, a Lump sum fee and a petrol station Total are rows", () => {
  assert.deepEqual(totals([["Rep", "Amount"], ["Ann", 10], ["Max", 20], ["Bob", 40], ["Ann", 80], ["Max", 160]]), []);
  assert.deepEqual(totals([["Rating", "Guests"], ["Good", 10], ["Average", 20], ["Poor", 5]]), []);
  assert.deepEqual(totals([["Cost", "Amount"], ["Rent", 10], ["Lump sum fee", 20], ["Total Wine", 5]]), []);
  assert.deepEqual(totals([["Date", "Payee", "Amount"], ["1 Jan 2026", "Shell", 40], ["2 Jan 2026", "Total", 55], ["3 Jan 2026", "Hotel", 200], ["4 Jan 2026", "Total", 12], ["5 Jan 2026", "Cafe", 8]]), []);
  assert.deepEqual(totals([["Date", "Payee", "Qty", "Amount"], ["1 Jan 2026", "Shell", 1, 40], ["2 Jan 2026", "Hotel", 2, 90], ["3 Jan 2026", "Total", 3, 55]]), [], "a small number that happens to be the sum");
});
test("real totals and summaries are found: typed, worked out, in groups, of groups, and one that is off", () => {
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], ["Total", 30]]), [4]);
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], ["Average", 15], ["Max", 20], ["Count", 2]]), [4, 5, 6]);
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], ["Subtotal North", 30], ["c", 5], ["d", 6], ["Subtotal South", 11], ["Grand total", 41]]), [4, 7, 8]);
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], [], ["c", 5], ["d", 6], ["Totaal", 41]]), [7]);
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], ["Total", 36]]), [4], "typed long ago, more than any row");
  assert.deepEqual(totals([["Item", "Amount"], ["a", 10], ["b", 20], ["Total", "=SUM(B2:B3)"], ["VAT", "=B4*0.21"]]), [4]);
  assert.deepEqual(totals([["Region", "Item", "Qty", "Price", "Amount"], ["N", "a", 2, 5, 10], ["N", "b", 1, 9, 9], ["N", "Subtotal", 3, 7, 19]]), [4]);
});
test("formulas that go along with the rows are data", () => {
  assert.deepEqual(totals([["No", "Amount"], [1, 10], ["=MAX(A$2:A2)+1", 20], ["=MAX(A$2:A3)+1", 30], ["=MAX(A$2:A4)+1", 40]]), []);
  assert.deepEqual(totals([["Month", "Sold", "Before"], ["a", 1, null], ["b", 2, null], ["c", 3, null], ["d", 4, "=AVERAGE(B2:B4)"], ["e", 5, "=AVERAGE(B3:B5)"], ["f", 6, "=AVERAGE(B4:B6)"]]), []);
});
test("a pivot, a chart and a filter count those rows", () => {
  const sales = [["Rep", "What", "Amount"], ["Ann", "x", 10], ["Max", "x", 20], ["Bob", "Lump sum fee", 40], ["Ann", "Total Wine order", 80], ["Bob", "x", 160]];
  assert.deepEqual(pivot(sales, "A1:A6", "C1:C6").at(-1).at(-1), 310);
  // a block with its own Total beside the source
  const beside = [["Cost", "Euro", null, "Rep", "Sold"], ["Rent", 5, null, "Ann", 10], ["Food", 6, null, "Bob", 40], ["Total", 11, null, "Ann", 40], ["", null, null, "Cid", 60]];
  assert.deepEqual(pivot(beside, "D1:D5", "E1:E5").at(-1).at(-1), 150);
  const m = book([["Rating", "Guests"], ["Good", 10], ["Average", 20], ["Poor", 5]]), e = createEngine(m);
  assert.deepEqual(chartData(e, "s1", { range: "A1:B4", type: "bar" }, null, m.sheets.s1, m.sheets).labels, ["Good", "Average", "Poor"]);
  const f = book([["Payee", "Kind", "Amount"], ["Shell", "Fuel", 40], ["Total", "Fuel", 55], ["Hotel", "Travel", 200], ["Total", "Fuel", 12], ["Cafe", "Food", 8]], [{ op: "table.add", id: "t1", range: "A1:C6" }, { op: "filter.set", table: "t1", col: "B", values: ["Travel"] }]), fe = createEngine(f);
  assert.deepEqual([...filteredRows(f.sheets.s1, "s1", (s, r, c) => fe.show(s, r, c))].map((r) => r + 1), [2, 3, 5, 6]);
  assert.equal(fe.evalAll("=SUBTOTAL(9,C2:C6)", "s1", 40, 20), 200);
});
test("a row typed under the data is taken in by a sum over it, whatever the name", () => {
  const m = book([["Rep", "Hours"], ["Ann", 10], ["Bob", 20], ["Zoe", 30]], [{ op: "table.add", range: "A1:B4" }, { op: "cells.set", at: "D1", values: [["=SUM(B2:B4)"]] }]);
  const type = (at, v) => applySheetOps(m, [{ op: "cells.set", at, values: [[v]] }]);
  type("A5", "Max"); assert.equal(m.sheets.s1.cells.D1.f, "=SUM(B2:B4)", "no number yet: it may be the highest");
  type("B5", 40); assert.equal(m.sheets.s1.cells.D1.f, "=SUM(B2:B5)");
  type("A6", "Total"); type("B6", 100); assert.equal(m.sheets.s1.cells.D1.f, "=SUM(B2:B5)");
});
test("an error among a pivot's numbers is its answer, as in a sum of them; the other groups keep theirs", () => {
  const m = book([["Rep", "Amount"], ["Ann", 10], ["Bob", "=NA()"], ["Bob", 5]]), e = createEngine(m);
  const out = e.evalAll('=PIVOT(,"rows",A1:A4,"sum",B1:B4,"average",B1:B4,"counta",B1:B4,"percent",B1:B4)', "s1", 40, 20).map((r) => r.map((v) => (v?.error ? v.error : v)));
  assert.deepEqual(out.slice(1), [["Ann", 10, 10, 1, "#N/A"], ["Bob", "#N/A", "#N/A", 2, "#N/A"], ["Total", "#N/A", "#N/A", 3, "#N/A"]]);
});
