// What an agent hears when a sheet edit is wrong: which op it was, that nothing was written, what to write instead; and
// that a word an op doesn't take, or a word given as a number format, is refused, where the answer was "applied: 1".
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { TAKES } from "../mcp/sheet-tools.mjs";
import { opNames } from "../viewer/sheet-ops.js";

let S, T, id, chart;
const call = async (method, p, body) => {
  const res = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }), j = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j });
  return j;
};
before(async () => {
  S = await startServer({ watch: false, browser: null });
  T = makeTools({ client: { call }, link: (p) => p, agent: () => "Tester" });
  id = JSON.parse(await T.call("create_artifact", { type: "sheet", title: "Costs" })).id;
  await T.call("set_cells", { id, at: "A1", values: [["What", "Cost"], ["Rent", 900], ["Food", 300]] });
  const made = await T.call("edit_sheet", { id, ops: [{ op: "sheet.add", name: "Data" }, { op: "cells.set", sheet: "Data", at: "A1", values: [["M", "N"], ["Jan", 3], ["Feb", 5]] }, { op: "chart.add", sheet: "Data", type: "column", range: "A1:B3", title: "Months" }, { op: "table.add", sheet: "Data", range: "A1:B3" }] });
  chart = /chart\.add: (\S+) on/.exec(made)[1];
});
after(() => S.stop());
const state = async () => { const { book, sheets } = await call("GET", `/api/artifacts/${id}/sheet`); return JSON.stringify({ book, sheets }); };
// refused with these words, and the sheet as it was
async function no(ops, ...res) {
  const was = await state();
  await assert.rejects(T.call("edit_sheet", { id, ops }), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
  assert.equal(await state(), was, JSON.stringify(ops));
}

test("a word an op doesn't take is refused, with the one that was meant", async () => {
  await no([{ op: "cols.resize", at: "A", width: 120 }], /^Nothing was written: cols\.resize has no "width": use size\. It takes at, count, size$/);
  await no([{ op: "cells.format", range: "A1", background: "#fff" }], /has no "background": use fill/);
  await no([{ op: "freeze", rows: 1 }, { op: "sheet.add", title: "X" }], /op 2 \(sheet\.add\) has no "title": use name/);
  await no([{ op: "chart.add", type: "line", range: "A1:B3", xTitle: "Month" }], /chart\.add has no "xTitle"\. It takes type, range/);
});

test("every op an agent can call has its line of words, and every word the ops read is on one", () => {
  assert.deepEqual(Object.keys(TAKES).sort(), opNames().sort());
  // what the server and the page put in themselves
  const own = new Set(["op", "sheet", "entry", "sum", "data", "was", "now", "axis", "held", "written", "ranges", "time", "since", "over", "edge", "file", "with", "used"]);
  const said = new Set(Object.values(TAKES).flat(2)), read = new Set([...fs.readFileSync(new URL("../viewer/sheet-ops.js", import.meta.url), "utf8").matchAll(/\bop\.(\w+)/g)].map((m) => m[1]));
  assert.deepEqual([...read].filter((w) => !said.has(w) && !own.has(w)), []);
});

test("a number format given as a word is refused with its pattern", async () => {
  await no([{ op: "cells.format", range: "B2:B3", fmt: "currency" }], /fmt is a pattern, not a word: for currency give "\$#,##0\.00"/);
  await no([{ op: "cells.set", at: "B2", values: [[{ v: 5, fmt: "Date" }]] }], /for Date give "yyyy-mm-dd"/);
  await T.call("edit_sheet", { id, ops: [{ op: "cells.format", range: "B2:B3", fmt: "€#,##0" }] });
});

test("a look said another way is taken; one that would do nothing is refused", async () => {
  await T.call("edit_sheet", { id, ops: [{ op: "cells.format", range: "A2", wrap: true, align: "middle", valign: "center" }] });
  const { sheets } = await call("GET", `/api/artifacts/${id}/sheet`), s = Object.values(sheets).map((x) => x.cells?.A2?.s).find((x) => x?.wrap);
  assert.deepEqual([s.wrap, s.al, s.va], ["wrap", "center", "middle"]);
  await no([{ op: "cells.format", range: "A1", align: "centre" }], /align is left, center or right, not "centre"/);
  await no([{ op: "cells.format", range: "A1", bold: "yes" }], /bold is true or false, not "yes"/);
});

test("of several ops, the wrong one is named, and that nothing was written", async () => {
  await no([{ op: "cells.set", at: "D1", values: [["x"]] }, { op: "cells.set", at: "D2", values: [["y"]] }, { op: "cells.format", bold: true }], /^Nothing was written: op 3 \(cells\.format\): range is needed: a range like A1:C3/);
  await no([{ op: "rows.insert", at: "5:7" }], /^Nothing was written: at is one row number, like 5 \(more rows: add count\), not "5:7"/);
  await no([{ op: "cols.insert", at: "0" }], /at is one column, like C or 3/);
  await no([{ op: "chart.create", range: "A1:B3" }], /unknown op "chart\.create"; there are chart\.add, chart\.update, chart\.remove$/);
});

test("a chart or a table on another tab is said to be there", async () => {
  await no([{ op: "chart.update", chart, title: "x" }], /no chart "\w+" on “[^”]+”; it is on “Data”: add sheet: "Data"/);
  await no([{ op: "filter.set", col: "N", values: ["3"] }], /no table on “[^”]+”; there is one on “Data”: add sheet: "Data"$/);
});

test("a formula that shows an error comes with its reason, from both tools", async () => {
  assert.match(await T.call("set_cells", { id, at: "F1", values: [["=SUM(B2:B3"]] }), /F1 #ERROR! \(it can't be read: missing \)\) =SUM\(B2:B3/);
  assert.match(await T.call("edit_sheet", { id, ops: [{ op: "cells.set", at: "F2", values: [["=SUMM(B2:B3)"], ["=IF(A2=Rent,1,2)"]] }] }), /there is no function SUMM; sheet_functions[^]*nothing here is called Rent; a text goes in quotes/);
  await T.call("edit_sheet", { id, ops: [{ op: "cells.clear", range: "F1:F3" }] });
});

test("cells written under a chart, and a chart put over cells, are said, with the cells; beside them nothing is", async () => {
  const at = JSON.parse(await T.call("create_artifact", { type: "sheet", title: "Under" })).id, does = async (ops) => T.call("edit_sheet", { id: at, ops });
  const made = await does([{ op: "cells.set", at: "A1", values: [["M", "N"], ["Jan", 3], ["Feb", 5]] }, { op: "chart.add", type: "bar", range: "A1:B3", title: "Sold" }]);
  assert.doesNotMatch(made, /hidden_under/);
  // it stands from D1 on, 400 by 240: columns D to H, rows 1 to 11
  const c = /chart\.add: (\S+) on/.exec(made)[1];
  assert.match(await T.call("set_cells", { id: at, at: "E2", values: [["Total", "=SUM(B2:B3)"]] }), new RegExp(`Under a chart, so not seen:\\n.*E2:F2 under “Sold” \\(${c}\\)`));
  assert.doesNotMatch(await does([{ op: "cells.set", at: "A4", values: [["Mar", 6]] }]), /hidden_under/);
  assert.doesNotMatch(await does([{ op: "chart.update", chart: c, at: "D13" }]), /hidden_under/);
  assert.match(await does([{ op: "chart.update", chart: c, at: "A1" }]), /hidden_under_a_chart.*A1:E4 under “Sold”/s);
});
