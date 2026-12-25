// Sheets as agents use them through the MCP tools: charts with a series in each row, answers that name the sheet and the
// cells that show errors, columns made wide enough, whole texts and formats by range, and what reaches Excel.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, SheetOpError, opNames } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg, chartWords } from "../viewer/sheet-chart.js";
import { blocksOf } from "../viewer/sheet-formula.js";
import { FUNCS, FUNC_NAMES } from "../viewer/sheet-funcs.js";
import { textWidth } from "../viewer/sheet-fit.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip, unzip } from "../lib/zip.mjs";
import { SHEET_TOOLS, makeSheetTools } from "../mcp/sheet-tools.mjs";
import { checkPackage } from "./xlsx-strict.mjs";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { gridOf, gridPart } from "../lib/sheet-look.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";

let S, T, count = 0;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = { async call(method, p, body) {
    count++;
    const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }), data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  } };
  T = { client, ...makeSheetTools({ client, artifactLink: (id) => `${S.url}/a/${id}`, agent: () => "Tester", ToolError: Error }).handlers };
});
after(() => S.stop());

const make = async (title = "Budget") => (await T.client.call("POST", "/api/artifacts", { type: "sheet", title })).id;
const edit = async (id, ...ops) => JSON.parse(await T.edit_sheet({ id, ops }));
const model = () => ({ book: emptyBook(), sheets: { s1: emptySheet() } });
const book = (...ops) => { const m = model(); const out = applySheetOps(m, ops); return Object.assign(m, { out }); };
const reading = (m, i = 0, sid = "s1") => { const ch = m.sheets[sid].charts[i]; return chartData(createEngine(m), sid, ch, null, m.sheets[sid], m.sheets); };
const plotted = (m, i) => { const d = reading(m, i); return { labels: d.labels, series: d.series.map((s) => [s.name, ...s.values]) }; };
const calc = (f, cells = {}) => { const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: { cells: { Z99: { f }, ...cells } } } }); const v = e.value("s1", 98, 25); return v?.error || v; };
const back = (m, left = []) => { const e = createEngine(m), buf = xlsx(m, { value: e.value, engine: e, left }); return { buf, files: checkPackage(buf), book: readXlsx(buf) }; };

const MONTHS = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"];
const ACROSS = [
  { op: "cells.set", at: "A3", values: [["Month", ...MONTHS]] }, { op: "cells.set", at: "A7", values: [["Revenue", 10, 20, 30, 40]] },
  { op: "cells.set", at: "A18", values: [["Costs", 8, 9, 10, 11]] }, { op: "cells.set", at: "A26", values: [["Cash", "=B7-B18", "=B26+C7-C18", "=C26+D7-D18", "=D26+E7-E18"]] },
];
const WANT = { labels: MONTHS, series: [["Revenue", 10, 20, 30, 40], ["Costs", 8, 9, 10, 11], ["Cash", 2, 13, 33, 62]] };

// ---------- 1. charts

test("rows picked one by one are a series each: in the sheet, in get_sheet and in Excel and back", async () => {
  const range = "A3:E3,A7:E7,A18:E18,A26:E26";
  const m = book(...ACROSS, { op: "chart.add", type: "line", range, id: "ch" });
  assert.deepEqual(plotted(m), WANT);
  const { files, book: again } = back(m), xml = files["xl/charts/chart1.xml"].toString();
  assert.deepEqual([...xml.matchAll(/<c:tx><c:strRef><c:f>([^<]*)/g)].map((x) => x[1]), ["Sheet1!$A$7", "Sheet1!$A$18", "Sheet1!$A$26"]);
  assert.deepEqual([...xml.matchAll(/<c:val><c:numRef><c:f>([^<]*)/g)].map((x) => x[1]), ["Sheet1!$B$7:$E$7", "Sheet1!$B$18:$E$18", "Sheet1!$B$26:$E$26"]);
  assert.ok([...xml.matchAll(/<c:cat><c:strRef><c:f>([^<]*)/g)].every((x) => x[1] === "Sheet1!$B$3:$E$3"));
  assert.deepEqual(plotted(again), WANT);
  // a chart kept from before its direction was
  const old = structuredClone({ book: m.book, sheets: m.sheets });
  delete old.sheets.s1.charts[0].byRows;
  assert.deepEqual(plotted(old), WANT);
  const id = await make(), r = await edit(id, ...ACROSS, { op: "chart.add", type: "line", range, title: "Money" });
  assert.match(r.made.at(-1), /^chart\.add: \w+ on “Sheet1”, 3 series \(Revenue, Costs, Cash\), one a row, over 4 labels \(2026-01-01 … 2026-04-01\)$/);
  assert.match(await T.get_sheet({ id }), /Charts: \w+ line of A3:E3,A7:E7,A18:E18,A26:E26 “Money” at \w+: 3 series \(Revenue, Costs, Cash\)/);
});

test("dates along the top are labels, however the range is written; years too; byRows says otherwise", () => {
  const rows = (range, more = {}) => book({ op: "cells.set", at: "A3", values: [["", ...MONTHS], ["Revenue", 10, 20, 30, 40], ["Costs", 8, 9, 10, 11]] }, { op: "chart.add", range, ...more });
  const want = { labels: MONTHS, series: WANT.series.slice(0, 2) };
  assert.deepEqual(plotted(rows("A3:E5")), want);
  assert.deepEqual(plotted(rows("A3:E3,A4:E5")), want);
  assert.deepEqual(plotted(back(rows("A3:E5")).book), want);
  // asked for: a series a column, the dates their names
  const cols = plotted(rows("A3:E5", { byRows: false }));
  assert.deepEqual([cols.labels, cols.series[0]], [["Revenue", "Costs"], ["2026-01-01", 10, 8]]);
  assert.deepEqual(plotted(back(rows("A3:E5", { byRows: false })).book), cols);
  // words along the top stay names until told: one block says nothing about its direction
  const quarters = (more) => plotted(book({ op: "cells.set", at: "A1", values: [["", "Q1", "Q2", "Q3"], ["In", 1, 2, 3], ["Out", 4, 5, 6]] }, { op: "chart.add", range: "A1:D3", ...more }));
  assert.deepEqual(quarters({}).labels, ["In", "Out"]);
  assert.deepEqual(quarters({ byRows: true }), { labels: ["Q1", "Q2", "Q3"], series: [["In", 1, 2, 3], ["Out", 4, 5, 6]] });
  const years = (type, values = [["Year", "Sales"], [2024, 5], [2025, 6], [2026, 7]]) => plotted(book({ op: "cells.set", at: "A1", values }, { op: "chart.add", type, range: `A1:${"AB"[values[0].length - 1] || "C"}${values.length}` }));
  assert.deepEqual(years("line"), { labels: ["2024", "2025", "2026"], series: [["Sales", 5, 6, 7]] });
  assert.equal(years("scatter").series.length, 2);
  assert.deepEqual(years("bar", [[null, 2025, 2026], ["N", 5, 6], ["S", 6, 7]]), { labels: ["N", "S"], series: [["2025", 5, 6], ["2026", 6, 7]] });
  // numbers that only look like years are numbers
  assert.deepEqual(years("bar", [["Visits", "Sales"], [2000, 5], [1950, 6], [2010, 7]]).series.map((s) => s[0]), ["Visits", "Sales"]);
  // a column of dates is no header of them
  assert.equal(plotted(book({ op: "cells.set", at: "A1", values: [["Write", "2026-01-01"], ["Print", "2026-02-01"]] }, { op: "chart.add", range: "A1:B2" })).labels.length, 2);
});

