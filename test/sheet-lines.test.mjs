// One reading of a sheet's lines (viewer/sheet-lines.js): sort, Make table, the import and Turn into agree on which row
// names the columns when a title line stands over them. Made-up sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, regionAround } from "../viewer/sheet-ops.js";
import { sortPlan } from "./sort-plan.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { linesOf, headedBlock } from "../viewer/sheet-lines.js";
import { readColumns } from "../viewer/sheet-read.js";
import { rangeText } from "../viewer/sheet-formula.js";
import { startServer } from "./helpers.mjs";

const TITLED = [["Shop orders, March"], ["Day", "Shop", "Amount"], ["03-04-2026", "Utrecht", 120], ["05-06-2026", "Leiden", 80], ["07-08-2026", "Utrecht", 45], ["Total", "", "=SUM(C3:C5)"]];

test("a title line over the names: sort, Make table, the import and Turn into all take row 2 as the names", async () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: TITLED }]);
  const engine = createEngine(m), S = m.sheets.s1, value = (r, c) => engine.value("s1", r, c), block = regionAround(S, 2, 0);
  const lines = linesOf(S, block, value);
  assert.deepEqual([lines.titles, lines.head, lines.totals, lines.runs], [[0], 1, [5], [[2, 4]]]);
  assert.equal(sortPlan(S, block, value).head, 1);
  // Make table from a cell in it, and the table the sheet makes by itself: from the names down
  assert.equal(rangeText(headedBlock(S, block, value)), "A2:C6");
  // the import: the date column is "Day", and the title is no date, number or name
  const read = readColumns(TITLED.map((r) => r.map((v) => (typeof v === "number" ? String(v) : v))), "en-US");
  assert.deepEqual(read.unsure, [{ column: "“Day”", example: "03-04-2026" }]);
  assert.equal(read.rows[0][0], "Shop orders, March");
  // Turn into: the title is the page's, the names are row 2's
  const srv = await startServer({ watch: false, browser: null });
  try {
    const api = async (method, p, body) => (await fetch(srv.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
    const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Orders" });
    await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: TITLED }] });
    const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" });
    const d = await api("GET", `/api/artifacts/${made.id}/dash`);
    assert.deepEqual(Object.values(d.datasets).map((x) => x.source.columns), [["Day", "Shop", "Amount"]]);
    assert.match(d.files["index.html"], /<h1[^>]*>Shop orders, March</);
  } finally { await srv.stop(); }
});

test("one column wide, a word over values is the column's name, not a title", () => {
  const rows = [["Day"], ["03-04-2026"], ["05-06-2026"]], value = (r, c) => (r ? 0 : rows[r][c]);
  assert.equal(linesOf({ cells: {} }, { r1: 0, r2: 2, c1: 0, c2: 0 }, value, true).head, 0);
});
