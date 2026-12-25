// Excel files as others make them (xlsxwriter, openpyxl, Excel itself): what such a file has that ours don't write, brought
// in, shown, printed and sent back. Each is a small workbook in plain XML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeBook, filteredRows, SheetOpError } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { letterRows } from "../viewer/sheet-fit.js";
import { printPage } from "../lib/sheet-print.mjs";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip } from "../lib/zip.mjs";
import { checkPackage } from "./xlsx-strict.mjs";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", RELS = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to, out]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"${out ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
// sheet: what stands in <worksheet>; styles: cellXfs, fonts and the like; wb: what stands after <sheets>; rels, more: a sheet's own and its files
const file = ({ sheet, styles = "", wb = "", rels = [], more = {} }) => zip([
  { name: "xl/workbook.xml", data: `<workbook ${NS}>${wb.startsWith("<workbookPr") ? wb : ""}<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>${wb.startsWith("<workbookPr") ? "" : wb}</workbook>` },
  { name: "xl/_rels/workbook.xml.rels", data: RELS([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"]]) },
  { name: "xl/styles.xml", data: `<styleSheet ${NS}>${styles}</styleSheet>` },
  { name: "xl/worksheets/sheet1.xml", data: `<worksheet ${NS}>${sheet}</worksheet>` },
  { name: "xl/worksheets/_rels/sheet1.xml.rels", data: RELS(rels) },
  ...Object.entries(more).map(([name, data]) => ({ name, data })),
]);
const out = (m) => { const e = createEngine(m), buf = xlsx(m, { engine: e, value: e.value, left: [] }); return { buf, parts: checkPackage(buf) }; };

test("a formula with a comment, a link or a list of choices on its cell comes in as a formula, not as its last number", () => {
  const f = (a, x) => `<c r="${a}"><f>${x}</f><v>0</v></c>`;
  const m = readXlsx(file({
    sheet: `<sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><v>3</v></c></row><row r="2">${f("A2", "SUM(A1:B1)")}${f("B2", "A1*B1")}${f("C2", "B1-A1")}${f("D2", "A1+1")}</row></sheetData><dataValidations count="1"><dataValidation type="list" sqref="C2"><formula1>"1,2,3"</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="B2" r:id="rId2"/></hyperlinks>`,
    rels: [["rId1", "comments", "../comments1.xml"], ["rId2", "hyperlink", "https://example.com/", true]],
    more: { "xl/comments1.xml": `<comments ${NS}><authors><author>Ada</author></authors><commentList><comment ref="A2" authorId="0"><text><t>Both of them</t></text></comment></commentList></comments>` },
  }));
  const c = m.sheets.s1.cells, e = createEngine(m);
  assert.deepEqual([c.A2.f, c.A2.note], ["=SUM(A1:B1)", "Both of them"]);
  assert.deepEqual([c.B2.f, c.B2.link], ["=A1*B1", "https://example.com/"]);
  assert.deepEqual([c.C2.f, c.C2.type], ["=B1-A1", "dropdown"]);
  assert.deepEqual([0, 1, 2, 3].map((k) => e.value("s1", 1, k)), [5, 6, 1, 3]);
});

test("eight hours worked over midnight are not over 8:00, for a colour rule and a filter as for a formula", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  // 22:00 to 6:30 with half an hour off: a hair over a third of a day in the machine
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Worked"], ["=MOD(TIME(6,30,0)-TIME(22,0,0),1)-TIME(0,30,0)"], ["=TIME(8,15,0)"]] }, { op: "cf.add", range: "A2:A3", rule: { kind: "gt", value: "=TIME(8,0,0)", at: "A2", fill: "#ffc7ce" } }, { op: "table.add", range: "A1:A3" }]);
  const e = createEngine(m), value = (r, c) => e.value("s1", r, c), rules = prepareRules(m.sheets.s1, { value, bounds: e.bounds("s1") });
  const red = (r) => lookOf(rules, r, 0, { value, evalAt: (t, rr, cc) => e.evalText(t, "s1", rr, cc), text: () => "" })?.fill;
  assert.notEqual(value(1, 0), 1 / 3);
  assert.ok(!red(1), "8:00");
  assert.equal(red(2), "#ffc7ce");
  const id = m.sheets.s1.tables[0].id, hidden = (test, v) => { applySheetOps(m, [{ op: "filter.set", table: id, col: "A", test, value: v }]); const x = createEngine(m); return [...filteredRows(m.sheets.s1, "s1", x.show)]; };
  assert.deepEqual(hidden("gt", 1 / 3), [1]);
  assert.deepEqual(hidden("lte", 1 / 3), [2]);
  assert.deepEqual(hidden("eq", 1 / 3), [2]);
});

const LOOK = file({
  styles: `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="3"><border/><border><top style="thin"><color auto="1"/></top><bottom style="double"><color rgb="FF1F3864"/></bottom></border><border><left/><bottom style="hair"><color rgb="FF808080"/></bottom></border></borders><cellXfs count="7"><xf/>`
    + `<xf applyAlignment="1"><alignment horizontal="left" indent="2"/></xf><xf borderId="1" applyBorder="1"/><xf borderId="2" applyBorder="1"/><xf><alignment textRotation="90"/></xf><xf><alignment textRotation="135"/></xf><xf><alignment textRotation="255"/></xf></cellXfs>`,
  sheet: `<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetData>${[1, 2, 3, 4, 5].map((r) => `<row r="${r}">${["A", "B", "C", "D", "E", "F"].map((k, i) => `<c r="${k}${r}" s="${r === 2 ? i + 1 : 0}"><v>${r * 10 + i}</v></c>`).join("")}</row>`).join("")}</sheetData><printOptions horizontalCentered="1"/><pageMargins left="0.6" right="0.6" top="0.7" bottom="0.7" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape"/><headerFooter><oddFooter>&amp;LBudget&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>`,
  wb: `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Sheet1!$A$1:$D$4</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">Sheet1!$A:$A,Sheet1!$1:$1</definedName></definedNames>`,
});

test("indents, double lines, turned words, no gridlines and how a tab prints come in and go back as they were", () => {
  const m = readXlsx(LOOK), s = (a) => m.sheets.s1.cells[a].s, tab = m.book.sheets[0];
  assert.deepEqual(s("A2"), { al: "left", in: 2 });
  assert.deepEqual(s("B2"), { bt: "thin #1f2937", bb: "double #1f3864" });
  assert.deepEqual(s("C2"), { bb: "dotted #808080" });
  assert.deepEqual([s("D2").ro, s("E2").ro, s("F2").ro], [90, -45, 255]);
  assert.equal(tab.bare, true);
  assert.deepEqual(tab.print, { side: "landscape", area: "A1:D4", rows: "1:1", cols: "A:A", paper: 9, margins: [0.6, 0.6, 0.7, 0.7, 0.3, 0.3], center: "h", foot: "&LBudget&RPage &P of &N" });
  assert.deepEqual(m.left, []);
  const { buf, parts } = out(m), xml = parts["xl/worksheets/sheet1.xml"].toString(), styles = parts["xl/styles.xml"].toString(), wb = parts["xl/workbook.xml"].toString();
  assert.match(xml, /<sheetView showGridLines="0"/);
  assert.match(xml, /<headerFooter><oddFooter>&amp;LBudget&amp;RPage &amp;P of &amp;N<\/oddFooter><\/headerFooter>/);
  assert.match(styles, /<bottom style="double">/);
  for (const x of ['indent="2"', 'textRotation="90"', 'textRotation="135"', 'textRotation="255"']) assert.ok(styles.includes(x), x);
  assert.match(wb, /<definedName name="_xlnm\.Print_Area" localSheetId="0">Sheet1!\$A\$1:\$D\$4<\/definedName><definedName name="_xlnm\.Print_Titles" localSheetId="0">Sheet1!\$A:\$A,Sheet1!\$1:\$1<\/definedName>/);
  const again = readXlsx(buf);
  assert.deepEqual(again.sheets.s1.cells, m.sheets.s1.cells);
  assert.deepEqual(again.book.sheets, m.book.sheets);
  assert.deepEqual(normalizeBook(JSON.parse(JSON.stringify(m.book))).sheets, m.book.sheets, "a save and a load keep them");
});

test("a print area that is worked out (OFFSET, INDEX) is not the one cell it starts at: the whole tab prints; a tab's name may have brackets", () => {
  const cells = `<sheetData>${[1, 2, 3].map((r) => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><v>${r * 10}</v></c></row>`).join("")}</sheetData>`;
  const area = (t) => readXlsx(file({ sheet: cells, wb: `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">${t}</definedName></definedNames>` }));
  for (const t of ["OFFSET(Sheet1!$A$1,0,0,Lines,2)", "OFFSET(Sheet1!$A$1,0,0,3,2)", "Sheet1!$A$1:INDEX(Sheet1!$B:$B,3)"]) {
    const m = area(t);
    assert.equal(m.book.sheets[0].print, undefined, t);
    assert.equal((printPage(m, createEngine(m), "s1").html.match(/<td/g) || []).length, 6, t);
  }
  assert.equal(area("'Sheet (1)'!$A$1:$B$2").book.sheets[0].print.area, "A1:B2");
});

test("the print area moves with its rows, Undo brings it back, and the PDF has only those cells, without lines where the tab has none", () => {
  const m = readXlsx(LOOK), was = JSON.stringify(m.book.sheets[0].print);
  const r = applySheetOps(m, [{ op: "rows.insert", at: 2, count: 2 }]);
  assert.deepEqual([m.book.sheets[0].print.area, m.book.sheets[0].print.rows], ["A1:D6", "1:1"]);
  applySheetOps(m, r.undo);
  assert.equal(JSON.stringify(m.book.sheets[0].print), was);
  const d = applySheetOps(m, [{ op: "rows.delete", at: 1, count: 4 }]);
  assert.equal(m.book.sheets[0].print.area, undefined);
  applySheetOps(m, d.undo);
  assert.equal(JSON.stringify(m.book.sheets[0].print), was);
  const page = () => printPage(m, createEngine(m), "s1").html, words = (h) => [...h.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((x) => x[1].replace(/<[^>]*>/g, ""));
  // four rows of four columns: 10 to 13 up to 40 to 43, no E and F (14, 15) and no fifth row
  assert.deepEqual(words(page()), [10, 11, 12, 13, 20, 21, 22, 23, 30, 31, 32, 33, 40, 41, 42, 43].map(String));
  assert.match(page(), /td \{ border: 0;/);
  assert.match(page(), /padding-left:24px/);
  assert.match(page(), /border-bottom:3px double #1f3864/);
  applySheetOps(m, [{ op: "sheet.print", area: null }, { op: "sheet.gridlines", on: true }]);
  assert.equal(words(page()).length, 30);
  assert.match(page(), /td \{ border: 1px solid/);
  applySheetOps(m, [{ op: "sheet.print", area: "b2:c3" }]);
  assert.equal(m.book.sheets[0].print.area, "B2:C3");
  assert.throws(() => applySheetOps(m, [{ op: "sheet.print", area: "all of it" }]), (e) => e instanceof SheetOpError && /area is the cells that print/.test(e.message));
});

test("rows in a closed group are not in the PDF, as they aren't on the screen", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Food"], ["Bread"], ["Cheese"], ["Total"]] }, { op: "rows.group", at: 2, count: 2 }, { op: "rows.fold", at: 2, closed: true }]);
  const html = printPage(m, createEngine(m), "s1").html;
  assert.ok(html.includes(">Food<") && html.includes(">Total<") && !html.includes("Bread") && !html.includes("Cheese"));
});

test("a style of the wrong kind is refused in words; 0 takes an indent or a turn off", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, op = (style, more) => applySheetOps(m, [{ op: "cells.format", range: "A1", style, ...more }]);
  op({ indent: 3, rotate: 45 });
  assert.deepEqual(m.sheets.s1.cells.A1.s, { in: 3, ro: 45 });
  op({ indent: 0, rotate: 0 });
  assert.equal(m.sheets.s1.cells.A1?.s, undefined);
  for (const [s, re] of [[{ indent: 40 }, /indent is 0 to 15/], [{ indent: "two" }, /indent/], [{ rotate: 120 }, /rotate is -90 to 90/], [{ rotate: 12.5 }, /rotate/]]) assert.throws(() => op(s), (e) => e instanceof SheetOpError && re.test(e.message), JSON.stringify(s));
  // a row nobody gave a height is as high as its turned words need, and no higher than a row once they lie flat again
  const high = () => letterRows({ S: m.sheets.s1, engine: createEngine(m), sid: "s1" }).get(1);
  applySheetOps(m, [{ op: "cells.set", at: "B2", values: [["September 2026"]] }, { op: "cells.format", range: "B2", rotate: 90 }]);
  assert.ok(high() > 90 && high() < 150, String(high()));
  applySheetOps(m, [{ op: "cells.format", range: "B2", rotate: null }]);
  assert.equal(high(), undefined);
  applySheetOps(m, [{ op: "cells.borders", range: "A1", kind: "bottom", style: "double" }]);
  assert.equal(m.sheets.s1.cells.A1.s.bb, "double #1f2937");
});

test("openpyxl's empty protection of the workbook protects nothing, and nothing is said of it; a locked one is said", () => {
  const sheet = `<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>`;
  assert.deepEqual(readXlsx(file({ sheet, wb: "<workbookPr/><workbookProtection/>" })).left, []);
  assert.match(readXlsx(file({ sheet, wb: '<workbookPr/><workbookProtection lockStructure="1"/>' })).left[0].what, /protection of the workbook/);
});

test("an Excel table keeps the colours of its style, on the screen, in a PDF and back in Excel, until they are taken off", () => {
  const styled = (info) => readXlsx(file({
    sheet: `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Code</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row>${[2, 3, 4].map((r) => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><v>${r * 5}</v></c></row>`).join("")}</sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts>`,
    rels: [["rId1", "table", "../tables/table1.xml"]],
    more: { "xl/tables/table1.xml": `<table ${NS} id="1" name="Prices" displayName="Prices" ref="A1:B4"><autoFilter ref="A1:B4"><filterColumn colId="1"><customFilters><customFilter operator="greaterThan" val="1"/></customFilters></filterColumn></autoFilter><tableColumns count="2"><tableColumn id="1" name="Code"/><tableColumn id="2" name="Price"/></tableColumns>${info}</table>` },
  }));
  const m = styled('<tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/>'), t = m.sheets.s1.tables[0];
  // accent 1 of Excel's own theme, and 80% of the way to white: 0x44 + (0xff - 0x44) * 0.8 = 0xda
  assert.deepEqual(t.look, { name: "TableStyleMedium2", head: "#4472c4", ink: "#ffffff", band: "#dae3f3", line: "#8faadc" });
  const html = printPage(m, createEngine(m), "s1").html, rows = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((x) => /background:(#[0-9a-f]{6})/.exec(x[1])?.[1] || null);
  assert.deepEqual(rows, ["#4472c4", "#dae3f3", null, "#dae3f3"]);
  assert.match(out(m).parts["xl/tables/table1.xml"].toString(), /<tableStyleInfo name="TableStyleMedium2"[^>]*showRowStripes="1"/);
  applySheetOps(m, [{ op: "table.update", table: t.id, look: null }]);
  assert.equal(m.sheets.s1.tables[0].look, undefined);
  assert.equal(styled('<tableStyleInfo name="TableStyleLight1" showRowStripes="0"/>').sheets.s1.tables[0].look, undefined);
  assert.equal(styled("").sheets.s1.tables[0].look, undefined);
});

test("a filter by a condition goes to Excel as its Custom Filter and comes back the same", () => {
  const col = [["Amount", "City"], [100, "Leiden"], [250, "Utrecht"], [900, "Gouda"], [40, "Delft"]];
  const list = [[0, { test: "gt", value: 90 }], [0, { test: "between", value: 100, value2: 300 }], [0, { test: "ne", value: 40 }], [1, { test: "contains", value: "d" }], [0, { test: "either", tests: [{ test: "lt", value: 50 }, { test: "gt", value: 500 }] }]];
  for (const [c, f] of list) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: col }, { op: "table.add", range: "A1:B5" }]);
    applySheetOps(m, [{ op: "filter.set", table: m.sheets.s1.tables[0].id, col: "AB"[c], ...f }]);
    const left = [], e = createEngine(m), again = readXlsx(xlsx(m, { engine: e, value: e.value, left })), hidden = (x) => [...filteredRows(x.sheets.s1, "s1", createEngine(x).show)].sort();
    assert.ok(!left.some((l) => /filter/.test(l.why)), JSON.stringify(left));
    assert.deepEqual(again.sheets.s1.tables[0].filters, m.sheets.s1.tables[0].filters, JSON.stringify(f));
    assert.deepEqual(hidden(again), hidden(m));
    assert.ok(hidden(m).length > 0 && hidden(m).length < 4);
  }
});

test("the typefaces, a total under its group, page breaks set by hand and a name of one tab come in and go back", () => {
  const styles = `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Georgia"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellXfs count="3"><xf fontId="0"/><xf fontId="1"/><xf fontId="2"/></cellXfs>`;
  const row = (r, lv, s = 1, extra = "") => `<row r="${r}"${lv ? ` outlineLevel="${lv}"` : ""}${extra}><c r="A${r}" s="${s}"><v>${r}</v></c><c r="B${r}" s="1"/></row>`;
  const src = file({ styles, sheet: `<sheetData>${row(1, 0, 2)}${row(2, 1, 1, ' hidden="1"')}${row(3, 1, 1, ' hidden="1"')}${row(4, 0, 1, ' collapsed="1"')}${row(5, 0)}${row(6, 0)}</sheetData><rowBreaks count="2" manualBreakCount="1"><brk id="4" max="16383" man="1"/><brk id="5" max="16383"/></rowBreaks><colBreaks count="1" manualBreakCount="1"><brk id="3" max="1048575" man="1"/></colBreaks>`,
    wb: `<definedNames><definedName name="Client" localSheetId="0">Sheet1!$A$1</definedName></definedNames>` });
  for (const [n, m] of [["in", readXlsx(src)], ["back", readXlsx(xlsx(readXlsx(src)))]]) {
    const S = m.sheets.s1;
    assert.equal(m.book.font, "Arial", `${n}: most of its cells are in it`);
    assert.deepEqual([S.cells.A1.s, S.cells.A2.s, S.cells.B2], [{ b: true, size: 14, font: "Georgia" }, undefined, undefined], n);
    assert.deepEqual(S.groups.map(({ range, closed, after }) => ({ range, closed, after })), [{ range: "2:3", closed: true, after: true }], n);
    assert.deepEqual(m.book.sheets[0].print, { pages: "5:5", across: "D:D" }, n);
    assert.deepEqual([m.book.names, m.left], [{ Client: "Sheet1!$A$1" }, []], n);
    assert.deepEqual(normalizeBook(JSON.parse(JSON.stringify(m.book))).font, "Arial");
  }
  // a new page in the PDF too, and along with its rows
  const m = readXlsx(src), html = printPage(m, createEngine(m), "s1").html;
  assert.equal((html.match(/break-before:page/g) || []).length, 1);
  applySheetOps(m, [{ op: "rows.insert", at: 1, count: 2 }]);
  assert.equal(m.book.sheets[0].print.pages, "7:7");
});
