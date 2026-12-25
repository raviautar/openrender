// Looks a cell has from Excel beyond a plain fill and one style for all its words (viewer/sheet-looks.js): in from a file, in
// the PDF, kept through edits, and back as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { formatValue } from "../viewer/sheet-format.js";
import { FORMATS } from "../viewer/sheet-formats.js";
import { runsOf, keepRuns } from "../viewer/sheet-looks.js";
import { patOf, patFill } from "../viewer/sheet-patterns.js";
import { printPage } from "../lib/sheet-print.mjs";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip } from "../lib/zip.mjs";
import { checkPackage } from "./xlsx-strict.mjs";

const EURO = '_-€ * #,##0.00_-;-€ * #,##0.00_-;_-€ * "-"??_-;_-@_-';
test("an accounting format: its sign, its number and the room between them; words in such a cell are only the words", () => {
  const f = (v, fmt = EURO) => { const { text, gap } = formatValue(v, fmt); return [text.slice(0, gap ?? 0).trim(), text.slice(gap ?? 0).trim()]; };
  assert.deepEqual([f(1234.5), f(-80), f(0), f("n/a")], [["€", "1,234.50"], ["-€", "80.00"], ["€", "-"], ["", "n/a"]]);
  assert.deepEqual([1234.5, -80, 0].map((v) => f(v, FORMATS.accounting[0][0])), [["$", "1,234.50"], ["$", "(80.00)"], ["$", "-"]]);
  assert.equal(formatValue(5, "0*.").gap, undefined, "room is what a space fills");
  assert.equal(formatValue(-5, "$* #,##0").gap, 2);
});

test("a pattern is its lines and the plain colour it comes down to; with another fill it is over", () => {
  const pat = "lightUp #7030a0 #ffffff", s = { fill: patFill(pat), pat };
  assert.equal(s.fill, "#dbcbe7");
  assert.deepEqual(patOf(s), { kind: "lightUp", fg: "#7030a0", bg: "#ffffff", share: 0.25 });
  assert.equal(patOf({ ...s, fill: "#ffffff" }), null);
  for (const odd of ["", "lightUp", "lightUp red #ffffff", "constructor #000000 #ffffff", "linear 90 #ffffff", "lightUp #7030a0 url(x)"]) assert.equal(patOf({ fill: "#ffffff", pat: odd }), null, odd);
});

