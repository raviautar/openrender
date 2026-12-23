// A row a person puts in takes the number formats of the row above (sheet-ops.js rows.insert with widen), so a number
// typed in a row put in above a total shows € like the rest; the total counts it. Undo takes back all of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";

function sheet() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Cost", "Share"], ["Pens", 4, 0.4], ["Ink", 6, 0.6], ["Total", "=SUM(B2:B3)", ""]] }, { op: "cells.format", range: "B2:B4", fmt: "€ #,##0.00" }, { op: "cells.format", range: "C2:C3", fmt: "0%" }]);
  return m;
}

test("a number typed in a row put in above the total shows € and is counted", () => {
  const m = sheet(), before = JSON.stringify(Object.keys(m.sheets.s1.cells).sort().map((k) => [k, m.sheets.s1.cells[k]]));
  const { undo } = applySheetOps(m, [{ op: "rows.insert", at: 4, count: 1, widen: true }]);
  applySheetOps(m, [{ op: "cells.set", at: "A4", values: [["Tape", 2.5, 0.25]] }]);
  const e = createEngine(m);
  assert.deepEqual([e.show("s1", 3, 1).text, e.show("s1", 3, 2).text, e.show("s1", 4, 1).text], ["€ 2.50", "25%", "€ 12.50"]);
  applySheetOps(m, [{ op: "cells.clear", range: "A4:C4", what: "all" }]);
  applySheetOps(m, undo);
  assert.equal(JSON.stringify(Object.keys(m.sheets.s1.cells).sort().map((k) => [k, m.sheets.s1.cells[k]])), before);
});

test("a row put in under the names takes the formats of the row under it, not the names' look", () => {
  const m = sheet();
  applySheetOps(m, [{ op: "rows.insert", at: 2, count: 1, widen: true }]);
  assert.deepEqual([m.sheets.s1.cells.A2, m.sheets.s1.cells.B2?.fmt], [undefined, "€ #,##0.00"]);
});

test("an agent's rows.insert (no widen) leaves the new row bare", () => {
  const m = sheet();
  applySheetOps(m, [{ op: "rows.insert", at: 4, count: 1 }]);
  assert.equal(m.sheets.s1.cells.B4, undefined);
});
