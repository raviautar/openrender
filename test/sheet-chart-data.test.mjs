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
