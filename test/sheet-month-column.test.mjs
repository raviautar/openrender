// A month more as a column: one put in before each row's total (a person's Insert column) is counted by it, and by what else
// reads the months up to there; the total under the months goes on under it; one Undo takes all of it back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, shiftSteps } from "../viewer/sheet-ops.js";
import { startServer } from "./helpers.mjs";
import { createEngine } from "../viewer/sheet-engine.js";

const KINDS = ["Rent", "Food", "Fun", "Gas"];
function budget(more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "Budget" }, { op: "sheet.add", id: "s2", name: "Overview" },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Category", "Jan", "Feb", "Total", "Average"], ...KINDS.map((k, i) => [k, 100 + i, 200 + i, `=SUM(B${i + 2}:C${i + 2})`, `=AVERAGE(B${i + 2}:C${i + 2})`]), ["Total", "=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(D2:D5)", null]] },
    { op: "cells.format", sheet: "s1", range: "A1:E1", style: { b: true } }, { op: "cells.format", sheet: "s1", range: "B2:C6", fmt: "#,##0.00" },
    { op: "chart.add", sheet: "s1", type: "column", range: "A1:C5", at: "H1" }, { op: "cf.add", sheet: "s1", range: "B2:C5", rule: { kind: "gt", value: 150, fill: "#fde2e2" } },
    { op: "name.set", name: "Months", ref: "Budget!B2:C5" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUM(Budget!B2:C5)", "=SUM(Months)", "=SUM(Budget!B2:B5)", "=MAX(Budget!A1:C1)"]] }, ...more]);
  return m;
}
const f = (m, ...as) => as.map((a) => m.sheets.s1.cells[a]?.f);
const val = (m, sid, r, c) => createEngine(m).value(sid, r, c);

test("a column put in before the totals is counted, in the chart, the colours, a name and another tab too", () => {
  const m = budget(), was = structuredClone(m), { undo, results: [r] } = applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "D", count: 1, widen: true }]);
  assert.deepEqual(f(m, "E2", "F5", "E6", "B6", "C6", "D6"), ["=SUM(B2:D2)", "=AVERAGE(B5:D5)", "=SUM(E2:E5)", "=SUM(B2:B5)", "=SUM(C2:C5)", undefined]);
  assert.equal(m.sheets.s1.charts[0].range, "A1:D5"); assert.equal(m.sheets.s1.cf[0].range, "B2:D5"); assert.equal(m.book.names.Months, "Budget!$B$2:$D$5");
  assert.deepEqual([m.sheets.s2.cells.A1.f, m.sheets.s2.cells.C1.f], ["=SUM(Budget!B2:D5)", "=SUM(Budget!B2:B5)"]);
  assert.deepEqual(r.cols, [3]); assert.deepEqual(r.filled, []); assert.ok(r.grew.some((x) => x.kind === "chart") && r.grew.some((x) => x.sheet === "Overview"));
  const typed = applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "D1", values: [["Mar"], [10], [20], [30], [40]] }]);
  assert.deepEqual(typed.results[0].filled, ["D6"]); assert.deepEqual(f(m, "D6"), ["=SUM(D2:D5)"]);
  assert.equal(m.sheets.s1.cells.D2.fmt, "#,##0.00"); assert.deepEqual(m.sheets.s1.cells.D1.s, { b: true });
  assert.equal(val(m, "s1", 5, 3), 100); assert.equal(val(m, "s1", 5, 4), 406 + 806 + 100); assert.equal(val(m, "s2", 0, 0), 1312); assert.equal(val(m, "s2", 0, 1), 1312);
  assert.throws(() => applySheetOps(structuredClone(m), undo), /there is something in the added columns now/);
  applySheetOps(m, typed.undo); applySheetOps(m, undo); assert.deepEqual(m, was);
});

test("a total written with plus signs takes the new month in too", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Category", "Jan", "Feb", "Total", "Change"], ["Rent", 900, 910, "=B2+C2", "=C2-B2"], ["Food", 300, 280, "=B3+C3", "=C3-B3"], ["Total", "=B2+B3", "=C2+C3", "=B4+C4", null]] }, { op: "chart.add", type: "column", range: "A1:C3", at: "H1" }]);
  const was = structuredClone(m), { undo } = applySheetOps(m, [{ op: "cols.insert", at: "D", widen: true }, { op: "cells.set", at: "D2", values: [[5]] }]);
  assert.deepEqual(f(m, "D4", "E2", "E3", "E4", "F2"), ["=D2+D3", "=B2+C2+D2", "=B3+C3+D3", "=B4+C4+D4", "=C2-B2"]); assert.equal(m.sheets.s1.charts[0].range, "A1:D3");
  applySheetOps(m, undo); assert.deepEqual(m, was);
  // cells that are no run up to there: as they are
  for (const g of ["=A2+C2", "=B2+C2+1", "=B2+C3", "=C2+B2", "=B2-C2"]) { const n = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(n, [{ op: "cells.set", at: "A2", values: [[1, 2, 3, g]] }]); applySheetOps(n, [{ op: "cols.insert", at: "D", widen: true }]); assert.equal(n.sheets.s1.cells.E2.f, g); }
});

