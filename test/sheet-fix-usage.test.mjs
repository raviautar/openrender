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
