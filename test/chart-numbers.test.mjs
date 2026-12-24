// The numbers a chart shows, in docs, slides and sheets: every expected value here is counted by hand from the small table
// beside it. Read back from the SVG: what the axis says, what the tips say, and where a bar or a dot is on that axis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartSvg, withUnit, PALETTE } from "../viewer/chart-draw.js";
import { readChart, cellNumber, columnNumbers, chartNumbers, chartPicture, artAlt, undrawn } from "../viewer/doc-art.js";
import { chartOf, chartPicture as slidePicture } from "../lib/pptx-chart.mjs";
import { chartXml, chartFrom, chartNotes, readCharts } from "../lib/xlsx-charts.mjs";
import { readXml } from "../lib/xml-read.mjs";
import { emptyTheme } from "../lib/pptx-look.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg as sheetSvg } from "../viewer/sheet-chart.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip, unzip } from "../lib/zip.mjs";

const plain = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");
const tips = (svg) => [...svg.matchAll(/<title>([^<]*)</g)].map((m) => plain(m[1]));
const texts = (svg, anchor) => [...svg.matchAll(/<text ([^>]*)>([^<]*)</g)].filter((m) => (anchor ? m[1].includes(`text-anchor="${anchor}"`) : !m[1].includes("text-anchor"))).map((m) => plain(m[2]));
const axis = (svg) => texts(svg, "end"), along = (svg) => texts(svg, "middle");
const dots = (svg) => [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
// How high a point is, measured on the axis' own lines: 0 at the lowest, 1 at the highest.
const height = (svg, y) => { const g = [...svg.matchAll(/<line x1="[\d.]+" y1="([\d.]+)" x2="[\d.]+" y2="\1" stroke="#dbe4f3"/g)].map((m) => Number(m[1])); return (Math.max(...g) - y) / (Math.max(...g) - Math.min(...g)); };
const near = (a, b, by = 0.005) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const draw = (type, labels, series, o = {}, size = { w: 640, h: 333 }) => chartSvg({ type, legend: false, ...o }, { labels, unit: "", series: Object.entries(series).map(([name, values]) => ({ name, values })), ...o.d }, size);

// ---------- the axis

test("an axis label says its own number, whatever the step", () => {
  // steps of 250,000
  assert.deepEqual(axis(draw("bar", ["2025", "2026"], { v: [1e6, 1.25e6] })), ["0", "250K", "500K", "750K", "1M", "1.25M"]);
  assert.deepEqual(axis(draw("bar", ["a"], { v: [1.25e9] })), ["0", "250M", "500M", "750M", "1B", "1.25B"]);
  const ticks = axis(draw("scatter", ["1", "2"], { v: [1020000, 1080000] }));
  assert.deepEqual(ticks, ["1.02M", "1.04M", "1.06M", "1.08M"]);
  assert.deepEqual(axis(draw("scatter", ["1", "2"], { v: [20210, 20290] })), ["20.2K", "20.22K", "20.24K", "20.26K", "20.28K", "20.3K"]);
  // round steps read as ever
  assert.deepEqual(axis(draw("bar", ["a"], { v: [100000] })), ["0", "20K", "40K", "60K", "80K", "100K"]);
  assert.deepEqual(axis(draw("bar", ["a"], { v: [12e6] })), ["0", "2.5M", "5M", "7.5M", "10M", "12.5M"]);
  assert.deepEqual(axis(draw("bar", ["a"], { v: [0.4] }, { d: { unit: "%" } })), ["0%", "10%", "20%", "30%", "40%"]);
});

test("a tip has three figures or more, and a number too small for that is 2e-7", () => {
  assert.deepEqual([1250000, 1234567, 12345678, 120000, 12345, 1234.5, 2e9].map((n) => withUnit(n)), ["1.25M", "1.23M", "12.3M", "120K", "12.3K", "1,234.5", "2B"]);
  assert.deepEqual([0.0000005, 0.0000002, 0.0000125, 0.000125].map((n) => withUnit(n)), ["5e-7", "2e-7", "0.0000125", "0.000125"]);
  assert.deepEqual(axis(draw("bar", ["a"], { v: [0.0000005] })), ["0", "1e-7", "2e-7", "3e-7", "4e-7", "5e-7"]);
  assert.deepEqual([withUnit(-1250000, "$"), withUnit(0.35, "%")], ["-$1.25M", "35%"]);
});

// ---------- lines and areas

test("of many points, one that stands alone has a dot; an unbroken line has none", () => {
  const days = Array.from({ length: 60 }, (_, i) => `D${i + 1}`);
  assert.equal(dots(draw("line", days, { kg: days.map((_, i) => (i % 2 ? null : 10 + i)) })).length, 30);
  const last = draw("line", days.slice(0, 45), { kg: days.slice(0, 45).map((_, i) => (i === 43 ? null : i === 44 ? 900 : 100)) });
  assert.deepEqual(tips(last), ["kg · D45: 900"]);
  assert.equal(dots(draw("line", days, { kg: days.map((_, i) => i) })).length, 0);
  assert.equal(dots(draw("line", days.slice(0, 40), { kg: days.slice(0, 40).map((_, i) => i) })).length, 40);
});

test("stacked areas stand on each other: the top edge is the sum; lines stay where they are", () => {
  // North 30, 40 and South 50, 60: 80 and 100
  const d = { North: [30, 40], South: [50, 60] }, svg = draw("area", ["Q1", "Q2"], d, { stacked: true });
  assert.equal(axis(svg).at(-1), "100");
  assert.deepEqual(dots(svg).map(([, y]) => Math.round(height(svg, y) * 100)), [30, 40, 80, 100]);
  assert.deepEqual(tips(svg), ["North · Q1: 30", "North · Q2: 40", "South · Q1: 50", "South · Q2: 60"]);
  // a missing value adds nothing; where all are missing there is a gap
  const gap = draw("area", ["a", "b", "c", "d"], { x: [10, null, null, 10], y: [10, 20, null, 5] }, { stacked: true });
  assert.deepEqual(dots(gap).map(([, y]) => Math.round(height(gap, y) * 20)), [10, 10, 20, 20, 15]);
  // below zero: 50, then 50 - 20
  const down = draw("area", ["a", "b"], { x: [50, 50], y: [-20, 10] }, { stacked: true });
  assert.equal(axis(down).at(-1), "60");
  assert.deepEqual(dots(down).map(([, y]) => Math.round(height(down, y) * 60)), [50, 50, 30, 60]);
  // a line chart that was stacked as bars: 30 to 60, each from zero
  const lines = draw("line", ["Q1", "Q2"], d, { stacked: true });
  assert.equal(axis(lines).at(-1), "60");
  assert.deepEqual(dots(lines).map(([, y]) => Math.round(height(lines, y) * 60)), [30, 40, 50, 60]);
  assert.equal(draw("area", ["Q1", "Q2"], d), draw("area", ["Q1", "Q2"], d, { stacked: false }));
});

test("stacked to 100%: each part as a share of its bar, with its own value in the tip", () => {
  // 30 of 80 and 40 of 200; 50 of 80 and 160 of 200
  const svg = draw("stacked", ["Q1", "Q2"], { North: [30, 40], South: [50, 160] }, { stacked: "percent" });
  assert.deepEqual(axis(svg), ["0%", "20%", "40%", "60%", "80%", "100%"]);
  assert.deepEqual(tips(svg), ["North · Q1: 30 (37.5%)", "North · Q2: 40 (20%)", "South · Q1: 50 (62.5%)", "South · Q2: 160 (80%)"]);
  // the setting means nothing to a pie
  assert.equal(draw("pie", ["a", "b"], { v: [1, 3] }, { stacked: "percent" }), draw("pie", ["a", "b"], { v: [1, 3] }));
});

// ---------- the x of a scatter

test("dates are x in a scatter, on whole days, months and years", () => {
  // one day, then 363: the second is 1/364 of the way
  const svg = draw("scatter", ["2026-01-01", "2026-01-02", "2026-12-31"], { kg: [80, 79, 70] }), [a, b, c] = dots(svg).map(([x]) => x);
  near((b - a) / (c - a), 1 / 364, 0.0005);
  assert.deepEqual(tips(svg), ["Jan 1, 2026: 80", "Jan 2, 2026: 79", "Dec 31, 2026: 70"]);
  assert.deepEqual(along(svg), ["Jan 2026", "Mar 2026", "May 2026", "Jul 2026", "Sep 2026", "Nov 2026", "Jan 2027"]);
  assert.deepEqual(along(draw("scatter", ["2024-02-28", "2024-03-01"], { v: [1, 2] })), ["Feb 28, 2024", "Feb 29, 2024", "Mar 1, 2024"]);
  assert.deepEqual(along(draw("scatter", ["2000-05-01", "2030-05-01"], { v: [1, 2] })), ["2000", "2005", "2010", "2015", "2020", "2025", "2030", "2035"]);
  assert.deepEqual(along(draw("scatter", ["2026-05-01"], { v: [1] })), ["May 1, 2026", "May 2, 2026"]);
  // numbers given as days
  assert.deepEqual(tips(chartSvg({ type: "scatter" }, { labels: ["", ""], xNumbers: [46023, 46024], xDays: true, unit: "", series: [{ name: "", values: [46023, 46024] }, { name: "v", values: [1, 2] }] }, { w: 640, h: 333 })), ["Jan 1, 2026: 1", "Jan 2, 2026: 2"]);
  // words, and what may be one day or another, count 1, 2, 3
  for (const l of [["Ann", "Bob"], ["03/04/2026", "04/04/2026"], ["2026-02-30", "2026-13-01"]]) assert.deepEqual(tips(draw("scatter", l, { v: [5, 6] })), ["1, 5", "2, 6"]);
});

test("years as x have no comma and no halves", () => {
  const at = (xs) => chartSvg({ type: "scatter" }, { labels: xs.map(String), xNumbers: xs, unit: "", series: [{ name: "Year", values: xs }, { name: "v", values: xs.map((_, i) => i + 1) }] }, { w: 640, h: 333 });
  assert.deepEqual(along(at([2022, 2023, 2024])), ["2022", "2023", "2024"]);
  assert.deepEqual(tips(at([2022, 2023])), ["2022, 1", "2023, 2"]);
  assert.deepEqual(along(at([2024])), ["2023", "2024", "2025"]);
  assert.deepEqual(along(at([2022, 2500])), ["2,000", "2,100", "2,200", "2,300", "2,400", "2,500"]);
});

// ---------- pies, names and colours

test("a pie names what it leaves out, and a slice that all but fills it is there", () => {
  const svg = draw("pie", ["Rent", "Food", "Refund"], { EUR: [100, 50, -50] });
  assert.deepEqual(along(svg), ["Not in the picture: Refund, -50", "67%", "33%"]);
  assert.deepEqual(along(draw("pie", ["Rent", "Food"], { EUR: [100, 50] })), ["67%", "33%"]);
  assert.match(draw("pie", ["A", "B"], { v: [1000000, 5] }), /<circle [^>]*fill="#3d6df2"><title>A: 1M<\/title>/);
});

test("names that start alike stay apart along the axis, and nine series have nine colours", () => {
  assert.deepEqual(along(draw("bar", ["15 September 2025", "15 September 2026", "Short"], { v: [1, 2, 3] })), ["15 Sep…er 2025", "15 Sep…er 2026", "Short"]);
  assert.deepEqual(along(draw("bar", ["A name that is long", "Short"], { v: [1, 2] })), ["A name that i…", "Short"]);
  const svg = draw("bar", ["a"], Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`s${i}`, [1]])));
  assert.equal(new Set([...svg.matchAll(/rx="2" fill="([^"]+)"/g)].map((m) => m[1])).size, 9);
  assert.deepEqual(PALETTE.slice(0, 8), ["#3d6df2", "#f08c3a", "#1fa67a", "#9b5de5", "#e5484d", "#14a3b8", "#c99a12", "#7c8aa5"]);
});

