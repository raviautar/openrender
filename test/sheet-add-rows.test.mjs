// Next month's export for a list that is there (viewer/sheet-add-rows.js): each column under its own name, no row twice, the
// totals over all of it, one step to take back. Made-up lists; each figure is worked out here from the records themselves.
import test from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { listFor, namesRow, planAdd } from "../viewer/sheet-add-rows.js";
import { readColumns } from "../viewer/sheet-read.js";

const JAN = [["O-1", "2026-01-05", "Ada Brook", "Mug", 2, 24], ["O-2", "2026-01-09", "Ben Castell", "Vase", 1, 80], ["O-3", "2026-01-20", "Ada Brook", "Bowl", 3, 135], ["O-4", "2026-01-28", "Cleo Dorn", "Mug", 1, 12]];
const NAMES = ["Order", "Date", "Customer", "Product", "Qty", "Total"];
const made = (rows, names = NAMES, more = []) => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: readColumns([names, ...rows].map((r) => r.map((x) => (x == null ? null : String(x)))), "en-US").rows, file: true }, ...more]);
  return m;
};
const add = (m, rows, how) => { const e = createEngine(m), given = rows.map((r) => r.map((x) => (x == null ? null : String(x)))), list = listFor(m, e, given[0]); return list && planAdd(m, e, list, given, how); };
const v = (m, a) => m.sheets.s1.cells[a]?.v, value = (m, r, c) => createEngine(m).value("s1", r, c);
const FEB = [["Order", "Date", "Customer name", "Product", "Qty", "Discount", "Total"], ["O-3", "2026-01-20", "Ada Brook", "Bowl", 3, null, 135], ["O-4", "2026-01-28", "Cleo Dorn", "Mug", 1, null, 12], ["O-5", "2026-02-02", "Ada Brooke", "Mug", 1, 5, 7], ["O-6", "2026-02-11", "ben castell", "Vase", 2, 0, 160]];

test("a new column in the middle, a renamed one and two rows that were there: each value under its own name, the two once, the sums over all", () => {
  const m = made(JAN, NAMES, [{ op: "cells.set", at: "H1", values: [["=SUM(F2:F5)", "=COUNTA(A2:A5)"]] }, { op: "cells.set", at: "G1", values: [["My remark"], ["ask her"]] }, { op: "cf.add", range: "F2:F5", rule: { kind: "gt", value: 100, fill: "#fde2e2" } }]);
  const was = JSON.stringify(m), p = add(m, FEB);
  assert.deepEqual([p.add, p.there, p.differ.length], [2, 2, 0]);
  assert.deepEqual(p.cols.map((c) => [c.name, c.how]).filter(([, h]) => h !== "same"), [["Customer name", "like"], ["Discount", "new"]]);
  assert.deepEqual(p.spelled, [{ c: 2, name: "Customer", from: "Ada Brooke", to: "Ada Brook", n: 1, sure: false }, { c: 2, name: "Customer", from: "ben castell", to: "Ben Castell", n: 1, sure: true }]);
  const u = applySheetOps(m, p.ops);
  assert.deepEqual(["A6", "C6", "E6", "F6", "G6", "H1", "H6"].map((a) => v(m, a)), ["O-5", "Ada Brooke", 1, 7, undefined, "Discount", 5]);
  assert.deepEqual([v(m, "C7"), v(m, "F7")], ["Ben Castell", 160]);
  assert.deepEqual([value(m, 0, 8), value(m, 0, 9)], [24 + 80 + 135 + 12 + 7 + 160, 6]);
  assert.equal(m.sheets.s1.cf[0].range, "F2:F7");
  assert.equal(v(m, "G2"), "ask her");
  applySheetOps(m, u.undo);
  assert.equal(JSON.stringify(m), was, "one step back is all of it back");
});

test("the names beside the new column are words of the sheet: a total to the right keeps its place", () => {
  const m = made(JAN, NAMES, [{ op: "cells.set", at: "H1", values: [["=SUM(F2:F5)"]] }]), p = add(m, FEB);
  applySheetOps(m, p.ops);
  assert.equal(v(m, "G1"), "Discount");
  assert.deepEqual([v(m, "G6"), v(m, "G7"), value(m, 0, 7)], [5, 0, 418]);
});

