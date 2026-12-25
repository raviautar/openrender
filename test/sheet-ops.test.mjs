// Sheet ops: a list applies all or none, the undo list puts things back, and the ops a person and an agent use most.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, normalizeSheet, emptyBook, emptySheet, SheetOpError, filteredRows, regionAround } from "../viewer/sheet-ops.js";
import { sheetText } from "../lib/sheet-text.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, chartSvg, withUnit } from "../viewer/sheet-chart.js";

function book(values) {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  if (values) applySheetOps(model, [{ op: "cells.set", at: "A1", values }]);
  return model;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const raw = (m, a, sid = "s1") => { const c = m.sheets[sid].cells[a]; return c ? (c.f ?? c.v) : undefined; };
const DATA = [["Day", "Run km", "Swim m"], ["Mon", 3, 1500], ["Tue", 8, 0], ["Wed", 5, 200], ["Thu", 10, 800], ["Total", "=SUM(B2:B5)", "=SUM(C2:C5)"]];

test("a list of ops applies all or none", () => {
  const m = book(DATA);
  const before = clone(m);
  assert.throws(() => applySheetOps(m, [
    { op: "cells.set", at: "A10", values: [["kept?"]] },
    { op: "rows.insert", at: 2 },
    { op: "sheet.add", name: "New" },
    { op: "merge", range: "A1" },
  ]), (e) => e instanceof SheetOpError && /merge two or more cells/.test(e.message));
  assert.deepEqual(m, before);
  assert.throws(() => applySheetOps(m, [{ op: "cells.set", at: "B2", values: [[1]] }, { op: "nope" }]), /unknown op "nope"/);
  assert.deepEqual(m, before);
});

test("the undo list puts back cells, structure and the book", () => {
  const m = book(DATA);
  const before = clone(m);
  const out = applySheetOps(m, [
    { op: "cells.set", at: "B2", values: [[30]] },
    { op: "rows.insert", at: 3, count: 2 },
    { op: "sheet.add", name: "Notes", id: "s2" },
    { op: "cells.format", range: "A1:C1", style: { b: true } },
  ]);
  assert.equal(raw(m, "B8"), "=SUM(B2:B7)");
  applySheetOps(m, out.undo);
  assert.deepEqual(m.sheets.s1, before.sheets.s1);
  assert.deepEqual(m.book.sheets, before.book.sheets);
  assert.equal(m.sheets.s2, undefined);
});

test("cells.set reads input the way a person types it; raw keeps text", () => {
  const m = book([["12%", "$1,200", "2026-12-10", "=1+1", "'007", "TRUE"]]);
  assert.equal(raw(m, "A1"), 0.12);
  assert.equal(raw(m, "B1"), 1200);
  assert.equal(raw(m, "C1"), 46366);
  assert.equal(raw(m, "D1"), "=1+1");
  assert.equal(raw(m, "E1"), "007");
  assert.equal(raw(m, "F1"), true);
  assert.match(m.sheets.s1.cells.A1.fmt, /%/);
  applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["12%"]], raw: true }]);
  assert.equal(raw(m, "A2"), "12%");
});

test("the fill handle continues numbers, weekdays and months, and moves formulas", () => {
  const m = book([[1, "Mon", "Jan", "=A1*2"], [2]]);
  applySheetOps(m, [
    { op: "cells.fill", from: "A1:A2", to: "A1:A5" },
    { op: "cells.fill", from: "B1", to: "B1:B4" },
    { op: "cells.fill", from: "C1", to: "C1:C3" },
    { op: "cells.fill", from: "D1", to: "D1:D3" },
  ]);
  assert.deepEqual(["A3", "A4", "A5"].map((a) => raw(m, a)), [3, 4, 5]);
  assert.deepEqual(["B2", "B3", "B4"].map((a) => raw(m, a)), ["Tue", "Wed", "Thu"]);
  assert.deepEqual(["C2", "C3"].map((a) => raw(m, a)), ["Feb", "Mar"]);
  assert.deepEqual(["D2", "D3"].map((a) => raw(m, a)), ["=A2*2", "=A3*2"]);
});

