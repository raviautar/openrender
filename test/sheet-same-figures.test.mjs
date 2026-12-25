// A sheet in Dutch, German or French that somebody already has gives the figures it gave, whatever TEXT and a typed formula
// have learnt since; one that gets its language now has Excel's way (viewer/sheet-ops.js words, viewer/sheet-formula.js ownForm).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, normalizeBook } from "../viewer/sheet-ops.js";
import { ownForm, editForm } from "../viewer/sheet-formula.js";
import { createEngine } from "../viewer/sheet-engine.js";

const day = 46366;      // Thursday 10 December 2026
const sheet = (locale, words) => ({ book: normalizeBook({ v: 1, sheets: [{ id: "s1", name: "Sheet1" }], locale, timeZone: null, names: {}, ...(words ? { words } : {}) }), sheets: { s1: { cells: {}, cols: {}, rows: {}, merges: [], tables: [], charts: [], cf: [] } } });
const shows = (m, f) => { applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[day, 0.75, 1234.5]] }, { op: "cells.set", at: "C5", values: [[f]] }]); return createEngine(m).show("s1", 4, 2).text; };

test("a Dutch, German or French sheet from before keeps TEXT's English names and #.### as up to three decimals", () => {
  for (const [locale, ddd] of [["nl-NL", "do"], ["de-DE", "Do"], ["fr-FR", "jeu"]]) {
    const was = () => sheet(locale), now = () => { const m = sheet("en-US"); applySheetOps(m, [{ op: "book.update", locale }]); return m; };
    assert.equal(shows(was(), '=IF(TEXT(A1,"ddd")="Thu","yes","no")'), "yes", `${locale}: a day compared with its English name`);
    assert.deepEqual([shows(was(), '=TEXT(A1,"dddd d mmmm")'), shows(was(), '=TEXT(B1,"#.###")')], ["Thursday 10 December", ",75"], locale);
    assert.equal(shows(now(), '=TEXT(A1,"ddd")'), ddd, `${locale}: a sheet that gets its language now`);
    assert.equal(shows(now(), '=TEXT(C1,"#.###")').replace(/\s/g, " "), locale === "fr-FR" ? "1 235" : "1.235", `${locale}: a thousands point there`);
    // the language's own code can only mean itself
    assert.match(shows(was(), locale === "de-DE" ? '=TEXT(A1,"TTTT")' : '=TEXT(A1,"[$-413]dddd")'), locale === "de-DE" ? /^Donnerstag$/ : /^donderdag$/);
  }
});

test("another language chosen is that language's from then on, and an Undo to the one before gives the figures of before; the same one again changes nothing", () => {
  const m = sheet("nl-NL");
  applySheetOps(m, [{ op: "book.update", locale: "nl-NL" }]); assert.equal(shows(m, '=TEXT(A1,"ddd")'), "Thu");
  const { undo } = applySheetOps(m, [{ op: "book.update", locale: "de-DE" }]); assert.equal(shows(m, '=TEXT(A1,"mmm")'), "Dez");
  m.book.locale = undo?.book?.was?.locale || "nl-NL";
  assert.equal(shows(m, '=TEXT(A1,"ddd")'), "Thu");
  assert.equal(normalizeBook(JSON.parse(JSON.stringify(m.book))).words, "de-DE", "kept with the sheet");
});

test("a formula from an agent, a file or the API keeps its two arguments in a Dutch sheet; typed there by a person, a comma after a sum is a decimal one", () => {
  for (const f of ["=SUM(A1+1,5)", "=SUM(A1*2,10)", "=SUM(-1,5)", "=AVERAGE(A1/2,8)", "=SUM(A1^2,1)", "=SUMPRODUCT(A1:A3*2,3)"]) {
    assert.equal(ownForm(f, ","), f);
    const m = sheet("nl-NL"); applySheetOps(m, [{ op: "cells.set", at: "B1", values: [[f]] }]); assert.equal(m.sheets.s1.cells.B1.f, f);
    const shown = editForm(f, ","); assert.equal(shown, f.replace(",", ", "), "its editor says which it is");
    assert.equal(ownForm(shown, ",", { typed: true }), shown, "and typed again with something else changed it stays two");
    assert.notEqual(ownForm(f, ",", { typed: true }), f);
  }
  assert.equal(editForm("=SUM(A1,B1)", ","), "=SUM(A1,B1)"); assert.equal(editForm("=SUM(A1*2,10)", "."), "=SUM(A1*2,10)");
  assert.equal(ownForm("=A1*1,5", ","), "=A1*1.5", "outside a function it can only be a decimal comma");
});
