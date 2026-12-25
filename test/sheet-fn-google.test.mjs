// The functions Google Sheets has and Excel has not (ISBETWEEN, TO_DATE, COUNTUNIQUEIFS, ADD …), GETPIVOTDATA on a pivot
// table of ours, and what a cell says about a function that can't be here. The figures are those of the help pages, or
// worked out by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { noFunction } from "../viewer/sheet-funcs.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { fileFormula, notOurs } from "../lib/xlsx-formulas.mjs";
import { table } from "./sheet-fn.mjs";

const N = "#N/A", V = "#VALUE!", D = "#DIV/0!", R = "#REF!", U = "#NUM!";
const GRID = [
  ["Name", "Region", "Amount", "Date"],
  ["Ann", "North", 100, 46023],      // 2026-01-01
  ["Bob", "South", 250, 46054],      // 2026-02-01
  ["Cas", "North", -50, 46082],      // 2026-03-01
  ["Dee", "East", 0, 46113],         // 2026-04-01
];

table("ISBETWEEN", GRID, [
  ["=ISBETWEEN(7.9,1.2,12.45)", true], ["=ISBETWEEN(1.2,1.2,12.45,TRUE)", true], ["=ISBETWEEN(1.2,1.2,12.45,FALSE)", false], ["=ISBETWEEN(12.45,1.2,12.45,TRUE,TRUE)", true], ["=ISBETWEEN(12.45,1.2,12.45,TRUE,FALSE)", false], ["=ISBETWEEN(7.9,1.2,12.45,FALSE,FALSE)", true],
  ["=ISBETWEEN(C2:C4,0,100)", [[true], [false], [false]]], ["=SUM(FILTER(C2:C5,ISBETWEEN(D2:D5,DATE(2026,1,15),DATE(2026,3,31))))", 200], ["=ISBETWEEN(\"b\",\"a\",\"c\")", true], ["=ISBETWEEN(1/0,0,1)", D],
  // hours worked out from two times are 8, whatever their last binary digit says, as >= and <= have it
  ["=ISBETWEEN((TIME(13,0,0)-TIME(5,0,0))*24,8,9)", true], ["=ISBETWEEN((TIME(13,0,0)-TIME(5,0,0))*24,8,9,FALSE)", false], ["=ISBETWEEN(0.1+0.2,0,0.3)", true], ["=ISBETWEEN(0.1+0.2,0,0.3,TRUE,FALSE)", false], ["=ISBETWEEN(A9,0,1)", true], ["=ISBETWEEN(5,\"a\",\"c\")", false],
]);
table("TO_DATE, TO_PERCENT, TO_DOLLARS and TO_PURE_NUMBER keep the value", GRID, [
  ["=TO_DATE(46023)", 46023], ["=TO_DATE(\"soon\")", "soon"], ["=YEAR(TO_DATE(46023))", 2026], ["=TO_DATE(1655906710/86400+25569)", 44734.5869212963], ["=TO_DATE(C2:C3)", [[100], [250]]], ["=TO_DATE(1/0)", D],
  ["=TO_PERCENT(0.40826)", 0.40826], ["=TO_DOLLARS(40826.43)", 40826.43], ["=TO_PURE_NUMBER(50%)", 0.5], ["=TO_PURE_NUMBER(\"x\")", "x"],
]);
table("TO_TEXT", [[{ v: 46023, fmt: "yyyy-mm-dd" }, { v: 0.5, fmt: "0%" }, { v: 1234.5, fmt: "$#,##0.00" }, 24, "abc", null, true]], [
  ["=TO_TEXT(24)", "24"], ["=TO_TEXT(A1)", "2026-01-01"], ["=TO_TEXT(B1)", "50%"], ["=TO_TEXT(C1)", "$1,234.50"], ["=TO_TEXT(D1)&\"x\"", "24x"], ["=ISTEXT(TO_TEXT(D1))", true], ["=TO_TEXT(E1)", "abc"], ["=TO_TEXT(F1)", ""], ["=TO_TEXT(G1)", "TRUE"], ["=TO_TEXT(A1:C1)", [["2026-01-01", "50%", "$1,234.50"]]], ["=TO_TEXT(NA())", N],
]);
table("EPOCHTODATE", GRID, [
  ["=EPOCHTODATE(1655906710)", 44734.5869212963], ["=EPOCHTODATE(1655906710,1)", 44734.5869212963], ["=EPOCHTODATE(1655906568893,2)", 44734.5852881134], ["=EPOCHTODATE(1656356678000410,3)", 44739.7948842593], ["=EPOCHTODATE(0,2)", 25569], ["=EPOCHTODATE(1584033897)", 43902.7256597222], ["=EPOCHTODATE(946684800)", 36526],
  ["=TEXT(EPOCHTODATE(1655906710),\"yyyy-mm-dd hh:mm:ss\")", "2022-06-22 14:05:10"], ["=EPOCHTODATE(-1)", U], ["=EPOCHTODATE(1,4)", U], ["=EPOCHTODATE(\"x\")", V],
]);
table("COUNTUNIQUEIFS", [["Customer", "Month", "Paid"], ["Ann", 1, 10], ["Bob", 1, 20], ["ann", 1, 5], ["Cas", 2, 7], ["Ann", 2, 0], [null, 2, 9]], [
  ["=COUNTUNIQUEIFS(A2:A7,B2:B7,1)", 2], ["=COUNTUNIQUEIFS(A2:A7,B2:B7,2)", 2], ["=COUNTUNIQUEIFS(A2:A7,B2:B7,3)", 0], ["=COUNTUNIQUEIFS(A2:A7,B2:B7,1,C2:C7,\">5\")", 2], ["=COUNTUNIQUEIFS(A2:A7,C2:C7,\">=7\")", 3], ["=COUNTUNIQUEIFS(A2:A7,A2:A7,\"A*\")", 1],
  ["=COUNTUNIQUEIFS(C2:C7,B2:B7,\"<>1\")", 3], ["=COUNTUNIQUEIFS(A:A,B:B,1)", 2], ["=COUNTUNIQUEIFS(A2:A7,B2:B5,1)", V],
]);
table("AVERAGE.WEIGHTED and MARGINOFERROR", [[2, 1, 8], [4, 3, 6], [3, "x"], [6]], [
  ["=AVERAGE.WEIGHTED(A1:A2,B1:B2)", 3.5], ["=AVERAGE.WEIGHTED(2,10,4,15)", 3.2], ["=AVERAGE.WEIGHTED(A1:A2,B1:B2,C1,C2)", 6.2], ["=AVERAGE.WEIGHTED(10,1,20,3)", 17.5], ["=AVERAGE.WEIGHTED({95;90;85;88;82},{0.25;0.1;0.15;0.2;0.3})", 87.7], ["=AVERAGE.WEIGHTED({4,8},{0,1})", 8],
  ["=AVERAGE.WEIGHTED(A1:A3,B1:B3)", 3.5], ["=AVERAGE.WEIGHTED(A1:A3,B1:B2)", V], ["=AVERAGE.WEIGHTED(1,-1)", U], ["=AVERAGE.WEIGHTED(1,0)", D],
  ["=ROUND(MARGINOFERROR({8;4;3;6},0.95),3)", 3.528], ["=MARGINOFERROR({8;4;3;6},0.99)", 6.47569, 1e-5], ["=MARGINOFERROR({8;4;3;6},0.9)", 2.60912, 1e-5], ["=MARGINOFERROR(A1,0.95)", D],
]);
table("the operators by name", GRID, [
  ["=ADD(2,3)", 5], ["=MINUS(8,3)", 5], ["=MULTIPLY(6,7)", 42], ["=DIVIDE(4,2)", 2], ["=DIVIDE(1,0)", D], ["=POW(4,0.5)", 2], ["=EQ(2,3)", false], ["=EQ(\"a\",\"A\")", true], ["=NE(2,3)", true], ["=GT(2,1)", true], ["=GTE(2,2)", true], ["=LT(2,1)", false], ["=LTE(2,2)", true],
  ["=UMINUS(-4)", 4], ["=UPLUS(4)", 4], ["=UNARY_PERCENT(93)", 0.93], ["=ADD(\"a\",1)", V], ["=MULTIPLY(C2:C3,2)", [[200], [500]]], ["=MINUS(0.3,ADD(0.1,0.2))", 0], ["=REDUCE(0,C2:C5,ADD)", 300],
]);