test("two cells a row stay a label and its number, and rows put in or deleted leave the direction alone", () => {
  const m = book({ op: "cells.set", at: "A1", values: [["a", 1], ["b", 2], ["c", 3]] }, { op: "chart.add", range: "A1:B1,A3:B3" });
  assert.deepEqual(plotted(m), { labels: ["a", "c"], series: [["Series 1", 1, 3]] });
  const rows = book(...ACROSS, { op: "chart.add", type: "line", range: "A3:E3,A7:E7,A18:E18" });
  applySheetOps(rows, [{ op: "rows.insert", at: 5, count: 2 }, { op: "rows.delete", at: 9 }]);
  assert.equal(rows.sheets.s1.charts[0].range, "A3:E3,A19:E19");
  assert.deepEqual(plotted(rows), { labels: MONTHS, series: [["Costs", 8, 9, 10, 11]] });
  applySheetOps(rows, [{ op: "rows.delete", at: 3 }]);
  assert.deepEqual(plotted(rows).series, [["Costs", 8, 9, 10, 11]]);
});

test("blocks that don't line up are refused with the range to write, and nothing changes", async () => {
  const add = (range) => () => book(...ACROSS, { op: "chart.add", range });
  assert.throws(add("B3:E3,A7:E7"), (e) => e instanceof SheetOpError && /rows over different columns.*"A3:E3,A7:E7"/.test(e.message));
  assert.throws(add("A2:A9,C1:C9"), /start on different rows.*"A1:A9,C1:C9"/);
  const id = await make();
  await assert.rejects(T.edit_sheet({ id, ops: [...ACROSS, { op: "chart.add", range: "B3:E3,A7:E7" }] }), /different columns/);
  assert.match(await T.get_sheet({ id }), /Empty/);
  // a chart that can't show all it was given says so
  const r = await edit(id, ...ACROSS, { op: "chart.add", type: "pie", range: "A3:E3,A7:E7,A18:E18" }, { op: "chart.add", range: "H1:J4" });
  assert.match(r.made.at(-2), /4 slices of Revenue .*a pie shows one series, so not Costs/);
  assert.match(r.made.at(-1), /No numbers in H1:J4/);
});

// ---------- 2. answers

test("edit_sheet names the sheet, shows a small write and lists the cells that show an error, on other sheets too", async () => {
  const id = await make();
  await edit(id, { op: "sheet.rename", sheet: "s1", name: "Plan" }, { op: "sheet.add", name: "Sum up" }, { op: "cells.set", sheet: "Plan", at: "A1", values: [["Rent", 100], ["Staff", 200]] }, { op: "cells.set", sheet: "Sum up", at: "A1", values: [["Share", "=Plan!B1/Plan!B2"]] });
  const r = await edit(id, { op: "cells.set", sheet: "Plan", at: "B2", values: [[0]] }, { op: "cells.set", sheet: "Plan", at: "A3", values: [["Loan", "=PMTT(1,2)"], ["Loop", "=B4"]] });
  assert.deepEqual(r.made.slice(0, 2), ["cells.set: “Plan” B2", "cells.set: “Plan” A3:B4"]);
  assert.deepEqual(r.now_show_an_error.sort(), ["“Plan” B3 #NAME? (there is no function PMTT; sheet_functions {search} finds one) =PMTT(1,2)", "“Plan” B4 #CYCLE! =B4", "“Sum up” B1 #DIV/0! =Plan!B1/Plan!B2"]);
  assert.deepEqual(Object.keys(r.shows), ["“Plan” A2:B4"]);
  assert.match(r.shows["“Plan” A2:B4"].join("\n"), /3 \| Loan  \| #NAME\?/);
  assert.match(r.changed_sheets[0], /^“Plan” \(s1\)$/);
  // what showed an error before isn't news, not even where rows moved it or a sort took it
  const quiet = await edit(id, { op: "cells.set", sheet: "Plan", at: "D9", values: [["x"]] }, { op: "rows.insert", sheet: "Plan", at: 1 }, { op: "sort", sheet: "Plan", range: "A4:B5", header: false, by: [{ col: "A", desc: true }] });      // (A2:B5 would change “Sum up” B1: refused, ops beside it or not)
  assert.equal(quiet.now_show_an_error, undefined);
  assert.equal(quiet.shows, undefined);
  // a few with their formula, the rest counted
  const many = await edit(id, { op: "cells.set", sheet: "Plan", at: "F1", values: Array.from({ length: 80 }, () => ["=1/0"]) });
  assert.equal(many.now_show_an_error.length, 6);
  assert.equal(many.now_show_an_error.at(-1), "and 75 more: “Plan” F6:F80");
  assert.equal(many.shows, undefined);
  // set_cells: its own block is there to see, the rest it says
  const set = await T.set_cells({ id, sheet: "Plan", at: "H1", values: [["=1/0"]] });
  assert.doesNotMatch(set, /elsewhere/);
  await T.set_cells({ id, sheet: "Plan", at: "J1", values: [[1, "=10/J1"]] });
  assert.match(await T.set_cells({ id, sheet: "Plan", at: "J1", values: [[0]] }), /Cells elsewhere that now show an error:\n“Plan” K1 #DIV\/0! =10\/J1/);
});

test("an error a formula spills names the formula's cell", async () => {
  const id = await make();
  const r = await edit(id, { op: "cells.set", at: "A1", values: [[1, 1], [2, 0]] }, { op: "cells.set", at: "D1", values: [["=A1:A2/B1:B2"]] });
  assert.deepEqual(r.now_show_an_error, ["“Sheet1” D2 #DIV/0! from D1 =A1:A2/B1:B2"]);
});

// ---------- 3. and 4. formulas

test("ROWS, COLUMNS, ROW and COLUMN ask for a range's shape, so their own cell in it is no loop", () => {
  const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: { cells: {
    A24: { f: "=ROWS($A$24:A24)" }, A25: { f: "=ROWS($A$24:A25)" }, B1: { f: "=COLUMNS($A1:B1)" }, C1: { f: "=ROW(C1)" }, D1: { f: "=ROW(D1:D3)" }, E5: { f: "=COLUMN(E5:G5)" },
    H1: { v: 7 }, H2: { f: "=INDEX(H1:H1,ROWS($H$2:H2))" }, I1: { f: "=ROWS(I:I)" }, J1: { f: "=SUM(J1:J2)" }, K1: { v: 5, fmt: "$#,##0" }, K2: { f: "=ROWS(K1:K1)*2" },
  } } } });
  const at = (a) => { const v = e.value("s1", Number(/\d+/.exec(a)[0]) - 1, a.charCodeAt(0) - 65); return v?.error || v; };
  assert.deepEqual(["A24", "A25", "B1", "C1", "D3", "G5", "H2", "I1", "J1"].map(at), [1, 2, 2, 1, 3, 7, 7, 1048576, "#CYCLE!"]);
  assert.equal(e.show("s1", 1, 10).text, "2");
  assert.deepEqual(e.errors().map((x) => [x.r, x.c, x.error]), [[0, 9, "#CYCLE!"]]);
  // a whole column still follows how far the sheet is filled
  const m = { book: { sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: { cells: { A1: { v: 1 }, C1: { f: "=SUM(ROW(A:A))" } } } } }, e2 = createEngine(m);
  m.sheets.s1.cells.A3 = { v: 1 };
  e2.touch("s1", ["A3"]);
  assert.equal(e2.value("s1", 0, 2), 6);
});