// ---------- a doc's cells

const numbers = (cells) => columnNumbers(cells).map((v) => (v ? v.n : null));
test("a comma after a lone 0 is a decimal sign, and a column is read as one where a cell shows its sign", () => {
  assert.deepEqual(["0,125", "-0,125", "0,875 €"].map((s) => cellNumber(s).n), [0.125, -0.125, 0.875]);
  assert.deepEqual(numbers(["1.200 €", "950,50 €", "1.450,25 €"]), [1200, 950.5, 1450.25]);
  assert.deepEqual(numbers(["1.234,50", "1.200", "980,00"]), [1234.5, 1200, 980]);
  assert.deepEqual(numbers(["2,5", "3,125", "4,75"]), [2.5, 3.125, 4.75]);
  assert.deepEqual(numbers(["1.234.567", "1.200"]), [1234567, 1200]);
  assert.deepEqual(numbers(["1\u00a0234,50", "12,5%"]), [1234.5, 0.125]);
  // these show nothing, or the opposite of each other: as written in English
  assert.deepEqual(numbers(["1.200", "950", "1.450"]), [1.2, 950, 1.45]);
  assert.deepEqual(numbers(["1,200", "1.5"]), [1200, 1.5]);
  assert.deepEqual(numbers(["1,200", "950"]), [1200, 950]);
  assert.deepEqual(numbers(["2,5", "1.5", "1.200"]), [2.5, 1.5, 1.2]);
  assert.deepEqual(numbers(["3.14159", "1,200"]), [3.14159, 1200]);
  assert.deepEqual(numbers(["1,234.5", "1,200,000", "(500)", "$1,200", "12,34,567", "1.2.3", "2026-01-02"]), [1234.5, 1200000, -500, 1200, null, null, null]);
  // the drawing, and what an export says is missing, read them alike
  const c = readChart("type: bar\n\nMonat;Umsatz\nJan;1.234,50\nFeb;1.234.567\nMrz;980,00");
  assert.deepEqual(chartNumbers(c).ys[0].values, [1234.5, 1234567, 980]);
  assert.equal(undrawn(c), "");
});

