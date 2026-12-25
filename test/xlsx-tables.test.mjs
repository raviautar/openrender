// A sheet's tables in the Excel file and back: an Excel table each, with its filter buttons, or plain cells where Excel
// would not take one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { zip } from "../lib/zip.mjs";
import { checkPackage } from "./xlsx-strict.mjs";
import { readFilter } from "../lib/xlsx-tables.mjs";

const book = (...ops) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, ops); return m; };
const file = (m) => { const engine = createEngine(m); const buf = xlsx(m, { engine, value: (s, r, c) => engine.value(s, r, c) }); return { buf, parts: checkPackage(buf) }; };
const tablesOf = (parts) => Object.keys(parts).filter((n) => n.startsWith("xl/tables/")).map((n) => parts[n].toString());
const back = (buf) => Object.values(readXlsx(buf).sheets).map((S) => S.tables.map(({ range, name, header }) => [range, name, header]));

test("tables go out as Excel tables and come back", () => {
  const m = book(
    { op: "cells.set", at: "A1", values: [["Name", "Cost & tax"], ["a", 1], ["b", 2], ["Total", "=SUM(B2:B3)"]] },
    { op: "cells.set", at: "D1", values: [["x", "two\nlines"], ["c", 3]] },
    { op: "cells.set", at: "G1", values: [["p", 1], ["q", 2]] },
    { op: "table.add", range: "A1:B4", name: "Budget 2026" },
    { op: "table.add", range: "D1:E2" },
    { op: "table.add", range: "G1:H2", header: false },
    { op: "chart.add", type: "bar", range: "A1:B3", at: "J2" },
    { op: "sheet.add", name: "More", id: "s2" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["k", "v"], ["a", 1]] },
    { op: "table.add", sheet: "s2", range: "A1:B2", name: "budget 2026" },
  );
  const { buf, parts } = file(m), xml = tablesOf(parts);
  assert.equal(xml.length, 4);
  assert.match(xml[0], / id="1" name="Budget_2026" displayName="Budget_2026" ref="A1:B3" totalsRowShown="0"><autoFilter ref="A1:B3"\/><tableColumns count="2"><tableColumn id="1" name="Name"\/><tableColumn id="2" name="Cost &amp; tax"\/>/);
  assert.match(xml[1], /name="two_x000a_lines"/);
  assert.match(xml[2], /ref="G1:H2" headerRowCount="0" totalsRowShown="0"><tableColumns/);
  assert.match(xml[3], /id="4" name="budget_2026_2"/);
  assert.match(parts["xl/worksheets/sheet1.xml"].toString(), /<drawing r:id="rId1"\/><tableParts count="3"><tablePart r:id="rId2"\/><tablePart r:id="rId3"\/><tablePart r:id="rId4"\/><\/tableParts><\/worksheet>$/);
  assert.deepEqual(back(buf), [[["A1:B3", "Budget_2026", true], ["D1:E2", "Table1", true], ["G1:H2", "Table2", false]], [["A1:B2", "budget_2026_2", true]]]);
});

test("a table Excel would repair the file over goes out as plain cells", () => {
  for (const [why, values, ...ops] of [
    ["a header twice", [["a", "A"], [1, 2]]], ["an empty header", [["a", null], [1, 2]]], ["a number for a header", [["a", 2026], [1, 2]]], ["a formula for a header", [["a", '="b"'], [1, 2]]],
    ["a merge", [["a", "b"], [1, null]], { op: "merge", range: "A2:B2" }], ["a spill", [["a", "b"], ["=SEQUENCE(2)", 2], [null, 3]]],
  ]) {
    const { buf, parts } = file(book({ op: "cells.set", at: "A1", values }, { op: "table.add", range: `A1:B${values.length}` }, ...ops));
    assert.deepEqual([tablesOf(parts), back(buf)], [[], [[]]], why);
  }
});

test("a sheet's own filter opens as a table, next to the tables it has", () => {
  const m = book({ op: "cells.set", at: "A1", values: [["a", "b"], [1, 2], [3, 4]] }, { op: "cells.set", at: "D1", values: [["c"], [1]] }, { op: "table.add", range: "D1:D2", name: "Own" });
  const { parts } = file(m), path = "xl/worksheets/sheet1.xml";
  const buf = zip(Object.entries(parts).map(([name, data]) => ({ name, data: name === path ? data.toString().replace("</sheetData>", '</sheetData><autoFilter ref="A1:B3"/>') : data })));
  assert.deepEqual(back(buf), [[["D1:D2", "Own", true], ["A1:B3", undefined, true]]]);
});

