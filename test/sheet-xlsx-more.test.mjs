// What an Excel file has on its cells besides values: bars, icons, scales in their own colours, rules by a name ("top 10"),
// notes, comments and links. All of it comes in, shows, and goes out again as Excel's own.

import test from "node:test";
import assert from "node:assert/strict";
import { readXlsx, xlsx } from "../lib/xlsx.mjs";
import { zip, unzip } from "../lib/zip.mjs";
import { emptyBook, emptySheet, applySheetOps } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { printPage } from "../lib/sheet-print.mjs";
import { linkOf } from "../viewer/sheet-shape.js";

const applyOps = (m, ops) => applySheetOps(m, ops.map((o) => ({ sheet: "s1", ...o })));
const book = (...ops) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applyOps(m, ops); return m; };
const write = (m, left = []) => { const e = createEngine(m); return xlsx(m, { value: (s, r, c) => e.value(s, r, c), engine: e, left }); };
const text = (buf, name) => unzip(buf)[name]?.toString();
// one of our own files with something else put in its place
function changed(m, parts) {
  const files = unzip(write(m));
  for (const [name, how] of Object.entries(parts)) { const was = files[name]?.toString() ?? ""; files[name] = Buffer.from(typeof how === "function" ? how(was) : how); }
  return zip(Object.entries(files).map(([name, data]) => ({ name, data })));
}
const looks = (m, sid = "s1") => {
  const e = createEngine(m), S = m.sheets[sid], value = (r, c) => e.value(sid, r, c), rules = prepareRules(S, { value, bounds: e.bounds(sid) });
  return (r, c) => lookOf(rules, r, c, { value, evalAt: (t, rr, cc) => e.evalText(t, sid, rr, cc), text: () => e.show(sid, r, c).text, mix: (t) => `mix ${t}` });
};
const NUMBERS = { op: "cells.set", at: "A1", values: [[1], [2], [3], [4], [11]] };
const cfXml = (body) => (xml) => xml.replace("<pageMargins", `${body}<pageMargins`);

test("a colour scale keeps the file's own colours, and where they begin", () => {
  const f = changed(book(NUMBERS), { "xl/worksheets/sheet1.xml": cfXml('<conditionalFormatting sqref="A1:A5"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FFFFEB84"/><color rgb="FF63BE7B"/></colorScale></cfRule></conditionalFormatting>') });
  const m = readXlsx(f), at = looks(m);
  assert.deepEqual(m.sheets.s1.cf[0].rule, { kind: "scale", colors: ["#f8696b", "#ffeb84", "#63be7b"], points: ["min", "p50", "max"] });
  assert.deepEqual([at(0, 0).fill, at(2, 0).fill, at(4, 0).fill], ["rgb(248,105,107)", "rgb(255,235,132)", "rgb(99,190,123)"]);
  assert.equal(at(1, 0).fill, "rgb(252,170,120)");           // half way from the lowest to the middle one
  const again = readXlsx(write(m));
  assert.deepEqual(again.sheets.s1.cf[0].rule, m.sheets.s1.cf[0].rule);
  // our own white to blue stays that, without colours of its own
  assert.deepEqual(readXlsx(write(book(NUMBERS, { op: "cf.add", range: "A1:A5", rule: { kind: "scale" } }))).sheets.s1.cf[0].rule, { kind: "scale" });
});

