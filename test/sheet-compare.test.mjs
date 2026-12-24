// Two versions of a sheet compared, as the version history marks them: cells changed with their old and new words,
// rows and columns put in or taken out (the rest not marked for it), a sort said as one, formulas that only moved with
// their row not changed, tabs put in and taken out. Big ones in a few milliseconds. Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareBooks, marksFor, cellText } from "../viewer/sheet-compare.js";
import { emptyBook, emptySheet, applySheetOps } from "../viewer/sheet-ops.js";

const book = (rows, name = "Stock") => {
  const b = { book: emptyBook(name), sheets: { s1: emptySheet() } };
  applySheetOps(b, [{ op: "cells.set", sheet: "s1", at: "A1", values: rows }]);
  return b;
};
const copy = (x) => JSON.parse(JSON.stringify(x));
const ops = (b, ...o) => { const c = copy(b); applySheetOps(c, o.map((x) => ({ sheet: "s1", ...x }))); return c; };
const ROWS = [["Item", "Qty", "Price"], ["Pens", 59, 2], ["Pads", 36, 3], ["Ink", 4, 9], ["Tape", 41, 1], ["Glue", 66, 4]];

test("a cell changed: its old and new words, nothing else marked", () => {
  const a = book(ROWS), b = ops(a, { op: "cells.set", at: "B3", values: [[20]] });
  const c = compareBooks(a, b), t = c.tabs[0];
  assert.equal(c.said, "a cell changed on “Stock”");
  assert.deepEqual(t.cells.map((d) => [d.ro, d.co, cellText(d.was), cellText(d.now)]), [[2, 1, "36", "20"]]);
  const m = marksFor(t, "newer");
  assert.deepEqual([...m.cells.keys()], ["B3"]);
  assert.equal(m.rows.size + m.cols.size + m.gapRows.size, 0);
});

test("a table under a title: most of a column's figures changed and a column put in beside it, the column is the same one, changed", () => {
  const a = book([["Stock report"], [], ...ROWS]);
  const b = ops(a, { op: "cells.set", at: "B4", values: [[60], [37], [5], [42], [67]] }, { op: "cells.set", at: "D3", values: [["Note"], ["agent"]] });
  const c = compareBooks(a, b), t = c.tabs[0];
  assert.deepEqual([t.cols.onlyO, t.cols.onlyN], [[], [3]]);
  assert.equal(c.said, "5 cells changed, a column put in on “Stock”");
});

test("a row put in and one taken out: only those, and the formulas under them that moved aren't changed", () => {
  const a = book([...ROWS, ["Total", "=SUM(B2:B6)", ""]]);
  for (let r = 2; r <= 6; r++) applySheetOps(a, [{ op: "cells.set", sheet: "s1", at: `D${r}`, values: [[`=B${r}*C${r}`]] }]);
  const b = ops(a, { op: "rows.insert", at: 3 }, { op: "cells.set", at: "A3", values: [["Clips", 12, 1]] }, { op: "rows.delete", at: 6 });
  const c = compareBooks(a, b), t = c.tabs[0];
  assert.deepEqual(t.rows.onlyN, [2]);
  assert.deepEqual(t.rows.onlyO, [4]);
  const m = marksFor(t, "newer");
  assert.deepEqual([...m.rows], [[2, "new"]]);
  assert.deepEqual([...m.gapRows].map(([r, g]) => [r, g.kind, g.n]), [[5, "gone", 1]]);
  // (D3 in a is D4 in b: =B3*C3 and =B4*C4, the same formula)
  assert.ok(!t.cells.some((d) => d.co === 3 && d.ro !== 6), JSON.stringify(t.cells));
  assert.match(c.said, /a row put in, a row taken out on “Stock”/);
  // the older side: the row taken out is marked there, the one put in is a gap
  const o = marksFor(t, "older");
  assert.deepEqual([...o.rows], [[4, "gone"]]);
  assert.deepEqual([...o.gapRows].map(([r, g]) => [r, g.kind]), [[2, "new"]]);
});

test("a sort says sorted and marks no row; an edit in a sorted tab is still a changed cell", () => {
  const a = book(ROWS), body = ROWS.slice(1).sort((x, y) => x[1] - y[1]);
  const b = book([ROWS[0], ...body]);
  let c = compareBooks(a, b);
  assert.equal(c.tabs[0].sorted, true);
  assert.equal(c.said, "rows sorted on “Stock”");
  assert.equal(c.tabs[0].cells.length, 0);
  assert.equal(marksFor(c.tabs[0], "newer").rows.size, 0);
  const e = ops(b, { op: "cells.set", at: "C2", values: [[10]] });
  c = compareBooks(a, e);
  assert.equal(c.tabs[0].cells.length, 1);
  assert.match(c.said, /a cell changed, rows sorted/);
});

