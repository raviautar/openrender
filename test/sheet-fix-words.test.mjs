// What a text, a date and a name mean to the sheet, and how they show, as in Excel (or Google Sheets, where Excel has no
// such thing). One block for each thing that was wrong.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";
import { parseInput, formatValue, editText, toSerial } from "../viewer/sheet-format.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

const VALUE = "#VALUE!", d = toSerial;
const DAY = d(2026, 12, 10);      // Thursday
// [value, format, locale, how it shows]
const shows = (name, cases) => test(name, () => { for (const [v, f, l, want] of cases) assert.equal(formatValue(v, f, l).text, want, `${v} in ${f}, ${l}`); });

shows("names of months and days are the workbook's language's, or the one the format names", [
  [DAY, "dddd d mmmm yyyy", "nl-NL", "donderdag 10 december 2026"], [DAY, "ddd d mmm", "nl-NL", "do 10 dec"], [d(2026, 3, 1), "mmm yyyy", "nl-NL", "mrt 2026"],
  [d(2026, 3, 3), "d. mmmm yyyy", "de-DE", "3. M\u00e4rz 2026"], [DAY, "ddd, mmm", "de-DE", "Do, Dez"], [DAY, "dddd d mmmm yyyy", "fr-FR", "jeudi 10 d\u00e9cembre 2026"], [d(2026, 7, 14), "mmm", "fr-FR", "juil"],
  [DAY, "dddd d mmmm yyyy", "en-GB", "Thursday 10 December 2026"], [DAY, "ddd mmm mmmmm", "en-US", "Thu Dec D"],
  // Excel writes [$-413] into a file for Dutch, whatever the workbook's own language; F800 is the computer's own
  [DAY, "[$-413]dddd d mmmm yyyy;@", "en-US", "donderdag 10 december 2026"], [DAY, "[$-407]mmmm", "nl-NL", "Dezember"], [DAY, "[$-409]mmmm", "nl-NL", "December"], [DAY, "[$-nl-NL]ddd", "en-US", "do"],
  [DAY, "[$-410]dddd d mmmm", "en-US", "gioved\u00ec 10 dicembre"], [DAY, "[$-F800]mmmm", "nl-NL", "december"], [1234.5, "[$\u20ac-413] #,##0.00", "en-US", "\u20ac 1,234.50"],
  [DAY, "y yy yyy yyyy", "en-US", "26 26 2026 2026"],
]);
table("TEXT writes them in the workbook's language too", [[DAY]], [
  ["=TEXT(A1,\"d mmmm yyyy\")", "10 december 2026"], ["=TEXT(DATE(2026,5,1),\"d mmmm\")", "1 mei"], ["=TEXT(A1,\"[$-409]mmmm\")", "December"], ["=UPPER(TEXT(A1,\"ddd\"))", "DO"],
], { locale: "nl-NL" });

