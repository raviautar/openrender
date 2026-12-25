// Formulas as people know them from Google Sheets and Excel: A2:A, FILTER with more conditions, SORT with TRUE and FALSE,
// arrays put together from ranges, functions by the names other spreadsheets have, and what an Excel or Google Sheets
// file with such formulas in it comes in as.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { moveFormula, shiftFormula, shiftFormulaRun, parseAddr, ownForm } from "../viewer/sheet-formula.js";
import { fileFormula, openFormula } from "../lib/xlsx-formulas.mjs";
import { readXlsx } from "../lib/xlsx.mjs";
import { zip } from "../lib/zip.mjs";
import { sheet, calc, table } from "./sheet-fn.mjs";

const N = "#N/A", V = "#VALUE!", D = "#DIV/0!", R = "#REF!", U = "#NUM!";
const GRID = [
  ["Name", "Region", "Amount", "Date"],
  ["Ann", "North", 100, 46023],      // 2026-01-01
  ["Bob", "South", 250, 46054],      // 2026-02-01
  ["Cas", "North", -50, 46082],      // 2026-03-01
  ["Dee", "East", 0, 46113],         // 2026-04-01
];
const book = (values, more = []) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values }, ...more]); return m; };
const at = (e, a, sid = "s1") => { const p = parseAddr(a), v = e.value(sid, p.r, p.c); return v?.error ?? v; };
const shown = (m, a, sid = "s1") => at(createEngine(m), a, sid);

// ---------- A2:A

table("A2:A goes to the end of its column, C2:2 to the end of its row", GRID, [
  ["=SUM(C2:C)", 300], ["=COUNTA(A2:A)", 4], ["=SUM(C$2:C)", 300], ["=SUM($C$2:$C)", 300], ["=SUMIFS(C2:C,B2:B,\"North\")", 50], ["=COUNTIF(B2:B,\"North\")", 2],
  ["=XLOOKUP(\"Bob\",A2:A,C2:C)", 250], ["=FILTER(A2:A,B2:B=\"North\")", [["Ann"], ["Cas"]]], ["=SUM(Sheet1!C2:C)", 300], ["=SUM('Sheet1'!C2:C)", 300], ["=SUM(A3:C)", 200], ["=SUM(C2:2)", 46123], ["=SUM(C2:3)", 46123 + 46304],
  ["=ROWS(A2:A)", 1048575], ["=SUM(INDIRECT(\"C2:C\"))", 300], ["=SUM(INDIRECT(\"Sheet1!C3:C\"))", 200], ["=SUM(c2:c)", 300], ["=SUM(D2:C)", 300 + 46023 + 46054 + 46082 + 46113],
  // what looks like it and isn't: a whole reference, a function, a name a LET made
  ["=SUM(C2:C3)", 350], ["=SUM(C2:$C$3)", 350], ["=SUM(C2:INDEX(C:C,3))", 350], ["=SUM(C2:IF(TRUE,C3))", 350], ["=LET(x,C3,SUM(C2:x))", 350], ["=LET(a,1,x,C3,a+SUM(C2:x))", 351], ["=LAMBDA(x,SUM(C2:x))(C4)", 300], ["=SUM(C:C)", 300],
]);

test("A2:A stays A2:A when it is copied, and moves its column with the copy", () => {
  assert.equal(moveFormula("=SUM(A2:A)", 5, 0), "=SUM(A7:A)");
  assert.equal(moveFormula("=SUM(A$2:A)", 5, 1), "=SUM(B$2:B)");
  assert.equal(moveFormula("=SUM($A2:$A)+B2", 1, 1), "=SUM($A3:$A)+C3");
  assert.equal(moveFormula("=SUM(C2:2)", 1, 1), "=SUM(D3:3)");
  assert.equal(moveFormula("=LET(x,C3,SUM(C2:x))", 0, 1), "=LET(x,D3,SUM(D2:x))");
  assert.equal(moveFormula("=SUM(A2:A)", -5, 0), "=SUM(#REF!)");
});

