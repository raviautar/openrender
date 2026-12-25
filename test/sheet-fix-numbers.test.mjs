// Figures that must be the ones Excel gives, where a quick reading of the functions gets another: ranges that are errors,
// whole columns of two tabs, arguments left empty, times that repeat in binary; and that what is kept to be quick gives
// exactly what working it out again gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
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

const CLOCK = [["Start", "End", "Rounded"], ["=TIME(9,0,0)", "=TIME(16,0,0)", "=CEILING(TIME(9,8,0),TIME(0,15,0))"], [null, null, "=FLOOR(TIME(9,20,0),\"0:15\")"], [null, null, "=MROUND(TIME(9,14,0),\"0:15\")"]];

table("INT and QUOTIENT go by the 15 digits a number shows, not by what binary fractions make of it", CLOCK, [
  ["=INT((B2-A2)*24)", 7],
  ["=INT(0.29*100)", 29],
  ["=INT(19.99*100)", 1999],
  ["=INT(0.6/0.1)", 6],
  ["=INT(-2.3*100)", -230],
  ["=INT(2.9999)", 2],
  ["=INT(-2.0001)", -3],
  ["=INT(123456789012.999)", 123456789012],
  ["=QUOTIENT(1.2,0.1)", 12],
  ["=QUOTIENT(-0.6,0.1)", -6],
  ["=QUOTIENT(7,2)", 3],
]);

table("a time rounded to a quarter of an hour is the time somebody types", CLOCK, [
  ["=MATCH(TIME(9,15,0),C2:C4,0)", 1],
  ["=COUNTIF(C2:C4,\"9:15\")", 3],
  ["=SUMPRODUCT(--(C2:C4<TIME(9,15,0)))", 0],
  ["=COUNTIFS(C2:C4,\"<\"&TIME(9,15,0))", 0],
  ["=COUNTIF(C2:C4,\">=\"&TIME(9,15,0))", 3],
  ["=COUNTIF(C2:C4,\"=\"&TIME(9,15,0))", 3],
  ["=COUNTIF(C2:C4,\"<>\"&TIME(9,15,0))", 0],
  ["=COUNTIF({1234567890123456,1234567890123457},\"=1234567890123457\")", 1],
  ["=INT(CEILING(TIME(7,50,0),1/24)*24)", 8],
  ["=CONVERT(8,\"hr\",\"day\")=8/24", true],
  // and what is a round decimal stays one
  ["=EXACT(CEILING(0.31,0.05),0.35)", true],
  ["=EXACT(FLOOR(7.77,0.07),7.77)", true],
  ["=EXACT(MROUND(6.05,0.1),6.1)", true],
  ["=EXACT(FLOOR.MATH(-1.1,0.3),-1.2)", true],
  ["=EXACT(CONVERT(2.54,\"cm\",\"in\"),1)", true],
  ["=DEGREES(PI()/3)", 60, 0],
], { within: 0 });

test("every quarter, ten and five minutes of a day: rounded up from a minute before, it is that time to the last digit", () => {
  const e = sheet([[null]]), off = [];
  for (const step of [5, 10, 15, 50]) for (let m = step; m < 1440; m += step) if (calc(e, `=CEILING(TIME(0,${m - 1},0),TIME(0,${step},0))`) !== m * 60 / 86400) off.push([step, m]);
  assert.deepEqual(off, []);
});