test("two at once, and again next month", () => {
  const m = budget();
  applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "D", count: 2, widen: true }, { op: "cells.set", sheet: "s1", at: "D2", values: [[1, 2]] }]);
  assert.deepEqual(f(m, "F2", "D6", "E6"), ["=SUM(B2:E2)", "=SUM(D2:D5)", "=SUM(E2:E5)"]);
  applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "F", count: 1, widen: true }, { op: "cells.set", sheet: "s1", at: "F3", values: [[3]] }]);
  assert.deepEqual(f(m, "G2", "F6"), ["=SUM(B2:F2)", "=SUM(F2:F5)"]);
});

test("an empty month changes no figure: its total comes with its first number, and one cleared stays away", () => {
  const m = budget([{ op: "cells.set", sheet: "s1", at: "E6", values: [["=AVERAGE(B6:C6)"]] }]), avg = () => val(m, "s1", 5, 5), was = val(m, "s1", 5, 4);
  applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "D", widen: true }, { op: "cells.set", sheet: "s1", at: "D1", values: [["Mar"]] }]);
  assert.equal(m.sheets.s1.cells.F6.f, "=AVERAGE(B6:D6)"); assert.equal(avg(), was, "not a third less, for a month with nothing in it"); assert.equal(m.sheets.s1.cells.D6?.f, undefined);
  const one = applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "D3", values: [[9]] }]); assert.deepEqual(one.results[0].filled, ["D6"]);
  applySheetOps(m, one.undo); assert.equal(m.sheets.s1.cells.D6?.f, undefined); applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "D3", values: [[9]] }, { op: "cells.clear", sheet: "s1", range: "D6" }]);
  for (const at of ["D3", "D4"]) { applySheetOps(m, [{ op: "cells.set", sheet: "s1", at, values: [[7]] }]); assert.equal(m.sheets.s1.cells.D6?.f, undefined, at); }
  // copied there instead of typed
  const k = budget([{ op: "cols.insert", sheet: "s1", at: "D", widen: true }, { op: "cells.copy", sheet: "s1", from: "C2:C5", to: "D2" }]); assert.deepEqual(f(k, "D6"), ["=SUM(D2:D5)"]);
  // a number in a column no total to the right counts
  const n = budget(); applySheetOps(n, [{ op: "cells.set", sheet: "s1", at: "F2", values: [[7]] }]); assert.equal(n.sheets.s1.cells.F6, undefined);
});

test("no column of the months: one before the first, after the total, in between, or beside a sum of other columns", () => {
  for (const at of ["B", "E", "F"]) { const m = budget(), n = structuredClone(m); applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at, widen: true }]); applySheetOps(n, [{ op: "cols.insert", sheet: "s1", at }]); assert.deepEqual(m, n, at); }
  const m = budget(); applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "C", widen: true }]); assert.deepEqual(f(m, "E2"), ["=SUM(B2:D2)"], "in between it is counted by itself");
  const n = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(n, [{ op: "cells.set", at: "A1", values: [["Item", "Qty", "Price", "Sum", "So far"], ["Mug", 2, 5, "=B2*C2", "=SUM($D$2:D2)"], ["Bowl", 1, 9, "=B3*C3", "=SUM($D$2:D3)"]] }]);
  const was = structuredClone(n); applySheetOps(n, [{ op: "cols.insert", at: "D", widen: true }]);
  assert.deepEqual([n.sheets.s1.cells.E2.f, n.sheets.s1.cells.F3.f], ["=B2*C2", "=SUM($E$2:E3)"]); assert.ok(was);
  applySheetOps(n, [{ op: "cols.insert", at: "F", widen: true }]); assert.equal(n.sheets.s1.cells.G3.f, "=SUM($E$2:E3)", "a running sum of one column");
});

test("an agent's column, or one put in by an older page, moves things as before", () => {
  const m = budget(); applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "D" }]);
  assert.deepEqual(f(m, "E2", "D6"), ["=SUM(B2:C2)", undefined]);
});

