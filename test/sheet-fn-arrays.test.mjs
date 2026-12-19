// Lookups and arrays. "docs": the example is on the function's page at support.microsoft.com; a page that shows its
// result only as a picture describes it in words, and the values here follow from those.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";

const NA = "#N/A", VALUE = "#VALUE!", CALC = "#CALC!", NUM = "#NUM!";

table("TAKE, DROP and the rows and columns chosen", [[1, 2, 3], [4, 5, 6], [7, 8, 9], [null, null, "x"]], [
  ["=TAKE(A1:C3,2)", [[1, 2, 3], [4, 5, 6]]], ["=TAKE(A1:C3,,2)", [[1, 2], [4, 5], [7, 8]]], ["=TAKE(A1:C3,-2)", [[4, 5, 6], [7, 8, 9]]], ["=TAKE(A1:C3,2,2)", [[1, 2], [4, 5]]],      // docs
  ["=DROP(A1:C3,2)", [[7, 8, 9]]], ["=DROP(A1:C3,,2)", [[3], [6], [9]]], ["=DROP(A1:C3,-2)", [[1, 2, 3]]], ["=DROP(A1:C3,2,2)", 9],      // docs
  ["=TAKE(A1:C3,0)", CALC], ["=TAKE(A1:C3,9)", [[1, 2, 3], [4, 5, 6], [7, 8, 9]]], ["=DROP(A1:C3,3)", CALC], ["=DROP(A1:C3,0,-3)", CALC], ["=TAKE({1,2,3;4,5,6},-1,-2)", [[5, 6]]], ["=DROP({1,2;3,4},1)", [[3, 4]]], ["=TAKE(A1:C3,\"x\")", VALUE],
  ["=SUM(TAKE(A1:A3,-2))", 11], ["=TAKE(A4:C4,1,-2)", [[null, "x"]]],
  ["=CHOOSEROWS(A1:B3,1,3,1)", [[1, 2], [7, 8], [1, 2]]], ["=CHOOSEROWS(A1:B3,{1,3},1)", [[1, 2], [7, 8], [1, 2]]], ["=CHOOSEROWS(A1:B3,-1,-2)", [[7, 8], [4, 5]]],      // docs, fewer rows
  ["=CHOOSECOLS(A1:C2,1,3,1)", [[1, 3, 1], [4, 6, 4]]], ["=CHOOSECOLS(A1:C2,-1,-2)", [[3, 2], [6, 5]]], ["=CHOOSECOLS(A1:C2,0)", VALUE], ["=CHOOSECOLS(A1:C2,4)", VALUE], ["=CHOOSEROWS(A1:C2,-3)", VALUE],      // docs
  ["=CHOOSEROWS(A:A,2)", 4], ["=ARRAY_CONSTRAIN(A1:C3,2,9)", [[1, 2, 3], [4, 5, 6]]], ["=ARRAY_CONSTRAIN(A1:C3,1,1)", 1],
]);

table("EXPAND and TRIMRANGE", [[1, 2], [3, 4], [null, null], [null, null, 5], [null, "=\"\""]], [
  ["=EXPAND(A1:B2,3,3)", [[1, 2, NA], [3, 4, NA], [NA, NA, NA]]], ["=EXPAND(A1,3,3,\"-\")", [[1, "-", "-"], ["-", "-", "-"], ["-", "-", "-"]]],      // docs
  ["=EXPAND(A1:B2,1,3)", VALUE], ["=EXPAND(A1:B2,,3,0)", [[1, 2, 0], [3, 4, 0]]], ["=EXPAND(1,2000,2000)", NUM], ["=EXPAND(A1:B2,1E+300)", NUM],
  ["=TRIMRANGE(A1:E9)", [[1, 2, null], [3, 4, null], [null, null, null], [null, null, 5], [null, "", null]]], ["=TRIMRANGE(A3:D4)", 5], ["=TRIMRANGE(A3:D4,1,1)", [[5, null]]], ["=TRIMRANGE(A3:D4,2,2)", [[null, null, null], [null, null, 5]]], ["=TRIMRANGE(A3:C3)", CALC], ["=TRIMRANGE(A3:D4,4)", VALUE],
]);

table("stacks", [[1, 2, "A", "B", "X", "Y"], [3, 4, "C", "D"], [5, 6]], [
  ["=VSTACK(A1:B3,C1:D2,E1:F1)", [[1, 2], [3, 4], [5, 6], ["A", "B"], ["C", "D"], ["X", "Y"]]], ["=HSTACK(A1:B3,C1:D2,E1:F1)", [[1, 2, "A", "B", "X", "Y"], [3, 4, "C", "D", NA, NA], [5, 6, NA, NA, NA, NA]]],      // docs
  ["=HSTACK(A1:B1,E2:F2)", [[1, 2, null, null]]], ["=VSTACK(A1:B1,A1:C1)", [[1, 2, NA], [1, 2, "A"]]], ["=VSTACK({1,2},3)", [[1, 2], [3, NA]]], ["=HSTACK(1,2)", [[1, 2]]],
  ["=TRANSPOSE(A1:B3)", [[1, 3, 5], [2, 4, 6]]], ["=TRANSPOSE({1,2,3})", [[1], [2], [3]]], ["=TRANSPOSE(C3:D3)", [[null], [null]]],
]);