test("800 m are metres; 800m, 800 M and €3 m are millions", () => {
  assert.deepEqual(["800 m", "1.2 m", "45m", "1.2M", "3 M", "€3 m", "3 m €", "5 k", "2 bn"].map((s) => cellNumber(s).n), [800, 1.2, 45e6, 1.2e6, 3e6, 3e6, 3e6, 5000, 2e9]);
});

const said = (t, type = "bar") => readChart(`type: ${type}\n\n${t}`).problem || "";
test("a chart says when a row has more numbers than the first row has names", () => {
  for (const t of ["Quarter,Revenue\nQ1,$1,200\nQ2,$950", "Quarter,2025\nQ1,1,200\nQ2,1,350", "2025,2026\nQ1,12,18\nQ2,15,21"]) assert.match(said(t), /has 3 cells and the first row 2, so numbers may stand under the wrong name\. Put quotes/, t);
  assert.match(said("2025;2026\nQ1;12;18"), /^“Q1;12;18” has 3 cells and the first row 2, .* Give every column a name/);
  for (const t of ['Quarter,Revenue\nQ1,"$1,200"\nQ2,$950', "Quarter,,\nQ1,10,90", "Q,v\nQ1,12,\nQ2,14", "Q,v\nQ1,12,late", ",2025,2026\nQ1,12,18"]) assert.equal(said(t), "", t);
  assert.deepEqual(chartNumbers(readChart('type: bar\n\nQ,v\nQ1,"$1,200"\nQ2,$950')).ys[0].values, [1200, 950]);
});

