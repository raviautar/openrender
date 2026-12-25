// A row written right under the data counts everywhere that named all of it: a sum, a chart, a colour rule, a pivot, a
// table, a named range, whoever writes it (typed, pasted, an agent, a file filled again). A total row, a note under the
// data and what names only some of the rows stay as they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import "../viewer/sheet-read.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { followOps } from "../viewer/sheet-follow.js";

function book(more = []) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Region", "Month", "Amount"], ["North", "Jan", 10], ["South", "Jan", 20], ["North", "Feb", 30], ["South", "Feb", 40]] },
    { op: "table.add", range: "A1:C5", name: "T" }, { op: "cells.set", at: "E1", values: [["=SUM(C2:C5)", "=SUM($C$3:$C$5)"]] },
    { op: "chart.add", type: "column", range: "B1:C5", title: "c" }, { op: "cf.add", range: "C2:C5", rule: { kind: "gt", value: 25 }, style: { fill: "#fdd" } },
    { op: "name.set", name: "Amounts", ref: "Sheet1!$C$2:$C$5" },
    { op: "pivot.add", from: "Sheet1!A1:C5", rows: ["Region"], values: [{ field: "Amount", by: "sum" }] }, ...more]);
  return m;
}
// the pivot's Total row, under its groups
const totalRow = (e, pid) => { let r = 1; while (r < 50 && e.value(pid, r, 0) !== "Total") r++; return r; };
const seen = (m) => {
  const e = createEngine(m), S = m.sheets.s1, pid = m.book.sheets.at(-1).id;
  return { table: S.tables[0].range, sum: e.value("s1", 0, 4), part: e.value("s1", 0, 5), chart: S.charts[0].range, cf: S.cf[0].range, name: m.book.names.Amounts, pivot: e.value(pid, totalRow(e, pid), 1) };
};
const grown = (sum, last = 6) => ({ table: `A1:C${last}`, sum, part: 90, chart: `B1:C${last}`, cf: `C2:C${last}`, name: `Sheet1!$C$2:$C$${last}`, pivot: sum });

test("a row typed or written by an agent under the data counts in the sum, the chart, the colours, the name, the pivot and the table", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "A6", values: [["East"]] }]);       // cell by cell, as typed
  applySheetOps(m, [{ op: "cells.set", at: "B6", values: [["Mar"]] }]);
  applySheetOps(m, [{ op: "cells.set", at: "C6", values: [[5]] }]);
  assert.deepEqual(seen(m), grown(105));
  // one undo takes the row back, and what grew with it
  const n = book(), { undo } = applySheetOps(n, [{ op: "cells.set", at: "A6", values: [["East", "Mar", 5]] }]);
  assert.deepEqual(seen(n), grown(105));
  applySheetOps(n, undo);
  assert.deepEqual(seen(n), { table: "A1:C5", sum: 100, part: 90, chart: "B1:C5", cf: "C2:C5", name: "Sheet1!$C$2:$C$5", pivot: 100 });
});

test("pasted rows count down to a total row under them; the total row itself, a note and a part of the rows don't grow anything", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.set", at: "A6", values: [["East", "Mar", 5], ["West", "Mar", 7], ["Total", "", "=SUM(C2:C7)"]] }]);
  assert.deepEqual(seen(m), grown(112, 7));
  for (const row of [["Total", "", "=SUM(C2:C5)"], ["Source: the shops, counted by hand in March"]]) {
    const n = book();
    applySheetOps(n, [{ op: "cells.set", at: "A6", values: [row] }]);
    assert.deepEqual(seen(n), { table: "A1:C5", sum: 100, part: 90, chart: "B1:C5", cf: "C2:C5", name: "Sheet1!$C$2:$C$5", pivot: 100 }, row[0]);
  }
});

