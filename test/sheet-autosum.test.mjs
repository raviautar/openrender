// AutoSum (⌥=, viewer/sheet-autosum.js): which cells a sum takes, by hand-made tables whose right answer is plain to see,
// and the key in the page.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, key, click, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { sumFor, sumsFor } from "../viewer/sheet-autosum.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { parseAddr, parseRange, addr } from "../viewer/sheet-formula.js";
import { isDateFormat } from "../viewer/sheet-format.js";

Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";

function see(rows) {
  const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }]);
  const e = createEngine(m);
  return { S: m.sheets.s1, value: (r, c) => e.value("s1", r, c), date: (r, c) => isDateFormat(e.fmtOf("s1", r, c) || "") };
}
const sum = (rows, a) => sumFor(parseAddr(a), see(rows));
const sums = (rows, g) => { const x = sumsFor(parseRange(g), see(rows)); return [Object.fromEntries(x.puts.map((p) => [addr(p.r, p.c), p.f])), x.taken]; };

test("one cell: the numbers above it, else the ones left of it", () => {
  assert.equal(sum([["Cost"], [1], [2], [3]], "A5"), "A2:A4");
  assert.equal(sum([["Item", "Cost"], ["a", 1], ["b", null], ["c", 3]], "B5"), "B2:B4", "an item with no cost yet is one of the rows");
  assert.equal(sum([["Item", "Cost"], ["a", 1], ["b", "n/a"], ["c", 3]], "B5"), "B2:B4", "a text among them doesn't end them");
  assert.equal(sum([["Item", "Cost"], ["a", 1], ["b", 2], ["c", 3]], "B7"), "B2:B4", "with empty rows between");
  assert.equal(sum([["Item", "Cost"], ["a", 1], ["b", null], ["c", null], ["Total", null]], "B5"), "B2:B4", "the rows still to fill in are the list's too");
  assert.equal(sum([["Item", "Jan", "Feb"], ["a", 10, 20], ["b", 30, 40]], "D2"), "B2:C2");
  assert.equal(sum([["Item", "Jan", "Feb"], ["a", 10, 20], ["b", 30, 40]], "D3"), "B3:C3");
  assert.equal(sum([["Item", "Jan", "Feb", "Mar"], ["a", 10, null, 20]], "E2"), "B2:D2", "a month without one");
  assert.equal(sum([["Cost"], [1], ["=1/0"], [3]], "A5"), "A2:A4", "an error shows in the sum, it isn't left out");
  assert.equal(sum([[null]], "C3"), null);
});

test("years over the columns, days and averages stay out", () => {
  assert.equal(sum([["Item", 2025, 2026], ["a", 10, 20], ["b", 30, 40]], "C4"), "C2:C3");
  assert.equal(sum([["Day", "Km"], ["2026-12-10", 5], ["2026-12-11", 6]], "A4"), null);
  assert.equal(sum([["Cost"], [1], [2], ["=AVERAGE(A2:A3)"]], "A5"), "A2:A3");
});

test("nothing counts twice: a subtotal stands for what it adds up", () => {
  assert.equal(sum([["Cost"], [1], [2], ["=SUM(A2:A3)"], [4], [5]], "A7"), "A4:A6", "a subtotal and what is under it");
  assert.equal(sum([["Item", "Cost"], ["a", 1], ["b", 2], ["Total", "=SUM(B2:B3)"], [null, null], ["c", 4], ["d", 5], ["Total", "=SUM(B6:B7)"]], "B9"), "B4,B8", "two subtotals: those");
  assert.equal(sum([["a", 1, 2, "=SUM(B1:C1)", 3, 4, "=SUM(E1:F1)"]], "H1"), "D1,G1");
});

test("a block: under each column of numbers, in its empty last row, beside each row, and not over what is there", () => {
  const T = [["Item", "Jan", "Feb"], ["a", 1, 2], ["b", 3, 4]], under = { B4: "=SUM(B2:B3)", C4: "=SUM(C2:C3)" }, beside = { D2: "=SUM(B2:C2)", D3: "=SUM(B3:C3)" };
  assert.deepEqual(sums(T, "A1:C3"), [under, []]);
  assert.deepEqual(sums(T, "B2:C4"), [under, []]);
  assert.deepEqual(sums(T, "B4:C4"), [under, []], "the empty cells under them");
  assert.deepEqual(sums(T, "B2:D3"), [beside, []]);
  assert.deepEqual(sums(T, "D2:D3"), [beside, []]);
  assert.deepEqual(sums(T, "B2:D4"), [{ ...beside, ...under, D4: "=SUM(B4:C4)" }, []]);
  assert.deepEqual(sums(T, "B2:C2"), [{ D2: "=SUM(B2:C2)" }, []], "a row alone: beside it");
  assert.deepEqual(sums([...T, ["note", "kept", null]], "B2:C3"), [{ C4: "=SUM(C2:C3)" }, ["B4"]]);
});

const X = () => hooks.X, f = (a) => { const c = X().G.sheet().cells[a]; return c ? c.f ?? c.v : undefined; };
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const ed = () => $(".sx-editor textarea"), press = () => key($(".sx-sink"), "≠", { code: "Equal", altKey: true });

test("⌥= in the page: ready in the cell for Enter; a block selected gets its sums in one step; a protected cell asks", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Jan", "Feb"], ["a", 1, 2], ["b", 3, 4]] }]);
  try {
    go("B4"); press();
    await until(() => ed().value === "=SUM(B2:B3)");      // (the first one waits for its part of the page)
    key(ed(), "Enter");
    assert.equal(f("B4"), "=SUM(B2:B3)");
    X().undo();
    go("H9"); press();
    assert.equal(ed().value, "=SUM()");
    assert.equal(ed().selectionStart, 5, "between the brackets, to point at cells");
    key(ed(), "Escape");
    go("B2:C3"); press();
    await until(() => f("C4"));
    assert.deepEqual([f("B4"), f("C4")], ["=SUM(B2:B3)", "=SUM(C2:C3)"]);
    await until(async () => (await p.cells()).C4 === "=SUM(C2:C3)");
    X().undo();
    assert.deepEqual([f("B4"), f("C4")], [undefined, undefined]);
    X().apply([{ op: "protect.range", range: "B4:C4", on: true }]);
    go("B2:C3"); press();
    await until(() => document.querySelector("dialog.oa-dialog"));
    click(document.querySelector('dialog.oa-dialog [value="no"]'));
    await sleep(5);
    assert.equal(f("B4"), undefined);
  } finally { await p.stop(); }
});