test("a chart says what its picture can't show as meant: below zero in a pie, percents beside amounts, a forgotten %", () => {
  assert.equal(said("W,EUR\nRent,100\nFood,50\nRefund,-50", "pie"), "Not in the picture: Refund, -50. A pie can't show a number below zero.");
  assert.equal(undrawn(readChart("type: pie\n\nW,EUR\nRent,100\nRefund,-50")), "Not in the picture: Refund, EUR: -50.");
  assert.doesNotMatch(chartPicture("type: pie\n\nW,EUR\nRent,100\nRefund,-50").svg, /Not in the picture/);
  assert.match(said("Q,Revenue,Margin\nQ1,$1200,12%\nQ2,$1500,45%"), /^“Margin” is in percent and lies flat beside “Revenue”/);
  assert.equal(said("Q,Share\nA,12%\nB,15\nC,18%"), "“Share” is in percent, and these cells have no % sign: B, drawn as 1,500%.");
  assert.equal(said("Q,Cost\nA,$100\nB,€100"), "“Cost” has $ and € in one column, so its numbers are drawn without a sign.");
  for (const [t, type] of [["W,EUR\nRent,100\nFood,50", "pie"], ["W,EUR\nRent,-100\nFood,50", "bar"], ["Q,Share\nA,12%\nB,0.15", "bar"], ["Q,Cost\nA,$100\nB,120", "bar"], ["Q,Share,Goal\nA,40%,0.5\nB,60%,0.5", "bar"], ["Q,A,B\nx,40%,50%", "bar"]]) assert.equal(said(t, type), "", t);
});

