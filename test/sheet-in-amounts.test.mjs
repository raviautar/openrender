// A CSV out of a shop's or a bookkeeping system: amounts with the currency's code (EUR 306.00), a minus at the end (1.234,50-,
// as SAP writes them), postcodes of which some start with a 0. They stayed words among numbers, so a sum left them out
// without a word, and the postcodes were half numbers, half words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readColumns, amountIn } from "../viewer/sheet-read.js";
import { findIssues } from "../viewer/sheet-tidy.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptySheet } from "../viewer/sheet-ops.js";

const filled = (rows, locale = "en-US") => {
  const read = readColumns(rows, locale), model = { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: read.lang || locale, timeZone: "UTC" }, sheets: { s1: emptySheet() } };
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