test("month three knows month two's columns, a renamed amount at the end finds its own, and a name taken as another's is written so when said", () => {
  const m = made(JAN), one = add(m, FEB, { same: { "2:Ada Brooke": true } });
  applySheetOps(m, one.ops);
  assert.equal(v(m, "C6"), "Ada Brook");
  const mar = [["Order", "Date", "Customer name", "Product", "Qty", "Discount", "Amount"], ["O-6", "2026-02-11", "Ben Castell", "Vase", 2, 0, 160], ["O-7", "2026-03-01", "Cleo Dorn", "Bowl", 1, 0, 45]], p = add(m, mar);
  assert.deepEqual([p.add, p.there], [1, 1]);
  assert.deepEqual(p.cols.filter((c) => c.how !== "same").map((c) => [c.name, c.to]), [["Customer name", 2], ["Amount", 5]]);
  applySheetOps(m, p.ops);
  assert.deepEqual([v(m, "A8"), v(m, "F8"), v(m, "G8")], ["O-7", 45, 0]);
});

test("a figure he put right stays his and is said; taken over only when asked", () => {
  const m = made(JAN); applySheetOps(m, [{ op: "cells.set", at: "F4", values: [[90]] }]);
  let p = add(m, FEB);
  assert.deepEqual([p.add, p.there, p.differ], [2, 2, [{ r: 3, key: "O-3", cells: [{ c: 5, name: "Total", was: "90", now: "135", v: 135, fmt: undefined }] }]].map((x) => x));
  applySheetOps(m, p.ops); assert.equal(v(m, "F4"), 90);
  const n = made(JAN); applySheetOps(n, [{ op: "cells.set", at: "F4", values: [[90]] }]);
  p = add(n, FEB, { take: true }); applySheetOps(n, p.ops); assert.equal(v(n, "F4"), 135);
});

test("a list without numbers of its own: two coffees on one day are two, one there already is one, and one he put right is known by its day", () => {
  const names = ["Date", "What", "Kind", "Amount"], jan = [["2026-01-30", "Café", "Eating out", -3.2], ["2026-01-30", "Café", "Eating out", -3.2], ["2026-01-31", "Market", "Groceries", -41.5], ["2026-01-31", "Train", "Transport", -12]];
  const m = made(jan, names), file = [names, ...jan, ["2026-01-31", "Café", "Eating out", -4], ["2026-02-01", "Café", "Eating out", -3.2], ["2026-02-01", "Café", "Eating out", -3.2]];
  assert.deepEqual([add(m, file).add, add(m, file).there], [3, 4]);
  applySheetOps(m, [{ op: "cells.set", at: "D4", values: [[-40]] }]);
  const p = add(m, file);
  assert.deepEqual([p.add, p.there, p.differ.map((x) => [x.r, x.cells[0].was, x.cells[0].now])], [3, 4, [[3, "-40", "-41.5"]]]);
});

test("a member's number stands in every month: next month's row isn't this month's, changed", () => {
  const names = ["Member", "Name", "Month", "Fee"], of = (m) => Array.from({ length: 6 }, (_, i) => [100 + i, `Name ${i}`, `2026-0${m}-01`, 25 + i]), m = made(of(1), names), p = add(m, [names, ...of(2)]);
  assert.deepEqual([p.add, p.there, p.differ.length, p.spelled.length], [6, 0, 0, 0]);
});

test("a total under the list stays under it and counts the new rows; the file's own total and empty rows stay out", () => {
  const m = made(JAN, NAMES, [{ op: "cells.set", at: "A6", values: [["Total", null, null, null, "=SUM(E2:E5)", "=SUM(F2:F5)"]] }, { op: "cells.set", at: "A8", values: [["Without VAT"]] }]);
  const p = add(m, [NAMES, ["O-5", "2026-02-02", "Ada Brook", "Mug", 1, 12], [null, null, null, null, null, null], ["O-6", "2026-02-03", "Ada Brook", "Mug", 2, 24], ["Total", null, null, null, 3, 36]]);
  assert.deepEqual([p.add, p.totals, p.blank], [2, 1, 1]);
  applySheetOps(m, p.ops);
  assert.deepEqual([v(m, "A6"), v(m, "A7"), v(m, "A8"), v(m, "A10")], ["O-5", "O-6", "Total", "Without VAT"]);
  assert.deepEqual([value(m, 7, 4), value(m, 7, 5)], [10, 287]);
});