// ---------- typed beside the last month, with no total to its right (the page's table.update with grow)
function beside(names = ["Jan", "Feb"]) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, W = names.length, last = String.fromCharCode(65 + W);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Category", ...names], ...KINDS.map((k, i) => [k, ...names.map((_, j) => 100 * (j + 1) + i)]), ["Total", ...names.map((_, j) => `=SUM(${String.fromCharCode(66 + j)}2:${String.fromCharCode(66 + j)}5)`)]] },
    { op: "table.add", range: `A1:${last}5` }, { op: "chart.add", type: "column", range: `A1:${last}5`, at: "H1" }, { op: "cf.add", range: `B2:${last}5`, rule: { kind: "gt", value: 150, fill: "#fde2e2" } }]);
  return { m, next: String.fromCharCode(66 + W) };
}
const typed = ({ m, next }, name) => applySheetOps(m, [{ op: "cells.set", at: `${next}1`, values: [[name]] }, { op: "table.update", table: m.sheets.s1.tables[0].id, grow: true, range: `A1:${next}5` }]);

test("the next month's name typed beside the last one: the chart, the colours and the totals go on with it", () => {
  for (const [names, name] of [[["Jan", "Feb"], "Mar"], [["January", "February"], "march"], [["Week 1", "Week 2"], "Week 3"], [["Jan"], "Feb"], [[2025, 2026], 2027], [["2026-01-01", "2026-02-01"], "2026-03-01"], [["Q1", "Q2", "Q3"], "Q4"]]) {
    const b = beside(names), was = structuredClone(b.m), { results, undo } = typed(b, name), S = b.m.sheets.s1;
    assert.equal(S.charts[0].range, `A1:${b.next}5`, String(name)); if (names.length > 1) assert.equal(S.cf[0].range, `B2:${b.next}5`); assert.equal(S.tables[0].range, `A1:${b.next}5`);
    assert.equal(S.cells[`${b.next}6`].f, `=SUM(${b.next}2:${b.next}5)`); assert.deepEqual(results[1].filled, [`${b.next}6`]); assert.ok(results[1].cols && results[1].grew.some((x) => x.kind === "chart"));
    applySheetOps(b.m, undo); assert.deepEqual(b.m, was, "one Undo");
  }
});

test("a column of remarks, or one of another kind, joins the table and no more", () => {
  for (const [names, name] of [[["Jan", "Feb"], "Remark"], [["Jan", "Feb"], "Total"], [["Jan", "Feb"], "Feb"], [["Qty", "Price"], "Sum"], [["Jan", "Feb"], "Apr"]]) {
    const b = beside(names); typed(b, name); const S = b.m.sheets.s1;
    assert.equal(S.tables[0].range, "A1:D5"); assert.equal(S.charts[0].range, "A1:C5", String(name)); assert.equal(S.cells.D6, undefined);
  }
});

// ---------- the column put in by one window while another, that hadn't heard of it, writes