test("rows put in, taken out and moved: A2:A starts where its first row is and has no end", () => {
  const f = (text, s) => shiftFormula(text, { sheet: "Sheet1", here: "Sheet1", axis: "rows", ...s });
  assert.equal(f("=SUM(A2:A)", { at: 0, count: 1 }), "=SUM(A3:A)");
  assert.equal(f("=SUM(A2:A)", { at: 5, count: 3 }), "=SUM(A2:A)");
  assert.equal(f("=SUM(A4:A)", { at: 1, count: -1 }), "=SUM(A3:A)");
  assert.equal(f("=SUM(A2:A)", { at: 1, count: -3 }), "=SUM(A2:A)", "its first rows taken out: from what is there now");
  assert.equal(f("=SUM(A4:A)", { at: 1, count: -5 }), "=SUM(A2:A)");
  assert.equal(f("=SUM(A2:A)", { at: 1, count: 1, to: 9 }), "=SUM(A2:A)", "sorted");
  assert.equal(f("=SUM(A2:C)", { axis: "cols", at: 1, count: 1 }), "=SUM(A2:D)");
  assert.equal(f("=SUM(A2:A)", { axis: "cols", at: 0, count: 1 }), "=SUM(B2:B)");
  assert.equal(f("=SUM(A2:A)", { axis: "cols", at: 0, count: -1 }), "=SUM(#REF!)");
  assert.equal(f("=SUM(C2:2)", { axis: "cols", at: 0, count: -1 }), "=SUM(B2:2)");
  const run = (text, marks, put, axis = "rows") => shiftFormulaRun(text, { sheet: "Sheet1", here: "Sheet1", axis, marks, put });
  assert.equal(run("=SUM(A4:A)", [1, 2, 7], false), "=SUM(A2:A)");
  assert.equal(run("=SUM(A4:A)", [2, 3, 7], false), "=SUM(A3:A)");
  assert.equal(run("=SUM(A4:A)", [0, 7], true), "=SUM(A5:A)");
  assert.equal(run("=SUM(A2:B)", [0], true, "cols"), "=SUM(B2:C)");
});

test("the first row under A2:A deleted and Undo: the formula and its figure are back", () => {
  const m = book([["Km"], [1], [2], [4]], [{ op: "cells.set", at: "C1", values: [["=SUM(A2:A)"]] }]);
  const { undo } = applySheetOps(m, [{ op: "rows.delete", at: 2, count: 1 }]);
  assert.equal(m.sheets.s1.cells.C1.f, "=SUM(A2:A)"); assert.equal(shown(m, "C1"), 6);
  applySheetOps(m, undo);
  assert.equal(m.sheets.s1.cells.C1.f, "=SUM(A2:A)"); assert.equal(shown(m, "C1"), 7);
});

test("a row typed under the data counts in =SUM(A2:A), and =A2:A stays as long as the data, however often it is worked out", () => {
  const m = book([["Km", null, "=SUM(A2:A)", null, null], [1, null, null, null, null], [2, null, null, null, "=A2:A"]]), e = createEngine(m);
  assert.equal(at(e, "C1"), 3);
  for (const v of [5, 6, 7]) e.follow(applySheetOps(m, [{ op: "cells.set", at: "A4", values: [[v]] }]).changed);
  assert.equal(at(e, "C1"), 10); assert.equal(at(createEngine(m), "C1"), 10);
  assert.deepEqual(["E3", "E4", "E5", "E6"].map((a) => at(e, a) ?? null), [1, 2, 7, null]);
});

test("a column filled from A2:A lower down than its source is as long after every edit as when the sheet is opened, and so is its average", () => {
  const m = book([["Net"], [100], [200, null, null, "With tax", null, "Twice"], [300, null, null, "=A2:A*1.21", null, null], [null, null, null, null, null, "=A2:A*2"]],
    [{ op: "cells.set", at: "H1", values: [["=AVERAGE(D4:D)", "=COUNT(D4:D)", "=MIN(D4:D)", "=COUNT(F5:F)", "=COUNTBLANK(A2:A)"]] }]);
  const e = createEngine(m), now = () => ["H1", "I1", "J1", "K1", "L1"].map((a) => at(e, a)), opened = () => { const f = createEngine(m); return ["H1", "I1", "J1", "K1", "L1"].map((a) => at(f, a)); };
  const first = now();
  assert.deepEqual(first.slice(1), [4, 0, 4, 1], "three amounts and the row of the formula under them");
  for (const v of [110, 100, 110, 100]) { e.follow(applySheetOps(m, [{ op: "cells.set", at: "A2", values: [[v]] }]).changed); assert.deepEqual(now(), opened(), `A2 is ${v}`); }
  assert.deepEqual(now(), first);
  // a note further down makes the tab longer, and Undo shorter again
  const { changed, undo } = applySheetOps(m, [{ op: "cells.set", at: "B9", values: [["note"]] }]);
  e.follow(changed); assert.deepEqual(now(), opened()); assert.equal(at(e, "I1"), 8);
  e.follow(applySheetOps(m, undo).changed); assert.deepEqual(now(), first);
  // the same along a row
  const r = book([["Net", 100, 200, 300], [], [null, null, null, "=B1:1*2"]], [{ op: "cells.set", at: "A5", values: [["=COUNT(D3:3)"]] }]), g = createEngine(r);
  const n = at(g, "A5");
  for (const v of [110, 100]) g.follow(applySheetOps(r, [{ op: "cells.set", at: "B1", values: [[v]] }]).changed);
  assert.deepEqual([n, at(g, "A5")], [3, 3]);
});

test("A2:A in an Excel file goes to the last row Excel has", () => {
  assert.equal(fileFormula("=SUM(A2:A)"), "SUM(A2:A$1048576)");
  assert.equal(fileFormula("=SUM($C$2:$C)"), "SUM($C$2:$C$1048576)");
  assert.equal(fileFormula("=SUM(C2:2)"), "SUM(C2:$XFD2)");
});

// ---------- arrays put together from ranges, FILTER and SORT as Google Sheets writes them