test("whole columns of two tabs go as far as the longer one, in either order, and follow both", () => {
  const cells = (rows) => Object.fromEntries(rows.flatMap((row, r) => row.map((v, c) => [`${"ABC"[c]}${r + 1}`, v == null ? null : { v }]).filter((x) => x[1])));
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "One" }, { id: "s2", name: "Two" }] },
    sheets: { s1: { ...emptySheet(), cells: cells([["x", 1], ["y", 2]]) }, s2: { ...emptySheet(), cells: cells([["a", 1], ["x", 2], [null, null], ["b", 4], ["x", 8]]) } } };
  const e = createEngine(m), plain = (v) => (Array.isArray(v) ? v.map((row) => row.map(plain)) : v?.error || v);
  const is = (cases) => assert.deepEqual(cases.map(([f]) => [f, plain(e.evalAll(f, "s1", 90, 9))]), cases);
  is([
    ['=SUMPRODUCT((One!A:A="x")*Two!B:B)', 1],
    ['=SUMPRODUCT((Two!A:A="x")*One!B:B)', 2],
    ['=SUMPRODUCT(--(Two!A:A="x"),One!B:B)', 2],
    ['=SUMPRODUCT(One!B:B,Two!B:B)', 5],
    ['=SUM(IF(Two!A:A="x",One!B:B))', 2],
    ['=FILTER(Two!B:B,One!A:A="x")', 1],
    ['=FILTER(One!B:B,Two!A:A="x")', [[2], [null]]],
    ['=XLOOKUP(8,Two!B:B,One!A:A)', 0],
    ['=XLOOKUP("y",One!A:A,Two!B:B)', 2],
    ['=SUMPRODUCT((INDIRECT("One!A:A")="x")*(INDIRECT("Two!A:A")<>"x"))', 1],
    ['=SUMPRODUCT((One!A:A="x")*(INDIRECT("Two!B:B")>0))', 1],
    ['=SUMXMY2(One!B:B,Two!B:B)', 0],                    // a pair with an empty cell is left out
    ['=SUMPRODUCT(One!1:1*Two!4:4)', "#VALUE!"],
    // two ranges of another length are that still, and what counts empty cells stays on its own tab
    ['=SUM(Two!B1:B2+One!B1:B3)', "#N/A"],
    ['=COUNTBLANK(One!A:A)+0*COUNTA(Two!A:A)', 0],
    ['=COUNTIF(One!A:A,"<>x")+0*COUNTA(Two!A:A)', 1],
  ]);
  const set = (sheet, at, v) => e.follow(applySheetOps(m, [{ op: "cells.set", sheet, at, values: [[v]] }]).changed);
  set("s1", "D1", '=SUMPRODUCT((One!A:A="x")*Two!B:B)');
  set("s1", "A9", "x"); set("s2", "B9", 32);
  assert.equal(e.value("s1", 0, 3), 33);
  set("s2", "B12", 5); set("s1", "A12", "x");
  assert.equal(e.value("s1", 0, 3), 38);
});

table("an argument left empty between commas is a 0", [[-5, null], [3, "=VLOOKUP(3,A2:C2,3,FALSE)"]], [
  ["=MAX(A1,)", 0],
  ["=MAX(A2,)", 3],
  ["=MIN(A2,)", 0],
  ["=AVERAGE(10,20,30,)", 15],
  ["=AVERAGE(1,,3)", 4 / 3],
  ["=MEDIAN(1,,9)", 1],
  ["=COUNT(1,,3)", 3],
  ["=COUNTA(1,,3)", 3],
  ["=SUM(1,,3)", 4],
  // an empty cell is none
  ["=AVERAGE(10,B1)", 10],
  ["=MAX(A1,B1)", -5],
  ["=MAX(A1,B1:B1)", -5],
  ["=COUNT(1,B1,3)", 2],
  ["=AVERAGE(10,VLOOKUP(3,A2:C2,3,FALSE))", 10],
]);

table("0 to the power 0 and below", [[0, 2]], [
  ["=0^0", "#NUM!"], ["=A1^0", "#NUM!"], ["=0^-1", "#DIV/0!"], ["=POWER(0,0)", "#NUM!"], ["=POWER(A1,-2)", "#DIV/0!"], ["=0^2", 0], ["=B1^0", 1], ["=(-8)^2", 64], ["=(-8)^0.5", "#NUM!"],
]);