const SALES = [["Region", "Product", "Sales", null, "=PIVOT(,\"rows\",A1:A6,\"sum\",C1:C6)", null, null, "=PIVOT(B1:B6,\"rows\",A1:A6,\"sum\",C1:C6)"],
  ["North", "Pens", 10], ["North", "Paper", 20], ["South", "Pens", 5], ["South", "Paper", 7], ["East", "Pens", 1]];
table("GETPIVOTDATA", SALES, [
  ["=GETPIVOTDATA(\"Sales\",E1)", 43], ["=GETPIVOTDATA(\"Sum of Sales\",E1)", 43], ["=GETPIVOTDATA(\"Sales\",E1,\"Region\",\"North\")", 30], ["=GETPIVOTDATA(\"sales\",F3,\"region\",\"south\")", 12], ["=GETPIVOTDATA(\"Sales\",E1,\"Region\",\"West\")", R], ["=GETPIVOTDATA(\"Costs\",E1)", R], ["=GETPIVOTDATA(\"Sales\",A1)", R], ["=GETPIVOTDATA(\"Sales\",E1,\"Colour\",\"Red\")", R],
  ["=GETPIVOTDATA(\"Sales\",H1)", 43], ["=GETPIVOTDATA(\"Sales\",H1,\"Region\",\"North\")", 30], ["=GETPIVOTDATA(\"Sales\",H1,\"Region\",\"North\",\"Product\",\"Pens\")", 10], ["=GETPIVOTDATA(\"Sales\",H1,\"Product\",\"Pens\")", 16], ["=GETPIVOTDATA(\"Sales\",H1,\"Product\",\"Pens\",\"Region\",\"South\")", 5],
]);

