// What a cell may hold (viewer/sheet-check.js): Excel's Data validation, kept with the sheet's rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { checkAt, checkWords, fits, listOf } from "../viewer/sheet-check.js";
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
  assert.deepEqual(S.cf.filter((f) => f.rule.kind === "check").map(({ range, rule: { holds, op, value, value2, at, refuse, words } }) => [range, holds, op, value, value2 ?? null, at ?? null, !!refuse, words ?? null]), [
    ["C3:C5", "number", ">", "=B3", null, "C3", true, "More than last year"], ["E3", "number", ">", "=D3", null, "E3", true, "More than last year"], ["A1", "whole", "between", 1, 9, null, false, null], ["F1", "whole", "<", "=Lists!$B$1", null, "F1", false, null]]);
  assert.deepEqual(S.cf.at(-1), { id: "l1x", range: "D1:D2", rule: { kind: "list", value: "=Lists!$A$1:$A$2", at: "D1" } }, "a list on another tab, as Excel 2010 keeps it");
  assert.deepEqual(m.left.map((x) => x.what), ["The check on what a cell may hold on “In” (G1:G2)"]);
});

// ---------- a dropdown whose options stand in cells

const LIST = { kind: "list", value: "Lists!A2:A4", refuse: true };
const lists = (rule = LIST) => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "sheet.add", name: "Lists", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Kind"], ["Food"], ["Rent"], ["Travel"]] }, { op: "cells.set", at: "A1", values: [["Kind"], ["Food"], ["Tax"]] }, { op: "cf.add", range: "A2:A40", rule }]);
  return m;
};
const offers = (m, r = 1, c = 0) => { const e = createEngine(m), k = checkAt(m.sheets.s1, r, c); return k && listOf(k.rule, r, c, (t, rr, cc, all) => e.evalText(t, "s1", rr, cc, all)); };
const right = (m, r, c = 0) => { const e = createEngine(m), k = checkAt(m.sheets.s1, r, c); return fits(k.rule, e.value("s1", r, c), r, c, (t, rr, cc, all) => e.evalText(t, "s1", rr, cc, all)); };

test("a dropdown over cells offers what stands in them now, through rows, names and Undo", () => {
  const m = lists();
  assert.deepEqual([offers(m), right(m, 1), right(m, 2), m.sheets.s1.cells.A2, m.sheets.s1.cells.A9], [["Food", "Rent", "Travel"], true, false, { v: "Food", type: "dropdown" }, undefined], "an empty cell becomes one when it is filled in");
  assert.equal(checkWords(checkAt(m.sheets.s1, 1, 0).rule), "one of Lists!A2:A4");
  const a = applySheetOps(m, [{ op: "rows.insert", sheet: "s2", at: 3, count: 1 }, { op: "cells.set", sheet: "s2", at: "A3", values: [["Tax"]] }]);
  assert.deepEqual([offers(m), right(m, 2)], [["Food", "Tax", "Rent", "Travel"], true]);
  applySheetOps(m, a.undo);
  const b = applySheetOps(m, [{ op: "sheet.rename", sheet: "s2", name: "Our lists" }]);
  assert.deepEqual([offers(m), m.sheets.s1.cf[0].rule.value], [["Food", "Rent", "Travel"], "='Our lists'!$A$2:$A$4"]);
  applySheetOps(m, b.undo);
  const c = applySheetOps(m, [{ op: "sheet.delete", sheet: "s2" }]);
  assert.deepEqual([offers(m), right(m, 2)], [null, true], "nothing to go by: nothing is wrong");
  applySheetOps(m, c.undo);
  assert.deepEqual(offers(m), ["Food", "Rent", "Travel"]);
});

