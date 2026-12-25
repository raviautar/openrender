// Dates a formula gives look like the dates they come from: 28-02-2025 in a book kept in dd-mm-yyyy, not 2/28/2025 or
// 45716, from EOMONTH of a DATE, QUERY, and arrays put together from ranges (HSTACK, CHOOSECOLS, TAKE).
import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";

const MAR = {
  A1: { v: "Date" }, B1: { v: "Amount" }, C1: { v: "Category" },
  A2: { v: 45717, fmt: "dd-mm-yyyy" }, B2: { v: -40, fmt: "€#,##0.00" }, C2: { v: "Food" },
  A3: { v: 45730, fmt: "dd-mm-yyyy" }, B3: { v: -30.5, fmt: "€#,##0.00" }, C3: { v: "Food" },
  A4: { v: 45731, fmt: "dd-mm-yyyy" }, B4: { v: 3000, fmt: "€#,##0.00" }, C4: { v: "Salary" },
};
const book = (more, locale = "en-US") => ({ book: { sheets: [{ id: "s1", name: "Mar" }], names: {}, locale }, sheets: { s1: { cells: { ...MAR, ...more } } } });
const shows = (e, at) => { const m = /^([A-Z]+)(\d+)$/.exec(at); return e.show("s1", +m[2] - 1, m[1].charCodeAt(0) - 65).text; };

test("a date with none to take its look from looks like the dates the book has most", () => {
  const e = createEngine(book({ E1: { f: "=EOMONTH(DATE(2025,2,1),0)" }, E2: { f: "=DATE(2025,3,1)" }, E3: { f: "=EOMONTH(A2,0)" } }));
  assert.equal(shows(e, "E1"), "28-02-2025");
  assert.equal(shows(e, "E2"), "01-03-2025");
  assert.equal(shows(e, "E3"), "31-03-2025");
  // a book with no dates in it: as its language writes one
  const f = createEngine({ book: { sheets: [{ id: "s1", name: "T" }], names: {}, locale: "en-US" }, sheets: { s1: { cells: { A1: { f: "=EOMONTH(DATE(2025,2,1),0)" } } } } });
  assert.equal(shows(f, "A1"), "2/28/2025");
});

test("QUERY's columns look as the ones they come from: dates as dates, money as money, a count as a number", () => {
  const e = createEngine(book({ E1: { f: "=QUERY(A1:C4,\"select A, B where C = 'Food'\")" }, H1: { f: "=QUERY(A1:C4,\"select C, sum(B), max(A), count(A) group by C\")" } }));
  assert.deepEqual(["E1", "E2", "F2", "E3", "F3"].map((a) => shows(e, a)), ["Date", "01-03-2025", "-€40.00", "14-03-2025", "-€30.50"]);
  assert.deepEqual(["H2", "I2", "J2", "K2"].map((a) => shows(e, a)), ["Food", "-€70.50", "14-03-2025", "2"]);
  assert.deepEqual(["H3", "I3", "J3"].map((a) => shows(e, a)), ["Salary", "€3,000.00", "15-03-2025"]);
});

test("arrays put together from ranges keep each column's look: HSTACK, CHOOSECOLS, TAKE under SORT", () => {
  const e = createEngine(book({ E1: { f: "=SORT(HSTACK(C2:C4,B2:B4),2,-1)" }, H1: { f: "=CHOOSECOLS(A2:C4,2,1)" }, E6: { f: "=TAKE(A2:B4,2)" } }));
  assert.deepEqual(["E1", "F1", "F3"].map((a) => shows(e, a)), ["Salary", "€3,000.00", "-€40.00"]);
  assert.deepEqual(["H1", "I1"].map((a) => shows(e, a)), ["-€40.00", "01-03-2025"]);
  assert.deepEqual(["E6", "F7"].map((a) => shows(e, a)), ["01-03-2025", "-€30.50"]);
});
