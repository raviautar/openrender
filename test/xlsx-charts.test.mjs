// Charts and pivot tables in the Excel file: each chart goes out as a native Excel chart (DrawingML parts, rels and
// content types, anchored where it sits) and comes back as ours; a pivot table goes out as its values with a note,
// and a PIVOT formula in an uploaded file opens as a working pivot. No Excel here, so a strict reader checks the
// file: the zip opens, every part a relationship or a content type names exists, and every XML part is well formed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { chartFrom } from "../lib/xlsx-charts.mjs";
import { chartData, chartSvg } from "../viewer/sheet-chart.js";
import { zip, unzip } from "../lib/zip.mjs";
import { checkXml, checkPackage } from "./xlsx-strict.mjs";
import { CHART_TYPES } from "../viewer/sheet-ops.js";

// ---------- the sheet

function training() {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [
    { op: "cells.set", at: "A1", values: [["Week", "Run km", "Swim km"], ["Oct 5", 22, 4], ["Oct 12", 28, 5], ["Oct 19", 25, 6], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]] },
    { op: "cols.resize", at: "B", size: 140 },
  ]);
  return model;
}

test("the strict reader catches what Excel would refuse", () => {
  assert.throws(() => checkXml("x", "<a><b></a></b>"), /closes nothing open/);
  assert.throws(() => checkXml("x", "<a x='1' x='2'/>"), /twice/);
  assert.throws(() => checkXml("x", "<a>R&D</a>"), /bare &/);
  assert.throws(() => checkXml("x", "<a/><b/>"), /two roots/);
  const bad = zip([{ name: "[Content_Types].xml", data: '<Types xmlns="x"><Default Extension="xml" ContentType="a"/><Default Extension="rels" ContentType="b"/></Types>' }, { name: "_rels/.rels", data: '<Relationships xmlns="x"><Relationship Id="r" Type="t" Target="xl/missing.xml"/></Relationships>' }]);
  assert.throws(() => checkPackage(bad), /isn't in the file/);
});

test("two charts go out as Excel charts, anchored where they sit, with titles, series names, legends and our colours", () => {
  const m = training();
  applySheetOps(m, [
    { op: "chart.add", type: "bar", range: "A1:C4", title: "Kilometres a week", at: "E2", dx: 6, dy: 4, w: 480, h: 260, id: "ch1" },
    { op: "chart.add", type: "line", range: "A1:B4", at: "E20", legend: false, id: "ch2" },
  ]);
  const e = createEngine(m);
  const files = checkPackage(xlsx(m, { value: e.value, engine: e }));
  for (const n of ["xl/drawings/drawing1.xml", "xl/drawings/_rels/drawing1.xml.rels", "xl/charts/chart1.xml", "xl/charts/chart2.xml", "xl/worksheets/_rels/sheet1.xml.rels"]) assert.ok(files[n], n);
  const sheet = files["xl/worksheets/sheet1.xml"].toString();
  assert.match(sheet, /<drawing r:id="rId1"\/><\/worksheet>$/);
  const c1 = files["xl/charts/chart1.xml"].toString();
  assert.match(c1, /<c:barChart><c:barDir val="col"\/><c:grouping val="clustered"\/>/);
  assert.match(c1, /<a:t>Kilometres a week<\/a:t>/);
  assert.match(c1, /<c:tx><c:strRef><c:f>Sheet1!\$B\$1<\/c:f>.*<c:v>Run km<\/c:v>/);
  assert.match(c1, /<c:cat><c:strRef><c:f>Sheet1!\$A\$2:\$A\$4<\/c:f>/);
  assert.match(c1, /<c:val><c:numRef><c:f>Sheet1!\$C\$2:\$C\$4<\/c:f>.*<c:v>6<\/c:v>/);
  assert.match(c1, /<a:srgbClr val="3D6DF2"\/>.*<a:srgbClr val="F08C3A"\/>/);
  assert.match(c1, /<c:legend>/);
  assert.doesNotMatch(files["xl/charts/chart2.xml"].toString(), /<c:legend>/);
  const d = files["xl/drawings/drawing1.xml"].toString();
  assert.match(d, /<xdr:from><xdr:col>4<\/xdr:col><xdr:colOff>57150<\/xdr:colOff><xdr:row>1<\/xdr:row><xdr:rowOff>38100<\/xdr:rowOff><\/xdr:from>/);
  assert.match(d, /<a:ext cx="4572000" cy="2476500"\/>/);
  const types = files["[Content_Types].xml"].toString();
  assert.match(types, /drawingml\.chart\+xml/);
  assert.match(types, /officedocument\.drawing\+xml/);
});

test("each chart type goes out and comes back as itself", () => {
  const m = training();
  const ops = CHART_TYPES.map((type, i) => ({ op: "chart.add", type, range: ["pie", "donut", "waterfall", "histogram"].includes(type) ? "A1:B4" : "A1:C4", at: `E${2 + i * 15}`, title: `A ${type} chart`, id: `c${i}`, ...(type === "area" ? { stacked: true } : {}) }));
  ops.push({ op: "chart.add", type: "column", range: "A1:C4", stacked: true, at: "M2", id: "cs" });
  applySheetOps(m, ops);
  const e = createEngine(m);
  const buf = xlsx(m, { value: e.value, engine: e });
  checkPackage(buf);
  const back = readXlsx(buf).sheets.s1.charts;
  assert.equal(back.length, CHART_TYPES.length + 1);
  for (const ch of m.sheets.s1.charts) {
    const b = back.find((x) => x.id === ch.id);
    assert.ok(b, ch.id);
    for (const k of ["type", "range", "at", "dx", "dy", "w", "h", "title", "legend", "stacked"]) assert.deepEqual(b[k], ch[k], `${ch.type}.${k}`);
  }
});

test("a chart part another program wrote reads as ours", () => {
  // a chart part as another program writes it: a two-cell anchor, a stacked bar across, no frame size of ours
  const ch = chartFrom('<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Hours</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="bar"/><c:grouping val="stacked"/><c:ser><c:tx><c:strRef><c:f>\'Log book\'!$B$1</c:f></c:strRef></c:tx><c:cat><c:strRef><c:f>\'Log book\'!$A$2:$A$9</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>\'Log book\'!$B$2:$B$9</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea><c:legend/></c:chart></c:chartSpace>', { own: "Log book" });
  assert.deepEqual(ch, { type: "column", stacked: true, range: "A1:B9", title: "Hours" });
});

test("a chart part with its legend's side somewhere in it, or one of thousands of legends that never close, is read at once", () => {
  const part = (legend) => chartFrom(`<c:chartSpace><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:cat><c:strRef><c:f>'Log book'!$A$2:$A$9</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'Log book'!$B$2:$B$9</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea>${legend}</c:chart></c:chartSpace>`, { own: "Log book" });
  assert.equal(part('<c:legend><c:overlay val="0"/><c:legendPos val="t"/></c:legend>').legend, "top");
  assert.equal(part('<c:legend><c:overlay val="0"/></c:legend><c:legendPos val="t"/>').legend, part("<c:legend/>").legend, "a side after the legend is not its side");
  assert.equal(part("").legend, false);
  const t0 = process.cpuUsage().user;
  part("<c:legend>".repeat(25000));
  const ms = (process.cpuUsage().user - t0) / 1000;
  assert.ok(ms < 1000, `${ms} ms`);
});

test("a pivot table goes out as its values, bold where it is bold, with a note naming its data", () => {
  const m = training();
  const e = createEngine(m);
  applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:C4", rows: ["Week"], values: ["Run km"], id: "pv" }], { values: () => e.value });
  e.rebuild();
  const buf = xlsx(m, { value: e.value, engine: e });
  const files = checkPackage(buf);
  assert.doesNotMatch(files["xl/worksheets/sheet2.xml"].toString(), /PIVOT/);
  const back = readXlsx(buf).sheets.s2.cells;
  assert.deepEqual(back.A1, { s: { b: true }, v: "Week" });
  assert.deepEqual(back.A2, { v: "Oct 12" });
  assert.deepEqual(back.B5, { s: { b: true }, v: 75 });   // the Total row, under the weeks
  assert.equal(back.A7.v, "Pivot table of Sheet1!A1:C4");
});

test("a PIVOT formula in an uploaded file (as Claude's sheets write one) opens as a working pivot", () => {
  const m = training();
  m.book.sheets.push({ id: "p", name: "Pivot table" });
  m.sheets.p = emptySheet();
  // the formula with its last values in the cells it spilled into, as a file holds them
  m.sheets.p.cells = { A1: { f: '=PIVOT(,"rows",Sheet1!$A$1:$A$4,"sum",Sheet1!$C$1:$C$4)' }, B1: { v: "Sum of Swim km" }, A2: { v: "Total" }, B2: { v: 15 }, A3: { v: "Oct 12" }, B3: { v: 5 }, A4: { v: "Oct 19" }, B4: { v: 6 }, A5: { v: "Oct 5" }, B5: { v: 4 } };
  const plain = createEngine({ book: m.book, sheets: { s1: m.sheets.s1, p: emptySheet() } });
  const buf = xlsx(m, { value: plain.value });   // no engine: the formula goes out as it is
  const files = checkPackage(buf);
  assert.match(files["xl/worksheets/sheet2.xml"].toString(), /<f>PIVOT\(,&quot;rows&quot;,Sheet1!\$A\$1:\$A\$4/);
  const back = readXlsx(buf);
  assert.deepEqual(Object.keys(back.sheets.s2.cells), ["A1"]);
  const e = createEngine(back);
  // worked out again, with the Total under the rows where the file had it on top
  assert.equal(e.show("s2", 4, 1).text, "15");
  assert.equal(e.show("s2", 3, 0).text, "Oct 5");
  // _xludf. (Excel's mark on a function it doesn't know) is dropped
  const files2 = unzip(buf);
  files2["xl/worksheets/sheet2.xml"] = Buffer.from(files2["xl/worksheets/sheet2.xml"].toString().replace("<f>PIVOT(", "<f>_xludf.PIVOT("));
  const back2 = readXlsx(zip(Object.entries(files2).map(([name, data]) => ({ name, data }))));
  assert.match(back2.sheets.s2.cells.A1.f, /^=PIVOT\(/);
});

// ---------- charts of other cells than one block beside them

const at = (m, sid = "s1") => m.sheets[sid].charts[0];
const plotted = (m, sid = "s1") => { const d = chartData(createEngine(m), sid, at(m, sid), null, m.sheets[sid], m.sheets); return { labels: d.labels, series: d.series.map((s) => [s.name, ...s.values]) }; };
const roundTrip = (m) => { const e = createEngine(m); const buf = xlsx(m, { value: e.value, engine: e }); return { files: checkPackage(buf), back: readXlsx(buf) }; };
const ser = (tx, cat, val, i = 0) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx ? `<c:tx><c:strRef><c:f>${tx}</c:f></c:strRef></c:tx>` : ""}${cat ? `<c:cat><c:strRef><c:f>${cat}</c:f></c:strRef></c:cat>` : ""}<c:val><c:numRef><c:f>${val}</c:f></c:numRef></c:val></c:ser>`;
const bars = (...s) => `<c:chartSpace><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${s.join("")}</c:barChart></c:plotArea><c:legend/></c:chart></c:chartSpace>`;
// our file with its first chart's part swapped for one another program wrote
const withChart = (m, xml) => { const e = createEngine(m); const f = unzip(xlsx(m, { value: e.value, engine: e })); f["xl/charts/chart1.xml"] = Buffer.from(xml); return readXlsx(zip(Object.entries(f).map(([name, data]) => ({ name, data })))); };

// Dashboard (s1), holding numbers of its own at the same addresses, charts Data (s2)
function dashboard() {
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Dashboard" }, { id: "s2", name: "My data" }] }, sheets: { s1: emptySheet(), s2: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", sheet: "s1", at: "A1", values: [["x", "wrong"], ["y", 99], ["z", 98]] },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["Month", "In", "Note", "Out"], ["Jan", 1, 50, 4], ["Feb", 2, 60, 5], ["Mar", 3, 70, 6]] },
    { op: "chart.add", sheet: "s1", id: "ch", range: "'My data'!A1:B4" },
  ]);
  return m;
}
const IN = { labels: ["Jan", "Feb", "Mar"], series: [["In", 1, 2, 3]] };

test("a chart of another sheet's cells plots them, not its own sheet's at that address, and goes to Excel and back", () => {
  const m = dashboard();
  assert.equal(at(m).range, "'My data'!A1:B4");
  assert.deepEqual(plotted(m), IN);
  const { files, back } = roundTrip(m);
  assert.match(files["xl/charts/chart1.xml"].toString(), /<c:f>'My data'!\$B\$2:\$B\$4<\/c:f>/);
  assert.equal(at(back).range, "'My data'!A1:B4");
  assert.deepEqual(plotted(back), IN);
  // a file's chart that names its own sheet needs no name
  assert.equal(chartFrom(bars(ser("", "Dashboard!$A$2:$A$3", "Dashboard!$B$2:$B$3")), { own: "Dashboard" }).range, "A2:B3");
  assert.throws(() => applySheetOps(m, [{ op: "chart.add", range: "Nowhere!A1:B4" }]), /no sheet/);
});

test("a chart follows its source sheet: renamed, rows and columns in and out, cells cut away, its sheet copied", () => {
  const m = dashboard();
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s2", name: "Q1's" }, { op: "rows.insert", sheet: "s2", at: 1, count: 2 }, { op: "cols.insert", sheet: "s2", at: "A" }]);
  assert.equal(at(m).range, "'Q1''s'!B3:C6");
  assert.deepEqual(plotted(m), IN);
  // the chart's own sheet changing leaves what it plots alone
  applySheetOps(m, [{ op: "rows.delete", sheet: "s1", at: 1, count: 3 }]);
  assert.equal(at(m).range, "'Q1''s'!B3:C6");
  applySheetOps(m, [{ op: "cells.copy", sheet: "s2", from: "B3:C6", to: "H1", cut: true }]);
  assert.equal(at(m).range, "'Q1''s'!H1:I4");
  applySheetOps(m, [{ op: "sheet.duplicate", sheet: "s1", id: "s3" }]);
  assert.deepEqual(plotted(m, "s3"), IN);
});

test("a chart whose source sheet is deleted says so, and undo brings it back", () => {
  const m = dashboard();
  const { undo } = applySheetOps(m, [{ op: "sheet.delete", sheet: "s2" }]);
  assert.equal(at(m).range, "#REF!");
  assert.deepEqual(plotted(m), { labels: [], series: [] });
  assert.match(chartSvg(at(m), chartData(createEngine(m), "s1", at(m)), { w: 400, h: 240 }), /The cells of this chart were deleted/);
  const { files, back } = roundTrip(m);
  assert.match(files["xl/charts/chart1.xml"].toString(), /<c:f>#REF!<\/c:f>/);
  assert.equal(at(back).range, "#REF!");
  applySheetOps(m, undo);
  assert.deepEqual(plotted(m), IN);
});

test("deleting every row or column a chart plots leaves it without cells, not on the ones that moved in", () => {
  for (const op of [{ op: "rows.delete", at: 1, count: 4 }, { op: "cols.delete", at: "A", count: 3 }]) {
    const m = training();
    applySheetOps(m, [{ op: "cells.set", at: "A6", values: [["later", 7, 8], ["more", 9, 10]] }, { op: "cells.set", at: "E1", values: [["a", 1], ["b", 2]] }, { op: "chart.add", range: "A1:C4", id: "ch" }]);
    const was = JSON.stringify(at(m));
    const { undo } = applySheetOps(m, [op]);
    assert.equal(at(m).range, "#REF!");
    assert.equal(plotted(m).series.length, 0);
    applySheetOps(m, undo);
    assert.equal(JSON.stringify(at(m)), was);
  }
  // one of its blocks gone: the rest stays
  const m = training();
  applySheetOps(m, [{ op: "cells.set", at: "D1", values: [["Pause"], [1], [1], [1]] }, { op: "chart.add", range: "A1:B4,D1:D4", id: "ch" }, { op: "cols.delete", at: "B" }]);
  assert.equal(at(m).range, "A1:A4,C1:C4");
  applySheetOps(m, [{ op: "cols.delete", at: "C" }]);
  assert.equal(at(m).range, "A1:A4");
});

test("series in columns apart plot only those columns, both ways", () => {
  const m = dashboard();
  const xml = bars(ser("'My data'!$B$1", "'My data'!$A$2:$A$4", "'My data'!$B$2:$B$4"), ser("'My data'!$D$1", "'My data'!$A$2:$A$4", "'My data'!$D$2:$D$4", 1));
  const back = withChart(m, xml);
  const want = { labels: ["Jan", "Feb", "Mar"], series: [["In", 1, 2, 3], ["Out", 4, 5, 6]] };
  assert.equal(at(back).range, "'My data'!A1:B4,'My data'!D1:D4");
  assert.deepEqual(plotted(back), want);
  const again = roundTrip(back);
  assert.doesNotMatch(again.files["xl/charts/chart1.xml"].toString(), /\$C\$/);
  assert.deepEqual(plotted(again.back), want);
  // labels with a column skipped after them
  assert.equal(chartFrom(bars(ser("S!$C$1", "S!$A$2:$A$4", "S!$C$2:$C$4")), { own: "S" }).range, "A1:A4,C1:C4");
  // rows left out, two blocks of one column, and a name apart from its numbers
  assert.equal(chartFrom(bars(ser("S!$B$1", "(S!$A$2:$A$4,S!$A$8:$A$9)", "(S!$B$2:$B$4,S!$B$8:$B$9)")), { own: "S" }).range, "A1:B4,A8:B9");
  assert.equal(chartFrom(bars(ser("", "S!$A$2:$A$4", "S!$B$2:$B$4"), ser("", "S!$A$2:$A$4", "S!$B$8:$B$10", 1)), { own: "S" }).range, "A2:B4,B8:B10");
  const two = training();
  applySheetOps(two, [{ op: "chart.add", range: "A2:B3,B4:B4", id: "a" }]);
  assert.deepEqual(plotted(two).series, [["Run km", 22, 28], ["Series 2", 25, null]]);
  at(two).range = "A1:B2,A4:B4";
  assert.deepEqual(plotted(two), { labels: ["Oct 5", "Oct 19"], series: [["Run km", 22, 25]] });
  const { files, back: b2 } = roundTrip(two);
  assert.match(files["xl/charts/chart1.xml"].toString(), /<c:f>\(Sheet1!\$B\$2,Sheet1!\$B\$4\)<\/c:f>/);
  assert.deepEqual(plotted(b2), plotted(two));
});

test("a chart reads as the file says where the cells alone would read wrong: years for names or labels, series in rows", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[null, 2024, 2025], [2001, 5, 6], [2002, 7, 8]] }, { op: "chart.add", range: "A1:C3", id: "ch" }]);
  const cols = withChart(m, bars(ser("Sheet1!$B$1", "Sheet1!$A$2:$A$3", "Sheet1!$B$2:$B$3"), ser("Sheet1!$C$1", "Sheet1!$A$2:$A$3", "Sheet1!$C$2:$C$3", 1)));
  assert.deepEqual(plotted(cols), { labels: ["2001", "2002"], series: [["2024", 5, 7], ["2025", 6, 8]] });
  assert.deepEqual(plotted(roundTrip(cols).back), plotted(cols));
  const rows = withChart(m, bars(ser("Sheet1!$A$2", "Sheet1!$B$1:$C$1", "Sheet1!$B$2:$C$2"), ser("Sheet1!$A$3", "Sheet1!$B$1:$C$1", "Sheet1!$B$3:$C$3", 1)));
  assert.deepEqual(plotted(rows), { labels: ["2024", "2025"], series: [["2001", 5, 6], ["2002", 7, 8]] });
  assert.deepEqual(plotted(roundTrip(rows).back), plotted(rows));
  // the row of names gone, the numbers are numbers
  applySheetOps(cols, [{ op: "rows.delete", at: 1 }]);
  assert.deepEqual(plotted(cols).series, [["Series 1", 5, 7], ["Series 2", 6, 8]]);
});

test("a chart part without the usual prefixes, or on a named range, reads all the same", () => {
  const m = dashboard();
  const ns = 'xmlns="http://schemas.openxmlformats.org/drawingml/2006/chart"';
  const bare = bars(ser("'My data'!$B$1", "'My data'!$A$2:$A$4", "'My data'!$B$2:$B$4")).replace(/<(\/?)c:/g, "<$1").replace("<chartSpace>", `<chartSpace ${ns}>`);
  assert.deepEqual(plotted(withChart(m, bare)), IN);
  applySheetOps(m, [{ op: "name.set", name: "Takings", ref: "'My data'!B2:B4" }]);
  assert.deepEqual(plotted(withChart(m, bars(ser("'My data'!$B$1", "'My data'!$A$2:$A$4", "book.xlsx!Takings")))), IN);
});

// Excel's legend on the right (or on top) comes in as ours, and goes back out where it was; along the bottom stays without a word.
test("a chart's legend on the right or on top comes back from Excel and goes out the same", () => {
  const keyed = (pos) => bars(ser("'My data'!$B$1", "'My data'!$A$2:$A$4", "'My data'!$B$2:$B$4"), ser("'My data'!$D$1", "'My data'!$A$2:$A$4", "'My data'!$D$2:$D$4", 1)).replace("<c:legend/>", `<c:legend>${pos}<c:overlay val="0"/></c:legend>`);
  assert.equal(chartFrom(keyed('<c:legendPos val="r"/>'), { own: "My data" }).legend, "right");
  assert.equal(chartFrom(keyed('<c:legendPos val="t"/>'), { own: "My data" }).legend, "top");
  assert.equal(chartFrom(keyed('<c:legendPos val="b"/>'), { own: "My data" }).legend, undefined);
  const back = withChart(dashboard(), keyed('<c:legendPos val="r"/>'));
  assert.equal(at(back).legend, "right");
  const { files } = roundTrip(back);
  assert.match(files["xl/charts/chart1.xml"].toString(), /<c:legend><c:legendPos val="r"\/>/);
  const { files: plain } = roundTrip(dashboard());
  assert.match(plain["xl/charts/chart1.xml"].toString(), /<c:legend><c:legendPos val="b"\/>/);
});
