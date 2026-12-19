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
