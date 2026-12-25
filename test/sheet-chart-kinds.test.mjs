// Sheets: a donut, bars and a line (combo), a waterfall, a histogram and a radar, drawn, said in words, and out to Excel and back as themselves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg, chartWords } from "../viewer/sheet-chart.js";
import { waterfallSteps, WATERFALL, histogramBins } from "../viewer/chart-draw.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { unzip } from "../lib/zip.mjs";

function book() {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [
    { op: "cells.set", at: "A1", values: [["Month", "Sales", "Costs", "Margin"], ["Jan", 120, 80, 40], ["Feb", 150, 90, 60], ["Mar", 90, 85, 5]] },
    { op: "cells.set", at: "A10", values: [["Step", "Amount"], ["Start", 1000], ["Sales", 450], ["Refunds", -120], ["Rent", -300], ["Total", "=SUM(B11:B14)"]] },
    { op: "chart.add", type: "donut", range: "A1:B4", title: "Sales", id: "d" },
    { op: "chart.add", type: "combo", range: "A1:D4", id: "c" },
    { op: "chart.add", type: "waterfall", range: "A10:B15", title: "Cash", id: "w" },
    { op: "cells.set", at: "A20", values: [["Visit", "Minutes"], ...[12, 18, 25, 31, 7, 44, 22, 19, 38, 15, 27, 52].map((v, i) => [`V${i + 1}`, v])] },
    { op: "chart.add", type: "histogram", range: "A20:B32", id: "h" },
    { op: "chart.add", type: "radar", range: "A1:C4", id: "r" },
  ]);
  return model;
}
const draw = (m, id) => { const e = createEngine(m), ch = m.sheets.s1.charts.find((c) => c.id === id), d = chartData(e, "s1", ch, null, m.sheets.s1); return { ch, d, svg: chartSvg(ch, d, { w: 480, h: 280 }) }; };

test("the three kinds are taken; a kind there isn't is refused with the list", () => {
  const m = book();
  assert.deepEqual(m.sheets.s1.charts.map((c) => c.type), ["donut", "combo", "waterfall", "histogram", "radar"]);
  assert.throws(() => applySheetOps(m, [{ op: "chart.add", type: "gauge", range: "A1:B4" }]), /type is .*donut, combo, waterfall, histogram, radar/);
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

test("a histogram counts the numbers into round buckets, drawn as bars that touch", () => {
  const b = histogramBins({ labels: [], series: [{ name: "Minutes", values: [12, 18, 25, 31, 7, 44, 22, 19, 38, 15, 27, 52, null] }] });
  assert.deepEqual(b.labels, ["0–10", "10–20", "20–30", "30–40", "40–50", "50–60"]);
  assert.deepEqual(b.values, [1, 4, 3, 2, 1, 1]);
  assert.equal(b.count, 12);
  assert.deepEqual(histogramBins({ labels: [], series: [{ values: [5, 5, 5] }] }).values, [3], "all the same: one bucket");
  const { svg, ch, d } = draw(book(), "h");
  assert.equal((svg.match(/<rect [^>]*rx="2"/g) || []).length, 6, "a bar a bucket");
  assert.match(svg, /<title>Minutes · 10–20: 4<\/title>/);
  assert.doesNotMatch(svg, /width="9" height="9"/, "no legend");
  assert.match(chartWords(ch, d), /^How Minutes spreads: 12 numbers counted in 6 buckets \(0–10, 10–20, 20–30, … 50–60\)/);
});

test("a radar: a spoke a label, a shape a series, rings at round numbers", () => {
  const { svg, ch, d } = draw(book(), "r");
  assert.equal((svg.match(/<polygon [^>]*fill-opacity="0.14"/g) || []).length, 2, "Sales and Costs");
  assert.equal((svg.match(/<line x1="240" y1="[\d.]+" x2="[\d.]+" y2="[\d.]+" stroke="#dbe4f3"\/>/g) || []).length, 3, "Jan, Feb, Mar");
  for (const t of ["Jan", "Feb", "Mar"]) assert.match(svg, new RegExp(`>${t}<`));
  assert.match(svg, /<title>Costs · Feb: 90<\/title>/);
  assert.match(chartWords(ch, d), /^2 series \(Sales, Costs\) round 3 spokes \(Jan, Feb, Mar\)/);
});

test("out to Excel and back: a doughnut, bars with a line, the waterfall as stacked columns on an unseen base, the histogram as columns without gaps, a radar, each read back as itself", () => {
  const m = book(), e = createEngine(m);
  const buf = xlsx(m, { value: e.value, engine: e });
  const back = readXlsx(buf).sheets.s1.charts;
  assert.deepEqual(back.map((c) => [c.type, c.range]), [["donut", "A1:B4"], ["combo", "A1:D4"], ["waterfall", "A10:B15"], ["histogram", "A20:B32"], ["radar", "A1:C4"]]);
  // what Excel shows: a radar of its own, and the histogram's buckets and counts
  const files = new Map(Object.entries(unzip(buf))), xml = [...files].filter(([k]) => /charts\/chart\d+\.xml$/.test(k)).map(([, v]) => String(v)).join("");
  assert.match(xml, /<c:radarChart><c:radarStyle val="marker"\/>/);
  assert.match(xml, /<c:gapWidth val="0"\/>/);
  assert.match(xml, /<c:pt idx="1"><c:v>10–20<\/c:v><\/c:pt>/);
});

test("saved beside a type the live version knows, so a write there keeps them; read with the kind first", () => {
  const m = book(), file = JSON.parse(sheetText(m.sheets.s1));
  assert.deepEqual(file.charts.map((c) => [c.type, c.kind]), [["pie", "donut"], ["bar", "combo"], ["bar", "waterfall"], ["bar", "histogram"], ["line", "radar"]]);
  // the live version (800bb081) reads a type it knows as itself, any other as bar, and keeps fields it doesn't know
  const OLD = ["bar", "line", "stacked", "column", "area", "pie", "scatter"];
  const there = { ...file, charts: file.charts.map((c) => ({ ...c, type: OLD.includes(c.type) ? c.type : "bar" })), cells: { ...file.cells, B2: { v: 999 } } };
  assert.deepEqual(normalizeSheet(there).charts.map((c) => c.type), ["donut", "combo", "waterfall", "histogram", "radar"]);
  assert.ok(normalizeSheet(there).charts.every((c) => !("kind" in c)), "the kind is only how it is saved");
  // saved the first way (by loop before this): as it was
  assert.deepEqual(normalizeSheet({ charts: [{ id: "a", type: "donut", range: "A1:B4" }, { id: "b", type: "radar", range: "A1:B4" }] }).charts.map((c) => c.type), ["donut", "radar"]);
  // changed there to another type: that type
  assert.deepEqual(normalizeSheet({ charts: [{ id: "a", type: "line", kind: "donut", range: "A1:B4" }, { id: "b", type: "stacked", kind: "combo", range: "A1:B4" }] }).charts.map((c) => c.type), ["line", "stacked"]);
});