test("a chart in words: each column's own numbers, and a fall is a fall", () => {
  const alt = (t, type = "bar") => artAlt({ type: "chart", text: `type: ${type}\n\n${t}` });
  assert.equal(alt("Quarter,,\nQ1,10,90\nQ2,20,80"), "Column chart. Series 1 and Series 2 by Quarter. Q1: Series 1 10 and Series 2 90; Q2: Series 1 20 and Series 2 80.");
  assert.equal(alt("Quarter,Sales,Sales\nQ1,10,90\nQ2,20,80"), "Column chart. Sales and Sales by Quarter. Q1: Sales 10 and Sales 90; Q2: Sales 20 and Sales 80.");
  assert.equal(alt("x,y\n1,10\n2,20", "scatter"), "Scatter chart. y against x: 2 points, x from 1 to 2, y from 10 to 20.");
  // 100, 97, 94 ... 28 over 25 weeks
  const weeks = Array.from({ length: 25 }, (_, i) => `W${i + 1},${100 - 3 * i}`).join("\n");
  assert.equal(alt(`Week,Revenue\n${weeks}`, "line"), "Line chart. Revenue by Week, W1 to W25, 25 points. Highest 100 (W1), lowest and last 28 (W25).");
  assert.equal(alt(`Week,Revenue\nW0,\n${weeks}\nW26,`, "line"), "Line chart. Revenue by Week, W0 to W26, 27 points. Highest 100 (W1), lowest and last 28 (W25); empty at 2 of 27.");
});

test("a scatter over dates in a doc: no date is missing from the picture", () => {
  const c = readChart("type: scatter\n\nDate,kg\n2026-01-01,80\n2026-01-02,79\nlate,70");
  assert.deepEqual(tips(chartPicture(c).svg), ["Jan 1, 2026: 80", "Jan 2, 2026: 79"]);
  assert.equal(undrawn(c), "Not in the picture: Row 3, Date: late.");
  assert.equal(undrawn(readChart("type: scatter\n\nName,kg\nAnn,80")), "Not in the picture: Row 1, Name: Ann.");
});

// ---------- PowerPoint

const look = { ...emptyTheme(), map: new Map() };
const cache = (list) => `<c:ptCount val="${list.length}"/>${list.map((v, i) => (v == null ? "" : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join("")}`;
const nums = (list, f = "General") => `<c:numRef><c:f>S!$B$2</c:f><c:numCache><c:formatCode>${f.replace(/"/g, "&quot;")}</c:formatCode>${cache(list)}</c:numCache></c:numRef>`;
const strs = (list) => `<c:strRef><c:f>S!$A$2</c:f><c:strCache>${cache(list)}</c:strCache></c:strRef>`;
const NOFILL = "<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>";
const solid = (hex) => `<c:spPr><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill></c:spPr>`;
const ser = (i, name, cats, vals, { f, sp = "", labels = "" } = {}) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${strs([name])}</c:tx>${sp}${labels}<c:cat>${strs(cats)}</c:cat><c:val>${nums(vals, f)}</c:val></c:ser>`;
const xy = (i, name, x, y, f) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${strs([name])}</c:tx><c:xVal>${nums(x, f)}</c:xVal><c:yVal>${nums(y)}</c:yVal></c:ser>`;
const group = (kind, sers, { grouping = "clustered", ax = 1 } = {}) => `<c:${kind}Chart>${kind === "bar" ? '<c:barDir val="col"/>' : ""}<c:grouping val="${grouping}"/>${sers}<c:axId val="${ax}"/><c:axId val="${ax + 1}"/></c:${kind}Chart>`;
const part = (plot, { pre = "", key = "" } = {}) => `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${pre}<c:chart><c:autoTitleDeleted val="1"/><c:plotArea>${plot}</c:plotArea><c:legend><c:legendPos val="b"/>${key}</c:legend></c:chart></c:chartSpace>`;
function slide(plot, o) {
  const r = readXml(Buffer.from(part(plot, o))), c = chartOf(r.n === "c:chartSpace" ? r : r.c.find((k) => k.n === "c:chartSpace"), look);
  const svg = slidePicture(c, { w: 900, h: 500, pt: 1.33, ink: "#000000", muted: "#555555", line: "#dbe4f3", font: "Arial" });
  return { c, svg, tips: tips(svg), key: texts(svg) };
}