test("copy moves formulas with it; cut leaves the source empty", () => {
  const m = book([[1, "=A1+1"]]);
  applySheetOps(m, [{ op: "cells.copy", from: "A1:B1", to: "A3" }]);
  assert.equal(raw(m, "B3"), "=A3+1");
  applySheetOps(m, [{ op: "cells.copy", from: "A3:B3", to: "D1", cut: true }]);
  assert.equal(raw(m, "E1"), "=D1+1");
  assert.equal(m.sheets.s1.cells.A3, undefined);
  // references to the cut cells, from elsewhere and from another sheet, follow them
  const n = book([[5, "=A1*2"]]);
  applySheetOps(n, [{ op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!A1+1"]] }, { op: "cells.set", at: "C1", values: [["=SUM(A1:A2)"]] }]);
  applySheetOps(n, [{ op: "cells.copy", from: "A1", to: "A5", cut: true }]);
  assert.equal(raw(n, "B1"), "=A5*2");
  assert.equal(raw(n, "A1", "s2"), "=Sheet1!A5+1");
  assert.equal(raw(n, "C1"), "=SUM(A1:A2)");
});

test("sorting a table keeps the header on top and the total row at the bottom", () => {
  const m = book(DATA);
  const t = applySheetOps(m, [{ op: "table.add", range: "A1:C6" }]).results[0];
  applySheetOps(m, [{ op: "sort", table: t.id, by: [{ col: "B", desc: true }] }]);
  assert.deepEqual([2, 3, 4, 5, 6].map((r) => raw(m, "A" + r)), ["Thu", "Tue", "Wed", "Mon", "Total"]);
  assert.equal(raw(m, "B6"), "=SUM(B2:B5)");
  const e = createEngine(m);
  assert.equal(e.value("s1", 5, 1), 26);
});

test("a filter by value, by condition and by text hides the rows that don't match", () => {
  const m = book(DATA.slice(0, 5));
  const t = applySheetOps(m, [{ op: "table.add", range: "A1:C5" }]).results[0];
  const e = createEngine(m);
  const hidden = () => [...filteredRows(m.sheets.s1, "s1", e.show)].map((r) => r + 1).sort();
  applySheetOps(m, [{ op: "filter.set", table: t.id, col: "C", test: "gt", value: 100 }]);
  assert.deepEqual(hidden(), [3]);
  applySheetOps(m, [{ op: "filter.set", table: t.id, col: "A", values: ["Mon", "Tue"] }]);
  assert.deepEqual(hidden(), [3, 4, 5]);
  applySheetOps(m, [{ op: "filter.clear", table: t.id }, { op: "filter.set", table: t.id, query: "we" }]);
  assert.deepEqual(hidden(), [2, 3, 5]);
  assert.throws(() => applySheetOps(m, [{ op: "filter.set", table: t.id, col: "B", test: "bigger" }]), /test is gt/);
});

test("a filter leaves the total at the bottom of its table", () => {
  const m = book([["Region", "Sales"], ["West", 1], ["East", 2], ["West", 3], ["Total", "=SUM(B2:B4)"]]);
  applySheetOps(m, [{ op: "table.add", id: "t1", range: "A1:B5" }, { op: "filter.set", table: "t1", col: "A", values: ["West"] }]);
  const e = createEngine(m);
  assert.deepEqual([...filteredRows(m.sheets.s1, "s1", e.show)], [2]);
});

test("merges, freeze, sizes, cell types and protection", () => {
  const m = book(DATA);
  applySheetOps(m, [
    { op: "merge", range: "E1:F1" },
    { op: "freeze", rows: 1, cols: 1 },
    { op: "cols.resize", at: "A", size: 140 },
    { op: "cells.format", range: "D2:D5", type: "checkbox" },
    { op: "cells.format", range: "E2", type: "dropdown", options: ["Open", { label: "Done", color: "#1fa67a" }] },
    { op: "protect.range", range: "A1:C1", on: true },
  ]);
  const S = m.sheets.s1;
  assert.deepEqual(S.merges, ["E1:F1"]);
  assert.deepEqual(S.frozen, { rows: 1, cols: 1, colsSet: true });      // colsSet: said, so a wide tab holds no column of its own
  assert.equal(S.cols.A.w ?? S.cols.A, 140);
  assert.equal(S.cells.D2.type, "checkbox");
  assert.deepEqual(S.cells.E2.options.map((o) => o.label ?? o), ["Open", "Done"]);
  assert.deepEqual(S.protectedRanges, ["A1:C1"]);
  applySheetOps(m, [{ op: "merge", range: "E1:G1" }]);
  assert.deepEqual(m.sheets.s1.merges, ["E1:G1"]);
});

test("a chart left without a place sits one empty column right of its table", () => {
  const m = book([["Planet", "Moons", "Day"], ["Earth", 1, "24 h"], ["Mars", 2, "24.6 h"]]);
  applySheetOps(m, [{ op: "table.add", range: "A1:C3" }]);
  const c = applySheetOps(m, [{ op: "chart.add", type: "bar", range: "A1:B3" }]).results[0];
  assert.equal(m.sheets.s1.charts.find((x) => x.id === c.id).at, "E1");
  applySheetOps(m, [{ op: "chart.update", chart: c.id, type: "line", title: "Moons", w: 500 }]);
  const after = m.sheets.s1.charts[0];
  assert.deepEqual([after.type, after.title, after.w, after.at], ["line", "Moons", 500, "E1"]);
  assert.throws(() => applySheetOps(m, [{ op: "chart.add", type: "gauge", range: "A1:B3" }]), /type is column, bar across, .* not "gauge"/);
});

test("sheets: add, rename, move, duplicate, hide and delete; the last sheet stays", () => {
  const m = book([[1, "=A1*2"]]);
  applySheetOps(m, [{ op: "sheet.add", name: "Two", id: "s2" }, { op: "sheet.duplicate", sheet: "s1", id: "s3" }]);
  assert.equal(m.book.sheets.length, 3);
  assert.equal(raw(m, "B1", "s3"), "=A1*2");
  applySheetOps(m, [{ op: "sheet.rename", sheet: "s2", name: "Data" }, { op: "sheet.move", sheet: "s2", to: 0 }, { op: "sheet.hide", sheet: "s3", hidden: true }]);
  assert.equal(m.book.sheets[0].name, "Data");
  assert.equal(m.book.sheets.find((s) => s.id === "s3").hidden, true);
  assert.throws(() => applySheetOps(m, [{ op: "sheet.rename", sheet: "s1", name: "data" }]), SheetOpError);
  applySheetOps(m, [{ op: "sheet.delete", sheet: "s2" }, { op: "sheet.delete", sheet: "s3" }]);
  assert.throws(() => applySheetOps(m, [{ op: "sheet.delete", sheet: "s1" }]), SheetOpError);
  assert.deepEqual(m.book.sheets.map((s) => s.id), ["s1"]);
});

test("a sheet's file holds one cell per line", () => {
  const m = book([["a", 1], ["=B1*2"]]);
  const text = sheetText(m.sheets.s1);
  const lines = text.split("\n").filter((l) => /"(A1|B1|A2)"/.test(l));
  assert.equal(lines.length, 3);
  assert.deepEqual(JSON.parse(text).cells.A2, m.sheets.s1.cells.A2);
});

test("charts leave out total rows, for every chart type; a running total stays in", () => {
  const m = book([["Day", "Run km", "Pace"], ["Mon", 3, 6], ["Tue", 8, 5], ["Wed", 5, 7], ["Total", "=SUM(B2:B4)", "=AVERAGE(C2:C4)"]]);
  applySheetOps(m, [{ op: "table.add", range: "A1:C5" }]);
  const e = createEngine(m);
  for (const type of ["bar", "column", "stacked", "line", "area", "pie", "scatter"]) {
    const c = applySheetOps(m, [{ op: "chart.add", type, range: "A1:C5" }]).results[0];
    const ch = m.sheets.s1.charts.find((x) => x.id === c.id);
    const d = chartData(e, "s1", ch.range, null, m.sheets.s1);
    assert.deepEqual(d.labels, ["Mon", "Tue", "Wed"], type);
    assert.deepEqual(d.series.map((x) => x.values), [[3, 8, 5], [6, 5, 7]], type);
  }
  // without the sheet (an old caller), the rows are all there
  assert.equal(chartData(e, "s1", "A1:C5").labels.length, 4);
  // a running total is data: each row adds one cell to the one above
  const r = book([["Day", "km", "So far"], ["Mon", 3, "=B2"], ["Tue", 8, "=C2+B3"], ["Wed", 5, "=C3+B4"]]);
  assert.deepEqual(chartData(createEngine(r), "s1", "A1:C4", null, r.sheets.s1).series[1].values, [3, 11, 16]);
});

test("a chart of data rows has no header; a word over years is one", () => {
  const m = book([["Item", "Q1"], ["Salaries", 120000], ["Rent", 9200], ["Region", 2025], ["North", 4]]);
  const e = createEngine(m);
  const d = chartData(e, "s1", "A2:B3");
  assert.equal(d.head, false);
  assert.deepEqual(d.labels, ["Salaries", "Rent"]);
  assert.deepEqual(d.series[0].values, [120000, 9200]);
  assert.equal(chartData(e, "s1", "A1:B3").head, true);
  const y = chartData(e, "s1", "A4:B5");
  assert.equal(y.head, true);
  assert.equal(y.series[0].name, "2025");
});

test("a chart's axis and tips show the cells' money sign or percent", () => {
  const m = book([["Item", "Budget", "Share"], ["Salaries", "$120,000", "60%"], ["Rent", "$9,200", "5%"], ["Ads", "-$4,000", "35%"]]);
  const e = createEngine(m);
  assert.equal(chartData(e, "s1", "A1:B4").unit, "$");
  assert.equal(chartData(e, "s1", "A1:A4").unit, "");
  const both = chartData(e, "s1", "A1:C4");
  assert.equal(both.unit, "", "money and percent together: no unit on the axis");
  assert.deepEqual(both.series.map((s) => s.unit), ["$", "%"], "each series keeps its own");
  assert.match(chartSvg({ type: "bar" }, both, { w: 400, h: 240 }), /Share · Ads: 35%/);
  assert.equal(chartData(e, "s1", "C1:C4").unit, "%");
  assert.match(chartSvg({ type: "bar" }, chartData(e, "s1", "A1:B4"), { w: 400, h: 240 }), />\$100K<\/text>/); assert.match(chartSvg({ type: "bar" }, chartData(e, "s1", "A1:B4"), { w: 400, h: 240 }), /Salaries: \$120K</);
  assert.equal(chartData(createEngine(book([["Item", "Q1"], ["Salaries", 120000], ["Rent", "$9,200"]])), "s1", "A1:B3").unit, "$", "a bare number among $ ones");
  assert.equal(withUnit(-4000, "$"), "-$4,000");
  assert.equal(withUnit(0.35, "%"), "35%");
  assert.equal(withUnit(0.07, "%"), "7%");
});

test("a second chart of the same data goes under the first, not on it", () => {
  const m = book([["Item", "Q1"], ["Salaries", 120000], ["Rent", 9200]]);
  const a = applySheetOps(m, [{ op: "chart.add", type: "bar", range: "A1:B3" }]).results[0];
  const b = applySheetOps(m, [{ op: "chart.add", type: "column", range: "A1:B3" }]).results[0];
  const at = (id) => m.sheets.s1.charts.find((c) => c.id === id).at;
  assert.equal(at(a.id), "D1");
  assert.equal(at(b.id), "D13");
});

test("the fill handle passes over the rows a filter hides", () => {
  const m = book([[1], [2], ["hidden"], [null], ["hidden too"], [null]]);
  applySheetOps(m, [{ op: "cells.fill", from: "A1:A2", to: "A1:A6", skip: [3, 5] }]);
  assert.deepEqual(["A1", "A2", "A3", "A4", "A5", "A6"].map((a) => raw(m, a)), [1, 2, "hidden", 3, "hidden too", 4]);
  const x = book([["=B1*2", 5], ["keep", 6], [null, 7]]);
  applySheetOps(x, [{ op: "cells.fill", from: "A1", to: "A1:A3", skip: [2] }]);
  assert.deepEqual(["A2", "A3"].map((a) => raw(x, a)), ["keep", "=B3*2"]);
});

test("a block copied with a filter on leaves the hidden rows behind, also pasted over itself", () => {
  const m = book([[1], ["hidden"], [3], ["=A3+1"]]);
  applySheetOps(m, [{ op: "cells.copy", from: "A1:A4", to: "A3", skip: [2] }]);
  assert.deepEqual(["A1", "A2", "A3", "A4", "A5"].map((a) => raw(m, a)), [1, "hidden", 1, 3, "=A4+1"]);
});

test("a sort goes by the values the ops before it in the same batch leave, and a refused batch leaves the engine as it was", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[1], [2], [3]] }]);
  const engine = createEngine(m);
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[9], ["=4+4"], [7]] }, { op: "sort", range: "A1:A3", by: [{ col: "A" }] }], { engine });
  assert.deepEqual(["A1", "A2", "A3"].map((a) => m.sheets.s1.cells[a].v ?? m.sheets.s1.cells[a].f), [7, "=4+4", 9]);
  engine.rebuild();
  assert.throws(() => applySheetOps(m, [{ op: "cells.set", at: "A1", values: [[100]] }, { op: "sort", range: "A1:A3", by: [{ col: "A" }] }, { op: "merge", range: "A1" }], { engine }));
  assert.equal(engine.value("s1", 0, 0), 7);
});

