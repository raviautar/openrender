// Pivot tables: the PIVOT function (every summary, a column field, filters by values and by a condition, order and
// sort, blanks, the bold header and the bold Total row under the rows, a formula as Claude's sheets write it), the formula read and written
// back, pivot.add and pivot.update (all or none, by header names), following the data, and the agent's tools.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { pivotsOn } from "../viewer/sheet-pivots-on.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { readPivot, pivotFormula } from "../viewer/sheet-pivot.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { startServer, ROOT } from "./helpers.mjs";

const DATA = [
  ["Day", "Sport", "km", "Mins"],
  ["Mon", "Run", 8, 45],
  ["Tue", "Swim", 2, 50],
  ["Mon", "Swim", 1.5, 40],
  ["Wed", "Run", 10, 60],
  ["Tue", "Run", 6, null],
  ["Total", null, "=SUM(C2:C6)", "=SUM(D2:D6)"],
];
function book() {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", at: "A1", values: DATA }]);
  return model;
}
// the pivot's shown grid: rows of text, "*" before a bold cell
function grid(e, sid, at = "A1") {
  const p = parseAddr(at);
  const arr = e.arrayAt(sid, p.r, p.c);
  assert.ok(arr, `no spill at ${at}: ${JSON.stringify(e.value(sid, p.r, p.c))}`);
  return arr.map((row, i) => row.map((_, j) => { const s = e.show(sid, p.r + i, p.c + j); return (s.bold ? "*" : "") + s.text; }));
}
function withPivot(f) {
  const m = book();
  m.book.sheets.push({ id: "p", name: "Pivot table" });
  m.sheets.p = emptySheet();
  m.sheets.p.cells.A1 = { f };
  return { m, e: createEngine(m) };
}

test("months and days of the week come in the order of the year and the week, text of any other kind by letter", () => {
  const order = (labels, locale, x = {}) => {
    const m = { book: { ...emptyBook(), locale }, sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["k", "n"], ...labels.map((l) => [l, 1])] }]);
    applySheetOps(m, [{ op: "pivot.add", from: `Sheet1!A1:B${labels.length + 1}`, rows: [{ field: "k", ...x }], values: [{ field: "n", by: "sum" }], id: "p" }]);
    return grid(createEngine(m), "p").slice(1, -1).map((r) => r[0].replace("*", ""));
  };
  assert.deepEqual(order(["Mar", "Jan", "Feb", "Jan"], "en-US"), ["Jan", "Feb", "Mar"]);
  assert.deepEqual(order(["April", "JUNE", "may"], "en-US", { order: "desc" }), ["JUNE", "may", "April"]);
  assert.deepEqual(order(["mrt", "feb", "okt", "jan"], "nl-NL"), ["jan", "feb", "mrt", "okt"]);
  assert.deepEqual(order(["Wed", "Sun", "Mon"], "en-US"), ["Sun", "Mon", "Wed"]);
  assert.deepEqual(order(["zondag", "woensdag", "maandag"], "nl-NL"), ["maandag", "woensdag", "zondag"]);
  assert.deepEqual(order(["Mar", "Jan", "Amsterdam"], "en-US"), ["Amsterdam", "Jan", "Mar"]);
});

test("a pivot in Claude's sheets' formula: header, one row per value in order, then a bold Total row under them", () => {
  const { e } = withPivot('=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6)');
  assert.deepEqual(grid(e, "p"), [
    ["*Day", "*Sum of km"],
    ["Mon", "9.5"],
    ["Tue", "8"],
    ["Wed", "10"],
    ["*Total", "*27.5"],
  ]);
});