test("a PowerPoint chart keeps its own currency, and a percent sign that is only a word makes no shares", () => {
  const tip = (f, v = [1200, 1500]) => slide(group("bar", ser(0, "Sales", ["Q1", "Q2"], v, { f }))).tips[0];
  for (const [f, want] of [["[$€-2]\\ #,##0", "€1,200"], ["#,##0 [$€-407]", "€1,200"], ["[$£-809]#,##0", "£1,200"], ["[$kr-414] #,##0", "kr 1,200"], ["#,##0\\ [$CHF-100C]", "CHF 1,200"], ["[$-409]#,##0", "1,200"], ['"£"#,##0', "£1,200"], ['"$"#,##0', "$1,200"], ["\\$#,##0", "$1,200"], ["#,##0", "1,200"]]) assert.equal(tip(f), `Sales · Q1: ${want}`, f);
  assert.equal(tip('0.0"%"', [45, 55]), "Sales · Q1: 45");
  assert.equal(tip("0\\%", [45, 55]), "Sales · Q1: 45");
  assert.equal(tip("0.0%", [0.45, 0.55]), "Sales · Q1: 45%");
});

test("the bars without a fill under a waterfall keep their place and aren't drawn, nor in the key", () => {
  const cats = ["Start", "Costs", "End"], base = ser(0, "Base", cats, [0, 70, 0], { sp: NOFILL }), amount = ser(1, "Amount", cats, [100, 30, 70], { sp: solid("00AA00") });
  const { svg, tips: t, key, c } = slide(group("bar", base + amount, { grouping: "stacked" }));
  assert.deepEqual(t, ["Amount · Start: 100", "Amount · Costs: 30", "Amount · End: 70"]);
  assert.deepEqual(key, ["Amount"]);
  // Costs floats from 70 to 100
  const [, y, h] = [...svg.matchAll(/y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="2"/g)][1].map(Number);
  near(height(svg, y), 1); near(height(svg, y + h), 0.7);
  assert.deepEqual(c.data.series[0], { name: "Base", values: [0, 70, 0], unit: "", hidden: true });
  // an outline is drawn in its colour; a line without a fill is a line
  assert.match(slide(group("bar", ser(0, "Open", ["a"], [5], { sp: '<c:spPr><a:noFill/><a:ln><a:solidFill><a:srgbClr val="AA0000"/></a:solidFill></a:ln></c:spPr>' }))).svg, /rx="2" fill="#aa0000"/);
  assert.equal(slide(group("line", ser(0, "Dots", ["a", "b"], [5, 6], { sp: "<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>" }), { grouping: "standard" })).tips.length, 2);
});

