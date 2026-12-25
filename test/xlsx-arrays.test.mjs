// Formulas and cells in the Excel file: formulas that spill go out as Excel's own dynamic arrays and come back as one
// formula, what Excel has no function for goes out as its value, and cells of every kind keep what they hold.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { FUNCS } from "../viewer/sheet-funcs.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { fileFormula, openFormula, NOT_EXCEL } from "../lib/xlsx-formulas.mjs";
import { zip, crc32 } from "../lib/zip.mjs";
import { checkPackage } from "./xlsx-strict.mjs";

const bookOf = (...values) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; for (const [at, v] of values) applySheetOps(m, [{ op: "cells.set", at, values: v }]); return m; };
const write = (m) => { const e = createEngine(m); const buf = xlsx(m, { value: e.value, engine: e }); return { buf, files: checkPackage(buf) }; };
const sheetXml = (files, n = 1) => files[`xl/worksheets/sheet${n}.xml`].toString();
const cellXml = (xml, a) => new RegExp(`<c r="${a}"(?:[^>]*/>|[\\s\\S]*?</c>)`).exec(xml)?.[0];
const show = (m, a, sid = "s1") => { const p = /([A-Z]+)(\d+)/.exec(a); return createEngine(m).show(sid, Number(p[2]) - 1, p[1].charCodeAt(0) - 65).text; };

// A workbook another program wrote: its sheets' rows, and any other parts.
function foreign(sheets, { wb = "", wbPr = "", styles = null, parts = {} } = {}) {
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const list = Object.entries(sheets), R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return zip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: `<Relationships><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<workbook ${main}>${wbPr}<sheets>${list.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join("")}</sheets>${wb}</workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships>${list.map((_, i) => `<Relationship Id="r${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="s" Type="${R}/styles" Target="styles.xml"/><Relationship Id="t" Type="${R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: styles || '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>' },
    ...list.map(([, rows], i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: rows.startsWith("<") && !rows.startsWith("<row") ? rows : `<worksheet ${main}><sheetData>${rows}</sheetData></worksheet>` })),
    ...Object.entries(parts).map(([name, data]) => ({ name, data })),
  ]);
}
const read = (rows, opts) => readXlsx(foreign({ Sheet1: rows }, opts));

// ---------- formulas that spill

