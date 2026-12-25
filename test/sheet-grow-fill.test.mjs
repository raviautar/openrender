// A new row in a table (or a plain block whose formula runs to its last row) takes the formula of each column that has
// one, as a spreadsheet fills a table's column: typed under it, put in the middle, pasted, from a file, by an agent. One
// undo with the growing; never over what is in a cell; and the line says a row counts only where it has something.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import "../viewer/sheet-read.js";
import { createEngine } from "../viewer/sheet-engine.js";

// stock: A SKU, B product, C in stock, D reorder at, E price; F =C*E, G =IF(C<=D,"Order","OK"); totals beside it
function stock({ table = true, n = 6 } = {}) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const rows = Array.from({ length: n }, (_, i) => [`SKU-${i + 1}`, `Thing ${i + 1}`, 10 + i, 12, 2, `=C${i + 2}*E${i + 2}`, `=IF(C${i + 2}<=D${i + 2},"Order","OK")`]);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["SKU", "Product", "In stock", "Reorder at", "Price", "Value", "Status"], ...rows] },
    { op: "cells.format", range: `F2:F${n + 1}`, fmt: "0.00" },
    { op: "cells.set", at: "J1", values: [["Total value", `=SUM(F2:F${n + 1})`], ["To order", `=COUNTIF(G2:G${n + 1},"Order")`]] },
    ...(table ? [{ op: "table.add", range: `A1:G${n + 1}`, name: "Stock" }] : [])]);
  return m;
}
const cell = (m, a) => m.sheets.s1.cells[a];
const totals = (m) => { const e = createEngine(m); return { value: e.value("s1", 0, 10), order: e.value("s1", 1, 10) }; };
// as the page does it: cell by cell, the growing a step of its own after each
function typeRow(m, r, values) {
  const steps = [];
  values.forEach((v, j) => {
    const out = applySheetOps(m, [{ op: "cells.set", at: `${"ABCDEFG"[j]}${r}`, values: [[v]], grow: false }]);
    steps.push(out);
    const g = out.results[0]?.grow;
    if (g) steps.push(applySheetOps(m, [{ op: "ranges.grow", sheet: "s1", ...g }]));
  });
  return steps;
}

test("a product typed under the table takes Value and Status, counts in the totals, and one undo of the growing takes them back", () => {
  const m = stock(), was = totals(m);
  const steps = typeRow(m, 8, ["SKU-7", "Oat milk", 4, 10, 3]);
  assert.equal(cell(m, "F8").f, "=C8*E8");
  assert.equal(cell(m, "F8").fmt, "0.00");
  assert.equal(cell(m, "G8").f, '=IF(C8<=D8,"Order","OK")');
  assert.equal(m.sheets.s1.tables[0].range, "A1:G8");
  assert.deepEqual(totals(m), { value: was.value + 12, order: was.order + 1 });
  // the step that grew it also filled it, and its undo takes both back, leaving what was typed
  const grow = steps.find((s) => s.results[0]?.grew?.length);
  assert.deepEqual(grow.results[0].filled, ["F8", "G8"]);
  applySheetOps(m, grow.undo);
  assert.equal(cell(m, "F8"), undefined);
  assert.equal(cell(m, "G8"), undefined);
  assert.equal(cell(m, "C8").v, 4);
  assert.equal(m.sheets.s1.tables[0].range, "A1:G7");
});

