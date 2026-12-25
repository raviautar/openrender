// Sorting a sheet by a column, as the column's and the cell's menus do (viewer/sheet-menus.js sortRows): titles, the
// names row, empty rows, notes and totals stay where they are, each run of data rows between them is sorted on its own,
// totals and charts count the same rows after, and one undo puts it all back. Made-up sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet, regionAround } from "../viewer/sheet-ops.js";
import "../viewer/sheet-fns.js";
import { sortPlan } from "./sort-plan.mjs";
import { planSort } from "../viewer/sheet-sort.js";
import { fillCrosses } from "../viewer/sheet-lines.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { rangeText } from "../viewer/sheet-formula.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
function sheet(values, more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values }, ...more]);
  return { m, engine: createEngine(m) };
}
const used = (m) => { let r = 0, c = 0; for (const a of Object.keys(m.sheets.s1.cells)) { const x = /^([A-Z]+)(\d+)$/.exec(a); r = Math.max(r, +x[2] - 1); c = Math.max(c, x[1].charCodeAt(0) - 65); } return { r1: 0, c1: 0, r2: r, c2: c }; };
// what the menu sends: one sort op for each run, in one batch
function sortSheet({ m, engine }, col, desc, names) {
  const g = used(m), value = (r, c) => engine.value("s1", r, c);
  const plan = sortPlan(m.sheets.s1, g, value, names);
  const out = plan.runs.length ? applySheetOps(m, plan.runs.map(([r1, r2]) => ({ op: "sort", range: rangeText({ r1, r2, c1: g.c1, c2: g.c2 }), header: false, by: [{ col, desc }] })), { engine }) : null;
  engine.rebuild();
  return { plan, undo: out?.undo };
}
const col = ({ m, engine }, c) => { const g = used(m), out = []; for (let r = 0; r <= g.r2; r++) { const v = engine.value("s1", r, c); out.push(v && typeof v === "object" ? "#" : v ?? ""); } return out; };

test("an export with a title over its names and a total under a blank row: only the orders move, the total stays 650.15", () => {
  const s = sheet([
    ["Shop orders export"],
    ["Date", "Shop", "Product", "Qty", "Price", "Amount", "Incl. VAT"],
    [46025, "Utrecht", "Coffee beans", 4, 12.5, 50, "=F3*1.21"],
    [46027, "Amsterdam", "Tea tin", 2, 8.95, 17.9, "=F4*1.21"],
    [46034, "Rotterdam", "Coffee beans", 10, 12.5, 125, "=F5*1.21"],
    [46055, "Utrecht", "Mug", 6, 6, 36, "=F6*1.21"],
    [46067, "Rotterdam", "Grinder", 1, 89, 89, "=F7*1.21"],
    [46073, "Amsterdam", "Coffee beans", 3, 12.5, 37.5, "=F8*1.21"],
    [46082, "Utrecht", "Tea tin", 5, 8.95, 44.75, "=F9*1.21"],
    [46090, "Rotterdam", "Mug", 12, 6, 72, "=F10*1.21"],
    [46103, "Amsterdam", "Grinder", 2, 89, 178, "=F11*1.21"],
    [],
    ["Total", null, null, null, null, "=SUM(F3:F11)", "=SUM(G3:G11)"],
  ], [{ op: "chart.add", id: "c1", range: "B2:B11,F2:F11" }]);
  const before = clone(s.m);
  const { plan, undo } = sortSheet(s, "F", true);
  assert.deepEqual(plan, { head: 1, runs: [[2, 10]] });
  assert.deepEqual(col(s, 0).slice(0, 2), ["Shop orders export", "Date"]);
  assert.deepEqual(col(s, 5).slice(2), [178, 125, 89, 72, 50, 44.75, 37.5, 36, 17.9, "", 650.15]);
  assert.equal(col(s, 1)[2], "Amsterdam");
  // each VAT formula went along with its own row and still reads it
  assert.deepEqual(col(s, 6).slice(2, 11).map((v) => Math.round(v * 100) / 100), [215.38, 151.25, 107.69, 87.12, 60.5, 54.15, 45.38, 43.56, 21.66]);
  assert.equal(Math.round(col(s, 6)[12] * 100) / 100, 786.68);
  assert.equal(s.m.sheets.s1.charts[0].range, "B2:B11,F2:F11");
  applySheetOps(s.m, undo);
  assert.deepEqual(s.m.sheets.s1, before.sheets.s1);
});

