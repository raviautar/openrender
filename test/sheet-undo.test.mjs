// Undo in sheets takes back the person's own change and nothing an agent or someone else did meanwhile.
import test from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, shiftSteps, emptyBook, emptySheet, SheetOpError } from "../viewer/sheet-ops.js";
import { followOps } from "../viewer/sheet-follow.js";

const clone = (v) => JSON.parse(JSON.stringify(v));
function book() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", at: "A1", values: [["Day", "km"], ["Mon", 1], ["Tue", 2], ["Wed", 3], ["Sum", "=SUM(B2:B4)"]] },
    { op: "sheet.add", name: "Plan", id: "s2" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B5"], ["=Sheet1!B3"]] },
    { op: "chart.add", id: "c1", type: "bar", range: "A1:B4" },
    { op: "name.set", name: "Runs", ref: "Sheet1!B2:B4" },
    { op: "merge", range: "D1:E2" }, { op: "merge", range: "D4:E5" },
    { op: "cf.add", id: "f1", range: "B2:B4", rule: { kind: "gt", value: 2 } },
  ]);
  return m;
}
const sorted = (m) => { const s = clone(m); for (const S of Object.values(s.sheets)) S.cells = Object.fromEntries(Object.entries(S.cells).sort()); return s; };

// Each op alone, undone, is as before; redone (the undo of the undo), as after; undone again, as before.
const OPS = {
  type: [{ op: "cells.set", at: "B2", values: [[9]] }],
  format: [{ op: "cells.format", range: "A1:B5", fmt: "0.00", style: { b: true } }],
  clear: [{ op: "cells.clear", range: "A1:B3", what: "all" }],
  "column width": [{ op: "cols.resize", at: "B", size: 200 }],
  "hide rows": [{ op: "rows.hide", at: 2, count: 2 }],
  freeze: [{ op: "freeze", rows: 1 }],
  merge: [{ op: "merge", range: "A1:B2" }],
  "merge over others": [{ op: "merge", range: "D1:E5" }],
  unmerge: [{ op: "unmerge", range: "D1:E2" }],
  "chart add": [{ op: "chart.add", id: "c2", type: "line", range: "A1:B4" }],
  "chart remove": [{ op: "chart.remove", chart: "c1" }],
  "chart edit": [{ op: "chart.update", chart: "c1", title: "Runs", w: 500 }],
  "table add": [{ op: "table.add", id: "t1", range: "A1:B4" }],
  "insert rows": [{ op: "rows.insert", at: 3, count: 2 }],
  "delete rows": [{ op: "rows.delete", at: 2, count: 3 }],
  "delete one row": [{ op: "rows.delete", at: 3 }],
  "insert columns": [{ op: "cols.insert", at: "B" }],
  "delete columns": [{ op: "cols.delete", at: "B" }],
  "delete merged columns": [{ op: "cols.delete", at: "D", count: 2 }],
  "add sheet": [{ op: "sheet.add", id: "s3", name: "New" }],
  "duplicate sheet": [{ op: "sheet.duplicate", sheet: "s1", id: "s3" }],
  "delete sheet": [{ op: "sheet.delete", sheet: "s1" }],
  rename: [{ op: "sheet.rename", sheet: "s1", name: "Runs log" }],
  move: [{ op: "sheet.move", sheet: "s1", to: 1 }],
  hide: [{ op: "sheet.hide", sheet: "s2" }],
  protect: [{ op: "sheet.protect", sheet: "s1" }],
  "name set": [{ op: "name.set", name: "Km", ref: "Sheet1!B1" }],
  "name remove": [{ op: "name.remove", name: "Runs" }],
  locale: [{ op: "book.update", locale: "nl-NL", timeZone: "Europe/Amsterdam" }],
  "cf remove": [{ op: "cf.remove", id: "f1" }],
  "protect range": [{ op: "protect.range", range: "A1:B1" }],
  "cut and paste": [{ op: "cells.copy", from: "B2:B4", to: "F2", cut: true }],
  pivot: [{ op: "pivot.add", id: "pv", from: "Sheet1!A1:B4", rows: ["Day"], values: [{ field: "km", by: "sum" }] }],
  mix: [{ op: "cells.set", at: "B2", values: [[30]] }, { op: "rows.insert", at: 3, count: 2 }, { op: "cells.set", at: "A3", values: [["new"]] },
    { op: "sheet.add", name: "N", id: "s3" }, { op: "cells.set", sheet: "s3", at: "A1", values: [[1]] }, { op: "cols.delete", at: "A" }, { op: "cols.resize", at: "A", size: 50 }],
};
for (const [name, ops] of Object.entries(OPS)) test(`undo and redo: ${name}`, () => {
  const m = book(), before = sorted(m);
  const done = applySheetOps(m, ops), after = sorted(m);
  assert.notDeepEqual(after, before);
  const back = applySheetOps(m, clone(done.undo));
  assert.deepEqual(sorted(m), before);
  const redo = applySheetOps(m, clone(back.undo));
  assert.deepEqual(sorted(m), after);
  applySheetOps(m, clone(redo.undo));
  assert.deepEqual(sorted(m), before);
});

