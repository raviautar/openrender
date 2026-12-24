// A colour rule that compares each cell with another cell of its row ("Spent is more than Budget"): value "=B3", written
// for the range's first cell, as in Excel. It goes along when rows come and go, and to Excel and back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, SheetOpError } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { printPage } from "../lib/sheet-print.mjs";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { checkPackage } from "./xlsx-strict.mjs";

const SPENT = [["Category", "Budget", "Spent"], ["Boat repairs", 300, 250], ["Coaching", 400, 420], ["Hall rent", 150, 150], ["Insurance", 90, 111]];
const book = (...ops) => { const m = { book: emptyBook("Spending"), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A2", values: SPENT }, ...ops].map((o) => ({ sheet: "s1", ...o }))); return m; };
const OVER = { op: "cf.add", range: "C3:C6", rule: { kind: "gt", value: "=B3", fill: "#fde2e1" } };
// the rows whose Spent shows the fill, by what stands in A
const over = (m) => { const e = createEngine(m), html = printPage(m, e, "s1").html; return [...html.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td><td[^>]*>[^<]*<\/td><td style="background:#fde2e1/g)].map((x) => x[1]); };

test("each Spent is compared with the Budget of its own row", () => {
  const m = book(OVER);
  assert.deepEqual(m.sheets.s1.cf[0].rule, { kind: "gt", value: "=B3", at: "C3", fill: "#fde2e1" });
  assert.deepEqual(over(m), ["Coaching", "Insurance"]);
});

test("rows put in above it and inside it, and its first row taken out: still each row against its own", () => {
  const m = book(OVER);
  applySheetOps(m, [{ op: "rows.insert", sheet: "s1", at: 1, count: 2 }]);
  assert.deepEqual(m.sheets.s1.cf[0], { ...m.sheets.s1.cf[0], range: "C5:C8", rule: { kind: "gt", value: "=B5", at: "C5", fill: "#fde2e1" } });
  assert.deepEqual(over(m), ["Coaching", "Insurance"]);
  applySheetOps(m, [{ op: "rows.insert", sheet: "s1", at: 7, count: 1 }, { op: "cells.set", sheet: "s1", at: "A7", values: [["Events", 120, 185]] }]);
  assert.deepEqual(over(m), ["Coaching", "Events", "Insurance"]);
  applySheetOps(m, [{ op: "rows.delete", sheet: "s1", at: 5, count: 1 }]);         // Boat repairs, where the rule was written for
  assert.equal(m.sheets.s1.cf[0].rule.at, "C5");
  assert.equal(m.sheets.s1.cf[0].rule.value, "=B5");
  assert.deepEqual(over(m), ["Coaching", "Events", "Insurance"]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "B5", values: [[500]] }]);
  assert.deepEqual(over(m), ["Events", "Insurance"]);
});

test("to Excel as a rule on the range's first cell, and back the same", () => {
  const m = book({ op: "rows.insert", at: 1, count: 1 }, { ...OVER, range: "C4:C7", rule: { ...OVER.rule, value: "=B4" } });
  const e = createEngine(m), buf = xlsx(m, { value: e.value, engine: e, left: [] });
  checkPackage(buf);
  const back = readXlsx(buf), f = back.sheets[back.book.sheets[0].id].cf[0];
  assert.equal(f.range, "C4:C7");
  assert.deepEqual({ kind: f.rule.kind, value: f.rule.value, at: f.rule.at }, { kind: "gt", value: "=B4", at: "C4" });
});

test("a formula that can't be read is refused with its words", () => {
  assert.throws(() => book({ ...OVER, rule: { kind: "gt", value: "=B3+" } }), (e) => e instanceof SheetOpError && /the rule's value =B3\+ can't be read/.test(e.message));
});

test("a formula of one's own colours whole rows: =$C3>$B3 on A3:C6 colours every cell of the rows over budget, in the sheet, the PDF and Excel and back", () => {
  const ROW = { op: "cf.add", range: "A3:C6", rule: { kind: "formula", value: "=$C3>$B3", fill: "#fde2e1" } };
  const m = book(ROW);
  assert.deepEqual(m.sheets.s1.cf[0].rule, { kind: "formula", value: "=$C3>$B3", at: "A3", fill: "#fde2e1" });
  const e = createEngine(m), html = printPage(m, e, "s1").html;
  const red = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((x) => x[1]).filter((tr) => (tr.match(/background:#fde2e1/g) || []).length === 3).map((tr) => /<td[^>]*>([^<]*)</.exec(tr)[1]);
  assert.deepEqual(red, ["Coaching", "Insurance"]);
  // words too, as =$A3="Coaching"
  const words = book({ ...ROW, rule: { kind: "formula", value: '=$A3="coaching"' } });
  assert.match(printPage(words, createEngine(words), "s1").html, /<td style="background:#dcf3e4[^>]*>Coaching/);
  const buf = xlsx(m, { value: e.value, engine: e, left: [] });
  checkPackage(buf);
  const back = readXlsx(buf), f = back.sheets[back.book.sheets[0].id].cf[0];
  assert.deepEqual([f.range, f.rule.kind, f.rule.value, f.rule.at, f.rule.fill], ["A3:C6", "formula", "=$C3>$B3", "A3", "#fde2e1"]);
  assert.throws(() => book({ ...ROW, rule: { kind: "formula", value: "No" } }), (e) => e instanceof SheetOpError && /=\$G3="No"/.test(e.message));
});