test("SORT, FILTER, UNIQUE and SEQUENCE go out as dynamic arrays with their values, as Excel writes them", () => {
  const m = bookOf(["A1", [[3, "c"], [1, "a"], [2, "b"], [2, "b"]]], ["D1", [["=SORT(A1:A4)", "=UNIQUE(B1:B4)", "=SEQUENCE(2,2)"]]], ["I1", [["=FILTER(A1:B4,A1:A4>1)"]]]);
  const { buf, files } = write(m);
  const xml = sheetXml(files);
  assert.equal(cellXml(xml, "D1"), '<c r="D1" cm="1"><f t="array" ref="D1:D4">_xlfn._xlws.SORT(A1:A4)</f><v>1</v></c>');
  assert.equal(cellXml(xml, "D4"), '<c r="D4"><v>3</v></c>');
  assert.equal(cellXml(xml, "E1"), '<c r="E1" t="str" cm="1"><f t="array" ref="E1:E3">_xlfn.UNIQUE(B1:B4)</f><v>c</v></c>'.replace(' t="str" cm="1"', ' cm="1" t="str"'));
  assert.match(cellXml(xml, "F1"), /<f t="array" ref="F1:G2">_xlfn\.SEQUENCE\(2,2\)<\/f>/);
  assert.match(cellXml(xml, "I1"), /<f t="array" ref="I1:J3">_xlfn\._xlws\.FILTER\(A1:B4,A1:A4&gt;1\)<\/f>/);
  assert.match(xml, /<dimension ref="A1:J4"\/>/);
  assert.match(files["xl/metadata.xml"].toString(), /metadataType name="XLDAPR".*dynamicArrayProperties fDynamic="1".*<cellMetadata count="1"><bk><rc t="1" v="0"\/><\/bk><\/cellMetadata>/);
  assert.match(files["[Content_Types].xml"].toString(), /PartName="\/xl\/metadata\.xml" ContentType="[^"]*sheetMetadata\+xml"/);
  assert.match(files["xl/_rels/workbook.xml.rels"].toString(), /relationships\/sheetMetadata" Target="metadata\.xml"/);
  // back: one formula each, nothing typed under it, so it still follows its data
  const back = readXlsx(buf);
  assert.deepEqual(Object.keys(back.sheets.s1.cells).filter((a) => /^[D-Z]/.test(a)), ["D1", "E1", "F1", "I1"]);
  assert.equal(back.sheets.s1.cells.I1.f, "=FILTER(A1:B4,A1:A4>1)");
  applySheetOps(back, [{ op: "cells.set", at: "A1", values: [[9]] }]);
  assert.equal(show(back, "D4"), "9");
  // a file with no such formula has no such part
  assert.equal(write(bookOf(["A1", [["=SUM(1,2)"]]])).files["xl/metadata.xml"], undefined);
});

test("a formula on whole ranges is marked as one, so Excel doesn't read a single cell of each", () => {
  const m = bookOf(["A1", [[1, 10], [2, 20], [3, 30]]], ["D1", [["=SUM(A1:A3*B1:B3)", "=A1:A3*2", "=SUM(A1:A3)", "=SUMIF(A1:A3,\">1\",B1:B3)", "=IF(A1>0,A1,B1)"]]]);
  const xml = sheetXml(write(m).files);
  assert.match(cellXml(xml, "D1"), /cm="1"><f t="array" ref="D1">SUM\(A1:A3\*B1:B3\)<\/f><v>140</);
  assert.match(cellXml(xml, "E1"), /<f t="array" ref="E1:E3">A1:A3\*2</);
  for (const a of ["F1", "G1", "H1"]) assert.doesNotMatch(cellXml(xml, a), /array|cm=/);
});

test("a formula held up by a cell in its way keeps that cell; a spill over merged cells takes the merge apart", () => {
  const m = bookOf(["A1", [[3], [1], [2]]], ["C1", [["=SORT(A1:A3)"], [null], ["mine"]]], ["E1", [["=SORT(A1:A3)"]]]);
  applySheetOps(m, [{ op: "merge", range: "E2:F2" }, { op: "merge", range: "H1:I1" }]);
  const { buf, files } = write(m);
  assert.equal(cellXml(sheetXml(files), "C1"), '<c r="C1" cm="1" t="e"><f t="array" ref="C1">_xlfn._xlws.SORT(A1:A3)</f><v>#VALUE!</v></c>');
  assert.match(sheetXml(files), /<mergeCells count="1"><mergeCell ref="H1:I1"\/>/);
  const back = readXlsx(buf);
  assert.equal(back.sheets.s1.cells.C3.v, "mine");
  assert.equal(show(back, "C1"), "#SPILL!");
});

test("prefixes go on every function that needs one, never inside text, and come off again", () => {
  const f = '=TEXTJOIN(",",TRUE,SORT(UNIQUE(A1:A3)),"SORT(x) IFS(y)",ifs(A1>1,XLOOKUP(A1,A1:A3,B1:B3)))';
  const out = fileFormula(f);
  assert.equal(out, '_xlfn.TEXTJOIN(",",TRUE,_xlfn._xlws.SORT(_xlfn.UNIQUE(A1:A3)),"SORT(x) IFS(y)",_xlfn.IFS(A1>1,_xlfn.XLOOKUP(A1,A1:A3,B1:B3)))');
  assert.equal(openFormula(out), f.replace("ifs(", "IFS("));
  assert.equal(openFormula('"_xlfn.x"&_xlfn.CONCAT(A1)'), '="_xlfn.x"&CONCAT(A1)');
  // functions ours doesn't work out keep theirs through a round trip, and names a LET makes up are marked
  assert.equal(fileFormula("=STDEV.S(A1:A9)+SORTBY(A1:A3,B1:B3)"), "_xlfn.STDEV.S(A1:A9)+_xlfn.SORTBY(A1:A3,B1:B3)");
  assert.equal(fileFormula("=LET(x,A1,x*2)"), "_xlfn.LET(_xlpm.x,A1,_xlpm.x*2)");
  assert.equal(openFormula("_xlfn.LET(_xlpm.x,A1,_xlpm.x*2)"), "=LET(x,A1,x*2)");
});

test("what Excel would refuse in a formula is put right: missing arguments, long text, sheets that aren't there", () => {
  assert.equal(fileFormula("=ROUND(A1)+roundup(B1, 2)"), "ROUND(A1,0)+ROUNDUP(B1, 2)");
  assert.equal(fileFormula("=ROUND(SUM(A1,B1))"), "ROUND(SUM(A1,B1),0)");
  for (const f of ["=IF()", "=LEN(A1,B1)", "=1+", "=PIVOT(,\"rows\",A1:A3)", "=SUM(QUERY(A1:B3,\"x\"))"]) assert.equal(fileFormula(f), null, f);
  assert.equal(fileFormula(`="${"a".repeat(300)}"&A1`), `("${"a".repeat(255)}"&"${"a".repeat(45)}")&A1`);
  assert.equal(fileFormula("=Gone!A1+#CYCLE!", { sheets: new Map([["data", "Data"]]) }), "#REF!+#VALUE!");
  for (const name of Object.keys(FUNCS).filter((n) => !NOT_EXCEL.has(n))) {
    // every function of ours goes out as itself when called as its signature says
    const args = FUNCS[name].args.split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("[") && !x.endsWith("]") && x !== "…").map(() => "A1");
    assert.ok(fileFormula(`=${name}(${args.join(",")})`), name);
  }
});