test("a sheet's language changed and undone: TEXT gives the names of days it gave, in a new sheet and in one from before", () => {
  for (const words of ["nl-NL", undefined]) {
    const m = book(); m.book.locale = "nl-NL"; if (words) m.book.words = words;
    const was = clone(m.book), done = applySheetOps(m, [{ op: "book.update", locale: "de-DE" }]);
    assert.equal(m.book.words, "de-DE");
    applySheetOps(m, clone(done.undo)); assert.deepEqual(m.book, was);
  }
});

test("undo leaves what someone else did meanwhile: other cells, charts and tabs", () => {
  for (const mine of [[{ op: "cols.resize", at: "B", size: 200 }], [{ op: "chart.add", id: "c2", type: "line", range: "A1:B4" }], [{ op: "chart.update", chart: "c1", w: 700 }], [{ op: "sheet.rename", sheet: "s1", name: "Log" }], [{ op: "sheet.add", id: "s9", name: "Mine" }], [{ op: "rows.insert", at: 2 }], [{ op: "sheet.move", sheet: "s1", to: 1 }]]) {
    const theirs = [
      { op: "cells.set", sheet: "s1", at: "H9", values: [["agent"]] }, { op: "cells.set", sheet: "s2", at: "C3", values: [["agent"]] },
      { op: "cols.resize", sheet: "s1", at: "C", size: 77 }, { op: "chart.update", sheet: "s1", chart: "c1", title: "Theirs" },
      { op: "sheet.add", id: "ag", name: "Agent" }, { op: "cells.set", sheet: "ag", at: "A1", values: [[5]] },
    ];
    const m = book();
    const out = applySheetOps(m, mine);
    applySheetOps(m, theirs);
    applySheetOps(m, out.undo);
    const want = book();
    applySheetOps(want, theirs);
    if (mine[0].op === "rows.insert") { delete want.sheets.s1.cells.H9; want.sheets.s1.cells.H8 = { v: "agent" }; }
    assert.deepEqual(sorted(m), sorted(want), mine[0].op);
  }
});

