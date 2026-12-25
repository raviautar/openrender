// Sorting one month of a year book (a Year tab first, a tab of rules, a tab per month), as the menu does it with the
// page's own engine: rows whose category is looked up from their own row move with it, the sort is tried on the month's
// own tab, a sum that only differs in its last digits isn't a change, and the engine that re-reads only the tabs whose
// rows moved shows what a new one shows. Made-up amounts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import "../viewer/sheet-fns.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { planSort, valueChanges } from "../viewer/sheet-sort.js";
import { parseAddr } from "../viewer/sheet-formula.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const cat = (r) => `=IFERROR(VLOOKUP(B${r},Rules!A:B,2,FALSE),"Other")`;
function year(more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  m.book.sheets[0].name = "Year";
  applySheetOps(m, [
    { op: "sheet.add", id: "sr", name: "Rules" }, { op: "sheet.add", id: "m3", name: "Mar" },
    { op: "cells.set", sheet: "sr", at: "A1", values: [["Landlord", "Rent"], ["Grocer", "Food"], ["Power co", "Energy"]] },
    { op: "cells.set", sheet: "m3", at: "A1", values: [
      ["Date", "Description", "Amount", "Category"],
      [45717, "Landlord", -1254.31, cat(2)],
      [45719, "Grocer", -80.15, cat(3)],
      [45722, "Grocer", -12.07, cat(4)],
      [45725, "Power co", -3.3, cat(5)],
      [45730, "Salary", 2500.1, cat(6)],
    ] },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Category", "Mar"], ["Rent", '=SUMIF(Mar!D:D,A2,Mar!C:C)'], ["Food", '=SUMIF(Mar!D:D,A3,Mar!C:C)'], ["All", "=SUM(Mar!C2:C6)"]] },
    ...more,
  ]);
  return m;
}
const block = { r1: 0, c1: 0, r2: 5, c2: 3 };
const plan = (m, by, opts = {}) => { const e = createEngine(m); return planSort(m, "m3", block, [by], false, { value: (r, c) => e.value("m3", r, c), engine: e, ...opts }); };

test("a month whose category is looked up from its own row sorts as one run; the names stay", () => {
  const p = plan(year(), { col: "C", desc: false });
  assert.deepEqual(p.runs, [[1, 5]]);
  assert.deepEqual(p.stays.map((s) => [s.r, s.why]), [[0, "names"]]);
  assert.equal(p.danger, undefined);
  assert.equal(p.ops[0].range, "A2:D6");
});

test("a sum that comes to 1150.2699999999995 in the new order instead of 1150.27 is the same sum: the sort goes", () => {
  const m = year(), p = plan(m, { col: "C", desc: true });
  assert.equal(p.danger, undefined, JSON.stringify(p.danger));
  const ops = [{ op: "sort", sheet: "m3", range: "A2:D6", header: false, by: [{ col: "C", desc: true }] }];
  assert.deepEqual(valueChanges(m, ops), []);
  assert.deepEqual(valueChanges(m, ops, createEngine(m)), []);
});

test("the sort is tried on the month's own tab, not the book's first: a Year cell that picks the 2nd amount is caught", () => {
  for (const live of [true, false]) {
    const m = year([{ op: "cells.set", sheet: "s1", at: "A10", values: [["Second", "=INDEX(Mar!C2:C6,2)"]] }]);
    const p = plan(m, { col: "C", desc: true }, live ? {} : { engine: null });
    assert.ok(p.danger?.some((d) => d.at === "Year!B10" && d.was === -80.15 && d.now === -3.3), JSON.stringify(p.danger));
  }
});

test("trying a sort out leaves the book as it was, also a formula with an error on a tab it doesn't touch", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Rent", 100], ["Food", 30]] }, { op: "sheet.add", id: "s2", name: "Notes" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=#REF!+1", "=1/0", "=SUM(1,2)"]] }]);
  const was = JSON.stringify(m);
  valueChanges(m, [{ op: "sort", sheet: "s1", at: 0, c1: 0, c2: 1, order: [1, 0] }], createEngine(m));
  assert.equal(JSON.stringify(m), was);
});

