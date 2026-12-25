// QUERY, Google Sheets' query language over a range (people bring it along; it was #NAME?): select, where, group by,
// order by, limit, label, sums and counts, columns by letter or ColN, dates as date 'yyyy-mm-dd'.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { table } from "./sheet-fn.mjs";

// a made-up statement: 1 Jan rent -1,200, 5 Jan food -80.50, 13 Jan food -45.25, 24 Jan salary 3,000, 1 Feb rent -1,200, 12 Feb garage -58
const DATA = [["Date", "Description", "Amount", "Category"], [45658, "Huur", -1200, "Rent"], [45662, "Super", -80.5, "Food"], [45670, "Super", -45.25, "Food"], [45681, "Salaris", 3000, "Salary"], [45689, "Huur", -1200, "Rent"], [45700, "Garage", -58, "Car"]];
function query(q, at = "A1:D7") {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: DATA }, { op: "cells.set", at: "F1", values: [[`=QUERY(${at},${JSON.stringify(q)})`]] }]);
  const e = createEngine(m), out = [];
  for (let r = 0; r < 8; r++) { const row = []; for (let c = 5; c < 9; c++) { const v = e.value("s1", r, c); row.push(v && typeof v === "object" ? v.error : v); } while (row.length && row.at(-1) == null) row.pop(); if (row.length) out.push(row); }
  return out;
}

test("QUERY: sums by a column, what a filter lets through, counts and averages, dates, labels, order and limit", () => {
  // by hand: rent -1,200 - 1,200 = -2,400; food -80.50 - 45.25 = -125.75; car -58
  assert.deepEqual(query("select D, sum(C) where C < 0 group by D order by sum(C)"), [["Category", "sum Amount"], ["Rent", -2400], ["Food", -125.75], ["Car", -58]]);
  assert.deepEqual(query("select B, C where D = 'Food'"), [["Description", "Amount"], ["Super", -80.5], ["Super", -45.25]]);
  // four with a u (Huur, Super, Super, Huur): (-1,200 - 80.50 - 45.25 - 1,200) / 4 = -631.4375
  assert.deepEqual(query("select count(B), avg(C) where B contains 'u'"), [["count Description", "avg Amount"], [4, -631.4375]]);
  assert.deepEqual(query("select B where A >= date '2025-02-01' order by C desc limit 1"), [["Description"], ["Garage"]]);
  assert.deepEqual(query("select D, sum(C) group by D label sum(C) 'Total'"), [["Category", "Total"], ["Car", -58], ["Food", -125.75], ["Rent", -2400], ["Salary", 3000]]);
  // January: 3,000 - 1,200 - 80.50 - 45.25 = 1,674.25; February: -1,200 - 58 = -1,258 (month() counts from 0, as Google's)
  assert.deepEqual(query("select month(A), sum(C) group by month(A)"), [["month(Date)", "sum Amount"], [0, 1674.25], [1, -1258]]);
  // B2:D7 has no header row: its columns are B, C, D, or Col1 to Col3
  assert.deepEqual(query("select Col3, C where B starts with 'S' order by C", "B2:D7"), [["Food", -80.5], ["Food", -45.25], ["Salary", 3000]]);
});

test("QUERY: what it can't read is #VALUE!, as a query that doesn't parse is", () => {
  for (const q of ["select D, sum(C) pivot B", "select E", "select D, C group by D", "select sum(", "where"]) assert.deepEqual(query(q), [["#VALUE!"]], q);
});

table("words among a column of numbers are as good as empty to where, order by and sums, as in Google Sheets", [["Who", "Amount"], ["Ann", 150], ["Bob", "n/a"], ["Cid", { v: "40" }], ["Dee", 50], ["Eve", null], ["Fay", 90]], [
  ['=QUERY(A1:B7,"select A where B > 100",0)', "Ann"],
  ['=QUERY(A1:B7,"select A, B where B is not null order by B desc limit 2",1)', [["Who", "Amount"], ["Ann", 150], ["Fay", 90]]],
  ['=QUERY(A1:B7,"select A, B order by B desc limit 3",1)', [["Who", "Amount"], ["Ann", 150], ["Fay", 90], ["Dee", 50]]],
  ['=QUERY(A1:B7,"select count(A) where B > 60",0)', [["count A"], [2]]],
  ['=QUERY(A1:B7,"select B where A = \'Bob\'",0)', "n/a"],
]);
table("a sum over a column of words is wrong, not 0", [["Who", "Amount"], ["Ann", { v: "150" }], ["Bob", { v: "40" }]], [['=QUERY(A1:B3,"select sum(B)",1)', "#VALUE!"]]);