test("a column the list works out itself takes its formula, not the file's figure", () => {
  const names = ["Date", "Person", "Hours", "Rate", "Amount"], m = made([["2026-01-05", "Ana", 2, 80, null], ["2026-01-06", "Bo", 3, 95, null], ["2026-01-07", "Ana", 4, 80, null]], names, [{ op: "cells.set", at: "E2", values: [["=C2*D2"], ["=C3*D3"], ["=C4*D4"]] }]);
  const p = add(m, [names, ["2026-01-07", "Ana", 4, 80, 320], ["2026-02-01", "Bo", 1, 95, 1]]);
  assert.deepEqual([p.add, p.there, p.cols.at(-1).how], [1, 1, "sum"]);
  applySheetOps(m, p.ops);
  assert.equal(m.sheets.s1.cells.E5.f, "=C5*D5");
});

test("a table takes in the rows and the new column; no list with those names, no plan", () => {
  const m = made(JAN, NAMES, [{ op: "table.add", range: "A1:F5", name: "Orders" }]);
  applySheetOps(m, add(m, FEB).ops);
  assert.equal(m.sheets.s1.tables[0].range, "A1:G7");
  assert.equal(add(m, [["Shop", "Rent"], ["North", 5]]), null);
  assert.equal(namesRow(["Shop", 5]), false);
  assert.equal(namesRow(["Shop", "shop"]), false);
});

test("rows of a list with other rows beside it, and 20,000 rows at once, in a moment", () => {
  const names = ["Order", "Date", "Customer", "Total"], row = (i) => [`O-${i}`, `2026-01-${String(1 + (i % 28)).padStart(2, "0")}`, `Shop ${i % 50}`, i % 90], m = made(Array.from({ length: 20000 }, (_, i) => row(i)), names, [{ op: "cells.set", at: "G1", values: [["=SUM(D2:D20001)"]] }]);
  const t = performance.now(), p = add(m, [names, ...Array.from({ length: 6000 }, (_, i) => row(19000 + i))]);
  assert.deepEqual([p.add, p.there], [5000, 1000]);
  applySheetOps(m, p.ops);
  assert.ok(performance.now() - t < 6000, `${Math.round(performance.now() - t)} ms`);
  assert.equal(value(m, 0, 6), Array.from({ length: 25000 }, (_, i) => i % 90).reduce((a, b) => a + b, 0));
});

test("a slip in one of many: asked though the new rows hold the right name too, and a row is never taken for another's", () => {
  const names = ["Date", "Person", "Task", "Hours"], m = made([["2026-01-05", "Ana Ruiz", "Plans", 2], ["2026-01-06", "Ana Ruiz", "Site", 3], ["2026-01-07", "Bo Lind", "Site", 4]], names);
  const p = add(m, [names, ["2026-01-07", "Bo Lind", "Site", 4], ["2026-01-06", "Anna Ruiz", "Site", 3], ["2026-02-02", "Ana Ruiz", "Site", 1], ["2026-02-03", "Ana Ruiz", "Plans", 6]]);
  assert.deepEqual([p.add, p.there], [3, 1]);
  assert.deepEqual(p.spelled, [{ c: 1, name: "Person", from: "Anna Ruiz", to: "Ana Ruiz", n: 1, sure: false }]);
  // with most of those days' rows there, the row is there too and reads otherwise: said once, with that row
  const q = add(m, [names, ["2026-01-05", "Ana Ruiz", "Plans", 2], ["2026-01-06", "Anna Ruiz", "Site", 3], ["2026-01-07", "Bo Lind", "Site", 4], ["2026-02-02", "Ana Ruiz", "Site", 1], ["2026-02-03", "Ana Ruiz", "Plans", 6]]);
  assert.deepEqual([q.add, q.there, q.differ.map((x) => x.cells.map((y) => [y.was, y.now])), q.spelled], [2, 3, [[["Ana Ruiz", "Anna Ruiz"]]], []]);
  // as often as the other: two people
  assert.deepEqual(add(m, [names, ["2026-02-01", "Anna Ruiz", "Site", 3], ["2026-02-02", "Anna Ruiz", "Site", 1], ["2026-02-03", "Ana Ruiz", "Plans", 6]]).spelled, []);
});

