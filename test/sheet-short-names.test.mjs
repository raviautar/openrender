// A range that ends in a name of one to three letters (=SUM(Costs!A1:End), =SUM(A1:Tax)) goes to where that name is. It was
// read as A1 to the end of column END, so sheets made before gave another total, and a column put in wrote END over as ENE.
// Without such a name =SUM(A2:A) still goes to the end of its column. Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { followOps, shiftsOf } from "../viewer/sheet-follow.js";
import { matchBooks } from "../viewer/sheet-match.js";
import { planSort } from "../viewer/sheet-sort.js";
import { movedBy } from "../lib/undo-sheet.mjs";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { hosted } from "./fake-supabase.mjs";

process.env.OPENRENDER_FSYNC ??= "0";
const clone = (v) => JSON.parse(JSON.stringify(v));
// Costs: 10, 20, 30, 400 down A and 1, 2, 3, 27 down B. End is its third row; Tax is the third on Sheet1 (1, 2, 3, 900).
const names = { End: "Costs!$A$3", Tax: "Sheet1!$A$3" };
const book = (formulas = ["=SUM(Costs!A1:End)", "=SUM(A1:Tax)"], given = names) => ({
  book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }, { id: "s2", name: "Costs" }], names: { ...given } },
  sheets: {
    s1: { ...emptySheet(), cells: { A1: { v: 1 }, A2: { v: 2 }, A3: { v: 3 }, A4: { v: 900 }, ...Object.fromEntries(formulas.map((f, i) => [`D${i + 1}`, { f }])) } },
    s2: { ...emptySheet(), cells: { A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 }, A4: { v: 400 }, B1: { v: 1 }, B2: { v: 2 }, B3: { v: 3 }, B4: { v: 27 } } },
  },
});
const shown = (m, n = 2) => { const e = createEngine(m); return Array.from({ length: n }, (_, i) => e.show("s1", i, 3).text); };
const texts = (m, n = 2) => Array.from({ length: n }, (_, i) => m.sheets.s1.cells[`D${i + 1}`].f);

test("a range ends at the name, in capitals or not; a word of a LET is that word; A2:A goes to the end of its column", () => {
  // by hand: 10 + 20 + 30 = 60; 1 + 2 + 3 = 6; A2:A 2 + 3 + 900 = 905; x is Costs!A2, so 10 + 20 = 30
  const f = ["=SUM(Costs!A1:End)", "=SUM(A1:Tax)", "=SUM(costs!a1:END)", "=SUM(A2:A)", "=LET(x,Costs!A2,SUM(Costs!A1:x))", "=SUM(Costs!A1:B)"];
  assert.deepEqual(shown(book(f), 6), ["60", "6", "60", "905", "30", "493"]);
  // the same formulas in a book without the names: END is a column there, as in Google Sheets
  const e = createEngine(book(f, {}));
  assert.equal(e.show("s1", 0, 3).text, "493");
  assert.equal(createEngine(book()).evalText("=SUM(Costs!A1:End)", "s1", 9, 9), 60);
  assert.equal(createEngine(book()).evalText('=SUM(INDIRECT("Costs!A2:A"))', "s1", 9, 9), 450);
});

test("a name given later is where the range ends from then on", () => {
  const m = book(undefined, { Tax: names.Tax }), e = createEngine(m);
  const out = applySheetOps(m, [{ op: "name.set", name: "End", ref: "Costs!A3" }], { engine: e });
  e.rebuild();
  assert.equal(e.show("s1", 0, 3).text, "60");
  assert.equal(out.changed.book, true);
});