test("a sheet with a table, dropdowns, a colour rule, a merge and a chart has every part, in the order Excel demands", () => {
  const m = book(
    { op: "cells.set", at: "A1", values: [["Task", "State", "Cost"], ["a", "Done", 5], ["b", "To do", 9]] },
    { op: "cells.format", range: "B2:B3", type: "dropdown", options: ["To do", "Done"] },
    { op: "cells.format", range: "E1", type: "dropdown", options: Array.from({ length: 60 }, (_, i) => `Option ${i + 1}`) },
    { op: "cf.add", range: "C2:C3", rule: { kind: "gt", value: 6 } },
    { op: "merge", range: "G1:H1" },
    { op: "table.add", range: "A1:C3", name: "Tasks" },
    { op: "chart.add", type: "bar", range: "A1:A3,C1:C3", at: "J2" },
  );
  const { buf, parts } = file(m), xml = parts["xl/worksheets/sheet1.xml"].toString();
  const order = ["</sheetData>", "<mergeCells", "<conditionalFormatting", "<dataValidations", "<pageMargins", "<drawing", "<tableParts"].map((t) => xml.indexOf(t));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
  assert.match(parts["xl/styles.xml"].toString(), /<\/cellStyles><dxfs count="1">/);
  const again = readXlsx(buf), S = again.sheets[again.book.sheets[0].id];
  assert.deepEqual([again.book.sheets.length, S.tables.length, S.cf.length, S.merges, S.charts.length, S.cells.B3.options.length, S.cells.E1.options.length], [1, 1, 1, ["G1:H1"], 1, 2, 60]);
});

test("what a file leaves out names a table only when it is plain cells there, or its filter is one Excel has no words for", () => {
  const said = (...ops) => { const m = book({ op: "cells.set", at: "A1", values: [["k", "v"], ["a", 1], ["b", 2]] }, ...ops), left = []; xlsx(m, { left }); return left.map((l) => l.why); };
  assert.deepEqual(said({ op: "table.add", range: "A1:B3" }), []);
  assert.deepEqual(said({ op: "table.add", range: "A1:B3", name: "T" }, { op: "filter.set", table: "T", col: "A", values: ["a"] }), []);
  assert.deepEqual(said({ op: "table.add", range: "A1:B3", name: "T" }, { op: "filter.set", table: "T", col: "A", test: "contains", value: "a" }), []);
  assert.deepEqual(said({ op: "table.add", range: "A1:B3", name: "T" }, { op: "filter.set", table: "T", col: "A", test: "contains", value: "a*" }), ["the rows its filter hides are hidden rows"]);
  assert.deepEqual(said({ op: "cells.set", at: "B1", values: [["k"]] }, { op: "table.add", range: "A1:B3" }), ["its cells are there as plain cells"]);
});

test("a filter that comes back with its table, and a group, aren't named among what stayed out", () => {
  const m = book(
    { op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 1], ["East", 2], ["South", 3], ["West", 4], ["North", 5]] },
    { op: "table.add", range: "A1:B6", name: "Sales" },
    { op: "filter.set", table: "Sales", col: "A", values: ["North", "South"] },
    { op: "rows.group", at: 5, count: 2 },
  );
  const read = readXlsx(file(m).buf), S = Object.values(read.sheets)[0];
  assert.deepEqual(S.tables[0].filters, { 0: { values: ["North", "South"] } });
  assert.deepEqual(S.groups.map((g) => g.range), ["5:6"]);
  assert.deepEqual(S.rows, {}, "the rows it hides are its own, not hidden by hand");
  assert.ok(!(read.left || []).some((l) => /filter/i.test(l.what)), JSON.stringify(read.left));
});

test("Excel's two conditions with or on a column come in as they are; with and as a stretch", () => {
  const of = (box) => readFilter(`<filterColumn colId="0">${box}</filterColumn>`)[0];
  assert.deepEqual(of('<customFilters><customFilter operator="greaterThan" val="100"/><customFilter operator="lessThan" val="10"/></customFilters>'), { op: "either", tests: [{ op: "gt", value: 100 }, { op: "lt", value: 10 }] });
  assert.deepEqual(of('<customFilters><customFilter val="*tea*"/><customFilter val="Mug"/></customFilters>'), { op: "either", tests: [{ op: "contains", value: "tea" }, { op: "eq", value: "Mug" }] });
  assert.deepEqual(of('<customFilters and="1"><customFilter operator="greaterThanOrEqual" val="10"/><customFilter operator="lessThanOrEqual" val="100"/></customFilters>'), { op: "between", value: 10, value2: 100 });
});
