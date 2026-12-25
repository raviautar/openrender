// LET, LAMBDA and the functions that take one, cells found while working out (OFFSET, INDIRECT, A1#), logic and
// information; and that no formula can hang the page. [docs] marks the examples of Microsoft's own pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { table, NOW } from "./sheet-fn.mjs";

const DATA = [["Name", "Qty", "Price"], ["Apple", 3, 0.5], ["Pear", 5, 0.75], ["Fig", 2, 2], ["Kiwi", null, 1.25], ["Apple", 4, "=1/0"]];

table("LET and LAMBDA", DATA, [
  ["=LET(x,5,SUM(x,1))", 6],                                     // [docs]
  ["=LET(x,5,y,x*2,x+y)", 15],
  ["=LET(x,1,x,x+1,x)", 2],
  ["=LET(größe,2,größe*3)", 6],
  ["=LET(x,5)", "#VALUE!"],
  ["=LET(A1,5,A1)", "#NAME?"],
  ["=LAMBDA(a,b,SQRT(a^2+b^2))(3,4)", 5],                        // [docs]
  ["=LAMBDA(x,x)(1,2)", "#VALUE!"],
  ["=LAMBDA(x,y,x)(1)", "#VALUE!"],
  ["=LAMBDA(x,x*2)", "#CALC!"],                                  // [docs]: a LAMBDA in a cell without a call
  ["=LAMBDA(x,x,x)(1,2)", "#VALUE!"],
  ["=LAMBDA(x,[y],IF(ISOMITTED(y),\"no y\",x+y))(1)", "no y"],
  ["=LAMBDA(x,[y],IF(ISOMITTED(y),\"no y\",x+y))(1,2)", 3],
  ["=LET(add,LAMBDA(a,LAMBDA(b,a+b)),add(2)(3))", 5],
  ["=LET(f,LAMBDA(s,n,IF(n<2,1,n*s(s,n-1))),f(f,10))", 3628800],
  ["=LET(SUM,LAMBDA(x,x*100),SUM(2))", 200],
  ["=LAMBDA(x,x+1)(1/0)", "#DIV/0!"],
]);

table("MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY", DATA, [
  ["=MAP(B2:B4,LAMBDA(a,IF(a>2,a*a,a)))", [[9], [25], [2]]],     // [docs], with other numbers
  ["=MAP(B2:B4,C2:C4,LAMBDA(q,p,q*p))", [[1.5], [3.75], [4]]],
  ["=MAP({1,2;3,4},LAMBDA(a,a*10))", [[10, 20], [30, 40]]],
  ["=MAP({1,2},LAMBDA(a,{1,2}))", [["#CALC!", "#CALC!"]]],
  ["=MAP({1,2,3},{1,2},LAMBDA(a,b,a+b))", [[2, 4, "#N/A"]]],
  ["=MAP(A1,5)", "#VALUE!"],
  ["=REDUCE(0,B2:B5,LAMBDA(a,b,a+b))", 10],
  ["=REDUCE(,{2,3,4},LAMBDA(a,b,a*b))", 24],
  ["=REDUCE({2,3,4},LAMBDA(a,b,a*b))", 24],
  ["=REDUCE(0,{1,2,3},LAMBDA(a,b,a+b^2))", 14],                  // [docs]
  ["=SCAN(1,{1,2,3;4,5,6},LAMBDA(a,b,a*b))", [[1, 2, 6], [24, 120, 720]]],   // [docs]
  ["=SCAN(\"\",{\"a\",\"b\",\"c\";\"d\",\"e\",\"f\"},LAMBDA(a,b,a&b))", [["a", "ab", "abc"], ["abcd", "abcde", "abcdef"]]],   // [docs]
  ["=BYROW(B2:C4,LAMBDA(r,MAX(r)))", [[3], [5], [2]]],
  ["=BYROW(B2:C4,SUM)", [[3.5], [5.75], [4]]],
  ["=BYROW(B2:C3,LAMBDA(r,r))", [["#CALC!"], ["#CALC!"]]],
  ["=BYCOL(B2:C4,LAMBDA(c,SUM(c)))", [[10, 3.25]]],
  ["=BYCOL({1,2;3,4},LAMBDA(c,ROWS(c)))", [[2, 2]]],
  ["=MAKEARRAY(2,3,LAMBDA(r,c,r*c))", [[1, 2, 3], [2, 4, 6]]],   // [docs]
  ["=MAKEARRAY(0,3,LAMBDA(r,c,r*c))", "#VALUE!"],
]);

