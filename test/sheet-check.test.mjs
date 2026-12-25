// What a cell may hold (viewer/sheet-check.js): Excel's Data validation, kept with the sheet's rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet, sheetText } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { checkAt, checkWords, fits } from "../viewer/sheet-check.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip } from "../lib/zip.mjs";

const book = (rows, rules) => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...rules.map(([range, rule]) => ({ op: "cf.add", range, rule: { kind: "check", ...rule } }))]);
  return m;
};
const ok = (m, r, c) => { const e = createEngine(m), k = checkAt(m.sheets.s1, r, c); return k ? fits(k.rule, e.value("s1", r, c), r, c, (t, rr, cc) => e.evalText(t, "s1", rr, cc)) : null; };

test("what fits each kind, as Excel decides it", () => {
  const no = () => null, holds = (rule, v) => fits({ kind: "check", ...rule }, v, 0, 0, no);
  const cases = [
    [{ holds: "whole", op: "between", value: 1, value2: 100 }, [[1, true], [100, true], [0, false], [101, false], [5.5, false], ["5", false], ["", true], [null, true], [true, false]]],
    [{ holds: "whole", op: "between", value: 100, value2: 1 }, [[50, true]]],
    [{ holds: "whole", op: "not between", value: 1, value2: 9 }, [[5, false], [1, false], [10, true]]],
    [{ holds: "number", op: "<=", value: 0.3 }, [[0.1 + 0.2, true], [0.31, false]]],
    [{ holds: "number", op: "=", value: 0.3 }, [[0.1 + 0.2, true]]],
    [{ holds: "number", op: "<>", value: 0 }, [[0, false], [-1, true]]],
    [{ holds: "number" }, [[-4.5, true], ["n/a", false]]],
    [{ holds: "date", op: ">", value: 46023 }, [[46023, false], [46023.5, true], ["soon", false]]],
    [{ holds: "length", op: "<=", value: 3 }, [["abc", true], ["abcd", false], [1234, false], ["a🙂b", true]]],
  ];
  for (const [rule, list] of cases) for (const [v, want] of list) assert.equal(holds(rule, v), want, `${JSON.stringify(rule)} ${JSON.stringify(v)}`);
  assert.equal(holds({ holds: "whole", op: ">", value: 5 }, { error: "#DIV/0!" }), true, "an error is said by itself");
});

test("a bound can be a cell of its own row, and a formula of one's own", () => {
  const m = book([["Order", "Sent", "Code"], [10, 12, "a"], [10, 8, "a"], [10, 9, "b"]], [["B2:B4", { holds: "number", op: "<=", value: "=A2" }], ["C2:C4", { holds: "formula", value: "=COUNTIF($C$2:$C$4,C2)=1" }]]);
  assert.deepEqual([1, 2, 3].map((r) => ok(m, r, 1)), [false, true, true]);
  assert.deepEqual([1, 2, 3].map((r) => ok(m, r, 2)), [false, false, true]);
  // rows go in above: the check and what it compares with go along
  applySheetOps(m, [{ op: "rows.insert", at: 1, count: 2 }]);
  assert.deepEqual([3, 4, 5].map((r) => ok(m, r, 1)), [false, true, true]);
  assert.equal(ok(m, 1, 1), null);
});

test("it colours nothing, is said in words, and a page from before it keeps it", () => {
  const m = book([[150]], [["A1:A9", { holds: "whole", op: "between", value: 1, value2: 100, refuse: true, words: "1 to 100, please" }]]), S = m.sheets.s1, e = createEngine(m);
  const look = { value: (r, c) => e.value("s1", r, c), evalAt: () => null, text: () => "150", mix: () => "#fff" };
  assert.equal(lookOf(prepareRules(S, { value: look.value, bounds: e.bounds("s1") }), 0, 0, look), null);
  assert.equal(checkWords(S.cf[0].rule), "a whole number from 1 to 100");
  assert.deepEqual(normalizeSheet(JSON.parse(sheetText(S))).cf, S.cf);
  for (const [rule, want] of [[{ holds: "date", op: ">=", value: 1 }, "a date from 1 on"], [{ holds: "length", op: "<=", value: 5 }, "text of at most 5 letters"], [{ holds: "number", op: ">", value: "=B1" }, "a number over B1"]]) assert.equal(checkWords(rule), want);
});