test("an agent's rows, a pasted block and rows from a file under the table take the formulas too", () => {
  const m = stock();
  applySheetOps(m, [{ op: "cells.set", at: "A8", values: [["SKU-7", "Oat milk", 4, 10, 3], ["SKU-8", "Rye", 20, 5, 1]] }]);
  assert.deepEqual(["F8", "G8", "F9", "G9"].map((a) => cell(m, a)?.f), ["=C8*E8", '=IF(C8<=D8,"Order","OK")', "=C9*E9", '=IF(C9<=D9,"Order","OK")']);
  assert.deepEqual(totals(m), { value: 10 * 2 + 11 * 2 + 12 * 2 + 13 * 2 + 14 * 2 + 15 * 2 + 12 + 20, order: 4 });
  // copied from the rows above, only the columns typed by hand
  const p = stock();
  applySheetOps(p, [{ op: "cells.copy", from: "A2:E3", to: "A8" }]);
  assert.deepEqual(["F8", "G9"].map((a) => cell(p, a)?.f), ["=C8*E8", '=IF(C9<=D9,"Order","OK")']);
  assert.equal(p.sheets.s1.tables[0].range, "A1:G9");
  // a file filled in under the names: its rows take them as well
  const s = stock();
  const file = (k) => [["SKU", "Product", "In stock", "Reorder at", "Price"], ...Array.from({ length: k }, (_, i) => [`SKU-${i + 1}`, `Thing ${i + 1}`, 10 + i, 12, 2])];
  applySheetOps(s, [{ op: "source.add", at: "A1", kind: "file", name: "stock.csv", values: file(6), over: true }]);
  applySheetOps(s, [{ op: "source.fill", source: s.sheets.s1.sources[0].id, values: file(8) }]);
  assert.deepEqual(["F9", "G9"].map((a) => cell(s, a)?.f), ["=C9*E9", '=IF(C9<=D9,"Order","OK")']);
});

test("a row put in the middle takes them when something is typed in it; a typed number stays, rows with their own number don't stop it", () => {
  const m = stock();
  applySheetOps(m, [{ op: "rows.insert", at: 5, count: 1 }]);
  assert.equal(m.sheets.s1.tables[0].range, "A1:G8");
  applySheetOps(m, [{ op: "cells.set", at: "A5", values: [["SKU-X", "Tea", 3, 5, 4]] }]);
  assert.deepEqual(["F5", "G5"].map((a) => cell(m, a)?.f), ["=C5*E5", '=IF(C5<=D5,"Order","OK")']);
  // a value of its own typed in the new row stays
  const t = stock();
  typeRow(t, 8, ["SKU-7", "Oat milk", 4, 10, 3, 99]);
  assert.equal(cell(t, "F8").v, 99);
  assert.equal(cell(t, "F8").f, undefined);
  assert.equal(cell(t, "G8").f, '=IF(C8<=D8,"Order","OK")');
  // a row with a number of its own, the last one with another formula: what most rows have
  const o = stock();
  applySheetOps(o, [{ op: "cells.set", at: "F5", values: [[50]] }, { op: "cells.set", at: "F7", values: [["=C7*2"]] }]);
  typeRow(o, 8, ["SKU-7", "Oat milk", 4, 10, 3]);
  assert.equal(cell(o, "F8").f, "=C8*E8");
  // a column of numbers only, or of formulas that differ in every row, takes nothing
  const d = stock();
  applySheetOps(d, [{ op: "cells.set", at: "F2", values: [[1], ["=C3+1"], ["=E4*3"], [4], ["=D6"], [7]] }]);
  typeRow(d, 8, ["SKU-7", "Oat milk", 4, 10, 3]);
  assert.equal(cell(d, "F8"), undefined);
});

test("a plain block fills only when the column's formula runs through to its last row", () => {
  const m = stock({ table: false });
  typeRow(m, 8, ["SKU-7", "Oat milk", 4, 10, 3]);
  assert.deepEqual(["F8", "G8"].map((a) => cell(m, a)?.f), ["=C8*E8", '=IF(C8<=D8,"Order","OK")']);
  assert.equal(totals(m).value, 10 * 2 + 11 * 2 + 12 * 2 + 13 * 2 + 14 * 2 + 15 * 2 + 12);
  // the last row has a number of its own in Value: Value stays empty, Status fills
  const n = stock({ table: false });
  applySheetOps(n, [{ op: "cells.set", at: "F7", values: [[30]] }]);
  typeRow(n, 8, ["SKU-7", "Oat milk", 4, 10, 3]);
  assert.equal(cell(n, "F8"), undefined);
  assert.equal(cell(n, "G8").f, '=IF(C8<=D8,"Order","OK")');
});

