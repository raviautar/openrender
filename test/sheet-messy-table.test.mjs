// The messy regional sales export (test/messy-sales.mjs) read as one table from any of its cells: the chart, the pivot,
// colour scales and the sort agree with the dashboard on which rows are data, what a month is and what a region is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { tableFrom, dataRows, goesOn } from "../viewer/sheet-table.js";
import { chartData } from "../viewer/sheet-chart.js";
import { sortOps } from "../viewer/sheet-lines.js";
import { MESSY_OPS } from "./messy-sales.mjs";

function book() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, MESSY_OPS);
  return { m, S: m.sheets.s1, e: createEngine(m) };
}
const at = (a) => { const p = /^([A-Z])(\d+)$/.exec(a); return [Number(p[2]) - 1, p[1].charCodeAt(0) - 65]; };

test("from a cell over the empty row, one under it, a subtotal or the TOTAL: the same table, from its names row", () => {
  const { S, e } = book();
  for (const a of ["D10", "A5", "D21", "B30", "A17", "D32"]) {
    const g = tableFrom(e, "s1", S, ...at(a));
    assert.deepEqual(g, { r1: 3, c1: 0, r2: 31, c2: 5 }, a);
  }
  const g = tableFrom(e, "s1", S, 9, 3);
  // the rows of data: 5 to 16 and 19 to 30; not the subtotals, the empty row or the TOTAL
  assert.deepEqual(dataRows(e, "s1", S, g, g.r1 + 1).map((r) => r + 1), [...Array(12)].map((_, i) => 5 + i).concat([...Array(12)].map((_, i) => 19 + i)));
  // the title lines over it are no part of it
  assert.equal(tableFrom(e, "s1", S, 0, 0).r2, 1);
});

test("the rows go on past a subtotal and an empty row, and past a row typed as text among dates", () => {
  const { S, e } = book();
  assert.equal(goesOn(e, "s1", { r1: 3, c1: 0, r2: 16, c2: 5 }, 17), 31);
  // a plain note under a table still doesn't go on
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 1], ["South", 2], ["East", 3], [null], ["Checked by the board", null]] }]);
  assert.equal(goesOn(createEngine(m), "s1", { r1: 0, c1: 0, r2: 3, c2: 1 }, 4), -1);
});

test("a chart of the whole table: no subtotal, TOTAL or empty row among its points, and by month all six months", () => {
  const { S, e } = book();
  const each = chartData(e, "s1", "A4:A32,D4:D32", null, S);
  assert.equal(each.series[0].name, "Sales");
  assert.equal(each.labels.length, 24);
  assert.ok(!each.labels.some((l) => /total|^$/i.test(l)), JSON.stringify(each.labels));
  assert.ok(Math.max(...each.series[0].values) < 60000);
  const months = chartData(e, "s1", { range: "A4:A32,D4:D32", group: "month" }, null, S);
  assert.deepEqual(months.labels, ["Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026"]);
  // March with the day typed as text (47,380) in it
  assert.deepEqual(months.series[0].values, [179600, 182700, 177760, 177940, 176860, 178000]);
  // by region: "north", "east" and "WEST" are North, East and West
  const regions = chartData(e, "s1", { range: "B4:B32,D4:D32", group: "label" }, null, S);
  assert.deepEqual(regions.labels, ["North", "South", "East", "West"]);
  assert.equal(regions.series[0].values.reduce((s, v) => s + v, 0), 1072860);
});

test("a pivot table of the whole table counts every row once: the subtotals and the TOTAL are not added again", () => {
  const { m, S, e } = book();
  const g = tableFrom(e, "s1", S, 20, 3);
  applySheetOps(m, [{ op: "pivot.add", from: `Sheet1!A${g.r1 + 1}:F${g.r2 + 1}`, rows: ["Region"], values: [{ field: "Sales", by: "sum" }], at: "Sheet1!H1" }]);
  const e2 = createEngine(m), cell = (r, c) => e2.value("s1", r, c);
  const rows = []; for (let r = 1; r < 10 && cell(r, 7) != null; r++) rows.push([cell(r, 7), cell(r, 8)]);
  assert.deepEqual(rows.map((x) => x[0]), ["East", "North", "South", "West", "Total"]);
  assert.equal(rows.at(-1)[1], 1072860);
  // by month, the day typed as text in March
  applySheetOps(m, [{ op: "pivot.add", from: `Sheet1!A${g.r1 + 1}:F${g.r2 + 1}`, rows: ["Month"], values: [{ field: "Sales", by: "sum" }], at: "Sheet1!K1" }]);
  const e3 = createEngine(m), months = []; for (let r = 1; r < 12 && e3.value("s1", r, 10) != null; r++) months.push(e3.value("s1", r, 11));
  assert.deepEqual(months, [179600, 182700, 177760, 177940, 176860, 178000, 1072860]);
});

test("sorting the whole table by Sales sorts each quarter on its own; the subtotals, the empty row and the TOTAL stay", () => {
  const { m, S, e } = book();
  const g = tableFrom(e, "s1", S, 9, 3);
  const plan = sortOps(S, g, (r, c) => e.value("s1", r, c), 3, true, true);
  assert.ok(plan.ops?.length, JSON.stringify(plan));
  applySheetOps(m, plan.ops);
  const e2 = createEngine(m), v = (a) => e2.value("s1", ...at(a));
  assert.equal(v("A17"), "Q1 subtotal"); assert.equal(v("A31"), "Q2 subtotal"); assert.equal(v("A32"), "TOTAL");
  assert.equal(v("D5"), 52500); assert.equal(v("D16"), 38880); assert.equal(v("D19"), 53000); assert.equal(v("D30"), 33600);
  assert.equal(v("D17"), 540060); assert.equal(v("D32"), 1072860);
});