table("one row or column", [["Ben", "Peter", "Mary", "Sam"], ["John", "Hillary", "Jenny", "James"], ["Agnes", "Harry", null, null], ["=1/0", 1]], [
  // docs, all of these
  ["=TOCOL(A1:D3)", [["Ben"], ["Peter"], ["Mary"], ["Sam"], ["John"], ["Hillary"], ["Jenny"], ["James"], ["Agnes"], ["Harry"], [null], [null]]],
  ["=TOCOL(A1:D3,1)", [["Ben"], ["Peter"], ["Mary"], ["Sam"], ["John"], ["Hillary"], ["Jenny"], ["James"], ["Agnes"], ["Harry"]]],
  ["=TOROW(A1:D3,1,TRUE)", [["Ben", "John", "Agnes", "Peter", "Hillary", "Harry", "Mary", "Jenny", "Sam", "James"]]],
  ["=TOROW(A4:C4,2)", [[1, null]]], ["=TOROW(A4:C4,3)", 1], ["=TOCOL(C3:D3,1)", CALC], ["=TOCOL(A1:B1,4)", VALUE], ["=FLATTEN(A1:B2,{1;2})", [["Ben"], ["Peter"], ["John"], ["Hillary"], [1], [2]]],
]);

table("wrapped", [["A", "B", "C", "D", "E", "F", "G"]], [
  // docs, all of these
  ["=WRAPROWS(A1:G1,3)", [["A", "B", "C"], ["D", "E", "F"], ["G", NA, NA]]], ["=WRAPROWS(A1:G1,3,\"x\")", [["A", "B", "C"], ["D", "E", "F"], ["G", "x", "x"]]],
  ["=WRAPCOLS(A1:G1,3)", [["A", "D", "G"], ["B", "E", NA], ["C", "F", NA]]], ["=WRAPCOLS(A1:G1,3,\"x\")", [["A", "D", "G"], ["B", "E", "x"], ["C", "F", "x"]]],
  ["=WRAPROWS(A1:G1,0)", NUM], ["=WRAPROWS({1,2;3,4},2)", VALUE], ["=WRAPROWS(A1:B1,9)", [["A", "B"]]], ["=WRAPCOLS(A1:B1,1E+9)", [["A"], ["B"]]],
]);

table("sorting by other ranges", [["Tom", 52, "East"], ["Fred", 65, "West"], ["Amy", 22, "East"], ["Sal", 73, "North"], ["Fritz", 19, "East"], ["Srivan", 39, "West"], [null, null, "x"]], [
  ["=SORTBY(A1:A6,B1:B6)", [["Fritz"], ["Amy"], ["Srivan"], ["Tom"], ["Fred"], ["Sal"]]],                          // docs: names by age
  ["=SORTBY(A1:B6,C1:C6,1,B1:B6,-1)", [["Tom", 52], ["Amy", 22], ["Fritz", 19], ["Sal", 73], ["Fred", 65], ["Srivan", 39]]],      // docs: by region, then age downwards
  ["=SORTBY({1,2,3},{3,1,2})", [[2, 3, 1]]], ["=SORTBY(C5:C7,B5:B7,-1)", [["West"], ["East"], ["x"]]], ["=SORTBY(A1:A6,B1:B5)", VALUE], ["=SORTBY(A1:A6,B1:B6,2)", VALUE],
  ["=SORTN(B1:B6,2)", [[19], [22]]], ["=SORTN({1;1;2;2;3},1,0)", 1], ["=SORTN({1;1;2;2;3},1,1)", [[1], [1]]], ["=SORTN({1;1;2;2;3},2,2)", [[1], [2]]], ["=SORTN({1;1;2;2;3},2,3)", [[1], [1], [2], [2]]], ["=SORTN(A1:C6,9,2,3,TRUE)", [["Tom", 52, "East"], ["Sal", 73, "North"], ["Fred", 65, "West"]]], ["=SORTN(A1:B6,1,0,B1:B6,FALSE)", [["Sal", 73]]],
  ["=COUNTUNIQUE(C1:C6)", 3], ["=COUNTUNIQUE({1,2,2},3,\"3\")", 4], ["=COUNTUNIQUE(A7:B7)", 0], ["=PERCENTOF(B1:B2,B1:B6)", 117 / 270], ["=PERCENTOF(1,0)", "#DIV/0!"],
]);

