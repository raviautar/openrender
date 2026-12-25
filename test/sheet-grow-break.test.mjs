// What a tester who hadn't seen the code found wrong in rows that make ranges grow (each a case of its own): a second
// table under the first, a formula on the new row, formulas beside the data down to the new row, a running total, an
// agent refused for what grew, a refill after a shorter file, a copy down, a data row named "Total ...", an "Average" row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import "../viewer/sheet-read.js";
import { createEngine } from "../viewer/sheet-engine.js";

const FRUIT = [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]];
function book(more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: FRUIT }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }, { op: "chart.add", type: "column", range: "A1:B5" }, ...more]);
  return m;
}
const total = (m, at = "E1") => { const e = createEngine(m), p = /^([A-Z])(\d+)$/.exec(at); return e.value("s1", p[2] - 1, p[1].charCodeAt(0) - 65); };
const set = (m, at, values) => applySheetOps(m, [{ op: "cells.set", at, values }]);

test("a second table typed under the first: its names row and its rows stay out of the first one's total and chart", () => {
  const m = book();
  set(m, "A6", [["Region"]]);      // cell by cell, as typed
  set(m, "B6", [["Sales"]]);
  set(m, "A7", [["North", 100]]);
  set(m, "A8", [["South", 200]]);
  assert.equal(total(m), 100);
  assert.equal(m.sheets.s1.charts[0].range, "A1:B5");
});

test("a row written with its own formula (=B6*C6) counts; a formula beside the data doesn't stop it", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Qty", "Price", "Cost"], ...FRUIT.slice(1).map(([a, q], i) => [a, q, 2, `=B${i + 2}*C${i + 2}`])] },
    { op: "cells.set", at: "F1", values: [["=SUM(B2:B5)", "=SUM(D2:D5)"]] }]);
  set(m, "A6", [["Kiwis", 50, 2, "=B6*C6"]]);
  const e = createEngine(m);
  assert.deepEqual([e.value("s1", 0, 5), e.value("s1", 0, 6)], [150, 300]);
  // a share of the total on every row reads its own row: data too
  const n = book();
  set(n, "C2", [["=B2/SUM($B$2:$B$5)"], ["=B3/SUM($B$2:$B$5)"], ["=B4/SUM($B$2:$B$5)"], ["=B5/SUM($B$2:$B$5)"]]);
  set(n, "A6", [["Kiwis", 50, "=B6/SUM($B$2:$B$6)"]]);
  assert.equal(total(n), 150);
});

test("a named range used by ten formulas beside the data, down past the new row, grows and all ten are right", () => {
  const m = book([{ op: "name.set", name: "Qty", ref: "Sheet1!$B$2:$B$5" }]);
  const fs = ["=SUM(Qty)", "=AVERAGE(Qty)", "=COUNT(Qty)", "=MAX(Qty)", "=MIN(Qty)", "=SUMPRODUCT(Qty,Qty)", "=ROWS(Qty)", "=INDEX(Qty,1)", '=SUMIF(Qty,">20")', '=COUNTIF(Qty,">20")'];
  set(m, "D1", fs.map((f) => [f]));
  set(m, "A6", [["Kiwis", 50]]);
  assert.equal(m.book.names.Qty, "Sheet1!$B$2:$B$6");
  const e = createEngine(m), got = fs.map((_, i) => e.value("s1", i, 3));
  assert.deepEqual(got, [150, 30, 5, 50, 10, 100 + 400 + 900 + 1600 + 2500, 5, 10, 120, 3]);
});

test("a running total stays on its own rows: the last one doesn't take in the new row", () => {
  const m = book();
  set(m, "C2", [["=SUM($B$2:B2)"], ["=SUM($B$2:B3)"], ["=SUM($B$2:B4)"], ["=SUM($B$2:B5)"]]);
  set(m, "A6", [["Kiwis", 50]]);
  assert.equal(m.sheets.s1.cells.C5.f, "=SUM($B$2:B5)");
  assert.equal(total(m, "C5"), 100);
  assert.equal(total(m), 150);
});

test("a data row whose name begins with Total counts; Total alone, a total that adds up and an Average row don't", () => {
  const cases = [[["Total Wines", 50], 150], [["Total", 100], 100], [["Total sales", 100], 100], [["Average", 25], 100], [["Grand total:", 100], 100], [["Gemiddelde", 25], 100]];
  for (const [row, want] of cases) { const m = book(); set(m, "A6", [row]); assert.equal(total(m), want, row[0]); }
});

test("a row copied down under the data counts, as one typed or filled; a cut doesn't make anything grow", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.copy", from: "A5:B5", to: "A6" }]);
  assert.equal(total(m), 140);
  const n = book();
  applySheetOps(n, [{ op: "cells.copy", from: "A5:B5", to: "A6", cut: true }]);
  assert.equal(total(n), 60);
});

test("a file filled again after a shorter one: the sum and the chart take in all of the longer one", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const rows = (n) => [["Item", "Qty"], ...Array.from({ length: n }, (_, i) => [`Item ${i + 1}`, 10 * (i + 1)])];
  const id = applySheetOps(m, [{ op: "source.add", at: "A1", kind: "file", name: "fruit.csv", values: rows(4) }]).results[0].id;
  const fill = (n) => applySheetOps(m, [{ op: "source.fill", source: id, values: rows(n) }]);
  applySheetOps(m, [{ op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }, { op: "chart.add", type: "column", range: "A1:B5" }]);
  fill(6);
  assert.equal(total(m), 210);
  fill(3);
  assert.equal(total(m), 60);
  fill(7);
  assert.equal(total(m), 280);
  assert.equal(m.sheets.s1.charts[0].range, "A1:B8");
});

test("a name typed first waits for its number: then the sum, the chart and a pivot's fields all take in the row at once", () => {
  const m = book([{ op: "pivot.add", from: "Sheet1!A1:B5", rows: ["Item"], values: [{ field: "Qty", by: "sum" }] }]);
  set(m, "A6", [["Kiwis"]]);
  assert.equal(total(m), 100);
  set(m, "B6", [[50]]);
  assert.equal(total(m), 150);
  assert.equal(m.sheets.s1.charts[0].range, "A1:B6");
  const pid = m.book.sheets.at(-1).id;
  assert.match(m.sheets[pid].cells.A1.f, /\$A\$1:\$A\$6.*\$B\$1:\$B\$6/);
});

test("a lone number typed under the data is no row until its name or date is there; in a block of numbers alone it is", () => {
  const m = book();
  set(m, "B6", [[100]]);      // a total typed by hand under the column
  assert.equal(total(m), 100);
  set(m, "A6", [["Kiwis"]]);  // ...and then it had a name after all: now it is a row
  assert.equal(total(m), 200);
  // a date beside it says which row it is
  const d = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(d, [{ op: "cells.set", at: "A1", values: [["Day", "Km"], ["2026-01-05", 5], ["2026-01-06", 7], ["2026-01-07", 3]] }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B4)"]] }]);
  set(d, "B5", [[9]]);
  assert.equal(total(d), 15);
  set(d, "A5", [["2026-01-08"]]);
  assert.equal(total(d), 24);
  // only numbers in the block: a number under them is one more
  const n = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(n, [{ op: "cells.set", at: "A1", values: [["Amount"], [10], [20], [30]] }, { op: "cells.set", at: "E1", values: [["=SUM(A2:A4)"]] }]);
  set(n, "A5", [[40]]);
  const e = createEngine(n);
  assert.equal(e.value("s1", 0, 4), 100);
});