test("a name B isn't given while =SUM(A2:B) goes down to the end of column B: said, with a name that would do", () => {
  const no = (f, n, more = {}) => { const m = book([f], {}); Object.assign(m.sheets.s1, more); const was = clone(m); let said = null; try { applySheetOps(m, [{ op: "name.set", name: n, ref: "Costs!B2" }]); } catch (e) { said = e.message; assert.deepEqual(m, was); } return said; };
  assert.equal(no("=SUM(Costs!A2:B)", "B"), "B can't be a name: =SUM(Costs!A2:B) in D1 on “Sheet1” reads column B, and would go to the name instead: B_total would do");
  assert.match(no("=SUM(A2:$B)", "b"), /^b can't be a name: =SUM\(A2:\$B\) in D1/);
  assert.match(no("=1", "B", { cf: [{ id: "f1", range: "A1:A4", rule: { kind: "formula", value: "=A1=MAX(A$1:B)", at: "A1" } }] }), /the rule =A1=MAX\(A\$1:B\) on A1:A4/);
  // two letters are a column as far as the sheet is filled, a word beyond it is the name meant
  assert.match(no("=SUM(A2:AB)", "AB", { cells: { AC1: { v: 1 }, D1: { f: "=SUM(A2:AB)" } } }), /reads column AB/);
  for (const [f, n] of [["=SUM(Costs!A1:End)", "End"], ["=SUM(A2:AB)", "AB"], ["=SUM(A:B)", "B"], ["=SUM(A2:B9)", "B"], ["=SUM(A2:BB)", "B"], ['="A2:B"&1', "B"], ["=LET(B,A3,SUM(A2:B))", "B"], ["=SUM(A2:B)", "Total"]]) assert.equal(no(f, n), null, `${f} and ${n}`);
  // one that is there already can go elsewhere
  const m = book(["=SUM(Costs!A1:B)"], { B: "Costs!$A$3" }); applySheetOps(m, [{ op: "name.set", name: "B", ref: "Costs!A2" }]);
  assert.deepEqual(shown(m, 1), ["30"]);
});

test("rows and columns put in, taken out and moved, a tab renamed, a sort and a copy leave the name in the formula, and Undo gives back what was there", () => {
  for (const [ops, want, sums] of [
    [[{ op: "cols.insert", sheet: "s2", at: "B", count: 1 }], "=SUM(Costs!A1:End)", ["60", "6"]],
    [[{ op: "cols.insert", sheet: "s2", at: "A", count: 2 }], "=SUM(Costs!C1:End)", ["60", "6"]],
    [[{ op: "rows.insert", sheet: "s2", at: 1, count: 1 }], "=SUM(Costs!A2:End)", ["60", "6"]],
    [[{ op: "rows.insert", sheet: "s2", at: 2, count: 1 }, { op: "cells.set", sheet: "s2", at: "A2", values: [[5]] }], "=SUM(Costs!A1:End)", ["65", "6"]],
    [[{ op: "cols.delete", sheet: "s2", at: "B", count: 1 }], "=SUM(Costs!A1:End)", ["60", "6"]],
    [[{ op: "cols.move", sheet: "s2", at: "A", count: 1, to: "C" }], "=SUM(Costs!B1:End)", ["60", "6"]],
    [[{ op: "sheet.rename", sheet: "s2", name: "Costs 2026" }], "=SUM('Costs 2026'!A1:End)", ["60", "6"]],
  ]) {
    const m = book(), was = clone(m), { undo } = applySheetOps(m, clone(ops)), what = JSON.stringify(ops);
    assert.equal(m.sheets.s1.cells.D1.f, want, what);
    assert.deepEqual(shown(m), sums, what);
    applySheetOps(m, undo);
    assert.deepEqual([texts(m), shown(m), m.book.names], [texts(was), shown(was), was.book.names], `Undo of ${what}`);
  }
  // copied down: its first cell moves, the name stays
  const m = book();
  applySheetOps(m, [{ op: "cells.copy", sheet: "s1", from: "D2", to: "E3" }]);
  assert.equal(m.sheets.s1.cells.E3.f, "=SUM(B2:Tax)");
  // the rows of the list sorted: its total stays what it was
  const n = book(["=SUM(A1:Tax)"]), e = createEngine(n), plan = planSort(n, "s1", { r1: 0, c1: 0, r2: 2, c2: 0 }, 0, true, { value: (r, c) => e.value("s1", r, c), engine: e, force: true });
  applySheetOps(n, plan.ops);
  assert.deepEqual([texts(n, 1), shown(n, 1)], [["=SUM(A1:Tax)"], ["6"]]);
});

test("the name gone (its cell, its tab or the name itself deleted): the total says #NAME?, never the sum up to column END, and is right again after Undo or with a new End", () => {
  for (const [ops, want] of [
    [[{ op: "name.remove", name: "End" }], ["#NAME?", "6"]],
    [[{ op: "rows.delete", sheet: "s2", at: 3, count: 1 }], ["#NAME?", "6"]],
    [[{ op: "rows.delete", sheet: "s1", at: 3, count: 1 }], ["60", "#NAME?"]],
    [[{ op: "sheet.add", name: "Other", id: "s3" }, { op: "name.set", name: "End", ref: "Other!A3" }, { op: "sheet.delete", sheet: "s3" }], ["#NAME?", "6"]],
  ]) {
    const m = book(), was = clone(m), { undo } = applySheetOps(m, clone(ops)), what = JSON.stringify(ops);
    assert.deepEqual(shown(m), want, what);
    applySheetOps(m, undo);
    assert.deepEqual([texts(m), shown(m), m.book.names], [texts(was), shown(was), was.book.names], `Undo of ${what}`);
  }
  const m = book();
  applySheetOps(m, [{ op: "name.remove", name: "End" }, { op: "cols.insert", sheet: "s2", at: "B", count: 1 }, { op: "name.set", name: "End", ref: "Costs!A2" }]);
  assert.deepEqual(shown(m), ["30", "6"]);
});

test("an edit written before somebody else's column, and an Undo asked for on the server, keep the name too", () => {
  const m = book(), mine = [{ op: "cells.set", sheet: "s1", at: "F1", values: [["=SUM(Costs!B1:End)"]] }], theirs = [{ op: "cols.insert", sheet: "s2", at: "B", count: 1 }];
  const moves = shiftsOf(theirs, m.book).map((x) => ({ ...x, seq: 1 }));
  applySheetOps(m, theirs);
  assert.equal(followOps(mine, moves, m.book).ops[0].values[0][0], "=SUM(Costs!C1:End)");
  // two formulas cleared, then a column put in by somebody else: what brings them back is carried past it
  const d = book(), { undo } = applySheetOps(d, [{ op: "cells.clear", sheet: "s1", range: "D1:D2" }]), back = movedBy(d, clone(undo), moves[0]);
  applySheetOps(d, theirs);
  applySheetOps(d, back);
  assert.deepEqual([texts(d), shown(d)], [["=SUM(Costs!A1:End)", "=SUM(A1:Tax)"], ["60", "6"]]);
});

test("to Excel and back: the name stands in the formula there, and a file that comes back reads as the same formula", () => {
  const m = book(["=SUM(Costs!A1:End)", "=SUM(A1:Tax)", "=SUM(A2:A)"]), e = createEngine(m), back = readXlsx(xlsx(m, { value: e.value, engine: e }));
  assert.deepEqual(texts(back, 3), ["=SUM(Costs!A1:End)", "=SUM(A1:Tax)", "=SUM(A2:A$1048576)"]);
  assert.deepEqual(shown(back, 3), ["60", "6", "905"]);
  // a column put in here since it went out: the same formula still, not one she changed
  const here = book();
  applySheetOps(here, [{ op: "cols.insert", sheet: "s2", at: "B", count: 1 }]);
  assert.deepEqual(matchBooks(book(), here).tabs.get("s1").cells, []);
});

test("on the hosted site the total is the same, and stays it with a column put in", async (t) => {
  const ann = hosted(t).person("ann"), at = `/api/artifacts/${await ann.make("sheet")}/sheet`;
  const ops = async (list) => { const r = await ann.call("POST", `${at}/ops`, { ops: list }); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  const total = async () => (await ann.call("GET", `${at}/values?sheet=Sheet1&range=C1:C1`)).body.rows[0][0];
  await ops([{ op: "sheet.add", name: "Costs" }]);
  await ops([{ op: "cells.set", sheet: "Costs", at: "A1", values: [[10, 1], [20, 2], [30, 3], [400, 27]] }, { op: "name.set", name: "End", ref: "Costs!A3" }]);
  await ops([{ op: "cells.set", sheet: "Sheet1", at: "C1", values: [["=SUM(Costs!A1:End)"]] }]);
  assert.equal(await total(), "60");
  await ops([{ op: "cols.insert", sheet: "Costs", at: "B", count: 1 }]);
  assert.equal(await total(), "60");
});
