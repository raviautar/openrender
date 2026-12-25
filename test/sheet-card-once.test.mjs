// A sheet's picture on its card (lib/sheet-files.mjs sheetPreview): drawn from the workbook the server has worked out
// already, not from one worked out again for it with no end to it. The hosted site makes the card after every save, so a
// workbook of 20,000 lookups held everybody on it 5 to 8 seconds for each cell typed. Made-up content.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { sheetPreview } from "../lib/sheet-files.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { emptyBook, emptySheet } from "../viewer/sheet-ops.js";

// How long one working out may take (lib/sheets.mjs): far too short for these lookups.
process.env.OPENRENDER_SHEET_WORK_MS = "1";
const N = 8000, look = (i) => `=VLOOKUP(${N + 1 - i},$A$1:$A$${N},1,FALSE)`;
const OPS = [{ op: "cells.set", sheet: "Sheet1", at: "A1", values: Array.from({ length: N }, (_, i) => [i + 1, look(i + 1)]) }];
const notWorkedOut = (rows) => {
  assert.equal(rows[0][0].t, "1");
  assert.ok(rows.some((r) => r[1].t === ""), JSON.stringify(rows.map((r) => r[1])));
  assert.ok(rows.every((r) => r[1].t !== "#ERROR!"), "an empty cell, not an error that isn't in the sheet");
};

test("the card's picture isn't worked out past the time the sheet itself gets", async (t) => {
  const S = await startServer({ watch: false, browser: null });
  t.after(() => S.stop());
  const call = async (m, u, b) => (await fetch(S.url + u, { method: m, headers: { "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) })).json();
  const { id } = await call("POST", "/api/artifacts", { type: "sheet", title: "Lookups" });
  assert.match((await call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: OPS })).heavy, /takes too long/);
  notWorkedOut((await call("GET", "/api/artifacts")).find((a) => a.id === id).preview.rows);
});

test("hosted: nor for the card saved with the row", async (t) => {
  const w = hosted(t), ann = w.person("ann"), id = await ann.make("sheet", "Lookups");
  assert.equal((await ann.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: OPS })).status, 200);
  notWorkedOut(w.row(id).card.preview.rows);
});

test("the picture is of the sheet the server has: its values, and the merged cells near the top", () => {
  const S = { ...emptySheet(), cells: { A1: { v: 2 }, B1: { f: "=A1*21" }, A3: { v: "Total" } }, merges: ["A900:B900", "A3:B3"] };
  const model = { book: emptyBook(), sheets: { s1: S } };
  const { rows } = sheetPreview("/nowhere", { model, engine: createEngine(model) });
  assert.deepEqual([rows[0][1].t, rows[2][0].t, rows[2][1]], ["42", "Total", null]);
});