test("undo in a cell someone else changed keeps their value and takes back only my part", () => {
  const m = book();
  const typed = applySheetOps(m, [{ op: "cells.set", at: "B2", values: [[9]] }]);
  applySheetOps(m, [{ op: "cells.set", at: "B2", values: [[50]] }]);
  const r = applySheetOps(m, typed.undo);
  assert.equal(m.sheets.s1.cells.B2.v, 50);
  assert.equal(r.changed.sheets.size, 0);
  const bold = applySheetOps(m, [{ op: "cells.format", range: "B2", style: { b: true } }]);
  applySheetOps(m, [{ op: "cells.set", at: "B2", values: [["=1+1"]] }, { op: "cells.format", range: "B2", style: { fill: "#fff" } }]);
  applySheetOps(m, bold.undo);
  assert.deepEqual(m.sheets.s1.cells.B2, { f: "=1+1", s: { fill: "#fff" } });
  const fresh = applySheetOps(m, [{ op: "cells.set", at: "G1", values: [["me"]] }]);
  applySheetOps(m, [{ op: "cells.format", range: "G1", style: { i: true } }]);
  applySheetOps(m, fresh.undo);
  assert.deepEqual(m.sheets.s1.cells.G1, { s: { i: true } });
});

test("a value typed over the one that replaced my formula stays", () => {
  const m = book();
  const mine = applySheetOps(m, [{ op: "cells.set", at: "B5", values: [[6]] }]);
  applySheetOps(m, [{ op: "cells.set", at: "B5", values: [[7]] }]);
  applySheetOps(m, mine.undo);
  assert.deepEqual(m.sheets.s1.cells.B5, { v: 7 });
});

