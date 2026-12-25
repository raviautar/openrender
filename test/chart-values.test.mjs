// Each value written on the chart (Google's and Excel's data labels), for paper, a slide and a phone, where nobody can
// point at a bar: values: true on a sheet's and a slide's chart, "values: yes" in a doc's. Out to Excel and PowerPoint as
// data labels, and back in with them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { fitChart } from "../viewer/sheet-shape.js";
import { chartSvg } from "../viewer/chart-draw.js";
import { readChart, writeChart, chartPicture } from "../viewer/doc-art.js";
import { drawCharts, chartTags } from "../viewer/chart-from.js";
import { chartSpec, chartHtml, specOf } from "../viewer/slide-chart.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { unzip } from "../lib/zip.mjs";
import { chartPart } from "../lib/pptx-chart-out.mjs";
import { chartOf } from "../lib/pptx-chart.mjs";
import { emptyTheme } from "../lib/pptx-look.mjs";
import { readXml } from "../lib/xml-read.mjs";
import { checkXml, checkPackage } from "./xlsx-strict.mjs";

const L = ["Jan", "Feb", "Mar"], words = (svg) => [...svg.matchAll(/<text[^>]*font-weight="600"[^>]*>([^<]*)/g)].map((m) => m[1]);
const draw = (type, series, x = {}, unit = "") => chartSvg({ type, values: true, ...x }, { labels: L, series, unit }, { w: 420, h: 260 });
const one = [{ name: "Orders", values: [120, 90, 240] }], net = [{ name: "Net", values: [40, -25, 60] }];

test("every value stands on its bar, point, step or slice; without values none does", () => {
  for (const type of ["bar", "column", "line", "area"]) assert.deepEqual(words(draw(type, one)), ["120", "90", "240"], type);
  assert.deepEqual(words(draw("bar", net)), ["40", "-25", "60"]);
  assert.deepEqual(words(draw("waterfall", net)), ["+40", "-25", "+60"]);
  assert.deepEqual(words(draw("stacked", one)), ["120", "90", "240"]);
  assert.match(draw("pie", one), /120<tspan[^>]*>27%/);
  assert.deepEqual(words(draw("bar", one, { values: false })), []);
  // shares as shares, money with its cents on every value, a big number short
  const parts = [{ name: "A", values: [3, 1, 1] }, { name: "B", values: [1, 1, 2] }];
  assert.deepEqual(words(draw("bar", parts, { stacked: "percent" })).slice(0, 3), ["75%", "50%", "33%"]);
  assert.deepEqual(words(draw("bar", [{ name: "Price", values: [5.9, 6, 6.8] }], {}, "€")), ["€5.90", "€6.00", "€6.80"]);
  assert.deepEqual(words(draw("bar", [{ name: "Cost", values: [12500, 1234567, 90000] }], {}, "€")), ["€12.5K", "€1.23M", "€90K"]);
  // the same decimals on each: 5.0 beside 5.3
  const kg = (values, type = "bar", unit = "") => words(draw(type, [{ name: "Kg", values }], {}, unit));
  assert.deepEqual(kg([5, 5.3, 4.6]), ["5.0", "5.3", "4.6"]); assert.deepEqual(kg([30.9, 29, 17.14], "line"), ["30.90", "29.00", "17.14"]);
  assert.deepEqual(kg([1300, 12345.6, -900.5]), ["1,300.0", "12.3K", "-900.5"]); assert.deepEqual(kg([0.5, 0.25, 0.125]), ["0.500", "0.250", "0.125"]);
  assert.deepEqual(kg([1 / 3, 2, 0]), ["0.33", "2.00", "0.00"]); assert.deepEqual(kg([0.12, 0.125, 1], "bar", "%"), ["12.0%", "12.5%", "100.0%"]);
  assert.deepEqual(kg([5, 5.5, -2], "waterfall"), ["+5.0", "+5.5", "-2.0"]); assert.match(draw("pie", [{ name: "Kg", values: [5, 5.3, 4.6] }]), />5\.0<tspan/);
  // written as the sheet writes numbers: a comma in the Netherlands, € after the number in Germany
  const says = (locale, values, unit = "") => words(chartSvg({ type: "bar", values: true }, { labels: L, series: [{ name: "Kg", values }], unit, locale }, { w: 420, h: 260 }));
  assert.deepEqual(says("nl-NL", [5, 5.3, 1200.5]), ["5,0", "5,3", "1.200,5"]); assert.deepEqual(says("de-DE", [5.9, 6, -7], " €"), ["5,90\u00a0€", "6,00\u00a0€", "-7,00\u00a0€"]);
  const spec = (type, values) => chartPart({ type, values: true, labels: L, series: [{ name: "Kg", values }] }).xml;
  assert.match(spec("bar", [5, 5.3, 4.6]), /<c:dLbls><c:numFmt formatCode="#,##0\.0" sourceLinked="0"\/>/); assert.doesNotMatch(spec("bar", [5, 6, 7]), /<c:dLbls><c:numFmt/);
  assert.match(spec("waterfall", [5, 5.5, -2]), /formatCode="&quot;-&quot;#,##0\.0"/);
  // no two lie on each other, however many bars there are
  const many = chartSvg({ type: "bar", values: true }, { labels: Array.from({ length: 60 }, (_, i) => `D${i}`), series: [{ name: "N", values: Array.from({ length: 60 }, (_, i) => 1000 + i) }], unit: "" }, { w: 420, h: 260 });
  const at = [...many.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-weight="600"[^>]*>([^<]*)/g)].map((m) => [Number(m[1]), Number(m[2]), m[3].length * 5.9]);
  assert.ok(at.length > 3 && at.length < 60);
  for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) assert.ok(Math.abs(a[0] - b[0]) >= (a[2] + b[2]) / 2 || Math.abs(a[1] - b[1]) >= 10);
});

