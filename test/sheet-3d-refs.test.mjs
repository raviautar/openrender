// A run of tabs in one reference (=SUM(Jan:Dec!C2), a 3D reference): the year over its month tabs, as people type it in
// Excel and Google Sheets. It was #NAME?.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { renameSheetIn, dropSheetIn, shiftFormula, refsIn, moveFormula } from "../viewer/sheet-formula.js";

test("Jan:Mar!B2 adds up the same cell on every tab between, follows a change and a rename, and says #REF! for a tab that isn't there", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, ops = [];
  // Jan: Rent 100, Food 10, Rent 1; Feb: 101, 20, 1; Mar: 102, 30, 1
  for (const [i, name] of ["Jan", "Feb", "Mar"].entries()) ops.push({ op: "sheet.add", name, id: "m" + i }, { op: "cells.set", sheet: "m" + i, at: "A1", values: [["Cat", "Amt"], ["Rent", 100 + i], ["Food", 10 * (i + 1)], ["Rent", 1]] });
  const F = ["=SUM(Jan:Mar!B2)", "=SUM(Jan:Mar!B2:B4)", "=COUNT(Jan:Mar!B:B)", "=AVERAGE(Jan:Mar!B2)", "=MAX(Jan:Mar!B3)", '=SUMIF(Jan:Mar!A2:A4,"Rent",Jan:Mar!B2:B4)', "=SUM('Jan:Mar'!B2)", "=SUM(Jan:Gone!B2)", "=SUM(Feb:Feb!B2)"];
  ops.push({ op: "cells.set", sheet: "s1", at: "A1", values: F.map((f) => [f]) });
  applySheetOps(m, ops);
  const e = createEngine(m), shown = () => F.map((_, i) => e.show("s1", i, 0).text);
  // by hand: B2 100 + 101 + 102 = 303; B2:B4 111 + 122 + 133 = 366; 9 numbers in B; 303 / 3 = 101; B3 at most 30;
  // Rent (100 + 1) + (101 + 1) + (102 + 1) = 306
  assert.deepEqual(shown(), ["303", "366", "9", "101", "30", "306", "303", "#REF!", "101"]);
  applySheetOps(m, [{ op: "cells.set", sheet: "m1", at: "B2", values: [[151]] }]);
  e.touch("m1", ["B2"]);
  assert.equal(e.show("s1", 0, 0).text, "353");
  // a tab added after Mar is outside the run; moved in between Jan and Mar, it counts: 353 + 1,000 = 1,353
  applySheetOps(m, [{ op: "sheet.add", name: "Extra", id: "x" }, { op: "cells.set", sheet: "x", at: "B2", values: [[1000]] }]);
  e.rebuild();
  assert.equal(e.show("s1", 0, 0).text, "353");
  applySheetOps(m, [{ op: "sheet.move", sheet: "x", to: 2 }]);
  e.rebuild();
  assert.deepEqual(m.book.sheets.map((s) => s.name), ["Sheet1", "Jan", "Extra", "Feb", "Mar"]);
  assert.equal(e.show("s1", 0, 0).text, "1353");
});

test("a run of tabs written back, renamed, dropped and copied as a formula does with one tab", () => {
  assert.equal(renameSheetIn("=SUM(Jan:Mar!B2)", "Jan", "January"), "=SUM(January:Mar!B2)");
  assert.equal(renameSheetIn("=SUM(Jan:Mar!B2)", "Mar", "March 2025"), "=SUM('Jan:March 2025'!B2)");
  assert.equal(renameSheetIn("=SUM('Jan 2025:Mar 2025'!B2)", "Jan 2025", "Q1"), "=SUM('Q1:Mar 2025'!B2)");
  assert.equal(dropSheetIn("=SUM(Jan:Mar!B2)+1", "Mar"), "=SUM(#REF!)+1");
  assert.equal(dropSheetIn("=SUM(Jan:Mar!B2)", "Feb"), "=SUM(Jan:Mar!B2)");
  // rows put in on one tab leave a run of tabs alone
  assert.equal(shiftFormula("=SUM(Jan:Mar!B2)+Jan!B2", { sheet: "Jan", axis: "rows", at: 0, count: 1, here: "Year" }), "=SUM(Jan:Mar!B2)+Jan!B3");
  // copied a row down: the cell moves, the tabs stay
  assert.equal(moveFormula("=SUM(Jan:Mar!B2)", 1, 0), "=SUM(Jan:Mar!B3)");
  assert.deepEqual(refsIn("=SUM(Jan:Mar!B2)").map((r) => r.text), ["Jan:Mar!B2"]);
});