test("rows and columns put in never push cells off the sheet, and a chart or table that would go is gone, not broken", () => {
  const m = book([[1, 2], [3, 4]]);
  applySheetOps(m, [{ op: "cells.set", at: "A1048576", values: [["last"]] }]);
  const before = clone(m);
  assert.throws(() => applySheetOps(m, [{ op: "rows.insert", at: 1 }]), (e) => e instanceof SheetOpError && /push A1048576 off/.test(e.message));
  assert.deepEqual(m, before);
  const e = book();
  const { undo } = applySheetOps(e, [{ op: "chart.add", id: "c1", range: "A1:B3" }, { op: "table.add", id: "t1", range: "A1:B3" }, { op: "merge", range: "XFC1:XFD2" }]) && applySheetOps(e, [{ op: "cols.insert", at: "A", count: 16384 }]);
  assert.deepEqual([e.sheets.s1.charts[0].range, e.sheets.s1.tables, e.sheets.s1.merges], ["#REF!", [], []]);
  applySheetOps(e, undo);
  assert.deepEqual([e.sheets.s1.charts[0].range, e.sheets.s1.tables[0].range, e.sheets.s1.merges], ["A1:B3", "A1:B3", ["XFC1:XFD2"]]);
});

test("a sheet's file with ranges that can't be read opens without those parts", () => {
  const S = normalizeSheet({ tables: [{ id: "t", range: "zz" }, { id: "u", range: "A1:B2" }, 5], merges: ["x", 5, "A1:B1"], cf: [{ range: "A1" }, { range: "A1", rule: { kind: "scale" } }], protectedRanges: [{}], charts: ["x", { id: "c" }] });
  assert.deepEqual([S.tables.length, S.merges, S.cf.length, S.protectedRanges, S.charts.length], [1, ["A1:B1"], 1, [], 1]);
});

