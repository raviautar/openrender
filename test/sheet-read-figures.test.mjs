// Amounts in a CSV that would come in as another number than the file says: a dash or n/b between them, whole euros,
// spaces and apostrophes between thousands, dates of a file that writes a decimal comma. Every sum here is counted by
// hand. Made-up files, read as the import reads them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readColumns } from "../viewer/sheet-read.js";
import { parseDelimited, importCell } from "../viewer/sheet-io.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

// into: the language of a sheet that has cells already; none: a new one, which takes the file's
export function brought(csv, into = null) {
  const locale = into || "en-US", read = readColumns(parseDelimited(csv).map((r) => r.map(importCell)), locale, { places: true });
  const m = { book: { ...emptyBook(), locale: (!into && read.lang) || locale }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: read.rows }]);
  const e = createEngine(m);
  return { ...read, m, e, locale: m.book.locale, col: (c) => read.rows.slice(1).map((_, r) => e.value("s1", r + 1, c)), sum: (f) => e.evalAll(f, "s1", 90, 9), shown: (r, c) => e.show("s1", r, c).text };
}

test("a dash or n/b between the amounts doesn't make thousands of them one and a bit", () => {
  const us = brought('Customer,Sales\nA,"1,234"\nB,-\nC,950.00\nD,-\nE,"2,500"\nF,12.50\n', "nl-NL");
  assert.deepEqual(us.col(1), [1234, "-", 950, "-", 2500, 12.5]);
  assert.equal(us.sum("=SUM(B2:B7)"), 4696.5);
  const nl = brought("Klant;Omzet\nA;1.234\nB;-\nC;950,00\nD;n/b\nE;2.500\nF;12,50\nG;n.v.t.\nH;3.750\nI;—\n", "en-US");
  assert.equal(nl.sum("=SUM(B2:B10)"), 8446.5);
  assert.equal(brought("Klant;Omzet\nA;1.234\nB;-\nC;950,00\nD;-\nE;2.500\nF;12,50\n").sum("=SUM(B2:B7)"), 4696.5, "in a new sheet too");
});
test("other words between the amounts: read as the file writes them when half are amounts, never against it", () => {
  const half = brought("Dienst;Prijs\nA;1.234\nB;op aanvraag\nC;950,00\nD;op aanvraag\nE;2.500\nF;inbegrepen\n", "en-US");
  assert.deepEqual(half.col(1), [1234, "op aanvraag", 950, "op aanvraag", 2500, "inbegrepen"]);
  // notes: 2,5 there stays the word it was, and 1.234 isn't read as one and a bit where the prices prove a decimal comma
  const notes = brought("Dienst;Prijs;Notitie\nA;12,50;zie blad\nB;3,00;1.234\nC;4,25;vol\nD;1,00;leeg\n", "en-US");
  assert.deepEqual(notes.col(2), ["zie blad", 1234, "vol", "leeg"]);
  assert.deepEqual(readColumns([["N"], ["2,5"], ["see page 4"], ["none"], ["n/a"]], "en-US").rows.slice(1).flat(), ["2,5", "see page 4", "none", "n/a"]);
});