test("bars: as long as the number, from nothing, red under it; Excel gets the same", () => {
  const m = book({ op: "cells.set", at: "A1", values: [[-5], [0], [10], ["none"]] }, { op: "cf.add", range: "A1:A4", rule: { kind: "bars", color: "#63c384" } }), at = looks(m);
  assert.deepEqual(m.sheets.s1.cf[0].rule, { kind: "scale", color: "#63c384", show: "bars" });
  const part = (r) => { const b = at(r, 0).bar; return [Math.round(b.from * 100), Math.round(b.to * 100), b.color]; };
  assert.deepEqual([part(0), part(1), part(2), at(3, 0)], [[0, 33, "#e5484d"], [33, 33, "#63c384"], [33, 100, "#63c384"], null]);
  const f = write(m), xml = text(f, "xl/worksheets/sheet1.xml");
  assert.match(xml, /<dataBar><cfvo type="min"\/><cfvo type="max"\/><color rgb="FF63C384"\/><\/dataBar>/);
  assert.match(xml, /<extLst><ext [^>]*><x14:conditionalFormattings>[\s\S]*type="autoMin"[\s\S]*<xm:sqref>A1:A4<\/xm:sqref>[\s\S]*<\/extLst><\/worksheet>$/);
  assert.equal(/<x14:id>(.*?)<\/x14:id>/.exec(xml)[1], /<x14:cfRule type="dataBar" id="(.*?)"/.exec(xml)[1]);
  const back = readXlsx(f);
  assert.deepEqual([back.sheets.s1.cf.length, back.sheets.s1.cf[0].rule, back.left], [1, { kind: "scale", show: "bars", color: "#63c384" }, []]);
});

test("icons by value: each step its picture, the newer sets too, the other way round, without the number", () => {
  const m = book(NUMBERS, { op: "cf.add", range: "A1:A5", rule: { kind: "icons" } }, { op: "cells.set", at: "B1", values: [[1], [5], [9]] }, { op: "cf.add", range: "B1:B3", rule: { kind: "icons", icons: "3Stars", points: ["min", 5, 9], bare: true } }, { op: "cells.set", at: "C1", values: [[1], [5], [9]] }, { op: "cf.add", range: "C1:C3", rule: { kind: "icons", icons: "3TrafficLights1", reverse: true } }), at = looks(m);
  assert.deepEqual([0, 3, 4].map((r) => at(r, 0).icon.turn), [90, 90, -90]);           // 4 of 1 to 11 is under a third
  assert.deepEqual([0, 1, 2].map((r) => [at(r, 1).icon.part, at(r, 1).only]), [[0, true], [0.5, true], [1, true]]);
  assert.deepEqual([at(0, 2).icon.color, at(2, 2).icon.color], ["#2f9e5b", "#e5484d"]);
  const f = write(m), xml = text(f, "xl/worksheets/sheet1.xml");
  assert.match(xml, /<iconSet iconSet="3Arrows"><cfvo type="min"\/><cfvo type="percent" val="33"\/><cfvo type="percent" val="67"\/><\/iconSet>/);
  assert.match(xml, /<x14:iconSet iconSet="3Stars" showValue="0"><x14:cfvo type="min"><\/x14:cfvo><x14:cfvo type="num"><xm:f>5<\/xm:f>/);
  const back = readXlsx(f);
  assert.deepEqual(back.left, []);
  const byRange = (x) => Object.fromEntries(x.sheets.s1.cf.map((c) => [c.range, c.rule]));
  assert.deepEqual(byRange(back), byRange(m));
  assert.throws(() => book(NUMBERS, { op: "cf.add", range: "A1:A5", rule: { kind: "icons", icons: "Hearts" } }), /icons is one of 3Arrows/);
});

