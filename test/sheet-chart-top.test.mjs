// A chart of the ten largest, and a chart that adds rows up, on the sheet and out to Excel and back.
import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { emptyBook, emptySheet, applySheetOps } from "../viewer/sheet-ops.js";
import { chartData, chartWords, autoTitle } from "../viewer/sheet-chart.js";
import { fitChart } from "../viewer/sheet-shape.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { chartXml } from "../lib/xlsx-charts.mjs";

// 60 orders of 12 customers; customer k buys for k + 1 each time, and K has no amounts yet
const rows = Array.from({ length: 60 }, (_, i) => [`Customer ${String.fromCharCode(65 + (i % 12))}`, i % 12 === 10 ? null : (i % 12) + 1, 1]);
const model = () => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Customer", "Amount", "Orders"], ...rows] }]); return m; };
const add = (m, chart) => applySheetOps(m, [{ op: "chart.add", type: "bar", range: "A1:B61", group: "label", id: "c1", ...chart }]);

test("the three largest customers by what they bought, the largest first, and it says so", () => {
  const m = model(); add(m, { top: 3 });
  const ch = m.sheets.s1.charts[0], d = chartData(createEngine(m), "s1", ch);
  assert.deepEqual([d.labels, d.series[0].values], [["Customer L", "Customer J", "Customer I"], [60, 50, 45]]);
  assert.equal(autoTitle(d), "Amount by Customer, the 3 largest");
  assert.match(chartWords(ch, d), /the 3 largest of 11 by Amount/);
  const low = chartData(createEngine(m), "s1", { ...ch, top: -2 });
  assert.deepEqual([low.labels, low.series[0].values], [["Customer A", "Customer B"], [5, 10]], "one without numbers isn't the smallest");
  assert.deepEqual(chartData(createEngine(m), "s1", { ...ch, top: 50 }).labels.length, 11);
  assert.equal(autoTitle(chartData(createEngine(m), "s1", { ...ch, top: 50 })), "Amount by Customer", "nothing left out, nothing said");
});

test("other numbers follow the first one's order; rows that aren't summed can be the largest too", () => {
  const m = model(), e = createEngine(m);
  assert.deepEqual(chartData(e, "s1", { type: "bar", range: "A1:C61", group: "label", top: 2 }).series.map((s) => s.values), [[60, 50], [5, 5]]);
  assert.deepEqual(chartData(e, "s1", { type: "bar", range: "A1:B13", top: 2 }).labels, ["Customer L", "Customer J"]);
});

test("it is set, changed and taken away, and a file with nonsense in it still opens", () => {
  const m = model(); add(m, { top: 3 });
  applySheetOps(m, [{ op: "chart.update", chart: "c1", top: -5 }]); assert.equal(m.sheets.s1.charts[0].top, -5);
  applySheetOps(m, [{ op: "chart.update", chart: "c1", top: null }]); assert.equal("top" in m.sheets.s1.charts[0], false);
  assert.throws(() => applySheetOps(m, [{ op: "chart.update", chart: "c1", top: "ten" }]), /top is a whole number: 10 for the ten largest/);
  assert.equal(fitChart({ id: "c", type: "bar", range: "A1:B4", at: "D1", top: "x" }).top, undefined);
});

test("out to Excel with the sums it draws, not every row, and back as it was", () => {
  for (const chart of [{}, { top: 3 }, { top: -3, type: "column" }, { type: "pie", top: 4 }, { type: "line", range: "A1:C61" }, { type: "stacked", range: "A1:C61" }, { type: "bar", range: "A1:B13", group: null, top: 5 }]) {
    const m = model(); add(m, chart);
    const e = createEngine(m), ch = m.sheets.s1.charts[0], d = chartData(e, "s1", ch), xml = chartXml(ch, d, () => "Sheet1");
    const drawn = /<c:cat><c:strLit>([\s\S]*?)<\/c:strLit>/.exec(xml)[1];
    assert.deepEqual([...drawn.matchAll(/<c:v>([^<]*)/g)].map((x) => x[1]), d.labels, JSON.stringify(chart));
    assert.doesNotMatch(xml.replace(/<c:extLst>[\s\S]*?<\/c:extLst>/g, ""), /B\$61|B\$13/, "no cells Excel would draw row by row");
    const left = [], back = readXlsx(xlsx(m, { value: e.value, engine: e, left })).sheets.s1.charts[0];
    for (const k of ["type", "range", "group", "top"]) assert.equal(back[k], ch[k], `${JSON.stringify(chart)} ${k}`);
    assert.deepEqual(chartData(e, "s1", back).labels, d.labels);
    assert.match(JSON.stringify(left), /numbers don't follow the cells there/);
  }
});