// (page: what the other window has; it sends ops made on it, and takes back what it did)
async function late(work) {
  const S = await startServer({ watch: false, browser: null });
  try {
    const app = S.app, id = app.store.create({ type: "sheet", title: "Late" }).id;
    const start = budget(); app.sheets.ops(id, [{ op: "sheet.rename", sheet: "s1", name: "Budget" }, { op: "sheet.add", id: "s2", name: "Overview" }, ...["s1", "s2"].map((sheet) => ({ op: "cells.put", sheet, cells: start.sheets[sheet].cells }))]);
    const r0 = app.sheets.read(id), on = (by) => ({ seq: r0.seq, run: r0.run, by: [by], sums: 1 }), page = structuredClone({ book: r0.book, sheets: r0.sheets });
    app.sheets.ops(id, [{ op: "cols.insert", sheet: "s1", at: "D", count: 1, widen: true }], { client: "page2", batch: "c1", on: on("page2") });
    let n = 0;
    const send = (ops) => { app.sheets.ops(id, ops, { client: "page", batch: `b${++n}`, on: on("page") }); return applySheetOps(page, ops).undo; };
    await work({ send, live: () => app.sheets.live(id).model });
  } finally { await S.stop(); }
}
test("a sum, a chart and a sum on another tab typed over the months meanwhile count the new month too; one over other rows doesn't", () => late(({ send, live }) => {
  send([{ op: "cells.set", sheet: "s1", at: "F2", values: [["=MAX(B2:C2)"]] }, { op: "cells.set", sheet: "s1", at: "F3", values: [["=B3+C3"]] }, { op: "cells.set", sheet: "s1", at: "F4", values: [["=SUM(C4:C4)"]] },
    { op: "cells.set", sheet: "s1", at: "A20", values: [["Paid", 1, 2, "=SUM(B20:C20)"]] }, { op: "chart.add", sheet: "s1", id: "late", type: "column", range: "A1:C5", at: "H1" }, { op: "cf.add", sheet: "s1", range: "B2:C5", rule: { kind: "gt", value: 150, fill: "#fde2e2" } },
    { op: "cells.set", sheet: "s2", at: "A3", values: [["=SUM(Budget!B2:C5)"]] }]);
  const m = live(), s = m.sheets.s1;
  assert.equal(s.cells.E2.f, "=SUM(B2:D2)");
  assert.deepEqual([s.cells.G2.f, s.cells.G3.f, s.cells.G4.f], ["=MAX(B2:D2)", "=B3+C3", "=SUM(C4:C4)"]);
  assert.equal(s.cells.E20.f, "=SUM(B20:C20)", "the Paid line is no line of the table");
  assert.equal(s.charts.find((c) => c.id === "late").range, "A1:D5"); assert.equal(s.cf[0].range, "B2:D5");
  assert.equal(m.sheets.s2.cells.A3.f, "=SUM(Budget!B2:D5)");
}));
test("typed under rows of its own put in first: the rows the new month is counted over move along", () => late(({ send, live }) => {
  send([{ op: "rows.insert", sheet: "s1", at: 1, count: 3 }, { op: "cells.set", sheet: "s1", at: "F9", values: [["=MAX(B9:C9)"]] }, { op: "cells.set", sheet: "s1", at: "F1", values: [["=MAX(B1:C1)"]] }]);
  const c = live().sheets.s1.cells;
  assert.deepEqual([c.E9.f, c.G9.f, c.G1.f], ["=SUM(E5:E8)", "=MAX(B9:D9)", "=MAX(B1:C1)"]);
}));
test("a formula cleared meanwhile and brought back by Undo counts the new month", () => late(({ send, live }) => {
  const undo = send([{ op: "cells.clear", sheet: "s1", range: "E3" }]);
  assert.equal(live().sheets.s1.cells.F3?.f, undefined);
  send(undo);
  assert.equal(live().sheets.s1.cells.F3.f, "=AVERAGE(B3:D3)");
}));
test("and an Undo waiting in the window that hears of the column", () => {
  const m = budget(), { undo } = applySheetOps(m, [{ op: "cells.clear", sheet: "s1", range: "E3" }]), steps = [{ undo }];
  const { changed } = applySheetOps(m, [{ op: "cols.insert", sheet: "s1", at: "D", count: 1, widen: true }]);
  assert.deepEqual(changed.shifts[0].grew, [0, 5]);
  shiftSteps(m, steps, changed.shifts[0]);
  applySheetOps(m, steps[0].undo); assert.equal(m.sheets.s1.cells.F3.f, "=AVERAGE(B3:D3)");
});

test("a row put in over a total written with plus signs is counted, and one in between, each in its place", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Cost", "Paid"], ["Rent", 900], ["Food", 300], ["Gas", 60], ["Total", "=B2+B3+B4"], ["Twice", "=B4+B4"]] }]);
  const was = structuredClone(m), { undo, results: [r] } = applySheetOps(m, [{ op: "rows.insert", at: 5, count: 1, widen: true }, { op: "cells.set", at: "A5", values: [["Water", 40]] }]);
  assert.deepEqual(r.rows, [4], "the row that counts, for the line that says so"); assert.deepEqual(f(m, "B6", "B7"), ["=B2+B3+B4+B5", "=B4+B4"]); assert.equal(val(m, "s1", 5, 1), 1300);
  applySheetOps(m, undo); assert.deepEqual(m, was);
  applySheetOps(m, [{ op: "rows.insert", at: 3, count: 1, widen: true }]); assert.deepEqual(f(m, "B6", "B7"), ["=B2+B3+B4+B5", "=B5+B5"]);
  // another two over the first, one with its total a row lower down, one under the total
  const n = structuredClone(was); applySheetOps(n, [{ op: "rows.insert", at: 2, count: 2, widen: true }]); assert.deepEqual(f(n, "B7"), ["=B4+B5+B6"]);
  applySheetOps(n, [{ op: "rows.insert", at: 8, count: 1, widen: true }]); assert.deepEqual(f(n, "B7", "B9"), ["=B4+B5+B6", "=B6+B6"]);
  const c = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(c, [{ op: "cells.set", at: "B2", values: [[1, 2, "=B2+C2"]] }, { op: "cols.insert", at: "C", count: 2, widen: true }]); assert.equal(c.sheets.s1.cells.F2.f, "=B2+C2+D2+E2");
});