test("Excel's rules by name come in as what they mean: highest, repeated, above the average, at least, begins with", () => {
  const dxfs = '<dxfs count="2"><dxf><font><b/><i/><strike/></font></dxf><dxf><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>';
  const rule = (range, attrs, f = "") => `<conditionalFormatting sqref="${range}"><cfRule priority="1" ${attrs}>${f ? `<formula>${f}</formula>` : ""}</cfRule></conditionalFormatting>`;
  const f = changed(book({ op: "cells.set", at: "A1", values: [[5, "x", "Tea"], [9, "y", "Jam"], [7, "x", "Toast"], [null, null, null], [1, "z", "tin"]] }), {
    "xl/styles.xml": (s) => s.replace("</styleSheet>", `${dxfs}</styleSheet>`),
    "xl/worksheets/sheet1.xml": cfXml(rule("A1:A5", 'type="top10" dxfId="0" rank="2"') + rule("B1:B5", 'type="duplicateValues" dxfId="1"') + rule("C1:C5", 'type="beginsWith" dxfId="1" operator="beginsWith" text="T"', "LEFT(C1,1)=&quot;T&quot;")
      + rule("D1:D5", 'type="aboveAverage" dxfId="1" aboveAverage="0"') + rule("E1:E5", 'type="cellIs" dxfId="1" operator="greaterThanOrEqual"', "6") + rule("F1:F5", 'type="cellIs" dxfId="1" operator="notEqual"', "&quot;Paid&quot;")),
  });
  const m = readXlsx(f), at = looks(m), names = Object.fromEntries(m.sheets.s1.cf.map((c) => [c.range[0], c.rule.name]));
  assert.deepEqual(names, { A: "highest 2", B: "more than once", C: "begins with “T”", D: "below the average", E: "6 or more", F: 'not "Paid"' });
  assert.deepEqual([0, 1, 2, 3, 4].map((r) => at(r, 0)), [null, { b: true, i: true, st: true }, { b: true, i: true, st: true }, null, null]);
  assert.deepEqual([0, 1, 2, 3, 4].map((r) => at(r, 1)?.fill ?? null), ["#ffc7ce", null, "#ffc7ce", null, null]);
  assert.deepEqual([0, 1, 2, 4].map((r) => at(r, 2)?.fill ?? null), ["#ffc7ce", null, "#ffc7ce", "#ffc7ce"]);
  assert.deepEqual(m.left, []);
  // and out again: bold and italic too
  const out = write(m);
  assert.match(text(out, "xl/styles.xml"), /<dxf><font><b\/><i\/><strike\/><\/font><\/dxf>/);
  assert.deepEqual(looks(readXlsx(out))(1, 0), { b: true, i: true, st: true });
});

test("a rule of Excel's over two ranges at once: repeated and above the average count in both; the highest two of both are said to be left out", () => {
  const dxfs = '<dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>';
  const rule = (attrs) => `<conditionalFormatting sqref="A1:A4 C1:C4"><cfRule priority="1" dxfId="0" ${attrs}/></conditionalFormatting>`;
  const read = (attrs) => readXlsx(changed(book({ op: "cells.set", at: "A1", values: [[1, 1, 3], [2, 1, 8], [4, 1, 9], [6, 1, 1]] }), { "xl/styles.xml": (s) => s.replace("</styleSheet>", `${dxfs}</styleSheet>`), "xl/worksheets/sheet1.xml": cfXml(rule(attrs)) }));
  const marked = (m) => { const at = looks(m); return [0, 1, 2].map((c) => [0, 1, 2, 3].filter((r) => at(r, c)?.fill).map((r) => m.sheets.s1.cells["ABC"[c] + (r + 1)].v)); };
  for (const [attrs, want] of [['type="duplicateValues"', [[1], [], [1]]], ['type="uniqueValues"', [[2, 4, 6], [], [3, 8, 9]]], ['type="aboveAverage"', [[6], [], [8, 9]]]]) {
    const m = read(attrs);
    assert.deepEqual([marked(m), m.left], [want, []], attrs);
    assert.deepEqual(marked(readXlsx(write(m))), want, `${attrs}, out and in again`);
  }
  const m = read('type="top10" rank="2"');
  assert.deepEqual([m.sheets.s1.cf, m.left.map((l) => l.what)], [[], ["Some conditional formats on “Sheet1” (A1:A4, C1:C4)"]]);
});

test("a rule that stops the ones under it does so here too", () => {
  const f = changed(book({ op: "cells.set", at: "A1", values: [[1], [9]] }, { op: "cf.add", range: "A1:A2", rule: { kind: "gt", value: 0, fill: "#ffc7ce" } }), {
    "xl/worksheets/sheet1.xml": (x) => x.replace("<conditionalFormatting", '<conditionalFormatting sqref="A1:A2"><cfRule type="cellIs" priority="0" stopIfTrue="1" operator="equal"><formula>9</formula></cfRule></conditionalFormatting><conditionalFormatting'),
  });
  const at = looks(readXlsx(f));
  assert.deepEqual([at(0, 0).fill, at(1, 0).fill ?? null], ["#ffc7ce", null]);
});