table("interest parts at a high rate over many periods keep their digits", [[null]], [
  ["=CUMIPMT(12%,360,100000,1,360,0)", -4220000, 1e-9],           // the rate of a year where a month's was meant
  ["=CUMPRINC(12%,360,100000,1,360,0)", -100000, 1e-9],
  ["=IPMT(10%,340,360,100000)", -8648.694290689613, 1e-12],
  ["=IPMT(10%,340,360,100000)+PPMT(10%,340,360,100000)-PMT(10%,360,100000)", 0],
  ["=SUM(IPMT(12%,SEQUENCE(360),360,100000,5000))-PMT(12%,360,100000,5000)*360", 105000, 1e-9],
  ["=CUMIPMT(12%,5000,100000,4999,5000,1)-SUM(IPMT(12%,{4999,5000},5000,100000,0,1))", 0],
  ["=IPMT(12%,5000,5000,100000)", -100000 * 0.12 * 0.12 / 1.12, 1e-12],
  ["=IPMT(5%/12,1,360,200000)", -200000 * 0.05 / 12, 0],
]);

test("a long list of amounts adds up to its cents, also up to each row, by a condition and as a mean", () => {
  const values = [], cents = (r) => ((r * 7919) % 100000) + 1; let all = 0, even = 0;
  for (let r = 1; r <= 40000; r++) { values.push([cents(r) / 100, r % 2 ? "odd" : "even"]); all += cents(r); if (!(r % 2)) even += cents(r); }
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values }, { op: "cells.set", at: "D1", values: [["=SUM(A:A)"], ["=SUM(A1:A39999)"], ["=SUMIF(B:B,\"even\",A:A)"], ["=SUMIFS(A:A,B:B,\"even\")"], ["=AVERAGE(A:A)"], ["=SUBTOTAL(9,A1:A40000)"], ["=SUM(1E+308,1E+308)"]] }]);
  const e = createEngine(m), got = [0, 1, 2, 3, 4, 5].map((r) => e.value("s1", r, 3));
  assert.deepEqual(got, [all / 100, (all - cents(40000)) / 100, even / 100, even / 100, all / 100 / 40000, all / 100]);
  assert.ok(e.value("s1", 6, 3)?.error, "too large is an error, not NaN");
});

test("a total of amounts in two currencies has no sign, a total by a condition the sign of the ones it adds up", () => {
  const eur = "€ #,##0.00", usd = '"$"#,##0.00', gbp = "[$£-809]#,##0.00";
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Costs" }, { id: "s2", name: "Year" }] }, sheets: { s1: emptySheet(), s2: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["Who", "Amount", "Code", "Twice"], ["a", { v: 12.5, fmt: eur }, { v: 12.5, fmt: '"EUR" #,##0.00' }, "=B2*2"], ["b", { v: 15, fmt: usd }, { v: 15, fmt: '"USD" #,##0.00' }, "=B3*2"], ["c", { v: 8, fmt: gbp }, { v: 1, fmt: eur }, "=B4*2"]] },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["=Costs!B2", "=Costs!B3"]] }]);
  const e = createEngine(m);
  const see = (f) => { const { changed } = applySheetOps(m, [{ op: "cells.set", sheet: "s2", at: "D1", values: [[f]] }]); e.follow(changed); return e.show("s2", 0, 3).text; };
  for (const [f, want] of [
    ["=SUM(Costs!B2:B4)", "35.50"], ["=SUM(Costs!B:B)", "35.50"], ["=AVERAGE(Costs!B2:B4)", "11.83"], ["=Costs!B2+Costs!B3", "27.50"], ["=-SUM(Costs!B2:B4)*2", "-71.00"], ["=SUM(Costs!C2:C3)", "27.50"], ["=SUBTOTAL(9,Costs!B2:B4)", "35.50"],
    ["=SUM(Costs!D2:D4)", "71.00"], ["=SUM(A1:B1)", "27.50"], ["=SUM(Costs!B2:B4)+Costs!B2", "48.00"],
    ['=SUMIF(Costs!A2:A4,"b",Costs!B2:B4)', "$15.00"], ['=SUMIF(Costs!A:A,"c",Costs!B:B)', "£8.00"], ['=SUMIFS(Costs!D2:D4,Costs!A2:A4,"b")', "$30.00"], ['=SUMIF(Costs!A2:A4,"<>b",Costs!B2:B4)', "20.50"], ['=AVERAGEIF(Costs!A2:A4,"a",Costs!B2:B4)', "€ 12.50"],
    // one currency, however it is written
    ["=SUM(Costs!C2,Costs!C4)", "EUR 13.50"], ["=Costs!B3*2", "$30.00"], ["=SUM(Costs!B2,Costs!C2)", "€ 25.00"],
  ]) assert.equal(see(f), want, f);
  // the dollars and the pounds go, and come back with Undo
  see("=SUM(Costs!B2:B4)");
  const { changed, undo } = applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "B3", values: [[null], [null]] }]);
  e.follow(changed); assert.equal(e.show("s2", 0, 3).text, "€ 12.50");
  e.follow(applySheetOps(m, undo).changed); assert.equal(e.show("s2", 0, 3).text, "35.50");
});