test("a range filled from a file, filled again with more rows: the sum and the chart over it take them in", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const { results } = applySheetOps(m, [{ op: "source.add", at: "A1", kind: "file", name: "t.csv", values: [["Item", "Amt"], ["a", "1"], ["b", "2"], ["c", "3"]] }]);
  applySheetOps(m, [{ op: "cells.set", at: "E1", values: [["=SUM(B2:B4)"]] }, { op: "chart.add", type: "column", range: "A1:B4" }]);
  applySheetOps(m, [{ op: "source.fill", source: results[0].id, values: [["Item", "Amt"], ["a", "1"], ["b", "2"], ["c", "3"], ["d", "4"]] }]);
  assert.deepEqual([createEngine(m).value("s1", 0, 4), m.sheets.s1.charts[0].range], [10, "A1:B5"]);
});

test("a page's write says what could grow, and the growing is a step of its own: its undo keeps the row, and it says what grew", () => {
  const m = book(), was = { table: "A1:C5", sum: 100, part: 90, chart: "B1:C5", cf: "C2:C5", name: "Sheet1!$C$2:$C$5" };
  const { results } = applySheetOps(m, [{ op: "cells.set", at: "A6", values: [["East", "Mar", 5]], grow: false }]);
  assert.deepEqual(seen(m), { ...was, sum: 100, pivot: 100 });
  assert.deepEqual(results[0].grow, { rows: [[5, null]], written: [5] });
  const g = applySheetOps(m, [{ op: "ranges.grow", sheet: "s1", ...results[0].grow }]);
  assert.deepEqual(seen(m), grown(105));
  assert.deepEqual(g.results[0].rows, [5]);
  assert.deepEqual(g.results[0].grew.map((x) => x.kind + (x.at ? " " + x.at : "")).sort(), ["chart", "colours", "formula E1", "name", "pivot A1", "table"]);
  applySheetOps(m, g.undo);
  assert.deepEqual(seen(m), { ...was, sum: 105 - 5, pivot: 100 });
  assert.equal(m.sheets.s1.cells.A6.v, "East");
  // a note under the data: nothing could grow, so nothing does and nothing is said
  const n = book(), r = applySheetOps(n, [{ op: "cells.set", at: "A6", values: [["Source: the shops, checked by hand"]], grow: false }]).results[0];
  assert.deepEqual(applySheetOps(n, [{ op: "ranges.grow", sheet: "s1", ...r.grow }]).results[0].grew, []);
});

test("filled down under the data with the fill handle, the ranges grow as when typed; filled inside the data they don't", () => {
  const m = book();
  applySheetOps(m, [{ op: "cells.fill", from: "A5:C5", to: "A5:C7" }]);
  assert.deepEqual(seen(m), grown(100 + 40 + 40, 7));
  // a column of formulas filled down beside the rows that are there
  const n = book([{ op: "cells.set", at: "D2", values: [["=C2*2"]] }]);
  applySheetOps(n, [{ op: "cells.fill", from: "D2", to: "D2:D5" }]);
  assert.deepEqual(seen(n), { table: "A1:C5", sum: 100, part: 90, chart: "B1:C5", cf: "C2:C5", name: "Sheet1!$C$2:$C$5", pivot: 100 });
});

test("the growing step sent after someone put rows in above goes to where the rows are now; a sort leaves it as it is", () => {
  const m = book();
  const op = { op: "ranges.grow", sheet: "s1", rows: [[5, [0, 2]]], written: [5] };
  const ins = applySheetOps(book(), [{ op: "rows.insert", at: 2, count: 2 }]).changed.moves.map((x, i) => ({ seq: i + 1, ...x }));
  assert.deepEqual(followOps([op], ins, m.book).ops, [{ ...op, rows: [[7, [0, 2]]], written: [7] }]);
  const sort = applySheetOps(book(), [{ op: "sort", range: "A2:C5", by: [{ col: "C", desc: true }] }]).changed.moves.map((x, i) => ({ seq: i + 1, ...x }));
  assert.ok(sort.length);
  // a sort keeps every row where it is: the row under the data is still row 6, and growUnder checks it again where it lands
  assert.deepEqual(followOps([op], sort, m.book).ops, [op]);
});