test("every summary: sum, count, counta, countunique, average, min, max, percent of total", () => {
  const kinds = ["sum", "count", "counta", "countunique", "average", "min", "max", "percent"];
  const f = `=PIVOT(,"rows",Sheet1!$B$1:$B$6,${kinds.map((k) => `"${k}",Sheet1!$${k === "countunique" ? "A" : "D"}$1:$${k === "countunique" ? "A" : "D"}$6`).join(",")})`;
  const { e } = withPivot(f);
  const g = grid(e, "p");
  assert.deepEqual(g[0], ["*Sport", "*Sum of Mins", "*Count of Mins", "*Count of Mins", "*Distinct count of Day", "*Average of Mins", "*Smallest of Mins", "*Largest of Mins", "*% of total of Mins"]);
  // Run: 45, (blank), 60; Swim: 50, 40
  assert.deepEqual(g[1], ["Run", "105", "2", "2", "3", "52.5", "45", "60", "53.85%"]);
  assert.deepEqual(g[2], ["Swim", "90", "2", "2", "2", "45", "40", "50", "46.15%"]);
  assert.deepEqual(g[3], ["*Total", "*195", "*4", "*4", "*3", "*48.75", "*40", "*60", "*100.00%"]);
});

test("a column field: the total column, then one column per value; blanks where nothing falls", () => {
  const { e } = withPivot('=PIVOT(Sheet1!$B$1:$B$6,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6)');
  assert.deepEqual(grid(e, "p"), [
    ["*Day", "*Sum of km", "*Run", "*Swim"],
    ["Mon", "9.5", "8", "1.5"],
    ["Tue", "8", "6", "2"],
    ["Wed", "10", "10", ""],
    ["*Total", "*27.5", "*24", "*3.5"],
  ]);
  // with a column field only the first value shows
  const two = withPivot('=PIVOT(Sheet1!$B$1:$B$6,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6,"max",Sheet1!$D$1:$D$6)');
  assert.equal(grid(two.e, "p")[0].length, 4);
});

test("filters keep chosen values or values that match a condition; order and sort; headings", () => {
  let { e } = withPivot('=PIVOT(,"rows",Sheet1!$A$1:$A$6,"order","desc","heading","Weekday","sum",Sheet1!$C$1:$C$6,"filter",Sheet1!$B$1:$B$6,"keep",{"Run"})');
  assert.deepEqual(grid(e, "p"), [["*Weekday", "*Sum of km"], ["Wed", "10"], ["Tue", "6"], ["Mon", "8"], ["*Total", "*24"]]);
  ({ e } = withPivot('=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6,"sort","desc","heading","Distance","filter",Sheet1!$C$1:$C$6,"match",">=2")'));
  assert.deepEqual(grid(e, "p"), [["*Day", "*Distance"], ["Wed", "10"], ["Mon", "8"], ["Tue", "8"], ["*Total", "*26"]]);
  ({ e } = withPivot('=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6,"filter",Sheet1!$A$1:$A$6,"keep",{})'));
  assert.deepEqual(grid(e, "p"), [["*Day", "*Sum of km"], ["*Total", "*"]]);
});

test("blanks: a blank value of a row field is its own row, last over the Total; a group with no numbers sums to 0", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "A6", values: [[null, "Run", null, 5]] }]);
  m.book.sheets.push({ id: "p", name: "P" });
  m.sheets.p = emptySheet();
  m.sheets.p.cells.A1 = { f: '=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6,"sum",Sheet1!$D$1:$D$6)' };
  const e = createEngine(m);
  const g = grid(e, "p");
  assert.deepEqual(g.at(-2), ["", "0", "5"]);
  assert.deepEqual(g.map((r) => r[0]), ["*Day", "Mon", "Tue", "Wed", "", "*Total"]);
});

test("the pivot follows its data: a changed cell changes it", () => {
  const { m, e } = withPivot('=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6)');
  applySheetOps(m, [{ op: "cells.set", at: "C2", values: [[18]] }]);
  e.touch("s1", ["C2"]);
  assert.deepEqual(grid(e, "p")[1], ["Mon", "19.5"]);
  assert.deepEqual(grid(e, "p")[4], ["*Total", "*37.5"]);
  // a value typed in its way shows #SPILL!
  applySheetOps(m, [{ op: "cells.set", sheet: "p", at: "B3", values: [["x"]] }]);
  e.touch("p", ["B3"]);
  assert.equal(e.value("p", 0, 0).error, "#SPILL!");
});