test("a row put in right under the names of an invoice: every total that reads those rows takes it in alike", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "VAT", "Amount"], ["Desk", 0.21, 100], ["Lamp", 0.09, 50], ["Chair", 0.21, 30], ["Total", null, "=SUM(C2:C4)"], ["VAT 21%", null, "=SUMIF(B2:B4,0.21,C2:C4)*0.21"], ["VAT", null, "=SUMPRODUCT(B2:B4,C2:C4)"], ["Goods", null, "=SUM(C2:C3)"]] },
    { op: "sheet.add", id: "s2", name: "Year" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUM(Sheet1!C2:C4)", "=SUM(Lines)"]] }, { op: "name.set", name: "Lines", ref: "Sheet1!C2:C4" }, { op: "cf.add", sheet: "s1", range: "C2:C4", rule: { kind: "gt", value: 60, fill: "#fde2e2" } }]);
  const was = structuredClone(m), figures = (...rows) => rows.map((r) => val(m, "s1", r - 1, 2)), old = figures(5, 6, 7, 8);
  const { undo } = applySheetOps(m, [{ op: "rows.insert", at: 2, widen: true }]);
  assert.deepEqual(figures(6, 7, 8, 9), old, "an empty row changes no figure");
  assert.deepEqual(f(m, "C6", "C7", "C8", "C9"), ["=SUM(C2:C5)", "=SUMIF(B2:B5,0.21,C2:C5)*0.21", "=SUMPRODUCT(B2:B5,C2:C5)", "=SUM(C2:C4)"]);
  assert.equal(m.sheets.s2.cells.A1.f, "=SUM(Sheet1!C2:C5)"); assert.equal(m.sheets.s1.cf[0].range, "C2:C5");
  const typed = applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["Shelf", 0.21, 200]] }]);
  assert.deepEqual(figures(6, 7, 8), [380, 330 * 0.21, 330 * 0.21 + 4.5]); assert.deepEqual([val(m, "s2", 0, 0), val(m, "s2", 0, 1)], [380, 380]);
  applySheetOps(m, typed.undo); applySheetOps(m, undo); assert.deepEqual(m, was);
});

test("a new month in a budget with subtotals: its first number brings the subtotal of its part and the grand total", () => {
  for (const total of ["=SUBTOTAL(9,X2:X6)", "=X4+X6"]) {
    const line = (r, a) => [a, ...["B", "C"].map((x) => total.replaceAll("X", x)), "=SUM(B7:C7)"], m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Post", "Jan", "Feb", "Q1"], ["Rent", 100, 110, "=SUM(B2:C2)"], ["Gas", 20, 21, "=SUM(B3:C3)"], ["Home", "=SUBTOTAL(9,B2:B3)", "=SUBTOTAL(9,C2:C3)", "=SUM(B4:C4)"], ["Bus", 5, 6, "=SUM(B5:C5)"], ["Travel", "=SUBTOTAL(9,B5:B5)", "=SUBTOTAL(9,C5:C5)", "=SUM(B6:C6)"], line(7, "Total")] }, { op: "cols.insert", at: "D", widen: true }]);
    const { results: [r] } = applySheetOps(m, [{ op: "cells.set", at: "D2", values: [[90]] }]);
    assert.deepEqual(r.filled, ["D4", "D7"], total); assert.equal(val(m, "s1", 6, 3), 90); assert.equal(val(m, "s1", 6, 4), 105 + 20 + 116 + 21 + 90);
  }
});

// a row typed cell by cell into a list, at each of its places, with or without an empty month before the row's total
test("a row put in right under the names, or beside a month still empty, gets its own total", () => {
  for (const gap of [false, true]) for (const at of [2, 3, 5, 6]) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, L = gap ? "D" : "C", E = gap ? "E" : "D", none = gap ? [null] : [], where = `${gap ? "March empty, " : ""}row ${at}`;
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Post", "Jan", "Feb", ...(gap ? ["Mar"] : []), "Total"], ...[2, 3, 4].map((r) => [`Post ${r}`, r, 2 * r, ...none, `=SUM(B${r}:${L}${r})`]), ...(at === 6 ? [] : [["Total", "=SUM(B2:B4)", "=SUM(C2:C4)", ...none, `=SUM(${E}2:${E}4)`]])] }]);
    const r = at === 6 ? 5 : at; if (at !== 6) applySheetOps(m, [{ op: "rows.insert", at, widen: true }]);
    for (const [c, v] of [["A", "Water"], ["B", 7], ["C", 8]]) applySheetOps(m, [{ op: "cells.set", at: `${c}${r}`, values: [[v]] }]);
    assert.equal(m.sheets.s1.cells[`${E}${r}`]?.f, `=SUM(B${r}:${L}${r})`, where); if (at !== 6) assert.equal(val(m, "s1", 5, gap ? 4 : 3), 27 + 15, where);
  }
  // under the names, but the rows below don't agree; and another list past an empty column
  const n = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(n, [{ op: "cells.set", at: "A1", values: [["Item", "Qty", "Sum", null, "Other", "Twice"], ["Mug", 2, "=B2*5", null, 4, "=E2*2"], ["Bowl", 1, 9, null, 5, "=E3*2"]] }, { op: "rows.insert", at: 2, widen: true }, { op: "cells.set", at: "A2", values: [["Vase"]] }]);
  assert.equal(n.sheets.s1.cells.C2?.f, undefined); assert.equal(n.sheets.s1.cells.F2?.f, undefined);
  // a second line of names
  const u = budget([{ op: "rows.insert", sheet: "s1", at: 2, widen: true }, { op: "cells.set", sheet: "s1", at: "B2", values: [["in €"]] }]); assert.equal(u.sheets.s1.cells.D2?.f, undefined);
});