test("a function Excel has not goes out as its value, and a formula that can't be read as its text", () => {
  FUNCS.QUERY = { args: "range, query", desc: "", fn: () => [["k", 1], ["l", 2]] };
  try {
    const m = bookOf(["A1", [["=QUERY(A5:B6,\"x\")"]]], ["D1", [["=1+"], ["=IF()"]]]);
    const { buf, files } = write(m);
    assert.doesNotMatch(sheetXml(files), /<f/);
    const c = readXlsx(buf).sheets.s1.cells;
    assert.deepEqual([c.A1.v, c.B1.v, c.A2.v, c.B2.v, c.D1.v], ["k", 1, "l", 2, "=1+"]);
  } finally { delete FUNCS.QUERY; }
});

// ---------- formulas from other programs

test("an uploaded file's formulas open as ours: shared, arrays, spill references, one cell of a range", () => {
  const back = read('<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t="shared" ref="B1:B3" si="0">A1*2&amp;"A1"</f><v>2</v></c>'
    + '<c r="C1" cm="1"><f t="array" ref="C1:C3">_xlfn._xlws.SORT(A1:A3)</f><v>1</v></c><c r="D1"><f>SUM(_xlfn.ANCHORARRAY(C1))</f><v>6</v></c></row>'
    + '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t="shared" si="0"/><v>4</v></c><c r="C2"><v>2</v></c><c r="D2"><f>A1:A3*10</f><v>20</v></c><c r="E2"><f>_xlfn.SINGLE(A:A)+1</f><v>3</v></c></row>'
    + '<row r="3"><c r="A3"><v>3</v></c><c r="B3"><f t="shared" si="0"/><v>6</v></c><c r="C3"><v>3</v></c><c r="D3"><f t="array" ref="D3">SUM(A1:A3*A1:A3)</f><v>14</v></c></row>');
  const c = back.sheets.s1.cells;
  assert.equal(c.B3.f, '=A3*2&"A1"');
  assert.equal(c.C2, undefined);
  assert.equal(show(back, "D1"), "6");
  assert.equal(show(back, "D2"), "20");
  assert.equal(show(back, "E2"), "3");
  assert.equal(show(back, "D3"), "14");
});

