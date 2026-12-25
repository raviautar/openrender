// The formula engine: every function, the errors, spills, cycles, and references that follow inserted and deleted
// rows, columns and sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import fs from "node:fs";
import { FUNCS, FUNC_NAMES, argRange } from "../viewer/sheet-funcs.js";
import { addr, parseAddr, moveFormula, shiftFormula, renameSheetIn } from "../viewer/sheet-formula.js";

const NOW = Date.UTC(2026, 11, 10, 12);     // Thursday 10 December 2026, noon
const DATA = [
  ["Name", "Qty", "Price", "Day"],
  ["Apple", 3, 0.5, "Mon"],
  ["Pear", 5, 0.75, "Tue"],
  ["Fig", 2, 2, "Mon"],
  ["Kiwi", 0, 1.25, "Wed"],
];

function book(values = DATA) {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", at: "A1", values }]);
  return model;
}
const engineOf = (model) => createEngine(model, { now: () => NOW });
const at = (e, a, sid = "s1") => { const p = parseAddr(a); const v = e.value(sid, p.r, p.c); return v && v.error ? v.error : v; };
const formulaOf = (m, a, sid = "s1") => m.sheets[sid].cells[a]?.f;

// One formula per function (or more), each with the value it must give over DATA.
const CASES = [
  ["=ABS(-2.5)", 2.5],
  ["=AND(TRUE,1>0)", true],
  ["=AVERAGE(B2:B5)", 2.5],
  ["=AVERAGEIF(D2:D5,\"Mon\",B2:B5)", 2.5],
  ["=CHOOSE(2,\"a\",\"b\",\"c\")", "b"],
  ["=COLUMN(C7)", 3],
  ["=COLUMNS(A1:D1)", 4],
  ["=CONCAT(\"a\",1,\"b\")", "a1b"],
  ["=CONCATENATE(A2,\"-\",A3)", "Apple-Pear"],
  ["=COUNT(A1:C5)", 8],
  ["=COUNTA(A1:A5)", 5],
  ["=COUNTBLANK(A1:A7)", 2],
  ["=COUNTIF(B2:B5,\">2\")", 2],
  ["=COUNTIFS(D2:D5,\"Mon\",B2:B5,\">2\")", 1],
  ["=DATE(2026,2,1)", 46054],
  ["=DATEDIF(DATE(2026,1,1),DATE(2026,12,10),\"d\")", 343],
  ["=DATEDIF(DATE(2026,1,1),DATE(2026,12,10),\"m\")", 11],
  ["=DAY(DATE(2026,3,14))", 14],
  ["=EDATE(DATE(2026,1,31),1)", 46081],
  ["=EOMONTH(DATE(2026,2,10),0)", 46081],
  ["=EXACT(\"a\",\"A\")", false],
  ["=EXP(0)", 1],
  ["=FALSE()", false],
  ["=ROWS(FILTER(A2:A5,B2:B5>2))", 2],
  ["=FIND(\"p\",\"Apple\")", 2],
  ["=HLOOKUP(\"Price\",A1:D5,3,FALSE)", 0.75],
  ["=IF(B2>2,\"big\",\"small\")", "big"],
  ["=IFERROR(1/0,\"x\")", "x"],
  ["=IFNA(NA(),\"none\")", "none"],
  ["=IFS(B3>4,\"five\",TRUE,\"other\")", "five"],
  ["=INDEX(A1:D5,3,1)", "Pear"],
  ["=INT(-2.5)", -3],
  ["=ISBLANK(A9)", true],
  ["=ISERROR(1/0)", true],
  ["=ISNA(NA())", true],
  ["=ISNUMBER(B2)", true],
  ["=ISTEXT(A2)", true],
  ["=LARGE(B2:B5,2)", 3],
  ["=LEFT(\"Spreadsheet\",6)", "Spread"],
  ["=LEN(\"hello\")", 5],
  ["=LN(1)", 0],
  ["=LOG10(1000)", 3],
  ["=LOWER(\"ABC\")", "abc"],
  ["=MATCH(\"Fig\",A1:A5,0)", 4],
  ["=MAX(B2:B5)", 5],
  ["=MEDIAN(B2:B5)", 2.5],
  ["=MID(\"abcdef\",2,3)", "bcd"],
  ["=MIN(C2:C5)", 0.5],
  ["=MOD(-3,2)", 1],
  ["=MONTH(DATE(2026,7,4))", 7],
  ["=NA()", "#N/A"],
  ["=NETWORKDAYS(DATE(2026,12,7),DATE(2026,12,11))", 5],
  ["=NOT(FALSE)", true],
  ["=INT(NOW())=TODAY()", true],
  ["=OR(FALSE,B2>2)", true],
  ["=ROUND(PI(),4)", 3.1416],
  ["=POWER(2,10)", 1024],
  ["=PRODUCT(B2:B4)", 30],
  ["=PROPER(\"hello world\")", "Hello World"],
  ["=REPT(\"ab\",3)", "ababab"],
  ["=RIGHT(\"Spreadsheet\",5)", "sheet"],
  ["=ROUND(2.345,2)", 2.35],
  ["=ROUNDDOWN(2.789,1)", 2.7],
  ["=ROUNDUP(2.712,1)", 2.8],
  ["=ROW(A9)", 9],
  ["=ROWS(A1:A5)", 5],
  ["=SEARCH(\"P\",\"apple\")", 2],
  ["=SUM(SEQUENCE(4))", 10],
  ["=SMALL(B2:B5,1)", 0],
  ["=INDEX(SORT(B2:B5),4)", 5],
  ["=SQRT(16)", 4],
  ["=SUBSTITUTE(\"a-b-c\",\"-\",\"+\")", "a+b+c"],
  ["=SUM(B2:B5)", 10],
  ["=SUMIF(D2:D5,\"Mon\",C2:C5)", 2.5],
  ["=SUMIFS(B2:B5,D2:D5,\"Mon\",C2:C5,\">1\")", 2],
  ["=SUMPRODUCT(B2:B5,C2:C5)", 9.25],
  ["=TEXT(DATE(2026,12,10),\"yyyy-mm-dd\")", "2026-12-10"],
  ["=TEXT(0.5,\"0%\")", "50%"],
  ["=TEXTJOIN(\", \",TRUE,A2:A5)", "Apple, Pear, Fig, Kiwi"],
  ["=TODAY()", 46366],
  ["=TRIM(\"  a   b \")", "a b"],
  ["=TRUE()", true],
  ["=ROWS(UNIQUE(D2:D5))", 3],
  ["=UPPER(\"abc\")", "ABC"],
  ["=VALUE(\"12.5\")", 12.5],
  ["=VLOOKUP(\"Fig\",A2:C5,3,FALSE)", 2],
  ["=WEEKDAY(DATE(2026,12,10))", 5],
  ["=XLOOKUP(\"Kiwi\",A2:A5,C2:C5)", 1.25],
  ["=XLOOKUP(\"Plum\",A2:A5,C2:C5,\"none\")", "none"],
  // money; Excel's own examples are in test/agent-sheets.test.mjs
  ["=ROUND(FV(1%,12,-100),2)", 1268.25],
  ["=ROUND(IPMT(1%,1,12,1000),2)", -10],
  ["=ROUND(IRR({-100,60,60}),4)", 0.1307],
  ["=ROUND(NPER(1%,-100,1000),2)", 10.59],
  ["=ROUND(NPV(10%,110,121),2)", 200],
  ["=ROUND(PMT(1%,12,1000),2)", -88.85],
  ["=ROUND(PPMT(1%,1,12,1000),2)", -78.85],
  ["=ROUND(PV(1%,12,-100),2)", 1125.51],
  ["=ROUND(RATE(1,-110,100),4)", 0.1],
  ["=XOR(TRUE,FALSE)", true],
  ["=YEAR(DATE(2026,1,1))", 2026],
  ["=INDEX(PIVOT(,\"rows\",D1:D5,\"sum\",B1:B5),2,2)", 5],
  ["=INDEX(PIVOT(,\"rows\",D1:D5,\"sum\",B1:B5),5,2)", 10],
];