test("readPivot and pivotFormula: parts out of a formula and back, Claude's form kept", () => {
  const f = '=PIVOT(Sheet1!$B$1:$B$3,"rows",Sheet1!$A$1:$A$3,"sum",Sheet1!$C$1:$C$3)';
  const spec = readPivot(f);
  assert.deepEqual(spec, { sheet: "Sheet1", r1: 0, r2: 2, col: { c: 1 }, rows: [{ c: 0 }], values: [{ c: 2, by: "sum" }], filters: [] });
  assert.equal(pivotFormula(spec), f);
  const g = '=PIVOT(,"rows",\'My data\'!$A$1:$A$9,"order","desc","heading","When","average",\'My data\'!$C$1:$C$9,"sort","asc","filter",\'My data\'!$B$1:$B$9,"keep",{"Run",3,TRUE})';
  const s2 = readPivot(g);
  assert.equal(s2.sheet, "My data");
  assert.deepEqual(s2.rows, [{ c: 0, order: "desc", heading: "When" }]);
  assert.deepEqual(s2.filters, [{ c: 1, keep: ["Run", 3, true] }]);
  assert.equal(pivotFormula(s2), g);
  assert.equal(readPivot("=SUM(A1:A3)"), null);
});

test("pivot.add finds fields by header, makes a sheet after the data's, and pivot.update rewrites the formula", () => {
  const m = book();
  const e = createEngine(m);
  const opts = { values: () => e.value };
  const r = applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:D6", rows: ["Day"], values: [{ field: "km", by: "sum" }], id: "pv" }], opts);
  assert.deepEqual(r.results[0], { sheet: "pv", name: "Pivot table", at: "A1", formula: '=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6)' });
  assert.deepEqual(m.book.sheets.map((s) => s.name), ["Sheet1", "Pivot table"]);
  const r2 = applySheetOps(m, [{ op: "pivot.add", from: "A1:D6", rows: ["B"], values: ["Mins"] }], opts);
  assert.equal(r2.results[0].name, "Pivot table 2");
  e.rebuild();
  applySheetOps(m, [{ op: "pivot.update", sheet: "pv", cols: ["Sport"], filters: [{ field: "Day", keep: ["Mon", "Wed"] }] }], opts);
  assert.equal(m.sheets.pv.cells.A1.f, '=PIVOT(Sheet1!$B$1:$B$6,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6,"filter",Sheet1!$A$1:$A$6,"keep",{"Mon","Wed"})');
  e.rebuild();
  assert.deepEqual(grid(e, "pv"), [["*Day", "*Sum of km", "*Run", "*Swim"], ["Mon", "9.5", "8", "1.5"], ["Wed", "10", "10", ""], ["*Total", "*19.5", "*18", "*1.5"]]);
  // what get_sheet shows
  const [p] = pivotsOn(m, e, "pv");
  assert.equal(p.from, "Sheet1!A1:D6");
  assert.equal(p.range, "A1:D4");
  assert.deepEqual(p.rows, [{ field: "Day" }]);
  assert.deepEqual(p.cols, [{ field: "Sport" }]);
  assert.deepEqual(p.values, [{ field: "km", by: "sum" }]);
  // undo puts it back
  const before = JSON.stringify(m);
  const out = applySheetOps(m, [{ op: "pivot.update", sheet: "pv", values: [{ field: "Mins", by: "average", sort: "desc" }] }], opts);
  applySheetOps(m, out.undo);
  assert.equal(JSON.stringify(m), before);
});

test("pivot.add and pivot.update refuse what doesn't fit, and change nothing", () => {
  const m = book();
  const e = createEngine(m);
  const opts = { values: () => e.value };
  const before = JSON.stringify(m);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:D6", rows: ["Weekday"] }], opts), /no field "Weekday".*Day, Sport, km, Mins/);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:D6", rows: ["Day"], values: [{ field: "km", by: "median" }] }], opts), /by is one of/);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:D6", rows: ["Day"], cols: ["Sport"], values: ["km", "Mins"] }], opts), /only one value/);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.add", rows: ["Day"] }], opts), /from is the data/);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.update", at: "A1" }], opts), /holds no pivot table/);
  assert.equal(JSON.stringify(m), before);
});