test("names of every kind, tables, sheets across and other files' cells open with the right numbers", () => {
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const n = (a, v) => `<c r="${a}"><v>${v}</v></c>`, f = (a, text, v) => `<c r="${a}"><f>${text}</f><v>${v}</v></c>`;
  const buf = foreign({
    Jan: `<row r="1">${n("A1", 10)}</row>`, Feb: `<row r="1">${n("A1", 20)}</row>`, "März": `<row r="1">${n("A1", 30)}</row>`,
    Sales: `<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Net price</t></is></c></row><row r="2">${n("A2", 1)}${n("B2", 100)}</row><row r="3">${n("A3", 2)}${n("B3", 200)}${f("D3", "Orders[[#This Row],[Net price]]*Tax", 42)}</row>`,
    Sum: `<row r="1">${f("A1", "SUM(Jan:März!A1)", 60)}${f("B1", "SUM(Orders[Net price])", 300)}${f("C1", "März!A1*Tax", 6.3)}${f("D1", "[1]Other!$A$1+1", 77)}${f("E1", "SUM(Prices)+Own", 305)}${f("F1", 'COUNTA(Orders[#All])&amp;"Tax"', 0)}</row>`,
  }, {
    wb: `<definedNames><definedName name="Tax">0.21</definedName><definedName name="Prices">Sales!$B$2:$B$3</definedName><definedName name="Own" localSheetId="4">5</definedName><definedName name="Broken">#REF!</definedName></definedNames>`,
    parts: {
      "xl/worksheets/_rels/sheet4.xml.rels": `<Relationships><Relationship Id="r1" Type="${R}/table" Target="../tables/table1.xml"/></Relationships>`,
      "xl/tables/table1.xml": '<table name="Orders" displayName="Orders" ref="A1:B3"><tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Net price"/></tableColumns></table>',
    },
  });
  const back = readXlsx(buf);
  assert.deepEqual(["A1", "B1", "C1", "D1", "E1", "F1"].map((a) => show(back, a, "s5")), ["60", "300", "6.3", "77", "305", "6Tax"]);
  assert.equal(show(back, "D3", "s4"), "42");
  assert.equal(back.sheets.s5.cells.D1.f, undefined);
  // a constant among the names does not cost the workbook its named ranges
  assert.deepEqual(Object.keys(back.book.names), ["Prices"]);
});

// ---------- the cells

test("text, booleans, errors, dates and formats keep what they hold", () => {
  const long = "x".repeat(40000);
  const m = bookOf();
  m.sheets.s1.cells = {
    A1: { v: "  lead\u0007 and\r\nlines _x0041_ " }, A2: { v: "007", fmt: "@" }, A3: { v: long }, A4: { v: false }, A5: { f: "=1/0" }, A6: { f: "=A6" },
    A7: { f: '="tab"&" _x0041_"' }, A8: { f: "=TODAY()" }, A9: { v: 12, fmt: '0.0 km;-0.0 "km"' }, A10: { v: 46000, fmt: "yyyy-mm-dd" }, A11: { v: 46000.5, fmt: "[$-409]mmm d at h:mm AM/PM" }, B1: { v: 100, fmt: "$#,##0.00" }, B2: { f: "=SUM(B1:B1)" }, B3: { v: "lone \ud800 half" },
  };
  const { buf, files } = write(m);
  const c = readXlsx(buf).sheets.s1.cells;
  assert.equal(c.A1.v, m.sheets.s1.cells.A1.v);
  assert.equal(c.A2.v, "007");
  assert.equal(c.A3.v.length, 32767);
  assert.equal(c.A4.v, false);
  assert.equal(cellXml(sheetXml(files), "A6").includes("<v>#VALUE!</v>"), true);
  assert.match(cellXml(sheetXml(files), "A7"), /<v>tab _x005F_x0041_<\/v>/);
  // a formula shows its date or its money in Excel too
  assert.match(c.A8.fmt, /yy/);
  assert.equal(c.B2.fmt, "$#,##0.00");
  assert.match(files["xl/styles.xml"].toString(), /formatCode="0\.0 &quot;km&quot;;-0\.0 &quot;km&quot;"/);
  assert.match(files["xl/styles.xml"].toString(), /formatCode="yyyy-mm-dd"/);
  assert.match(files["xl/styles.xml"].toString(), /formatCode="\[\$-409\]mmm d \\a\\t h:mm AM\/PM"/);
});