test("regions with subtotals: each region is sorted on its own, the subtotals and the grand total stay and add up the same", () => {
  const s = sheet([
    ["Region", "Rep", "Sales"],
    ["North", "Anna", 120], ["North", "Bram", 180], ["North subtotal", null, "=SUM(C2:C3)"],
    ["South", "Cees", 150], ["South", "Dirk", 250], ["South subtotal", null, 400],
    ["East", "Eva", 100], ["East", "Femke", 200], ["Subtotal East", null, "=SUBTOTAL(9,C8:C9)"],
    ["Grand total", null, "=C4+C7+C10"],
  ]);
  const { plan } = sortSheet(s, "C", true);
  assert.deepEqual(plan.runs, [[1, 2], [4, 5], [7, 8]]);
  assert.deepEqual(col(s, 1), ["Rep", "Bram", "Anna", "", "Dirk", "Cees", "", "Femke", "Eva", "", ""]);
  assert.deepEqual(col(s, 2), ["Sales", 180, 120, 300, 250, 150, 400, 200, 100, 300, 1000]);
});

test("blank rows between groups stay, and so does a note under the table", () => {
  const s = sheet([
    ["Region", "Rep", "Sales"], ["North", "Anna", 120], ["North", "Bram", 180], [],
    ["South", "Cees", 150], ["South", "Dirk", 250], [], ["Checked by hand in March"],
  ]);
  const { plan } = sortSheet(s, "C", false);
  assert.deepEqual(plan.runs, [[1, 2], [4, 5]]);
  assert.deepEqual(col(s, 0), ["Region", "North", "North", "", "South", "South", "", "Checked by hand in March"]);
});

test("without names everything moves; a company called Total is a row like the others", () => {
  const s = sheet([[3, 30], [1, 10], [2, 20]]);
  assert.deepEqual(sortSheet(s, "A", false).plan, { head: null, runs: [[0, 2]] });
  assert.deepEqual(col(s, 1), [10, 20, 30]);
  const t = sheet([["Company", "Sales"], ["Shell", 100], ["Total Energies", 300], ["Eni", 200]]);
  sortSheet(t, "B", true);
  assert.deepEqual(col(t, 0), ["Company", "Total Energies", "Eni", "Shell"]);
});

test("a first row of words over words may be names or data: it is asked, and the answer is kept to", () => {
  const rows = [["Name", "City"], ["Joe", "Utrecht"], ["Anna", "Delft"]];
  const s = sheet(rows);
  const g = used(s.m), value = (r, c) => s.engine.value("s1", r, c);
  assert.deepEqual(sortPlan(s.m.sheets.s1, g, value), { head: null, runs: [[0, 2]], ask: 0 });
  sortSheet(s, "A", false, true);
  assert.deepEqual(col(s, 0), ["Name", "Anna", "Joe"]);
  const d = sheet(rows);
  sortSheet(d, "A", false, false);
  assert.deepEqual(col(d, 0), ["Anna", "Joe", "Name"]);
});