test("every function gives the right value", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "H1", values: CASES.map(([f]) => [f]) }]);
  const e = engineOf(m);
  CASES.forEach(([f, want], i) => assert.deepEqual(at(e, `H${i + 1}`), want, f));
});

test("every function the engine knows has a case, here or in a sheet-fn test, and its line of help", () => {
  const dir = new URL(".", import.meta.url), texts = [CASES.map(([f]) => f).join("\n"), ...fs.readdirSync(dir).filter((f) => /^sheet-fn-.*\.test\.mjs$/.test(f)).map((f) => fs.readFileSync(new URL(f, dir), "utf8"))];
  const used = new Set(texts.flatMap((t) => [...t.toUpperCase().matchAll(/([A-Z][A-Z0-9._]*)\(/g)].map((x) => x[1])));
  assert.deepEqual(FUNC_NAMES.filter((n) => !used.has(n)), []);
  for (const n of FUNC_NAMES) {
    const { args, desc } = FUNCS[n], [min, max] = argRange(FUNCS[n]);
    assert.ok(typeof args === "string" && desc.length > 8 && desc.length < 130 && /[.)]$/.test(desc) && !/\u2014/.test(desc), `${n}: ${desc}`);
    assert.ok(min <= max && (args ? max > 0 : max === 0), `${n}(${args}): ${min} to ${max}`);
  }
});