function sheet() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Month", "Sales", "Costs"], ["Jan", 120, 80], ["Feb", 150, 90], ["Mar", 90, 85]] }]);
  return m;
}
test("a sheet's chart: set, kept, taken off; to Excel as data labels its strict reader takes, and back", () => {
  const m = sheet();
  const kinds = ["bar", "column", "stacked", "line", "area", "pie", "donut", "combo", "waterfall", "histogram"];
  applySheetOps(m, kinds.map((type, i) => ({ op: "chart.add", type, range: "A1:C4", id: `c${i}`, at: `E${i * 14 + 1}`, values: true })));
  applySheetOps(m, [{ op: "chart.add", type: "bar", range: "A1:C4", id: "plain", at: "N1" }]);
  assert.ok(m.sheets.s1.charts.every((c) => c.id === "plain" ? !("values" in c) : c.values === true));
  assert.equal(fitChart(m.sheets.s1.charts[0]).values, true, "kept when the file is read");
  const e = createEngine(m), file = xlsx(m, { value: e.value, engine: e }), parts = Object.entries(unzip(file)).filter(([n]) => /charts\/chart\d+\.xml$/.test(n));
  assert.equal(parts.length, 11);
  checkPackage(file);
  for (const [n, data] of parts) {
    const xml = data.toString("utf8");
    checkXml(n, xml);
    // where a data label may stand, by kind: Excel calls the file broken otherwise
    if (/<c:(areaChart|pieChart|doughnutChart)/.test(xml)) assert.doesNotMatch(xml, /dLblPos/);
    if (/grouping val="stacked"/.test(xml)) assert.doesNotMatch(xml, /dLblPos val="outEnd"/);
    for (const s of xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)) if (s[0].includes("<c:dLbls>") && s[0].includes("<c:cat>")) assert.ok(s[0].indexOf("<c:dLbls>") < s[0].indexOf("<c:cat>"), "before the names");
  }
  const back = readXlsx(file).sheets.s1.charts;
  assert.deepEqual(back.map((c) => !!c.values), m.sheets.s1.charts.map((c) => !!c.values));
  applySheetOps(m, [{ op: "chart.update", chart: "c0", values: false }]);
  assert.ok(!("values" in m.sheets.s1.charts[0]));
});

test("a doc's chart: values: yes, written back as it was; somebody's own line by that name stays a line of theirs", () => {
  const text = "type: bar\ntitle: Signups\nvalues: yes\nid: abc234\n\nMonth,2026\nJan,120\nFeb,90";
  const c = readChart(text);
  assert.equal(c.values, true);
  assert.equal(writeChart(c), text);
  assert.deepEqual(words(chartPicture(text).svg).slice(1), ["120", "90"]);
  assert.equal(readChart(text.replace("values: yes\n", "")).values, undefined);
  const own = readChart("type: bar\nvalues: in thousands\n\nMonth,2026\nJan,120");
  assert.equal(own.values, undefined);
  assert.deepEqual(own.more, ["values: in thousands"]);
  assert.equal(readChart("type: bar\nValues: a,b\nJan,120\nFeb,90").rows.length, 3, "a first row of the table is no setting");
});

test("a slide's chart: an agent's tag, the editor's spec, and to PowerPoint and back", async () => {
  const { html } = await drawCharts(`<svg width="900" height="400" data-oa-chart='{"type":"column","values":true,"labels":["Jan","Feb"],"series":[{"name":"Orders","values":[120,90]}]}'></svg>`, {});
  assert.deepEqual(words(html), ["120", "90"]);
  assert.equal(chartTags(html)[0].spec.values, true);
  const spec = chartSpec([["", "Orders"], ["Jan", "120"], ["Feb", "90"]], { type: "line", values: true });
  const drawn = chartHtml(spec, { x: 0, y: 0, w: 900, h: 500 }), kept = specOf(chartTags(drawn)[0] && JSON.stringify(chartTags(drawn)[0].spec));
  assert.equal(kept.values, true);
  assert.equal("values" in chartSpec([["", "Orders"], ["Jan", "120"]], {}), false);
  for (const values of [true, undefined]) {
    const xml = chartPart({ ...spec, values }, { fontPx: 16 }).xml;
    checkXml("chart", xml);
    const r = readXml(Buffer.from(xml)), c = chartOf(r.n === "c:chartSpace" ? r : r.c.find((k) => k.n === "c:chartSpace"), { ...emptyTheme(), map: new Map() });
    assert.equal(c.chart.values, values);
  }
});
