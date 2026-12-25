// A formula over a tab that isn't there shows #REF!, whatever the function: SUMIFS(Expenses!E:E, ...) in a book whose tab is
// called Sheet1 showed 0, and COUNTA 1, as if they had been worked out. What asks about errors still answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { table } from "./sheet-fn.mjs";

table("a tab that isn't there", [["Office", 5], ["Travel", 7]], [
  ...["SUMIFS(Nope!B:B,Nope!A:A,\"Office\")", "SUMIF(Nope!A:A,\"Office\",Nope!B:B)", "SUMIF(A1:A2,\"Office\",Nope!B1:B2)", "COUNTIFS(Nope!A:A,\"Office\")", "COUNTIF(Nope!A:A,\"Office\")", "AVERAGEIF(Nope!A:A,\"Office\",Nope!B:B)", "AVERAGEIFS(Nope!B:B,Nope!A:A,\"Office\")", "MAXIFS(Nope!B:B,Nope!A:A,\"Office\")",
    "SUM(Nope!B:B)", "COUNT(Nope!B:B)", "COUNTA(Nope!B:B)", "COUNTUNIQUE(Nope!B:B)", "SUM(B1,Nope!B1)", "MAX(Nope!B1:B9)", "VLOOKUP(\"Office\",Nope!A:B,2,FALSE)", "ROWS(Nope!A1:A9)", "SUMIFS(#REF!,#REF!,\"Office\")"].map((f) => [`=${f}`, "#REF!"]),
  ["=IFERROR(SUMIFS(Nope!B:B,Nope!A:A,\"Office\"),\"no such tab\")", "no such tab"],
  ["=ISERROR(Nope!B1)", true],
  ["=ISREF(Nope!B1)", false],
  ["=ISNUMBER(Nope!B1)", false],
  ["=COUNTA(#REF!)", 1],                                         // as Excel counts an error written out
  ["=SUMIFS(B:B,A:A,\"Office\")", 5],
]);
