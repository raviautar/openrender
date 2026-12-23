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