// [locale, what is typed, the day or time it is, how it shows]
const typed = (name, cases) => test(name, () => { for (const [l, t, v, want] of cases) { const p = parseInput(t, l); assert.equal(typeof p.v, "number", `${t}, ${l}`); assert.ok(Math.abs(p.v - v) < 1e-9, `${t}, ${l}: ${p.v}`); assert.equal(formatValue(p.v, p.fmt, l).text, want, `${t}, ${l}`); } });
typed("dates as they are written in files and by hand are dates, and keep their look", [
  ["en-US", "10-Dec-2026", DAY, "10-Dec-2026"], ["en-US", "10-Dec-26", DAY, "10-Dec-26"], ["en-US", "10-DEC-2026", DAY, "10-Dec-2026"], ["en-US", "05-Mar-26", d(2026, 3, 5), "05-Mar-26"], ["en-US", "10 Dec 26", DAY, "10 Dec 2026"],
  ["en-US", "10/Dec/2026", DAY, "10/Dec/2026"], ["en-US", "2026/12/10", DAY, "2026/12/10"], ["en-US", "2026/12/10 15:45", DAY + 0.65625, "2026/12/10 15:45"], ["en-US", "10-Dec-2026 3:45 PM", DAY + 0.65625, "10-Dec-2026 3:45 PM"],
  ["nl-NL", "10-mei-26", d(2026, 5, 10), "10-mei-26"], ["nl-NL", "3 maart 2026", d(2026, 3, 3), "3 mrt 2026"], ["de-DE", "3. M\u00e4rz 2026", d(2026, 3, 3), "3. Mrz 2026"], ["de-DE", "10. Dezember 2026", DAY, "10. Dez 2026"],
  ["fr-FR", "3 f\u00e9vrier 2026", d(2026, 2, 3), "3 f\u00e9vr 2026"], ["fr-FR", "1 avril 2026", d(2026, 4, 1), "1 avr 2026"], ["fr-FR", "15 ao\u00fbt 2026", d(2026, 8, 15), "15 ao\u00fbt 2026"], ["fr-FR", "14 juillet 2026", d(2026, 7, 14), "14 juil 2026"],
  ["en-US", "3 PM", 0.625, "3:00 PM"], ["en-US", "2026-12-10 15:45:30.123", DAY + 56730.123 / 86400, "2026-12-10 15:45"],
]);
typed("a year in two figures: 30 to 99 are 1930 to 1999, as Excel reads them", [
  ["en-US", "3/4/45", d(1945, 3, 4), "3/4/1945"], ["en-US", "7/1/38", d(1938, 7, 1), "7/1/1938"], ["en-US", "3/4/29", d(2029, 3, 4), "3/4/2029"], ["en-US", "3/4/30", d(1930, 3, 4), "3/4/1930"], ["nl-NL", "3-4-45", d(1945, 4, 3), "3-4-1945"],
]);
test("codes, versions, scores and half dates stay as they are typed", () => {
  for (const l of ["en-US", "nl-NL", "de-DE", "fr-FR"]) for (const t of ["1-2", "1/2", "3-5", "3/2026", "Dec-26", "mei 2026", "MARCH1", "MAR-12", "2024.10.1", "4 marathons 2026", "10 marks 26", "A-10-Dec-2026", "10-Dec-2026-B", "30-Feb-2026", "2026/13/45", "12 a", "3 p", "25 PM", "007", "05", "1.2.3", "1 of 2", "Room 3 PM", "2026-W12"]) assert.equal(parseInput(t, l).v, t, `${t}, ${l}`);
  assert.equal(parseInput("10.1.12", "en-US").v, "10.1.12");
});
table("a date in text is a day in every formula and condition", [["10-Dec-2026", 100], ["2026/12/11", 50], ["12/12/2026", 25], ["31-Jan-2026", 7], ["March"]].map((row) => row.map((x) => parseInput(String(x)))), [
  ["=YEAR(A1)", 2026], ["=A1+1", DAY + 1], ["=EDATE(A4,1)", d(2026, 2, 28)], ["=VALUE(\"1-Mar-2026\")", d(2026, 3, 1)], ["=VALUE(\"3 PM\")", 0.625], ["=TEXT(\"10-Dec-2026\",\"yyyy-mm-dd\")", "2026-12-10"],
  ["=SUMIFS(B1:B4,A1:A4,\">=2026-12-01\")", 175], ["=SUMIFS(B1:B4,A1:A4,\">=1-Dec-2026\",A1:A4,\"<1-Jan-2027\")", 175], ["=COUNTIF(A1:A5,\">=1-Dec-2026\")", 3], ["=COUNTIF(A1:A5,\"10-Dec-2026\")", 1],
  // from a month's name to its number, the usual way, and the other ones
  ["=MONTH(1&A5)", 3], ["=MONTH(A5&1)", 3], ["=MONTH(A5&\" 1\")", 3], ["=MONTH(\"5-Jul\")", 7], ["=DATEVALUE(A5&\" 1, 2026\")", d(2026, 3, 1)], ["=ISDATE(\"10-Dec-2026\")", true],
  // a score or a half is none
  ["=\"3-5\"+1", VALUE], ["=\"1/2\"*2", VALUE], ["=MONTH(\"hello 5\")", VALUE],
]);
table("a number in text counts with its zeros in front", [["20260503", "05"], ["2026-05-03", "INV-0042"], ["(5)", "1 1/2"], ["5", 5]], [
  ["=DATE(LEFT(A1,4),MID(A1,5,2),RIGHT(A1,2))", d(2026, 5, 3)], ["=VALUE(B1)", 5], ["=B1+1", 6], ["=--B1", 5], ["=VALUE(MID(A2,6,2))", 5], ["=VALUE(RIGHT(B2,4))", 42], ["=TIME(\"09\",\"05\",\"00\")", 545 / 1440],
  ["=SUM(--TEXTSPLIT(\"01,02\",\",\"))", 3], ["=TEXT(RIGHT(B2,4)+1,\"0000\")", "0043"], ["=VALUE(A3)", -5], ["=VALUE(B3)", 1.5], ["=VALUE(\"0x1F\")", VALUE], ["=VALUE(\"\")", VALUE],
  // a condition keeps the code 05 apart from the number 5, and a sum over cells leaves both texts out
  ["=COUNTIF(B1,5)", 0], ["=COUNTIF(A4:B4,5)", 2], ["=SUM(A1:B4)", 5],
]);
for (const [locale, cases] of [
  ["nl-NL", [["3 maart 2026", d(2026, 3, 3)], ["2 mei 2026", d(2026, 5, 2)], ["9 okt 2026", d(2026, 10, 9)]]], ["de-DE", [["10. Dezember 2026", DAY], ["3. M\u00e4rz 2026", d(2026, 3, 3)], ["1. Mai 2026", d(2026, 5, 1)]]],
  ["fr-FR", [["10 d\u00e9cembre 2026", DAY], ["15 ao\u00fbt 2026", d(2026, 8, 15)]]],
]) table(`DATEVALUE reads the month names of ${locale}`, [], cases.map(([t, v]) => [`=DATEVALUE("${t}")`, v]), { locale });
test("a text's number is read in its own workbook's language, whatever another one read before", () => {
  for (const [first, then, t, f, want] of [["nl-NL", "en-US", "1.234", "=ROUND(A1,2)", 1.23], ["en-US", "nl-NL", "6.789", "=ROUND(A1,0)", 6789], ["nl-NL", "en-US", "3/4/2026", "=MOD(A1,100000)", d(2026, 3, 4)], ["nl-NL", "en-US", "5.678", "=POWER(A1,1)", 5.678]]) {
    calc(sheet([[t]], first), f);
    assert.equal(calc(sheet([[t]], then), f), want, `${f} on ${t} in ${then} after ${first}`);
  }
});

