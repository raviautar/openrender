// Many rows taken out at once (Remove duplicates) go in one pass over the sheet, and its undo too: the same sheet as one
// block at a time, and fast on 20,000 rows. Before, each block went over the whole sheet: minutes on 20,000 rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { deleteRows } from "../viewer/sheet-tidy.js";

const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const state = (m) => JSON.stringify(sorted({ book: { ...m.book, sheets: m.book.sheets }, sheets: m.sheets }));
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };

function book(rows) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const vals = [["Name", "Qty", "Price", "Line"]];
  for (let r = 2; r <= rows + 1; r++) vals.push([`Item ${rnd(9)}`, rnd(5), rnd(3) * 10, `=B${r}*C${r}`]);
  applySheetOps(m, [
    { op: "cells.set", sheet: "s1", at: "A1", values: vals },
    { op: "cells.set", sheet: "s1", at: "F1", values: [[`=SUM(D2:D${rows + 1})`], ["=B3+B5"], [`=COUNT(B${rows}:B${rows + 1})`], ["=D2"]] },
    { op: "sheet.add", name: "Other", id: "s2" },
    { op: "cells.set", sheet: "Other", at: "A1", values: [[`=SUM(Sheet1!B2:B${rows + 1})`], ["=Sheet1!B4"], [`=Sheet1!C${rows + 1}`]] },
    { op: "chart.add", sheet: "s1", type: "bar", range: `A1:A${rows + 1},D1:D${rows + 1}`, at: "H2" },
    { op: "table.add", sheet: "s1", range: `A1:D${rows + 1}`, name: "Lines" },
    { op: "merge", sheet: "s1", range: "F6:G7" },
    { op: "name.set", name: "Qtys", ref: `Sheet1!$B$2:$B$${rows + 1}` },
    { op: "cells.set", sheet: "s1", at: "F5", values: [["=SUM(Qtys)"]] },
  ]);
  return m;
}

test("taking many rows out at once leaves the same sheet as one block at a time, and undo and redo are exact", () => {
  for (let k = 0; k < 40; k++) {
    const rows = 8 + rnd(30);
    const pick = [...new Set(Array.from({ length: 1 + rnd(8) }, () => 1 + rnd(rows)))];   // 0-based rows, never the names
    const ops = deleteRows("s1", pick);
    const a = book(rows); const b = JSON.parse(JSON.stringify(a)), before = state(a);
    assert.ok(a.book.names.Qtys && a.sheets.s1.merges.length && a.sheets.s1.charts.length && a.sheets.s1.tables.length);
    const { undo } = applySheetOps(a, ops);
    for (const op of ops) applySheetOps(b, [op]);
    assert.equal(state(a), state(b), `rows ${pick} out of ${rows}`);
    const { undo: redo } = applySheetOps(a, undo);
    assert.equal(state(a), before, `undo of rows ${pick}`);
    applySheetOps(a, redo);
    assert.equal(state(a), state(b), `redo of rows ${pick}`);
  }
});

test("Remove duplicates on 20,000 rows and its undo take about a second, not minutes", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const vals = [["Order", "Name", "Amount"]];
  for (let i = 1; i <= 20000; i++) vals.push(i % 50 === 0 ? vals[i - 1].slice() : [`O${i}`, `Name ${i % 300}`, i * 3]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: vals }, { op: "cells.set", sheet: "s1", at: "E1", values: [["=SUM(C2:C20001)"]] }]);
  const gone = vals.map((_, r) => r).filter((r) => r > 0 && r % 50 === 0);
  let t = performance.now();
  const { undo } = applySheetOps(m, deleteRows("s1", gone));
  const took = performance.now() - t;
  assert.equal(m.sheets.s1.cells.E1.f, "=SUM(C2:C19601)");
  assert.equal(m.sheets.s1.cells.A19601.v, "O19999");
  t = performance.now();
  applySheetOps(m, undo);
  const back = performance.now() - t;
  assert.equal(m.sheets.s1.cells.E1.f, "=SUM(C2:C20001)");
  assert.equal(m.sheets.s1.cells.A51.v, "O49");
  assert.ok(took < 5000 && back < 5000, `took ${Math.round(took)} ms, undo ${Math.round(back)} ms`);
});