test("a list made or typed with Qty and Price gets no total under its prices", () => {
  const rows = [["Customer", "Qty", "Price", "Amount"], ["Ada", 2, 12, "=B2*C2"], ["Ben", 1, 45, "=B3*C3"], ["Total", "=SUM(B2:B3)", null, "=SUM(D2:D3)"]], make = () => ({ book: emptyBook(), sheets: { s1: emptySheet() } });
  const m = make(); applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }]); assert.equal(m.sheets.s1.cells.C4?.f, undefined, "in one go");
  const n = make(); applySheetOps(n, [{ op: "cells.set", at: "A1", values: rows.map((r, i) => r.map((v, j) => (j === 2 && i ? null : v))) }, { op: "cells.set", at: "C2", values: [[12]] }, { op: "cells.set", at: "C3", values: [[45]] }]); assert.equal(n.sheets.s1.cells.C4?.f, undefined, "the prices after it");
  // months, all written at once with a total under one of them: as written
  const k = make(); applySheetOps(k, [{ op: "cells.set", at: "A1", values: [["Post", "Jan", "Feb", "Total"], ["Rent", 1, 2, "=SUM(B2:C2)"], ["Gas", 3, 4, "=SUM(B3:C3)"], ["Total", "=SUM(B2:B3)", null, null]] }]); assert.equal(k.sheets.s1.cells.C4?.f, undefined);
});

test("a line taken out of a total written with plus signs: the total goes on without it, also one just put in; Undo gives both back", () => {
  const sheet = (rows) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: rows }]); return m; };
  const cost = () => sheet([["Cost", "Jan", "Feb", "Mar", "Total"], ["Rent", 900, 910, 920, "=B2+C2+D2"], ["Food", 300, 280, 290, "=B3+C3+D3"], ["Gas", 60, 50, 40, "=B4+C4+D4"], ["Total", "=B2+B3+B4", "=SUM(C2:C4)", null, "=E2+E3+E4"], ["Both", "=B3+C4", "=B2+B3"]]);
  for (const ops of [
    [{ op: "rows.insert", at: 3, widen: true }, { op: "rows.delete", at: 3 }],
    [{ op: "rows.insert", at: 5, widen: true }, { op: "cells.set", at: "A5", values: [["Water", 40, 40, 40]] }, { op: "rows.delete", at: 5 }],
    [{ op: "cols.insert", at: "E", widen: true }, { op: "cells.set", at: "E1", values: [["Apr"], [5]] }, { op: "cols.delete", at: "E" }],
  ]) {
    const m = cost(), was = structuredClone(m), undo = ops.map((o) => applySheetOps(m, [o]).undo).reverse();
    assert.deepEqual(m, was, ops[0].op); for (const u of undo) applySheetOps(m, u); assert.deepEqual(m, was);
  }
  // one that was there, one of several in a go, and a month; a sum of two, or of cells here and there, says what is gone
  const m = cost(), was = structuredClone(m), { undo } = applySheetOps(m, [{ op: "rows.delete", at: 3 }]);
  assert.deepEqual(f(m, "B4", "C4", "E4", "B5", "C5"), ["=B2+B3", "=SUM(C2:C3)", "=E2+E3", "=#REF!+C3", "=B2+#REF!"]); applySheetOps(m, undo); assert.deepEqual(m, was);
  const two = applySheetOps(m, [{ op: "rows.delete", at: 4 }, { op: "rows.delete", at: 2 }]); assert.deepEqual(f(m, "B3", "E3"), ["=B2", "=E2"]); applySheetOps(m, two.undo); assert.deepEqual(m, was);
  const all = applySheetOps(m, [{ op: "rows.delete", at: 2, count: 3 }]); assert.equal(f(m, "B2")[0], "=#REF!+#REF!+#REF!"); applySheetOps(m, all.undo); assert.deepEqual(m, was);
  const feb = applySheetOps(m, [{ op: "cols.delete", at: "C" }]); assert.deepEqual(f(m, "D2", "D3"), ["=B2+C2", "=B3+C3"]); applySheetOps(m, feb.undo); assert.deepEqual(m, was);
});

