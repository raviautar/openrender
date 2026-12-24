// Odd but honest files brought in as sheets: what comes in is what the file says, what doesn't is said, and a file that
// can't come in leaves nothing behind. Made-up content.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { zip } from "../lib/zip.mjs";
import { parseDelimited } from "../viewer/sheet-io.js";
import { formatValue } from "../viewer/sheet-format.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const send = async (file, body) => { const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(file)}`, { method: "POST", body }); return { status: r.status, ...(await r.json()) }; };
const count = async () => (await (await fetch(`${S.url}/api/artifacts`)).json()).length;
const cellsOf = async (id) => Object.values((await (await fetch(`${S.url}/api/artifacts/${id}/sheet`)).json()).sheets)[0].cells;
const shownIn = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=csv`)).text()).replace(/^\ufeff/, "").trimEnd().split("\r\n");
const col = (cells, c, n) => Array.from({ length: n }, (_, i) => cells[`${c}${i + 1}`]?.v);
const looks = (cell) => formatValue(cell.v, cell.fmt).text;
// A one-tab workbook as many programs write it: no styles, words in the cells.
const book = (rows, { shared = "", sheet = null } = {}) => zip([
  { name: "xl/workbook.xml", data: '<workbook xmlns:r="r"><sheets><sheet name="Shop" sheetId="1" r:id="r1"/></sheets></workbook>' },
  { name: "xl/_rels/workbook.xml.rels", data: '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
  ...(sheet === false ? [] : [{ name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData>${rows}</sheetData></worksheet>` }]),
  ...(shared ? [{ name: "xl/sharedStrings.xml", data: `<sst>${shared}</sst>` }] : []),
], { deflate: true });

test("CSV: a place that starts with an apostrophe keeps it, a phone number its +", async () => {
  const c = await cellsOf((await send("places.csv", "Plaats,Telefoon\n's-Hertogenbosch,+31612345678\n't Hof,+4915112345678\n'00123,+5\n")).id);
  assert.deepEqual(col(c, "A", 4), ["Plaats", "'s-Hertogenbosch", "'t Hof", "00123"]);
  assert.deepEqual(col(c, "B", 4), ["Telefoon", "+31612345678", "+4915112345678", 5]);
});

test("CSV: a date shows as the file writes it, with points and with a time too", async () => {
  const points = await cellsOf((await send("punkte.csv", "Datum;Stück\n03.04.2026;1\n5.4.2026 14:05;2\n")).id);
  assert.deepEqual([looks(points.A2), looks(points.A3)], ["03.04.2026", "5.4.2026 14:05"]);
  assert.equal(Math.floor(points.A2.v), 46115, "3 April");
  const day = await cellsOf((await send("orders.csv", "at\n3/4/2026 14:05\n13/4/2026 09:00\n")).id);
  assert.deepEqual([looks(day.A2), looks(day.A3)], ["3/4/2026 14:05", "13/4/2026 09:00"]);
  assert.equal(Math.floor(day.A2.v), 46115);
  const us = await cellsOf((await send("us.csv", "at\n3/14/2026 2:05 PM\n3/4/2026 9:00 AM\n")).id);
  assert.deepEqual([looks(us.A2), looks(us.A3)], ["3/14/2026 2:05 PM", "3/4/2026 9:00 AM"]);
});

test("CSV: a number under others takes nothing from them: 7 under 12%, 5% and 3% is 7", async () => {
  const c = await cellsOf((await send("rates.csv", "rate\n12%\n5%\n3%\n7\n")).id);
  assert.deepEqual([c.A5.v, looks(c.A5)], [7, "7"]);
});

test("CSV: a quote mark that is never closed doesn't swallow the rest of the file, and is said", async () => {
  const seen = {};
  assert.deepEqual(parseDelimited('a,b\n1,2\n"never closed,3\n4,5\n', undefined, seen), [["a", "b"], ["1", "2"], ['"never closed', "3"], ["4", "5"]]);
  assert.equal(seen.open, 3);
  assert.deepEqual(parseDelimited('a,"b\nc","d ""e"""\n'), [["a", "b\nc", 'd "e"']], "one that is closed holds what it holds");
  const r = await send("cut.csv", 'name,note\nAnna,"fine"\nBen,"called on Mon');
  assert.match(r.notes.join(" "), /A cell in row 3 starts with a quote mark that is never closed/);
  assert.deepEqual(col(await cellsOf(r.id), "B", 3), ["note", "fine", '"called on Mon']);
});

test("what an import noticed is told for a file dropped on Your renders too", async () => {
  const r = await send("towns.csv", "Town;People\nBonn;331.885\nKiel;246.243\n");
  assert.match(r.notes.join(" "), /331\.885 was read as the decimal mark/);
});

