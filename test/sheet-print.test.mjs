// A tab as a PDF on one page (lib/sheet-print.mjs, the sheet's Export): the cells as they show, their look and the colours
// their rules give, on one A4 page the way round that shows it bigger.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { printPage } from "../lib/sheet-print.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { startServer } from "./helpers.mjs";

const book = (ops) => { const m = { book: emptyBook("Year"), sheets: { s1: emptySheet() } }; applySheetOps(m, ops.map((o) => ({ sheet: "s1", ...o }))); return { m, e: createEngine(m) }; };
const YEAR = [
  { op: "cells.set", at: "A1", values: [["Club budget 2027"]] },
  { op: "cells.set", at: "A3", values: [["Category", "Budget", "Spent", "Left"], ["Boat repairs", 3600, 2555, "=B4-C4"], ["Coaching", 4800, 4865, "=B5-C5"], ["Hidden row", 1, 1, "=B6-C6"], ["Total", "=SUM(B4:B6)", "=SUM(C4:C6)", "=SUM(D4:D6)"]] },
  { op: "table.add", range: "A3:D7", name: "Year" },
  { op: "cf.add", range: "D4:D7", rule: { kind: "lt", value: 0, fill: "#fde2e1" } },
  { op: "cells.format", range: "A1", style: { b: true, size: 14 } },
  { op: "rows.hide", at: 6, count: 1 },
];

test("a tab on one page: its cells as they show, the colour of what is over, the table's names, the title over the empty cells beside it, hidden rows left out", () => {
  const { m, e } = book(YEAR), p = printPage(m, e, "s1", { title: "Club budget 2027" });
  assert.equal(p.pages, 1);
  assert.equal(p.side, "portrait");
  assert.match(p.html, /@page \{ size: A4 portrait; margin: 10mm; \}/);
  assert.match(p.html, /<td colspan="\d" style="font-weight:600;font-size:18.6\d*px">Club budget 2027<\/td>/);
  assert.match(p.html, /<td style="background:#fde2e1;text-align:right">-65<\/td>/);       // Coaching is over
  assert.match(p.html, /<td style="text-align:right">1045<\/td>/);                          // Boat repairs isn't
  assert.match(p.html, /<td style="background:#eef2f9;color:#5b6478">Category<\/td>/);
  assert.doesNotMatch(p.html, /Hidden row/);
  assert.match(p.html, /<b>Club budget 2027<\/b><span>·<\/span><span>Year<\/span>/);
  assert.deepEqual(p.left, []);
});

test("wider than high goes on its side; too big for one page to be read goes as wide as the page, over more pages", () => {
  const wide = book([{ op: "cells.set", at: "A1", values: [Array.from({ length: 14 }, (_, i) => `Month ${i + 1}`), Array.from({ length: 14 }, (_, i) => i)] }]);
  const w = printPage(wide.m, wide.e, "s1");
  assert.equal(w.side, "landscape");
  assert.equal(w.pages, 1);
  const big = book([{ op: "cells.set", at: "A1", values: Array.from({ length: 600 }, (_, r) => Array.from({ length: 6 }, (_, c) => r * 6 + c)) }]);
  const b = printPage(big.m, big.e, "s1");
  assert.equal(b.side, "portrait");
  assert.ok(b.pages > 1, JSON.stringify({ pages: b.pages, zoom: b.zoom }));
  assert.ok(b.zoom > 0.9, String(b.zoom));
});

let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S?.stop());

test("Export, PDF: the tab as a PDF of one page, named after the sheet and the tab", { skip: !findBrowser(), timeout: 120000 }, async () => {
  const post = (p, b) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  const id = (await post("/api/artifacts", { type: "sheet", title: "Club budget 2027" })).id;
  await post(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "sheet.add", name: "Members" }, ...YEAR] });
  const page = await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=print&sheet=s1`);
  assert.match(await page.text(), /Boat repairs/);
  const r = await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=pdf&sheet=s1`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  assert.match(r.headers.get("content-disposition"), /Club budget 2027 - Sheet1\.pdf/);
  const pdf = Buffer.from(await r.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g)?.length, 1);
});

test("a tab printed as somebody sees it: a saved view, or the rows they see in their order, said beside the tab's name; a checkbox as a box", async () => {
  const post = (p, b) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  const id = (await post("/api/artifacts", { type: "sheet", title: "Household" })).id;
  await post(`/api/artifacts/${id}/sheet/ops`, { ops: [
    { op: "sheet.rename", sheet: "s1", name: "To pay" },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Bill", "Amount", "Paid"], ["Car tax", 96, true], ["Dentist", 74, false], ["School trip", 45, true]] },
    { op: "cells.format", sheet: "s1", range: "C2:C4", type: "checkbox" },
    { op: "table.add", sheet: "s1", range: "A1:C4", name: "Bills" },
    { op: "view.add", sheet: "s1", name: "Open bills", id: "v1", table: "Bills", filters: [{ col: "C", values: [false] }] },
  ] }).then((r) => assert.ok(!r.error, r.error));
  const text = async (q) => (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=print&sheet=s1${q}`)).text();
  const rowsOf = (html) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((x) => x[1]).join("|"));
  // every row, a checkbox as a box
  assert.deepEqual(rowsOf(await text("")), ["Bill|Amount|Paid", "Car tax|96|☑", "Dentist|74|☐", "School trip|45|☑"]);
  // the rows somebody sees, in their order
  const own = await text("&rows=0,3,1&seen=" + encodeURIComponent("your own filters and order"));
  assert.deepEqual(rowsOf(own), ["Bill|Amount|Paid", "School trip|45|☑", "Car tax|96|☑"]);
  assert.match(own, /<span>To pay<\/span><span>·<\/span><span>your own filters and order<\/span>/);
  // a saved view, by its name: its rows, and its name said
  const view = await text("&view=" + encodeURIComponent("Open bills"));
  assert.deepEqual(rowsOf(view), ["Bill|Amount|Paid", "Dentist|74|☐"]);
  assert.match(view, /<span>To pay<\/span><span>·<\/span><span>the view “Open bills”<\/span>/);
});

test("whole columns given a format print to the end of the list, not to where the format runs: empty cells with only a format show nothing", () => {
  const { m, e } = book([
    { op: "cells.set", at: "A1", values: [["Name", "Cost"], ["Ana", 90], ["Ben", 45], ["Total", "=SUM(B2:B3)"]] },
    { op: "cells.format", range: "B1:B100", fmt: "$#,##0.00" },
    { op: "cells.format", range: "C1:C100", fmt: "0%" },
  ]);
  const p = printPage(m, e, "s1");
  assert.equal([...p.html.matchAll(/<tr/g)].length, 4, "the four rows of the list");
  assert.equal([...p.html.matchAll(/<col /g)].length, 2, "two columns: C shows nothing");
  assert.match(p.html, /\$135\.00/);
});

test("a CSV of a tab whose whole columns have a format ends with the list, without empty lines", async () => {
  const post = (p, b) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  const { id } = await post("/api/artifacts", { type: "sheet", title: "Weekend" });
  await post(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Name", "Cost"], ["Ana", 90], ["Ben", 45]] }, { op: "cells.format", range: "B1:C100", fmt: "$#,##0.00" }] });
  const csv = await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=csv`)).text();
  assert.deepEqual(csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/), ["Name,Cost", "Ana,$90.00", "Ben,$45.00"]);
});