test("the block of cells around one is found whole, however long or ragged", () => {
  const S = emptySheet(), put = (a) => { S.cells[a] = { v: 1 }; };
  for (let r = 1; r <= 9000; r++) put(`B${r}`);
  for (let r = 4000; r <= 9001; r++) put(`D${r}`);
  put("C8999"); put("G1");
  const t = process.cpuUsage().user;
  assert.deepEqual(regionAround(S, 10, 1), { r1: 0, c1: 1, r2: 9000, c2: 3 });
  assert.ok(process.cpuUsage().user - t < 3e6);
  assert.deepEqual(regionAround(S, 0, 6), { r1: 0, c1: 6, r2: 0, c2: 6 });
});

test("what is taken can't be taken again: the id of a table or a rule", () => {
  const m = book(DATA), on = (op) => applySheetOps(m, [op]);
  on({ op: "table.add", range: "A1:C3", id: "t" }); on({ op: "cf.add", range: "A1:C3", rule: { kind: "scale" }, id: "f" });
  const before = clone(m);
  assert.throws(() => on({ op: "table.add", range: "F1:G3", id: "t" }), /there is a table t already/);
  assert.throws(() => on({ op: "cf.add", range: "F1:G3", rule: { kind: "scale" }, id: "f" }), /there is a rule f already/);
  assert.throws(() => on({ op: "name.set", name: "__proto__", ref: "Sheet1!A1" }), /can't be a name/);
  assert.deepEqual(m, before);
  assert.notEqual(on({ op: "table.add", range: "F1:G3", id: "__proto__" }).results[0].id, "__proto__");
});

test("sort, filter and a view take a column by its header, as a person says it; letters and numbers as before", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", at: "A1", values: [["Name", "Day", "Room"], ["Cleo", 3, "Oak"], ["Ana", 1, "Pine"], ["Ben", 2, "Oak"]] },
    { op: "table.add", range: "A1:C4", id: "t1" },
  ]);
  applySheetOps(m, [{ op: "sort", table: "t1", by: [{ col: "Name" }] }]);
  assert.deepEqual(["A2", "A3", "A4"].map((a) => m.sheets.s1.cells[a].v), ["Ana", "Ben", "Cleo"]);
  // Day is a header and also column DAY's letters, which isn't in the table: the header
  applySheetOps(m, [{ op: "sort", table: "t1", by: [{ col: "day", desc: true }] }]);
  assert.deepEqual(["A2", "A3", "A4"].map((a) => m.sheets.s1.cells[a].v), ["Cleo", "Ben", "Ana"]);
  applySheetOps(m, [{ op: "sort", table: "t1", by: [{ col: "A" }] }]);
  assert.equal(m.sheets.s1.cells.A2.v, "Ana");
  applySheetOps(m, [{ op: "sort", range: "A1:C4", header: true, by: [{ col: "Room", desc: true }, { col: 1 }] }]);
  assert.deepEqual(["A2", "A3", "A4"].map((a) => m.sheets.s1.cells[a].v), ["Ana", "Ben", "Cleo"]);
  applySheetOps(m, [{ op: "filter.set", table: "t1", col: "Room", values: ["Oak"] }]);
  assert.deepEqual(m.sheets.s1.tables[0].filters, { 2: { values: ["Oak"] } });
  applySheetOps(m, [{ op: "filter.clear", table: "t1", col: "room" }]);
  assert.equal(m.sheets.s1.tables[0].filters, undefined);
  assert.throws(() => applySheetOps(m, [{ op: "sort", table: "t1", by: [{ col: "Price" }] }]), /col "Price" is not a column of A1:C4 \(a letter like C, a number like 3, or a header: Name, Day, Room\)/);
  assert.throws(() => applySheetOps(m, [{ op: "sort", table: "t1", by: [{ col: "F" }] }]), /column F is not in A1:C4/);
});
