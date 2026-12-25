// A tab for each month: January's tab copied for February counts, draws and checks its own cells (a pivot table and a named
// range too), and a list emptied and filled anew with more rows than it had is counted to its last row, and says so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { listFor, planAdd } from "../viewer/sheet-add-rows.js";

const KINDS = ["Rent", "Food", "Fun"], list = (n, m = "01", x = 10) => Array.from({ length: n }, (_, i) => [`2026-${m}-${String(1 + i % 28).padStart(2, "0")}`, KINDS[i % 3], x + i]);
const sum = (l) => l.reduce((t, r) => t + r[2], 0);
function january(n = 9, table = true) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, end = n + 1;
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "January" }, { op: "sheet.add", id: "s5", name: "Overview" },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Day", "Kind", "Amount"], ...list(n)] },
    ...(table ? [{ op: "table.add", sheet: "s1", range: `A1:C${end}`, name: "Spending" }] : []),
    { op: "name.set", name: "Spent", ref: `January!C2:C${end}` }, { op: "name.set", name: "Twice", ref: `=SUM(January!C2:C${end})*2` }, { op: "name.set", name: "Elsewhere", ref: "Overview!A1:A2" },
    { op: "cells.set", sheet: "s1", at: "E1", values: [[`=SUM(C2:C${end})`], [`=SUM(January!C2:C${end})`], ["=SUM(Spent)"], ["=Twice"], ["=SUM(Elsewhere)"], [`=LET(Spent,3,Spent*2)`], ['=INDIRECT("January!C2")'], ["=constructor"]] },
    { op: "pivot.add", from: `January!A1:C${end}`, rows: ["Kind"], values: [{ field: "Amount", agg: "sum" }], at: "January!G1" },
    { op: "chart.add", sheet: "s1", type: "column", range: "January!G1:H4", at: "J1" },
    { op: "cf.add", sheet: "s1", range: `C2:C${end}`, rule: { kind: "formula", value: "=C2>January!$E$1/3", fill: "#fde2e2" } },
    { op: "cells.set", sheet: "s5", at: "A1", values: [[`=SUM(January!C2:C${end})`], [1]] }]);
  return m;
}
const copy = (m) => applySheetOps(m, [{ op: "sheet.duplicate", sheet: "s1", id: "s9", name: "February" }]);
const val = (m, sid, ...as) => { const e = createEngine(m); return as.map((a) => { const p = /^([A-Z]+)(\d+)$/.exec(a); return e.value(sid, Number(p[2]) - 1, p[1].charCodeAt(0) - 65); }); };