test("2,000 rows pasted under 4,000: counted in a moment (it went through all of them for each: 20 s for 600)", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, row = (i) => [`O-${i}`, `Shop ${i % 50}`, i % 90];
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Order", "Shop", "Total"], ...Array.from({ length: 4000 }, (_, i) => row(i))], file: true }, { op: "cells.set", at: "E1", values: [["=SUM(C2:C4001)"]] }]);
  const t = performance.now(), out = applySheetOps(m, [{ op: "cells.set", at: "A4002", values: Array.from({ length: 2000 }, (_, i) => row(4000 + i)) }]);
  assert.ok(performance.now() - t < 3000, `${Math.round(performance.now() - t)} ms`);
  assert.equal(m.sheets.s1.cells.E1.f, "=SUM(C2:C6001)");
  assert.equal(out.results[0].rows.length, 2000);
});

// months as dates, years or week numbers over the columns, as many an Excel file has them
test("a row typed under columns named by a date, a year or a number counts like one under words", () => {
  const HEADS = { words: ["Jan", "Feb"], dates: ["2026-01-01", "2026-02-01"], years: [2025, 2026], weeks: [1, 2], formulas: ["2026-01-01", "=EDATE(B1,1)"] };
  for (const [kind, h] of Object.entries(HEADS)) for (const two of [false, true]) {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, k = two ? 1 : 0, R = (t) => t.replace(/(?<=[A-Z])\d/g, (n) => +n + k);
    if (two && kind === "words") continue;   // two lines of words are names and the first row, as before
    applySheetOps(m, [...(two ? [{ op: "cells.set", at: "B1", values: [["=B2*1", "=C2*1"]] }] : []), { op: "cells.set", at: R("A1"), values: [["Post", h[0], h[1].toString().startsWith("=") ? R(h[1]) : h[1]], ["Rent", 100, 110], ["Gas", 20, 21], ["Bus", 5, 6]] },
      ...(kind === "dates" || kind === "formulas" ? [{ op: "cells.format", range: R("B1:C1"), fmt: "mmm yy" }] : []), { op: "cells.set", at: R("F1"), values: [[R("=SUM(B2:B4)"), R("=SUM(C2:C4)"), R("=SUM(B3:B4)")]] }, { op: "sheet.add", id: "s2", name: "Year" }, { op: "cells.set", sheet: "s2", at: "A1", values: [[R("=SUM(Sheet1!B2:C4)")]] },
      { op: "cf.add", sheet: "s1", range: R("B2:C4"), rule: { kind: "gt", value: 50, fill: "#fde2e2" } }]);
    for (const [c, v] of [["A", "Water"], ["B", 7], ["C", 8]]) applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: `${c}${5 + k}`, values: [[v]] }]);
    const S = m.sheets.s1, f = (a) => S.cells[R(a)].f, where = `${kind}${two ? ", two lines" : ""}`;
    assert.deepEqual([f("F1"), f("G1"), f("H1"), m.sheets.s2.cells.A1.f, S.cf[0].range], ["=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(B3:B4)", "=SUM(Sheet1!B2:C5)", "B2:C5"].map(R), where);
    // one put in right under the names is counted as well
    applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: R("A7"), values: [["Total", R("=SUM(B2:B5)")]] }, { op: "rows.insert", sheet: "s1", at: 2 + k, count: 1, widen: true }]); assert.equal(S.cells[R("B8")].f, R("=SUM(B2:B6)"), where);
  }
  // figures without names: a sum that leaves out the first goes on leaving it out
  const n = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(n, [{ op: "cells.set", at: "A1", values: [[50], [100], [200], [300]] }, { op: "cells.set", at: "C1", values: [["=SUM(A2:A4)"]] }, { op: "cells.set", at: "A5", values: [[7]] }]); assert.equal(n.sheets.s1.cells.C1.f, "=SUM(A2:A4)");
});
