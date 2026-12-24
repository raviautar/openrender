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
