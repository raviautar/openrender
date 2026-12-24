// A number wider than its cell never shows ### (viewer/sheet-fit.js): a little smaller first, else short, keeping its
// currency or percent. Widths by a made-up measure: 7 px a character.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitNumber } from "../viewer/sheet-fit.js";

const m = (t) => t.length * 7;
test("it fits: as it is", () => assert.deepEqual(fitNumber("1,234", 1234, 60, m), { text: "1,234", scale: 1 }));
test("a bit too wide: drawn a little smaller", () => {
  const f = fitNumber("€ 12,345.50", 12345.5, 70, m);
  assert.equal(f.text, "€ 12,345.50");
  assert.ok(f.scale < 1 && f.scale >= 0.75);
});
test("much too wide: short, with its currency, never ###", () => {
  assert.deepEqual(fitNumber("€ 1,234,567.89", 1234567.89, 50, m), { text: "€ 1.2M", scale: 1 });
  const nl = fitNumber("1.234.567,89 €", 1234567.89, 70, m, { locale: "nl-NL" });
  assert.match(nl.text, /^1,2\s?mln\.? €$/);
  assert.doesNotMatch(fitNumber("123456789012", 123456789012, 20, m).text, /#/);
});
test("a percentage stays one", () => assert.match(fitNumber("12,345.6%", 123.456, 40, m).text, /%$/));
test("a day is never a short number: without its time, then smaller", () => {
  assert.deepEqual(fitNumber("14-03-2026 09:00", 46095.375, 80, m, { date: true }), { text: "14-03-2026", scale: 1 });
  const f = fitNumber("31 december 2026", 46387, 60, m, { date: true });
  assert.equal(f.text, "31 december 2026");
  assert.ok(f.scale >= 0.5 && f.scale < 0.75);
});

test("an agent's Notes column in a table is made wide enough for its words: past the table's outline a text reads as cut; outside a table it runs on as before", async () => {
  const { applySheetOps, emptyBook, emptySheet } = await import("../viewer/sheet-ops.js");
  const { createEngine } = await import("../viewer/sheet-engine.js");
  const rows = [["Name", "Paid", "Notes"], ["Ana", "Yes", "brings a guitar and a tent"], ["Ben", "No", ""], ["Cleo", "Yes", "late arrival on Friday night"]];
  const widths = (table) => {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, ...(table ? [{ op: "table.add", range: "A1:C4" }] : []), { op: "cols.fit", ranges: ["A1:C4"] }], { engine: createEngine(m) });
    return m.sheets.s1.cols;
  };
  assert.ok(widths(true).C?.w > 150 && widths(true).C.w <= 280, JSON.stringify(widths(true)));
  assert.equal(widths(false).C, undefined, "runs on over the empty columns beside it");
});

test("a whole column given a format keeps it for the whole column: a number written at row 500 shows it, Undo takes it off, nothing is stored for the empty rows", async () => {
  const { applySheetOps, emptyBook, emptySheet, normalizeSheet } = await import("../viewer/sheet-ops.js");
  const { createEngine } = await import("../viewer/sheet-engine.js");
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const run = (ops) => applySheetOps(m, ops, { engine: createEngine(m) });
  run([{ op: "cells.set", at: "A1", values: [["Name", "Cost"], ["Ana", 90]] }]);
  const out = run([{ op: "cells.format", range: "B1:B1048576", fmt: "$#,##0.00", style: { fill: "#fde68a" } }]);
  assert.equal(Object.keys(m.sheets.s1.cells).length, 4, "only the cells there are");
  run([{ op: "cells.set", at: "B500", values: [[12]] }, { op: "cells.set", at: "A500", values: [["Ben"]] }]);
  assert.equal(createEngine(m).show("s1", 499, 1).text, "$12.00");
  assert.equal(m.sheets.s1.cells.B500.s.fill, "#fde68a");
  assert.equal(m.sheets.s1.cells.A500.fmt, undefined, "A keeps its own");
  // kept through a save and a load
  assert.deepEqual(normalizeSheet(JSON.parse(JSON.stringify(m.sheets.s1))).cols.B.look, { fmt: "$#,##0.00", s: { fill: "#fde68a" } });
  // a format of its own wins; General takes the column's off
  run([{ op: "cells.set", at: "B501", values: [[{ v: 3, fmt: "0%" }]] }]);
  assert.equal(m.sheets.s1.cells.B501.fmt, "0%");
  run([{ op: "cells.format", range: "B1:B1048576", fmt: "General", style: { fill: null } }]);
  assert.equal(m.sheets.s1.cols.B, undefined);
  const m2 = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const o = applySheetOps(m2, [{ op: "cells.format", range: "C1:C1048576", fmt: "0.0" }], { engine: createEngine(m2) });
  applySheetOps(m2, o.undo, { engine: createEngine(m2) });
  assert.equal(m2.sheets.s1.cols.C, undefined, "Undo takes it off");
  void out;
});