test("ten PowerPoint series have their own ten colours, also in the key, and a name taken out of the key is out", () => {
  const hex = (i) => `0000${(16 + i).toString(16)}`, sers = Array.from({ length: 10 }, (_, i) => ser(i, `S${i}`, ["a"], [i + 1], { sp: solid(hex(i)) })).join("");
  const { svg } = slide(group("bar", sers)), want = Array.from({ length: 10 }, (_, i) => `#${hex(i)}`);
  assert.deepEqual([...svg.matchAll(/rx="2" fill="([^"]+)"><title>/g)].map((m) => m[1]), want);
  assert.deepEqual([...svg.matchAll(/rx="2" fill="([^"]+)"\/><text/g)].map((m) => m[1]), want);
  const less = slide(group("bar", sers), { key: '<c:legendEntry><c:idx val="1"/><c:delete val="1"/></c:legendEntry>' });
  assert.deepEqual(less.key, ["S0", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9"]);
  assert.equal(less.tips.length, 10);
});

test("stacked areas in PowerPoint add up, and what is drawn otherwise is said", () => {
  const two = ser(0, "North", ["Q1", "Q2"], [30, 40]) + ser(1, "South", ["Q1", "Q2"], [50, 60]);
  const full = slide(group("area", two, { grouping: "percentStacked" }));
  assert.deepEqual(dots(full.svg).slice(2).map(([, y]) => Math.round(height(full.svg, y) * 100)), [100, 100]);
  assert.match(slide(group("line", two, { grouping: "stacked" })).c.notes.join(), /its lines are stacked, and here each starts from zero/);
  assert.match(slide(group("bar", ser(0, "Revenue", ["Q1"], [1200])) + group("bar", ser(1, "Margin", ["Q1"], [0.12], { f: "0%" }), { ax: 3 })).c.notes.join(), /it has two scales/);
  assert.match(slide(group("line", ser(0, "v", ["a"], Array.from({ length: 2500 }, (_, i) => i)), { grouping: "standard" })).c.notes.join(), /more points than the first 2,000/);
  assert.match(slide(group("pie", ser(0, "EUR", ["Rent", "Refund"], [100, -50]))).c.notes.join(), /below zero, so these are left out: Refund \(-50\)/);
  assert.deepEqual(slide(group("bar", two)).c.notes, []);
});

test("the format of a pie's percent labels says nothing about its values", () => {
  const labels = (f, value, percent, linked = 0) => `<c:dLbls><c:numFmt formatCode="${f}" sourceLinked="${linked}"/><c:showVal val="${value}"/><c:showPercent val="${percent}"/></c:dLbls>`;
  const pie = (l) => slide(group("pie", ser(0, "Sales", ["North", "South"], [45, 15], { labels: l })));
  assert.deepEqual(pie(labels("0.0%", 0, 1)).tips, ["North: 45", "South: 15"]);
  assert.deepEqual(along(pie(labels("0.0%", 0, 1)).svg), ["75%", "25%"]);
  assert.deepEqual(pie(labels("&quot;$&quot;#,##0", 1, 0)).tips, ["North: $45", "South: $15"]);
});

test("a PowerPoint scatter keeps points that share an x, and its dates", () => {
  const own = slide(group("scatter", xy(0, "A", [1, 1, 2], [10, 20, 30]) + xy(1, "B", [3, 4], [40, 50])));
  assert.deepEqual(own.tips, ["1, 10", "1, 20", "2, 30", "3, 40", "4, 50"]);
  const days = slide(group("scatter", xy(0, "kg", [46023, 46024, 46387], [80, 79, 70], "m/d/yyyy")));
  assert.deepEqual(days.tips, ["Jan 1, 2026: 80", "Jan 2, 2026: 79", "Dec 31, 2026: 70"]);
  assert.equal(along(days.svg)[0], "Jan 2026");
  // more points than fit: of both series, and said
  const many = (n) => Array.from({ length: n }, (_, i) => i), big = slide(group("scatter", xy(0, "A", many(1990), many(1990)) + xy(1, "B", many(100).map((i) => i + 0.5), many(100))));
  assert.equal(big.tips.length, 2000);
  assert.match(big.c.notes.join(), /more points than fit, and the first 1,900 of each series/);
});

test("a file that counts its days from 1904 shows the day it means", () => {
  // 44562 days after 1 January 1904 is 2 January 2026; after 30 December 1899, 1 January 2022
  const at = (pre) => along(slide(group("bar", `<c:ser><c:idx val="0"/><c:cat>${nums([44562], "m/d/yyyy")}</c:cat><c:val>${nums([1])}</c:val></c:ser>`), { pre }).svg);
  assert.deepEqual(at('<c:date1904 val="1"/>'), ["Jan 2, 2026"]);
  assert.deepEqual(at("<c:date1904/>"), ["Jan 2, 2026"]);
  assert.deepEqual(at('<c:date1904 val="0"/>'), ["Jan 1, 2022"]);
});

// ---------- Excel

const book = (values) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values }]); return m; };
const refs = (col, list, tag) => `<c:${tag}><c:numRef><c:f>Sheet1!$${col}$2:$${col}$${list.length + 1}</c:f><c:numCache>${cache(list)}</c:numCache></c:numRef></c:${tag}>`;
const dot = (i, name, xc, x, yc, y) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>Sheet1!$${yc}$1</c:f><c:strCache>${cache([name])}</c:strCache></c:strRef></c:tx>${refs(xc, x, "xVal")}${refs(yc, y, "yVal")}</c:ser>`;
// A book with one chart of ours, its chart part as another program would write it.
function fromExcel(values, plot) {
  const m = book(values);
  applySheetOps(m, [{ op: "chart.add", type: "bar", range: "A1:B3", at: "H2", w: 400, h: 240, id: "c1" }]);
  const e = createEngine(m), files = unzip(xlsx(m, { value: e.value, engine: e }));
  const back = readXlsx(zip(Object.entries(files).map(([name, data]) => ({ name, data: /charts\/chart1\.xml$/.test(name) ? Buffer.from(part(plot)) : data }))));
  return { back, charts: back.sheets.s1.charts };
}

test("an Excel scatter whose series have their own x is a chart for each, one under the other", () => {
  const values = [["xA", "yA", "xB", "yB"], [1, 10, 100, 40], [2, 20, 200, 50], [3, 30, 300, 60]];
  const { back, charts } = fromExcel(values, group("scatter", dot(0, "yA", "A", [1, 2, 3], "B", [10, 20, 30]) + dot(1, "yB", "C", [100, 200, 300], "D", [40, 50, 60])));
  assert.deepEqual(charts.map((c) => [c.range, c.title]), [["A1:B4", "yA"], ["C1:D4", "yB"]]);
  const e = createEngine(back), shown = (c) => tips(sheetSvg(c, chartData(e, "s1", c, null, back.sheets.s1, back.sheets), { w: 640, h: 333 }));
  assert.deepEqual(charts.map(shown), [["1, 10", "2, 20", "3, 30"], ["100, 40", "200, 50", "300, 60"]]);
  // 240 high from row 2 down, 20 a row: the next starts below row 13
  assert.ok(Number(/\d+/.exec(charts[1].at)[0]) >= 14, charts[1].at);
  assert.notEqual(charts[0].id, charts[1].id);
  // the same x, from the same cells or others, or words: one chart
  const same = (b) => fromExcel(values, group("scatter", dot(0, "yA", "A", [1, 2, 3], "B", [10, 20, 30]) + b)).charts.length;
  assert.equal(same(dot(1, "yB", "A", [1, 2, 3], "D", [40, 50, 60])), 1);
  assert.equal(same(dot(1, "yB", "C", [1, 2, 3], "D", [40, 50, 60])), 1);
});

test("a chart stacked to 100% comes from Excel and goes back as one", () => {
  const xml = part(group("bar", ser(0, "North", ["Q1"], [30]) + ser(1, "South", ["Q1"], [50]), { grouping: "percentStacked" })).replace(/S!\$B\$2/g, "S!$B$2:$B$3").replace(/S!\$A\$2/g, "S!$A$2:$A$3");
  assert.deepEqual([chartFrom(xml).type, chartFrom(xml).stacked], ["stacked", "percent"]);
  assert.equal(chartFrom(xml.replace("percentStacked", "stacked")).stacked, undefined);
  const m = book([["Q", "North", "South"], ["Q1", 30, 50], ["Q2", 40, 160]]), e = createEngine(m);
  const out = (ch) => chartXml({ range: "A1:C3", ...ch }, chartData(e, "s1", { range: "A1:C3", ...ch }, null, m.sheets.s1, m.sheets), () => "Sheet1");
  for (const type of ["stacked", "column", "area"]) assert.match(out({ type, stacked: "percent" }), /<c:grouping val="percentStacked"\/>[\s\S]*<c:valAx>[\s\S]*formatCode="0%"/, type);
  assert.match(out({ type: "stacked" }), /<c:grouping val="stacked"\/>/);
  assert.doesNotMatch(out({ type: "stacked" }), /0%/);
});

test("what an Excel chart loses on the way in is said", () => {
  const notes = (plot) => {
    const rel = (id, kind, to) => `<Relationships><Relationship Id="${id}" Type="http://x/${kind}" Target="${to}"/></Relationships>`;
    const files = { "xl/worksheets/_rels/sheet1.xml.rels": rel("r1", "drawing", "../drawings/d1.xml"), "xl/drawings/_rels/d1.xml.rels": rel("r2", "chart", "../charts/c1.xml"), "xl/charts/c1.xml": part(plot).replace(/S!\$([AB])\$2/g, "S!$$$1$$2:$$$1$$4"),
      "xl/drawings/d1.xml": '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="r"><xdr:twoCellAnchor><c:chart r:id="r2"/></xdr:twoCellAnchor></xdr:wsDr>' };
    const [ch] = readCharts({ get: (p) => files[p], sheetPath: "xl/worksheets/sheet1.xml", sheet: emptySheet(), own: "S" });
    return chartNotes(ch);
  };
  const cats = ["a", "b", "c"], bars = (i, o) => ser(i, i ? "Amount" : "Base", cats, [1, 2, 3], o);
  assert.deepEqual(notes(group("bar", bars(0) + bars(1))), []);
  assert.deepEqual(notes(group("bar", bars(0, { sp: NOFILL }) + bars(1), { grouping: "stacked" })), ["“Base” can't be seen in the file (it has no fill) and is drawn here"]);
  assert.deepEqual(notes(group("bar", bars(0, { labels: `<c:dLbls>${NOFILL}</c:dLbls>` }) + bars(1))), []);
  assert.deepEqual(notes(group("bar", bars(0)) + group("line", bars(1), { ax: 3 })).map((n) => n.slice(0, 17)), ["it mixes kinds, a", "it has two scales"]);
  assert.deepEqual(notes(group("line", bars(0) + bars(1), { grouping: "stacked" })), ["its lines are stacked, and here each starts from zero"]);
});