table("an empty cell is day 0 of January 1900, as in Excel, so it is in no December", [[null, DAY], [null, d(2026, 1, 5)]], [
  ["=MONTH(A1)", 1], ["=YEAR(A1)", 1900], ["=DAY(A1)", 0], ["=SUMPRODUCT(--(MONTH(A1:B2)=12))", 1], ["=TEXT(A1,\"mmmm\")", "January"], ["=TEXT(A1,\"yyyy-mm-dd\")", "1900-01-00"], ["=HOUR(A1)", 0], ["=TEXT(0.75,\"hh:mm\")", "18:00"],
]);

table("letters with accents stand with their letter, not after z", [["Frank", 1], ["\u00c9mile", 2], ["Eline", 3], ["Zoe", 4], ["zebra", 5], ["\u00d6zil", 6], ["Olga", 7]], [
  ["=TEXTJOIN(\" \",TRUE,SORT(A1:A7))", "Eline \u00c9mile Frank Olga \u00d6zil zebra Zoe"], ["=TEXTJOIN(\" \",TRUE,SORT(A1:A7,1,-1))", "Zoe zebra \u00d6zil Olga Frank \u00c9mile Eline"], ["=TEXTJOIN(\"\",TRUE,SORTBY(B1:B7,A1:A7))", "3217654"],
  ["=\"\u00c9mile\"<\"Frank\"", true], ["=\"\u00e9\"=\"e\"", false], ["=\"\u00e9\">\"e\"", true], ["=\"\u00e9\"=\"\u00c9\"", true], ["=\"stra\u00dfe\"<\"strasze\"", true], ["=\"_a\"<\"a\"", true], ["=\"a-b\"<\"ab\"", true],
]);