test("cells of other programs: rich text, reading aids, cells without addresses, 1904 dates, ISO dates, errors, prefixes", () => {
  const shared = '<sst><si><r><t>Bold </t></r><r><rPr><b/></rPr><t xml:space="preserve">and plain</t></r></si><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si><si><t>a_x000D_b</t></si></sst>';
  const rows = '<row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="s"><v>2</v></c></row><row><c s="1"><v>1000</v></c><c t="d"><v>2026-12-10T00:00:00</v></c><c t="e"><v>#N/A</v></c><c t="b"><v>1</v></c></row>';
  const back = read(rows, { wbPr: '<workbookPr date1904="1"/>', parts: { "xl/sharedStrings.xml": shared } });
  const c = back.sheets.s1.cells;
  assert.deepEqual([c.A1.v, c.B1.v, c.C1.v], ["Bold and plain", "東京", "a\rb"]);
  assert.equal(c.A2.v, 2462);
  assert.equal(show(back, "B2"), "2026-12-10");
  assert.equal(createEngine(back).value("s1", 1, 2).error, "#N/A");
  assert.equal(c.D2.v, true);
  const px = readXlsx(foreign({ Sheet1: '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1" hidden="true"><x:c r="A1"><x:v>5</x:v></x:c></x:row></x:sheetData></x:worksheet>' }));
  assert.equal(px.sheets.s1.cells.A1.v, 5);
  assert.equal(px.sheets.s1.rows["1"].hidden, true);
});

