// A dashboard that finds its cells by their labels ("Ana Ruiz" and her number) when the names come back every month: of
// the places the names stand in, the one nearest to where it read them is the one; two as near are asked about, in rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { placeCells } from "../lib/sheet-place.mjs";
import { MESSY_OPS } from "./messy-sales.mjs";

const live = (...ops) => { const model = { book: emptyBook("Sales H1"), sheets: { s1: emptySheet() } }; applySheetOps(model, [...MESSY_OPS, ...ops].map((o) => ({ sheet: "s1", ...o }))); return { model, engine: createEngine(model) }; };
// the second quarter's twelve rows, by the rep's name in C and the number in D beside it (as Turn into made it)
const REPS = ["Ana Ruiz", "Tom Berg", "Lia Chen", "Sam Okafor"];
const Q2 = { sheet: "s1", range: "A19:F32", labels: Array.from({ length: 12 }, (_, i) => ({ text: REPS[i % 4], at: [i, 2], value: [i, 3] })) };
const sales = (r) => r.rows.slice(0, 12).map((x) => x.D);

test("the names in every month: where nothing moved, and with the empty row above taken out, it is the second quarter's", () => {
  // the numbers as numbers (a chart or a slide counts them), each with its look beside it for the page that shows it
  const here = placeCells(live(), Q2);
  assert.deepEqual(sales(here).slice(0, 4), [52000, 41160, 48300, 36480]);
  assert.deepEqual(here.meta.looks.slice(0, 2).map((l) => l.D), ["€ 52,000", "€ 41,160"]);
  const moved = placeCells(live({ op: "rows.delete", at: 18, count: 1 }), Q2);
  assert.deepEqual(sales(moved), [52000, 41160, 48300, 36480, 53000, 42840, 46460, 34560, 51500, 43680, 49220, 33600]);
  // and two title rows put in on top: it went two rows down
  assert.deepEqual(sales(placeCells(live({ op: "rows.insert", at: 1, count: 2 }), Q2)).slice(0, 2), [52000, 41160]);
});

test("two places as near to where it read them can't be told apart: it says which rows, and what to do", () => {
  // the names every other row, and a row put in on top: row 5 now holds Tom, and Ana stands in rows 4 and 6
  const model = { book: emptyBook("Sales H1"), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", sheet: "s1", at: "A1", values: Array.from({ length: 12 }, (_, i) => [i % 2 ? "Tom" : "Ana", 10 + i]) }]);
  const src = { sheet: "s1", range: "A5:B6", labels: [{ text: "Ana", at: [0, 0], value: [0, 1] }, { text: "Tom", at: [1, 0], value: [1, 1] }] };
  applySheetOps(model, [{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }]);
  assert.throws(() => placeCells({ model, engine: createEngine(model) }, src), (e) => {
    assert.equal(e.message, "“Ana” is in rows 4 and 6 of “Sales H1” now, both one row from row 5 where this dashboard found it, so it can't tell which one to show. Tell your agent which row is right, or make the dashboard again from the sheet");
    return true;
  });
});
