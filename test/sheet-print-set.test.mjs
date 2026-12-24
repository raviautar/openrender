// A tab's print settings, as an agent sets them (sheet.print): on its side, all on one page or as wide as the page; the
// PDF follows them, Undo takes them back, and Excel keeps them both ways.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, normalizeBook, SheetOpError } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { printPage } from "../lib/sheet-print.mjs";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { checkPackage } from "./xlsx-strict.mjs";

// a list of guests, long: 200 rows of 4 columns, upright by itself and over pages
const ROWS = [["Name", "Arrives", "Room", "Paid"], ...Array.from({ length: 200 }, (_, i) => [`Guest ${i + 1}`, "Friday", ["Birch", "Oak", "Loft"][i % 3], i % 4 ? "Yes" : "No"])];
const book = (...ops) => { const m = { book: emptyBook("Guests"), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: ROWS }, ...ops]); return m; };
const page = (m) => { const p = printPage(m, createEngine(m), "s1"); return { side: p.side, pages: p.pages, zoom: Math.round(p.zoom * 100) / 100 }; };

test("fit: page puts the whole list on one page, landscape turns it; null goes back to as fits best", () => {
  const before = page(book());
  assert.ok(before.pages > 1, JSON.stringify(before));
  const m = book({ op: "sheet.print", landscape: true, fit: "page" });
  assert.deepEqual(m.book.sheets[0].print, { side: "landscape", fit: "page" });
  const one = page(m);
  assert.deepEqual([one.side, one.pages], ["landscape", 1]);
  assert.ok(one.zoom < before.zoom);
  assert.deepEqual([page(book({ op: "sheet.print", fit: "page" })).pages], [1]);
  applySheetOps(m, [{ op: "sheet.print", landscape: null, fit: null }]);
  assert.equal(m.book.sheets[0].print, undefined);
  assert.deepEqual(page(m), before);
});

test("Undo takes the settings back; a save and a load keep them; words that aren't one are said", () => {
  const m = book();
  const out = applySheetOps(m, [{ op: "sheet.print", landscape: true }]);
  assert.deepEqual(normalizeBook(JSON.parse(JSON.stringify(m.book))).sheets[0].print, { side: "landscape" });
  applySheetOps(m, out.undo);
  assert.equal(m.book.sheets[0].print, undefined);
  assert.throws(() => applySheetOps(m, [{ op: "sheet.print", fit: "one page" }]), (e) => e instanceof SheetOpError && /fit is page/.test(e.message));
});

test("to Excel as its page setup (landscape, fit to 1 page) and back the same", () => {
  for (const fit of ["page", "width"]) {
    const m = book({ op: "sheet.print", landscape: true, fit }), e = createEngine(m);
    const buf = xlsx(m, { value: e.value, engine: e, left: [] });
    checkPackage(buf);
    assert.deepEqual(readXlsx(buf).book.sheets[0].print, { side: "landscape", fit });
  }
  const m = book(), e = createEngine(m);
  assert.equal(readXlsx(xlsx(m, { value: e.value, engine: e, left: [] })).book.sheets[0].print, undefined);
});

test("an agent asks for landscape on one page and its answer says so, in a few words; the sheet's PDF follows", async () => {
  const { startServer } = await import("./helpers.mjs");
  const { makeTools, ToolError } = await import("../mcp/tools.mjs");
  const S = await startServer({ watch: false, browser: null });
  try {
    const client = { async call(method, p, body) { const res = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }), j = await res.json().catch(() => null); if (!res.ok) throw new ToolError(j?.error || String(res.status)); return j; } };
    const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
    const { id } = JSON.parse(await T.call("create_artifact", { type: "sheet", title: "Guests" }));
    await T.call("set_cells", { id, at: "A1", values: ROWS });
    const out = JSON.parse(await T.call("edit_sheet", { id, ops: [{ op: "sheet.print", landscape: true, fit: "page" }] }));
    assert.deepEqual(out.made, ["sheet.print: “Sheet1” prints on its side, all on one page"]);
    const { book } = await client.call("GET", `/api/artifacts/${id}/sheet`);
    assert.deepEqual(book.sheets[0].print, { side: "landscape", fit: "page" });
  } finally { await S.stop(); }
});