table("GROUPBY and PIVOTBY", DATA, [
  ["=GROUPBY(A2:A5,B2:B5,SUM)", [["Apple", 3], ["Fig", 2], ["Kiwi", 0], ["Pear", 5], ["Total", 10]]],
  ["=GROUPBY(A1:A6,B1:B6,SUM,3,0,-2)", [["Name", "Qty"], ["Apple", 7], ["Pear", 5], ["Fig", 2], ["Kiwi", 0]]],
  ["=GROUPBY(A2:A6,B2:B6,LAMBDA(x,COUNT(x)),0,0)", [["Apple", 2], ["Fig", 1], ["Kiwi", 0], ["Pear", 1]]],
  ["=GROUPBY({\"a\",\"x\";\"a\",\"y\";\"b\",\"x\"},{1;2;4},SUM,0,2)", [["a", "x", 1], ["a", "y", 2], ["a", "", 3], ["b", "x", 4], ["b", "", 4], ["Grand Total", "", 7]]],
  ["=GROUPBY(A2:A5,B2:B5,SUM,0,0,,B2:B5>2)", [["Apple", 3], ["Pear", 5]]],
  ["=PIVOTBY({\"a\";\"b\";\"a\"},{2025;2025;2026},{1;2;4},SUM)", [["", 2025, 2026, "Total"], ["a", 1, 4, 5], ["b", 2, "", 2], ["Total", 3, 4, 7]]],
]);

// region, product and amount: East Pen 10, West Ink 20, East Ink 30, West Pen 100
const SALES = [["East", "Pen", 10], ["West", "Ink", 20], ["East", "Ink", 30], ["West", "Pen", 100]];
const PLAIN = [["East", "Ink", 30], ["East", "Pen", 10], ["East", "", 40], ["West", "Ink", 20], ["West", "Pen", 100], ["West", "", 120], ["Grand Total", "", 160]];
const BIGGEST = [["West", "Pen", 100], ["West", "Ink", 20], ["West", "", 120], ["East", "Ink", 30], ["East", "Pen", 10], ["East", "", 40], ["Grand Total", "", 160]];
table("GROUPBY and PIVOTBY keep a group together, with one subtotal", SALES, [
  ["=GROUPBY(A1:B4,C1:C4,SUM)", PLAIN],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,2,-3)", BIGGEST],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,2,3)", [["East", "Pen", 10], ["East", "Ink", 30], ["East", "", 40], ["West", "Ink", 20], ["West", "Pen", 100], ["West", "", 120], ["Grand Total", "", 160]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,2,-2)", [["East", "Pen", 10], ["East", "Ink", 30], ["East", "", 40], ["West", "Pen", 100], ["West", "Ink", 20], ["West", "", 120], ["Grand Total", "", 160]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,-2,-1)", [["Grand Total", "", 160], ["West", "", 120], ["West", "Ink", 20], ["West", "Pen", 100], ["East", "", 40], ["East", "Ink", 30], ["East", "Pen", 10]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,1)", [["East", "Ink", 30], ["East", "Pen", 10], ["West", "Ink", 20], ["West", "Pen", 100], ["Total", "", 160]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,0,-3)", [["West", "Pen", 100], ["West", "Ink", 20], ["East", "Ink", 30], ["East", "Pen", 10]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,0,-3,,1)", [["West", "Pen", 100], ["East", "Ink", 30], ["West", "Ink", 20], ["East", "Pen", 10]]],
  ["=GROUPBY(A1:B4,C1:C4,SUM,0,2,-3,,1)", "#VALUE!"],
  ['=GROUPBY({"a","x",1;"a","x",2;"a","y",1;"b","x",1},{1;2;4;8},SUM,0,3)', [["a", "x", 1, 1], ["a", "x", 2, 2], ["a", "x", "", 3], ["a", "y", 1, 4], ["a", "y", "", 4], ["a", "", "", 7], ["b", "x", 1, 8], ["b", "x", "", 8], ["b", "", "", 8], ["Grand Total", "", "", 15]]],
  ['=PIVOTBY(A1:B4,{"q";"q";"r";"r"},C1:C4,SUM)', [["", "", "q", "r", "Total"], ["East", "Ink", "", 30, 30], ["East", "Pen", 10, "", 10], ["East", "", 10, 30, 40], ["West", "Ink", 20, "", 20], ["West", "Pen", "", 100, 100], ["West", "", 20, 100, 120], ["Grand Total", "", 30, 130, 160]]],
  ["=PIVOTBY({1;1;1;1},A1:B4,C1:C4,SUM,0,0)", [["", "East", "East", "East", "West", "West", "West", "Grand Total"], ["", "Ink", "Pen", "", "Ink", "Pen", "", ""], [1, 30, 10, 40, 20, 100, 120, 160]]],
  ["=PIVOTBY(A1:A4,B1:B4,C1:C4,SUM,0,1,-2,0)", [["", "Ink", "Pen"], ["West", 20, 100], ["East", 30, 10], ["Total", 50, 110]]],
]);