test("white words on a theme colour stay readable: theme, tint and numbered colours", () => {
  const theme = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`;
  const styles = '<styleSheet><fonts><font><color theme="0"/></font><font><color indexed="10"/></font></fonts><fills><fill><patternFill patternType="solid"><fgColor theme="4"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor theme="4" tint="-0.5"/></patternFill></fill></fills><cellXfs><xf fontId="0" fillId="0"/><xf fontId="1" fillId="1"/></cellXfs></styleSheet>';
  const c = read('<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="1"><v>1</v></c></row>', { styles, parts: { "xl/theme/theme1.xml": theme } }).sheets.s1.cells;
  assert.deepEqual(c.A1.s, { color: "#ffffff", fill: "#4472c4" });
  assert.deepEqual(c.B1.s, { color: "#ff0000", fill: "#223962" });
});

test("sheets and names go out as Excel allows them, and everything that names them follows", () => {
  const long = "A very long name for a sheet about the year";
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Start", hidden: true }, { id: "s2", name: `${long} 2025` }, { id: "s3", name: `${long} 2026` }, { id: "s4", name: "R1C1" }] }, sheets: { s1: emptySheet(), s2: emptySheet(), s3: emptySheet(), s4: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", sheet: "s2", at: "A1", values: [[1]] }, { op: "cells.set", sheet: "s3", at: "A1", values: [[2]] }, { op: "cells.set", sheet: "s4", at: "A1", values: [["a", 4], ["b", 5]] },
    { op: "cells.set", sheet: "s1", at: "A1", values: [[`='${long} 2026'!A1`, "=R1C1!B1", "=SUM(Total)", "=R9"]] }, { op: "name.set", name: "Total", ref: "R1C1!B1:B2" },
    { op: "chart.add", sheet: "s1", range: `'${long} 2026'!A1`, id: "c" },
  ]);
  m.book.names.R9C = "R1C1!B1";
  const { buf, files } = write(m);
  const wb = files["xl/workbook.xml"].toString();
  const names = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((x) => x[1]);
  assert.ok(names.every((n) => n.length <= 31) && new Set(names).size === 4, names.join());
  assert.match(wb, /activeTab="1"/);
  // absolute, so the name is the same cells from anywhere
  assert.match(wb, /<definedName name="Total">'R1C1'!\$B\$1:\$B\$2<\/definedName>/);
  assert.match(wb, /<definedName name="_R9C">/);
  assert.match(cellXml(sheetXml(files), "B1"), /<f>'R1C1'!B1<\/f>/);
  const back = readXlsx(buf);
  assert.deepEqual(["A1", "B1", "C1"].map((a) => show(back, a)), ["2", "4", "9"]);
  assert.equal(back.sheets.s1.charts[0].range, `'${names[2]}'!A1`);
});

test("a zip that leaves its sizes to the list at its end opens (Google Sheets and Java programs write one)", () => {
  const { buf } = write(bookOf(["A1", [["hello", 5]]]));
  // the same entries with no CRC or sizes before their data and a descriptor after it
  const parts = [], dir = [];
  let at = 0, p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const n = buf.readUInt16LE(p + 26), size = buf.readUInt32LE(p + 18), head = Buffer.from(buf.subarray(p, p + 30 + n)), raw = buf.subarray(p + 30 + n, p + 30 + n + size);
    const data = buf.readUInt16LE(p + 8) ? zlib.inflateRawSync(raw) : raw;
    const tail = Buffer.alloc(16); tail.writeUInt32LE(0x08074b50, 0); tail.writeUInt32LE(crc32(data), 4); tail.writeUInt32LE(size, 8); tail.writeUInt32LE(data.length, 12);
    head.writeUInt16LE(head.readUInt16LE(6) | 8, 6); head.fill(0, 14, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(buf.readUInt16LE(p + 8), 10); c.writeUInt32LE(crc32(data), 16); c.writeUInt32LE(size, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n, 28); c.writeUInt32LE(at, 42);
    parts.push(head, raw, tail); dir.push(c, head.subarray(30));
    at += head.length + size + 16; p += 30 + n + size;
  }
  const end = Buffer.alloc(22), list = Buffer.concat(dir);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  assert.equal(readXlsx(Buffer.concat([...parts, list, end])).sheets.s1.cells.A1.v, "hello");
});

// ---------- out and back, the formula as it was

test("formulas go out and come back as they were: lists in them, @ranges, what a formula spills, names of functions, a deleted spill", () => {
  const list = ["=LARGE(A1:A4,{1,2,3})", "=WEEKDAY({1,2;3,4})", "=REDUCE(0,{1,2;3,4},SUM)", "=SUM({1,2;3,4},{5,6})", "=ROUND({1.5,2.5},0)", "=@A1:A40", "=SUM(@A1:A40,1)", "=@Nums", "=B1:B2", "=SUM(#REF!#)", "=SUM(I1#)", "=A1#",
    "=LET(sum,A1,b,sum*2,b&\"_xlfn.SORT(\")", "=LAMBDA(a,[b],IF(ISOMITTED(b),a,b))(3)", "=MAP(A1:A3,LAMBDA(q,Twice(q)))", "=Twice(A1:A3)", "=BYROW(A1:B3,SUM)"];
  const m = bookOf(["A1", [[1, "x"], [2, "y"], [3, 5], [4, 6]]], ["I1", [["=SEQUENCE(3)"]]]);
  applySheetOps(m, [{ op: "name.set", name: "Nums", ref: "Sheet1!A1:A40" }, { op: "name.set", name: "Twice", ref: "=LAMBDA(x,x*2)" }]);
  list.forEach((f, i) => applySheetOps(m, [{ op: "cells.set", at: `${"CDEFG"[i % 5]}${Math.floor(i / 5) * 9 + 1}`, values: [[f]] }]));
  const { buf } = write(m), back = readXlsx(buf), [a, b] = [createEngine(m), createEngine(back)];
  for (const [at, c] of Object.entries(m.sheets.s1.cells)) assert.deepEqual([at, back.sheets.s1.cells[at]?.f ?? back.sheets.s1.cells[at]?.v], [at, c.f ?? c.v]);
  assert.deepEqual(Object.keys(back.sheets.s1.cells).sort(), Object.keys(m.sheets.s1.cells).sort(), "nothing a formula spilled is a cell of its own");
  for (let r = 0; r < 40; r++) for (let c = 0; c < 12; c++) assert.equal(b.show("s1", r, c).text, a.show("s1", r, c).text, `row ${r + 1}, column ${c + 1}`);
  assert.deepEqual(back.book.names, m.book.names);
});

test("a whole column that can't spill where it stands stays a formula, and errors a formula spilled are not typed errors", () => {
  const m = bookOf(["A1", [[1], [0], ["x"]]], ["C5", [["=A:A", "=1/A1:A3"]]]);
  const back = readXlsx(write(m).buf);
  assert.deepEqual([back.sheets.s1.cells.C5.f, back.sheets.s1.cells.D5.f, back.sheets.s1.cells.D6], ["=A:A", "=1/A1:A3", undefined]);
  assert.deepEqual([show(back, "D5"), show(back, "D6"), show(back, "D7")], ["1", "#DIV/0!", "#VALUE!"]);
});

test("a name this workbook can't have stays out by itself, and formulas that use it keep their numbers", () => {
  const names = '<definedNames><definedName name="constructor">Sheet1!$A$1</definedName><definedName name="Rate">Sheet1!$A$1</definedName></definedNames>';
  const back = read('<row r="1"><c r="A1"><v>4</v></c><c r="B1"><f>constructor*2</f><v>8</v></c><c r="C1"><f>Rate*3</f><v>12</v></c></row>', { wb: names });
  assert.deepEqual(back.book.names, { Rate: "Sheet1!$A$1" });
  assert.deepEqual([show(back, "B1"), show(back, "C1"), back.sheets.s1.cells.C1.f], ["8", "12", "=Rate*3"]);
});

test("a name for a formula goes out with addresses that stay where they are", () => {
  const model = { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }, { id: "s2", name: "My data" }], names: { Total: "=SUM(Sheet1!B2:B5)+'My data'!C$3", Cols: "=SUM(Sheet1!B:C)", Plus: "=LAMBDA(x,x+Sheet1!$A1)" }, locale: "en-US" }, sheets: { s1: { ...emptySheet(), cells: { B2: { v: 1 }, D5: { f: "=Total" } } }, s2: emptySheet() } };
  const wb = write(model).files["xl/workbook.xml"].toString();
  const of = (n) => new RegExp(`<definedName name="${n}">([^<]*)<`).exec(wb)[1].replaceAll("&apos;", "'").replaceAll("&#39;", "'");
  assert.equal(of("Total"), "SUM(Sheet1!$B$2:$B$5)+'My data'!$C$3");
  assert.equal(of("Cols"), "SUM(Sheet1!$B:$C)");
  assert.match(of("Plus"), /Sheet1!\$A\$1/);
});

// ---------- filters in a file

// A1:B5 is Name, Amount with 1, 2, 3, 4; hidden: rows with hidden="1"; B7 and B8 count with SUBTOTAL(9) and (3)
const filtered = (columns, hidden, { names = ["x", "y", "x", ""], part = false } = {}) => {
  const row = (r, cells) => `<row r="${r}"${hidden.includes(r) ? ' hidden="1"' : ""}>${cells}</row>`, text = (a, v) => (v ? `<c r="${a}" t="inlineStr"><is><t>${v}</t></is></c>` : "");
  const rows = row(1, text("A1", "Name") + text("B1", "Amount")) + names.map((n, i) => row(i + 2, text(`A${i + 2}`, n) + `<c r="B${i + 2}"><v>${i + 1}</v></c>`)).join("") + row(7, '<c r="B7"><f>SUBTOTAL(9,B2:B5)</f><v>0</v></c>') + row(8, '<c r="B8"><f>SUBTOTAL(3,B2:B5)</f><v>0</v></c>');
  const filter = `<autoFilter ref="A1:B5">${columns}</autoFilter>`, main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', T = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/table";
  const m = readXlsx(foreign({ Sheet1: `<worksheet ${main}><sheetData>${rows}</sheetData>${part ? "" : filter}</worksheet>` }, part ? { parts: {
    "xl/worksheets/_rels/sheet1.xml.rels": `<Relationships><Relationship Id="r1" Type="${T}" Target="../tables/table1.xml"/></Relationships>`,
    "xl/tables/table1.xml": `<table ${main} id="1" name="Sales" displayName="Sales" ref="A1:B5">${filter}<tableColumns count="2"><tableColumn id="1" name="Name"/><tableColumn id="2" name="Amount"/></tableColumns></table>`,
  } } : {}));
  const e = createEngine(m), S = m.sheets.s1;
  return { m, S, sums: [e.value("s1", 6, 1), e.value("s1", 7, 1)], filters: S.tables[0]?.filters, rows: Object.entries(S.rows).filter(([, v]) => v.hidden).map(([k, v]) => [Number(k), v.hidden]) };
};
const X1 = '<filterColumn colId="0"><filters><filter val="x"/></filters></filterColumn>';

test("a filter in an Excel file is the table's here, so SUBTOTAL leaves out the rows it hides", () => {
  for (const part of [false, true]) {
    const r = filtered(X1, [3, 5], { part });
    assert.deepEqual([r.sums, r.filters, r.rows], [[4, 2], { 0: { values: ["x"] } }, []]);
  }
  // without a criterion the rows are hidden by hand, and count
  const hand = filtered('<filterColumn colId="0" hiddenButton="1"/>', [3, 5]);
  assert.deepEqual([hand.sums, hand.filters, hand.rows], [[10, 4], undefined, [[3, true], [5, true]]]);
});

test("every kind of filter in an Excel file hides here what it hides there", () => {
  const col = (c, x) => `<filterColumn colId="${c}">${x}</filterColumn>`, custom = (list, and = "") => `<customFilters${and}>${list.map(([op, val]) => `<customFilter${op ? ` operator="${op}"` : ""} val="${val}"/>`).join("")}</customFilters>`;
  for (const [x, hidden, sum, filters] of [
    [col(0, '<filters blank="1"><filter val="y"/></filters>'), [2, 4], 6, { 0: { values: ["", "y"] } }],
    [col(1, custom([["greaterThan", 2]])), [2, 3], 7, { 1: { op: "gt", value: 2 } }],
    [col(1, custom([["greaterThanOrEqual", 2], ["lessThanOrEqual", 3]], ' and="1"')), [2, 5], 5, { 1: { op: "between", value: 2, value2: 3 } }],
    [col(0, custom([["", "*x*"]])), [3, 5], 4, { 0: { op: "contains", value: "x" } }],
    [col(0, custom([["notEqual", " "]])), [5], 6, { 0: { op: "notEmpty" } }],
    [X1 + col(1, custom([["lessThan", 3]])), [3, 4, 5], 1, { 0: { values: ["x"] }, 1: { op: "lt", value: 3 } }],
    [col(1, custom([["lessThan", 2], ["greaterThan", 3]])), [3, 4], 5, { 1: { op: "either", tests: [{ op: "lt", value: 2 }, { op: "gt", value: 3 }] } }],
    // these we have no words for: the values that show
    [col(1, '<top10 val="2"/>'), [2, 3], 7, { 1: { values: ["3", "4"] } }],
    [col(0, '<filters><dateGroupItem year="2026" dateTimeGrouping="year"/></filters>'), [3], 8, { 0: { values: ["x", ""] } }],
  ]) {
    const r = filtered(x, hidden);
    assert.deepEqual([r.sums[0], r.filters, r.rows], [sum, filters, []], x);
  }
  // by colour, with a name both shown and hidden: no list of values says it, so the rows stay as a filter's
  const r = filtered(col(0, '<colorFilter dxfId="0"/>'), [2, 5]);
  assert.deepEqual([r.sums, r.filters, r.rows], [[5, 2], undefined, [[2, "filter"], [5, "filter"]]]);
  assert.deepEqual(normalizeSheet(JSON.parse(JSON.stringify(r.S))).rows[2], { hidden: "filter" });
  applySheetOps(r.m, [{ op: "filter.clear", table: r.S.tables[0].id }]);
  assert.deepEqual(r.S.rows, {});
});

test("a file that counts from 1904: its dates move, its lengths of time don't, and a length below zero shows", () => {
  const fmts = ["[h]:mm", "h:mm", "yyyy\\-mm\\-dd", "h:mm", "h:mm", "[mm]:ss"];
  const styles = `<styleSheet><numFmts>${fmts.map((f, i) => `<numFmt numFmtId="${170 + i}" formatCode="${f}"/>`).join("")}</numFmts><cellXfs count="7"><xf numFmtId="0"/>${fmts.map((_, i) => `<xf numFmtId="${170 + i}" applyNumberFormat="1"/>`).join("")}</cellXfs></styleSheet>`;
  const back = read(`<row r="1">${[1.5, -0.25, 43099, 43099.375, 0.375, 0.0625].map((v, i) => `<c r="${"ABCDEF"[i]}1" s="${i + 1}"><v>${v}</v></c>`).join("")}</row>`, { wbPr: '<workbookPr date1904="1"/>', styles });
  assert.deepEqual(["A1", "B1", "C1", "D1", "E1", "F1"].map((a) => back.sheets.s1.cells[a].v), [1.5, -0.25, 44561, 44561.375, 0.375, 0.0625]);
  assert.deepEqual(["A1", "B1", "C1", "D1", "E1"].map((a) => show(back, a)), ["36:00", "-6:00", "2021-12-31", "9:00", "9:00"]);
});
