// Functions and number formats against what Excel gives, as tables: each row is a formula or a value in a format, and
// what must come out. Blanks, errors, numbers kept as text and mixed kinds sit in the data on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { addr, parseAddr } from "../viewer/sheet-formula.js";
import { formatValue, changeDecimals, editText, parseInput } from "../viewer/sheet-format.js";

const NOW = Date.UTC(2026, 11, 10, 12);     // Thursday 10 December 2026, noon

// rows of values: a formula starts with =, null is an empty cell, {v, fmt} or {f, fmt} is a cell as it is stored
function sheet(rows, locale = "en-US") {
  const cells = {};
  rows.forEach((row, r) => row.forEach((x, c) => {
    if (x == null) return;
    cells[addr(r, c)] = typeof x === "object" ? x : typeof x === "string" && x.startsWith("=") ? { f: x } : { v: x };
  }));
  return createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale, timeZone: "UTC" }, sheets: { s1: { cells } } }, { now: () => NOW });
}
// a formula's value far from the data; an array as its rows
function calc(e, f) {
  const model = e.evalText(f, "s1", 5000, 50);
  return model && model.error ? model.error : model;
}
const near = (got, want, what) => (typeof want === "number" && typeof got === "number" ? assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${got}, not ${want}`) : assert.deepEqual(got, want, what));
const table = (rows, cases, locale) => { const e = sheet(rows, locale); for (const [f, want] of cases) near(calc(e, f), want, f); };
const shown = (rows, cases, locale) => { const e = sheet(rows, locale); for (const [a, want] of cases) { const p = parseAddr(a); assert.equal(e.show("s1", p.r, p.c).text, want, `${a}: ${JSON.stringify(rows[p.r][p.c])}`); } };
const formats = (cases, locale) => { for (const [v, fmt, want] of cases) assert.equal(formatValue(v, fmt, locale).text, want, `${v} in ${fmt}`); };

test("a format rounds halves away from zero on the digits a person sees", () => formats([
  [1.005, "0.00", "1.01"],
  [-1.005, "0.00", "-1.01"],
  [2.675, "$#,##0.00", "$2.68"],
  [-2.675, "$#,##0.00;($#,##0.00)", "($2.68)"],
  [2.6749999, "0.00", "2.67"],
  [2.67499999999, "0.00", "2.67"],
  [0.285, "0%", "29%"],
  [0.01115, "0.00%", "1.12%"],
  [1234567.005, "#,##0.00", "1,234,567.01"],
  [1.005e6, "0.00E+00", "1.01E+06"],
  [9.999e6, "0.00E+00", "1.00E+07"],
  [0.00012345, "0.00E+00", "1.23E-04"],
  [0.5, "0", "1"],
  [0.49999, "0", "0"],
  [-0.004, "0.00", "0.00"],
  [1.1 * 1.15, "0.000", "1.265"],
  [12345678901234.56, "0.00", "12345678901234.56"],
  [1e22, "#,##0", "10,000,000,000,000,000,000,000"],
]));

test("ROUND, ROUNDUP and ROUNDDOWN, and a format agrees with ROUND", () => {
  table([[1]], [
    ["=ROUND(1.005,2)", 1.01], ["=ROUND(-2.5,0)", -3], ["=ROUND(2.6749999,2)", 2.67], ["=ROUND(1234567,-2)", 1234600],
    ["=ROUND(5,-1)", 10], ["=ROUND(4,-1)", 0], ["=ROUND(626.3,-3)", 1000], ["=ROUND(1.98,-1)", 0], ["=ROUND(-50.55,-2)", -100],
    ["=ROUNDUP(3.2,0)", 4], ["=ROUNDUP(-3.14159,1)", -3.2], ["=ROUNDUP(31415.92654,-2)", 31500], ["=ROUNDUP(0.07*100,0)", 7],
    ["=ROUNDDOWN(76.9,0)", 76], ["=ROUNDDOWN(-3.14159,3)", -3.141], ["=ROUNDDOWN(1.15*100,0)", 115],
  ]);
  const e = sheet([[1]]);
  assert.equal(calc(e, "=ROUND(9007199254740991,0)"), 9007199254740991);
  for (let k = 1; k < 4000; k += 7) for (const n of [k / 1000, -k / 1000, (k + 0.5) / 100, k * 1.1]) {
    assert.equal(Number(formatValue(n, "0.00").text), calc(e, `=ROUND(${n},2)`), String(n));
  }
});

test("number formats: text around the digits, thousands, digit groups, conditions", () => {
  formats([
    [12.5, '"EUR" 0.00', "EUR 12.50"],
    [12.5, "[$€-2] #,##0.00", "€ 12.50"],
    [1234.5, "_($* #,##0.00_)", " $1,234.50 "],
    [1500, '#,##0.0,"K"', "1.5K"],
    [-2500000, '0.0,,"M"', "-2.5M"],
    [1234567, "#,##0,", "1,235"],
    [123456789, "000-00-0000", "123-45-6789"],
    [2125551234, "(000) 000-0000", "(212) 555-1234"],
    [7, "0,000", "0,007"],
    [-5, '[>999]0.0,"K";0', "-5"],
    [1500, '[>999]0.0,"K";0', "1.5K"],
    [-5, "[Red][<0]-0;0", "-5"],
    [5, 'General" km"', "5 km"],
    [1.5, ".00", "1.50"],
    [0.5, "#%", "50%"],
    [0, '0;-0;"none"', "none"],
  ]);
  formats([[1234.5, "#,##0.00", "1.234,50"], [1234.5, "0.0E+0", "1,2E+3"]], "nl-NL");
  assert.deepEqual([changeDecimals("0.00E+00", 1), changeDecimals("0.00E+00", -1), changeDecimals("0%", 1)], ["0.000E+00", "0.0E+00", "0.0%"]);
});

test("a number shown as a fraction", () => {
  formats([
    [1.5, "# ?/?", "1 1/2"], [0.5, "# ?/?", "1/2"], [2, "# ?/?", "2"], [0, "# ?/?", "0"], [-0.25, "# ?/?", "-1/4"], [0.99, "# ?/?", "1"], [-0.001, "# ?/?", "0"],
    [3.14159, "# ???/???", "3 16/113"], [0.4, "# ?/8", "3/8"], [0.3, "# ??/100", "30/100"], [1.5, "?/?", "3/2"], [1234.5, "#,##0 ?/?", "1,234 1/2"],
    [-5.5, "# ?/?;(# ?/?)", "(5 1/2)"], [5.25, '# ?/?" in"', "5 1/4 in"], [3, '0 "a/b"', "3 a/b"],
  ]);
  assert.equal(changeDecimals("# ?/?", 1), "# ?/?");
});

test("MIN, MAX and a pivot's smallest and largest over a range of any length", () => {
  const n = 150000;
  const e = sheet([["Key", "n"], ...Array.from({ length: n }, (_, i) => ["a", (i * 7919) % n - 5])]);
  for (const [f, want] of [["=MIN(B:B)", -5], ["=MAX(B2:B150001)", n - 6], ["=SUM(B:B)", (n * (n - 1)) / 2 - 5 * n], ['=INDEX(PIVOT(,"rows",A1:A150001,"min",B1:B150001),2,2)', -5], ['=INDEX(PIVOT(,"rows",A1:A150001,"max",B1:B150001),2,2)', n - 6]]) near(calc(e, f), want, f);
});

test("sorted lookups skip blanks, errors and other kinds of value, and give the last of equals", () => {
  const blanks = Array.from({ length: 60 }, () => [null]);
  // A, B: a table with empty rows under it. C: numbers with gaps, text, TRUE and an error between them. D: falling.
  const rows = [
    [1, "a", null, 10, "apple"], [3, "b", 1, 8, "fig"], [5, "c", "x", null, "kiwi"], [null, null, 3, 6, null],
    [null, null, null, 6, null], [null, null, true, "z", null], [null, null, "=1/0", 4, null], [null, null, 5, null, null], [null, null, 5, null, null], [null, null, 9, null, null], ...blanks,
  ];
  table(rows, [
    ["=VLOOKUP(4,A1:B70,2)", "b"], ["=VLOOKUP(99,A:B,2)", "c"], ["=VLOOKUP(0.5,A1:B70,2)", "#N/A"], ["=VLOOKUP(5,A1:B70,2,TRUE)", "c"],
    ["=MATCH(4,A1:A70)", 2], ["=MATCH(99,A1:A70,1)", 3], ["=MATCH(0,A1:A70)", "#N/A"], ['=MATCH("zzz",A1:A70)', "#N/A"],
    ["=MATCH(4,C1:C70)", 4], ["=MATCH(5,C1:C70)", 9], ["=MATCH(8,C1:C70)", 9], ["=MATCH(1E+300,C1:C70)", 10], ["=MATCH(TRUE,C1:C70)", 6], ['=MATCH("y",C1:C70)', 3],
    ["=MATCH(7,D1:D70,-1)", 2], ["=MATCH(6,D1:D70,-1)", 5], ["=MATCH(3,D1:D70,-1)", 7], ["=MATCH(11,D1:D70,-1)", "#N/A"], ["=MATCH(10,D1:D70,-1)", 1],
    ['=MATCH("grape",E1:E70)', 2], ['=MATCH("KIWI",E1:E70)', 3], ['=MATCH("f*",E1:E70,0)', 2],
    ["=HLOOKUP(4,{1,3,5;10,30,50},2)", 30], ["=HLOOKUP(0,{1,3,5;10,30,50},2)", "#N/A"],
    ["=MATCH(1/0,A1:A70)", "#DIV/0!"], ["=VLOOKUP(1,A1:B70,0)", "#VALUE!"], ["=VLOOKUP(1,A1:B70,3)", "#REF!"],
    ["=MATCH(3,A1:A70,)", 2], ["=MATCH(4,A1:A70,)", "#N/A"], ["=VLOOKUP(4,A1:B70,2,)", "#N/A"],
    ["=XLOOKUP(4,A1:A70,B1:B70,,-1)", "b"], ["=XLOOKUP(4,A1:A70,B1:B70,,1)", "c"], ["=XLOOKUP(4,A1:A70,B1:B70,)", "#N/A"], ["=XLOOKUP(9,A1:A70,B1:B70,,1)", "#N/A"],
  ]);
});

test("wildcards: ~ before * ? or ~ is the sign itself, and * runs over line breaks", () => table([["a*b"], ["axb"], ["a~b"], ["two\nlines"]], [
  ['=COUNTIF(A1:A4,"a~*b")', 1], ['=COUNTIF(A1:A4,"a*b")', 3], ['=COUNTIF(A1:A4,"a~~b")', 1], ['=COUNTIF(A1:A4,"a?b")', 3], ['=COUNTIF(A1:A4,"two*")', 1],
  ['=MATCH("a~~b",A1:A4,0)', 3], ['=MATCH("a~*b",A1:A4,0)', 1], ['=SEARCH("~*",A1)', 2], ['=SEARCH("o*s",A4)', 3],
]));

test("an empty cell in a range is empty in array math, not #N/A", () => table([["x", 10], ["y", null], [null, 5], ["x", 7]], [
  ['=SUMPRODUCT((A1:A4="x")*B1:B4)', 17], ["=SUM(B1:B4*2)", 44], ["=SUM(LEN(A1:A4))", 3], ["=SUMPRODUCT(--ISBLANK(B1:B4))", 1], ["=SUM(-B1:B4)", -22],
  ['=SUMPRODUCT(--(A1:A4<>""))', 3], ["=SUM({1,2}*{1;2;3})", 18], ["=ISNA(INDEX({1,2,3}*{1,2},1,3))", true],
]));

test("an array or a range where a function takes one value gives a result for each item", () => table([["x", 1], ["y", 2], ["z", 4], ["x", 8], [null, null]], [
  ['=SUM(SUMIF(A1:A5,{"x","y"},B1:B5))', 11], ['=SUM(COUNTIF(A1:A5,{"x","z"}))', 3], ['=SUM(SUMIFS(B1:B5,A1:A5,{"x","y"},B1:B5,">1"))', 10], ['=SUM(COUNTIFS(A1:A5,{"x","y"}))', 3],
  ["=SUMPRODUCT(1/COUNTIF(A1:A4,A1:A4))", 3], ["=SUM(LARGE(B1:B5,{1,2}))", 12], ["=SUM(SMALL(B1:B5,{1,2}))", 3],
  ["=SUM(VLOOKUP({\"y\",\"z\"},A1:B5,2,FALSE))", 6], ["=SUM(XLOOKUP({\"y\",\"z\"},A1:A5,B1:B5))", 6], ["=SUM(MATCH({2,4},B1:B4,0))", 5], ["=SUM(INDEX(B1:B5,{1,3}))", 5],
  ['=SUM(IF(A1:A5="x",B1:B5,0))', 9], ["=SUM(IF(B1:B4>1,1))", 3], ["=SUM(IFERROR(1/{1,0,2},9))", 10.5], ["=COUNT(IFNA(MATCH({1,3},B1:B4,0),0))", 2],
  ["=SUMPRODUCT((MOD(ROW(B1:B4),2)=0)*B1:B4)", 10], ["=SUM(COLUMN(A1:C1))", 6], ["=ROW(B3)", 3],
  ["=SUM(INDEX({1,2;3,4},0,2))", 6], ["=SUM(INDEX({1,2;3,4},2))", 7], ["=INDEX({1,2;3,4},3,1)", "#REF!"], ["=INDEX({5,6,7},2)", 6],
  ["=IF(TRUE,B2,0)", 2], ["=SUM(IF(TRUE,B1:B4,0))", 15],
]));

test("conditions of SUMIF, COUNTIF and the like", () => {
  // A: numbers, numbers kept as text, text, TRUE, an error, empty text from a formula, an empty cell. B: what is added.
  const rows = [[5, 1], ["5", 2], ["5 kg", 4], ["Pear", 8], [true, 16], ["=NA()", 32], ['=""', 64], [null, 128], [0.15, 256], [-3, 512], [0, 1024]];
  table(rows, [
    ["=SUMIF(A1:A11,5,B1:B11)", 3], ['=SUMIF(A1:A11,"5",B1:B11)', 3], ['=SUMIF(A1:A11,"=5",B1:B11)', 3], ['=COUNTIF(A1:A11,"<>5")', 9], ['=SUMIF(A1:A11,">4",B1:B11)', 1],
    ['=SUMIF(A1:A11,">10%",B1:B11)', 257], ['=SUMIF(A1:A11,"<0",B1:B11)', 512], ['=SUMIF(A1:A11,"p*",B1:B11)', 8], ['=SUMIF(A1:A11,"<>pear",B1:B11)', 2047 - 8],
    ["=SUMIF(A1:A11,TRUE,B1:B11)", 16], ['=SUMIF(A1:A11,"true",B1:B11)', 16], ['=SUMIF(A1:A11,"#N/A",B1:B11)', 32], ["=SUMIF(A1:A11,A8,B1:B11)", 1024],
    ['=SUMIF(A1:A11,"",B1:B11)', 192], ['=SUMIF(A1:A11,"=",B1:B11)', 128], ['=COUNTIF(A1:A11,"<>")', 10], ["=COUNTBLANK(A1:A11)", 2],
    ['=SUMIFS(B1:B11,A1:A11,">=0",A1:A11,"<1")', 1280], ['=SUMIFS(B1:B11,A1:A10,">0")', "#VALUE!"], ['=COUNTIFS(A1:A11,">0",B1:B11,">1")', 1],
    ['=SUMIF(A1:A11,">=0",B1)', 1281], ['=SUMIF(A1:A3,5,B1:B2)', 3], ['=AVERAGEIF(A1:A11,">0",B1:B11)', 128.5], ['=AVERAGEIF(A1:A11,">99",B1:B11)', "#DIV/0!"], ['=COUNTIF(B1:B11,">"&B10)', 1],
  ]);
  table([[{ v: 46360, fmt: "yyyy-mm-dd" }, 1], [{ v: 46366.5, fmt: "yyyy-mm-dd" }, 2]], [['=SUMIF(A1:A2,">=2026-12-10",B1:B2)', 2], ['=COUNTIF(A1:A2,"12/4/2026")', 1], ['=COUNTIF(A1:A2,"<"&DATE(2026,12,5))', 1]]);
  table([[1.5, "1,5"], [2.5, "x"]], [['=COUNTIF(A1:A2,">"&A1)', 1], ['=COUNTIF(A1:A2,">1,5")', 1], ["=COUNTIF(B1:B2,A1)", 1], ["=VALUE(B1)+1", 2.5], ["=B1*2", 3]], "nl-NL");
});

test("SUMIF follows a change in the cells it adds past its sum_range", () => {
  const model = { book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {} }, sheets: { s1: { cells: { A1: { v: "x" }, A2: { v: "x" }, B1: { v: 1 }, B2: { v: 2 }, C1: { f: '=SUMIF(A1:A2,"x",B1)' } } } } };
  const e = createEngine(model);
  assert.equal(e.value("s1", 0, 2), 3);
  model.sheets.s1.cells.B2 = { v: 5 };
  e.touch("s1", ["B2"]);
  assert.equal(e.value("s1", 0, 2), 6);
});

test("text that reads as a number", () => table([["12.5", " 7 ", "15%", "$1,200.50", "2026-12-10", "abc", ""]], [
  ["=VALUE(A1)", 12.5], ["=VALUE(B1)", 7], ["=VALUE(C1)", 0.15], ["=VALUE(D1)", 1200.5], ["=VALUE(E1)", 46366], ["=VALUE(F1)", "#VALUE!"], ["=VALUE(G1)", "#VALUE!"], ["=VALUE(TRUE)", "#VALUE!"], ["=VALUE(NA())", "#N/A"], ["=VALUE(H1)", 0],
  ["=A1+C1", 12.65], ["=SUM(A1:G1)", 0], ['=SUM("3",TRUE)', 4], ["=G1+1", "#VALUE!"], ["=H1+1", 1],
]));

test("a number joined into text, or opened in its editor, keeps its digits", () => {
  table([[8712345678906, 1 / 3, 46366.354166667, 0.1 + 0.2, -1234567.891]], [
    ['=A1&""', "8712345678906"], ['="No. "&A1', "No. 8712345678906"], ["=LEN(A1)", 13], ["=RIGHT(A1,4)", "8906"], ['=B1&""', "0.333333333333333"], ['=VALUE(C1&"")=C1', true],
    ['=D1&""', "0.3"], ['=E1&""', "-1234567.891"], ['=1E+20&""', "100000000000000000000"], ['=CONCAT(A1,"-",2)', "8712345678906-2"], ['=COUNTIF(C1:C1,">="&C1)', 1],
  ]);
  assert.deepEqual([[{ v: 8712345678906 }], [{ v: 0.123456789012 }], [{ v: 0.12345678901, fmt: "0%" }], [{ v: 0.07, fmt: "0%" }], [{ v: 1234.56789012 }, "nl-NL"]].map((a) => editText(...a)), ["8712345678906", "0.123456789012", "12.345678901%", "7%", "1234,56789012"]);
});

test("comparing and subtracting count 15 digits", () => table([[0.1, 0.2, 0.3], [null, "", "a"]], [
  ["=A1+B1=C1", true], ["=A1+B1>C1", false], ["=A1+B1<=C1", true], ["=A1+B1-C1", 0], ["=IF(1.1*3=3.3,1,2)", 1], ["=1-0.9-0.1", 0],
  ["=0.3=0.300000000001", false], ["=1E-20=0", false], ["=1E-20-0>0", true], ["=A2=0", true], ['=A2=""', true], ['=B2=0', false], ['="A"=C2', true], ["=2<TRUE", true], ['=2<"1"', true], ["=-2^2", 4], ["=2^3^2", 64],
]));

test("time formats: hours past 24, minutes after [h], parts of a second, days no calendar has", () => formats([
  [0.35416666, "[h]:mm", "8:30"], [1.0625, "[h]:mm", "25:30"], [7 / 24, "[h]:mm", "7:00"], [0.1 * 3, "[hh]:mm:ss", "07:12:00"], [0.02, "[mm]:ss", "28:48"], [0.001, "[s]", "86"], [2.5, "[h]", "60"],
  [1.0625, "h:mm", "1:30"], [1.5 / 86400, "mm:ss.0", "00:01.5"], [0.5, "h:mm AM/PM", "12:00 PM"], [0, "h:mm AM/PM", "12:00 AM"], [46366.999999, "m/d/yyyy h:mm", "12/10/2026 23:59"],
  [46366, "dd.mm.yyyy", "10.12.2026"], [46366, "mmm d", "Dec 10"], [1e9, "m/d/yyyy", "#NUM!"], [-1, "m/d/yyyy", "#NUM!"],
]));

const DAY = (v) => ({ v, fmt: "yyyy-mm-dd" }), CLOCK = (h, fmt = "hh:mm") => ({ v: h / 24, fmt }), AT = (v) => ({ v, fmt: "m/d/yyyy h:mm" }), EUR = (v) => ({ v, fmt: "€#,##0.00" });

test("date arithmetic shows a number of days or a date, whichever it is", () => {
  // row 1: a date, a later date, a number, a number in its own format
  const F = ["=TODAY()-A1", "=NOW()-A1", "=A1-TODAY()", "=B1-A1", "=B1-A1-1", "=A1+C1", "=C1+A1", "=D1+A1", "=A1-C1", "=A1-D1", "=(B1-A1)+A1", "=A1+A1", "=C1-A1", "=ABS(A1-B1)", '=IF(A1="","",TODAY()-A1)', "=MAX(0,B1-A1)", "=MAX(A1,B1)", "=EDATE(A1,1)-A1", "=ROUND(B1-A1,1)", "=(B1-A1)/7", "=IF(B1>A1,C1,0)"];
  shown([[DAY(46360), DAY(46367), 3, { v: 2, fmt: "#,##0" }], F], [
    ["A2", "6"], ["B2", "6.5"], ["C2", "-6"], ["D2", "7"], ["E2", "6"], ["F2", "2026-12-07"], ["G2", "2026-12-07"], ["H2", "2026-12-06"], ["I2", "2026-12-01"], ["J2", "2026-12-02"],
    ["K2", "2026-12-11"], ["L2", "92720"], ["M2", "-46357"], ["N2", "7"], ["O2", "6"], ["P2", "7"], ["Q2", "2026-12-11"], ["R2", "31"], ["S2", "7"], ["T2", "1"], ["U2", "3"],
  ]);
});

test("a time minus a time shows the time between them", () => shown([
  [CLOCK(9), CLOCK(17.5), CLOCK(22, "h:mm AM/PM"), CLOCK(6.25, "h:mm AM/PM"), AT(46360.375), AT(46361.75), DAY(46360), CLOCK(0.5)],
  ["=B1-A1", "=A1-B1", "=MOD(D1-C1,1)", "=1-C1+D1", "=F1-E1", "=E1-H1", "=G1+A1", "=E1-G1", "=(B1-A1)*24", "=B1-A1-H1", "=C1+A1", "=NOW()-E1"],
  ["=B1-A1", "=B1-A1", "=B1-A1", "=SUM(A3:C3)", "=SUM(B1,B1,B1)", "=AVERAGE(A1:B1)", "=ROUND((B1-A1)*24,2)", '=IF(A1="","",B1-A1)', { f: "=B1-A1", fmt: "0.00" }, "=SUMIF(A1:B1,\">0\")"],
  [{ v: 1 / 24, fmt: "hh:mm:ss" }, { v: 1.5 / 24, fmt: "hh:mm:ss" }, "=B4-A4"],
], [
  ["A2", "8:30"], ["B2", "-8:30"], ["C2", "8:15"], ["D2", "8:15 AM"], ["E2", "33:00"], ["F2", "12/4/2026 8:30"], ["G2", "2026-12-04"], ["H2", "0.375"], ["I2", "8.5"], ["J2", "8:00"], ["K2", "7:00 AM"], ["L2", "147:00"],
  ["D3", "25:30"], ["E3", "52:30"], ["F3", "13:15"], ["G3", "8.5"], ["H3", "8:30"], ["I3", "0.35"], ["J3", "26:30"], ["C4", "0:30:00"],
]));

test("a result's format comes from the cells its value comes from", () => {
  const rows = [["Day", "Cost", "n"], [DAY(46360), EUR(10), 2], [DAY(46361), EUR(20), 3],
    ['=SUMIF(A2:A3,">=2026-12-05",B2:B3)', '=SUMIFS(B2:B3,A2:A3,">0")', "=VLOOKUP(A2,A2:C3,2,FALSE)", "=VLOOKUP(A2,A2:C3,3,FALSE)", "=INDEX(A2:C3,2,2)", "=INDEX(A2:C3,MATCH(A3,A2:A3,0),3)", "=XLOOKUP(A2,A2:A3,B2:B3)", "=IF(A2>A3,B2,B3)", "=ROUND(B2*C2,1)", "=B2*C2", "=SUMIF(C2:C3,2,A2:A3)", "=IFS(A2>0,C2)"]];
  shown(rows, [["A4", "€20.00"], ["B4", "€30.00"], ["C4", "€10.00"], ["D4", "2"], ["E4", "€20.00"], ["F4", "3"], ["G4", "€10.00"], ["H4", "€20.00"], ["I4", "€20.00"], ["J4", "€20.00"], ["K4", "2026-12-04"], ["L4", "2"]]);
});

test("a length of time past a day opens in the editor as it is typed, a clock time as a time", () => {
  assert.deepEqual([editText({ v: 1.0625, fmt: "[h]:mm" }), editText({ v: 0.5, fmt: "hh:mm" }), editText({ v: 46360, fmt: "m/d/yyyy" })], ["25:30", "12:00", "2026-12-04"]);
});

test("a long range stops at its own last row", () => {
  const cells = { A1: { v: 1 }, A250000: { v: 2 }, A250001: { v: 4 }, A300000: { v: 8 } };
  const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {} }, sheets: { s1: { cells } } });
  assert.deepEqual([calc(e, "=SUM(A1:A250000)"), calc(e, "=SUM(A:A)"), calc(e, "=SUM(A2:A1048576)")], [3, 15, 14]);
});

test("SORT, FILTER, UNIQUE and SEQUENCE", () => {
  const e = sheet([["b", 2, 1], ["a", 2, 2], [null, null, null], ["c", -1, 3], ["B", 5, 4], ["=NA()", true, 5], ["=\"\"", "t", 6], [null, null, null]]);
  const list = (f) => { const v = e.evalText(`=TEXTJOIN("|",FALSE,IFERROR(${f},"!"))`, "s1", 5000, 50); return v && v.error ? v.error : v; };
  for (const [f, want] of [
    ["SORT(B1:B8)", "-1|2|2|5|t|TRUE||"], ["SORT(B1:B8,1,-1)", "TRUE|t|5|2|2|-1||"], ["SORT(A1:A5)", "a|b|B|c|"],
    ["SORT(A1:C2,2)", "b|2|1|a|2|2"], ["SORT(A1:C2,{2,1},{1,1})", "a|2|2|b|2|1"], ["SORT(A1:C2,{2,3},{1,-1})", "a|2|2|b|2|1"], ["SORT({3,1,2},1,1,TRUE)", "1|2|3"],
    ["FILTER(C1:C5,B1:B5>1)", "1|2|4"], ["FILTER(A1:C1,{1,0,1})", "b|1"], ["FILTER(A1:C2,{TRUE,FALSE,TRUE})", "b|1|a|2"], ['FILTER(C1:C5,B1:B5>99,"none")', "none"], ["FILTER(C1:C5,B1:B4>1)", "!"],
    ["UNIQUE(A1:A5)", "b|a||c"], ["UNIQUE(B1:B5,FALSE,TRUE)", "|-1|5"], ["SEQUENCE(2,3,0,-5)", "0|-5|-10|-15|-20|-25"], ["SEQUENCE(0)", "!"],
  ]) assert.equal(list(f), want, f);
  table([["x", null, '=""', 0, "=1/0"]], [["=COUNTA(A1:E1)", 4], ["=COUNT(A1:E1)", 1], ["=COUNTBLANK(A1:E1)", 2], ['=COUNT(1,"2","x",TRUE,{3,"4"})', 4]]);
});

test("text functions at their edges", () => table([["banana", null, 1234.5, "a.b+c"]], [
  ['=SUBSTITUTE(A1,"a","o",2)', "banona"], ['=SUBSTITUTE(A1,"a","o",9)', "banana"], ['=SUBSTITUTE(A1,"a","o",0)', "#VALUE!"], ['=SUBSTITUTE(A1,"A","o")', "banana"], ['=SUBSTITUTE(A1,"an","")', "ba"], ['=SUBSTITUTE(C1,4,"x")', "123x.5"],
  ["=RIGHT(A1,2.9)", "na"], ["=RIGHT(A1,0.5)", ""], ["=RIGHT(A1,99)", "banana"], ["=RIGHT(A1,-1)", "#VALUE!"], ["=LEFT(A1,2.9)", "ba"], ["=LEFT(B1,3)", ""], ["=MID(A1,2,3)", "ana"], ["=MID(A1,9,3)", ""], ["=MID(A1,0,3)", "#VALUE!"],
  ['=FIND("a",A1,3)', 4], ['=FIND("A",A1)', "#VALUE!"], ['=FIND("",A1)', 1], ['=FIND("",A1,9)', "#VALUE!"], ['=SEARCH("A",A1,3)', 4], ['=SEARCH("n?n",A1)', 3], ['=SEARCH(".b+",D1)', 2], ['=SEARCH("a",A1,9)', "#VALUE!"], ['=SEARCH("a",A1,2.7)', 2],
  ['=TEXT(B1,"0.00")', "0.00"], ['=TEXT("abc","0.00")', "abc"], ['=TEXT("2.675","0.00")', "2.68"], ['=TEXT(-1,"yyyy")', "#VALUE!"], ['=TEXT(TRUE,"0")', "TRUE"], ['=TEXT(1/0,"0")', "#DIV/0!"], ['=TEXT(46366,"dddd d mmmm yyyy")', "Thursday 10 December 2026"],
  ['=EXACT(NA(),"a")', "#N/A"], ['=EXACT("a","a")', true], ['=TEXTJOIN("-",TRUE,A1:C1)', "banana-1234.5"], ['=TEXTJOIN("-",FALSE,A1:C1)', "banana--1234.5"], ["=LEN(B1)", 0], ['=REPT("ab",2.9)', "abab"],
]));

test("dates: week types, ends of months, differences, working days, days that don't exist", () => table([[46366, null, "2026-12-25", "x"]], [
  ["=WEEKDAY(A1)", 5], ["=WEEKDAY(A1,2)", 4], ["=WEEKDAY(A1,3)", 3], ["=WEEKDAY(A1,11)", 4], ["=WEEKDAY(A1,12)", 3], ["=WEEKDAY(A1,16)", 6], ["=WEEKDAY(A1,17)", 5], ["=WEEKDAY(A1,4)", "#NUM!"], ["=WEEKDAY(-1)", "#NUM!"],
  ['=TEXT(EDATE("2024-01-31",1),"yyyy-mm-dd")', "2024-02-29"], ['=TEXT(EDATE("2026-03-31",-1),"yyyy-mm-dd")', "2026-02-28"], ['=TEXT(EDATE("2026-11-15",2),"yyyy-mm-dd")', "2027-01-15"], ["=EDATE(A1+0.75,0)", 46366], ["=EDATE(A1,1.9)", 46397], ["=EDATE(10,-5)", "#NUM!"],
  ['=TEXT(EOMONTH("2024-01-31",1),"yyyy-mm-dd")', "2024-02-29"], ['=TEXT(EOMONTH("2026-01-05",-1),"yyyy-mm-dd")', "2025-12-31"], ["=EOMONTH(-1,0)", "#NUM!"],
  ["=DATE(2026,14,1)=DATE(2027,2,1)", true], ["=DATE(2026,3,0)=DATE(2026,2,28)", true], ["=DATE(26,1,1)=DATE(1926,1,1)", true], ["=DATE(10000,1,1)", "#NUM!"], ["=YEAR(99999999)", "#NUM!"],
  ['=DATEDIF("2026-01-31","2026-03-01","MD")', 1], ['=DATEDIF("2026-01-15","2026-03-10","MD")', 23], ['=DATEDIF("2026-01-31","2026-03-01","M")', 1], ['=DATEDIF("2024-02-29","2026-02-28","Y")', 1], ['=DATEDIF("2025-12-15","2026-12-10","YM")', 11], ['=DATEDIF("2025-12-15","2026-12-10","YD")', 360],
  ["=DATEDIF(A1+0.9,A1+0.1,\"D\")", 0], ["=DATEDIF(A1+0.9,A1+1.1,\"D\")", 1], ['=DATEDIF(A1,A1-1,"D")', "#NUM!"], ['=DATEDIF(A1,A1+1,"Q")', "#NUM!"],
  ["=NETWORKDAYS(A1,A1+30)", 22], ["=NETWORKDAYS(A1+30,A1)", -22], ["=NETWORKDAYS(A1+2,A1+3)", 0], ["=NETWORKDAYS(A1,1E+15)", "#NUM!"], ["=NETWORKDAYS(A1,A1+30,A1:A1)", 21], ["=NETWORKDAYS(D1,A1)", "#VALUE!"],
  ["=MOD(-7,3)", 2], ["=MOD(7,-3)", -2], ["=MOD(5.5,2)", 1.5], ["=MOD(1,0)", "#DIV/0!"], ["=INT(-0.5)", -1], ["=INT(B1)", 0],
]));

test("the plain math functions over blanks, text numbers, booleans and errors", () => table([[3, 1], ["4", 2], [null, 3], [true, 4], [-5, 5], ["=1/0", 6]], [
  ["=SUM(A1:A5)", -2], ["=SUM(A1:A6)", "#DIV/0!"], ["=AVERAGE(A1:A5)", -1], ["=AVERAGE(A2:A3)", "#DIV/0!"], ["=MAX(A2:A3)", 0], ["=MIN(A1:A5)", -5], ["=MAX(A1:A5,TRUE,\"9\")", 9], ["=MEDIAN(A1:A5)", -1], ["=MEDIAN(1,2,3,4)", 2.5], ["=MEDIAN(A2:A3)", "#NUM!"],
  ["=PRODUCT(A1:A5)", -15], ["=PRODUCT(A2:A3)", 0], ["=LARGE(A1:A5,2)", -5], ["=LARGE(A1:A5,3)", "#NUM!"], ["=SMALL(B1:B6,0)", "#NUM!"], ["=SUMPRODUCT(A1:A5,B1:B5)", -22], ["=SUMPRODUCT(A1:A5,B1:B4)", "#VALUE!"], ["=SUMPRODUCT(A1:A6,B1:B6)", "#DIV/0!"],
  ["=COUNT(A1:A6)", 2], ["=COUNTA(A1:A6)", 5], ["=SUM(B5:B1)", 15], ["=SUM(B3:A1)", 9], ["=SQRT(-1)", "#NUM!"], ["=LN(0)", "#NUM!"], ["=POWER(-8,2)", 64], ["=ABS(A2)", 4], ["=EXP(1000)", "#NUM!"],
  ['=IFERROR(A6,"e")', "e"], ['=IFERROR(A3,"e")&"|"', "|"], ['=IFNA(A6,"e")', "#DIV/0!"], ['=AND(A1:A5)', true], ['=OR(A3:A3)', "#VALUE!"], ['=XOR(TRUE,TRUE,TRUE)', true], ['=NOT("x")', "#VALUE!"], ['=IF("true",1,2)', 1], ["=IF(A3,1,2)", 2], ["=IF(A6,1,2)", "#DIV/0!"], ['=IFS(FALSE,1)', "#N/A"], ["=CHOOSE(2.9,1,2,3)", 2], ["=CHOOSE(4,1,2,3)", "#VALUE!"],
]));

test("cells listed again by SORT, FILTER or UNIQUE keep each column's look: dates stay dates", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["2026-12-05", "$5.00", 1], ["2026-12-01", "$7.00", 2]] }, { op: "cells.set", at: "E1", values: [["=SORT(FILTER(A1:C2,C1:C2>0),1)"]] }]);
  const e = createEngine(m);
  assert.deepEqual([0, 1].map((r) => [4, 5, 6].map((c) => e.show("s1", r, c).text)), [["2026-12-01", "$7.00", "2"], ["2026-12-05", "$5.00", "1"]]);
});

test("text that reads as a number reads the same way in every function: a Dutch, German or French sheet has a decimal comma", () => {
  const cases = [
    ["=ROUND(A1,0)", 3], ["=ROUND(\"2,5\",0)", 3], ["=ROUNDUP(A1,0)", 3], ["=ROUNDDOWN(A1,0)", 2], ["=ROUND(1.26,\"1,0\")", 1.3], ["=MOD(A1,2)", 0.5], ["=POWER(A1,2)", 6.25],
    ["=LEFT(\"hallo\",A1)", "ha"], ["=RIGHT(\"hallo\",A1)", "lo"], ["=MID(\"hallo\",A1,A1)", "al"], ["=REPT(\"a\",A1)", "aa"], ["=FIND(\"l\",\"hallo\",A1)", 3], ["=SEARCH(\"l\",\"hallo\",A1)", 3],
    ["=CHOOSE(A1,\"a\",\"b\")", "b"], ["=LARGE(B1:B3,A1)", 1], ["=SMALL(B1:B3,A1)", 3], ["=INDEX(B1:B3,A1)", 2], ["=VLOOKUP(1,B1:C3,A1,FALSE)", "x"], ["=MATCH(2,B1:B3,\"0,0\")", 2],
    ["=DAY(EDATE(DATE(2026,A1,1),A1))", 1], ["=MONTH(EDATE(DATE(2026,A1,1),A1))", 4], ["=SUM(SEQUENCE(A1))", 3], ["=SUBSTITUTE(\"aaa\",\"a\",\"b\",A1)", "aba"],
  ];
  for (const locale of ["nl-NL", "de-DE", "fr-FR"]) table([["2,5", 1, "x"], [null, 2, "y"], [null, 3, "z"]], cases, locale);
  table([["2.5", 1, "x"], [null, 2, "y"], [null, 3, "z"]], cases.filter(([f]) => !/,5"|\.5"|,0"/.test(f)), "en-US");
});

// What typed text becomes: the value, and how the cell shows it. A cell opened and left as it is stays the same.
const typed = (cases, locale = "en-US") => {
  for (const [text, v, show] of cases) {
    const p = parseInput(text, locale);
    near(p.v, v, text);
    assert.equal(formatValue(p.v, p.fmt, locale).text, show, text);
    near(parseInput(editText({ v: p.v, fmt: p.fmt }, locale), locale).v, v, `${text}, opened again`);
  }
};

test("hours past 24 typed in a cell are a length of time, so they add up", () => {
  typed([["25:30", 1.0625, "25:30"], ["24:00", 1, "24:00"], ["100:15:30", 100.25833333333334 / 24, "100:15:30"], ["23:59", 1439 / 1440, "23:59"], ["25:75", "25:75", "25:75"], ["2026-12-10 25:30", "2026-12-10 25:30", "2026-12-10 25:30"]]);
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["8:00"], ["25:30"], ["=SUM(A1:A2)"]] }, { op: "cells.set", at: "A1", values: [["26:00"]] }]);
  const e = createEngine(m);
  assert.deepEqual([0, 1, 2].map((r) => e.show("s1", r, 0).text), ["26:00", "25:30", "51:30"]);
});

test("money typed without cents shows none, and a total of amounts shows cents when one of them has them", () => {
  typed([["$9,200", 9200, "$9,200"], ["$9,200.5", 9200.5, "$9,200.50"], ["$9,200.00", 9200, "$9,200.00"], ["-$40", -40, "-$40"], ["$.50", 0.5, "$0.50"], ["£0", 0, "£0"]]);
  typed([["€ 9.200", 9200, "€ 9.200"], ["9.200 €", 9200, "9.200 €"], ["9.200,50 €", 9200.5, "9.200,50 €"]], "nl-NL");
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["$9,200"], ["$350.75"], ["$100"], ["=SUM(A1:A3)"], ["=A1+A3"], ["=A1+A2"], ["=SUM(A1,A2)"], ["$7"], [3.5], ["=SUM(A3,A9)"], ["=AVERAGE(A1,A1,A3)"]] }, { op: "cells.set", at: "A8", values: [["$7.25"]] }]);
  const e = createEngine(m);
  assert.deepEqual([3, 4, 5, 6, 7, 9, 10].map((r) => e.show("s1", r, 0).text), ["$9,650.75", "$9,300", "$9,550.75", "$9,550.75", "$7.25", "$103.50", "$6,167"]);
});

test("an amount in brackets is a negative one, typed, pasted or kept as text", () => {
  typed([["(500)", -500, "-500"], ["($1,200.50)", -1200.5, "-$1,200.50"], ["$(40)", -40, "-$40"], ["(1,200)", -1200, "-1,200"], ["(5%)", -0.05, "-5%"], ["(0)", 0, "0"]]);
  typed([["(€ 1.200,50)", -1200.5, "-€ 1.200,50"], ["(2,5)", -2.5, "-2,5"]], "nl-NL");
  for (const t of ["(12-10-2026)", "(8:30)", "(see note 5)", "(500", "()", "(-5)", "(1)(2)", "tel (020) 5"]) assert.equal(parseInput(t).v, t);
  table([["(500)", 700]], [["=SUM(A1+B1)", 200], ["=VALUE(A1)", -500]]);
});

test("a loan's payment has cents though the loan has none, and an amount times a bare number has them when that has", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["$80,000"], ["=PMT(5%/12,60,-A1)"], ["=A1+A2"], ["$25"], [1.5], ["=A4*A5"], ["=A4*2"], ["$7.25"], ["=SUM(A7:A8)"]] }]);
  const e = createEngine(m);
  assert.deepEqual([1, 2, 5, 6, 8].map((r) => e.show("s1", r, 0).text), ["$1,509.70", "$81,509.70", "$37.50", "$50", "$57.25"]);
});