table("{A2:A3;A4:A5} puts ranges under each other, {A2:A3,C2:C3} beside each other", GRID, [
  ["={A2:A3;A4:A5}", [["Ann"], ["Bob"], ["Cas"], ["Dee"]]], ["={A2:A3,C2:C3}", [["Ann", 100], ["Bob", 250]]], ["={\"Who\",\"What\";A2,C2}", [["Who", "What"], ["Ann", 100]]], ["=SUM({C2:C3;C4})", 300],
  ["=VLOOKUP(\"South\",{B2:B5,A2:A5},2,0)", "Bob"], ["=SORT({A2:A3,C2:C3},2,-1)", [["Bob", 250], ["Ann", 100]]], ["={C2*2,C3*2}", [[200, 500]]], ["=COUNTA({A2:A3;A2})", 3], ["={A2:A3}", [["Ann"], ["Bob"]]],
  ["={\"All\";FILTER(A2:A5,C2:C5>50)}", [["All"], ["Ann"], ["Bob"]]], ["={{1;2},{3;4}}", [[1, 3], [2, 4]]], ["={A2:A3,C2}", [["Ann", 100], ["Bob", N]]], ["={-C2;+C3;50%}", [[-100], [250], [0.5]]],
  ["={1,2;3,4}", [[1, 2], [3, 4]]], ["={\"a\",TRUE,-1,#N/A}", [["a", true, -1, N]]], ["=SUM({1,2,3}*2)", 12],
]);
table("FILTER with more conditions, as in Google Sheets, and with what to give when nothing is left, as in Excel", GRID, [
  ["=FILTER(A2:A5,B2:B5=\"North\",C2:C5>0)", "Ann"], ["=SUM(FILTER(C2:C5,B2:B5=\"North\",C2:C5>0))", 100], ["=FILTER(A2:C5,C2:C5>=0,C2:C5<200)", [["Ann", "North", 100], ["Dee", "East", 0]]],
  ["=FILTER(A2:A5,B2:B5<>\"\",C2:C5>-100,C2:C5>200)", "Bob"], ["=FILTER(A2:A,B2:B=\"North\",C2:C>0)", "Ann"], ["=FILTER(A2:A5,B2:B5=\"North\",C2:C5>500)", N], ["=FILTER(A2:A5,C2:C5>900,\"none\")", "none"],
  ["=FILTER(A2:A5,B2:B5=\"North\",\"none\")", [["Ann"], ["Cas"]]], ["=FILTER(A2:A5,B2:B5=\"North\",C2:C5>500,\"none\")", "none"], ["=FILTER(A2:B5,C2:C5>900,{\"\",\"\"})", [["", ""]]], ["=FILTER(A2:A5,C2:C5>900,A2:A5)", [["Ann"], ["Bob"], ["Cas"], ["Dee"]]],
  ["=FILTER(A2:A2,B2:B2=\"North\",C2:C2>500)", N], ["=FILTER(A1:C1,A2:C2<>\"North\",A3:C3<>250)", "Name"], ["=FILTER(A2:A5,B2:B5=\"North\",\"x\",C2:C5>0)", V], ["=FILTER(A2:A5,B2:B5=\"North\",C2:C5/C2:C5=1)", D],
]);
table("SORT with TRUE and FALSE, more columns and a column of cells, as in Google Sheets, and with 1 and -1, as in Excel", GRID, [
  ["=SORT(C2:C5,1,FALSE)", [[250], [100], [0], [-50]]], ["=SORT(C2:C5,1,TRUE)", [[-50], [0], [100], [250]]], ["=SORT(C2:C5,1,0)", [[250], [100], [0], [-50]]], ["=SORT(A2:A5,C2:C5,FALSE)", [["Bob"], ["Ann"], ["Dee"], ["Cas"]]],
  ["=SORT(A2:C5,3,FALSE)", [["Bob", "South", 250], ["Ann", "North", 100], ["Dee", "East", 0], ["Cas", "North", -50]]],
  ["=SORT(A2:C5,2,TRUE,3,FALSE)", [["Dee", "East", 0], ["Ann", "North", 100], ["Cas", "North", -50], ["Bob", "South", 250]]], ["=SORT(A2:C5,2,TRUE,3,TRUE)", [["Dee", "East", 0], ["Cas", "North", -50], ["Ann", "North", 100], ["Bob", "South", 250]]],
  ["=SORT(A2:A5,B2:B5,TRUE,C2:C5,FALSE)", [["Dee"], ["Ann"], ["Cas"], ["Bob"]]], ["=SORT(A2:A5,B2:B5,FALSE,C2:C5*-1,TRUE)", [["Bob"], ["Ann"], ["Cas"], ["Dee"]]], ["=SORT(A2:C5,2,TRUE,3)", [["Dee", "East", 0], ["Cas", "North", -50], ["Ann", "North", 100], ["Bob", "South", 250]]],
  ["=SORT(A2:C5,{2,3},{1,-1})", [["Dee", "East", 0], ["Ann", "North", 100], ["Cas", "North", -50], ["Bob", "South", 250]]], ["=SORT({3,1,2},1,1,TRUE)", [[1, 2, 3]]], ["=SORT({3,1,2},1,-1,TRUE)", [[3, 2, 1]]], ["=SORT(C2:C5,1,-1)", [[250], [100], [0], [-50]]],
  ["=SORT(C2:C5)", [[-50], [0], [100], [250]]], ["=SORT(C2:C5,,-1)", [[250], [100], [0], [-50]]], ["=SORT(C2:C5,2,FALSE)", V], ["=SORT(C2:C5,\"x\")", V],
]);
table("IFERROR and IFNA with nothing for the error count as empty", GRID, [
  ["=IFERROR(5)", 5], ["=IFERROR(1/0)&\"x\"", "x"], ["=IFERROR(1/0)+5", 5], ["=LEN(IFERROR(1/0))", 0], ["=SUM(IFERROR(1/0),5)", 5], ["=IFERROR(VLOOKUP(\"zz\",A2:C5,3,0))&\"\"", ""], ["=IFERROR(VLOOKUP(\"Bob\",A2:C5,3,0))", 250],
  ["=IFERROR(1/0)", null], ["=IFNA(NA())", null], ["=IFNA(1/0)", D], ["=IFERROR(100/C2:C5)", [[1], [0.4], [-2], [null]]], ["=IFERROR(1/C5:C5)", null], ["=IFERROR(1/0,)", 0], ["=IFERROR(1/0,\"none\")", "none"], ["=IF(1,,5)", 0],
]);
table("arguments left out, and cells an XLOOKUP finds as the end of a range", GRID, [
  ["=SEQUENCE(,3)", [[1, 2, 3]]], ["=SEQUENCE(,3,10,5)", [[10, 15, 20]]], ["=TEXT(DATE(2026,SEQUENCE(,3),1),\"mmm\")", [["Jan", "Feb", "Mar"]]], ["=CEILING(7.2)", 8], ["=FLOOR(7.9)", 7], ["=CEILING(-7.2)", -7], ["=FLOOR(-7.2)", -8],
  ["=CEILING(7.2,)", 0], ["=CEILING(7.2,5)", 10], ["=COUNTBLANK(A5:A6,B5:B6)", 2],
  ["=SUM(XLOOKUP(\"Ann\",A2:A5,C2:C5):XLOOKUP(\"Cas\",A2:A5,C2:C5))", 300], ["=SUM(C2:XLOOKUP(\"Bob\",A:A,C:C))", 350], ["=SUM(XLOOKUP(\"Region\",A1:D1,A2:D5):D5)", 300 + 46023 + 46054 + 46082 + 46113], ["=ROW(XLOOKUP(\"Bob\",A2:A5,C2:C5))", 3],
  ["=XLOOKUP(\"Bob\",A2:A5,A2:C5)", [["Bob", "South", 250]]], ["=XLOOKUP(\"Amount\",A1:D1,A2:D5)", [[100], [250], [-50], [0]]], ["=XLOOKUP({\"Bob\";\"Cas\"},A2:A5,C2:C5)", [[250], [-50]]], ["=XLOOKUP(\"Dee\",A2:A5,C2:C3)", V], ["=SUM(IF(TRUE,C2):CHOOSE(2,C3,C4))", 300], ["=SUM(INDEX(C:C,2):INDEX(C:C,3))", 350],
]);

