// A CSV out of a shop's or a bookkeeping system: amounts with the currency's code (EUR 306.00), a minus at the end (1.234,50-,
// as SAP writes them), postcodes of which some start with a 0. They stayed words among numbers, so a sum left them out
// without a word, and the postcodes were half numbers, half words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readColumns, amountIn } from "../viewer/sheet-read.js";
import { findIssues } from "../viewer/sheet-tidy.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptySheet } from "../viewer/sheet-ops.js";

const filled = (rows, locale = "en-US", how = {}) => {
  const read = readColumns(rows, locale, how), model = { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: read.lang || locale, timeZone: "UTC" }, sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.set", sheet: "s1", at: "A1", values: read.rows }]);
  return { ...read, model, engine: createEngine(model) };
};
const sum = (x, f) => x.engine.evalAll(f, "s1", 90, 9);

test("amounts with a currency's code count, and show as they were written", () => {
  const x = filled([["Order", "Amount"], ["a", "22.50"], ["b", "EUR 306.00"], ["c", "-EUR 6.50"], ["d", "(EUR 10.00)"], ["e", "4,536.25 EUR"]]);
  assert.equal(sum(x, "=SUM(B2:B6)"), 22.5 + 306 - 6.5 - 10 + 4536.25);
  assert.equal(x.engine.show("s1", 2, 1).text, "EUR 306.00");
  assert.equal(x.engine.show("s1", 5, 1).text, "4,536.25 EUR");
});
test("amounts as India writes them, 12,34,567, in a file brought in: numbers, shown so", () => {
  const rows = [["Party", "Amount", "Fee", "Rate", "Units"], ["Asha Traders", "12,34,567.50", "Rs. 1,200/-", "\u20b91,00,000", "1,234"], ["Rao & Sons", "99,999.00", "Rs. 950/-", "\u20b9950", "12"], ["Kiran", "(1,00,000.00)", "-", "\u20b912,500", "7"]];
  const x = filled(rows, "en-US", { places: true }), show = (r, c) => x.engine.show("s1", r, c).text;
  assert.deepEqual([1, 2, 3].map((r) => x.engine.value("s1", r, 1)), [1234567.5, 99999, -100000]);
  assert.deepEqual([sum(x, "=SUM(C2:C4)"), sum(x, "=SUM(D2:D4)")], [2150, 113450]);
  assert.deepEqual([show(1, 1), show(2, 1), show(1, 2), show(1, 3), show(2, 3)], ["12,34,567.50", "99,999.00", "Rs. 1,200", "\u20b91,00,000", "\u20b9950"]);
  // a Dutch sheet, where 99,999 would be a hundred and a bit: the file proves what its comma is, for the units too
  const nl = filled(rows, "nl-NL", { places: true });
  assert.deepEqual([nl.engine.value("s1", 2, 1), nl.engine.value("s1", 1, 4), nl.engine.show("s1", 1, 1).text], [99999, 1234, "1.234.567,50"]);
  // what a range fills from an address stays as it was; and 1,234,567 beside 12,34,567 is left as written, as are words
  assert.equal(filled(rows).engine.value("s1", 1, 1), "12,34,567.50");
  assert.equal(filled([["Party", "Amount"], ["a", "12,34,567"], ["b", "1,234,567"], ["c", "5"]], "en-US", { places: true }).engine.value("s1", 1, 1), "12,34,567");
  assert.equal(filled([["Name", "Seats"], ["a", "rows 12,34,567"], ["b", "Rs"], ["c", "5"]], "en-US", { places: true }).engine.value("s1", 1, 1), "rows 12,34,567");
});
test("rupees with a point for the thousands (INR 1.250) are thousands, not one and a bit", () => {
  for (const lang of ["nl-NL", "en-US"]) {
    const x = filled([["Party", "Amount"], ["a", "INR 1.250"], ["b", "INR 12.500"], ["c", "INR 950"]], lang, { places: true });
    assert.equal(sum(x, "=SUM(B2:B4)"), 14700, lang);
    assert.match(x.said.join(), /INR 1\.250 was read as a thousand and more/);
    // among many that have no point too, and never 1.25 where the sign isn't read with one
    assert.equal(sum(filled([["Party", "Amount"], ...[950, 800, 700, 600, 500].map((n) => ["x", `INR ${n}`]), ["y", "INR 1.250"]], lang, { places: true }), "=SUM(B2:B7)"), 4800, lang);
    assert.equal(filled([["Party", "Amount"], ["a", "\u20b9 1.250"], ["b", "\u20b9 500"]], lang, { places: true }).engine.value("s1", 1, 1), "\u20b9 1.250", lang);
  }
  assert.equal(amountIn("INR 1.250", "nl-NL").v, 1250);
  assert.equal(amountIn("\u20b91,250.500", "en-US").v, 1250.5);
});
test("a minus at the end is a minus, in either way of writing decimals", () => {
  assert.equal(sum(filled([["Doc", "Amount"], ["a", "1.234,50"], ["b", "1.000,00-"], ["c", "34,50-"]]), "=SUM(B2:B4)"), 200);
  assert.equal(sum(filled([["Doc", "Amount"], ["a", "1,234.50"], ["b", "1,000.00-"]]), "=SUM(B2:B3)"), 234.5);
});
test("words that only look so stay words", () => {
  for (const [t, l] of [["Euro 5", "en-US"], ["EUR", "en-US"], ["5 krona", "en-US"], ["EUR 1.2.3", "en-US"], ["2026-01-02", "en-US"]]) assert.equal(amountIn(t, l), null, t);
  // a column of names, not of numbers
  const x = filled([["Room", "Seats"], ["CAD 1", "4"], ["CAD 2", "6"], ["Attic", "2"], ["Hall", "9"], ["Desk", "1"]]);
  assert.equal(x.engine.value("s1", 1, 0), "CAD 1");
});
test("codes of which one starts with a 0 are all codes, and it is said", () => {
  const x = filled([["Name", "Postcode"], ["a", "07773"], ["b", "89232"], ["c", "91159"]]);
  assert.deepEqual([1, 2, 3].map((r) => x.engine.value("s1", r, 1)), ["07773", "89232", "91159"]);
  assert.match(x.said.join(), /“Postcode” has codes that start with a 0 \(07773\), so all of it stays as written/);
  // one alone in a column named as codes, in any of the languages; two of them in one with any name
  for (const name of ["Zip", "ZIP code", "Item no.", "customerId", "ID", "Order #", "Phone number", "Telefoonnummer", "Artikelnr", "PLZ", "Kundennummer", "N° de client", "Numéro", "Code postal"]) assert.equal(filled([["Name", name], ["a", "10"], ["b", "07"], ["c", "12"]]).engine.value("s1", 1, 1), "10", name);
  assert.equal(filled([["Name", "Slot"], ["a", "10"], ["b", "07"], ["c", "02"]]).engine.value("s1", 1, 1), "10");
  // numbers of any length with one written 05 are no codes: the others count
  assert.equal(sum(filled([["Name", "Pieces"], ["a", "05"], ["b", "7"], ["c", "120"], ["d", "3"]]), "=SUM(B2:B5)"), 130);
});
test("one number written 07 leaves a column of numbers a column of numbers: 10, 12, 33 and 54 still count", () => {
  for (const name of ["Count", "Pieces", "Number of orders", "Aantal", "Anzahl", "Notes", "Paid", "Grid"]) {
    const x = filled([["Item", name], ["a", "10"], ["b", "07"], ["c", "12"], ["d", "33"], ["e", "54"]]);
    assert.deepEqual([1, 3, 4, 5].map((r) => x.engine.value("s1", r, 1)), [10, 12, 33, 54], name);
    assert.equal(sum(x, "=SUM(B2:B6)"), 109, name);
    assert.deepEqual(x.said, [], name);
  }
});
test("in a sheet already there the line after an import offers them as numbers", () => {
  const model = { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: "en-US", timeZone: "UTC" }, sheets: { s1: emptySheet() } };
  model.sheets.s1.cells = { A1: { v: "Amount" }, A2: { v: 12.5 }, A3: { v: 7 }, A4: { v: 9 }, A5: { v: "EUR 306.00" }, A6: { v: "12.50-" } };
  const engine = createEngine(model), [issue] = findIssues(model, "s1", (r, c) => engine.value("s1", r, c)).filter((x) => x.kind === "text");
  assert.deepEqual(issue?.cells, ["A5", "A6"]);
  applySheetOps(model, issue.ops, { engine }); engine.rebuild();
  assert.equal(engine.evalAll("=SUM(A2:A6)", "s1", 90, 9), 12.5 + 7 + 9 + 306 - 12.5);
  assert.equal(engine.show("s1", 4, 0).text, "EUR 306.00");
});