test("a row put in right above the total, or right under the names, is counted by it; elsewhere nothing changes; undo puts it back", () => {
  const T = [["Item", "Amount"], ["a", 10], ["b", 20], ["c", 30], ["Total", "=SUM(B2:B4)"]];
  const f = (m) => Object.values(m.sheets.s1.cells).filter((c) => c.f).map((c) => c.f);
  for (const [at, want] of [[5, "=SUM(B2:B5)"], [2, "=SUM(B2:B5)"], [3, "=SUM(B2:B5)"]]) {
    const s = sheet(T), before = clone(s.m);
    const { undo } = applySheetOps(s.m, [{ op: "rows.insert", at, count: 1, widen: true }, { op: "cells.set", at: `A${at}`, values: [["d", 40]] }], { engine: s.engine });
    s.engine.rebuild();
    assert.deepEqual(f(s.m), [want], `at ${at}`);
    assert.equal(s.engine.value("s1", 5, 1), 100);
    applySheetOps(s.m, undo);
    assert.deepEqual(s.m.sheets.s1, before.sheets.s1);
  }
  // an empty row between the orders and the total still counts as right above it; a formula over one cell is left alone
  const s = sheet([["Item", "Amount"], ["a", 10], ["b", 20], [], ["Total", "=SUM(B2:B3)"], ["Of a", "=B2"]]);
  applySheetOps(s.m, [{ op: "rows.insert", at: 4, count: 1, widen: true }]);
  assert.deepEqual(f(s.m), ["=SUM(B2:B4)", "=B2"]);
  const n = sheet([["Item", "Amount"], ["a", 10], ["b", 20], ["Note", "x"], ["Total", "=SUM(B2:B3)"]]);
  applySheetOps(n.m, [{ op: "rows.insert", at: 5, count: 1, widen: true }]);
  assert.deepEqual(f(n.m), ["=SUM(B2:B3)"]);
});

// regions with subtotals, a grand total under an empty row, a SUMIF and a count beside them
const WALK = [["Sales by region, Q1"], ["Region", "Rep", "Units", "Price", "Amount", "", "North by SUMIF"],
  ["North", "Ada", 10, 12, "=C3*D3", "", '=SUMIF(A3:A9,"North",E3:E9)'], ["North", "Bo", 5, 20, "=C4*D4"], ["North", "Cy", 8, 10, "=C5*D5"],
  ["North total", "", "=SUM(C3:C5)", "", "=SUM(E3:E5)"], ["South", "Di", 4, 25, "=C7*D7"], ["South", "Ed", 6, 15, "=C8*D8"], ["South", "Flo", 2, 50, "=C9*D9"],
  ["South total", "", "=SUM(C7:C9)", "", "=SUM(E7:E9)"], [], ["Grand total", "", "=C6+C10", "", "=E6+E10"], ["Reps", "=COUNTA(B3:B9)"]];
// North, South and grand total, the count and the SUMIF, found by their words wherever they are now
const totals = ({ engine }) => {
  const row = (w) => { for (let r = 0; r < 20; r++) if (engine.value("s1", r, 0) === w) return r; return -1; };
  return ["North total", "South total", "Grand total"].map((w) => engine.value("s1", row(w), 4)).concat([engine.value("s1", row("Reps"), 1), engine.value("s1", 2, 6)]);
};

test("a formula filled down over a total leaves the total as it is; one undo takes the fill back", () => {
  const s = sheet(WALK), before = clone(s.m), value = (r, c) => s.engine.value("s1", r, c);
  const from = { r1: 2, r2: 2, c1: 4, c2: 4 }, to = { r1: 2, r2: 8, c1: 4, c2: 4 };
  const kept = fillCrosses(s.m.sheets.s1, from, to, value, regionAround(s.m.sheets.s1, 2, 4));
  assert.deepEqual(kept, [5]);
  const { undo } = applySheetOps(s.m, [{ op: "cells.fill", from: "E3", to: "E3:E9", skip: kept.map((r) => r + 1) }], { engine: s.engine });
  s.engine.rebuild();
  assert.deepEqual([s.m.sheets.s1.cells.E6.f, s.m.sheets.s1.cells.E7.f], ["=SUM(E3:E5)", "=C7*D7"]);
  assert.deepEqual(totals(s), [300, 290, 590, 6, 300]);
  applySheetOps(s.m, undo);
  assert.deepEqual(s.m.sheets.s1, before.sheets.s1);
  // a fill that stays inside one region crosses no total, and one across columns none either
  assert.deepEqual(fillCrosses(s.m.sheets.s1, from, { ...to, r2: 4 }, value, regionAround(s.m.sheets.s1, 2, 4)), []);
  assert.deepEqual(fillCrosses(s.m.sheets.s1, { r1: 5, r2: 5, c1: 2, c2: 2 }, { r1: 5, r2: 5, c1: 2, c2: 4 }, value, regionAround(s.m.sheets.s1, 5, 2)), []);
});

