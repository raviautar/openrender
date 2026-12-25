// A chart over a pivot table goes along with it: next month's list has a product more, the pivot a row more, and the chart
// drew the first ones only. One made over a part of it, as picked, stays; one made before says what it leaves out.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData, rangeNow, wholeOf } from "../viewer/sheet-chart.js";
import { fillPicked } from "../viewer/sheet-chart-pick.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { startServer } from "./helpers.mjs";
import { openSheet, until, $, click } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const LIST = [["Product", "Month", "Total"], ["Mug", "Jan", 24], ["Vase", "Jan", 80], ["Bowl", "Jan", 135]], MORE = [["Plate", "Feb", 10], ["Jar", "Feb", 20]];
const PIVOT = { op: "pivot.add", from: "Sheet1!A1:C6", rows: ["Product"], values: [{ field: "Total", by: "sum" }], at: "Overview!A1" };
const book = (...ops) => { const m = { book: emptyBook(), sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: LIST }, { op: "sheet.add", id: "s2", name: "Overview" }, ...ops]); return m; };
const drawn = (m, ch) => chartData(createEngine(m), "s2", ch, null, m.sheets.s2, m.sheets);

test("all of it, its total or not, and its columns when it has one per month: as it is now", () => {
  const m = book(PIVOT), e = createEngine(m), of = (r) => wholeOf(e, "s2", r);
  assert.deepEqual([of("A1:B4"), of("A1:B5"), of("A1:A4,B1:B4"), of("A1:B3"), of("A2:B4"), of("D1:E4")], ["r", "R", "r", false, null, null]);
  applySheetOps(m, [{ op: "cells.set", at: "A5", values: MORE }]);
  assert.deepEqual(drawn(m, { type: "bar", range: "A1:B4", whole: "r" }).labels, ["Bowl", "Jar", "Mug", "Plate", "Vase"]);
  assert.deepEqual(drawn(m, { type: "bar", range: "A1:A4,B1:B4", whole: "r" }).series[0].values, [135, 20, 24, 10, 80]);
  assert.equal(rangeNow(createEngine(m), "s2", { range: "A1:B4", whole: "r" }), "A1:B6");
  // fewer products: nothing under it is drawn along
  applySheetOps(m, [{ op: "cells.set", at: "A2", values: [["Vase"]] }, { op: "cells.set", at: "A5", values: [["Vase"], ["Vase"]] }, { op: "cells.set", sheet: "s2", at: "A8", values: [["Note", 5]] }]);
  assert.deepEqual(drawn(m, { type: "bar", range: "A1:B6", whole: "r" }).labels, ["Bowl", "Vase"]);
  const c = book({ ...PIVOT, cols: "Month" }), f = createEngine(c);
  // (its sums over all months stand first)
  assert.deepEqual(["A1:B4", "A1:C4", "A1:A4,C1:C4"].map((r) => wholeOf(f, "s2", r)), ["r", "rc", "rc"]);
  applySheetOps(c, [{ op: "cells.set", at: "A5", values: MORE }]);
  assert.deepEqual(drawn(c, { type: "bar", range: "A1:A4,C1:C4", whole: "rc" }).series.map((s) => s.name).sort(), ["Feb", "Jan"]);
  assert.deepEqual(drawn(c, { type: "bar", range: "A1:B4", whole: "r" }).series.map((s) => s.name), ["Sum of Total"]);
});

test("a part of it, as picked, stays; one made before stays too, and says how many rows it leaves out", () => {
  const m = book(PIVOT); applySheetOps(m, [{ op: "cells.set", at: "A5", values: MORE }]);
  const part = drawn(m, { type: "bar", range: "A1:B4", whole: false }), old = drawn(m, { type: "bar", range: "A1:B4" });
  assert.deepEqual([part.labels, part.left], [["Bowl", "Jar", "Mug"], undefined]);
  assert.deepEqual([old.labels, old.left], [["Bowl", "Jar", "Mug"], { n: 2, range: "A1:B6", of: "pivot table" }]);
  assert.equal(drawn(m, { type: "bar", range: "A1:B6" }).left, undefined);
});