test("the total dragged right under the names isn't a row to add up: it doesn't count itself, nor does the mean under the rows", () => {
  for (const total of ["=SUM(B2:B4)", "=B2+B3+B4"]) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["Chairs", 100], ["Tables", 90], ["Lamps", 30], ["Total", total], ["Mean", "=AVERAGE(B2:B4)"]] }]);
    const was = structuredClone(m), { undo } = applySheetOps(m, [{ op: "rows.move", at: 5, count: 1, to: 2, widen: true }]);
    assert.deepEqual([val(m, "s1", 1, 1), Math.round(val(m, "s1", 5, 1))], [220, 73], f(m, "B2", "B6").join(" "));
    applySheetOps(m, undo); assert.deepEqual(m, was);
  }
  // a row of the list, sums in it and all, is one
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Qty", "Amount"], ["Chairs", 1, "=B2*2"], ["Tables", 3, "=B3*2"], ["", "", ""], ["Lamps", 5, "=B5*2"], ["Total", null, "=SUM(C2:C3)"]] }]);
  applySheetOps(m, [{ op: "rows.move", at: 5, count: 1, to: 2, widen: true }]); assert.equal(val(m, "s1", 5, 2), 18);
});

test("the total dragged up among its own rows, written with plus signs, doesn't count itself; a row of the list dragged in is counted", () => {
  const list = () => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["Chairs", 100], ["Tables", 90], ["Lamps", 30], ["Total", "=B2+B3+B4"], ["Again", "=B2+B3+B4"], ["Rugs", 7]] }]); return m; };
  let m = list(); const was = structuredClone(m), { undo } = applySheetOps(m, [{ op: "rows.move", at: 5, count: 1, to: 3, widen: true }]);
  assert.deepEqual([val(m, "s1", 2, 1), val(m, "s1", 5, 1)], [220, 220], f(m, "B3", "B6").join(" ")); applySheetOps(m, undo); assert.deepEqual(m, was);
  // its first row dragged down and back up: the same rows, not the names
  for (const to of [5, 9]) { m = list(); applySheetOps(m, [{ op: "rows.move", at: 2, count: 1, to, widen: true }]); applySheetOps(m, [{ op: "rows.move", at: to - 1, count: 1, to: 2, widen: true }]); assert.deepEqual(m, was, String(to)); }
  // nor does one that reads it; and a list put in another order still goes on without a row taken out
  m = list(); applySheetOps(m, [{ op: "cells.set", at: "B7", values: [["=B5*2"]] }, { op: "rows.move", at: 7, count: 1, to: 3, widen: true }]); assert.deepEqual([val(m, "s1", 2, 1), val(m, "s1", 5, 1)], [440, 220]);
  m = list(); applySheetOps(m, [{ op: "rows.move", at: 2, count: 1, to: 5 }, { op: "rows.delete", at: 2 }]); assert.deepEqual([f(m, "B4")[0], val(m, "s1", 3, 1)], ["=B3+B2", 130]);
  m = list(); applySheetOps(m, [{ op: "rows.move", at: 7, count: 1, to: 3, widen: true }]); assert.deepEqual([val(m, "s1", 5, 1), val(m, "s1", 6, 1)], [227, 227]);
});

test("a page open since before: its edit is done as it shows it, on the server too, so its Undo gives back what was there", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const app = S.app, id = app.store.create({ type: "sheet", title: "Open since" }).id, text = (m) => JSON.stringify(Object.entries(m.sheets.s1.cells).filter(([, x]) => x.f).map(([a, x]) => [a, x.f]).sort());
    app.sheets.ops(id, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["Cost", "Jan", "Feb", "Total"], ["Rent", 900, 910, "=SUM(B2:C2)"], ["Food", 300, 280, "=SUM(B3:C3)"], ["Total", "=B2+B3", "=C2+C3", "=D2+D3"]] }]);
    const now = () => app.sheets.read(id), page = structuredClone({ book: now().book, sheets: now().sheets }), was = text(page);
    let n = 0;
    const send = (ops, on = {}) => { const { seq, run } = now(); app.sheets.ops(id, structuredClone(ops), { client: "old", batch: `o${++n}`, on: { seq, run, by: ["old"], ...on } }); return applySheetOps(page, ops, { plain: true }).undo; };
    const back = [[{ op: "cols.insert", sheet: "s1", at: "D", count: 1, widen: true }], [{ op: "cells.set", sheet: "s1", at: "D2", values: [[7]] }], [{ op: "rows.insert", sheet: "s1", at: 3, count: 1, widen: true }], [{ op: "rows.delete", sheet: "s1", at: 4, count: 1 }]].map((ops) => { const u = send(ops); assert.equal(text(now()), text(page), ops[0].op); return u; });
    for (const u of back.reverse()) send(u);
    assert.equal(text(now()), was);
    // and one of today's counts it
    send([{ op: "rows.insert", sheet: "s1", at: 3, count: 1, widen: true }], { sums: 1 }); assert.equal(now().sheets.s1.cells.B5.f, "=B2+B3+B4");
  } finally { await S.stop(); }
});

