// A pivot table in an Excel file (lib/xlsx-pivots.mjs): it comes in as a working one when it gives the figures the file
// holds, and stays those figures, with a line saying so, when it counts in a way that isn't here or something else in the
// workbook reads its cells where they lie otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip, readZip } from "../lib/zip.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

const ROWS = [["Room", "Status", "Cost", "On"], ["Hall", "Paid", 120, 46000], ["Attic", "Open", 80, 46001], ["Hall", "Open", 30, 46002], ["Cellar", "Paid", 300, 46003], ["Attic", "Paid", 20, 46004]];
const FIELDS = ["Room", "Status", "Cost", "On"], ITEMS = { 0: ["Attic", "Cellar", "Hall"], 1: ["Open", "Paid"] };
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// a workbook with Data and Pivot, the pivot's last figures in its cells (from A3) and its parts as Excel writes them
function file({ cells, ref, rows = [0], across = [], data = [["Sum of Cost", 2]], pages = [], first = 1, source = 'ref="A1:D6" sheet="Data"', field = () => "", hidden = {}, extra = [], more = [], swap = null }) {
  const m = { book: emptyBook(), sheets: {} };
  const a = m.book.sheets[0]; a.name = "Data"; m.sheets[a.id] = emptySheet();
  applySheetOps(m, [{ op: "cells.set", sheet: a.id, at: "A1", values: ROWS, raw: true }, { op: "sheet.add", name: "Pivot" }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "Pivot", at: "A3", values: cells, raw: true }, ...more]);
  const parts = readZip(xlsx(m)).map((f) => ({ ...f, data: Buffer.from(f.data) }));
  const put = (name, text) => parts.push({ name, data: Buffer.from(text) });
  const change = (name, f) => { const p = parts.find((x) => x.name === name); if (p) p.data = Buffer.from(f(String(p.data))); else put(name, f(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`)); };
  const sheet = parts.map((p) => p.name).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[1], no = sheet.match(/(\d+)\.xml/)[1];
  change(`xl/worksheets/_rels/sheet${no}.xml.rels`, (x) => x.replace("</Relationships>", `<Relationship Id="rIdP" Type="${REL}/pivotTable" Target="../pivotTables/pivotTable1.xml"/></Relationships>`));
  put("xl/pivotTables/_rels/pivotTable1.xml.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/pivotCacheDefinition" Target="../pivotCache/pivotCacheDefinition1.xml"/></Relationships>`);
  put("xl/pivotCache/pivotCacheDefinition1.xml", `<?xml version="1.0"?><pivotCacheDefinition ${NS}><cacheSource type="worksheet"><worksheetSource ${source}/></cacheSource><cacheFields count="4">${FIELDS.map((n, i) => `<cacheField name="${n}" numFmtId="0">${ITEMS[i] ? `<sharedItems count="${ITEMS[i].length}">${ITEMS[i].map((v) => `<s v="${v}"/>`).join("")}</sharedItems>` : "<sharedItems/>"}</cacheField>`).join("")}</cacheFields></pivotCacheDefinition>`);
  const axis = (i) => (rows.includes(i) ? ' axis="axisRow"' : across.includes(i) ? ' axis="axisCol"' : pages.some(([f]) => f === i) ? ' axis="axisPage"' : "");
  put("xl/pivotTables/pivotTable1.xml", `<?xml version="1.0"?><pivotTableDefinition ${NS} name="P" cacheId="1"><location ref="${ref}" firstHeaderRow="1" firstDataRow="${first}" firstDataCol="1"/><pivotFields count="4">${FIELDS.map((_, i) => (axis(i) ? `<pivotField${axis(i)} showAll="0"${field(i)}><items>${ITEMS[i].map((_, x) => `<item${hidden[i]?.includes(x) ? ' h="1"' : ""} x="${x}"/>`).join("")}<item t="default"/></items>${field(i) ? "<autoSortScope><pivotArea/></autoSortScope>" : ""}</pivotField>` : "<pivotField showAll=\"0\"/>")).join("")}</pivotFields><rowFields>${rows.map((x) => `<field x="${x}"/>`).join("")}</rowFields>${across.length || data.length > 1 ? `<colFields>${[...across, ...(data.length > 1 ? [-2] : [])].map((x) => `<field x="${x}"/>`).join("")}</colFields>` : ""}${pages.length ? `<pageFields>${pages.map(([f, i]) => `<pageField fld="${f}"${i == null ? "" : ` item="${i}"`} hier="-1"/>`).join("")}</pageFields>` : ""}<dataFields>${data.map(([n, f, by]) => `<dataField name="${n}" fld="${f}"${by ? ` subtotal="${by}"` : ""}/>`).join("")}</dataFields>${extra.join("")}</pivotTableDefinition>`);
  if (swap) for (const p of parts) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(p.name)) p.data = Buffer.from(String(p.data).replace(swap[0], () => swap[1]));
  const m2 = readXlsx(zip(parts)), e = createEngine({ book: m2.book, sheets: m2.sheets }), sid = m2.book.sheets.find((s) => s.name === "Pivot").id;
  const show = (ref) => { const p = /([A-Z]+)(\d+)/.exec(ref); return e.show(sid, Number(p[2]) - 1, p[1].charCodeAt(0) - 65).text; };
  const works = Object.values(m2.sheets[sid].cells).some((c) => /^=PIVOT\(/.test(c.f || ""));
  return { m: m2, sid, show, works, grid: (r1, r2, n) => Array.from({ length: r2 - r1 + 1 }, (_, r) => Array.from({ length: n }, (_, c) => show(`${String.fromCharCode(65 + c)}${r1 + r}`))), left: m2.left.filter((l) => /pivot/i.test(l.what)) };
}
const PLAIN = [["Row Labels", "Sum of Cost"], ["Attic", 100], ["Cellar", 300], ["Hall", 150], ["Grand Total", 550]];

test("a pivot with a row field comes in as a working one, cell for cell, and follows its data", () => {
  const f = file({ cells: PLAIN, ref: "A3:B7", more: [{ op: "cells.set", sheet: "Data", at: "F1", values: [["=Pivot!B5*2"]] }] });
  assert.ok(f.works);
  assert.deepEqual(f.left, []);
  assert.deepEqual(f.grid(3, 7, 2), [["Row Labels", "Sum of Cost"], ["Attic", "100"], ["Cellar", "300"], ["Hall", "150"], ["Total", "550"]]);
  // what reads its cells reads the same ones
  const data = f.m.book.sheets[0].id;
  applySheetOps(f.m, [{ op: "cells.set", sheet: "Data", at: "C5", values: [[400]] }]);
  const e = createEngine({ book: f.m.book, sheets: f.m.sheets });
  assert.equal(e.value(f.sid, 4, 1), 400);
  assert.equal(e.value(data, 0, 5), 800);
});

test("two figures, a list with some left out, one picked at the top, and the largest first", () => {
  const two = file({ cells: [["Row Labels", "Money", "Count"], ["Attic", 100, 2], ["Cellar", 300, 1], ["Hall", 150, 2], ["Grand Total", 550, 5]], ref: "A3:C7", data: [["Money", 2], ["Count", 0, "count"]] });
  assert.ok(two.works);
  assert.deepEqual(two.grid(3, 4, 3), [["Row Labels", "Money", "Count"], ["Attic", "100", "2"]]);
  const some = file({ cells: [["Row Labels", "Sum of Cost"], ["Attic", 100], ["Hall", 150], ["Grand Total", 250]], ref: "A3:B6", hidden: { 0: [1] } });
  assert.ok(some.works);
  assert.deepEqual(some.grid(3, 6, 2).at(-1), ["Total", "250"]);
  const paid = file({ cells: [["Row Labels", "Sum of Cost"], ["Attic", 20], ["Cellar", 300], ["Hall", 120], ["Grand Total", 440]], ref: "A3:B7", pages: [[1, 1]] });
  assert.ok(paid.works);
  const big = file({ cells: [["Row Labels", "Sum of Cost"], ["Cellar", 300], ["Hall", 150], ["Attic", 100], ["Grand Total", 550]], ref: "A3:B7", field: (i) => (i === 0 ? ' sortType="descending"' : "") });
  assert.ok(big.works);
  assert.deepEqual(big.grid(4, 4, 2), [["Cellar", "300"]]);
});

const CROSS = [["Sum of Cost", "Column Labels", null, null], ["Row Labels", "Open", "Paid", "Grand Total"], ["Attic", 80, 20, 100], ["Cellar", null, 300, 300], ["Hall", 30, 120, 150], ["Grand Total", 110, 440, 550]];
test("a pivot with columns works too, its total first, unless something else reads its cells", () => {
  const f = file({ cells: CROSS, ref: "A3:D8", across: [1], first: 2 });
  assert.ok(f.works);
  assert.deepEqual(f.grid(4, 5, 4), [["Row Labels", "Sum of Cost", "Open", "Paid"], ["Attic", "100", "80", "20"]]);
  const read = file({ cells: CROSS, ref: "A3:D8", across: [1], first: 2, more: [{ op: "cells.set", sheet: "Data", at: "F1", values: [["=Pivot!D5"]] }] });
  assert.equal(read.works, false);
  assert.equal(read.show("D5"), "100");
  assert.equal(read.left.length, 1);
});

test("figures that aren't the data's any more, or counted another way, stay as they were in the file", () => {
  const stale = PLAIN.map((r) => (r[0] === "Hall" ? ["Hall", 149] : r));
  for (const [what, o] of Object.entries({
    "not refreshed since": { cells: stale, ref: "A3:B7" },
    "a share of the total": { cells: PLAIN, ref: "A3:B7", data: [["Sum of Cost", 2, "stdDev"]] },
    "a formula looks for its word for the total": { cells: PLAIN, ref: "A3:B7", more: [{ op: "cells.set", sheet: "Data", at: "F1", values: [['=VLOOKUP("Grand Total",Pivot!A3:B7,2,FALSE)']] }] },
    "data in another file": { cells: PLAIN, ref: "A3:B7", source: 'ref="A1:D6" sheet="Data" r:id="rId9"' },
  })) {
    const f = file(o);
    assert.equal(f.works, false, what);
    assert.equal(f.show("B6"), String(o.cells[3][1]), what);
    assert.equal(f.left.length, 1, what);
  }
});

test("a GETPIVOTDATA in the file goes on reading a pivot that works here; else its last value stays, and that is said", () => {
  const more = [{ op: "cells.set", sheet: "Data", at: "F1", values: [["=SUM(149,1)", "=SUM(F1,1)"]] }], f = '<f>GETPIVOTDATA("Cost",Pivot!$A$3,"Room","Hall")</f>', swap = [/<f>SUM\(149,1\)<\/f>(<v>[^<]*<\/v>)?/, `${f.replace(/"/g, "&quot;")}<v>150</v>`];
  const works = file({ cells: PLAIN, ref: "A3:B7", more, swap }), data = works.m.book.sheets[0].id, at = (m, c) => createEngine({ book: m.book, sheets: m.sheets }).value(data, 0, c);
  assert.equal(works.m.sheets[data].cells.F1.f, '=GETPIVOTDATA("Cost",Pivot!$A$3,"Room","Hall")'); assert.equal(at(works.m, 5), 150); assert.equal(works.m.left.length, 0);
  applySheetOps(works.m, [{ op: "cells.set", sheet: "Data", at: "C4", values: [[50]] }]);
  assert.equal(at(works.m, 6), 171);
  // figures that aren't those of the data any more: the pivot stays its values, and so does what reads it
  const not = file({ cells: PLAIN.map((r, i) => (i === 1 ? ["Attic", 99] : r)), ref: "A3:B7", more, swap });
  assert.equal(not.works, false); assert.deepEqual(not.m.sheets[data].cells.F1, { v: 150 }); assert.equal(at(not.m, 6), 151);
  assert.match(not.m.left.map((x) => `${x.what}: ${x.why}`).join("\n"), /The formula on “Data” \(F1\): only the last value came in: it reads a pivot table, and that came in as its values/);
});