const book = (values, more = []) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values }, ...more]); return m; };
const at = (e, a) => { const p = parseAddr(a), v = e.value("s1", p.r, p.c); return v?.error ?? v; };
const text = (e, a) => { const p = parseAddr(a); return e.show("s1", p.r, p.c).text; };

test("GETPIVOTDATA follows its table: more row fields, a year, a figure that changes", () => {
  const day = (v) => ({ v, fmt: "yyyy-mm-dd" }), m = book([["Region", "Product", "Day", "Sales"], ["North", "Pens", day(46023), 10], ["North", "Paper", day(46054), 20], ["South", "Pens", day(46023), 5]], [
    { op: "cells.set", at: "F1", values: [["=PIVOT(,\"rows\",A1:A4,\"rows\",B1:B4,\"sum\",D1:D4,\"average\",D1:D4)"]] }, { op: "cells.set", at: "L1", values: [["=PIVOT(,\"rows\",C1:C4,\"by\",\"month\",\"sum\",D1:D4)"]] },
    { op: "cells.set", at: "A10", values: [["=GETPIVOTDATA(\"Sales\",F1,\"Region\",\"North\")", "=GETPIVOTDATA(\"Average of Sales\",F1,\"Region\",\"North\")", "=GETPIVOTDATA(\"Average of Sales\",F1,\"Region\",\"North\",\"Product\",\"Pens\")", "=GETPIVOTDATA(\"Sales\",L1,\"Day\",DATE(2026,1,1))"]] },
  ]), e = createEngine(m);
  assert.deepEqual(["A10", "B10", "C10", "D10"].map((a) => at(e, a)), [30, R, 10, 15], "an average of two averages isn't one");
  e.follow(applySheetOps(m, [{ op: "cells.set", at: "D2", values: [[100]] }]).changed);
  assert.deepEqual(["A10", "C10", "D10"].map((a) => at(e, a)), [120, 100, 105]);
});

test("how they show: a date, a date with its time, a percentage, money in the sheet's language", () => {
  const m = book([["=TO_DATE(46023)", "=TO_DATE(46023.5)", "=TO_PERCENT(0.408)", "=TO_DOLLARS(40826.4)", "=TO_PURE_NUMBER(F1)", { v: 0.25, fmt: "0%" }, "=ADD(H1,H1)", { v: 5, fmt: "$#,##0.00" }, "=EPOCHTODATE(0)"]]), e = createEngine(m);
  assert.deepEqual(["A1", "B1", "C1", "D1", "E1", "G1", "I1"].map((a) => text(e, a)), ["1/1/2026", "1/1/2026 12:00 PM", "40.80%", "$40,826.40", "0.25", "$10.00", "1/1/1970 12:00 AM"]);
  applySheetOps(m, [{ op: "book.update", locale: "nl-NL" }]);
  assert.equal(text(createEngine(m), "D1"), "€40.826,40");
});

test("they go to Excel as their values", () => {
  for (const f of ["=ISBETWEEN(A1,1,2)", "=TO_DATE(A1)", "=GETPIVOTDATA(\"Sales\",E1)", "=ADD(1,2)", "=COUNTUNIQUEIFS(A:A,B:B,1)"]) assert.equal(fileFormula(f), null, f);
  assert.deepEqual(notOurs("=GETPIVOTDATA(\"Sales\",$H$3)+SUM(A1)"), ["GETPIVOTDATA"], "and an Excel file's keeps its value: its pivot table came in as values");
});

test("a function that isn't here says why, or which one was meant", () => {
  assert.equal(noFunction("importrange"), "IMPORTRANGE isn't here: it reads another Google Sheet. Bring that file in, or copy its cells to a tab here.");
  assert.match(noFunction("GOOGLEFINANCE"), /no live prices\. Ask your agent to fetch them/); assert.match(noFunction("IMAGE"), /a cell here holds no picture\.$/); assert.match(noFunction("IMPORTDATA"), /“Fill from the web or a file”\.$/);
  for (const [typed, meant] of [["VLOKUP", "VLOOKUP"], ["AVG", "AVERAGE"], ["SUMIFF", "SUMIF"], ["CONCATINATE", "CONCATENATE"], ["AVERAG", "AVERAGE"], ["ISNULL", "ISBLANK"], ["COUNTUNIQUEIF", "COUNTUNIQUEIFS"], ["XLOKUP", "XLOOKUP"], ["ALS", "IF"], ["SOM.ALS", "SUMIF"], ["SVERWEIS", "VLOOKUP"]]) assert.match(noFunction(typed), new RegExp(`^There's no function called ${typed.replace(".", "\\.")}\\. Did you mean ${meant}\\?$`), typed);
  assert.equal(noFunction("BLORPTAX"), "There's no function called BLORPTAX.");
});