test("an Undo of the line put in, by a page that doesn't know a plus total counted it (opened before it did): no #REF!", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["Rent", 900], ["Food", 300], ["Total", "=B2+B3"]] }]);
  const was = structuredClone(m);
  applySheetOps(m, [{ op: "rows.insert", at: 3, widen: true }]); assert.deepEqual(f(m, "B5"), ["=B2+B3+B4"]);
  applySheetOps(m, [{ op: "undo.shift", sheet: "s1", axis: "rows", at: 2, count: -1 }]); assert.deepEqual(m, was);
});

test("a row put in under the names and typed by a page open since before today: as that page shows it, and its Undo takes the row out", () => {
  const make = () => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Customer", "Qty", "Price", "Amount"], ["Ada", 2, 12, "=B2*C2"], ["Ben", 1, 45, "=B3*C3"], ["Eva", 3, 7, "=B4*C4"], ["Total", null, null, "=SUM(D2:D4)"]] }]); return m; };
  for (const plain of [true, false]) {
    const m = make(), was = structuredClone(m), a = applySheetOps(m, [{ op: "rows.insert", at: 2, widen: true }], { plain }), b = applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["Cleo"]] }], { plain });
    assert.equal(m.sheets.s1.cells.D2?.f, plain ? undefined : "=B2*C2");
    applySheetOps(m, plain ? [{ op: "cells.clear", range: "A2" }] : b.undo, { plain }); applySheetOps(m, a.undo, { plain }); assert.deepEqual(m, was);
  }
});

test("two blocks with plus totals: a line dragged or cut from one to the other is counted once, there; a whole block, or its total, moved: as it was", () => {
  const make = () => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Rent", 10], ["Food", 20], ["Fun", 40], ["Home", "=B2+B3+B4"], ["Train", 100], ["Hotel", 200], ["Trip", "=B6+B7"], ["All", "=B5+B8"]] }]); return m; };
  const run = (ops, plain = false) => { const m = make(), was = structuredClone(m), at = {}, { undo } = applySheetOps(m, ops, { plain }); for (let r = 1; r < 11; r++) { const w = m.sheets.s1.cells[`A${r + 1}`]?.v; if (w) at[w] = val(m, "s1", r, 1); } applySheetOps(m, undo, { plain }); assert.deepEqual(m, was); return [at.Home, at.Trip, at.All]; };
  const move = (at, count, to) => ({ op: "rows.move", at, count, to, widen: true });
  assert.deepEqual(run([move(3, 1, 7)]), [50, 320, 370]);        // Food goes on the trip
  assert.deepEqual(run([move(6, 1, 3)]), [170, 200, 370]);       // the train comes home
  assert.deepEqual(run([move(3, 2, 7)]), [10, 360, 370]);
  assert.deepEqual(run([move(4, 2, 7)]), [70, 300, 370]);        // Fun and the total of its block, among the others
  assert.deepEqual(run([move(5, 1, 7)]), [70, 300, 370]);
  assert.deepEqual(run([move(2, 3, 7)]), [70, 300, 370]);        // all of a block: its total goes on standing for it
  const cut = (at, from) => [{ op: "rows.insert", at, count: 1, widen: true }, { op: "cells.copy", from: `A${from}:B${from}`, to: `A${at}`, cut: true }];
  assert.deepEqual(run(cut(3, 5)), [70, 300, 370]);              // Fun, cut and put a line up
  assert.deepEqual(run(cut(7, 3)), [50, 320, 370]);              // Food, cut and put among the trip's
  assert.deepEqual(run(cut(3, 7)), [170, 200, 370]);
  for (const ops of [cut(3, 5), cut(7, 3), [move(3, 1, 7)], [move(5, 1, 7)]]) assert.equal(run(ops, true)[2], 370);   // and by a page open since before today
});