test("the finance functions give Excel's own numbers", () => {
  // from Microsoft's pages on each function
  const KNOWN = [
    ["=PMT(8%/12,10,10000)", -1037.03], ["=PMT(8%/12,10,10000,0,1)", -1030.16], ["=PMT(6%/12,18*12,0,50000)", -129.08], ["=PMT(0.005,60,-80000)", 1546.62], ["=PMT(0,10,1000)", -100],
    ["=IPMT(10%/12,1,3*12,8000)", -66.67], ["=IPMT(10%,3,3,8000)", -292.45], ["=PPMT(10%/12,1,2*12,2000)", -75.62], ["=PPMT(8%,10,10,200000)", -27598.05],
    ["=PV(8%/12,12*20,500,,0)", -59777.15], ["=PV(0,10,-5)", 50],
    ["=FV(6%/12,10,-200,-500,1)", 2581.40], ["=FV(12%/12,12,-1000)", 12682.50], ["=FV(11%/12,35,-2000,,1)", 82846.25], ["=FV(6%/12,12,-100,-1000,1)", 2301.40], ["=FV(0,12,-100,-1000)", 2200],
    ["=NPER(12%/12,-100,-1000,10000,1)", 59.6738657], ["=NPER(1%,-100,-1000,10000)", 60.0821229], ["=NPER(1%,-100,-1000)", -9.57859404], ["=NPER(0,-100,1000)", 10],
    ["=RATE(4*12,-200,8000)*100", 0.77014725], ["=RATE(360,-1000,200000)*1200", 4.38711],
    ["=NPV(10%,-10000,3000,4200,6800)", 1188.44], ["=NPV(8%,8000,9200,10000,12000,14500)-40000", 1922.06],
    ["=IRR({-70000,12000,15000,18000,21000})*100", -2.1244848], ["=IRR({-70000,12000,15000,18000,21000,26000})*100", 8.6630948], ["=IRR({-70000,12000,15000},-10%)*100", -44.3506941],
  ];
  for (const [f, want] of KNOWN) assert.ok(Math.abs(calc(f) - want) < 0.0051, `${f}: ${calc(f)}, not ${want}`);
  // each payment is its interest and what it pays off; at the start of a period the first has no interest
  for (const type of [0, 1]) for (const k of [1, 2, 7, 12]) assert.ok(Math.abs(calc(`=IPMT(1%,${k},12,1000,50,${type})+PPMT(1%,${k},12,1000,50,${type})-PMT(1%,12,1000,50,${type})`)) < 1e-9);
  assert.equal(calc("=IPMT(1%,1,12,1000,0,1)"), 0);
  assert.ok(Math.abs(calc("=SUM(PPMT(1%,SEQUENCE(12),12,-1000))") - 1000) < 1e-9);
  assert.deepEqual(["=PMT(1%,0,5)", "=IPMT(1%,0,5,100)", "=IPMT(1%,6,5,100)", "=NPER(1%,-1,1000)", "=RATE(10,100,100)", "=IRR({1,2,3})", "=NPV(-1,5)", "=PMT(\"x\",1,1)", "=PMT(1%)", "=PMT(NA(),1,1)"].map((f) => calc(f)),
    ["#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!", "#DIV/0!", "#VALUE!", "#VALUE!", "#N/A"]);
  // text and empty cells in a range don't count as periods
  assert.ok(Math.abs(calc("=NPV(10%,A1:A4)", { A1: { v: 110 }, A2: { v: "none" }, A4: { v: 121 } }) - 200) < 1e-9);
});