for (const [locale, rows, cases] of [
  ["nl-NL", [[DAY + 0.65625, 1234.567]], [
    ["dd-mm-jjjj", "10-12-2026"], ["d mmmm jjjj", "10 december 2026"], ["jj", "26"], ["jjjjmmdd", "20261210"], ["uu:mm", "15:45"], ["[u]:mm", "1112799:45"], ["dd-mm-yyyy hh:mm", "10-12-2026 15:45"], ["yyyy-mm-ddThh:mm", "2026-12-10T15:45"],
    ["0,00", "1234,57", 1], ["#.##0,00", "1.234,57", 1], ["\u20ac #.##0,00;[Rood]-\u20ac #.##0,00", "\u20ac 1.234,57", 1], ["#.##0", "1.235", 1], ["#.###", "1.235", 1], ["0,0E+00", "1,2E+03", 1], ["Standaard", "1234,567", 1],
    // the English codes, as files and agents have them
    ["#,##0.00", "1.234,57", 1], ["#,##0", "1.235", 1], ["0.00", "1234,57", 1], ["0.0,", "1,2", 1],
  ]],
  ["de-DE", [[DAY, 1234.567]], [["TT.MM.JJJJ", "10.12.2026"], ["TTTT, T. MMMM JJJJ", "Donnerstag, 10. Dezember 2026"], ["JJJJMMTT", "20261210"], ["#.##0,00 \u20ac", "1.234,57 \u20ac", 1], ["dd.mm.yyyy", "10.12.2026"]]],
  ["fr-FR", [[DAY, 1234.567]], [["jj/mm/aaaa", "10/12/2026"], ["jjjj j mmmm aaaa", "jeudi 10 d\u00e9cembre 2026"], ["0,00", "1234,57", 1], ["dd/mm/yyyy", "10/12/2026"]]],
  // in an English book only what an English code cannot be
  ["en-US", [[DAY, 1234.567]], [["dd-mm-jjjj", "10-12-2026"], ["TT.MM.JJJJ", "10.12.2026"], ["#.##0,00", "1,234.57", 1], ["0,00", "1,235", 1], ["#.##0", "1234.567", 1], ["mmmm d at h:mm", "December 10 at 0:00"]]],
]) table(`TEXT reads the codes Excel has in ${locale}`, rows, cases.map(([f, want, col = 0]) => [`=TEXT(${"AB"[col]}1,"${f}")`, want]), { locale });
table("TEXT with an empty format is empty", [[5, null]], [["=TEXT(A1,\"\")", ""], ["=TEXT(A1,B1)", ""]]);