test("undo of added rows or an added tab is refused once someone else put something in it", () => {
  const m = book();
  const rows = applySheetOps(m, [{ op: "rows.insert", at: 2, count: 2 }]);
  applySheetOps(m, [{ op: "cells.set", at: "A3", values: [["agent"]] }]);
  const kept = clone(m);
  assert.throws(() => applySheetOps(m, rows.undo), (e) => e instanceof SheetOpError && /added rows/.test(e.message));
  assert.deepEqual(m, kept);
  const tab = applySheetOps(m, [{ op: "sheet.add", id: "s3", name: "New" }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s3", at: "A1", values: [["agent"]] }]);
  assert.throws(() => applySheetOps(m, tab.undo), /changed since/);
  assert.equal(m.sheets.s3.cells.A1.v, "agent");
  const tab2 = applySheetOps(m, [{ op: "sheet.add", id: "s4", name: "Used" }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s2", at: "D1", values: [["=Used!A1"]] }]);
  assert.throws(() => applySheetOps(m, tab2.undo), /uses Used/);
});

test("a formula an agent wrote to a renamed tab follows the undo of the rename", () => {
  const m = book();
  const out = applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "Log" }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s2", at: "C1", values: [["=Log!B2*2"]] }]);
  applySheetOps(m, out.undo);
  assert.equal(m.sheets.s2.cells.C1.f, "=Sheet1!B2*2");
});

test("ops named like an object's own parts are unknown ops", () => {
  assert.throws(() => applySheetOps(book(), [{ op: "constructor" }]), /unknown op/);
});

test("undo goes to where my cells are after someone else put in or took out rows or columns", () => {
  const MINE = {
    type: [{ op: "cells.set", at: "B3", values: [[9], ["=B2+B5"]] }], width: [{ op: "cols.resize", at: "B", size: 200 }], height: [{ op: "rows.resize", at: 4, size: 50 }],
    chart: [{ op: "chart.update", chart: "c1", range: "A1:B3" }], merge: [{ op: "merge", range: "A7:B8" }], table: [{ op: "table.add", id: "t1", range: "A1:B4" }],
    rows: [{ op: "rows.insert", at: 4 }], gone: [{ op: "rows.delete", at: 4 }], name: [{ op: "name.set", name: "Km", ref: "Sheet1!B2:B4" }], other: [{ op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B4"]] }],
    cf: [{ op: "cf.remove", id: "f1" }], rename: [{ op: "sheet.rename", sheet: "s1", name: "Log" }],
  };
  for (const theirs of [[{ op: "rows.insert", sheet: "s1", at: 2, count: 3 }], [{ op: "rows.delete", sheet: "s1", at: 2 }], [{ op: "cols.insert", sheet: "s1", at: "A" }]]) {
    for (const [name, mine] of Object.entries(MINE)) {
      const m = book();
      const done = applySheetOps(m, mine);
      const { changed } = applySheetOps(m, theirs);
      const step = { undo: done.undo };
      for (const sh of changed.shifts) shiftSteps(m, [step], sh);
      applySheetOps(m, clone(step.undo));
      const want = book();
      applySheetOps(want, theirs);
      assert.deepEqual(sorted(m), sorted(want), `${name}, after ${theirs[0].op}`);
    }
  }
});

test("undo brings back a removed table whose place another one had taken", () => {
  const m = book();
  applySheetOps(m, [{ op: "table.add", id: "t1", range: "A1:B4" }, { op: "table.add", id: "t2", range: "A7:B9" }]);
  const before = sorted(m);
  const done = applySheetOps(m, [{ op: "table.remove", table: "t1" }, { op: "table.update", table: "t2", range: "A1:B3" }]);
  applySheetOps(m, clone(done.undo));
  assert.deepEqual(sorted(m), before);
});

// Steps of mine with someone else's ops between them, then all of mine undone: what is left is theirs alone.
function undoneAround(steps, theirs, start = book()) {
  const m = start, mine = [];
  for (const ops of steps) mine.push({ undo: applySheetOps(m, ops).undo });
  const names = new Map(m.book.sheets.map((s) => [s.id, s.name])), at = clone({ book: m.book });
  const { changed } = applySheetOps(m, theirs);
  for (const move of [...changed.shifts, ...m.book.sheets.filter((s) => names.has(s.id) && names.get(s.id) !== s.name).map((s) => ({ sheet: s.id, from: names.get(s.id), to: s.name }))]) shiftSteps(at, mine, move);
  for (const s of mine.reverse()) applySheetOps(m, clone(s.undo));
  return sorted(m);
}
const only = (theirs) => { const m = book(); applySheetOps(m, theirs); return sorted(m); };

test("undo of several steps finds their cells when someone else's rows land below or among rows I put in or took out", () => {
  const type = [{ op: "cells.set", sheet: "s1", at: "A4", values: [["mine", "=SUM(B2:B3)"]] }];
  // mine: A4, then a row above it, so it is A5; theirs: a row right below it
  assert.deepEqual(undoneAround([type, [{ op: "rows.insert", sheet: "s1", at: 1 }]], [{ op: "rows.insert", sheet: "s1", at: 6 }]), only([{ op: "rows.insert", sheet: "s1", at: 5 }]));
  // mine: A4, then rows 2 and 3 gone, so it is A2; theirs: the row below it gone, or the one above and it
  const gone = [type, [{ op: "rows.delete", sheet: "s1", at: 2, count: 2 }]];
  assert.deepEqual(undoneAround(gone, [{ op: "rows.delete", sheet: "s1", at: 3 }]), only([{ op: "rows.delete", sheet: "s1", at: 5 }]));
  assert.equal(undoneAround(gone, [{ op: "rows.delete", sheet: "s1", at: 1, count: 2 }]).sheets.s1.cells.A1.v, "Mon");
  // theirs among rows I put in: mine go, theirs stays, also an empty one
  const three = [[{ op: "rows.insert", sheet: "s1", at: 3, count: 3 }]];
  const among = undoneAround(three, [{ op: "rows.insert", sheet: "s1", at: 4 }, { op: "cells.set", sheet: "s1", at: "A4", values: [["agent"]] }]);
  assert.deepEqual([2, 3, 4].map((r) => among.sheets.s1.cells["A" + r].v), ["Mon", "agent", "Tue"]);
  // one of them taken out by someone else: the other two go
  assert.deepEqual(undoneAround(three, [{ op: "rows.delete", sheet: "s1", at: 3 }]), only([]));
});

test("undo after someone else moved rows: frozen rows, a deleted tab's formulas and charts", () => {
  const rows = [{ op: "rows.insert", sheet: "s1", at: 2 }];
  assert.deepEqual(undoneAround([[{ op: "freeze", sheet: "s1", rows: 3 }]], rows), only(rows));
  const m = book();
  applySheetOps(m, [{ op: "chart.add", sheet: "s2", id: "c9", type: "bar", range: "Sheet1!A1:B4" }]);
  const want = clone(m);
  applySheetOps(want, rows);
  assert.deepEqual(undoneAround([[{ op: "sheet.delete", sheet: "s2" }]], rows, m), sorted(want));
});

test("undo works after someone else gave a tab another name", () => {
  const theirs = [{ op: "sheet.rename", sheet: "s1", name: "Log 2" }];
  assert.deepEqual(undoneAround([[{ op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B2*2"]] }], [{ op: "cells.clear", sheet: "s2", range: "A2" }], [{ op: "name.remove", name: "Runs" }]], theirs), only(theirs));
  assert.deepEqual(undoneAround([[{ op: "sheet.delete", sheet: "s2" }]], theirs), only(theirs));
});

test("a step of mine that landed after someone else's rows stays where it is, and the ones before it go along", () => {
  const m = book();
  const one = { undo: applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "C3", values: [["one"]] }]).undo };
  const two = { undo: applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "Log" }]).undo }, three = { undo: applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "C9", values: [["=Log!B3"]] }]).undo };
  shiftSteps(m, [one, two, three], { sheet: "s1", axis: "rows", at: 0, count: 2 }, 2);
  assert.deepEqual([one, three].map((s) => Object.keys(s.undo[0].was.cells)), [["C5"], ["C9"]]);
});

test("undo ops put back only what a sheet can hold", () => {
  const was = (part) => ({ op: "undo.sheet", sheet: "s1", was: part, now: {} });
  const bad = [
    was({ cols: { B: { w: "200px" } } }), was(JSON.parse('{"cols":{"__proto__":{"w":1}}}')), was({ rows: { zz: { h: 5 } } }), was({ frozen: { rows: "9" } }), was({ merges: { nope: true } }), was({ protectedRanges: { "A1:B2": 5 } }),
    was({ tables: { t: { id: "t", range: "nope" } } }), was({ tables: { t: { id: "t", range: "G1:H3", filters: { 0: { values: "x" } } } } }), was({ cf: { f: { id: "f", range: "A1:B2" } } }),
    was({ charts: { c: { id: "c", type: "bar", range: "A1:B3", at: "C1", w: "<b>" } } }), was({ charts: { c: { id: "c", type: "bar", range: "A1:B3", at: "nope" } } }), was({ charts: { c: "x" } }),
    { op: "undo.book", was: { sheets: { s1: { name: "a/b" } } }, now: { sheets: { s1: { name: "Sheet1" } } } }, { op: "undo.book", was: { names: { Foo: "nope" } }, now: {} }, { op: "undo.book", was: { locale: {} }, now: { locale: "en-US" } },
    JSON.parse('{"op":"undo.deleted","sheet":"__proto__","entry":{"name":"x"},"data":{}}'), { op: "sheet.add", id: "constructor" },
  ];
  for (const op of bad) { const m = book(), before = clone(m); assert.throws(() => applySheetOps(m, [op]), SheetOpError, JSON.stringify(op)); assert.deepEqual(m, before); }
  const m = book();
  applySheetOps(m, [{ op: "undo.book", was: { sheets: { s1: null } }, now: { sheets: { s1: { name: "Sheet1" } } } }]);
  assert.equal(m.book.sheets[0].name, "Sheet1");
});

test("rows someone deletes on both sides of the ones I deleted: the step before finds its cell", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, steps = [];
  const mine = (op) => steps.push({ undo: applySheetOps(m, [op]).undo });
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: Array.from({ length: 14 }, (_, i) => [`r${i + 1}`]) }]);
  mine({ op: "cells.set", at: "A12", values: [["mine"]] });
  mine({ op: "rows.delete", at: 6, count: 3 });
  for (const s of applySheetOps(m, [{ op: "rows.delete", at: 3, count: 6 }]).changed.shifts) shiftSteps(m, steps, s);
  for (const s of steps.reverse()) applySheetOps(m, s.undo);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => m.sheets.s1.cells[`A${i + 1}`]?.v), ["r1", "r2", "r6", "r7", "r8", "r12", "r13", "r14"]);
});