table("cells found while working out", DATA, [
  ["=OFFSET(A1,1,1)", 3],
  ["=SUM(OFFSET(B1,1,0,3,1))", 10],
  ["=SUM(OFFSET(B5,-1,0,-3,1))", 10],
  ["=OFFSET(A1,-1,0)", "#REF!"],
  ["=OFFSET(A1,1,1,0,1)", "#REF!"],
  ["=OFFSET(5,1,1)", "#VALUE!"],
  ["=INDIRECT(\"B\"&2)", 3],
  ["=SUM(INDIRECT(\"B2:B4\"))", 10],
  ["=INDIRECT(\"Sheet1!B3\")", 5],
  ["=INDIRECT(\"Gone!B3\")", "#REF!"],
  ["=INDIRECT(\"hello there\")", "#REF!"],
  ["=INDIRECT(\"R3C2\",FALSE)", 5],
  ["=SUM(ARRAYFORMULA(B2:B4*2))", 20],                         // (3 + 5 + 2) × 2
  ["=SPARKLINE(B2:B4)", "▃█▁"],                                  // 3, 5, 2 between 2 and 5
  ["=SPARKLINE(B3,{\"charttype\",\"bar\";\"max\",10})", "█████░░░░░"],
  ["=SUM(B2:INDEX(B:B,4))", 10],
  ["=SUM(INDEX(B:B,2):INDEX(B:B,4))", 10],
  ["=SUM((B2,C2:C4))", 6.25],
  ["=SUM(B1:B3 A2:C2)", 3],
  ["=A1:A2 C3:C4", "#NULL!"],
  ["=ISREF(A1)", true], ["=ISREF(\"A1\")", false],
  ["=SHEET()", 1], ["=SHEET(\"nope\")", "#N/A"], ["=SHEETS()", 1],
  ["=FORMULATEXT(C6)", "=1/0"], ["=FORMULATEXT(A1)", "#N/A"],
  ["=ISFORMULA(C6)", true], ["=ISFORMULA(A1)", false],
  ["=CELL(\"address\",B3)", "$B$3"], ["=CELL(\"row\",B3)", 3], ["=CELL(\"col\",B3)", 2], ["=CELL(\"contents\",B3)", 5], ["=CELL(\"type\",A1)", "l"], ["=CELL(\"type\",B5)", "b"],
  ["=INFO(\"numfile\")", 1], ["=INFO(\"nope\")", "#VALUE!"],
]);