table("LOOKUP", [[4.14, "red"], [4.19, "orange"], [5.17, "yellow"], [5.77, "green"], [6.39, "blue"], [null, "end"]], [
  ["=LOOKUP(4.19,A1:A5,B1:B5)", "orange"], ["=LOOKUP(5.75,A1:A5,B1:B5)", "yellow"], ["=LOOKUP(7.66,A1:A5,B1:B5)", "blue"], ["=LOOKUP(0,A1:A5,B1:B5)", NA],      // docs
  ["=LOOKUP(\"C\",{\"a\",\"b\",\"c\",\"d\";1,2,3,4})", 3], ["=LOOKUP(\"bump\",{\"a\",1;\"b\",2;\"c\",3})", 2],              // docs, as the page had them
  ["=LOOKUP(5,A1:B5)", "orange"], ["=LOOKUP(6,A1:A5)", 5.77], ["=LOOKUP({4.2,6},A1:A5,B1:B5)", [["orange", "green"]]], ["=LOOKUP(2,1/(A1:A6<>\"\"),B1:B6)", "blue"], ["=LOOKUP(1,A1:A5,A1:B5)", VALUE], ["=LOOKUP(5,A1:A5,{1,2,3,4,5})", 2],
]);

table("XMATCH", [["Apple"], ["Grape"], ["Pear"], ["Banana"], [null], ["Apple"], ["a*b"]], [
  ["=XMATCH(4,{5,4,3,2,1})", 2], ["=XMATCH(4.5,{5,4,3,2,1},1)", 1], ["=XMATCH(\"Gra\",A1:A5,1)", 2],                // docs
  ["=XMATCH(4.5,{5,4,3,2,1},-1)", 2], ["=XMATCH(4.5,{5,4,3,2,1})", NA], ["=XMATCH(\"APPLE\",A1:A7)", 1], ["=XMATCH(\"apple\",A1:A7,0,-1)", 6], ["=XMATCH(\"*an*\",A1:A7,2)", 4], ["=XMATCH(\"?ear\",A1:A7,2)", 3], ["=XMATCH(\"a~*b\",A1:A7,2)", 7], ["=XMATCH(\"*an*\",A1:A7)", NA],
  ["=XMATCH(3,{1,2,3,4},0,2)", 3], ["=XMATCH(2.5,{1,2,3,4},0,2)", NA], ["=XMATCH(2.5,{1,2,3,4},-1,2)", 2], ["=XMATCH(2.5,{1,2,3,4},1,2)", 3], ["=XMATCH(2.5,{4,3,2,1},-1,-2)", 3], ["=XMATCH(2.5,{4,3,2,1},1,-2)", 2], ["=XMATCH(3,{4,3,2,1},0,-2)", 2], ["=XMATCH(9,{1,2,3},1,2)", NA], ["=XMATCH(0,{1,2,3},-1,2)", NA],
  ["=XMATCH({3,1},{1,2,3})", [[3, 1]]], ["=XMATCH(1,{1,2;3,4})", VALUE], ["=XMATCH(1,{1,2},3)", VALUE], ["=XMATCH(1,{1,2},0,0)", VALUE], ["=XMATCH(\"1\",{1,2})", NA], ["=XMATCH(A5,A1:A7)", 5],
]);

table("ADDRESS, AREAS and HYPERLINK", [["see"], [null]], [
  ["=ADDRESS(2,3)", "$C$2"], ["=ADDRESS(77,300)", "$KN$77"], ["=ADDRESS(2,3,2)", "C$2"], ["=ADDRESS(2,3,2,FALSE)", "R2C[3]"], ["=ADDRESS(2,3,1,FALSE,\"[Book1]Sheet1\")", "'[Book1]Sheet1'!R2C3"], ["=ADDRESS(2,3,1,FALSE,\"EXCEL SHEET\")", "'EXCEL SHEET'!R2C3"], ["=ADDRESS(1,1,,,\"Sheet2\")", "Sheet2!$A$1"],      // docs
  ["=ADDRESS(2,3,3)", "$C2"], ["=ADDRESS(2,3,4)", "C2"], ["=ADDRESS(0,1)", VALUE], ["=ADDRESS(1,16385)", VALUE], ["=ADDRESS(1,1,5)", VALUE], ["=ADDRESS({1,2},1,4)", [["A1", "A2"]]],
  ["=AREAS(B2:D4)", 1], ["=AREAS((B2:D4,E5,F6:I9))", 3], ["=AREAS(B2:D4 B2)", 1],                               // docs
  ["=HYPERLINK(\"http://example.microsoft.com/report/budget report.xlsx\",\"Click for report\")", "Click for report"],      // docs
  ["=HYPERLINK(\"https://example.com\")", "https://example.com"], ["=HYPERLINK(\"https://example.com\",A1)", "see"], ["=HYPERLINK(\"x\",12)", 12], ["=HYPERLINK(\"x\",1/0)", "#DIV/0!"],
]);

test("a lookup in a long column, and a pattern full of stars, take no time", () => {
  const e = sheet(Array.from({ length: 20000 }, (_, i) => [i, "a".repeat(200)])), start = Date.now();
  assert.equal(calc(e, "=XMATCH(19999,A:A)"), 20000);
  assert.equal(calc(e, "=LOOKUP(1E+9,A:A)"), 19999);
  assert.equal(calc(e, "=ROWS(SORTBY(A:B,A:A,-1))"), 20000);
  assert.equal(calc(e, "=XMATCH(\"*a*a*a*a*a*a*a*b\",B1:B2000,2)"), "#N/A");
  assert.ok(Date.now() - start < 4000, `${Date.now() - start} ms`);
});