test("one that can't be a check is refused with how to write it", () => {
  for (const [rule, re] of [[{}, /holds: whole/], [{ holds: "whole", op: "near", value: 1 }, /op is one of/], [{ holds: "whole", op: "between", value: 1 }, /value and value2/], [{ holds: "date", op: ">", value: "soon" }, /not "soon"/], [{ holds: "formula", value: "=SUM(" }, /can't be read/]]) assert.throws(() => book([[1]], [["A1", rule]]), re);
});

const RULES = [
  ["A2:A9", { holds: "whole", op: "between", value: 1, value2: 100, refuse: true, words: "Between 1 & 100\nplease", title: "No" }], ["B2:B9", { holds: "date", op: ">=", value: "1 Jan 2026" }],
  ["C:C", { holds: "length", op: "<=", value: 5, ask: "Short" }], ["D2:D9", { holds: "number", op: "<=", value: "=A2" }], ["E2:E9", { holds: "formula", value: "=COUNTIF($E$2:$E$9,E2)=1" }], ["F2:F9", { holds: "date" }], ["G2:G9", { holds: "number" }], ["H2:H9", { holds: "time", op: "not between", value: 0.5, value2: 0.75 }],
];
test("out to Excel and in again they are the same", () => {
  const m = book([["n"], [5]], RULES), e = createEngine(m), left = [];
  const back = readXlsx(xlsx(m, { value: (s, r, c) => e.value(s, r, c), engine: e, left }));
  const plain = (S) => S.cf.map(({ range, rule }) => ({ range, rule }));
  assert.deepEqual(plain(back.sheets[back.book.sheets[0].id]), plain(m.sheets.s1));
  assert.deepEqual([left, back.left], [[], []]);
});

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const file = (rest, second = "") => zip([
  ["[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`],
  ["_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ["xl/workbook.xml", `<workbook ${NS}><sheets><sheet name="In" sheetId="1" r:id="r1"/><sheet name="Lists" sheetId="2" r:id="r2"/></sheets></workbook>`],
  ["xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1, 2].map((n) => `<Relationship Id="r${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}</Relationships>`],
  ["xl/worksheets/sheet1.xml", `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>${rest}</worksheet>`],
  ["xl/worksheets/sheet2.xml", `<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>North</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>South</t></is></c></row></sheetData>${second}</worksheet>`],
].map(([name, data]) => ({ name, data })));
test("as Excel writes them: several ranges, a relative cell, and those that read another tab", () => {
  const m = readXlsx(file(`<dataValidations count="3"><dataValidation type="decimal" operator="greaterThan" allowBlank="1" showErrorMessage="1" error="More than last year" sqref="C3:C5 E3"><formula1>B3</formula1></dataValidation>
    <dataValidation type="whole" errorStyle="information" showErrorMessage="1" sqref="A1"><formula1>1</formula1><formula2>9</formula2></dataValidation><dataValidation type="whole" sqref="G1:G2"><formula1>1</formula1></dataValidation></dataValidations>
    <extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:dataValidations count="2" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:dataValidation type="list" allowBlank="1"><x14:formula1><xm:f>Lists!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>D1:D2</xm:sqref></x14:dataValidation>
    <x14:dataValidation type="whole" operator="lessThan"><x14:formula1><xm:f>Lists!$B$1</xm:f></x14:formula1><xm:sqref>F1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>`)), S = m.sheets[m.book.sheets[0].id];
  assert.deepEqual(S.cf.map(({ range, rule: { holds, op, value, value2, at, refuse, words } }) => [range, holds, op, value, value2 ?? null, at ?? null, !!refuse, words ?? null]), [
    ["C3:C5", "number", ">", "=B3", null, "C3", true, "More than last year"], ["E3", "number", ">", "=D3", null, "E3", true, "More than last year"], ["A1", "whole", "between", 1, 9, null, false, null], ["F1", "whole", "<", "=Lists!$B$1", null, "F1", false, null]]);
  assert.deepEqual(S.cells.D2.options.map((o) => o.label), ["North", "South"], "a list on another tab, as Excel 2010 keeps it");
  assert.deepEqual(m.left.map((x) => x.what), ["The check on what a cell may hold on “In” (G1:G2)"]);
});