table("logic and information", DATA, [
  ["=SWITCH(2,1,\"Sunday\",2,\"Monday\",3,\"Tuesday\",\"No match\")", "Monday"],   // [docs]
  ["=SWITCH(99,1,\"Sunday\",2,\"Monday\",3,\"Tuesday\")", "#N/A"],                // [docs]
  ["=SWITCH(99,1,\"Sunday\",2,\"Monday\",3,\"Tuesday\",\"No match\")", "No match"],  // [docs]
  ["=SWITCH(\"A\",\"a\",1,1/0,2)", 1],
  ["=SWITCH({1,2},1,\"x\",\"y\")", [["x", "y"]]],
  ["=IF(FALSE,1/0,\"ok\")", "ok"], ["=IFERROR(1/0,\"bad\")", "bad"], ["=IFS(FALSE,1,TRUE,2)", 2], ["=IFS(FALSE,1)", "#N/A"],
  ["=CHOOSE({1,2},\"a\",\"b\")", [["a", "b"]]],
  ["=ISERR(NA())", false], ["=ISERR(1/0)", true], ["=ISLOGICAL(TRUE)", true], ["=ISLOGICAL(\"TRUE\")", false],
  ["=ISNONTEXT(A1)", false], ["=ISNONTEXT(B5)", true],
  ["=ISEVEN(-1)", false], ["=ISEVEN(2.5)", true], ["=ISEVEN(5)", false], ["=ISEVEN(0)", true],   // [docs]
  ["=ISODD(-1)", true], ["=ISODD(2.5)", false], ["=ISODD(5)", true], ["=ISODD(\"x\")", "#VALUE!"],      // [docs]
  ["=N(7)", 7], ["=N(\"7\")", 0], ["=N(TRUE)", 1], ["=N(NA())", "#N/A"],       // [docs]
  ["=TYPE(1)", 1], ["=TYPE(\"Mr. \"&\"Smith\")", 2], ["=TYPE(TRUE)", 4], ["=TYPE(1/0)", 16], ["=TYPE({1,2;3,4})", 64], ["=TYPE(LAMBDA(x,x))", 128],   // [docs]
  ["=ERROR.TYPE(1/0)", 2], ["=ERROR.TYPE(NA())", 7], ["=ERROR.TYPE(5)", "#N/A"],
  ["=ISDATE(\"12/10/2026\")", true], ["=ISDATE(\"hello\")", false],
  ["=NOSUCH(1)", "#NAME?"], ["=COT()", "#VALUE!"], ["=COT(1,2)", "#VALUE!"],
]);

// ---------- in a sheet that changes

function live(values, steps) {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", at: "A1", values }]);
  const engine = createEngine(model, { now: () => NOW, steps });
  return {
    model, engine,
    at: (a) => { const p = parseAddr(a), v = engine.value("s1", p.r, p.c); return v?.error ?? v; },
    set(a, v) { const { changed } = applySheetOps(model, [{ op: "cells.set", at: a, values: [[v]] }], { engine }); if (changed.structure.size) engine.rebuild(); else for (const [sid, set] of changed.cells) engine.touch(sid, [...set]); },
  };
}

test("a cell that INDIRECT or OFFSET leads to is followed: when it changes, and when they lead elsewhere", () => {
  const s = live([["B1", 1, "=INDIRECT(A1)", "=C1*10", "=SUM(OFFSET(B1,0,0,A3,1))"], ["", 2], [2, 3]]);
  assert.deepEqual([s.at("C1"), s.at("D1"), s.at("E1")], [1, 10, 3]);
  s.set("B1", 7);
  assert.deepEqual([s.at("C1"), s.at("D1"), s.at("E1")], [7, 70, 9]);
  s.set("A1", "B3");
  assert.equal(s.at("D1"), 30);
  s.set("B1", 100);
  assert.equal(s.at("C1"), 3);
  s.set("B3", 4);
  assert.deepEqual([s.at("C1"), s.at("D1"), s.at("E1")], [4, 40, 102]);
  s.set("A3", 3);
  assert.equal(s.at("E1"), 106);
});

test("a chain of INDIRECTs to cells worked out later comes out right the first time", () => {
  const n = 300, s = live(Array.from({ length: n }, (_, i) => [i === n - 1 ? "=2+3" : `=INDIRECT("A"&${i + 2})+1`]));
  assert.equal(s.at("A1"), 5 + n - 1);
  s.set(`A${n}`, 0);
  assert.equal(s.at("A1"), n - 1);
});

