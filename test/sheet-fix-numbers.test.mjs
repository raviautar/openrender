// Figures that must be the ones Excel gives, where a quick reading of the functions gets another: ranges that are errors,
// whole columns of two tabs, arguments left empty, times that repeat in binary; and that what is kept to be quick gives
// exactly what working it out again gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { table, sheet, calc } from "./sheet-fn.mjs";

const SALES = [["Region", "Amount", "Rep"], ["North", 100, "Ann"], ["South", 250, "Bob"], ["North", -50, "Cas"], ["East", "=1/0", "Dee"]];

table("a range that is itself an error (its tab deleted, its name misspelt) is the answer, not 0", SALES, [
  ["=SUMIF(A2:A5,\"North\",Gone!C:C)", "#REF!"],
  ["=SUMIF(Gone!A:A,\"North\",B2:B5)", "#REF!"],
  ["=SUMIFS(Gone!C:C,A:A,\"North\")", "#REF!"],
  ["=SUMIFS(B:B,Gone!A:A,\"North\")", "#REF!"],
  ["=SUMIFS(B:B,A:A,\"North\",regions,\"x\")", "#NAME?"],
  ["=COUNTIFS(regions,\"North\")", "#NAME?"],
  ["=COUNTIFS(A:A,\"North\",Gone!B:B,\">0\")", "#REF!"],
  ["=AVERAGEIF(Gone!A:A,\"North\",B:B)", "#REF!"],
  ["=AVERAGEIF(A:A,\"North\",amounts)", "#NAME?"],
  ["=AVERAGEIFS(Gone!B:B,A:A,\"North\")", "#REF!"],
  ["=MAXIFS(B:B,Gone!A:A,\"North\")", "#REF!"],
  ["=MINIFS(amounts,A:A,\"North\")", "#NAME?"],
  ["=COUNTBLANK(Gone!A:A)", "#REF!"],
  ["=MATCH(\"North\",Gone!A:A,0)", "#REF!"],
  ["=XMATCH(\"North\",regions)", "#NAME?"],
  ["=VLOOKUP(\"North\",regions,1,FALSE)", "#NAME?"],
  ["=HLOOKUP(\"Region\",regions,1,FALSE)", "#NAME?"],
  ["=LOOKUP(\"North\",regions)", "#NAME?"],
  ["=XLOOKUP(\"North\",Gone!A:A,B:B,\"none\")", "#REF!"],
  ["=XLOOKUP(\"North\",A:A,amounts)", "#NAME?"],
  ["=INDEX(regions,2)", "#NAME?"],
  ["=ROWS(Gone!A1:A3)", "#REF!"],
  ["=COLUMNS(regions)", "#NAME?"],
  ["=IFNA(XLOOKUP(\"North\",Gone!A:A,B:B),\"none\")", "#REF!"],
  // an error that is the condition is one to look for, and one in a cell stops only what adds it
  ["=COUNTIF(B:B,#DIV/0!)", 1],
  ["=COUNTIFS(A:A,\"East\",B:B,#DIV/0!)", 1],
  ["=SUMIFS(B:B,A:A,\"North\")", 50],
  ["=COUNTIFS(A:A,\"North\",B:B,\">0\")", 1],
  ["=SUMIF(A:A,\"East\",B:B)", "#DIV/0!"],
  ["=COUNT(#REF!)", 0],
  ["=COUNTA(#REF!)", 1],
]);

table("OFFSET to several places is a list of references: one result for each", SALES, [
  ["=SUBTOTAL(9,OFFSET(B2,{0;1;2},0))", [[100], [250], [-50]]],
  ["=SUBTOTAL(9,OFFSET(B2,0,0,{1,2,3}))", [[100, 350, 300]]],          // running totals
  ["=SUMPRODUCT(SUBTOTAL(103,OFFSET(A2,ROW(A2:A5)-ROW(A2),0))*(A2:A5=\"North\"))", 2],
  ["=SUM(OFFSET(B2,{0;1},0))", 350],
  ["=N(OFFSET(B2,{0,2},0))", [[100, -50]]],
  ["=OFFSET(A2,{0;1},0)=\"North\"", [[true], [false]]],
  ["=SUMPRODUCT(SUMIF(OFFSET(A2,{0,2},0),\"North\",OFFSET(B2,{0,2},0)))", 50],
  ["=OFFSET(A2,{0,-9},0)", [["North", "#REF!"]]],
  ["=OFFSET(A2,{1},1)", 250],
  ["=OFFSET(A1,1,,2,2)", [["North", 100], ["South", 250]]],
  ["=OFFSET(A1,1,1,0)", "#REF!"],
]);

test("the rows a filter leaves, counted by a condition, follow the filter and a changed cell", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, sid = "s1";
  const rows = Array.from({ length: 6000 }, (_, i) => [i % 2 ? "North" : "South", i % 3 ? "open" : "paid"]);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Region", "State"], ...rows] }, { op: "table.add", range: "A1:B6001", own: true },
    { op: "cells.set", at: "E1", values: [['=SUMPRODUCT(SUBTOTAL(103,OFFSET(A2,ROW(A2:A6001)-ROW(A2),0))*(A2:A6001="North"))', '=SUMPRODUCT((OFFSET(A2,ROW(B2:B6001)-ROW(B2),0)="North")*1)']] }]);
  const e = createEngine(m), both = () => [e.value(sid, 0, 4), e.value(sid, 0, 5)];
  const run = (...ops) => { e.follow(applySheetOps(m, ops).changed); return both(); };
  assert.deepEqual(both(), [3000, 3000]);
  assert.deepEqual(run({ op: "filter.set", col: "B", values: ["paid"] }), [1000, 3000]);
  assert.deepEqual(run({ op: "cells.set", at: "A6001", values: [["South"]] }), [1000, 2999]);
  assert.deepEqual(run({ op: "cells.set", at: "A5999", values: [["South"]] }), [999, 2998]);
});