test("words in pieces: other words keep the look of what stayed, and a style for the whole cell is over all of them", () => {
  const rt = [{ t: "Due: ", b: true }, { t: "in 14 days", color: "#c00000" }];
  assert.deepEqual(keepRuns(rt, "Due: in 30 days"), [{ t: "Due: ", b: true }, { t: "in 30 days", color: "#c00000" }]);
  assert.deepEqual(keepRuns(rt, "Overdue: in 14 days"), [{ t: "Overdue: ", b: true }, { t: "in 14 days", color: "#c00000" }]);
  assert.equal(keepRuns(rt, "Paid"), null);
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, c = () => m.sheets.s1.cells.A1;
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[{ v: "Due: in 14 days", rt }]] }]);
  const a = applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Due: in 7 days"]] }]);
  assert.equal(c().rt[1].t, "in 7 days");
  applySheetOps(m, a.undo);
  assert.deepEqual(c().rt, rt);
  applySheetOps(m, [{ op: "cells.format", range: "A1", bold: true }]);
  assert.deepEqual([c().s, c().rt], [{ b: true }, [{ t: "Due: " }, { t: "in 14 days", color: "#c00000" }]]);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["=1+1"]] }]);
  assert.equal(c().rt, undefined);
  // what isn't a list of pieces is left out when a sheet is read
  for (const odd of ["x", [{ t: 5 }], [{ t: "a", onclick: "x" }], [{ t: "a", color: { a: 1 } }]]) assert.equal(normalizeSheet({ cells: { A1: { v: "a", rt: odd } } }).cells.A1.rt, undefined, JSON.stringify(odd));
});

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const BAG = '<FeaturePropertyBags xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag"><bag type="Checkbox"/><bag type="XFControls"><bagId k="CellControl">0</bagId></bag></FeaturePropertyBags>';
const FILE = zip(Object.entries({
  "xl/workbook.xml": `<workbook ${NS}><sheets><sheet name="Looks" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="http://schemas.microsoft.com/office/2022/11/relationships/FeaturePropertyBag" Target="featurePropertyBag/featurePropertyBag.xml"/></Relationships>`,
  "xl/featurePropertyBag/featurePropertyBag.xml": BAG,
  "xl/sharedStrings.xml": `<sst ${NS}><si><r><rPr><b/><sz val="11"/><rFont val="Calibri"/></rPr><t xml:space="preserve">Due: </t></r><r><t xml:space="preserve">in </t></r><r><rPr><sz val="11"/><color rgb="FFC00000"/><rFont val="Calibri"/></rPr><t>14 days</t></r></si><si><r><t>120 m</t></r><r><rPr><vertAlign val="superscript"/><sz val="11"/><rFont val="Calibri"/></rPr><t>2</t></r></si><si><t>First quarter</t></si><si><t>busy</t></si></sst>`,
  "xl/styles.xml": `<styleSheet ${NS}><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><u val="doubleAccounting"/><sz val="11"/><name val="Calibri"/></font><font><vertAlign val="subscript"/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="lightUp"><fgColor rgb="FF7030A0"/><bgColor rgb="FFFFFFFF"/></patternFill></fill><fill><gradientFill degree="90"><stop position="0"><color rgb="FFFFFFFF"/></stop><stop position="1"><color rgb="FF1F4E79"/></stop></gradientFill></fill></fills>
    <borders count="2"><border/><border diagonalUp="1" diagonalDown="1"><left/><right/><top/><bottom/><diagonal style="thin"><color rgb="FFC00000"/></diagonal></border></borders>
    <cellXfs count="11"><xf/><xf fontId="1"/><xf fontId="2"/><xf fillId="2"/><xf fillId="3"/><xf borderId="1"/><xf><alignment horizontal="centerContinuous"/></xf><xf><alignment shrinkToFit="1"/></xf><xf><alignment horizontal="justify"/></xf><xf><alignment horizontal="fill"/></xf><xf><extLst><ext uri="{C7286773-470A-42A8-94C5-96B5CB345126}" xmlns:xfpb="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag"><xfpb:xfComplement i="0"/></ext></extLst></xf></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": `<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" s="1"><v>5</v></c><c r="D1" s="2" t="s"><v>3</v></c></row><row r="2"><c r="A2" s="3" t="s"><v>3</v></c><c r="B2" s="4"/><c r="C2" s="5"/></row><row r="3"><c r="A3" s="6" t="s"><v>2</v></c><c r="B3" s="6"/><c r="C3" s="6"/></row><row r="4"><c r="A4" s="7" t="s"><v>2</v></c><c r="B4" s="8" t="s"><v>2</v></c><c r="C4" s="9" t="s"><v>3</v></c></row><row r="5"><c r="A5" s="10" t="b"><v>1</v></c><c r="B5" s="10"/></row></sheetData></worksheet>`,
}).map(([name, data]) => ({ name, data })));
const WANT = {
  A1: { v: "Due: in 14 days", rt: [{ t: "Due: ", b: true }, { t: "in " }, { t: "14 days", color: "#c00000" }] }, B1: { v: "120 m2", rt: [{ t: "120 m" }, { t: "2", vs: "super" }] },
  C1: { v: 5, s: { u: true, uk: "acc2" } }, D1: { v: "busy", s: { vs: "sub" } },
  A2: { v: "busy", s: { fill: "#dbcbe7", pat: "lightUp #7030a0 #ffffff" } }, B2: { s: { fill: "#8fa7bc", pat: "linear 90 #ffffff #1f4e79" } }, C2: { s: { dd: "thin #c00000", du: "thin #c00000" } },
  A3: { v: "First quarter", s: { al: "center", ac: true } }, B3: { s: { al: "center", ac: true } }, C3: { s: { al: "center", ac: true } },
  A4: { v: "First quarter", s: { wrap: "shrink" } }, B4: { v: "First quarter", s: { jy: "justify", wrap: "wrap" } }, C4: { v: "busy", s: { jy: "fill" } },
  A5: { v: true, type: "checkbox" }, B5: { v: false, type: "checkbox" },
};
test("they come in from Excel with nothing said to be lost, stay through a save, and go back as they were", () => {
  const m = readXlsx(FILE);
  assert.deepEqual([m.sheets.s1.cells, m.left], [WANT, []]);
  assert.deepEqual(normalizeSheet(JSON.parse(sheetText(m.sheets.s1))).cells, WANT);
  const e = createEngine(m), left = [], buf = xlsx(m, { engine: e, value: e.value, left });
  const parts = checkPackage(buf);
  assert.deepEqual([readXlsx(buf).sheets.s1.cells, left], [WANT, []]);
  assert.match(String(parts["xl/styles.xml"] ?? ""), /diagonalUp="1" diagonalDown="1"|^$/);
});