table("XLOOKUP says #VALUE! for ranges that don't lie beside each other, where it gave another row's figure", [[1, "a", 10], [2, "b", 20], [3, "c", 30]], [
  ["=XLOOKUP(2,A1:A3,B1:B2)", VALUE], ["=XLOOKUP(2,A1:B3,C1:C3)", VALUE], ["=XLOOKUP(2,A1:A3,C2:C4)", 30], ["=XLOOKUP(2,A1:A3,B1:B3,,3)", VALUE], ["=XLOOKUP(2,A1:A3,B1:B3,,0,0)", VALUE], ["=XLOOKUP(2,A1:A3,A1:C1)", VALUE],
  ["=XLOOKUP(2,A1:A3,B1:C3)", [["b", 20]]], ["=XLOOKUP(\"b\",A2:C2,A3:C3)", "c"], ["=XLOOKUP(2,A:A,C:C)", 20], ["=XLOOKUP(1,(A:A=3)*(B:B=\"c\"),C:C)", 30], ["=XLOOKUP(9,A1:A3,B1:B3,\"none\")", "none"], ["=XLOOKUP(1,A1,B1:C1)", [["a", 10]]],
  ["=MATCH(2,A1:C3,0)", "#N/A"], ["=MATCH(2,A1:A3,0)", 2], ["=MATCH(\"b\",A2:C2,0)", 2], ["=MATCH(20,C:C,0)", 2],
]);
table("TEXTJOIN goes through several texts to put between; PROPER writes O'Neil and It's; LEFT and RIGHT of an empty cell are empty", [["john o'neil", null, ", "], [";", ","]], [
  ["=TEXTJOIN({\",\",\";\"},TRUE,1,2,3,4)", "1,2;3,4"], ["=TEXTJOIN(A2:B2,TRUE,\"a\",\"b\",\"\",\"c\")", "a;b,c"], ["=TEXTJOIN(C1,TRUE,\"a\",\"b\")", "a, b"], ["=TEXTJOIN(,TRUE,\"a\",\"b\")", "ab"], ["=TEXTJOIN(NA(),TRUE,\"a\")", "#N/A"],
  ["=PROPER(A1)", "John O'Neil"], ["=PROPER(\"d'angelo\")", "D'Angelo"], ["=PROPER(\"it's ANNE-marie's\")", "It's Anne-Marie's"], ["=PROPER(\"\u00e9mile o\u2019brien\")", "\u00c9mile O\u2019Brien"],
  ["=LEFT(A1,B1)", ""], ["=RIGHT(A1,B1)", ""], ["=LEFT(A1)", "j"], ["=RIGHT(A1)", "l"],
]);