test("errors: divide by zero, unknown names, bad values, not found, bad numbers, bad formulas", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "H1", values: [["=1/0"], ["=FOO(1)"], ["=\"a\"+1"], ["=VLOOKUP(\"Plum\",A2:C5,3,FALSE)"], ["=SQRT(-1)"], ["=SUM("], ["=H1+1"], ["=IFERROR(H2,0)"]] }]);
  const e = engineOf(m);
  assert.deepEqual(["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8"].map((a) => at(e, a)), ["#DIV/0!", "#NAME?", "#VALUE!", "#N/A", "#NUM!", "#ERROR!", "#DIV/0!", 0]);
  assert.equal(e.show("s1", 0, 7).text, "#DIV/0!");
});

test("cycles show #CYCLE! and clear when broken", () => {
  const m = book([["=B1", "=A1"], ["=A2", 1]]);
  let e = engineOf(m);
  assert.equal(at(e, "A1"), "#CYCLE!");
  assert.equal(at(e, "B1"), "#CYCLE!");
  assert.equal(at(e, "A2"), "#CYCLE!");
  applySheetOps(m, [{ op: "cells.set", at: "B1", values: [[7]] }]);
  e.touch("s1", ["B1"]);
  assert.equal(at(e, "A1"), 7);
});

test("spills fill the cells below and right, and a blocked spill shows #SPILL!", () => {
  const m = book([["=SEQUENCE(3,2)"]]);
  let e = engineOf(m);
  assert.deepEqual([at(e, "A1"), at(e, "B1"), at(e, "A3"), at(e, "B3")], [1, 2, 5, 6]);
  assert.equal(e.isSpill("s1", 0, 0), true);
  assert.deepEqual(e.spillAt("s1", 2, 1), { r: 0, c: 0, f: "=SEQUENCE(3,2)", area: { r2: 2, c2: 1 } });
  applySheetOps(m, [{ op: "cells.set", at: "B2", values: [["in the way"]] }]);
  e.touch("s1", ["B2"]);
  assert.equal(at(e, "A1"), "#SPILL!");
  assert.equal(at(e, "B2"), "in the way");
  applySheetOps(m, [{ op: "cells.clear", range: "B2" }]);
  e.touch("s1", ["B2"]);
  assert.equal(at(e, "B2"), 4);
});

test("FILTER, SORT and UNIQUE spill their rows", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "H1", values: [["=FILTER(A2:A5,B2:B5>2)", "=SORT(B2:B5,1,-1)", "=UNIQUE(D2:D5)"]] }]);
  const e = engineOf(m);
  assert.deepEqual(["H1", "H2"].map((a) => at(e, a)), ["Apple", "Pear"]);
  assert.deepEqual(["I1", "I2", "I3", "I4"].map((a) => at(e, a)), [5, 3, 2, 0]);
  assert.deepEqual(["J1", "J2", "J3"].map((a) => at(e, a)), ["Mon", "Tue", "Wed"]);
});

test("a change recalculates only what depends on it, through chains and across sheets", () => {
  const m = book([[1, "=A1*2", "=B1+1"]]);
  applySheetOps(m, [{ op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!C1*10"]] }]);
  const e = engineOf(m);
  assert.equal(at(e, "A1", "s2"), 30);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[5]] }]);
  e.touch("s1", ["A1"]);
  assert.deepEqual([at(e, "B1"), at(e, "C1"), at(e, "A1", "s2")], [10, 11, 110]);
});

test("named ranges and whole-column references", () => {
  const m = book();
  applySheetOps(m, [{ op: "name.set", name: "Qty", ref: "Sheet1!B2:B5" }, { op: "cells.set", at: "H1", values: [["=SUM(Qty)"], ["=SUM(B:B)"], ["=COUNTA(A:A)"]] }]);
  const e = engineOf(m);
  assert.deepEqual(["H1", "H2", "H3"].map((a) => at(e, a)), [10, 10, 5]);
});