test("the finance functions are in the page's list with their arguments, take their format, and go to Excel and back as formulas", () => {
  for (const n of ["PMT", "IPMT", "PPMT", "PV", "FV", "NPER", "RATE", "NPV", "IRR"]) { assert.ok(FUNC_NAMES.includes(n), n); assert.ok(FUNCS[n].args && FUNCS[n].desc, n); }
  const m = book({ op: "cells.set", at: "A1", values: [["$80,000"], ["=PMT(5%/12,60,-A1)"], ["=RATE(60,-1500,A1)"], ["=IRR(A6:A8)"], [null], [-100], [60], [70]] });
  const e = createEngine(m);
  assert.equal(e.show("s1", 1, 0).text, "$1,509.70");
  assert.equal(e.show("s1", 2, 0).text, "0.39%");
  const { files, book: again } = back(m), xml = files["xl/worksheets/sheet1.xml"].toString();
  assert.match(xml, /<f>PMT\(5%\/12,60,-A1\)<\/f>/);
  assert.match(xml, /<f>IRR\(A6:A8\)<\/f>/);
  assert.deepEqual(["A2", "A3", "A4"].map((a) => again.sheets.s1.cells[a].f), ["=PMT(5%/12,60,-A1)", "=RATE(60,-1500,A1)", "=IRR(A6:A8)"]);
});

// ---------- 5. Excel

const RULES = [
  { range: "B2:B4", rule: { kind: "gt", value: 5, fill: "#fde68a", color: "#b45309" } }, { range: "B2:B9", rule: { kind: "lt", value: 3 } },
  { range: "B2:B4", rule: { kind: "between", value: 2, value2: 4, fill: "#ffffff" } }, { range: "A2:A4", rule: { kind: "contains", value: "R&D \"*\"" } },
  { range: "A2:A4", rule: { kind: "eq", value: "Rent" } }, { range: "B2:B4", rule: { kind: "eq", value: 7 } }, { range: "B2:B4", rule: { kind: "scale" } }, { range: "C:C", rule: { kind: "scale", min: 0, max: 10 } },
];
const ruled = () => book({ op: "cells.set", at: "A1", values: [["What", "How much"], ["Rent", 7], ["R&D \"*\"", 2], ["Tea", 4]] }, ...RULES.map((r) => ({ op: "cf.add", ...r })), { op: "merge", range: "D1:E1" });

test("conditional formats go to Excel as its own, in a place a sheet takes them, and come back", () => {
  const { files, book: again } = back(ruled()), xml = files["xl/worksheets/sheet1.xml"].toString(), styles = files["xl/styles.xml"].toString();
  assert.deepEqual([...xml.matchAll(/<(mergeCells|conditionalFormatting|dataValidations|pageMargins)\b/g)].map((m) => m[1]), ["mergeCells", ...RULES.map(() => "conditionalFormatting"), "pageMargins"]);
  assert.match(xml, /<conditionalFormatting sqref="B2:B4"><cfRule type="cellIs" dxfId="0" priority="8" operator="greaterThan"><formula>5<\/formula>/);
  // an empty cell is under 3 to Excel's plain rule, and not to ours
  assert.match(xml, /sqref="B2:B9"><cfRule type="expression"[^>]*><formula>AND\(ISNUMBER\(B2\),B2&lt;3\)<\/formula>/);
  assert.match(xml, /operator="between"><formula>2<\/formula><formula>4<\/formula>/);
  assert.match(xml, /type="containsText"[^>]*text="R&amp;D &quot;\*&quot;"><formula>NOT\(ISERROR\(SEARCH\(&quot;R&amp;D &quot;&quot;~\*&quot;&quot;&quot;,A2\)\)\)<\/formula>/);
  assert.match(xml, /sqref="C1:C1048576"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="num" val="0"\/><cfvo type="num" val="10"\/><color [^>]*\/><color [^>]*\/><\/colorScale>/);
  const dxfs = /<\/cellStyles><dxfs count="(\d+)">([\s\S]*)<\/dxfs><\/styleSheet>/.exec(styles);
  assert.equal(Number(dxfs[1]), dxfs[2].split("<dxf>").length - 1);
  assert.match(dxfs[2], /<dxf><font><color rgb="FFB45309"\/><\/font><fill><patternFill patternType="solid"><fgColor rgb="FFFDE68A"\/><bgColor rgb="FFFDE68A"\/>/);
  for (const m of xml.matchAll(/dxfId="(\d+)"/g)) assert.ok(Number(m[1]) < Number(dxfs[1]));
  const unsaid = (kind) => ({ fill: kind === "lt" ? "#fde2e1" : "#dcf3e4" });
  assert.deepEqual(again.sheets.s1.cf.map(({ range, rule }) => ({ range, rule })), RULES.map(({ range, rule }) => ({ range, rule: rule.kind === "scale" ? rule : { ...unsaid(rule.kind), ...rule } })));
});

test("dropdowns go to Excel as lists in their cells, long ones and options with a comma from a hidden sheet, and come back", () => {
  const long = Array.from({ length: 60 }, (_, i) => `Option ${i + 1}`), comma = ["Delft, NL", "Gent, BE"];
  const m = book(
    { op: "cells.set", at: "A1", values: [["Status"], ["Done"]] }, { op: "cells.format", range: "A2:B4", type: "dropdown", options: ["To do", { label: "Done", color: "#00ff00" }] },
    { op: "cells.format", range: "D2:D3", type: "dropdown", options: long }, { op: "cells.format", range: "E2", type: "dropdown", options: comma }, { op: "cf.add", range: "A2:A4", rule: { kind: "eq", value: "Done" } },
  );
  const left = [], { files, book: again } = back(m, left), xml = files["xl/worksheets/sheet1.xml"].toString();
  assert.match(xml, /<\/conditionalFormatting><dataValidations count="3"><dataValidation type="list" allowBlank="1" sqref="A2:B4"><formula1>&quot;To do,Done&quot;<\/formula1>/);
  assert.match(xml, /sqref="D2:D3"><formula1>'Dropdown options'!\$A\$1:\$A\$60<\/formula1>/);
  assert.match(files["xl/workbook.xml"].toString(), /<sheet name="Dropdown options" sheetId="2" state="hidden"/);
  assert.deepEqual(m.book.sheets.map((s) => s.name), ["Sheet1"]);
  assert.deepEqual(again.book.sheets.map((s) => s.name), ["Sheet1"]);
  const cells = again.sheets.s1.cells, of = (a) => cells[a].options.map((o) => o.label);
  assert.equal(cells.A2.v, "Done");
  assert.deepEqual([cells.B4.type, of("B4"), of("D3"), of("E2")], ["dropdown", ["To do", "Done"], long, comma]);
  assert.deepEqual(left.map((l) => l.what), ["The colours of the dropdown options on “Sheet1”"]);
});

