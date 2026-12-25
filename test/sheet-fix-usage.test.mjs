// Formulas as people know them from Google Sheets and Excel: A2:A, FILTER with more conditions, SORT with TRUE and FALSE,
// arrays put together from ranges, functions by the names other spreadsheets have, and what an Excel or Google Sheets
// file with such formulas in it comes in as.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { moveFormula, shiftFormula, shiftFormulaRun, parseAddr } from "../viewer/sheet-formula.js";
import { fileFormula } from "../lib/xlsx-formulas.mjs";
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
