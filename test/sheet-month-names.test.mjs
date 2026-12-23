// Dutch and German month names are read as dates, so a column of "3 maart 2026", "14 april 2026" and "2 mei 2026" is
// dates all the way down, not half dates and half text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInput, fromSerial } from "../viewer/sheet-format.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

const day = (v) => { const d = fromSerial(v); return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; };

test("Dutch and German month names read as the right day", () => {
  const want = { "3 maart 2026": "2026-03-03", "3 mrt 2026": "2026-03-03", "2 mei 2026": "2026-05-02", "9 oktober 2026": "2026-10-09", "9 okt 2026": "2026-10-09", "14 april 2026": "2026-04-14", "1 juni 2026": "2026-06-01", "24 december 2026": "2026-12-24", "3 März 2026": "2026-03-03", "1 Mai 2026": "2026-05-01", "24 Dez 2026": "2026-12-24" };
  for (const [t, d] of Object.entries(want)) for (const locale of ["nl-NL", "en-US"]) {
    const p = parseInput(t, locale);
    assert.equal(typeof p.v, "number", `${t} in ${locale}`);
    assert.equal(day(p.v), d, t);
  }
});

test("a month name alone, or a word like it, stays text", () => {
  for (const t of ["Mei", "mei 2026", "Maart", "Okt", "maatwerk 2026"]) assert.equal(parseInput(t, "nl-NL").v, t);
});

test("a column of Dutch dates comes in as dates in every row", () => {
  const m = { book: { ...emptyBook(), locale: "nl-NL" }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["Datum"], ["3 maart 2026"], ["14 april 2026"], ["2 mei 2026"], ["9 oktober 2026"]] }]);
  for (const a of ["A2", "A3", "A4", "A5"]) assert.equal(typeof m.sheets.s1.cells[a].v, "number", a);
});