test("options of its own, another type or no rule: the list ends there, and Undo brings it back", () => {
  const m = lists(), was = structuredClone(m.sheets.s1);
  const own = applySheetOps(m, [{ op: "cells.format", range: "A3", type: "dropdown", options: ["Yes", "No"] }]);
  assert.deepEqual(m.sheets.s1.cf.map((f) => f.range), ["A2", "A4:A40"]);
  applySheetOps(m, own.undo);
  assert.deepEqual(m.sheets.s1.cf, was.cf);
  // one that has its options itself takes the new ones over there, and goes on refusing the rest; other colours change nothing
  const y = lists({ kind: "list", options: ["Food", "Rent"], refuse: true, words: "One of ours" }), f = () => y.sheets.s1.cf.map((x) => [x.range, x.rule.options, x.rule.refuse, x.rule.words]);
  applySheetOps(y, [{ op: "cells.format", range: "A2:A5", type: "dropdown", options: [{ label: "Food", color: "#1a7f37" }, { label: "Rent" }] }]);
  assert.deepEqual(f(), [["A2:A40", ["Food", "Rent"], true, "One of ours"]]);
  applySheetOps(y, [{ op: "cells.format", range: "A2:A5", type: "dropdown", options: ["Yes", "No"] }]);
  assert.deepEqual(f(), [["A6:A40", ["Food", "Rent"], true, "One of ours"], ["A2:A5", ["Yes", "No"], true, "One of ours"]]);
  const off = applySheetOps(m, [{ op: "cf.remove", id: was.cf[0].id }]);
  assert.deepEqual([m.sheets.s1.cf, m.sheets.s1.cells.A2], [[], { v: "Food" }]);
  applySheetOps(m, off.undo);
  assert.deepEqual([m.sheets.s1.cf, m.sheets.s1.cells], [was.cf, was.cells]);
});

test("a colour rule and a check that read another tab follow it: rows in, another name, taken away, and Undo", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "sheet.add", name: "Holidays", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Day"], [1], [2], [3]] }, { op: "cells.set", at: "A1", values: [[1], [5], [3]] },
    { op: "cf.add", range: "A1:A3", rule: { kind: "formula", value: "=COUNTIF(Holidays!$A$2:$A$4,A1)>0", fill: "#ffc7ce" } }, { op: "cf.add", range: "A1:A3", rule: { kind: "check", holds: "number", op: "<", value: "=Holidays!$A$4" } }]);
  const says = () => m.sheets.s1.cf.map((f) => f.rule.value), was = says();
  for (const [op, want] of [
    [{ op: "rows.insert", sheet: "s2", at: 1, count: 2 }, ["=COUNTIF(Holidays!$A$4:$A$6,A1)>0", "=Holidays!$A$6"]], [{ op: "sheet.rename", sheet: "s2", name: "Days off" }, ["=COUNTIF('Days off'!$A$2:$A$4,A1)>0", "='Days off'!$A$4"]],
    [{ op: "cells.copy", sheet: "s2", from: "A2:A4", to: "C2", cut: true }, ["=COUNTIF(Holidays!$C$2:$C$4,A1)>0", "=Holidays!$C$4"]], [{ op: "sheet.delete", sheet: "s2" }, ["=COUNTIF(#REF!,A1)>0", "=#REF!"]],
  ]) { const r = applySheetOps(m, [op]); assert.deepEqual(says(), want, op.op); applySheetOps(m, r.undo); assert.deepEqual(says(), was, `${op.op}, undone`); }
});

