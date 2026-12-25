// A new row of a to-do list has its tick box: put in between two others, or written under the last one. An empty tick box
// says nothing yet, so rows with nothing but those are no rows of the list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, regionAround } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { tableFrom, dataRows } from "../viewer/sheet-table.js";
import { listAt } from "../lib/sheet-place.mjs";
import { startServer } from "./helpers.mjs";

const WHO = [{ label: "Ana", color: "blue" }, { label: "Ben" }];
const book = (...ops) => { const m = { book: emptyBook("Home"), sheets: { s1: emptySheet() } }; applySheetOps(m, [
  { op: "cells.set", at: "A1", values: [["Task", "Hours", "Done", "Who"], ["Sweep", 2, true, "Ana"], ["Wash", 1, false, "Ben"], ["Cook", 3, false, "Ana"]] },
  { op: "cells.format", range: "C2:C4", type: "checkbox" }, { op: "cells.format", range: "D2:D4", type: "dropdown", options: WHO }, ...ops]); return m; };
const kinds = (m, r) => ["A", "B", "C", "D"].map((c) => { const x = m.sheets.s1.cells[c + r]; return x?.type ? `${x.type}${x.v == null ? "" : ` ${x.v}`}` : x?.v ?? null; });

test("rows put in between two others have the tick box and the dropdown of their column, and the look both share; one Undo", () => {
  const m = book({ op: "cells.format", range: "A2:D4", style: { al: "center" } }, { op: "cells.format", range: "A2:D2", style: { fill: "#ffeeaa" } }), was = structuredClone(m.sheets.s1.cells);
  const { undo } = applySheetOps(m, [{ op: "rows.insert", at: 3, count: 2, widen: true }]);
  assert.deepEqual([kinds(m, 3), kinds(m, 4)], [[null, null, "checkbox false", "dropdown"], [null, null, "checkbox false", "dropdown"]]);
  assert.deepEqual(m.sheets.s1.cells.D3.options, WHO);
  assert.deepEqual([m.sheets.s1.cells.A3.s, m.sheets.s1.cells.C4.s], [{ al: "center" }, { al: "center" }], "the fill of one of them isn't theirs");
  applySheetOps(m, undo);
  assert.deepEqual(m.sheets.s1.cells, was);
  // under the names, and right under the last one
  applySheetOps(m, [{ op: "rows.insert", at: 2, count: 1, widen: true }]);
  assert.deepEqual(kinds(m, 2), [null, null, "checkbox false", "dropdown"]);
  assert.equal(m.sheets.s1.cells.A2?.s, undefined);
  applySheetOps(m, [{ op: "rows.insert", at: 6, count: 1, widen: true }]);
  assert.deepEqual(kinds(m, 6), [null, null, "checkbox false", "dropdown"]);
});

test("written under the last one: with its tick box, more rows at once too; what is there stays; a total has none", () => {
  const m = book(), { undo } = applySheetOps(m, [{ op: "cells.set", at: "A5", values: [["Shop"]] }]);
  assert.deepEqual(kinds(m, 5), ["Shop", null, "checkbox false", "dropdown"]);
  applySheetOps(m, undo);
  assert.deepEqual(kinds(m, 5), [null, null, null, null]);
  applySheetOps(m, [{ op: "cells.set", at: "A5", values: [["Shop", 1, true, "Ben"], ["Mow", 2, "later", "Zed"], ["Iron", 1]] }]);
  assert.deepEqual([5, 6, 7].map((r) => kinds(m, r)), [["Shop", 1, "checkbox true", "dropdown Ben"], ["Mow", 2, "later", "Zed"], ["Iron", 1, null, null]], "a word isn't made a tick box, nor a name that isn't among the options");
  const t = book({ op: "cells.set", at: "A5", values: [["Total", "=SUM(B2:B4)"]] });
  assert.deepEqual(kinds(t, 5), ["Total", null, null, null]);
});

test("a formula of its column comes with a row typed into the one put in, and a row typed under is counted, tick boxes there or not", () => {
  const m = book({ op: "cells.set", at: "E1", values: [["Cost"], ["=B2*20"], ["=B3*20"], ["=B4*20"]] }, { op: "cells.set", at: "G1", values: [["=SUM(B2:B4)"]] }, { op: "rows.insert", at: 3, count: 1, widen: true });
  applySheetOps(m, [{ op: "cells.set", at: "A3", values: [["Dust", 5]] }]);
  assert.equal(m.sheets.s1.cells.E3?.f, "=B3*20");
  // boxes down to row 20: the list still ends where it ends, and the next row counts
  const n = book({ op: "cells.format", range: "C2:C20", type: "checkbox" }, { op: "cells.set", at: "G1", values: [["=SUM(B2:B4)"]] });
  assert.deepEqual(regionAround(n.sheets.s1, 1, 0), { r1: 0, c1: 0, r2: 3, c2: 3 });
  applySheetOps(n, [{ op: "cells.set", at: "A5", values: [["Shop", 4]] }]);
  assert.equal(n.sheets.s1.cells.G1.f, "=SUM(B2:B5)");
});

test("rows with nothing but empty tick boxes are no rows of the list: not for a chart, a dashboard, nor for where it ends", async () => {
  const boxes = { op: "cells.format", range: "C2:C20", type: "checkbox" }, m = book(boxes), e = createEngine(m), g = tableFrom(e, "s1", m.sheets.s1, 1, 0);
  assert.deepEqual(g, { r1: 0, c1: 0, r2: 3, c2: 3 });
  assert.deepEqual(dataRows(e, "s1", m.sheets.s1, { ...g, r2: 19 }, 1), [1, 2, 3]);
  assert.deepEqual(listAt({ model: m, engine: e }, { sheet: "s1", range: "A1:D4" }), { columns: ["Task", "Hours", "Done", "Who"], until: "list" });
  const S = await startServer({ watch: false, browser: null }), app = S.app, id = app.store.create({ type: "sheet", title: "Home" }).id;
  app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["Task", "Hours", "Done"], ["Sweep", 2, true], ["Wash", 1, false], ["Cook", 3, false]] }, { ...boxes, sheet: "s1" }]);
  assert.deepEqual(app.sheets.rows(id, { range: "A1:C20" }).rows.map((r) => r.Task), ["Sweep", "Wash", "Cook"]);
  assert.equal(app.sheets.rows(id, { range: "C1:C4" }).rows.length, 3, "the column alone: each of them counts");
  await S.stop();
});