test("what another program wrote: a list from cells, rules ours can't say left out, the first in line on top", () => {
  const files = unzip(back(book({ op: "cells.set", at: "A1", values: [["Yes", 1], ["No", 2], [3, 3]] })).buf);
  const put = (name, from, to) => { const t = files[name].toString(); assert.ok(t.includes(from), from); files[name] = Buffer.from(t.replace(from, to)); };
  put("xl/styles.xml", "</cellStyles>", '</cellStyles><dxfs count="2"><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf><dxf><font><b/><color rgb="FF00FF00"/></font></dxf></dxfs>');
  put("xl/worksheets/sheet1.xml", "<pageMargins", `<conditionalFormatting sqref="B1:B3 D1"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="2" operator="lessThan"><formula>9</formula></cfRule><cfRule type="top10" dxfId="0" priority="3" rank="1"/><cfRule type="cellIs" dxfId="0" priority="4" operator="equal"><formula>$A$1</formula></cfRule></conditionalFormatting><dataValidations count="2"><dataValidation type="list" sqref="C1:C2 E5"><formula1>$A$1:$A$3</formula1></dataValidation><dataValidation type="whole" sqref="B1"><formula1>1</formula1><formula2>9</formula2></dataValidation></dataValidations><pageMargins`);
  const m = readXlsx(zip(Object.entries(files).map(([name, data]) => ({ name, data }))));
  // equal to $A$1: each cell against that cell, written for the first cell of the rule's first range
  const same = { kind: "eq", value: "=$A$1", at: "B1", fill: "#ffc7ce", color: "#9c0006" };
  const own = (l) => l.filter((f) => f.rule.kind !== "list").map(({ range, rule }) => [range, rule]);
  assert.deepEqual(own(m.sheets.s1.cf), [
    ["D1", same], ["B1:B3", same],
    ["D1", { kind: "lt", value: 9, color: "#00ff00", b: true }], ["B1:B3", { kind: "lt", value: 9, color: "#00ff00", b: true }],
    ["D1", { kind: "gt", value: 1, fill: "#ffc7ce", color: "#9c0006" }], ["B1:B3", { kind: "gt", value: 1, fill: "#ffc7ce", color: "#9c0006" }],
    ["B1", { kind: "check", holds: "whole", op: "between", value: 1, value2: 9 }],
  ]);
  // (the options stay in the cells they stand in)
  assert.deepEqual(m.sheets.s1.cf.filter((f) => f.rule.kind === "list").map(({ range, rule }) => [range, rule]), [["C1:C2", { kind: "list", value: "=$A$1:$A$3", at: "C1" }], ["E5", { kind: "list", value: "=$A$1:$A$3", at: "E5" }]]);
  assert.equal(m.sheets.s1.cells.B1.type, undefined);
});

test("what an Excel file has no place for is listed", async () => {
  const id = await make();
  await edit(id, { op: "cells.set", at: "A1", values: [["a", "b"], ["x", 1], ["y", 2]] }, { op: "table.add", range: "A1:B3", name: "Runs" }, { op: "filter.set", table: "Runs", col: "A", values: ["x"] }, { op: "cells.format", range: "D1", type: "checkbox" }, { op: "sheet.protect", on: true }, { op: "cells.set", at: "F1", values: [["=SEQUENCE(1)"], ["=AVERAGE(B2:B3)"]] });
  const left = S.app.sheets.exportFile(id, "xlsx").left.map((l) => `${l.what}: ${l.why}`);
  assert.equal(left.length, 2, left.join("\n"));
  const r = await fetch(`${S.url}/api/artifacts/${id}/sheet/export`);
  assert.equal(downloaded(r.headers).left.length, 2, "and the agent is told");
  assert.match(left.join("\n"), /protection on “Sheet1”/);
  assert.doesNotMatch(left.join("\n"), /checkbox/, "a checkbox is one in Excel too");
  assert.deepEqual(S.app.sheets.exportFile(await make(), "xlsx").left, []);
});

// ---------- 6. widths

const colsOf = (id) => S.app.sheets.read(id).sheets.s1.cols;
test("columns nobody sized get wide enough for what an agent writes, in the same change; one with a width is left alone", async () => {
  const id = await make();
  await T.set_cells({ id, at: "A1", values: [["Conference pass and travel", "Training", "$1,200,000,000.50"], ["x", "y", 3]] });
  const w = colsOf(id);
  assert.ok(w.A.w > 150 && w.A.w <= 280, JSON.stringify(w));
  assert.equal(w.B, undefined);
  assert.ok(w.C.w > 92);
  // one change: one version, and one undo takes back cells and widths
  const m = model(), out = applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Conference pass and travel", "Training"]] }, { op: "cols.fit", ranges: ["A1:B1"] }], { engine: createEngine(m) });
  assert.ok(m.sheets.s1.cols.A.w > 150);
  applySheetOps(m, out.undo);
  assert.deepEqual([m.sheets.s1.cells, m.sheets.s1.cols], [{}, {}]);
  // text with room over empty cells, wrapped text and a column the person sized stay; a longer text later widens ours again
  const two = await make();
  await edit(two, { op: "cols.resize", at: "C", size: 60 }, { op: "cells.set", at: "A1", values: [["A long title over the whole of this sheet"], ["Short", "b", "A text cut by its neighbour", "d"]] });
  assert.deepEqual(colsOf(two), { C: { w: 60 } });
  await T.set_cells({ id: two, at: "A3", values: [["Somewhat longer text", "b"]] });
  const before = colsOf(two).A.w;
  await T.set_cells({ id: two, at: "A4", values: [["Somewhat longer text than it was before", "b"]] });
  assert.ok(colsOf(two).A.w > before);
  await T.set_cells({ id: two, at: "A5", values: [["word ".repeat(60), "b"]] });
  assert.equal(colsOf(two).A.w, 280);
  // ...until someone sizes it
  await edit(two, { op: "cols.resize", at: "A", size: 100 });
  await T.set_cells({ id: two, at: "A6", values: [["Somewhat longer text than it was before", "b"]] });
  assert.deepEqual(colsOf(two).A, { w: 100 });
  // a cell filled beside a text that ran on over it
  const three = await make();
  await T.set_cells({ id: three, at: "A1", values: [["A text that runs on over B"]] });
  assert.deepEqual(colsOf(three), {});
  await T.set_cells({ id: three, at: "B1", values: [["now filled"]] });
  assert.ok(colsOf(three).A.w > 150);
});