test("a cell with =IFERROR(1/0) shows nothing, and counts as empty in what reads it", () => {
  const m = book([[1, "=IFERROR(A1/0)", "=B1+5", "=B1&\"x\"", "=SUM(A1:B1)"]]), e = createEngine(m);
  assert.equal(e.show("s1", 0, 1).text, ""); assert.deepEqual(["C1", "D1", "E1"].map((a) => at(e, a)), [5, "x", 1]);
  e.follow(applySheetOps(m, [{ op: "cells.set", at: "B1", values: [["=IFERROR(A1/2)"]] }]).changed);
  assert.deepEqual(["B1", "C1", "E1"].map((a) => at(e, a)), [0.5, 5.5, 1.5]);
});

test("Excel gets them in its own words", () => {
  for (const [f, want] of [
    ["={A2:A3;A4:A5}", "_xlfn.VSTACK(A2:A3,A4:A5)"], ["={\"Who\",\"What\";A2,C2}", "_xlfn.VSTACK(_xlfn.HSTACK(\"Who\",\"What\"),_xlfn.HSTACK(A2,C2))"], ["=SUM({1,2;3,4})", "SUM({1,2;3,4})"], ["=SUM({C2:C3})", "SUM(C2:C3)"],
    ["=FILTER(A2:A5,B2:B5=\"a,b\",C2:C5>0)", "_xlfn._xlws.FILTER(A2:A5,(B2:B5=\"a,b\")*(C2:C5>0))"], ["=FILTER(A2:A5,B2:B5=\"North\",C2:C5>0,\"none\")", "_xlfn._xlws.FILTER(A2:A5,(B2:B5=\"North\")*(C2:C5>0),\"none\")"],
    ["=FILTER(A2:A5,B2:B5=\"North\",\"none\")", "_xlfn._xlws.FILTER(A2:A5,B2:B5=\"North\",\"none\")"], ["=FILTER(A2:B5,C2:C5>9,{\"\",\"\"})", "_xlfn._xlws.FILTER(A2:B5,C2:C5>9,{\"\",\"\"})"], ["=FILTER(A2:A5,B2:B5=1,FILTER(A2:A5,B2:B5=2))", "_xlfn._xlws.FILTER(A2:A5,B2:B5=1,_xlfn._xlws.FILTER(A2:A5,B2:B5=2))"],
    ["=FILTER(A2:A5,B2:B5=1,NOT(ISBLANK(C2:C5)))", "_xlfn._xlws.FILTER(A2:A5,(B2:B5=1)*(NOT(ISBLANK(C2:C5))))"], ["=LET(c,C2:C5>0,FILTER(A2:A5,B2:B5=1,c))", "_xlfn.LET(_xlpm.c,C2:C5>0,_xlfn._xlws.FILTER(A2:A5,(B2:B5=1)*(_xlpm.c)))"],
    ["=SORT(A2:C5,3,FALSE)", "_xlfn._xlws.SORT(A2:C5,3,-1)"], ["=SORT(A2:C5,3,-1)", "_xlfn._xlws.SORT(A2:C5,3,-1)"], ["=SORT(A2:C5,1,E1)", "_xlfn._xlws.SORT(A2:C5,1,E1)"], ["=SORT(A2:C5,1,E1=\"up\")", "_xlfn._xlws.SORT(A2:C5,1,IF(E1=\"up\",1,-1))"], ["=SORT(A2:C5,1,1,TRUE)", "_xlfn._xlws.SORT(A2:C5,1,1,TRUE)"],
    ["=SORT(A2:C5,2,TRUE,3,FALSE)", "_xlfn.SORTBY(A2:C5,INDEX(A2:C5,0,2),1,INDEX(A2:C5,0,3),-1)"], ["=SORT(A2:A5,C2:C5,FALSE)", "_xlfn.SORTBY(A2:A5,C2:C5,-1)"],
    ["=IFERROR(A1/B1)", "IFERROR(A1/B1,\"\")"], ["=IFERROR(A1/B1,0)", "IFERROR(A1/B1,0)"], ["=COUNTBLANK(A1:A3,B1)", "(COUNTBLANK(A1:A3)+COUNTBLANK(B1))"], ["=CEILING(A1)", "CEILING(A1,1)"], ["=SEQUENCE(,3)", "_xlfn.SEQUENCE(,3)"],
    ["=SUM( SORT( A1:A3 ) , 2 )", "SUM( _xlfn._xlws.SORT( A1:A3 ) , 2 )"], ["=\"FILTER(\"&A1", "\"FILTER(\"&A1"], ["=IFERROR ( A1/B1 )", "IFERROR( A1/B1 ,\"\")"],
  ]) assert.equal(fileFormula(f), want, f);
});