// ---------- the agent's tools, over MCP

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "", next = 1;
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(msg.id)?.(msg); waiting.delete(msg.id); }
  });
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n"); });
  return {
    request,
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async ok(name, args) { const m = await request("tools/call", { name, arguments: args }); assert.equal(m.result.isError, false, m.result.content[0].text); const t = m.result.content[0].text; try { return JSON.parse(t); } catch { return t; } },
    end() { p.stdin.end(); return exited; },
  };
}

let S, C;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });

test("an agent adds a pivot with pivot.add, reads it back with get_sheet, and changes it with pivot.update", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Training" });
  await C.ok("set_cells", { id: a.id, at: "A1", values: DATA });
  const r = await C.ok("edit_sheet", { id: a.id, ops: [{ op: "pivot.add", from: "Sheet1!A1:D6", rows: ["Sport"], values: [{ field: "km", by: "sum" }, { field: "Mins", by: "average" }] }] });
  assert.match(r.made[0], /pivot\.add: A1 on “Pivot table”/);
  const got = await C.ok("get_sheet", { id: a.id, sheet: "Pivot table" });
  assert.match(got, /Pivot tables/);
  assert.match(got, /A1 spills A1:C4 from Sheet1!A1:D6; rows: Sport; values: sum of km, average of Mins/);
  assert.match(got, /Total\s*\|\s*27\.5\s*\|\s*48\.75/);
  assert.match(got, /Run\s*\|\s*24\s*\|\s*52\.5/);
  await C.ok("edit_sheet", { id: a.id, ops: [{ op: "pivot.update", sheet: "Pivot table", values: [{ field: "km", by: "max", heading: "Longest" }] }] });
  const got2 = await C.ok("get_sheet", { id: a.id, sheet: "Pivot table" });
  assert.match(got2, /Sport\s*\|\s*Longest/);
  assert.match(got2, /Run\s*\|\s*10/);
});

test("a field of dates goes by month, quarter or year, written into the formula", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["Day", "Region", "Amount"], ["2026-01-05", "North", 10], ["2026-01-20", "South", 5], ["2026-02-03", "North", 7], ["2026-03-15", "South", 2], ["2026-04-01", "North", 1]] }]);
  applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:C6", rows: ["Region"], cols: [{ field: "Day", group: "month" }], values: [{ field: "Amount", by: "sum" }] }]);
  const sid = m.book.sheets.at(-1).id, f = m.sheets[sid].cells.A1.f;
  assert.equal(f, '=PIVOT(Sheet1!$A$1:$A$6,"by","month","rows",Sheet1!$B$1:$B$6,"sum",Sheet1!$C$1:$C$6)');
  assert.equal(pivotFormula(readPivot(f)), f);
  let e = createEngine(m);
  const row = (r, n) => Array.from({ length: n }, (_, c) => e.show(sid, r, c).text);
  assert.deepEqual(row(0, 6), ["Region", "Sum of Amount", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026"]);
  assert.deepEqual(row(1, 6), ["North", "18", "10", "7", "", "1"]);
  applySheetOps(m, [{ op: "pivot.update", sheet: sid, at: "A1", rows: [{ field: "Day", group: "quarter" }], cols: [] }]);
  e = createEngine(m);
  assert.deepEqual([row(1, 2), row(2, 2), row(3, 2)], [["2026 Q1", "24"], ["2026 Q2", "1"], ["Total", "25"]]);
  applySheetOps(m, [{ op: "pivot.update", sheet: sid, at: "A1", rows: [{ field: "Day", group: "year" }] }]);
  e = createEngine(m);
  assert.deepEqual(row(1, 2), ["2026", "25"]);
  assert.throws(() => applySheetOps(m, [{ op: "pivot.update", sheet: sid, at: "A1", rows: [{ field: "Day", group: "fortnight" }] }]), /group is week, month, quarter, year or none/);
});

