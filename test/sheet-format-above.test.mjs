// A number typed at the foot of a column of euros shows as euros, as in any spreadsheet; what has its own format, a
// date column, text and a column without one format stay as they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { formatValue } from "../viewer/sheet-format.js";

const EUR = "[$€-2] #,##0.00";
function book() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", at: "A1", values: [["Item", "Amount"], ["Bread", 3.2], ["Milk", 1.1], ["Rent", 950]] },
    { op: "cells.format", range: "B2:B4", fmt: EUR },
  ]);
  return m;
}
const cell = (m, a) => m.sheets.s1.cells[a];

test("a number typed under a column of euros takes the euro format", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "A5", values: [["Coffee", 42]] }]);
  assert.equal(cell(m, "B5").v, 42);
  assert.equal(cell(m, "B5").fmt, EUR);
  assert.equal(cell(m, "A5").fmt, undefined);
});

test("undo takes the number and its format back together", () => {
  const m = book();
  const { undo } = applySheetOps(m, [{ op: "cells.set", at: "B5", values: [[42]] }]);
  applySheetOps(m, undo);
  assert.equal(cell(m, "B5"), undefined);
});

test("a number with its own sign, a raw write and a column of mixed formats keep their own", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "B5", values: [["12%"]] }]);
  assert.equal(cell(m, "B5").fmt, "0%");
  applySheetOps(m, [{ op: "cells.set", at: "B6", values: [[7]], raw: true }]);
  assert.equal(cell(m, "B6").fmt, undefined);
  applySheetOps(m, [{ op: "cells.set", at: "B7", values: [[8]] }]);       // above: 7 (none), 12% and €: no one format
  assert.equal(cell(m, "B7").fmt, undefined);
});

test("text under euros, and a number under dates, stay without a format", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "B5", values: [["n/a"]] }]);
  assert.equal(cell(m, "B5").fmt, undefined);
  applySheetOps(m, [{ op: "cells.set", at: "D1", values: [["2026-01-01"], ["2026-01-02"], ["2026-01-03"], [5]] }]);
  assert.equal(cell(m, "D4").fmt, undefined);
});

test("a format for words alone (\"Nr. \"@) over a number: the number as it is, and the sheet is drawn", () => {
  assert.deepEqual([formatValue(5, '"Nr. "@'), formatValue(-2.5, '@" pcs"'), formatValue("x", '"Nr. "@').text], [{ text: "5" }, { text: "-2.5" }, "Nr. x"]);
});