test("a loop through INDIRECT is #CYCLE!, and is over when its text leads elsewhere", () => {
  const s = live([["B1", "=INDIRECT(A1)", 5], [null, "=B1+1"]]);
  assert.deepEqual([s.at("B1"), s.at("B2")], ["#CYCLE!", "#CYCLE!"]);
  s.set("A1", "C1");
  assert.deepEqual([s.at("B1"), s.at("B2")], [5, 6]);
  s.set("A1", "B2");
  assert.deepEqual([s.at("B1"), s.at("B2")], ["#CYCLE!", "#CYCLE!"]);
  s.set("A1", "C1");
  assert.deepEqual([s.at("B1"), s.at("B2")], [5, 6]);
});

test("a formula may ask where its own cell or column is without being a loop", () => {
  const s = live([[1, "=ROW(B1)"], [2, "=COLUMNS(B:B)"], [3], ["=SUM(A1:OFFSET(A4,-1,0))"], ["=SUM(A1:INDEX(A:A,ROW()-1))"]]);
  assert.deepEqual([s.at("B1"), s.at("B2"), s.at("A4"), s.at("A5")], [1, 1, 6, 12]);
  s.set("A2", 10);
  assert.deepEqual([s.at("A4"), s.at("A5")], [14, 28]);
});

test("A1# is all that A1 spills, also when that grows", () => {
  const s = live([["=SEQUENCE(C1)", "=SUM(A1#)", 3, "=SUM(C1#)"]]);
  assert.deepEqual([s.at("B1"), s.at("D1")], [6, "#REF!"]);
  s.set("C1", 4);
  assert.equal(s.at("B1"), 10);
});

test("a name can stand for a formula, also one that calls itself", () => {
  const s = live([[5, "=FACT2(A1)", "=Twice*2"]]);
  Object.assign(s.model.book.names, { Fact2: "=LAMBDA(n,IF(n<2,1,n*Fact2(n-1)))", Twice: "=Sheet1!$A$1*2", Loop: "=Loop+1" });
  s.engine.rebuild();
  assert.deepEqual([s.at("B1"), s.at("C1")], [120, 20]);
  s.set("A1", 3);
  assert.deepEqual([s.at("B1"), s.at("C1")], [6, 12]);
  s.set("D1", "=Loop");
  assert.equal(s.at("D1"), "#NUM!");
});

test("no formula can hang the page: too many steps is #ERROR!, too deep is #NUM!, and the rest of the sheet still works", () => {
  const slow = "=SUM(MAP(SEQUENCE(1000),LAMBDA(a,SUM(MAP(SEQUENCE(1000),LAMBDA(b,SUM(MAP(SEQUENCE(1000),LAMBDA(c,a+b+c)))))))))";
  const t = Date.now();
  const s = live([[slow, "=LET(f,LAMBDA(s,n,s(s,n+1)),f(f,1))", "=1+1", "=LET(f,LAMBDA(s,n,s(s,n+1)+s(s,n+2)),f(f,1))", "=REPT(\"x\",1E+9)", "=\"" + "a".repeat(100) + "\"", "=IFERROR(" + slow.slice(1) + ",0)"]], 1e7);
  assert.deepEqual([s.at("A1"), s.at("B1"), s.at("C1"), s.at("D1"), s.at("E1"), s.at("G1")], ["#ERROR!", "#NUM!", 2, "#ERROR!", "#VALUE!", "#ERROR!"]);
  assert.ok(Date.now() - t < 15000, `${Date.now() - t} ms`);
  s.set("H1", `=${"(".repeat(20000)}1${")".repeat(20000)}`);
  assert.ok(["#ERROR!", "#NUM!"].includes(s.at("H1")));
});

test("many heavy formulas share one allowance, and a server's time limit still ends it all", () => {
  const heavy = "=SUM(MAP(SEQUENCE(300),LAMBDA(a,SUM(MAP(SEQUENCE(300),LAMBDA(b,SUM(MAP(SEQUENCE(300),LAMBDA(c,a+b+c)))))))))";
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", at: "A1", values: Array.from({ length: 60 }, () => [heavy, "=1+2"]) }]);
  let t = Date.now();
  const e = createEngine(model, { steps: 1e7 });
  const took = Date.now() - t;
  assert.ok(took < 15000, `${took} ms`);
  assert.equal(e.value("s1", 59, 1), 3);
  t = Date.now();
  assert.throws(() => createEngine(model, { until: Date.now() + 200 }), /too long/);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});