test("XLOOKUP into a whole column of a shorter tab finds an empty cell there, not an error", () => {
  const m = book([["Ann", 1], ["Bob", 2], ["Cas", 3]], [{ op: "sheet.add", id: "s2", name: "Pay" }, { op: "cells.set", sheet: "s2", at: "A1", values: [[10]] }, { op: "cells.set", sheet: "s1", at: "D1", values: [["=XLOOKUP(\"Cas\",A:A,Pay!A:A)"], ["=XLOOKUP(\"Ann\",A:A,Pay!A:A)"]] }]);
  assert.equal(shown(m, "D1"), 0); assert.equal(shown(m, "D2"), 10);
});

// ---------- what a file holds that isn't here

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// {A1: 5, B1: ["the formula", its last value], …} as an Excel file, read
function file(cells) {
  const rows = new Map();
  for (const [a, x] of Object.entries(cells)) {
    const [f, v] = Array.isArray(x) ? x : [null, x], t = typeof v === "string" ? (/^#/.test(v) ? ' t="e"' : ' t="str"') : typeof v === "boolean" ? ' t="b"' : "", r = parseAddr(a).r + 1;
    rows.set(r, (rows.get(r) || "") + `<c r="${a}"${t}>${f ? `<f>${xml(f)}</f>` : ""}${v == null ? "" : `<v>${xml(typeof v === "boolean" ? Number(v) : v)}</v>`}</c>`);
  }
  return readXlsx(zip([
    { name: "[Content_Types].xml", data: "<Types/>" }, { name: "_rels/.rels", data: `<Relationships><Relationship Id="r1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<workbook ${MAIN}><sheets><sheet name="Sheet1" sheetId="1" r:id="r1"/></sheets></workbook>` }, { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="r1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet ${MAIN}><sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, c]) => `<row r="${r}">${c}</row>`).join("")}</sheetData></worksheet>` },
  ]));
}
const cellsOf = (m) => Object.values(m.sheets)[0].cells;
const google = (f, v) => [`IFERROR(__xludf.DUMMYFUNCTION("${f.replace(/"/g, '""')}"),${typeof v === "string" ? `"${v}"` : typeof v === "boolean" ? String(v).toUpperCase() : v})`, v], filled = (v) => google('"COMPUTED_VALUE"', v);

test("an Excel file with a function that isn't here: its last value stays, sums go on it, and it is said which", () => {
  const m = file({ A1: 100, B1: ["MyTax(A1)", 21], C1: ["A1+B1", 121], D1: ["_xlfn.STOCKHISTORY(\"MSFT\",45000)", 280], E1: ["SUM(B1:D1)", 422], F1: ["_xludf.PIVOTZ(A1)", "#NAME?"], G1: ["[1]Sheet1!A1*2", 7], H1: ["_xlfn.LET(_xlpm.x,A1,_xlpm.x*2)", 200] });
  const c = cellsOf(m);
  assert.deepEqual([c.B1, c.D1, c.G1], [{ v: 21 }, { v: 280 }, { v: 7 }]);
  assert.equal(c.F1.f, "=PIVOTZ(A1)", "no value to keep: the formula says what is missing"); assert.equal(c.H1.f, "=LET(x,A1,x*2)");
  assert.deepEqual(["C1", "E1", "H1"].map((a) => shown(m, a, m.book.sheets[0].id)), [121, 422, 200]);
  const left = m.left.map((x) => `${x.what}: ${x.why}`).join("\n");
  assert.match(left, /The 2 formulas on “Sheet1” \(B1, D1\): only the last value came in: they use MYTAX and STOCKHISTORY, which aren't functions here/);
  assert.match(left, /The formula on “Sheet1” \(G1\): only the last value came in: it uses something that isn't here, like another file/);
});

test("a download from Google Sheets: its own formulas come in when they give the same here, else their values", () => {
  const m = file({
    A1: "Ann 12 km", A2: "Bob 8 km", A3: 5, A4: 6,
    B1: google("ARRAYFORMULA(A3:A4*2)", 10), B2: filled(12), C1: google("REGEXEXTRACT(A1,\"(\\d+) km\")", "12"), D1: google("IMPORTRANGE(\"abc\",\"Sheet1!A1\")", 77), E1: google("ISBETWEENZ(A3,1,9)", true),
    F1: google("COUNTUNIQUE(A1:A4)", 9), G1: google("SORT(A3:A4,1,FALSE)", 6), G2: filled(5), H1: ["SUM(B1:B2)", 22], I1: google("REGEXMATCH(A1,\"Ann\")", true), J1: google("SPLIT(A2,\" \")", "Bob"), K1: filled(8), L1: filled("km"), M1: google("UNIQUE(A3:A3)", 5), M2: filled(6),
  }), c = cellsOf(m), sid = m.book.sheets[0].id;
  assert.equal(c.B1.f, "=ARRAYFORMULA(A3:A4*2)"); assert.equal(c.B2, undefined); assert.equal(shown(m, "B2", sid), 12); assert.equal(shown(m, "H1", sid), 22);
  assert.equal(c.C1.f, "=REGEXEXTRACT(A1,\"(\\d+) km\",2)"); assert.equal(shown(m, "C1", sid), "12");
  assert.deepEqual([c.D1, c.E1, c.F1], [{ v: 77 }, { v: true }, { v: 9 }]);
  assert.equal(c.G1.f, "=SORT(A3:A4,1,FALSE)"); assert.equal(shown(m, "G2", sid), 5);
  assert.equal(c.I1.f, "=REGEXMATCH(A1,\"Ann\")"); assert.equal(c.J1.f, "=SPLIT(A2,\" \")"); assert.deepEqual([c.K1, c.L1], [undefined, undefined]);
  assert.deepEqual([c.M1, c.M2], [{ v: 5 }, { v: 6 }], "it filled more there than here");
  const left = m.left.map((x) => `${x.what}: ${x.why}`).join("\n");
  assert.match(left, /The 2 formulas on “Sheet1” \(D1:E1\): only the last value came in: they use IMPORTRANGE and ISBETWEENZ, which aren't functions here/);
  assert.match(left, /The 2 formulas from Google Sheets on “Sheet1” \(F1, M1\): only the last value came in: here they give another one/);
  assert.doesNotMatch(JSON.stringify(c), /DUMMY|COMPUTED/);
});

// ---------- formulas as people type them elsewhere: ; between arguments, a decimal comma, Excel's marks on newer functions

test("; between arguments and a decimal comma are kept as , and .", () => {
  const nl = (f) => ownForm(f, ","), en = (f) => ownForm(f, ".");
  for (const [f, want] of [
    ["=ALS(A1>1,5;2,25;\"a;b,1,5\")", "=ALS(A1>1.5,2.25,\"a;b,1,5\")"], ["=A1*1,5", "=A1*1.5"], ["=(A1+1,5)*2,25%", "=(A1+1.5)*2.25%"], ["=1,5+SUM(A1:A3)*0,21", "=1.5+SUM(A1:A3)*0.21"], ["=ROUND(A1*1,21;2)", "=ROUND(A1*1.21,2)"],
    ["=SUM('Q1; 2,5'!A1;B2)", "=SUM('Q1; 2,5'!A1,B2)"], ["=VLOOKUP(A1;{1\\2,5;3\\4};2;0)", "=VLOOKUP(A1,{1,2.5;3,4},2,0)"], ["=IF(A1;,5;2)", "=IF(A1,.5,2)"], ["=SUM(A1;;3)", "=SUM(A1,,3)"], ["=ROUND(1234,567;2)", "=ROUND(1234.567,2)"],
    // ours already, or one that may be either: as it is
    ["=ROUND(1,5)", "=ROUND(1,5)"], ["=SUM(A1,1.5)", "=SUM(A1,1.5)"], ["={1,2;3,4}", "={1,2;3,4}"], ["=SUM({1,2;3,4})", "=SUM({1,2;3,4})"], ["=SUM((A1,B2))", "=SUM((A1,B2))"], ["=A1&\"1,5\"", "=A1&\"1,5\""], ["=IF(A1,(1,5),2)", "=IF(A1,(1,5),2)"],
  ]) { assert.equal(nl(f), want, f); assert.equal(nl(want), want, `${want} again`); }
  // a book in English: a ; says as much there, a comma alone doesn't
  for (const [f, want] of [["=IF(A1>1,5;2;3)", "=IF(A1>1.5,2,3)"], ["=SUM(A1;B1)", "=SUM(A1,B1)"], ["=A1*1,5", "=A1*1,5"], ["=VLOOKUP(A1;{1,2;3,4};2;0)", "=VLOOKUP(A1,{1,2;3,4},2,0)"], ["={1;2}", "={1;2}"]]) assert.equal(en(f), want, f);
  for (const [f, want] of [["=_xlfn.XLOOKUP(\"_xlfn.\",A:A,B:B)", "=XLOOKUP(\"_xlfn.\",A:A,B:B)"], ["=_xlfn._xlws.SORT(A1:A3)", "=SORT(A1:A3)"], ["=_xlfn.LET(_xlpm.x,1,_xlpm.x)", "=LET(x,1,x)"]]) assert.equal(en(f), want, f);
});

test("typed or written by an agent in a Dutch sheet: the right figure, kept in the form older versions read", () => {
  const m = book([[10, 2]], [{ op: "book.update", locale: "nl-NL" }]);
  applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["=A1*1,5", "=SUM(A1;B1)", { f: "=IF(A1>9,5;1,25;0)" }, "=ROUND(A1/3;2)", "=_xlfn.XLOOKUP(10;A1:A1;B1:B1)"]] }]);
  assert.deepEqual(["A2", "B2", "C2", "D2", "E2"].map((a) => m.sheets.s1.cells[a].f), ["=A1*1.5", "=SUM(A1,B1)", "=IF(A1>9.5,1.25,0)", "=ROUND(A1/3,2)", "=XLOOKUP(10,A1:A1,B1:B1)"]);
  assert.deepEqual(["A2", "B2", "C2", "D2", "E2"].map((a) => shown(m, a)), [15, 12, 1.25, 3.33, 2]);
  applySheetOps(m, [{ op: "name.set", name: "Btw", ref: "=ROUND(A1*0,21;2)" }, { op: "cf.add", range: "A1:B2", rule: { kind: "formula", value: "=AND(A1>1,5;A1<11)", fill: "#ffcccc" } }]);
  assert.equal(m.book.names.Btw, "=ROUND(Sheet1!A1*0.21,2)"); assert.equal(m.sheets.s1.cf[0].rule.value, "=AND(A1>1.5,A1<11)");
});

test("a decimal comma in a function that adds up or takes one number: =SUM(A1*1,21) in a Dutch sheet is a price with its tax, not the price and 21", () => {
  const nl = (f) => ownForm(f, ",", { typed: true });
  for (const [f, want] of [
    ["=SUM(A1*1,21)", "=SUM(A1*1.21)"], ["=SUM(A1/1,21)", "=SUM(A1/1.21)"], ["=SUM(A1:A3)*1,21-SUM(B1* 0,5)", "=SUM(A1:A3)*1.21-SUM(B1* 0.5)"], ["=SUM(A1*(1+0,21))", "=SUM(A1*(1+0.21))"], ["=SUMPRODUCT(A1:A3*B1:B3*1,21)", "=SUMPRODUCT(A1:A3*B1:B3*1.21)"],
    ["=ABS(A1*-1,21)", "=ABS(A1*-1.21)"], ["=INT(2,5)", "=INT(2.5)"], ["=sqrt(A1*2,25)", "=sqrt(A1*2.25)"], ["=ABS(SUM(A1*1,21))", "=ABS(SUM(A1*1.21))"],
    // may be either, or commas between arguments elsewhere in it, or a point in a number: as they are
    ...["=SUM(1,5)", "=SUM(A1,5)", "=SUM(A1:A3,10)", "=MAX(A1-100,0)", "=MIN(A1*2,50)", "=ROUND(A1/12,2)", "=IF(A1>5,SUM(A1*12,500),0)", "=SUM(A1*12,500)+SUM(B1,B2)", "=SUM(A1*12,500)*1.5", "=SUM(A1*1, 21)", "=SUM(A1*2,10,3)", "=SUM({1,2}*3)"].map((x) => [x, x]),
  ]) { assert.equal(nl(f), want, f); assert.equal(nl(want), want, `${want} again`); }
  assert.equal(nl("=SUM(A1*2;5)"), "=SUM(A1*2, 5)"); assert.equal(nl("=SUM(A1*2, 5)"), "=SUM(A1*2, 5)", "two arguments stay two when it is saved again");
  assert.equal(ownForm("=SUM(A1*1,21)", "."), "=SUM(A1*1,21)", "an English sheet");
  const m = book([[250]], [{ op: "book.update", locale: "nl-NL" }]);
  applySheetOps(m, [{ op: "cells.set", at: "B1", values: [["=SUM(A1*1,21)", "=ABS(A1*-1,21)", "=INT(A1*0,21)"].map(nl)] }]);
  assert.deepEqual(["B1", "C1", "D1"].map((a) => shown(m, a)), [302.5, 302.5, 52]);
});

// ---------- Excel's A1:.A100, and a table's columns by their name

table("A1:.A100 is the range up to its last filled cell, as in Excel", GRID, [
  ["=SUM(C2:.C100)", 300], ["=ROWS(A2:.A100)", 4], ["=ROWS(A:.A)", 5], ["=COUNTA(A.:.A)", 5], ["=COLUMNS(A1:.Z1)", 4], ["=A2:.A100", [["Ann"], ["Bob"], ["Cas"], ["Dee"]]], ["=ROWS(A1:A100)", 100], ["=ROWS(Sheet1!A2:.A)", 4], ["=SUM(C1:C2)*.5", 50],
]);

test("A1:.A100 moves, shifts and goes to Excel and back as a range does", () => {
  assert.equal(moveFormula("=SUM(A1:.A$100)", 1, 1), "=SUM(B2:.B$100)");
  assert.equal(shiftFormula("=SUM(A2:.A100)+ROWS(B.:.B)", { sheet: "Sheet1", here: "Sheet1", axis: "rows", at: 0, count: 2 }), "=SUM(A4:.A102)+ROWS(B.:.B)");
  for (const [f, want] of [["=SUM(A1:.A100)", "SUM(_xlfn._TRO_TRAILING(A1:A100))"], ["=ROWS(Sheet1!A.:A)", "ROWS(_xlfn._TRO_LEADING(Sheet1!A:A))"], ["=ROWS(A1.:.C9)", "ROWS(_xlfn._TRO_ALL(A1:C9))"]]) { assert.equal(fileFormula(f), want); assert.equal(openFormula(want), f); }
  assert.equal(shown(file({ A1: 1, A2: 2, B1: ["SUM(_xlfn._TRO_TRAILING(A1:A100))", 3] }), "B1"), 3);
});

test("=SUM(Costs[Amount]) and =[@Price]*[@Qty] typed are the table's cells", () => {
  const m = book([["What", "Price", "Qty", "Sum"], ["Tea", 2, 3, null], ["Jam", 4, 5, null], ["Total", null, 8, null]], [{ op: "table.add", range: "A1:D4", name: "Costs", id: "t1" }, { op: "sheet.add", id: "s2", name: "Next one" }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "D2", values: [["=[@Price]*[@Qty]"], ["=Costs[@Price]*Costs[[#This Row],[Qty]]"]] }, { op: "cells.set", sheet: "s1", at: "F1", values: [["=SUM(costs[Price])"], ["=SUMIFS(Costs[Qty],Costs[What],\"Jam\")"], ["=COUNTA(Costs[#Headers])"], ["=SUM(Costs[[Price]:[Qty]])"], ["=SUM(Costs[Colour])"]] }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUM(Costs[Qty])"]] }]);
  const c = m.sheets.s1.cells;
  assert.deepEqual([c.D2.f, c.D3.f], ["=$B2*$C2", "=$B3*$C3"], "so it copies down"); assert.equal(c.F1.f, "=SUM($B$2:$B$3)", "without the row of totals");
  assert.deepEqual(["D2", "D3", "F1", "F2", "F3", "F4"].map((a) => shown(m, a)), [6, 20, 6, 5, 4, 14]);
  assert.equal(c.F5.f, "=SUM(Costs[Colour])", "no such column: as typed"); assert.equal(m.sheets.s2.cells.A1.f, "=SUM(Sheet1!$C$2:$C$3)");
  assert.equal(moveFormula("=LAMBDA(a,[b],a)(1)", 1, 1), "=LAMBDA(a,[b],a)(1)");
});