test("on paper: bars, icons, bold by a rule", () => {
  const m = book({ op: "cells.set", at: "A1", values: [[1, 5], [2, 6], [3, 7]] }, { op: "cf.add", range: "A1:A3", rule: { kind: "bars" } }, { op: "cf.add", range: "B1:B3", rule: { kind: "icons" } }, { op: "cf.add", range: "B1:B3", rule: { kind: "gt", value: 6, bold: true } });
  const { html } = printPage(m, createEngine(m), "s1");
  assert.match(html, /<td style="[^"]*linear-gradient\(90deg,transparent 0\.0%,[^"]*33\.3%[^"]*">1<\/td>/);
  assert.match(html, /<td style="[^"]*font-weight:600[^"]*"><span style="float:left;color:#2f9e5b">↑<\/span>7<\/td>/);
});

// ---------- notes and links

test("notes come in, show in the file again, and stay when a cell is emptied, sorted along, copied", () => {
  const m = book({ op: "cells.set", at: "A1", values: [["Rent", 3], ["Fuel", 1]] }, { op: "cells.format", range: "A2:B2", note: "Up from May.\nAsk Mia <why> & when" }, { op: "cells.format", range: "D9", note: "On an empty cell" });
  assert.deepEqual([m.sheets.s1.cells.A2.note, m.sheets.s1.cells.B2.note, m.sheets.s1.cells.D9], ["Up from May.\nAsk Mia <why> & when", undefined, { note: "On an empty cell" }]);
  const f = write(m), files = unzip(f), back = readXlsx(f);
  assert.match(files["xl/worksheets/sheet1.xml"].toString(), /<pageMargins[^>]*\/><legacyDrawing r:id="rIdNotes"\/><\/worksheet>$/);
  assert.match(files["xl/drawings/vmlDrawing1.vml"].toString(), /<x:Row>8<\/x:Row><x:Column>3<\/x:Column>/);
  assert.match(files["[Content_Types].xml"].toString(), /Extension="vml"[\s\S]*\/xl\/comments1\.xml/);
  assert.deepEqual([back.sheets.s1.cells.A2.note, back.sheets.s1.cells.D9.note, back.left], ["Up from May.\nAsk Mia <why> & when", "On an empty cell", []]);
  applyOps(m, [{ op: "sort", range: "A1:B2", by: [{ col: "B" }], header: false }]);
  assert.equal(m.sheets.s1.cells.A1.note, "Up from May.\nAsk Mia <why> & when");
  applyOps(m, [{ op: "cells.clear", range: "A1:B1" }]);
  assert.deepEqual(m.sheets.s1.cells.A1, { note: "Up from May.\nAsk Mia <why> & when" });
  applyOps(m, [{ op: "cells.copy", from: "A1", to: "C1" }, { op: "cells.set", at: "A1", values: [["Rent"]] }]);
  assert.deepEqual([m.sheets.s1.cells.C1.note, m.sheets.s1.cells.A1.v, m.sheets.s1.cells.A1.note?.slice(0, 2)], ["Up from May.\nAsk Mia <why> & when", "Rent", "Up"]);
  const { undo } = applyOps(m, [{ op: "cells.format", range: "A1:C1", note: null }]);
  assert.deepEqual([m.sheets.s1.cells.A1, m.sheets.s1.cells.C1], [{ v: "Rent" }, undefined]);
  applyOps(m, undo);
  assert.equal(m.sheets.s1.cells.C1.note.slice(0, 2), "Up");
});

test("the newer comments come in with who said what, a line each", () => {
  const f = changed(book({ op: "cells.set", at: "A1", values: [["Rent"]] }), {
    "xl/worksheets/_rels/sheet1.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/><Relationship Id="r2" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/></Relationships>',
    "xl/comments1.xml": '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>tc</author></authors><commentList><comment ref="A1" authorId="0"><text><t>[Threaded comment] Your version of Excel allows you to read this</t></text></comment></commentList></comments>',
    "xl/threadedComments/threadedComment1.xml": '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A1" personId="{P1}" id="{1}"><text>Is this with heating?</text></threadedComment><threadedComment ref="A1" personId="{P2}" id="{2}" parentId="{1}"><text>No, that&apos;s apart</text></threadedComment></ThreadedComments>',
    "xl/persons/person.xml": '<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Ann" id="{P1}"/><person displayName="Bo" id="{P2}"/></personList>',
  });
  assert.equal(readXlsx(f).sheets.s1.cells.A1.note, "Ann: Is this with heating?\nBo: No, that's apart");
});

test("links on cells: to a page, a mail address, a place in the book; one that could run something is refused", () => {
  const m = book({ op: "sheet.add", name: "Price list" }, { op: "cells.set", sheet: "Sheet1", at: "A1", values: [["Shop"], ["Mail"], ["Prices"], ["plain"]] },
    { op: "cells.format", sheet: "Sheet1", range: "A1", link: "example.com/a?b=1&c=2#top" }, { op: "cells.format", sheet: "Sheet1", range: "A2", link: "ann@example.com" }, { op: "cells.format", sheet: "Sheet1", range: "A3", link: "#'Price list'!B4" });
  const c = m.sheets.s1.cells, links = (x) => ["A1", "A2", "A3", "A4"].map((a) => x.sheets.s1.cells[a].link);
  assert.deepEqual(links(m), ["https://example.com/a?b=1&c=2#top", "mailto:ann@example.com", "#'Price list'!B4", undefined]);
  const f = write(m), xml = text(f, "xl/worksheets/sheet1.xml");
  assert.match(xml, /<hyperlinks><hyperlink ref="A1" r:id="rIdL1" location="top"\/><hyperlink ref="A2" r:id="rIdL2"\/><hyperlink ref="A3" location="'Price list'!B4"\/><\/hyperlinks><pageMargins/);
  assert.match(text(f, "xl/worksheets/_rels/sheet1.xml.rels"), /Target="https:\/\/example\.com\/a\?b=1&amp;c=2" TargetMode="External"/);
  assert.deepEqual(links(readXlsx(f)), links(m));
  for (const bad of ["javascript:alert(1)", " java\tscript:alert(1)", "data:text/html,x", "file:///etc/hosts"]) assert.throws(() => applyOps(m, [{ op: "cells.format", sheet: "Sheet1", range: "A4", link: bad }]), /link is/, bad);
  // emptied, the link goes with its words; typed over, it stays
  applyOps(m, [{ op: "cells.set", sheet: "Sheet1", at: "A1", values: [["Web shop"]] }, { op: "cells.clear", sheet: "Sheet1", range: "A2" }]);
  assert.deepEqual([c.A1.link, m.sheets.s1.cells.A2], ["https://example.com/a?b=1&c=2#top", undefined]);
});

test("a link to a file on a computer is said, not kept", () => {
  const f = changed(book({ op: "cells.set", at: "A1", values: [["Plan"], ["Site"]] }), {
    "xl/worksheets/sheet1.xml": (x) => x.replace("<pageMargins", '<hyperlinks><hyperlink ref="A1" r:id="r1"/><hyperlink ref="A2" r:id="r2"/></hyperlinks><pageMargins'),
    "xl/worksheets/_rels/sheet1.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="file:///C:\\plan.docx" TargetMode="External"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>',
  });
  const m = readXlsx(f);
  assert.deepEqual([m.sheets.s1.cells.A1.link, m.sheets.s1.cells.A2.link], [undefined, "https://example.com/"]);
  assert.deepEqual(m.left.map((l) => l.what), ["The link on “Sheet1” (A1)"]);
});

test("where a cell leads: its own link, HYPERLINK's address whatever its name says, a web address typed; a link follows its tab's new name", () => {
  const m = book({ op: "cells.set", at: "A1", values: [['=HYPERLINK("https://example.com/"&B1,"Order "&B1)', 12], ["https://example.com/x", "see https://example.com"], ['=IF(B1>5,HYPERLINK("#Two!B2","there"),"no")', '=HYPERLINK("javascript:alert(1)","x")'], ['=HYPERLINK("mailto:ann@example.com")', "x"]] }, { op: "sheet.add", name: "Two" }, { op: "cells.format", sheet: "s1", range: "B4", link: "#Two!C3" });
  const e = createEngine(m), to = (r, c) => linkOf(m.sheets.s1.cells["AB"[c] + (r + 1)], { value: e.value("s1", r, c), evalText: (t) => e.evalText(t, "s1", r, c) })?.href ?? null;
  assert.deepEqual([to(0, 0), to(1, 0), to(1, 1), to(2, 0), to(2, 1), to(3, 0), to(3, 1)], ["https://example.com/12", "https://example.com/x", null, "#Two!B2", null, "mailto:ann@example.com", "#Two!C3"]);
  const { undo } = applySheetOps(m, [{ op: "sheet.rename", sheet: "Two", name: "Price list" }]);
  assert.equal(m.sheets.s1.cells.B4.link, "#'Price list'!C3");
  applySheetOps(m, undo);
  assert.equal(m.sheets.s1.cells.B4.link, "#Two!C3");
  assert.match(printPage(m, createEngine(m), "s1").html, /<a href="https:\/\/example\.com\/12">Order 12<\/a>/);
});

test("a tab's colour, how it prints, the height Excel fitted a row to, and small charts in cells come in and go out", () => {
  const f = changed(book({ op: "cells.set", at: "A1", values: [["Title"], ["a long line that is wrapped over more than one"], ["x"]] }, { op: "cells.format", range: "A1", size: 20 }, { op: "cells.format", range: "A2", wrap: "wrap" }, { op: "cells.set", at: "C1", values: [[3, 5, 2, null, null, "taken"]] }), {
    "xl/worksheets/sheet1.xml": (x) => x.replace(/<worksheet [^>]*>/, (m) => `${m}<sheetPr><tabColor rgb="FF2F9E5B"/></sheetPr>`).replace('<row r="3"', '<row r="3" ht="45"').replace(/<pageMargins[^>]*\/>/, '$&<pageSetup orientation="landscape"/>')
      .replace("</worksheet>", '<extLst><ext xmlns:x14="x" uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"><x14:sparklineGroups xmlns:xm="y"><x14:sparklineGroup type="column" minAxisType="custom" manualMin="0"><x14:colorSeries rgb="FF00AA00"/><x14:sparklines><x14:sparkline><xm:f>Sheet1!C1:E1</xm:f><xm:sqref>F1</xm:sqref></x14:sparkline><x14:sparkline><xm:f>Sheet1!C1:E1</xm:f><xm:sqref>H1</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst></worksheet>'),
  });
  const m = readXlsx(f), S = m.sheets.s1;
  assert.deepEqual([m.book.sheets[0].color, m.book.sheets[0].print], ["#2f9e5b", { side: "landscape" }]);
  assert.deepEqual([S.rows["1"].h > 35, S.rows["2"].h > 40, S.rows["3"].h], [true, true, 60]);
  assert.deepEqual([S.cells.F1, S.cells.H1.v], [{ f: '=SPARKLINE(C1:E1,{"charttype","column";"ymin",0})', s: { color: "#00aa00" } }, "taken"]);
  assert.equal(createEngine(m).show("s1", 0, 5).text.length, 3);
  assert.deepEqual(m.left.map((l) => l.what), ["The small chart on “Sheet1” (H1)"]);
  const left = [], out = write(m, left), xml = text(out, "xl/worksheets/sheet1.xml");
  assert.match(xml, /<sheetPr><tabColor rgb="FF2F9E5B"\/><\/sheetPr>/);
  assert.match(xml, /type="column"[^>]*minAxisType="custom"[\s\S]*<xm:f>'?Sheet1'?!C1:E1<\/xm:f><xm:sqref>F1<\/xm:sqref>/);
  assert.deepEqual(left, []);
  const again = readXlsx(out);
  assert.deepEqual([again.sheets.s1.cells.F1, again.book.sheets[0].color, again.sheets.s1.rows["3"]], [S.cells.F1, "#2f9e5b", { h: 60 }]);
});

test("a tab takes a colour and gives it up, and a copy of it has it", () => {
  const m = book({ op: "sheet.color", color: "#E5484D" }), one = () => m.book.sheets.map((s) => s.color ?? null);
  assert.deepEqual(one(), ["#e5484d"]);
  const { undo } = applySheetOps(m, [{ op: "sheet.duplicate", sheet: "s1" }, { op: "sheet.color", sheet: "s1", color: null }]);
  assert.deepEqual(one(), [null, "#e5484d"]);
  applySheetOps(m, undo);
  assert.deepEqual(one(), ["#e5484d"]);
  assert.throws(() => applySheetOps(m, [{ op: "sheet.color", sheet: "s1", color: "redish" }]), /color is like "#e5484d", or a name like red/);
});

test("a colour by its name is the same on the screen, on paper and in Excel; what is no colour is refused in words", () => {
  const m = book({ op: "cells.set", at: "A1", values: [[5], [20], [{ v: 1, s: { fill: "Light Green", b: true } }]] }, { op: "cells.format", range: "A1", fill: "yellow", color: "rgb(255, 0, 0)" }, { op: "cells.borders", range: "A1", kind: "top", color: "navy" },
    { op: "cf.add", range: "A1:A2", rule: { kind: "gt", value: 10, fill: "orange" } }, { op: "cf.add", range: "C1:C2", rule: { kind: "scale", colors: ["white", "green"] } }, { op: "sheet.color", sheet: "s1", color: "Red" });
  const want = (S, name) => assert.deepEqual([S.cells.A1.s.fill, S.cells.A1.s.color, S.cells.A1.s.bt, S.cells.A3.s.fill, S.cf.find((x) => x.range === "A1:A2").rule.fill, S.cf.find((x) => x.range === "C1:C2").rule.colors], ["#ffff00", "#ff0000", "thin #000080", "#90ee90", "#ffa500", ["#ffffff", "#008000"]], name);
  want(m.sheets.s1, "kept"); assert.equal(m.book.sheets[0].color, "#ff0000");
  want(Object.values(readXlsx(write(m)).sheets)[0], "in Excel and back");
  // one that was kept by its name before goes out as that colour too
  const old = structuredClone(m); Object.assign(old.sheets.s1.cells.A1.s, { fill: "yellow", color: "red", bt: "thin navy" }); old.sheets.s1.cf[0].rule.fill = "orange";
  want(Object.values(readXlsx(write(old)).sheets)[0], "by its name in the file");
  const paper = printPage(old, createEngine(old), "s1", { title: "" }).html;
  assert.match(paper, /background:#ffff00/); assert.match(paper, /background:#ffa500/);
  // the colour taken off, and what is none
  applyOps(m, [{ op: "cells.format", range: "A1", fill: "none" }]); assert.equal(m.sheets.s1.cells.A1.s.fill, undefined);
  for (const op of [{ op: "cells.format", range: "A1", fill: "brand/accent" }, { op: "cells.format", range: "A1", style: { color: "reddish" } }, { op: "cells.set", at: "A1", values: [[{ v: 1, s: { fill: "reddish" } }]] }, { op: "cells.borders", range: "A1", color: "reddish" }, { op: "cf.add", range: "A1", rule: { kind: "gt", value: 1, fill: "reddish" } }])
    assert.throws(() => applyOps(m, [op]), /is a colour like "#fde68a", or a name like yellow, not "(reddish|brand\/accent)"/, JSON.stringify(op));
});

test("a cell with a colour an older version took as it was (oklch, a variable) can be copied and put back; a new one is refused", () => {
  const m = book({ op: "cells.set", at: "A1", values: [["Tea"]] });
  for (const c of ["oklch(0.7 0.1 200)", "var(--accent)", "currentColor"]) {
    applyOps(m, [{ op: "cells.set", at: "B2", values: [[{ v: "Tea", s: { fill: c, b: true } }]] }]);
    assert.deepEqual(m.sheets.s1.cells.B2.s, { fill: c, b: true });
    assert.throws(() => applyOps(m, [{ op: "cells.format", range: "A1", fill: c }]), /is a colour like/);
  }  // (an address in one would be fetched where the cell's colour is shown)
  for (const c of ["var(--x, url(https://tracker.example/p.png))", "color-mix(in srgb, red, URL(//e.example/a))", "var(--x, u\\72l(//e.example/a))"])
    assert.throws(() => applyOps(m, [{ op: "cells.set", at: "B2", values: [[{ v: 1, s: { fill: c } }]] }]), /is a colour like/, c);
});
