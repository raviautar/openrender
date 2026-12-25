// What people type that this didn't know (the household walk, round 21): Google Sheets' ARRAYFORMULA and SPARKLINE, and a
// date that can only be day-first typed in an English book ("14-3-2025" stayed text and DATEVALUE said #VALUE!).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { parseInput, formatValue } from "../viewer/sheet-format.js";

const run = (cells, F) => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: cells }, { op: "cells.set", at: "D1", values: F.map((f) => [f]) }]);
  const e = createEngine(m);
  return F.map((_, i) => e.show("s1", i, 3).text);
};

test("ARRAYFORMULA gives back what it is given; SPARKLINE draws the numbers in block letters, or a bar out of max", () => {
  // by hand: (1 + 4 + 2 + 8) × 2 = 30; 350 of 500 is 7 tenths; 1 lowest, 8 highest
  assert.deepEqual(run([[1, 350], [4], [2], [8]], [
    "=SUM(ARRAYFORMULA(A1:A4*2))", "=SPARKLINE(A1:A4)", '=SPARKLINE(A1:A4,{"charttype","column"})', '=SPARKLINE(B1,{"charttype","bar";"max",500})',
    '=SPARKLINE(B1,{"charttype","bar";"max",200})', '=SPARKLINE(A1:A4,{"charttype","pie"})', "=SPARKLINE(C1:C4)",
  ]), ["30", "▁▄▂█", "▁▄▂█", "███████░░░", "██████████", "#VALUE!", ""]);
});

test("a date typed in the other order than the book's, where the book's can't be a day: the day it is, shown as typed", () => {
  const show = (s, l) => { const p = parseInput(s, l); return [p.v, p.fmt && formatValue(p.v, p.fmt, l).text]; };
  // 14 March 2025 is serial 45730; 28 March 45744
  assert.deepEqual(show("14-3-2025", "en-US"), [45730, "14-3-2025"]);
  assert.deepEqual(show("28-03-2025", "en-US"), [45744, "28-03-2025"]);
  assert.deepEqual(show("14/3/25", "en-US"), [45730, "14/3/25"]);
  assert.deepEqual(show("3-14-2025", "nl-NL"), [45730, "3-14-2025"]);
  // the book's own order goes first; a text that is no day in either stays text
  assert.deepEqual(show("3-4-2025", "en-US"), [45720, "3/4/2025"]);
  assert.deepEqual(show("13-14-2025", "en-US"), ["13-14-2025", undefined]);
  assert.deepEqual(run([], ['=DATEVALUE("14-3-2025")', '=DATEVALUE("3-4-2025")', '=DATEVALUE("13-14-2025")']), ["3/14/2025", "3/4/2025", "#VALUE!"]);
});