test("an Excel file named .csv comes in as what it is; a PDF, a picture or an old .xls named .csv is refused and leaves nothing", async () => {
  const good = await send("list.csv", book('<row r="1"><c r="A1"><v>12.5</v></c></row>'));
  assert.equal((await cellsOf(good.id)).A1.v, 12.5);
  const n = await count();
  for (const [bytes, says] of [[Buffer.from("%PDF-1.7\n1 0 obj\n"), /it isn't text but a PDF/], [Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]), /but a picture/], [Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), /an old Excel file \(\.xls\)/]]) {
    const r = await send("list.csv", bytes);
    assert.equal(r.status, 400);
    assert.match(r.error, says);
  }
  const none = await send("list.csv", "");
  assert.deepEqual([none.status, none.error], [400, "The file list.csv is empty"]);
  assert.equal(await count(), n);
});

test("what Excel saves as Unicode Text (UTF-16, tabs, .txt) is a sheet", async () => {
  const r = await send("lijst.txt", Buffer.from("\ufeff商品\t数量\r\nりんご\t12\r\nみかん\t7\r\n", "utf16le"));
  assert.equal(r.type, "sheet");
  assert.deepEqual(await shownIn(r.id), ["商品,数量", "りんご,12", "みかん,7"]);
});

test("Excel: a function that isn't here keeps its last value and is said, so a total over it is right; Google's own way stays", async () => {
  const f = (a, t, v) => `<c r="${a}"><f>${t}</f><v>${v}</v></c>`;
  const r = await send("addin.xlsx", book(`<row r="1">${f("A1", "MYPRICE(3)", 9)}${f("B1", "_xll.BDP(&quot;X&quot;)", 12)}${f("C1", "SUM(A1:B1)", 21)}${f("D1", 'IFERROR(__xludf.DUMMYFUNCTION("QUERY(A1:B9)"),42.0)', 42)}</row><row r="2">${`<c r="A2"><f>MYPRICE(4)</f></c>`}</row>`));
  assert.equal((await shownIn(r.id))[0], "9,12,21,42");
  assert.match(r.skipped.join(" "), /The 2 formulas on “Shop” \(A1:B1\): only the last value came in/);
  const c = await cellsOf(r.id);
  assert.match(c.D1.f, /DUMMYFUNCTION/);
  assert.equal(c.A2.f, "=MYPRICE(4)", "without a last value the formula stays");
});

test("Excel: words the file has lost and a tab it doesn't hold are said; words in CDATA are words", async () => {
  const lost = await send("lost.xlsx", book('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>7</v></c></row>'));
  assert.match(lost.skipped.join(" "), /The words in a cell: the file has lost its list of words/);
  assert.match((await send("gone.xlsx", book("", { sheet: false }))).skipped.join(" "), /The cells of “Shop”: that part of the file is missing or cut off/);
  assert.deepEqual((await send("fine.xlsx", book(""))).skipped, [], "an empty tab is only empty");
  const r = await send("cdata.xlsx", book('<!-- <row r="5"><c r="A5"><v>5</v></c></row> --><row r="1"><c r="A1" t="s"><v>0</v></c></row>', { shared: "<si><t><![CDATA[bread & <butter>]]></t></si>" }));
  const c = await cellsOf(r.id);
  assert.deepEqual([c.A1.v, c.A5], ["bread & <butter>", undefined]);
});

test("Excel: a locked or old file, one cut off and one damaged say what to do, and leave nothing", async () => {
  const good = book('<row r="1"><c r="A1"><v>1</v></c></row>'), n = await count(), bad = Buffer.from(good);
  bad[bad.indexOf("xl/worksheets/sheet1.xml") + 30] ^= 0x55;
  const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]);
  for (const [bytes, says] of [[ole, /an old one \(\.xls\) or it has a password.*Save As, Excel Workbook/], [good.subarray(0, good.length >> 1), /stops halfway, its end is missing\. Download or copy it again/], [bad, /a part of it is damaged/], [Buffer.from("a,b\n1,2\n"), /not an Excel file \(\.xlsx\): it may be another kind of file/]]) {
    const r = await send("sales.xlsx", bytes);
    assert.equal(r.status, 400, JSON.stringify(r));
    assert.match(r.error, says);
    assert.doesNotMatch(r.error, /\.zip/);
  }
  assert.equal(await count(), n);
});

test("hosted: a CSV may have as many cells as an Excel file there, and more is said so and leaves nothing", async (t) => {
  const w = hosted(t), ann = w.person("ann");
  const many = await ann.call("POST", "/api/artifacts/import?file=long.csv", Buffer.from("1\n".repeat(200001)));
  assert.deepEqual([many.status, many.body.error], [413, "the file has more than 200,000 cells. Split it into smaller files."]);
  assert.equal(w.db.rows.length, 0);
});
