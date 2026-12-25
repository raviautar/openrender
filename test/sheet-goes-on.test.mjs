// Where a table stops past an empty row (viewer/sheet-table.js goesOn), for sort, filter, a chart and a dashboard alike.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { addr } from "../viewer/sheet-formula.js";
import { goesOn, sameName } from "../viewer/sheet-table.js";

function last(rows, at, c2 = rows[0].length - 1) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  rows.forEach((row, r) => row.forEach((v, c) => { if (v != null) m.sheets.s1.cells[addr(r, c)] = typeof v === "string" && v[0] === "=" ? { f: v } : { v }; }));
  return goesOn(createEngine(m), "s1", { r1: 0, c1: 0, r2: at - 1, c2 }, at);
}
const count = [["Item", "In stock", "Note"], ["Oil", 85], ["Flour", 55], ["Beans", 131], ["Rice", 46], [], ["Oil", 78], ["Flour", 45], ["Beans", 93], ["Rice", "not counted", "Eva was ill"]];

test("one word where a number is missing, and a first note, don't stop a small table", () => {
  assert.equal(last(count, 5), 9);
  // two of four are another table, and so is one whose first row is like nothing above
  assert.equal(last([...count.slice(0, 7), ["Flour", "?"], ["Beans", "?"], ["Rice", 40]], 5), -1);
  assert.equal(last([...count.slice(0, 6), ["Shelf", "Who"], ["Oil", 78], ["Flour", 45], ["Beans", 93]], 5), -1);
});

test("what stands under the grand total past an empty row is no more of it, unless it goes on as the rows above", () => {
  const costs = [["Item", "Cost"], ["Rent", 900], ["Power", 100], ["Total", "=SUM(B2:B3)"], []];
  assert.equal(last([...costs, ["Income", 5000], ["Offer", 300]], 4), -1);
  assert.equal(last([...costs, ["Rent", 950], ["Power", 80]], 4), 6);
  assert.equal(last([...costs, ["Phone", 50], ["Water", 80], ["Total", 130]], 4), 7);
  // under two subtotals and their total nothing goes on, whatever the names
  assert.equal(last([["Item", "Cost"], ["Rent", 900], ["Subtotal", 900], ["Power", 60], ["Gas", 40], ["Subtotal", 100], ["Total", 1000], [], ["Rent", 5000], ["Offer", 300]], 7), -1);
});

test("65 + and 65+ are one name", () => {
  assert.equal(sameName(" 65 + "), sameName("65+")); assert.equal(sameName("R & D"), sameName("r&d")); assert.notEqual(sameName("65"), sameName("65+"));
});