test("my deleted rows come back into every range they were in, whatever someone else deleted next to them", () => {
  const start = () => {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    applySheetOps(m, [
      { op: "cells.set", at: "A1", values: Array.from({ length: 10 }, (_, i) => [i + 1]) }, { op: "cells.set", at: "C1", values: [["=SUM(A2:A7)", "=SUM(A3:A7)"]] },
      { op: "sheet.add", id: "s2", name: "Plan" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=MAX(Sheet1!$A$2:$A$7)"]] }, { op: "chart.add", sheet: "s2", id: "c1", type: "bar", range: "Sheet1!A2:A7" },
      { op: "name.set", name: "Runs", ref: "Sheet1!$A$2:$A$7" }, { op: "cf.add", id: "f1", range: "A2:A7", rule: { kind: "gt", value: 2 } }, { op: "table.add", id: "t1", range: "F2:G7" },
      { op: "protect.range", range: "H2:H7", on: true }, { op: "merge", range: "J2:K7" },
    ]);
    return m;
  };
  const says = (m) => { const { s1, s2 } = m.sheets; return [s1.cells.C1?.f, s1.cells.D1?.f, s2.cells.A1.f, s2.charts[0].range, m.book.names, s1.cf.map((x) => x.range), s1.tables.map((x) => x.range), s1.protectedRanges, s1.merges]; };
  for (let a = 2; a <= 8; a++) for (let c = 1; c <= 3; c++) for (let b = 2; b <= 8; b++) for (let d = 1; d <= 4; d++) {
    const theirs = Array.from({ length: d }, (_, i) => b + i).filter((i) => i < a || i >= a + c).reverse();
    if (!theirs.length) continue;
    const m = start(), steps = [{ undo: applySheetOps(m, [{ op: "rows.delete", at: a, count: c }]).undo }], want = start();
    for (const r of theirs) for (const s of applySheetOps(m, [{ op: "rows.delete", at: r < a ? r : r - c }]).changed.shifts) shiftSteps(m, steps, s);
    for (const r of theirs) applySheetOps(want, [{ op: "rows.delete", at: r }]);
    // what is gone as a whole on their side of it stays gone
    const there = JSON.stringify(says(m)).includes("#REF!") || m.sheets.s1.tables.length === 0;
    applySheetOps(m, clone(steps[0].undo));
    if (!there) assert.deepEqual(says(m), says(want), `mine ${a} to ${a + c - 1}, theirs ${theirs}`);
  }
  // a range someone gave other cells since is theirs
  const m = start(), { undo } = applySheetOps(m, [{ op: "rows.delete", at: 2 }]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "C1", values: [["=SUM(A4:A5)"]] }]);
  applySheetOps(m, undo);
  assert.deepEqual([m.sheets.s1.cells.C1.f, m.sheets.s1.cells.D1.f], ["=SUM(A5:A6)", "=SUM(A3:A7)"]);
  assert.throws(() => applySheetOps(start(), [{ op: "undo.shift", sheet: "s1", axis: "rows", at: 2, count: 1, held: [{ sheet: "s1", kind: "cells", k: "C1", now: "=SUM(A2:A7)", was: "=1" }, { sheet: "s1", kind: "tables", k: "t1", now: "F2:G7", was: "x" }] }]), SheetOpError);
});