test("an export of everything so far: an order that is gone from it is named, and stays; the rows of the first and the last day aren't", () => {
  const day = (i) => `2026-01-${String(2 + i).padStart(2, "0")}`, rows = Array.from({ length: 12 }, (_, i) => [`O-${i}`, day(i), "Ada Brook", 10 + i]), names = ["Order", "Date", "Customer", "Total"], m = made(rows, names);
  const all = [names, ...rows.filter((_, i) => i !== 4 && i !== 0), ["O-20", "2026-02-03", "Ada Brook", 5]];
  assert.deepEqual([add(m, all).dropped, add(m, all).add], [[{ r: 5, key: "O-4" }], 1]);
  // the last week only, or another list of the same days: nothing is missing
  assert.deepEqual(add(m, [names, ...rows.slice(9), ["O-20", "2026-02-03", "Ada Brook", 5]]).dropped, []);
  assert.deepEqual(add(m, [names, ["O-30", day(1), "Bo Lind", 5], ["O-31", day(9), "Bo Lind", 5], ["O-32", day(11), "Bo Lind", 5]]).dropped, []);
  // without numbers of their own: named by what stands in them
  const un = (l) => l.map((r) => r.slice(1)), k = made(un(rows), names.slice(1));
  assert.deepEqual(add(k, un(all)).dropped, [{ r: 5, key: "2026-01-06, Ada Brook, 14" }]);
});

test("a list whose columns are years or months as dates: a block pasted with those names on top is told by them, and its names are no figures", () => {
  const sheet = (names, fmt) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [names, ["Rent", 100, 110], ["Gas", 20, 21], ["Total", "=SUM(B2:B3)", "=SUM(C2:C3)"]] }, ...(fmt ? [{ op: "cells.format", range: "B1:C1", fmt }] : [])]); return m; };
  const day = (v) => ({ v, fmt: "mmm yy" });
  for (const [m, head] of [[sheet(["Post", 2025, 2026]), ["Post", "2025", "2026"]], [sheet(["Post", 2025, 2026]), ["Post", "2026", "2025"]], [sheet(["Post", "2026-01-01", "2026-02-01"], "mmm yy"), ["Post", "Jan 26", "Feb 26"]], [sheet(["Post", "2026-01-01", "2026-02-01"], "mmm yy"), ["Post", day(46023), day(46054)]]]) {
    const back = head[1] === "2026", e = createEngine(m), given = [head, ["Gas", ...(back ? ["21", "20"] : ["20", "21"])], ["Water", ...(back ? ["8", "7"] : ["7", "8"])]];
    assert.ok(namesRow(head, true)); const list = listFor(m, e, head); assert.ok(list, String(head)); assert.equal(list.names.length, 3);
    const p = planAdd(m, e, list, given); assert.deepEqual([p.add, p.there], [1, 1], "Gas is there"); applySheetOps(m, p.ops);
    assert.deepEqual(["A4", "B4", "C4", "B5", "C5"].map((a) => m.sheets.s1.cells[a].v ?? m.sheets.s1.cells[a].f), ["Water", 7, 8, "=SUM(B2:B4)", "=SUM(C2:C4)"]);
  }
  // a first row of prices is a row, when no list has such names
  const m = sheet(["Post", "Jan", "Feb"]); assert.equal(namesRow(["Rent", "2000", "1950"]), false); assert.equal(listFor(m, createEngine(m), ["Rent", "2000", "1950"]), null); assert.equal(namesRow(["2025", "2026"], true), false);
});
