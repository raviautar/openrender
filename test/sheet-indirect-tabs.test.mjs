// A year over its month tabs with INDIRECT of several tab names: one result per tab, added up, and following a change
// on any of them. It used to read the first tab alone (Jan's -600.08 where Jan to Mar was -1,799.33), without a word.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

test("INDIRECT of several tab names: SUMIF and COUNTIF give one result per tab, SUM and N each tab's cell, and a change on one tab follows", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, ops = [];
  // Jan: Rent 100, Food 10, Rent 1; Feb: 101, 20, 1; Mar: 102, 30, 1
  for (const [i, name] of ["Jan", "Feb", "Mar"].entries()) ops.push({ op: "sheet.add", name, id: "m" + i }, { op: "cells.set", sheet: "m" + i, at: "A1", values: [["Cat", "Amt"], ["Rent", 100 + i], ["Food", 10 * (i + 1)], ["Rent", 1]] });
  const F = [
    '=SUMPRODUCT(SUMIF(INDIRECT({"Jan","Feb","Mar"}&"!A:A"),"Rent",INDIRECT({"Jan","Feb","Mar"}&"!B:B")))',
    '=SUMPRODUCT(COUNTIF(INDIRECT({"Jan","Feb","Mar"}&"!A:A"),"Food"))',
    '=SUM(INDIRECT({"Jan","Feb","Mar"}&"!B2"))',
    '=SUMPRODUCT(N(INDIRECT({"Jan","Feb","Mar"}&"!B3")))',
    '=SUMPRODUCT(SUMIF(INDIRECT(D1:F1&"!A:A"),"Rent",INDIRECT(D1:F1&"!B:B")))',
    '=SUMPRODUCT(SUMIF(INDIRECT({"Jan","Gone"}&"!A:A"),"Rent",INDIRECT({"Jan","Gone"}&"!B:B")))',
    '=SUM(INDIRECT("Jan!B2:B4"))',
  ];
  ops.push({ op: "cells.set", sheet: "s1", at: "A1", values: F.map((f) => [f]) }, { op: "cells.set", sheet: "s1", at: "D1", values: [["Jan", "Feb", "Mar"]] });
  applySheetOps(m, ops);
  const e = createEngine(m), shown = () => F.map((_, i) => { const v = e.value("s1", i, 0); return v && typeof v === "object" ? v.error : v; });
  // by hand: Rent (100 + 1) + (101 + 1) + (102 + 1) = 306; Food once a tab = 3; B2 100 + 101 + 102 = 303; B3 10 + 20 + 30 = 60
  assert.deepEqual(shown(), [306, 3, 303, 60, 306, "#REF!", 111]);
  // Feb's rent goes to 151: 356, and B2 353
  applySheetOps(m, [{ op: "cells.set", sheet: "m1", at: "B2", values: [[151]] }]);
  e.touch("m1", ["B2"]);
  assert.deepEqual(shown().slice(0, 5), [356, 3, 353, 60, 356]);
});
