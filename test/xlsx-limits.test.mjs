// An Excel file from anywhere: what it may unpack to and hold, and ranges it can name without the reader walking them.

import test from "node:test";
import assert from "node:assert/strict";
import { zip } from "../lib/zip.mjs";
import { readXlsx } from "../lib/xlsx.mjs";

const x = (name, data) => ({ name, data });
const book = (rows, { after = "", more = [] } = {}) => zip([x("xl/workbook.xml", '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>'),
  x("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="r1" Type="http://x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'), x("xl/worksheets/sheet1.xml", `<worksheet><sheetData>${rows}</sheetData>${after}</worksheet>`), ...more], { deflate: true });
const cells = (n) => Array.from({ length: n }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join("");

test("a workbook that unpacks to far more than its size is refused before it is unpacked", () => {
  const bomb = book('<row r="1">' + '<c r="A1" s="0"/>'.repeat(3e6) + "</row>");
  assert.ok(bomb.length < 300 << 10);
  const t = Date.now();
  assert.throws(() => readXlsx(bomb), /Can't open this Excel file: it unpacks to .* times its own size/);
  assert.ok(Date.now() - t < 1000);
  assert.throws(() => readXlsx(book(cells(10), { more: [x("xl/media/a.bin", Buffer.alloc(3000))] }), { max: 2000 }), /Can't open this Excel file: it unpacks to .* at most/);
});

test("cells, merged cells and tags have an end; below it everything is read", () => {
  assert.equal(Object.keys(readXlsx(book(cells(100)), { cells: 100 }).sheets.s1.cells).length, 100);
  assert.throws(() => readXlsx(book(cells(101)), { cells: 100 }), /more in it than fits here, at most about 100 cells/);
  assert.throws(() => readXlsx(book(cells(1), { after: `<mergeCells>${'<mergeCell ref="A1:B2"/>'.repeat(101)}</mergeCells>` }), { cells: 100 }), /more in it/);
  assert.throws(() => readXlsx(book("<row/>".repeat(500)), { tags: 400 }), /more in it/);
  assert.throws(() => readXlsx(Buffer.from("no")), /not an Excel file/);
});

test("an array formula said to fill the whole sheet is read at once, and its own last values go", () => {
  const t = Date.now();
  const { sheets } = readXlsx(book('<row r="1"><c r="A1"><f t="array" ref="A1:XFD1048576">SORT(L1:L3)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row>'));
  assert.ok(Date.now() - t < 2000);
  assert.deepEqual(sheets.s1.cells, { A1: { f: "=SORT(L1:L3)" } });
});
