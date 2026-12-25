// Thousands of rows written in one go (a paste from Excel, an agent's set_cells): the time goes with the rows, not with
// the rows times the cells. 5,000 rows of six columns took 40 s, on the page and on the server, and everybody else waited.
import test from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

const model = () => ({ book: emptyBook(), sheets: { s1: emptySheet() } });
const rows = (n, from) => Array.from({ length: n }, (_, i) => ["2026-01-02", "bread", "North", i, i % 9, `=D${from + i}*E${from + i}`]);

test("4,000 rows go in within a few seconds, and 4,000 more under them", () => {
  const m = model(), t = performance.now();
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Date", "Item", "Region", "Price", "Qty", "Total"], ...rows(4000, 2)] }]);
  applySheetOps(m, [{ op: "cells.set", at: "A4002", values: rows(4000, 4002) }]);
  const ms = performance.now() - t;
  assert.equal(m.sheets.s1.cells.F8001.f, "=D8001*E8001");
  assert.ok(ms < 8000, `took ${Math.round(ms)} ms`);
});

test("rows written into the gaps of a block in one go each take their column's formula", () => {
  const m = model();
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["a", 1, 2, "=B1*C1"], ["b", 1, 2, "=B2*C2"], [], ["d", 1, 2, "=B4*C4"], [], ["f", 1, 2, "=B6*C6"], ["g", 1, 2, "=B7*C7"]] }]);
  applySheetOps(m, [{ op: "cells.set", at: "A3", values: [["c", 5, 6], ["d", 1, 2], ["e", 7, 8]] }]);
  const C = m.sheets.s1.cells;
  assert.deepEqual([C.D3?.f, C.D4?.f, C.D5?.f], ["=B3*C3", "=B4*C4", "=B5*C5"]);
});