test("a list on another tab comes from Excel as one that follows its cells, with its message, and goes back so", () => {
  const list = (a, f, at) => `<dataValidation type="list" allowBlank="1" ${a} sqref="${at}"><formula1>${f}</formula1></dataValidation>`;
  const m = readXlsx(file(`<dataValidations count="4">${list('showInputMessage="1" showErrorMessage="1" errorTitle="Region" error="Pick a region" promptTitle="Region" prompt="North or South"', "Lists!$A$1:$A$2", "D2:D9 F2:F9")}${list('showErrorMessage="1" errorStyle="warning"', "INDIRECT($D2)", "E2:E9")}${list('showErrorMessage="1"', '"0%,9%,21%"', "G2:G9")}${list("", '"Yes,No"', "H2:H9")}</dataValidations>`));
  const S = m.sheets[m.book.sheets[0].id], REGION = { kind: "list", value: "=Lists!$A$1:$A$2", refuse: true, words: "Pick a region", title: "Region", ask: "Region: North or South" };
  const rules = (T) => T.cf.map(({ range, rule }) => [range, rule]), want = [["D2:D9", { ...REGION, at: "D2" }], ["F2:F9", { ...REGION, at: "F2" }], ["E2:E9", { kind: "list", value: "=INDIRECT($D2)", warn: true, at: "E2" }], ["G2:G9", { kind: "list", options: ["0%", "9%", "21%"], refuse: true }]];
  assert.deepEqual(rules(S), want);
  assert.deepEqual([S.cells.E5, S.cells.H2.options.length, m.left], [undefined, 2, []]);
  const buf = xlsx(m), back = readXlsx(buf);
  const plain = (l) => l.map(([range, { at, ...rule }]) => [range, { ...rule, ...(rule.ask ? { ask: "Region: North or South" } : {}) }]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  assert.deepEqual(plain(rules(back.sheets[back.book.sheets[0].id])), plain(want));
  assert.deepEqual(back.book.sheets.map((s) => s.name), ["In", "Lists"]);
});

test("an option that is a number goes in as one: 21% is 0.21, 5 adds up, 007 stays", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.format", range: "A1:A4", type: "dropdown", options: ["0%", "21%", "5", "007"] }, { op: "cf.add", range: "A1:A9", rule: { kind: "list", options: ["0%", "21%", "5", "007"], refuse: true } }, { op: "cells.set", at: "A1", values: [["21%"], ["5"], ["007"], ["6"]] }]);
  assert.deepEqual([1, 2, 3, 4].map((n) => m.sheets.s1.cells[`A${n}`].v), [0.21, 5, "007", 6]);
  assert.deepEqual([createEngine(m).show("s1", 0, 0).text, [0, 1, 2, 3].map((r) => right(m, r))], ["21%", [true, true, true, false]]);
});

test("a dropdown column an older version filled with \"3\" as text goes on as text, so its sum never counts half; emptied, or with a number in it, options go in as numbers", () => {
  const options = ["1", "2", "3", "21%"].map((label) => ({ label })), drop = (v) => ({ ...(v == null ? {} : { v }), type: "dropdown", options });
  const made = (...vs) => ({ book: emptyBook(), sheets: { s1: { ...emptySheet(), cells: Object.fromEntries(vs.map((v, i) => [`A${i + 1}`, drop(v)])) } } }), vals = (m) => Object.entries(m.sheets.s1.cells).filter(([a]) => a[0] === "A").map(([, c]) => c.v);
  const m = made("3", "2", "21%", null, null, null);
  applySheetOps(m, [{ op: "cells.set", at: "A4", values: [["3"], ["21%"]] }, { op: "cells.set", at: "A6", values: [["2"]] }, { op: "cells.set", at: "B1", values: [["=SUM(A1:A6)"], ["=COUNTA(UNIQUE(A1:A6))"], ['=SUMPRODUCT(--(A1:A6="3"))']] }]);
  assert.deepEqual(vals(m), ["3", "2", "21%", "3", "21%", "2"]);
  assert.equal(m.sheets.s1.cells.A5.fmt, undefined);
  assert.deepEqual([0, 1, 2].map((r) => createEngine(m).value("s1", r, 1)), [0, 3, 2]);
  applySheetOps(m, [{ op: "cells.replace", find: "2", replace: "1", range: "A2:A2" }]);
  assert.equal(m.sheets.s1.cells.A2.v, "1");
  // the only one there is picked again, one beside a number, one under another list: a number
  const one = made("3", null), mixed = made("3", 2, null), other = made("3", null);
  other.sheets.s1.cells.A2.options = [{ label: "10" }, { label: "20" }];
  applySheetOps(one, [{ op: "cells.set", at: "A1", values: [["2"]] }]); applySheetOps(mixed, [{ op: "cells.set", at: "A3", values: [["3"]] }]); applySheetOps(other, [{ op: "cells.set", at: "A2", values: [["20"]] }]);
  assert.deepEqual([vals(one)[0], vals(mixed)[2], vals(other)[1]], [2, 3, 20]);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: Array(6).fill([null]) }]); applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["3"], ["2"]] }]);
  assert.deepEqual(vals(m).slice(0, 2), [3, 2]);
});