test("references follow inserted and deleted rows", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "B6", values: [["=SUM(B2:B5)"]] }, { op: "cells.set", at: "H1", values: [["=B3*2"]] }]);
  applySheetOps(m, [{ op: "rows.insert", at: 3 }]);
  assert.equal(formulaOf(m, "B7"), "=SUM(B2:B6)");
  assert.equal(formulaOf(m, "H1"), "=B4*2");
  applySheetOps(m, [{ op: "rows.delete", at: 3, count: 2 }]);
  assert.equal(formulaOf(m, "B5"), "=SUM(B2:B4)");
  assert.equal(formulaOf(m, "H1"), "=#REF!*2");
  const e = engineOf(m);
  assert.equal(at(e, "B5"), 5);
  assert.equal(at(e, "H1"), "#REF!");
});

test("references follow inserted and deleted columns, and other sheets' references follow too", () => {
  const m = book();
  applySheetOps(m, [{ op: "sheet.add", name: "Report", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUM(Sheet1!C2:C5)", "=Sheet1!D2"]] }, { op: "cells.set", at: "F1", values: [["=SUMPRODUCT(B2:B5,C2:C5)"]] }]);
  applySheetOps(m, [{ op: "cols.insert", at: "B" }]);
  assert.equal(formulaOf(m, "G1"), "=SUMPRODUCT(C2:C5,D2:D5)");
  assert.equal(formulaOf(m, "A1", "s2"), "=SUM(Sheet1!D2:D5)");
  applySheetOps(m, [{ op: "cols.delete", at: "B" }, { op: "cols.delete", at: "D" }]);
  assert.equal(formulaOf(m, "B1", "s2"), "=Sheet1!#REF!");
  const e = engineOf(m);
  assert.equal(at(e, "A1", "s2"), 4.5);
});

test("renaming a sheet rewrites the formulas that name it; deleting it leaves #REF!", () => {
  const m = book([[2]]);
  applySheetOps(m, [{ op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [[4]] }, { op: "cells.set", at: "B1", values: [["=Two!A1+A1"]] }]);
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s2", name: "My data" }]);
  assert.equal(formulaOf(m, "B1"), "='My data'!A1+A1");
  assert.equal(at(engineOf(m), "B1"), 6);
  applySheetOps(m, [{ op: "sheet.delete", sheet: "s2" }]);
  assert.equal(at(engineOf(m), "B1"), "#REF!");
});

test("moving, shifting and renaming formula text", () => {
  assert.equal(moveFormula("=A1+$B$1+B$2+$C3", 2, 1), "=B3+$B$1+C$2+$C5");
  assert.equal(moveFormula("=SUM(A1:A3)", -5, 0), "=SUM(#REF!)");
  assert.equal(shiftFormula("=SUM(A2:A9)", { sheet: "Sheet1", here: "Sheet1", axis: "rows", at: 4, count: 2 }), "=SUM(A2:A11)");
  assert.equal(renameSheetIn("=Old!A1+'Old'!B2", "Old", "New name"), "='New name'!A1+'New name'!B2");
});

test("TODAY and NOW follow the clock the engine is given", () => {
  const m = book([["=TODAY()", "=NOW()"]]);
  const e = engineOf(m);
  assert.equal(at(e, "A1"), 46366);
  e.setClock(() => NOW + 86400000);
  e.tick();
  assert.equal(at(e, "A1"), 46367);
});

test("a reference to a formula on another sheet shows the format that formula takes", () => {
  const model = book([["Item", "Q1"], ["Salaries", 120000], ["Rent", 9200], ["Total", "=SUM(B2:B3)"]]);
  applySheetOps(model, [
    { op: "cells.format", range: "B3", fmt: "$#,##0.00" },
    { op: "sheet.add", name: "Summary", id: "s2" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B4", "=A1*2", "=Sheet1!A4"]] },
  ]);
  const e = engineOf(model);
  assert.equal(e.fmtOf("s1", 3, 1), "$#,##0.00");
  assert.equal(e.fmtOf("s2", 0, 0), "$#,##0.00");
  assert.equal(e.fmtOf("s2", 0, 1), "$#,##0.00");
  assert.equal(e.fmtOf("s2", 0, 2), null);
});

// ---------- limits

test("many formulas over one range see each change in it, and one that reads a part of it sees that part", () => {
  const m = book(Array.from({ length: 60 }, (_, i) => [i + 1, "x"])), e0 = engineOf(m), S = m.sheets.s1.cells;
  for (let i = 0; i < 60; i++) { S[`D${i + 1}`] = { f: `=SUM(A$1:A${i + 1})` }; S[`E${i + 1}`] = { f: "=COUNTA(A$1:B$60)+SUM(D$1:D$50)*0" }; }
  S.G1 = { f: "=SORT(A1:A60,1,-1)" }; S.H1 = { f: "=SUM(G1:G60)" }; S.I1 = { f: "=SUM(G1:G40)" };
  const e = engineOf(m), same = () => { const f = engineOf(m); for (const a of [...Object.keys(S), "G2", "G40"]) assert.deepEqual([a, at(e, a)], [a, at(f, a)]); };
  assert.deepEqual([at(e, "D60"), at(e, "D40"), at(e, "H1"), at(e, "E1")], [1830, 820, 1830, 120]);
  for (const [a, v] of [["A1", 100], ["A41", 0], ["A60", "word"], ["B7", null], ["A2", "=A1*2"]]) {
    if (v == null) delete S[a]; else S[a] = typeof v === "string" && v[0] === "=" ? { f: v } : { v };
    e.touch("s1", [a]);
    same();
  }
  assert.equal(at(e, "D1"), 100);
  assert.ok(e0);
});

// Each would take minutes or gigabytes. Cells beside them still answer, and what was typed is still there. The times
// are the processor's, and wide: what is counted is steps.
test("formulas made to hang or to fill the memory give up; the sheet goes on and the formulas stay", () => {
  const down = (n, f) => Array.from({ length: n }, (_, i) => [[i * 1, 3], f(i)]);
  const data = (n) => (m) => { for (let r = 1; r <= n; r++) { m.sheets.s1.cells[`A${r}`] = { v: r }; m.sheets.s1.cells[`B${r}`] = { v: `t${r % 100}` }; } };
  const cases = {
    "a million rows, forty times": Array.from({ length: 40 }, (_, i) => [[0, i + 3], "=SEQUENCE(1000000)"]),
    "long texts, spilled": down(100, () => '=MAP(SEQUENCE(1000),LAMBDA(x,REPT(x&"b",8000)))').map(([p, f], i) => [[i * 1000, 3], f]),
    "a text doubled each time": down(20, () => '=REDUCE("ab",SEQUENCE(100000),LAMBDA(a,b,a&a))'),
    "a name that calls itself": down(100, () => "=Loop"),
    "a function that calls itself twice": down(100, () => "=Rec(1)"),
    "itself, through OFFSET": down(500, (i) => `=SUM(OFFSET(D1,0,0,${500 - i},1))+1`),
    "itself, through INDIRECT": down(500, () => '=IFERROR(INDIRECT("D"&(500-ROW())),0)+1'),
    "a pattern that tries every way": down(50, () => '=REGEXTEST(REPT("a",30000),"(a+)+\\1b")'),
    "a pivot with a column for every row": [[[0, 3], '=PIVOT(A1:B20000,"rows",B1:B20000,"cols",A1:A20000,"sum",A1:A20000)']],
    "a place worked out the long way": down(60, () => "=INDEX(A1:C9,1,REDUCE(0,SEQUENCE(1000,900),LAMBDA(a,b,a+b)))"),
    "every cell against every cell": down(20, () => "=SUM(COUNTIFS(A1:B20000,A1:B20000))"),
  };
  for (const [name, list] of Object.entries(cases)) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    m.book.names = { Loop: "=Loop+Loop", Rec: "=LAMBDA(x,Rec(x+1)+Rec(x+2))" };
    if (/pivot|cell/.test(name)) data(20000)(m);
    for (const [[r, c], f] of list) m.sheets.s1.cells[addr(r, c)] = { f };
    const t = process.cpuUsage();
    const e = createEngine(m, { now: () => NOW, steps: 1e6 });
    m.sheets.s1.cells.CZ1 = { v: 20 }; m.sheets.s1.cells.CZ2 = { f: "=CZ1*2+1" };
    e.touch("s1", ["CZ1", "CZ2"]);
    for (const [[r, c]] of list) assert.equal(typeof e.show("s1", r, c).text, "string", name);
    const took = process.cpuUsage(t);
    assert.ok(took.user + took.system < 8e6, `${name}: ${Math.round((took.user + took.system) / 1000)} ms`);
    assert.equal(at(e, "CZ2"), 41, name);
    for (const [[r, c], f] of list) assert.equal(m.sheets.s1.cells[addr(r, c)].f, f, name);
  }
  assert.ok(process.memoryUsage().rss < 2e9);
});