test("a column put in and one taken out; a tab put in, one taken out, one renamed", () => {
  const a = book(ROWS);
  const b = ops(a, { op: "cols.insert", at: "B" }, { op: "cells.set", at: "B1", values: [["Shelf"], ["A"], ["A"], ["B"], ["C"], ["C"]] }, { op: "cols.delete", at: "D" });
  const t = compareBooks(a, b).tabs[0];
  assert.deepEqual(t.cols.onlyN, [1]);
  assert.deepEqual(t.cols.onlyO, [2]);
  assert.equal(t.cells.length, 0, JSON.stringify(t.cells));
  const x = copy(a);
  x.book.sheets.push({ id: "s2", name: "Orders" }); x.sheets.s2 = emptySheet();
  const y = copy(x);
  y.book.sheets = [{ id: "s2", name: "Orders 2025" }, { id: "s3", name: "Notes" }]; delete y.sheets.s1; y.sheets.s3 = emptySheet();
  assert.equal(compareBooks(x, y).said, "renamed from “Orders” on “Orders 2025”; tab “Notes” put in; tab “Stock” taken out");
});

test("12 tabs of 400 rows, a few changes in each: compared in well under half a second", () => {
  // (made as the cells themselves: row 50 put in, B200 changed, row 300 taken out)
  const line = (r) => [`Item ${r}`, r * 3, null, r % 7, `Note ${r % 13}`, r * 1.5, "x", r];
  const tab = (rows) => { const cells = {}; rows.forEach((row, r) => row.forEach((v, c) => { cells[`${"ABCDEFGH"[c]}${r + 1}`] = c === 2 ? { f: `=B${r + 1}*2` } : { v }; })); return { ...emptySheet(), cells }; };
  const base = Array.from({ length: 400 }, (_, r) => line(r));
  const next = [...base.slice(0, 49), ["New", 1, null, 0, "", 0, "", 0], ...base.slice(49)];
  next[199] = [...next[199]]; next[199][1] = 1;
  next.splice(299, 1);
  const a = { book: { ...emptyBook("T0"), sheets: [] }, sheets: {} }, b = { book: { ...emptyBook("T0"), sheets: [] }, sheets: {} };
  for (let k = 0; k < 12; k++) { a.book.sheets.push({ id: `s${k}`, name: `T${k}` }); b.book.sheets.push({ id: `s${k}`, name: `T${k}` }); a.sheets[`s${k}`] = tab(base); b.sheets[`s${k}`] = tab(next); }
  const t0 = performance.now();
  const c = compareBooks(a, b);
  const ms = performance.now() - t0;
  assert.ok(ms < 150, `${Math.round(ms)} ms`);
  for (const t of c.tabs) { assert.deepEqual(t.rows.onlyN, [49]); assert.deepEqual(t.rows.onlyO, [298]); assert.equal(t.cells.length, 1, JSON.stringify(t.cells.slice(0, 3))); }
  if (process.env.SHOW_MS) console.log("12 x 400", Math.round(ms));
});

test("very different lengths: 50,000 rows against 100,000, and 130,000 against 131,000, quick and without overflowing", () => {
  // (the rows only the longer one has, past the last row both have, all go after it: worked out once, not per row)
  const tab = (n) => { const cells = {}; for (let r = 0; r < n; r++) { cells[`A${r + 1}`] = { v: `Item ${r}` }; cells[`B${r + 1}`] = { v: r }; } return { ...emptySheet(), cells }; };
  const of = (n) => ({ book: { ...emptyBook("Long"), sheets: [{ id: "s1", name: "Long" }] }, sheets: { s1: tab(n) } });
  for (const [a, b] of [[50000, 100000], [130000, 131000]]) {
    const older = of(a), newer = of(b);
    const t0 = performance.now();
    const c = compareBooks(older, newer);
    for (const t of c.tabs) if (t.rows) { marksFor(t, "newer"); marksFor(t, "older"); }
    const ms = performance.now() - t0;
    assert.ok(ms < 3000, `${a} against ${b}: ${Math.round(ms)} ms`);
    const t = c.tabs[0];
    assert.equal(t.rows.onlyN.length, b - a);
    assert.equal(t.rows.onlyO.length, 0);
    assert.equal(t.cells.length, 0);
    if (process.env.SHOW_MS) console.log(`${a} x ${b}`, Math.round(ms));
  }
});