test("a copied tab counts its own cells: its pivot table, a named range, a rule and a chart that named its own tab", () => {
  const m = january(), before = structuredClone(m), { undo } = copy(m), F = m.sheets.s9;
  assert.match(F.cells.G1.f, /February!/); assert.doesNotMatch(F.cells.G1.f, /January/);
  assert.equal(F.cells.E2.f, "=SUM(February!C2:C10)");
  assert.equal(F.cells.E3.f, "=SUM($C$2:$C$10)");
  assert.equal(F.cells.E4.f, "=(SUM(February!C2:C10)*2)");
  assert.equal(F.cells.E5.f, "=SUM(Elsewhere)", "a name for cells of another tab stays");
  assert.equal(F.cells.E6.f, "=LET(Spent,3,Spent*2)", "a word a LET gives a value to is no name of the workbook");
  assert.equal(F.cells.E8.f, "=constructor", "a word that is no name stays");
  assert.equal(F.cf[0].rule.value, "=C2>February!$E$1/3");
  assert.doesNotMatch(F.charts[0].range, /January/);
  assert.deepEqual(m.sheets.s1, before.sheets.s1, "January is as it was"); assert.deepEqual(m.sheets.s5, before.sheets.s5); assert.deepEqual(m.book.names, before.book.names);
  applySheetOps(m, [{ op: "cells.set", sheet: "s9", at: "C2", values: [[1000]] }]);
  const jan = sum(list(9)), feb = jan - 10 + 1000;
  assert.deepEqual(val(m, "s9", "E1", "E2", "E3", "E4", "H5"), [feb, feb, feb, feb * 2, feb]);
  assert.deepEqual(val(m, "s1", "E1", "E2", "E3", "E4", "H5"), [jan, jan, jan, jan * 2, jan]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s9", at: "C2", values: [[10]] }, ...undo]);
  assert.deepEqual(m, before, "one Undo takes the copy away");
});

test("a table's name typed in the copy is the copy's own table", () => {
  const m = january(); copy(m);
  applySheetOps(m, [{ op: "cells.set", sheet: "s9", at: "L1", values: [["=SUM(Spending[Amount])"]] }, { op: "cells.set", sheet: "s5", at: "C1", values: [["=SUM(Spending[Amount])"]] }]);
  assert.equal(m.sheets.s9.cells.L1.f, "=SUM($C$2:$C$10)"); assert.equal(m.sheets.s5.cells.C1.f, "=SUM(January!$C$2:$C$10)");
});

for (const table of [true, false]) test(`February's list, longer than January's was, in the emptied copy is counted to its last row (${table ? "a table" : "no table"})`, () => {
  for (const names of [false, true]) {
    const m = january(9, table); copy(m);
    const feb = list(14, "02", 100), at = names ? "A1" : "A2", values = names ? [["Day", "Kind", "Amount"], ...feb] : feb;
    applySheetOps(m, [{ op: "cells.clear", sheet: "s9", range: names ? "A1:C10" : "A2:C10" }]);
    // as the page does it: written, and what could grow a step of its own
    const { results } = applySheetOps(m, [{ op: "cells.set", sheet: "s9", at, values, grow: false }]), only = structuredClone(m);
    assert.ok(results[0].grow, "what could grow is said");
    const g = applySheetOps(m, [{ op: "ranges.grow", sheet: "s9", ...results[0].grow }]), said = g.results[0].grew.map((x) => x.kind);
    assert.ok(said.includes("pivot") && said.includes("formula") && said.includes("table") === table, said.join());
    assert.deepEqual(val(m, "s9", "E1", "E2", "E3", "E4", "H5"), [sum(feb), sum(feb), sum(feb), sum(feb) * 2, sum(feb)]);
    if (table) assert.equal(m.sheets.s9.tables[0].range, "A1:C15");
    assert.deepEqual(val(m, "s1", "E1", "H5"), [sum(list(9)), sum(list(9))]); assert.deepEqual(m.sheets.s1, only.sheets.s1);
    applySheetOps(m, g.undo); assert.deepEqual(m, only, "one Undo of the growing");
  }
});

test("an agent's rows in an emptied list are counted too, and it is told; its sum of three rows written before the data stays", () => {
  const m = january(9, false); copy(m);
  applySheetOps(m, [{ op: "cells.clear", sheet: "s9", range: "A2:C10" }]);
  const feb = list(14, "02", 100), { results } = applySheetOps(m, [{ op: "cells.set", sheet: "s9", at: "A2", values: feb }]);
  assert.ok(results[0].grew.some((x) => x.kind === "pivot")); assert.deepEqual(val(m, "s9", "E1", "H5"), [sum(feb), sum(feb)]);
  const n = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(n, [{ op: "cells.set", at: "E1", values: [["First quarter", "=SUM(B2:B4)"]] }, { op: "cells.set", at: "A1", values: [["Month", "Sales"], ...Array.from({ length: 12 }, (_, i) => [`M${i + 1}`, i + 1])] }]);
  assert.equal(n.sheets.s1.cells.F1.f, "=SUM(B2:B4)");
});

test("fewer rows than before, rows that end where the sum does, and a list that is not empty: nothing grows by this", () => {
  for (const [n, clear] of [[5, true], [9, true]]) {
    const m = january(9, false); copy(m); if (clear) applySheetOps(m, [{ op: "cells.clear", sheet: "s9", range: "A2:C10" }]);
    const { results } = applySheetOps(m, [{ op: "cells.set", sheet: "s9", at: "A2", values: list(n, "02", 100), grow: false }]);
    if (results[0].grow) assert.equal(applySheetOps(m, [{ op: "ranges.grow", sheet: "s9", ...results[0].grow }]).results[0].grew.length, 0);
    assert.equal(m.sheets.s9.cells.E1.f, "=SUM(C2:C10)");
  }
});

// ---------- next month's file for the copied tab (viewer/sheet-add-rows.js)

const from = (m, rows, how) => { const e = createEngine(m), l = listFor(m, e, rows[0], how); return { l, p: l && planAdd(m, e, l, rows) }; };
const text = (rows) => rows.map((r) => r.map((x) => (x == null ? null : String(x))));

test("the file goes to the open tab's list, emptied or not, before January's; its columns are told by January's", () => {
  for (const table of [true, false]) {
    const m = january(9, table); copy(m);
    const feb = list(14, "02", 100), file = text([["Day", "Account", "Kind", "Value"], ...feb.map(([d, k, v], i) => [d, i % 2 ? "Joint" : "Own", i ? k : "food", v])]);
    assert.equal(from(m, file).l.sid, "s1"); assert.equal(from(m, file, { open: "s9" }).l.sid, "s9", "the open tab's list first");
    applySheetOps(m, [{ op: "cells.clear", sheet: "s9", range: "A2:C10" }]);
    assert.equal(from(m, file).l.sid, "s1", "an emptied list elsewhere is not looked for");
    const { l, p } = from(m, file, { open: "s9" });
    assert.equal(l.sid, "s9"); assert.deepEqual(l.rows, []); assert.deepEqual(l.names, ["Day", "Kind", "Amount"]);
    assert.equal(p.kin, "January"); assert.equal(p.add, 14); assert.equal(p.there, 0);
    assert.deepEqual(p.cols.map((x) => [x.name, x.how]), [["Day", "same"], ["Account", "new"], ["Kind", "same"], ["Value", "like"]]);
    const was = structuredClone(m), { undo } = applySheetOps(m, p.ops), S = m.sheets.s9;
    assert.deepEqual([S.cells.A1.v, S.cells.B1.v, S.cells.C1.v, S.cells.D1.v], ["Day", "Kind", "Amount", "Account"]); assert.equal(S.cells.B2.v, "Food", "written as January has it");
    const e = createEngine(m), v = (r, c, sid = "s9") => e.value(sid, r, c);
    // (the new column took D; what stood at E1 and G1 is where it was, or one further where there was no room)
    const at = Object.entries(S.cells).filter(([, c]) => c.f && /^=SUM\(\$?C\$?2:\$?C\$?15\)$/.test(c.f)); assert.ok(at.length >= 2, JSON.stringify(Object.values(S.cells).filter((c) => c.f)));
    for (const [a] of at) { const q = /^([A-Z]+)(\d+)$/.exec(a); assert.equal(v(Number(q[2]) - 1, q[1].charCodeAt(0) - 65), sum(feb)); }
    assert.equal(v(0, 4, "s1"), sum(list(9)), "January's sum");
    applySheetOps(m, undo); assert.deepEqual(m, was, "one Undo");
  }
});

test("a tab with one of the file's names in two is no list of it because it is open", () => {
  const m = january();
  applySheetOps(m, [{ op: "cells.set", sheet: "s5", at: "D1", values: [["Kind", "Amount"], ["Rent", 5]] }]);
  assert.equal(from(m, text([["Day", "Kind", "Amount", "Paid"], ["2026-02-01", "Rent", 9, "yes"]]), { open: "s5" }).l.sid, "s1");
});

test("rows of the new file that are on last month's tab already stay out, unless they are wanted here too", () => {
  const m = january(9), jan = list(9); copy(m);
  applySheetOps(m, [{ op: "cells.clear", sheet: "s9", range: "A2:C10" }]);
  const feb = list(5, "02", 100), file = text([["Day", "Kind", "Amount"], ...jan.slice(6).map((r, i) => (i ? r : [r[0], "FUN" === r[1].toUpperCase() ? "fun" : r[1].toLowerCase(), r[2]])), ...feb]);
  const { p } = from(m, file, { open: "s9" });
  assert.deepEqual([p.add, p.twice, p.there, p.kin], [5, 3, 0, "January"]);
  const w = structuredClone(m); applySheetOps(w, p.ops); assert.equal(val(w, "s9", "E1")[0], sum(feb)); assert.equal(val(w, "s1", "E1")[0], sum(jan));
  const e = createEngine(m), l = listFor(m, e, file[0], { open: "s9" }), q = planAdd(m, e, l, file, { both: true }); assert.deepEqual([q.add, q.twice], [8, 3]);
  applySheetOps(m, q.ops); assert.equal(val(m, "s9", "E1")[0], sum(feb) + sum(jan.slice(6)));
});

test("a list without days, the same members and fees every month, comes in whole", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, rows = [["Member", "Kind", "Fee"], ["Ada", "Full", 40], ["Ben", "Half", 20], ["Cleo", "Full", 40]];
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }, { op: "sheet.duplicate", sheet: "s1", id: "s9", name: "February" }, { op: "cells.clear", sheet: "s9", range: "A2:C4" }]);
  const { p } = from(m, text(rows), { open: "s9" }); assert.deepEqual([p.add, p.twice], [3, 0]);
});