test("a sum over a column the new row has nothing in grows, but isn't said to count it", () => {
  const m = stock({ table: false });
  applySheetOps(m, [{ op: "cells.set", at: "F7", values: [[30]] }]);      // Value isn't filled in the new row
  const out = typeRow(m, 8, ["SKU-7", "Oat milk", 4, 10, 3]).find((s) => s.results[0]?.grew?.length);
  const grew = out.results[0].grew;
  assert.equal(cell(m, "K1").f, "=SUM(F2:F8)");
  assert.deepEqual(grew.find((g) => g.at === "K1"), { kind: "formula", sheet: "Sheet1", at: "K1", empty: true });
  assert.equal(grew.find((g) => g.at === "K2").empty, undefined);
});

test("the page's way: the first cell typed under the table grows it, and the row takes the formulas with it, in the same undo", () => {
  const m = stock();
  const typed = applySheetOps(m, [{ op: "cells.set", at: "A8", values: [["SKU-7"]], grow: false }]);
  const grew = applySheetOps(m, [{ op: "table.update", table: m.sheets.s1.tables[0].id, grow: true, range: "A1:G8" }]);
  assert.deepEqual(grew.results[0].filled, ["F8", "G8"]);
  assert.equal(cell(m, "F8").f, "=C8*E8");
  // the sums wait for its number, as before; then they count it, and say so
  applySheetOps(m, [{ op: "ranges.grow", sheet: "s1", ...typed.results[0].grow }]);
  assert.equal(cell(m, "K1").f, "=SUM(F2:F7)");
  const num = applySheetOps(m, [{ op: "cells.set", at: "C8", values: [[4]], grow: false }]);
  const g = applySheetOps(m, [{ op: "ranges.grow", sheet: "s1", ...num.results[0].grow }]);
  assert.equal(cell(m, "K1").f, "=SUM(F2:F8)");
  assert.equal(g.results[0].grew.find((x) => x.at === "K1")?.empty, undefined);
  applySheetOps(m, [...g.undo, ...num.undo, ...grew.undo, ...typed.undo]);
  assert.deepEqual(["A8", "F8", "G8"].map((a) => cell(m, a)), [undefined, undefined, undefined]);
});

test("a month's tab of a bank export: A to D formulas over the export beside it, a cash row typed under them takes the category once its words are there, and the year that reads whole columns counts it", () => {
  // Date, Description, Amount, Category read the export in H:K; nothing sums A1:D6 itself, the Year reads D:D and C:C
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const rows = [["Date", "Description", "Amount", "Category", null, null, null, "Datum", "Naam", "Af Bij", "Bedrag"]];
  for (let r = 2; r <= 6; r++) rows.push([`=H${r}`, `=I${r}`, `=IF(J${r}="Af",-K${r},K${r})`, `=IF(ISNUMBER(SEARCH("garage",B${r})),"Car","Other")`, null, null, null, 45717 + r, r % 2 ? "Garage Noord" : "Bakker", "Af", 10 * r]);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, { op: "sheet.add", name: "Year", id: "y" }, { op: "cells.set", sheet: "y", at: "A1", values: [["Car", '=SUMIF(Sheet1!D:D,"Car",Sheet1!C:C)']] }]);
  // the date first (it was no row yet then, and so the row never grew), then the words, then the amount
  for (const [at, v] of [["A7", "14-3-2025"], ["B7", "Garage contant"], ["C7", -58]]) {
    const out = applySheetOps(m, [{ op: "cells.set", at, values: [[v]], grow: false }]);
    if (out.results[0]?.grow) applySheetOps(m, [{ op: "ranges.grow", sheet: "s1", ...out.results[0].grow }]);
  }
  assert.equal(cell(m, "D7")?.f, '=IF(ISNUMBER(SEARCH("garage",B7)),"Car","Other")');
  assert.equal(cell(m, "C7").v, -58);
  // by hand: Car is the garage rows of the export, 30 and 50 (rows 3 and 5), and the cash 58: -138
  assert.equal(createEngine(m).value("y", 0, 1), -138);
});