const SOLD = [["Region", "Product", "Year", "Amount", "Units"], ["East", "Pen", 2025, 10, 1], ["East", "Ink", 2026, 30, 2], ["West", "Ink", 2025, 20, 3], ["West", "Pen", 2026, 100, 4]];
table("PIVOTBY's PERCENTOF is of the column, or of what relative_to asks for", SOLD, [
  ["=PIVOTBY(A2:A5,C2:C5,D2:D5,PERCENTOF)", [["", 2025, 2026, "Total"], ["East", 10 / 30, 30 / 130, 0.25], ["West", 20 / 30, 100 / 130, 0.75], ["Total", 1, 1, 1]]],
  ["=PIVOTBY(A2:A5,C2:C5,D2:D5,PERCENTOF,0,0,,0,,,1)", [["", 2025, 2026], ["East", 0.25, 0.75], ["West", 20 / 120, 100 / 120]]],
  ["=PIVOTBY(A2:A5,C2:C5,D2:D5,LAMBDA(part,all,SUM(part)/SUM(all)),0,0,,0,,,2)", [["", 2025, 2026], ["East", 10 / 160, 30 / 160], ["West", 20 / 160, 100 / 160]]],
  // of the group of rows, and of the group of columns, a cell stands in
  ["=PIVOTBY(A2:B5,{1;1;1;1},D2:D5,PERCENTOF,0,2,,0,,,4)", [["", "", 1], ["East", "Ink", 0.75], ["East", "Pen", 0.25], ["East", "", 0.25], ["West", "Ink", 20 / 120], ["West", "Pen", 100 / 120], ["West", "", 0.75], ["Grand Total", "", 1]]],
  ["=PIVOTBY({1;1;1;1},A2:B5,D2:D5,PERCENTOF,0,0,,0,,,3)", [["", "East", "East", "West", "West"], ["", "Ink", "Pen", "Ink", "Pen"], [1, 0.75, 0.25, 20 / 120, 100 / 120]]],
  ["=PIVOTBY(A2:A5,C2:C5,D2:D5,PERCENTOF,,,,,,,5)", VALUE],
]);
table("GROUPBY and PIVOTBY give every function and every column of values, each with its name", SOLD, [
  ["=GROUPBY(A2:A5,D2:D5,HSTACK(COUNT,SUM))", [["", "COUNT", "SUM"], ["East", 2, 40], ["West", 2, 120], ["Total", 4, 160]]],
  ["=GROUPBY(A2:A5,D2:D5,VSTACK(COUNT,SUM),,0)", [["East", "COUNT", 2], ["East", "SUM", 40], ["West", "COUNT", 2], ["West", "SUM", 120]]],
  ["=GROUPBY(A2:A5,D2:D5,VSTACK(HSTACK(COUNT,SUM),{\"How many\",\"Sold\"}),,0)", [["", "How many", "Sold"], ["East", 2, 40], ["West", 2, 120]]],
  ["=GROUPBY(A1:A5,D1:E5,HSTACK(COUNT,SUM),3,0)", [["", "Amount", "Units", "Amount", "Units"], ["Region", "COUNT", "COUNT", "SUM", "SUM"], ["East", 2, 2, 40, 3], ["West", 2, 2, 120, 7]]],
  ["=GROUPBY(A2:A5,D2:D5,HSTACK(SUM,LAMBDA(x,MAX(x))),,0)", [["", "SUM", "CUSTOM"], ["East", 40, 30], ["West", 120, 100]]], ["=GROUPBY(A2:A5,D2:D5,{1,2})", VALUE],
  ["=PIVOTBY(A2:A5,C2:C5,D2:D5,HSTACK(SUM,COUNT))", [["", 2025, 2025, 2026, 2026, "Total", "Total"], ["", "SUM", "COUNT", "SUM", "COUNT", "SUM", "COUNT"], ["East", 10, 1, 30, 1, 40, 2], ["West", 20, 1, 100, 1, 120, 2], ["Total", 30, 2, 130, 2, 160, 4]]],
  ["=PIVOTBY(A1:A5,C1:C5,D1:E5,SUM,3,0,,0)", [["", 2025, 2025, 2026, 2026], ["Region", "Amount", "Units", "Amount", "Units"], ["East", 10, 1, 30, 2], ["West", 20, 3, 100, 4]]],
  ["=PIVOTBY(A2:A5,,D2:D5,HSTACK(COUNT,SUM),,0)", [["", "COUNT", "SUM"], ["East", 2, 40], ["West", 2, 120]]],
]);
table("GROUPBY shows the names it found by itself only with several fields, as in Excel", SOLD, [
  ["=GROUPBY(A1:A5,D1:D5,SUM)", [["East", 40], ["West", 120], ["Total", 160]]], ["=GROUPBY(A1:A5,D1:D5,SUM,3)", [["Region", "Amount"], ["East", 40], ["West", 120], ["Total", 160]]],
  ["=GROUPBY(A1:B5,D1:D5,SUM,,0)", [["Region", "Product", "Amount"], ["East", "Ink", 30], ["East", "Pen", 10], ["West", "Ink", 20], ["West", "Pen", 100]]],
]);