test("in the PDF too: the pieces, the raised 2, the lines of a pattern, a title over three cells, a box to tick", () => {
  const m = readXlsx(FILE), html = printPage(m, createEngine(m), "s1").html;
  assert.match(html, /<span style="font-weight:600">Due: <\/span><span style="">in <\/span><span style="color:#c00000">14 days<\/span>/);
  assert.match(html, /vertical-align:super[^>]*>2</);
  assert.match(html, /repeating-linear-gradient\(135deg,#7030a0/);
  assert.match(html, /<td colspan="3"[^>]*text-align:center[^>]*>First quarter/);
  assert.match(html, /☑/);
  // a line between two cells is said by both, so the grid's thin one of the other never wins over it
  const l = { book: emptyBook(), sheets: { s1: emptySheet() } };
  l.sheets.s1.cells = { A1: { v: "a" }, A2: { v: "b", s: { bt: "dashed #ff0000" } }, B2: { v: "c", s: { bl: "thin #00ff00" } } };
  const lined = printPage(l, createEngine(l), "s1").html;
  assert.match(lined, /<td[^>]*border-bottom:[^;"]*dashed #ff0000[^>]*>a</); assert.match(lined, /<td[^>]*border-right:[^;"]*solid #00ff00[^>]*>b</);
  // and nothing in a colour or a pattern gets into the page
  const x = { book: emptyBook(), sheets: { s1: emptySheet() } };
  x.sheets.s1.cells = { A1: { v: "ab", rt: [{ t: "a", color: '"><script>' }, { t: "b" }], s: { dd: 'thin "><b>', pat: 'lightUp "><i> #ffffff', fill: "#ffffff" } } };
  assert.doesNotMatch(printPage(x, createEngine(x), "s1").html, /<script>|"><b>|"><i>/);
});

test("the words for them: across, shrink, a double line; a look given anew takes away what went with the old one", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, s = (a) => m.sheets.s1.cells[a]?.s, set = (range, x) => applySheetOps(m, [{ op: "cells.format", range, ...x }]);
  set("A1:C1", { across: true }); assert.deepEqual(s("B1"), { ac: true, al: "center" });
  set("A1:C1", { align: "left" }); assert.deepEqual(s("B1"), { al: "left" });
  set("A2", { style: { u: true, uk: "double" }, wrap: "shrink", script: "super" }); assert.deepEqual(s("A2"), { u: true, uk: "double", wrap: "shrink", vs: "super" });
  set("A2", { underline: true }); assert.equal(s("A2").uk, undefined);
  set("A3", { style: { fill: "#dbcbe7", pat: "lightUp #7030a0 #ffffff" } }); set("A3", { fill: "#ffffff" }); assert.deepEqual(s("A3"), { fill: "#ffffff" });
  assert.throws(() => set("A4", { script: "high" }), /script is super or sub/);
  assert.equal(runsOf({ v: "a", rt: [{ t: "b" }] }), null);
});
