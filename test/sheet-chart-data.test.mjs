// What a sheet's chart takes from its cells: names, labels, units, years, dates and what is hidden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, filteredRows, normalizeSheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg } from "../viewer/sheet-chart.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";

const sheet = (...ops) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, ops.map((o) => (Array.isArray(o) ? { op: "cells.set", at: "A1", values: o } : o))); return m; };
const data = (m, chart) => { const e = createEngine(m), S = m.sheets.s1; return chartData(e, "s1", chart, filteredRows(S, "s1", e.show), S, m.sheets); };
const series = (d) => Object.fromEntries(d.series.map((s) => [s.name, s.values]));

test("a % that is only words behind the number is no unit: 45 stays 45", () => {
  for (const [fmt, unit] of [['0.0"%"', ""], ["0\\%", ""], ["0.0%", "%"], ["$#,##0", "$"]]) {
    const m = sheet([["Part", "Share"], ["a", 45], ["b", 55]], { op: "cells.format", range: "B2:B3", fmt });
    assert.equal(data(m, { range: "A1:B3", type: "bar" }).unit, unit, fmt);
  }
});

test("years out of order are labels under a word like Year, and numbers without it", () => {
  const rows = [[2026, 3], [2024, 1], [2025, 2]];
  for (const name of ["Year", "Jaar", "Fiscal year"]) { const d = data(sheet([[name, "Sales"], ...rows]), { range: "A1:B4", type: "bar" }); assert.deepEqual([d.labels, series(d)], [["2026", "2024", "2025"], { Sales: [3, 1, 2] }], name); }
  assert.deepEqual(Object.keys(series(data(sheet([["Pieces", "Sales"], [2010, 3], [1950, 1], [1999, 2]]), { range: "A1:B4", type: "bar" }))), ["Pieces", "Sales"]);
});

test("a first row with a word among its numbers is data, and one with words and a year is names", () => {
  const d = data(sheet([["North", "n/a", 3], ["South", 2, 4]]), { range: "A1:C2", type: "bar" });
  assert.deepEqual([d.head, d.labels, d.series.map((s) => s.values)], [false, ["North", "South"], [[null, 2], [3, 4]]]);
  assert.deepEqual(series(data(sheet([["Region", "Sales", 2025], ["N", 1, 2], ["S", 3, 4]]), { range: "A1:C3", type: "bar" })), { Sales: [1, 3], 2025: [2, 4] });
});

test("rows and columns hidden by hand or in a closed group stay out of a chart, unless it shows hidden data", () => {
  const m = sheet([["Who", "x", "y"], ["a", 1, 10], ["b", 50, 20], ["c", 3, 30]], { op: "rows.hide", at: 3, count: 1, hidden: true });
  const ch = { range: "A1:C4", type: "bar" };
  assert.deepEqual([data(m, ch).labels, series(data(m, ch))], [["a", "c"], { x: [1, 3], y: [10, 30] }]);
  assert.deepEqual(data(m, { ...ch, hidden: true }).labels, ["a", "b", "c"]);
  applySheetOps(m, [{ op: "cols.hide", at: "C", hidden: true }]);
  assert.deepEqual(series(data(m, ch)), { x: [1, 3] });
  applySheetOps(m, [{ op: "rows.hide", at: 3, count: 1, hidden: false }, { op: "rows.group", at: 2, count: 2 }, { op: "rows.fold", at: 2, closed: true }]);
  assert.deepEqual(data(m, ch).labels, ["c"]);
});

test("a filter counts for series in rows too, and the row of names stays", () => {
  const m = sheet([["Who", "Jan", "Feb"], ["A", 1, 2], ["B", 3, 4], ["C", 5, 6]], { op: "table.add", id: "t1", range: "A1:C4" }, { op: "filter.set", table: "t1", col: "A", values: ["A", "C"] });
  const d = data(m, { range: "A1:C4", type: "line", byRows: true });
  assert.deepEqual([d.labels, series(d)], [["Jan", "Feb"], { A: [1, 2], C: [5, 6] }]);
});

test("a chart's own settings last: hidden data shown, stacked to 100%, to Excel and back", () => {
  const m = sheet([["Who", "x", "y"], ["a", 1, 10], ["b", 50, 20], ["c", 3, 30]], { op: "chart.add", id: "c1", type: "area", range: "A1:C4", stacked: "percent", hidden: true }, { op: "chart.add", id: "c2", type: "bar", range: "A1:C4" }, { op: "rows.hide", at: 3, count: 1, hidden: true });
  const [a, b] = normalizeSheet(JSON.parse(JSON.stringify(m.sheets.s1))).charts;
  assert.deepEqual([a.stacked, a.hidden, b.stacked, b.hidden], ["percent", true, undefined, undefined]);
  const back = Object.values(readXlsx(xlsx(m, { engine: createEngine(m) })).sheets)[0].charts;
  assert.deepEqual(back.map((c) => [c.hidden, c.range]), [[true, "A1:C4"], [undefined, "A1:C4"]]);
  applySheetOps(m, [{ op: "chart.update", chart: "c1", hidden: false, stacked: true }]);
  assert.deepEqual([m.sheets.s1.charts[0].stacked, m.sheets.s1.charts[0].hidden], [true, undefined]);
});

test("the key of a scatter lists its series, not its x", () => {
  const m = sheet([["Weight", "Price", "Cost"], [1, 10, 5], [2, 20, 8], [3, 30, 9]]), ch = { range: "A1:C4", type: "scatter" };
  const words = [...chartSvg(ch, data(m, ch), { w: 500, h: 300 }).matchAll(/<rect[^>]*fill="(#\w+)"\/><text[^>]*>([^<]+)</g)].map((x) => x[2]);
  assert.deepEqual(words, ["Price", "Cost"]);
});

test("a scatter over dates has its days as x", () => {
  const m = sheet([["Day", "Price"], ["2026-01-05", 10], ["2026-03-01", 20], ["2026-12-24", 30]]), d = data(m, { range: "A1:B4", type: "scatter" });
  assert.deepEqual([d.xDays, d.xNumbers, d.series.map((s) => s.name)], [true, [46027, 46082, 46380], ["Day", "Price"]]);
  // a line keeps them as labels, and times of the day are no days
  assert.equal(data(m, { range: "A1:B4", type: "line" }).labelCol, true);
  assert.equal(data(sheet([["At", "Price"], ["8:30", 10], ["9:15", 20]]), { range: "A1:B3", type: "scatter" }).xDays, undefined);
});