test("a date or an amount shows as one through LET, SWITCH, LOOKUP, TAKE, DROP and SUBTOTAL", () => {
  const D = (v) => ({ v, fmt: "yyyy-mm-dd" }), T = (h) => ({ v: h / 24, fmt: "hh:mm" }), M = (v) => ({ v, fmt: "\u20ac#,##0.00" });
  const cases = [["=LET(d,A1,d+1)", "2026-12-11"], ["=LET(a,A1,b,A2,b-a)", "21"], ["=LET(d,A1,YEAR(d))", "2026"], ["=LET(t,SUM(B1:B2),r,0.1,t*r)", "\u20ac3.00"], ["=LET(a,B1,a,C1,a)", "5"], ["=SWITCH(3,1,B1,B2)", "\u20ac20.00"], ["=SWITCH(2,1,A1,2,B1)", "10"],
    ["=LOOKUP(2,1/(A1:A2<>\"\"),A1:A2)", "2026-12-31"], ["=TAKE(A1:C2,-1,1)", "2026-12-31"], ["=TAKE(A1:C2,1,-2)", "\u20ac10.00"], ["=DROP(A1:C2,,1)", "\u20ac10.00"], ["=DROP(SORT(A1:C2),1)", "2026-12-31"], ["=TAKE(A1:C2,1,-1)", "5"],
    ["=SUBTOTAL(9,B1:B2)", "\u20ac30.00"], ["=SUBTOTAL(4,A1:A2)", "2026-12-31"], ["=SUBTOTAL(103,A1:A2)", "2"], ["=SUBTOTAL(109,D1:D2)", "29:00"], ["=AGGREGATE(9,6,B1:B2)", "\u20ac30.00"]];
  const e = sheet([[D(DAY), M(10), 5, T(20)], [D(DAY + 21), M(20), 6, T(9)], ...cases.flatMap(([f]) => [[null, null, null, null, null, f], [null], [null]])]);
  cases.forEach(([f, want], i) => assert.equal(e.show("s1", 2 + i * 3, 5).text, want, f));
});
test("a cell with 0 in a date's format is edited as 0, so Enter leaves it a number", () => {
  for (const [v, want] of [[0, "0"], [0.5, "0.5"], [DAY, "2026-12-10"]]) assert.equal(editText({ v, fmt: "d/m/yyyy" }), want);
  assert.equal(editText({ v: 0.5, fmt: "hh:mm" }), "12:00");
});

// words or days, typed one under the other and filled n further
function filled(locale, typed, n) {
  const m = { book: { ...emptyBook(), locale }, sheets: { s1: emptySheet() } }, k = typed.length;
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: typed.map((w) => [w]) }, { op: "cells.fill", sheet: "s1", from: `A1:A${k}`, to: `A1:A${k + n}` }]);
  return Array.from({ length: n }, (_, i) => { const { v } = m.sheets.s1.cells[`A${k + 1 + i}`]; return typeof v === "number" ? formatValue(v, "yyyy-mm-dd").text : v; }).join(" ");
}
test("days and months fill on in the workbook's language, and in English", () => {
  for (const [l, typed, want] of [["nl-NL", ["januari"], "februari maart april"], ["nl-NL", ["Mrt"], "Apr Mei Jun"], ["nl-NL", ["ma"], "di wo do"], ["de-DE", ["Dienstag"], "Mittwoch Donnerstag Freitag"], ["fr-FR", ["f\u00e9vrier"], "mars avril mai"],
    ["nl-NL", ["Monday"], "Tuesday Wednesday Thursday"], ["en-US", ["DEC"], "JAN FEB MAR"], ["en-US", ["Jan", "Mar"], "May Jul Sep"], ["en-US", ["April", "May"], "June July August"], ["en-US", ["maandag"], "maandag maandag maandag"]]) assert.equal(filled(l, typed, 3), want, typed.join(", "));
});
test("1 January and 1 February fill on with 1 March, not with the day 31 days on", () => {
  for (const [typed, want] of [[["2026-01-01", "2026-02-01"], "2026-03-01 2026-04-01 2026-05-01"], [["2026-01-31", "2026-02-28"], "2026-03-31 2026-04-30 2026-05-31"], [["2026-01-15", "2027-01-15"], "2028-01-15 2029-01-15 2030-01-15"], [["2026-01-01", "2026-04-01", "2026-07-01"], "2026-10-01 2027-01-01 2027-04-01"],
    [["2026-01-01", "2026-01-08"], "2026-01-15 2026-01-22 2026-01-29"], [["2026-01-30"], "2026-01-31 2026-02-01 2026-02-02"]]) assert.equal(filled("en-US", typed, 3), want, typed.join(", "));
});