test("deleted columns, a sort and a new tab name meanwhile: the ranges come back whole", () => {
  const start = () => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[1, 2, 3, 4, 5], [5, 4, 3, 2, 1], ["", "", "", "", "", "=SUM(B1:D1)"], ["", "", "", "", "", "=MAX(B2:D2)"]] }, { op: "table.add", id: "t1", range: "B1:D3" }, { op: "filter.set", table: "t1", col: "D", values: ["4"] }]); return m; };
  const m = start(), steps = [{ undo: applySheetOps(m, [{ op: "cols.delete", at: "C" }]).undo }];
  for (const s of applySheetOps(m, [{ op: "cols.delete", at: "B" }]).changed.shifts) shiftSteps(m, steps, s);
  steps[0].undo = followOps(steps[0].undo, [{ sheet: "s1", at: 2, count: 2, c1: 0, c2: 3, order: [1, 0] }], m.book).ops;
  applySheetOps(m, [{ op: "sort", sheet: "s1", at: 2, c1: 0, c2: 3, order: [1, 0] }]);
  shiftSteps(m, steps, { sheet: "s1", from: "Sheet1", to: "Log" });
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "Log" }]);
  applySheetOps(m, clone(steps[0].undo));
  assert.deepEqual(["E3", "E4"].map((a) => m.sheets.s1.cells[a].f), ["=MAX(B1:C1)", "=SUM(B2:C2)"]);
  assert.deepEqual([m.sheets.s1.tables[0].range, m.sheets.s1.tables[0].filters], ["B1:C3", { 1: { values: ["4"] } }]);
});