test("€ 10 and € 5,50 are € 15,50 in a Dutch sheet, as $10 and $5.50 are $15.50", () => {
  for (const [locale, typed, want] of [["nl-NL", ["€ 10", "€ 5,50", 3.5], ["€ 15,50", "€ 13,50"]], ["en-US", ["$10", "$5.50", 3.5], ["$15.50", "$13.50"]], ["de-DE", ["10 €", "5,50 €", 3.5], ["15,50 €", "13,50 €"]]]) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "book.update", locale }, { op: "cells.set", at: "A1", values: [[...typed, "=SUM(A1:B1)", "=A1+C1"]] }]);
    const e = createEngine(m);
    assert.deepEqual([e.show("s1", 0, 3).text, e.show("s1", 0, 4).text], want, locale);
  }
});

test("campaign numbers of 18 digits that differ in the last ones are not one campaign for SUMIF and COUNTIF, also down a long list", () => {
  const id = (k) => "1202081234567" + (80000 + k), n = 2000, rows = Array.from({ length: n }, (_, k) => [{ v: id(k) }, k]);
  const cells = {};
  rows.forEach(([a, b], r) => { cells["A" + (r + 1)] = a; cells["B" + (r + 1)] = { v: b }; });
  for (let k = 1; k <= 60; k++) { cells["D" + k] = { f: `=SUMIF(A:A,A${k},B:B)` }; cells["E" + k] = { f: `=COUNTIF(A$1:A$2000,A${k})` }; cells["F" + k] = { f: `=SUMIFS(B:B,A:A,A${k})` }; }
  cells.H1 = { f: `=COUNTIF(A1:A3,"<>${id(1)}")` }; cells.I1 = { f: `=COUNTIF(A1:A3,"${id(1)}")` };
  cells.A2001 = { v: 1234567890123457 };      // one that is a number is still asked for by its digits
  for (let k = 1; k <= 5; k++) cells["J" + k] = { f: "=COUNTIF(A:A,\"1234567890123457\")" };
  const e = createEngine({ book: emptyBook(), sheets: { s1: { ...emptySheet(), cells } } });
  for (let k = 0; k < 5; k++) assert.equal(e.value("s1", k, 9), 1);
  for (let k = 0; k < 60; k++) assert.deepEqual([3, 4, 5].map((c) => e.value("s1", k, c)), [k, 1, k], id(k));
  assert.deepEqual([e.value("s1", 0, 7), e.value("s1", 0, 8)], [2, 1]);
});

table("a number kept as text still counts as that number up to 15 digits, and a larger round one does", [
  [{ v: "5" }, 5, 0.000123456789012345], [{ v: "1,200" }, 1200, 1e20], [{ v: "123456789012345" }, 123456789012345, 3],
], [
  ["=COUNTIF(A1:B3,5)", 2], ["=COUNTIF(A1:B3,\"1200\")", 2], ["=COUNTIF(A1:B3,\"123456789012345\")", 2], ["=COUNTIF(C1:C3,\"=\"&C1)", 1], ["=COUNTIF(C1:C3,\">=\"&C2)", 1], ["=COUNTIF(C1:C3,\"<\"&C2)", 2],
]);