test("an agent's chart in one call with its pivot goes along; one that stops short is told; undone and gone", async () => {
  const s = await startServer({ watch: false });
  try {
    const api = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    const { id } = await api("/api/artifacts", { type: "sheet", title: "T" }), ops = (l, x = { as: "agent", name: "A" }) => api(`/api/artifacts/${id}/sheet/ops`, { ops: l, ...x }), charts = async () => (await api(`/api/artifacts/${id}/sheet`)).sheets.s2.charts;
    await ops([{ op: "cells.set", at: "A1", values: LIST }, { op: "sheet.add", id: "s2", name: "Overview" }], {});
    const r = await ops([PIVOT, { op: "chart.add", sheet: "s2", type: "column", range: "A1:B4" }, { op: "chart.add", sheet: "s2", type: "pie", range: "A1:B3" }]);
    assert.deepEqual((await charts()).map((c) => c.whole), ["r", undefined]);
    assert.match(r.charts[1].plots, /the pivot table under it has 1 more row: range "A1:B4" takes all of it, now and later/);
    assert.doesNotMatch(r.charts[0].plots, /more row/);
    await ops([{ op: "cells.set", sheet: "s1", at: "A5", values: MORE }]);
    assert.deepEqual((await api(`/api/artifacts/${id}/sheet/values?sheet=s2&range=A1:B1`)).charts?.map((c) => c.range) ?? ["A1:B6", "A1:B3"], ["A1:B6", "A1:B3"]);
    await ops([{ op: "chart.update", sheet: "s2", chart: (await charts())[1].id, range: "A1:B6" }]);
    assert.deepEqual((await charts()).map((c) => c.whole), ["r", "r"]);
  } finally { await s.stop(); }
});

test("on the page: the chart button's own goes along, and an older one is mended by a press, one Undo", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: LIST }, { op: "sheet.add", id: "s2", name: "Overview" }, PIVOT, { op: "cells.set", at: "A5", values: MORE }, { op: "chart.add", sheet: "s2", id: "c1", type: "column", range: "A1:B4", at: "H2" }]);
  const X = hooks.X, ch = (i) => X.G.model.sheets.s2.charts[i];
  X.switchSheet("s2"); await until(() => $(".sx-chart-note")?.textContent);
  assert.match($(".sx-chart-note").textContent, /2 rows of the pivot table aren/);
  click($('.sx-chart-note [data-c="whole"]')); await until(() => ch(0).whole === "r"); assert.equal(ch(0).range, "A1:B6");
  await until(() => !$(".sx-chart-note").textContent);
  X.undo(); await until(() => ch(0).range === "A1:B4"); assert.equal(ch(0).whole, undefined);
  X.side.addChart("column", { r1: 0, c1: 0, r2: 5, c2: 1 }); await until(() => ch(1)); assert.equal(ch(1).whole, "r");
  await p.stop();
});

test("a new chart from one cell of a pivot table, or of all of it picked, is of its rows without the total, and goes along", () => {
  const m = book(PIVOT), pick = (e) => (at, to = at) => { const a = parseAddr(at), b = parseAddr(to); return fillPicked(e, "s2", { r1: a.r, c1: a.c, r2: b.r, c2: b.c }); }, of = pick(createEngine(m));
  assert.deepEqual([of("A1"), of("B3"), of("A5"), of("A1", "B5"), of("A2", "B5")], ["A1:B4", "A1:B4", "A1:B4", "A1:B4", null]);
  assert.deepEqual([of("A1", "B4"), of("B2", "B3"), of("D1")], [null, null, null], "a part of it, as picked, and nothing beside it");
  // one with a column per month: the months, not the sums over all of them
  const wide = pick(createEngine(book({ ...PIVOT, cols: "Month", from: "Sheet1!A1:C6" })));
  assert.equal(wide("A2"), "A1:A4,C1:C4");
  // what SORT fills has no total
  const s = book(PIVOT); applySheetOps(s, [{ op: "cells.set", sheet: "s2", at: "F1", values: [["=SORT(Sheet1!A1:C4)"]] }]);
  assert.equal(pick(createEngine(s))("G2"), "F1:H4");
});
