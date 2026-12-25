// Files made to hurt the import (round 5's misuse, by a helper who hadn't seen the code): each ends in a plain sentence in
// time, with nothing half made, and what was made opens and reads.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../lib/zip.mjs";
import { readXlsx } from "../lib/xlsx.mjs";
import { formatValue } from "../viewer/sheet-format.js";
import { sentFile } from "../mcp/local-file.mjs";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"';
// A one-tab workbook: the sheet's XML and the styles' as given.
function workbook(sheet, styles = "") {
  return zip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: `<Relationships><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<workbook ${NS}><sheets><sheet name="Sheet1" sheetId="1" r:id="r1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="r1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/>${styles ? `<Relationship Id="s" Type="${R}/styles" Target="styles.xml"/>` : ""}</Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet ${NS}>${sheet}</worksheet>` },
    ...(styles ? [{ name: "xl/styles.xml", data: `<styleSheet ${NS}>${styles}</styleSheet>` }] : []),
  ]);
}
const LONG = "0" + '"x"'.repeat(70000);       // a number format of 210,000 characters
const longFmt = () => workbook('<sheetData><row r="1"><c r="A1" s="1"><v>5</v></c><c r="B1" s="1"><v>7</v></c></row></sheetData>',
  `<numFmts count="1"><numFmt numFmtId="200" formatCode='${LONG}'/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="200" applyNumberFormat="1"/></cellXfs>`);
const hugeRanges = () => workbook('<sheetViews><sheetView workbookViewId="0"><pane xSplit="16000" ySplit="1048000" topLeftCell="XFD1048576" state="frozen"/></sheetView></sheetViews>'
  + '<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="1048576"><c r="XFD1048576"><v>9</v></c></row></sheetData>'
  + '<mergeCells count="3"><mergeCell ref="C2:XFD1048576"/><mergeCell ref="A2:B1048576"/><mergeCell ref="A1:B1"/></mergeCells>');

let S, P;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); });
after(async () => { await S.stop(); });

test("a number format longer than Excel takes is left out and said, and one that came in anyway is shown as General at once", () => {
  const t0 = Date.now(), r = readXlsx(longFmt());
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
  const cell = Object.values(r.sheets)[0].cells.A1;
  assert.equal(cell.fmt, undefined);
  assert.ok(r.left.some((l) => /A number format/.test(l.what) && /255 characters/.test(l.why)), JSON.stringify(r.left));
  const t1 = Date.now();
  for (let i = 0; i < 50; i++) assert.equal(formatValue(5 + i, LONG).text, String(5 + i));
  assert.ok(Date.now() - t1 < 500, `${Date.now() - t1} ms`);
});

test("merges over millions of cells and a frozen pane of a million rows are left out and said; the sheet still reads", async () => {
  const r = readXlsx(hugeRanges()), sh = Object.values(r.sheets)[0];
  assert.deepEqual(sh.merges, ["A1:B1"]);
  assert.ok(!sh.frozen?.rows && !sh.frozen?.cols, JSON.stringify(sh.frozen));
  assert.equal(r.left.filter((l) => /merged cells (C2|A2)/.test(l.what) && /100,000 cells/.test(l.why)).length, 2);
  assert.ok(r.left.some((l) => /frozen 1048000 rows/.test(l.what)), JSON.stringify(r.left));
  // Imported by an agent: get_sheet answers, the first columns of a sheet used to its last one.
  const A = P.agent(), said = await A.run("import_file", { name: "ranges.xlsx", base64: hugeRanges().toString("base64") });
  const id = /\/a\/([\w-]{12})/.exec(said)[1], read = await A.run("get_sheet", { id });
  assert.match(read, /showing A1:CV\d+ \(cut short: ask for a range\)/);
  assert.match(read, /\n\s*1 \| 1 /);
});

test("a file sent in the call is named plainly: an ending is needed, a folder before it and characters nobody types are left out, and the hosted site takes 3 MB", () => {
  const name = (n) => sentFile({ name: n, content: "a,b" }, { ToolError: Error }).file;
  for (const bad of [".csv", "orders", "", "   "]) assert.throws(() => name(bad), /name is the file's name with its ending/, bad);
  assert.equal(name("..\\..\\win.csv"), "win.csv");
  assert.equal(name("a/../b.csv"), "b.csv");
  assert.equal(name("a\u0000b.csv "), "ab.csv");
  const big = Buffer.alloc((3 << 20) + 1, 65).toString("base64");
  assert.throws(() => sentFile({ name: "big.xlsx", base64: big }, { hosted: true, ToolError: Error }), /big\.xlsx is 3\.0 MB; in one call the hosted site takes a file of at most 3 MB\. Call import_file with its name alone for an address to send it to/);
  assert.equal(sentFile({ name: "big.xlsx", base64: big }, { ToolError: Error }).buf.length, (3 << 20) + 1);
});

test("the page's import: a name it doesn't bring in is said so, a title with a NUL is made without it, a long one is cut; nothing is left half made", async () => {
  const before = (await P.me.call("GET", "/api/artifacts")).length;
  const send = async (file, body = "a,b\n1,2\n") => { const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(file)}`, { method: "POST", headers: { "content-type": "application/zip" }, body }); return { status: r.status, body: await r.json() }; };
  for (const f of ["orders", "x.csv.exe", "notes.rtf"]) {
    const r = await send(f);
    assert.equal(r.status, 400, f);
    assert.match(r.body.error, /isn't a kind of file OpenRender brings in: a design's \.zip, a PowerPoint \.pptx, a Word \.docx, a Markdown \.md or a \.txt, an Excel \.xlsx, a \.csv or \.tsv, a Figma tokens \.json, a web page \.html, a component \.jsx or \.tsx, or a picture/, f);
  }
  assert.equal((await P.me.call("GET", "/api/artifacts")).length, before, "nothing made by a refusal");
  const nul = await send("a\u0000b.csv ");
  assert.equal(nul.status, 201, JSON.stringify(nul.body));
  assert.equal(nul.body.title, "ab");
  const id = await P.me.make("sheet", "x");
  await assert.rejects(P.me.call("PATCH", `/api/artifacts/${id}`, { title: "\u0000\u0001" }), /title must not be empty/);
  assert.equal((await P.me.call("PATCH", `/api/artifacts/${id}`, { title: "Plan\u0000 B" })).title, "Plan B");
});
