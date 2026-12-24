// Sheets: a donut, bars and a line (combo) and a waterfall, drawn, said in words, and out to Excel and back as themselves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg, chartWords } from "../viewer/sheet-chart.js";
import { waterfallSteps, WATERFALL } from "../viewer/chart-draw.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";

function book() {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [
    { op: "cells.set", at: "A1", values: [["Month", "Sales", "Costs", "Margin"], ["Jan", 120, 80, 40], ["Feb", 150, 90, 60], ["Mar", 90, 85, 5]] },
    { op: "cells.set", at: "A10", values: [["Step", "Amount"], ["Start", 1000], ["Sales", 450], ["Refunds", -120], ["Rent", -300], ["Total", "=SUM(B11:B14)"]] },
    { op: "chart.add", type: "donut", range: "A1:B4", title: "Sales", id: "d" },
    { op: "chart.add", type: "combo", range: "A1:D4", id: "c" },
    { op: "chart.add", type: "waterfall", range: "A10:B15", title: "Cash", id: "w" },
  ]);
  return model;
}
const draw = (m, id) => { const e = createEngine(m), ch = m.sheets.s1.charts.find((c) => c.id === id), d = chartData(e, "s1", ch, null, m.sheets.s1); return { ch, d, svg: chartSvg(ch, d, { w: 480, h: 280 }) }; };

test("the three kinds are taken; a kind there isn't is refused with the list", () => {
  const m = book();
  assert.deepEqual(m.sheets.s1.charts.map((c) => c.type), ["donut", "combo", "waterfall"]);
  assert.throws(() => applySheetOps(m, [{ op: "chart.add", type: "radar", range: "A1:B4" }]), /type is one of .*donut, combo, waterfall/);
  applySheetOps(m, [{ op: "chart.update", chart: "c", type: "donut" }]);
  assert.equal(m.sheets.s1.charts.find((c) => c.id === "c").type, "donut");
});

test("a donut is a ring with its total in the middle", () => {
  const { svg, ch, d } = draw(book(), "d");
  assert.equal((svg.match(/<path d="M[^"]* A[^"]* L[^"]* A[^"]* Z"/g) || []).length, 3, "three ring slices");
  assert.match(svg, />360</, "the total, 120 + 150 + 90");
  assert.match(chartWords(ch, d), /^3 slices of Sales/);
});

test("bars and a line: the last series is a line over the others' bars", () => {
  const { svg, ch, d } = draw(book(), "c");
  const bars = (svg.match(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" rx="2"/g) || []).filter((r) => !/width="9"/.test(r)).length;
  assert.equal(bars, 6, "Sales and Costs, three months each");
  assert.match(svg, /<path d="M[^"]+" fill="none" stroke="#1fa67a"/, "Margin, the third colour, as a line");
  assert.match(chartWords(ch, d), /2 series as bars \(Sales, Costs\) and Margin as a line/);
});

test("a waterfall: the start a level, each step from where the one before ended, the total on zero", () => {
  const steps = waterfallSteps({ labels: ["Start", "Sales", "Refunds", "Rent", "Total"], series: [{ values: [1000, 450, -120, -300, 1030] }] });
  assert.deepEqual(steps, [{ from: 0, to: 1000, total: true }, { from: 1000, to: 1450 }, { from: 1450, to: 1330 }, { from: 1330, to: 1030 }, { from: 0, to: 1030, total: true }]);
  // a total row with no number of its own shows the sum so far; a first row that is a step starts from zero
  assert.deepEqual(waterfallSteps({ labels: ["Jan", "Feb", "Net"], series: [{ values: [100, -30, null] }] }), [{ from: 0, to: 100 }, { from: 100, to: 70 }, { from: 0, to: 70, total: true }]);
  const { svg, d } = draw(book(), "w");
  assert.deepEqual(d.labels, ["Start", "Sales", "Refunds", "Rent", "Total"], "the total row isn't left out, as other charts leave it");
  for (const c of [WATERFALL.total, WATERFALL.up, WATERFALL.down]) assert.ok(svg.includes(`fill="${c}"`), c);
  assert.doesNotMatch(svg, /<rect x="\d+" y="[\d.]+" width="9" height="9"/, "no legend");
});

test("out to Excel and back: a doughnut, bars with a line, and the waterfall as stacked columns on an unseen base, each read back as itself", () => {
  const m = book(), e = createEngine(m);
  const buf = xlsx(m, { value: e.value, engine: e });
  const back = readXlsx(buf).sheets.s1.charts;
  assert.deepEqual(back.map((c) => [c.type, c.range]), [["donut", "A1:B4"], ["combo", "A1:D4"], ["waterfall", "A10:B15"]]);
});
