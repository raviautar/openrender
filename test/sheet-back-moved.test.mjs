// An Excel file of a sheet come back after he went on working there: rows and columns he put in, took out or sorted
// since it went out are followed, so their cells land on the rows they were on, not on the row now at that number.
// Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { takeOps } from "../viewer/sheet-back.js";
import { compareValues } from "../viewer/sheet-compare.js";
import { applySheetOps, normalizeBook, normalizeSheet } from "../viewer/sheet-ops.js";

const book = (tabs) => { const b = normalizeBook({ sheets: Object.keys(tabs).map((name, i) => ({ id: `s${i + 1}`, name })) }); const sheets = {}; b.sheets.forEach((s) => { sheets[s.id] = normalizeSheet({ cells: tabs[s.name] }); }); return { book: b, sheets }; };
const grid = (rows) => { const o = {}; rows.forEach((row, r) => row.forEach((v, c) => { if (v != null) o[String.fromCharCode(65 + c) + (r + 1)] = { v }; })); return o; };
const rowOf = (m, who) => { for (const [a, c] of Object.entries(m.sheets.s1.cells)) if (c.v === who) return a.slice(1); return null; };
const at = (m, a) => m.sheets.s1.cells[a]?.v;

const rows = [["Date", "Who", "Amount"], ["Jan 2", "CardPay", 512.4], ["Jan 2", "Bakery", -164.2], ["Jan 5", "Energy", -612.4], ["Jan 6", "Rent", -950]];
const sent = book({ Bank: grid(rows) });
// theirs: the bakery fixed, a row put in under Energy
const file = book({ Bank: grid([...rows.slice(0, 4), ["Jan 5", "Water", -40], rows[4]].map((r) => (r[1] === "Bakery" ? ["Jan 2", "Bakery", -146.2] : r))) });

test("a row he put in at the top since it went out: their figure lands on the bakery's row", () => {
  const live = book({ Bank: grid([["Opening balance", null, 2000], ...rows]) });
  const r = takeOps(compareValues(sent, file), file, live, undefined, sent);
  assert.deepEqual(r.clash, [], "nothing of his is under theirs");
  applySheetOps(live, r.ops);
  const b = rowOf(live, "Bakery");
  assert.equal(at(live, `C${b}`), -146.2, "on the bakery's row");
  assert.equal(at(live, "C3"), 512.4, "the card payment one row up keeps its figure");
  assert.equal(at(live, "C1"), 2000);
  assert.equal(rowOf(live, "Water"), String(Number(rowOf(live, "Energy")) + 1), "their row, under Energy");
  assert.equal(at(live, `C${rowOf(live, "Rent")}`), -950);
});

test("a row he took out since: theirs still lands on its own row, and his figure there is said first", () => {
  const live = book({ Bank: grid([["Opening balance", null, 2000], rows[0], rows[2], rows[3], rows[4]].map((x) => (x[1] === "Bakery" ? ["Jan 2", "Bakery", -160] : x))) });
  const r = takeOps(compareValues(sent, file), file, live, undefined, sent);
  assert.deepEqual(r.clash, [`C${rowOf(live, "Bakery")} on “Bank”`]);
  applySheetOps(live, r.ops);
  assert.equal(at(live, `C${rowOf(live, "Bakery")}`), -146.2);
  assert.equal(at(live, `C${rowOf(live, "Energy")}`), -612.4);
  assert.equal(rowOf(live, "CardPay"), null, "the row he took out stays out");
});

test("some cells taken first, then Take all: the ones taken already aren't said as his over theirs", () => {
  const live = book({ Bank: grid(rows) });
  const cmp = compareValues(sent, file);
  applySheetOps(live, takeOps(cmp, file, live, (sid, r) => r === 2, sent).ops);
  assert.equal(at(live, "C3"), -146.2);
  assert.deepEqual(takeOps(cmp, file, live, undefined, sent).clash, []);
});

test("a formula typed in small letters, written in capitals by Excel, is no change", () => {
  const a = book({ Bank: { ...grid(rows), C6: { f: "=sum(c2:c5)" } } }), b = book({ Bank: { ...grid(rows), C6: { f: "=SUM(C2:C5)" } } });
  const t = compareValues(a, b).tabs[0];
  assert.deepEqual([t.cells.length, t.rows.onlyN.length], [0, 0]);
  const c = book({ Bank: { ...grid(rows), C6: { f: '=IF(C2>0,"yes","no")' } } }), d = book({ Bank: { ...grid(rows), C6: { f: '=IF(C2>0,"Yes","no")' } } });
  assert.equal(compareValues(c, d).tabs[0].cells.length, 1, "words in quotes still count");
});