test("by week, a row per week from its Monday, and a week over New Year stays one week", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  // Mon 29 Dec, Thu 1 Jan and Sun 4 Jan are one week; Mon 5 Jan and Tue 6 Jan in the afternoon the next
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Day", "Amount"], ["2026-01-05", 1], ["2025-12-29", 10], ["2026-01-01", 20], ["2026-01-04", 40], ["2026-01-06 14:30", 2]] }]);
  applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:B6", rows: [{ field: "Day", group: "week" }], values: [{ field: "Amount", by: "sum" }] }]);
  const sid = m.book.sheets.at(-1).id, f = m.sheets[sid].cells.A1.f;
  assert.match(f, /"by","week"/);
  assert.equal(pivotFormula(readPivot(f)), f);
  const e = createEngine(m), rows = Array.from({ length: 4 }, (_, r) => [0, 1].map((c) => e.show(sid, r, c).text).join("|"));
  assert.deepEqual(rows, ["Day|Sum of Amount", "Week of Dec 29, 2025|70", "Week of Jan 5, 2026|3", "Total|73"]);
});

test("grouped by month, a row with no date says so, a date typed as text counts in its month, and both in the total", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Day", "Amount"], ["2026-01-05", 10], [null, 3], ["2026-02-03", 7], ["2026-01-20", 5]] }, { op: "cells.set", at: "A6", values: [["'15-01-2026", 4]] }]);
  applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:B6", rows: [{ field: "Day", group: "month" }], values: [{ field: "Amount", by: "sum" }] }]);
  const sid = m.book.sheets.at(-1).id, e = createEngine(m);
  const rows = Array.from({ length: 6 }, (_, r) => [0, 1].map((c) => e.show(sid, r, c).text).join("|"));
  // by hand: Jan 10 + 5 + 4 (15-01-2026, typed as text), Feb 7, no date 3; 29 in all (as the chart and dashboard read it)
  assert.deepEqual(rows.slice(0, 5), ["Day|Sum of Amount", "Jan 2026|19", "Feb 2026|7", "(no date)|3", "Total|29"]);
});

test("pivot.add with sheet naming an empty tab that isn't the data's: it goes in A1 there, the data from from's tab or the first, no other tab made", () => {
  const m = book();
  const e = createEngine(m);
  const opts = { values: () => e.value };
  applySheetOps(m, [{ op: "sheet.add", name: "Per day", id: "pd" }], opts);
  // as an agent says it: a tab, then the pivot on it, from with no tab
  const r = applySheetOps(m, [{ op: "pivot.add", sheet: "Per day", from: "A1:D6", rows: ["Day"], values: [{ field: "km", by: "sum" }] }], opts);
  assert.deepEqual(r.results[0], { sheet: "pd", name: "Per day", at: "A1", formula: '=PIVOT(,"rows",Sheet1!$A$1:$A$6,"sum",Sheet1!$C$1:$C$6)' });
  assert.deepEqual(m.book.sheets.map((s) => s.name), ["Sheet1", "Per day"]);
  // and with from's tab named
  applySheetOps(m, [{ op: "sheet.add", name: "Per sport", id: "ps" }], opts);
  const r2 = applySheetOps(m, [{ op: "pivot.add", sheet: "Per sport", from: "Sheet1!A1:D6", rows: ["Sport"], values: [{ field: "km", by: "sum" }] }], opts);
  assert.equal(r2.results[0].sheet, "ps");
  assert.deepEqual(m.book.sheets.map((s) => s.name), ["Sheet1", "Per day", "Per sport"]);
  // sheet naming the data's own tab: as before, a new tab after it
  const r3 = applySheetOps(m, [{ op: "pivot.add", sheet: "Sheet1", from: "A1:D6", rows: ["Day"], values: ["Mins"] }], opts);
  assert.equal(r3.results[0].name, "Pivot table");
});

test("a pivot isn't written over a cell that holds something: at without a tab is on the data's own", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Shop", "Kind", "Sales"], ["Delft", "a", 3], ["Gouda", "b", 4]] }, { op: "sheet.add", id: "s2", name: "Overview" }]);
  const add = (at) => applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:C3", rows: ["Shop"], values: [{ field: "Sales", by: "sum" }], at }]);
  assert.throws(() => add("B1"), /B1 on “Sheet1” holds "Kind", and a pivot table there would write over it\. Give an empty cell/);
  assert.equal(m.sheets.s1.cells.B1.v, "Kind");
  add("Overview!B1"); assert.match(m.sheets.s2.cells.B1.f, /^=PIVOT/);
  assert.throws(() => add("Overview!B1"), /holds a pivot table already: change it with pivot\.update/);
});