test("a deleted tab undone back beside another one of its name: what read it reads it, not the other one", () => {
  const m = book();
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "Old" }, { op: "chart.add", sheet: "s2", id: "c9", type: "bar", range: "Old!A1:B4" }]);
  const { undo } = applySheetOps(m, [{ op: "sheet.delete", sheet: "s1" }]);
  applySheetOps(m, [{ op: "sheet.add", name: "Old", id: "s3" }, { op: "cells.set", sheet: "s3", at: "A1", values: [["=B1", 999]] }, { op: "cells.set", sheet: "s2", at: "C1", values: [["=Old!B1"]] }]);
  const back = applySheetOps(m, clone(undo));
  assert.deepEqual([m.sheets.s2.cells.A1.f, m.sheets.s2.cells.A2.f, m.sheets.s2.cells.C1.f, m.sheets.s2.charts[0].range, m.book.names.Runs], ["='Old 2'!B5", "='Old 2'!B3", "=Old!B1", "'Old 2'!A1:B4", "'Old 2'!$B$2:$B$4"]);
  applySheetOps(m, back.undo);
  assert.deepEqual([m.sheets.s2.cells.A1.f, m.sheets.s2.cells.C1.f], ["=#REF!", "=Old!B1"]);
});

test("the heights of thousands of rows are taken back in one go, not with a copy of all of them for each row", () => {
  const m = book(), S = m.sheets.s1, N = 3000;
  const { undo } = applySheetOps(m, [{ op: "rows.resize", at: 1, count: N, size: 40 }, { op: "cols.resize", at: "A", count: 9, size: 70 }]);
  const count = (fn) => { let n = 0, now = { rows: S.rows, cols: S.cols }; for (const k of ["rows", "cols"]) Object.defineProperty(S, k, { get: () => now[k], set: (v) => { n++; now[k] = v; }, enumerable: true, configurable: true }); try { return [fn(), n]; } finally { for (const k of ["rows", "cols"]) Object.defineProperty(S, k, { value: now[k], writable: true, enumerable: true, configurable: true }); } };
  const [back, made] = count(() => applySheetOps(m, undo));
  assert.deepEqual([Object.keys(S.rows).length, S.cols, made <= 4], [0, {}, true], `${made} copies`);
  const [, again] = count(() => applySheetOps(m, back.undo));
  assert.deepEqual([Object.keys(S.rows).length, S.rows[1], Object.keys(S.cols).length, again <= 4], [N, { h: 40 }, 9, true], `${again} copies`);
});