test("the engine that re-reads only the tabs whose rows moved shows what a new engine shows, on every tab", () => {
  const m = year(), e = createEngine(m);
  const steps = [
    { op: "rows.insert", sheet: "m3", at: 3, count: 2 },
    { op: "cells.set", sheet: "m3", at: "A4", values: [[45720, "Power co", -41.5, cat(4)]] },
    { op: "rows.delete", sheet: "m3", at: 4, count: 1 },
    { op: "sort", sheet: "m3", range: "A2:D7", header: false, by: [{ col: "B" }] },
    { op: "rows.move", sheet: "m3", at: 2, count: 1, to: 6 },
    { op: "rows.insert", sheet: "sr", at: 1, count: 1 },
    { op: "cells.set", sheet: "sr", at: "A1", values: [["Salary", "Income"]] },
    { op: "cells.set", sheet: "s1", at: "A5", values: [["Income", '=SUMIF(Mar!D:D,A5,Mar!C:C)']] },
  ];
  for (const op of steps) {
    const { changed } = applySheetOps(m, [op], { engine: e });
    if (changed.book) e.rebuild();
    else { e.rebuildSheets([...changed.structure]); for (const [sid, set] of changed.cells) if (!changed.structure.has(sid)) e.touch(sid, [...set]); }
    const fresh = createEngine(clone(m));
    for (const s of m.book.sheets) for (let r = 0; r < 12; r++) for (let c = 0; c < 5; c++) {
      assert.deepEqual(e.value(s.id, r, c), fresh.value(s.id, r, c), `${op.op}: ${s.name} r${r} c${c}`);
    }
  }
  assert.equal(e.value("s1", 4, 1), 2500.1);
});

test("the tabs the copy keeps working out: the month sorted and every tab that reads it, not the rules it reads", () => {
  const m = year(), e = createEngine(m);
  assert.deepEqual([...e.sheetsReading(["m3"])].sort(), ["m3", "s1"]);
  assert.deepEqual([...e.sheetsReading(["sr"])].sort(), ["m3", "s1", "sr"]);
});

test("the next month put in as a tab of its own: what reads it by name, by text or across tabs shows what a new engine shows", () => {
  const m = year([{ op: "cells.set", sheet: "s1", at: "A6", values: [
    ["Apr rent", '=SUMIF(Apr!D:D,"Rent",Apr!C:C)'], ["Apr by text", '=SUM(INDIRECT("Apr!C:C"))'], ["Rules to Apr", "=SUM(Rules:Apr!C2)"], ["Mar", "=SUM(Mar!C:C)"], ["Tabs", "=SHEETS()"]] }]);
  const e = createEngine(m);
  assert.equal(e.show("s1", 5, 1).text, "#REF!");
  const same = (label) => {
    const fresh = createEngine(clone(m));
    for (const s of m.book.sheets) for (let r = 0; r < 12; r++) for (let c = 0; c < 5; c++) assert.deepEqual(e.value(s.id, r, c), fresh.value(s.id, r, c), `${label}: ${s.name} r${r} c${c}`);
  };
  const steps = [
    [{ op: "sheet.add", id: "m4", name: "Apr" }, { op: "cells.set", sheet: "m4", at: "A1", values: [["Date", "Description", "Amount", "Category"], [45748, "Landlord", -1254.31, cat(2)], [45750, "Grocer", -60, cat(3)]] }],
    [{ op: "sheet.add", id: "m5", name: "May", at: 1 }],
    [{ op: "cells.set", sheet: "s1", at: "A10", values: [["Rules to May", "=SUM(Rules:May!C2)"]] }],
    [{ op: "sheet.rename", sheet: "m4", name: "April" }],
    [{ op: "sheet.delete", sheet: "m5" }],
  ];
  for (const ops of steps) {
    const { changed } = applySheetOps(m, ops, { engine: e }); e.follow(changed); same(ops[0].op);
    if (ops[0].name === "Apr") assert.deepEqual([e.value("s1", 5, 1), e.value("s1", 6, 1), e.value("s1", 7, 1)], [-1254.31, -1314.31, -2508.62]);
  }
  assert.equal(e.value("s1", 5, 1), -1254.31);      // =SUMIF(April!…) after the rename; INDIRECT("Apr!C:C") finds none
  assert.equal(e.show("s1", 6, 1).text, "#REF!");
});

test("a new tab doesn't make the engine read the whole book again: the tabs that don't name another keep their formulas", () => {
  const m = year(), e = createEngine(m);
  const before = e.newSheets();
  assert.deepEqual(before, []);
  const { changed } = applySheetOps(m, [{ op: "sheet.add", id: "m4", name: "Apr" }], { engine: e });
  assert.ok(changed.book);
  assert.deepEqual(e.newSheets(), ["m4"]);
  assert.deepEqual(e.newSheets(), []);
  applySheetOps(m, [{ op: "sheet.rename", sheet: "m4", name: "April" }]);
  assert.equal(e.newSheets(), null);
});
