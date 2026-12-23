// A chart made from a table leads with the money (sheet-lead.js), keeps a title that follows its data (auto), and draws
// thousands of rows as their sums, by region or by month (group). Made-up orders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, autoTitle, titleOf, chartSvg } from "../viewer/sheet-chart.js";
import { leadScore } from "../viewer/sheet-lead.js";
import { toSerial } from "../viewer/sheet-format.js";

const REGIONS = ["North", "South", "East", "West"];
function orders(n = 2000) {
  const rows = [["Date", "Region", "Qty", "Price", "Amount", "Incl. VAT"]];
  for (let i = 0; i < n; i++) { const q = 1 + (i % 5), p = 10 + (i % 3); rows.push([{ v: toSerial(2026, 1, 1) + (i % 180), fmt: "dd-mm-yyyy" }, REGIONS[i % 4], q, { v: p, fmt: "€ #,##0.00" }, { v: q * p, fmt: "€ #,##0.00" }, { v: q * p * 1.21, fmt: "€ #,##0.00" }]); }
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }]);
  return { m, e: createEngine(m), rows };
}

test("the money leads: Amount over Qty, the price a piece and Incl. VAT", () => {
  const s = (name, unit) => leadScore({ name, unit });
  assert.ok(s("Amount", "€") > s("Incl. VAT", "€") && s("Incl. VAT", "€") > s("Price", "€") && s("Amount", "€") > s("Qty", ""));
  assert.equal(s("Revenue", "€"), s("Costs", "€"), "two sums of money lead together");
});

test("by region: 2,000 orders are four bars, each the sum of its region", () => {
  const { m, e, rows } = orders();
  const d = chartData(e, "s1", { range: "B1:B2001,E1:E2001", group: "label" }, null, m.sheets.s1);
  assert.deepEqual(d.labels, REGIONS);
  const want = REGIONS.map((r) => rows.slice(1).filter((x) => x[1] === r).reduce((a, x) => a + x[4].v, 0));
  assert.deepEqual(d.series[0].values, want);
  assert.equal(autoTitle(d), "Amount by Region");
});

test("by month: days over six months are six points in time order", () => {
  const { m, e } = orders();
  const d = chartData(e, "s1", { range: "A1:A2001,E1:E2001", group: "month" }, null, m.sheets.s1);
  assert.deepEqual(d.labels, ["Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026"]);
  assert.equal(autoTitle(d), "Amount by month");
  assert.equal(Math.round(d.series[0].values.reduce((a, b) => a + b, 0)), Math.round(chartData(e, "s1", { range: "A1:A2001,E1:E2001" }, null, m.sheets.s1).series[0].values.reduce((a, b) => a + b, 0)));
});

test("a title that follows its data: renamed column, new title; a typed title stays", () => {
  const { m, e } = orders(50);
  applySheetOps(m, [{ op: "chart.add", type: "bar", range: "B1:B51,E1:E51", group: "label", auto: true, title: "Amount by Region" }]);
  const ch = m.sheets.s1.charts[0];
  assert.deepEqual([ch.group, ch.auto], ["label", true]);
  applySheetOps(m, [{ op: "cells.set", at: "E1", values: [["Turnover"]] }]);
  const e2 = createEngine(m), d = chartData(e2, "s1", ch, null, m.sheets.s1);
  assert.equal(titleOf(ch, d), "Turnover by Region");
  assert.match(chartSvg(ch, d, { w: 400, h: 240 }), /Turnover by Region/);
  applySheetOps(m, [{ op: "chart.update", chart: ch.id, title: "Sales per region" }]);
  assert.equal(m.sheets.s1.charts[0].auto, undefined);
  assert.equal(titleOf(m.sheets.s1.charts[0], d), "Sales per region");
  void e;
});

test("a group that isn't one is refused, and null takes it off", () => {
  const { m } = orders(10);
  applySheetOps(m, [{ op: "chart.add", type: "bar", range: "B1:B11,E1:E11", group: "label" }]);
  const id = m.sheets.s1.charts[0].id;
  assert.throws(() => applySheetOps(m, [{ op: "chart.update", chart: id, group: "week" }]), /group is/);
  applySheetOps(m, [{ op: "chart.update", chart: id, group: null }]);
  assert.equal(m.sheets.s1.charts[0].group, undefined);
});