test("a row dragged from one region into another is counted by the total it lands right above; nothing is lost or counted twice", () => {
  for (const [to, want] of [[10, [200, 390, 590, 6, 300]], [8, [200, 390, 590, 6, 300]], [12, [200, 290, 490, 5, 200]]]) {      // under the empty row: out of every region, as in any sheet program
    const s = sheet(WALK), before = clone(s.m);
    // Bo's row, 4, goes in front of row `to`: right above the South total, in the middle of South, or under the empty row
    const { undo } = applySheetOps(s.m, [{ op: "rows.move", at: 4, count: 1, to, widen: true }], { engine: s.engine });
    s.engine.rebuild();
    assert.deepEqual(totals(s), want, `in front of row ${to}`);
    applySheetOps(s.m, undo);
    assert.deepEqual(s.m.sheets.s1, before.sheets.s1);
  }
});

// a budget by month or by year, sorted: its names row stays where it is
test("months as dates and years over the columns are names; prices and years of birth in a list without names are not", () => {
  const made = (values, fmt) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values }, ...(fmt ? [{ op: "cells.format", range: fmt, fmt: "mmm yy" }] : [])]); return m; };
  const rows = [["Rent", 100, 110], ["Gas", 20, 21], ["Bus", 5, 6]], plan = (m, r2) => sortPlan(m.sheets.s1, { r1: 0, c1: 0, r2, c2: 2 }, (r, c) => createEngine(m).value("s1", r, c));
  for (const [names, fmt] of [[["Post", "2026-01-01", "2026-02-01"], "B1:C1"], [["Post", 2025, 2026]], [[null, 2025, 2026]], [[null, "2026-01-01", "2026-02-01"], "B1:C1"], [["Post", 2026, 2025]]]) {
    const m = made([names, ...rows], fmt); assert.deepEqual(plan(m, 3), { head: 0, runs: [[1, 3]] }, String(names));
    const p = planSort(m, "s1", { r1: 0, c1: 0, r2: 3, c2: 2 }, 1, false, { value: (r, c) => createEngine(m).value("s1", r, c) }); assert.deepEqual(p.runs, [[1, 3]]);
    applySheetOps(m, [{ op: "sort", range: "A1:C4", by: [{ col: "B" }] }], { headed: true }); assert.deepEqual(["A2", "A3", "A4"].map((a) => m.sheets.s1.cells[a].v), ["Bus", "Gas", "Rent"]);
  }
  // one year alone may be a price: asked; years of birth, days and figures: no names
  assert.equal(plan(made([["Sofa", 2000, 1], ["Lamp", 50, 2], ["Desk", 300, 9]]), 2).head, null);
  assert.equal(plan(made([["Post", 2026, null], ...rows]), 3).ask, 0);
  assert.deepEqual(plan(made([["Ada", 1980, 1981], ["Ben", 1975, 1990], ["Cleo", 2001, 2002]]), 2), { head: null, runs: [[0, 2]] });
  assert.deepEqual(plan(made([["Ada", "2026-01-01", 5], ["Ben", "2026-02-01", 6], ["Cleo", "2026-03-01", 7]], "B1:B3"), 2), { head: null, runs: [[0, 2]] });
});