test("widths go with the columns and sheets a batch moves, and a refused batch leaves none", async () => {
  const id = await make();
  await edit(id, { op: "cells.set", at: "A1", values: [["A text cut by its neighbour", "b"]] }, { op: "cols.insert", at: "A" }, { op: "sheet.rename", name: "Plan" }, { op: "cells.set", sheet: "Plan", at: "D1", values: [["Another text cut by its neighbour", "b"]] });
  assert.deepEqual(Object.keys(colsOf(id)).sort(), ["B", "D"]);
  await assert.rejects(T.edit_sheet({ id, ops: [{ op: "cells.set", at: "G1", values: [["A text cut by its neighbour", "b"]] }, { op: "merge", range: "C1" }] }), /merge two/);
  assert.deepEqual(Object.keys(colsOf(id)).sort(), ["B", "D"]);
});

// ---------- 7. legends

test("a legend goes on as many lines as its names take, and the plot gives up the room", () => {
  const names = ["Rent", "Wages and social security", "Ingredients", "Energy", "Marketing", "Insurance", "Repairs", "Other costs"];
  const size = { w: 400, h: 240 }, legend = (svg) => [...svg.matchAll(/<rect x="([\d.]+)" y="(\d+)" width="9" height="9"[^>]*\/><text x="[\d.]+" y="\d+"[^>]*>([^<]*)</g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), name: m[3] }));
  const pie = chartSvg({ type: "pie" }, { labels: names, series: [{ name: "Cost", values: [5, 4, 3, 2, 2, 1, 1, 1] }] }, size);
  const items = legend(pie);
  assert.equal(items.length, 8);
  assert.ok(new Set(items.map((i) => i.y)).size > 1);
  for (const i of items) assert.ok(i.x + 14 + textWidth(i.name, 11) <= 400 && i.y + 9 <= 240, JSON.stringify(i));
  assert.match(pie, /^<svg[^>]* viewBox="0 0 400 240" width="400" height="240"/);
  const bottom = (svg) => Math.max(...[...svg.matchAll(/<path d="M[\d.]+,([\d.]+) L[\d.]+,([\d.]+) A([\d.]+)/g)].map((m) => Number(m[1]) + Number(m[3])));
  assert.ok(bottom(pie) < Math.min(...items.map((i) => i.y)));
  const series = (n) => ({ labels: ["a", "b"], series: Array.from({ length: n }, (_, i) => ({ name: `Product line ${i + 1}`, values: [i, i + 1] })) });
  for (const type of ["bar", "line", "stacked", "column", "area", "scatter"]) assert.equal(legend(chartSvg({ type }, series(7), size)).length, 7, type);
  const many = chartSvg({ type: "line" }, series(60), size);
  assert.match(many, />\+\d+ more<\/text>/);
  assert.equal(legend(many).length + Number(/\+(\d+) more/.exec(many)[1]), 60);
  assert.ok(legend(many)[0].y > 120);
  assert.equal(legend(chartSvg({ type: "line", legend: false }, series(7), size)).length, 0);
  assert.equal(legend(chartSvg({ type: "bar" }, series(1), size)).length, 0);
});

// ---------- 8. and 9. reading and the tools' words

test("get_sheet gives whole texts when asked, and formats by range", async () => {
  const id = await make(), text = `Placeholder. Use your first shop's till receipts ${"for a week ".repeat(8)}here.`;
  await T.set_cells({ id, at: "A1", values: [["Note", "n"], [text, 1]] });
  await T.format_cells({ id, range: "B4:M20", fmt: "€#,##0" });
  await T.format_cells({ id, range: "A1:B1", bold: true });
  const short = await T.get_sheet({ id, range: "A1:B2" });
  assert.match(short, /Placeholder\. Use your first shop's till…/);
  assert.match(short, /full: true gives it whole/);
  const full = await T.get_sheet({ id, range: "A1:B2", full: true, formats: true });
  assert.ok(full.includes(text));
  assert.doesNotMatch(full, /full: true/);
  assert.match(full, /\n1 \| Note {36} \| n\n/);
  const all = await T.get_sheet({ id, formats: true });
  assert.deepEqual(all.split("Formats:\n")[1].split("\n").slice(0, 2).sort(), ['A1:B1 {"s":{"b":true}}', 'B4:M20 {"fmt":"€#,##0"}']);
  assert.deepEqual(blocksOf(["C1", "A1", "B1", "A2", "B2", "C2", "E5", "A3"]), ["A1:C2", "A3", "E5"]);
});

test("the sheet tools' words stay short and still say every op", () => {
  const words = JSON.stringify(SHEET_TOOLS);
  assert.ok(words.length < 6000, `${words.length}`);
  const d = SHEET_TOOLS.find((t) => t.name === "edit_sheet").description;
  assert.ok(d.length < 2050, `${d.length}`);
  const said = new Set([...d.matchAll(/((?:[a-z]+\|)*[a-z]+)\.([a-z]+(?:\|[a-z]+)*)/g)].flatMap((m) => m[1].split("|").flatMap((a) => m[2].split("|").map((b) => `${a}.${b}`))));
  for (const op of opNames()) {
    assert.ok(op.includes(".") ? said.has(op) : new RegExp(`\\b${op}\\b`).test(d), op);
  }
  assert.match(d, /in rows/);
  assert.match(words, /€#,##0/);
});

// ---------- 10. a second go at a budget

test("a colour rule shows what it was given: text only, or a fill that fits what it looks for", async () => {
  const id = await make();
  const r = await edit(id, { op: "cells.set", at: "A1", values: [[-5], [5]] }, { op: "cf.add", range: "A1:A2", rule: { kind: "lt", value: 0, color: "#A61B0F" } }, { op: "cf.add", range: "A1:A2", rule: { kind: "lt", value: 0 } }, { op: "cf.add", range: "A1:A2", rule: { kind: "gt", value: "10%" } }, { op: "cf.add", range: "A1:A2", rule: { kind: "gt", value: 1, fill: "none", color: "#111111" } });
  assert.match(r.made[1], /^cf\.add: \w+ on “Sheet1” A1:A2, text #A61B0F$/);
  assert.match(r.made[2], /fill #fde2e1 \(none was given\)/);
  assert.match(r.made[3], /fill #dcf3e4 \(none was given\)/);
  const m = S.app.sheets.read(id), kept = [{ kind: "lt", value: 0, color: "#A61B0F" }, { kind: "lt", value: 0, fill: "#fde2e1" }, { kind: "gt", value: 0.1, fill: "#dcf3e4" }, { kind: "gt", value: 1, color: "#111111" }];
  assert.deepEqual(m.sheets.s1.cf.map((f) => f.rule), kept);
  const { files, book: again } = back(book({ op: "cells.set", at: "A1", values: [[-5], [5]] }, ...kept.map((rule) => ({ op: "cf.add", range: "A1:A2", rule }))));
  assert.match(files["xl/styles.xml"].toString(), /<dxf><font><color rgb="FFA61B0F"\/><\/font><\/dxf>/);
  assert.deepEqual(again.sheets.s1.cf.map((f) => ({ ...f.rule, ...(f.rule.color ? { color: f.rule.color.toUpperCase() } : {}) })), kept);
  const no = (rule, re) => assert.throws(() => book({ op: "cf.add", range: "A1", rule }), (e) => e instanceof SheetOpError && re.test(e.message));
  no({ kind: "lt", value: 0, fill: "none" }, /changes nothing: give a fill or a color/);
  no({ kind: "gt", value: "much" }, /gt compares with a number, not "much"/);
  no({ kind: "between", value: 1 }, /value and value2/);
});

const shown = (m, a, sid = "s1") => createEngine(m).show(sid, Number(/\d+/.exec(a)[0]) - 1, a.charCodeAt(0) - 65).text;
test("a formula's format: money before percent, percent only when all of it is, a ratio of money plain", () => {
  const fmt = (range, f) => ({ op: "cells.format", range, fmt: f });
  const m = book({ op: "cells.set", at: "A1", values: [[1000, 0.25, 3, "$"], [500, 0.1, 4]] }, fmt("A1:A2", "$#,##0"), fmt("B1:B2", "0%"),
    { op: "cells.set", at: "D1", values: [["=A1*B1+SUM(A1:A2)"], ["=B1*A1"], ["=A1/A2"], ["=B1+B2"], ["=B1*C1"], ["=1-B1"], ["=A1-A2"], ["=COUNT(A1:A2)*2"], ["=SUM(B1:B2)"], ["=B1"], ["=A1/C1"], ["=A1*(1+B1)"], ["=SUMPRODUCT(A1:A2,B1:B2)"]] });
  const got = Array.from({ length: 13 }, (_, i) => shown(m, `D${i + 1}`));
  assert.equal(got[0], "$1,750");
  assert.equal(got[1], "$250");
  assert.equal(got[2], "2");
  assert.equal(got[3], "35%");
  assert.equal(got[4], "0.75");
  assert.equal(got[6], "$500");
  assert.equal(got[7], "4");
  assert.deepEqual([got[8], got[9]], ["35%", "25%"]);
  assert.match(got[10], /^\$333/);
  assert.equal(got[11], "$1,250");
  assert.equal(got[12], "$300");
  assert.equal(got[5], "75%", "1 - a percent is one");
});

test("a date worked out from a date looks like it", () => {
  const m = book({ op: "book.update", locale: "en-GB" }, { op: "cells.set", at: "A1", values: [["2027-04-01"]] }, { op: "cells.format", range: "A1", fmt: "yyyy-mm-dd" },
    { op: "cells.set", at: "B1", values: [["=A1"], ["=EDATE(A1,1)"], ["=EDATE(B2,1)"], ["=EOMONTH(A1,0)"], ["=A1+7"], ["=DATE(YEAR(A1),MONTH(A1)+1,1)"], ["=A1-A1"], ["=EDATE(\"2027-04-01\",1)"]] });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((i) => shown(m, `B${i}`)), ["2027-04-01", "2027-05-01", "2027-06-01", "2027-04-30", "2027-04-08", "2027-05-01"]);
  assert.equal(shown(m, "B7"), "0");
  // from a text, with no date to look like: as the book's dates look (yyyy-mm-dd here), not as en-GB writes one
  assert.equal(shown(m, "B8"), "2027-05-01");
});

test("a legend writes a long name whole when there is room for it", () => {
  const name = "Closing cash, with the loan paid back in March", data = { labels: ["a", "b"], series: [{ name, values: [1, 2] }, { name: "Opening", values: [2, 3] }] };
  assert.match(chartSvg({ type: "line" }, data, { w: 640, h: 300 }), new RegExp(`>${name}</text>`));
  const narrow = chartSvg({ type: "line" }, data, { w: 200, h: 200 });
  assert.match(narrow, />Closing[^<]*…<\/text>/);
});

test("cells.format takes format_cells' words for a style and its own, and keeps one spelling", () => {
  const m = book({ op: "cells.set", at: "A1", values: [["a", "b", "c"]] }, { op: "cells.format", range: "A1", style: { bold: true, align: "right", valign: "middle", italic: true, underline: true, strike: true } }, { op: "cells.format", range: "B1", style: { b: true, al: "right" } }, { op: "cells.format", range: "C1", bold: true, align: "center" });
  const c = m.sheets.s1.cells;
  assert.deepEqual(c.A1.s, { b: true, al: "right", va: "middle", i: true, u: true, st: true });
  assert.deepEqual(c.B1.s, { b: true, al: "right" });
  assert.deepEqual(c.C1.s, { b: true, al: "center" });
  assert.throws(() => book({ op: "cells.format", range: "A1", style: { weight: 7 } }), /cells\.format has no style weight: bold/);
});

test("clearing cells says which formulas changed, and when none did", async () => {
  const id = await make();
  await edit(id, { op: "cells.set", at: "A1", values: [[10, "=A1*2", "=A2+1", "note"], [20, "=SUM(A1:A2)"]] }, { op: "sheet.add", name: "Plan" }, { op: "cells.set", sheet: "Plan", at: "A1", values: [["=Sheet1!A1+1"]] });
  const r = await edit(id, { op: "cells.clear", range: "A1" });
  assert.deepEqual(r.formulas_now, ["“Sheet1”: B1 0, B2 20", "“Plan”: A1 1"]);
  assert.equal(r.next, undefined);
  assert.deepEqual((await edit(id, { op: "cells.clear", range: "D1" })).formulas_now, ["no formula's value changed"]);
  // next to a sort, which moves the formulas, it claims nothing
  const sorted = await edit(id, { op: "cells.set", at: "F1", values: [[9, "=F1"], [3, "=F2"]] }, { op: "cells.clear", range: "A2" }, { op: "sort", range: "F1:G2", by: [{ col: "F" }] });
  assert.equal(sorted.formulas_now, undefined);
  const many = await make();
  await edit(many, { op: "cells.set", at: "A1", values: [[1], ...Array.from({ length: 80 }, () => ["=A$1"])] });
  const big = (await edit(many, { op: "cells.clear", range: "A1" })).formulas_now;
  assert.equal(big.at(-1), "and 20 more");
});

test("a series whose range leaves the header out takes the name from the cell above, also in Excel", async () => {
  const rows = [["Item", "x", "Cost"], ["Rent", 1, 900], ["Food", 2, 400]];
  const m = book({ op: "cells.set", at: "A1", values: rows }, { op: "chart.add", type: "pie", range: "A2:A3,C2:C3" });
  assert.deepEqual(plotted(m), { labels: ["Rent", "Food"], series: [["Cost", 900, 400]] });
  const { files, book: again } = back(m);
  assert.match(files["xl/charts/chart1.xml"].toString(), /<c:tx><c:strRef><c:f>Sheet1!\$C\$1<\/c:f>/);
  assert.deepEqual(plotted(again), plotted(m));
  // nothing above to take: the answer says how to name it
  const r = await edit(await make(), { op: "cells.set", at: "A1", values: [["Rent", 900], ["Food", 400]] }, { op: "chart.add", type: "bar", range: "A1:B2" });
  assert.match(r.made.at(-1), /Series 1.*; to name it, take the row with the names into the range/);
});

test("a sheet's picture comes in parts of whole rows and columns, and says what is past it and what is cut off", () => {
  const long = "Budget for the coffee bar, with everything in it from the first of April";
  const values = Array.from({ length: 120 }, (_, r) => Array.from({ length: 30 }, (_, c) => r * c));
  const m = book({ op: "cells.set", at: "A1", values }, { op: "cells.set", at: "A1", values: [[long, null]] }, { op: "freeze", rows: 1, cols: 1 }, { op: "cols.resize", at: "A", size: 120 });
  const g = gridOf(m, "s1"), opts = { around: [15, 120], side: 1568, tall: 1400 }, first = gridPart(g, { ...opts, part: 1 });
  assert.ok(first.parts > 3 && first.w <= 1568 && first.h <= 1400, JSON.stringify(first));
  const notes = first.notes.join("\n");
  assert.match(notes, /^Rows \d+ to 120 are below this picture: part 2 goes on there$/m);
  assert.match(notes, /^Columns [A-Z]+ to AD are to the right of this picture: (width \d+ takes them in, or )?part \d+ goes on there$/m);
  assert.match(notes, /“Budget for the coffee bar.*” in A1 is cut off by the cell beside it/);
  // the line of the frozen columns doesn't cut it
  const alone = gridPart(gridOf(book({ op: "cells.set", at: "A1", values: [[long], ["a"]] }, { op: "freeze", rows: 1, cols: 1 }), "s1"), { ...opts, part: 1 });
  assert.doesNotMatch(alone.notes.join("\n"), /cut off/);
  // all parts together are every cell, once
  const seen = new Set();
  for (let part = 1; part <= first.parts; part++) {
    const p = gridPart(g, { ...opts, part }), [a, b] = p.cells.split(":"), rc = (t) => [Number(/\d+/.exec(t)[0]), [.../[A-Z]+/.exec(t)[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)];
    const [[r1, c1], [r2, c2]] = [rc(a), rc(b)];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { assert.ok(!seen.has(`${r},${c}`), `${part} ${r},${c}`); seen.add(`${r},${c}`); }
    if (part > 1) assert.ok(p.x + p.y > 0);
  }
  assert.ok(seen.size >= 120 * 30 - 1, String(seen.size));
  assert.equal(gridPart(g, { ...opts, part: 99 }).part, first.parts);
  const small = gridPart(gridOf(book({ op: "cells.set", at: "A1", values: [["a", 1]] }), "s1"), opts);
  assert.deepEqual([small.parts, small.w, small.h, small.notes], [1, 1280, 900, []]);
});

test("look_at turns a sheet's pages", { skip: !findBrowser(), timeout: 180000 }, async () => {
  const L = await startServer({ watch: false });
  try {
    const call = async (method, p, body) => { const r = await fetch(L.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
    const tools = makeTools({ client: { call }, link: (p) => p, agent: () => "Tester" }), id = (await call("POST", "/api/artifacts", { type: "sheet", title: "Long" })).id;
    await tools.run("edit_sheet", { id, ops: [{ op: "cells.set", at: "A1", values: Array.from({ length: 90 }, (_, r) => [`Row ${r + 1}`, r]) }, { op: "freeze", rows: 1 }] });
    const [one, said] = await tools.run("look_at", { id }), [two, then] = await tools.run("look_at", { id, part: 2 });
    assert.match(said.text, /part 1 of 2/);
    assert.match(said.text, /Rows \d+ to 90 are below this picture: part 2 goes on there/);
    assert.match(then.text, /A\d+:B90, part 2 of 2/);
    assert.doesNotMatch(then.text, /below this picture/);
    assert.notEqual(one.data, two.data);
    if (process.env.KEEP_LOOK) { const fs = await import("node:fs"); fs.writeFileSync(`${process.env.KEEP_LOOK}/1.jpg`, Buffer.from(one.data, "base64")); fs.writeFileSync(`${process.env.KEEP_LOOK}/2.jpg`, Buffer.from(two.data, "base64")); }
  } finally { await L.stop(); }
});
