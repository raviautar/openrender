// Find and replace in a sheet: what is found, what it becomes, where, and one step to take it back.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { openSheet, shown, until, key, $ } from "./sheet-page.mjs";

after(() => setTimeout(() => process.exit(), 50));

function book(values) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values }, { op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["tea"]] }]);
  return m;
}
const holds = (m, sid = "s1") => Object.fromEntries(Object.entries(m.sheets[sid].cells).map(([k, c]) => [k, c.f ?? c.v]));
const run = (m, op) => applySheetOps(m, [{ op: "cells.replace", ...op }], { engine: createEngine(m) });

test("values are replaced as they are typed, formulas are left alone, and one undo takes it back", () => {
  const m = book([["Tea, tea", 1200, "=A1&\"tea\""], ["green tea", 12, "'0012"], [null, "2026-12-10", "12%"]]);
  const was = JSON.stringify(m);
  const { results, undo } = run(m, { find: "tea", replace: "coffee" });
  assert.deepEqual(results, [{ count: 3, cells: 2 }]);
  assert.deepEqual([holds(m).A1, holds(m).A2, holds(m).C1], ["coffee, coffee", "green coffee", "=A1&\"tea\""]);
  assert.equal(holds(m, "s2").A1, "tea");
  applySheetOps(m, undo);
  assert.equal(JSON.stringify(m), was);
  // a number stays a number, a date a date, text that looks like a number text
  run(m, { find: "12", replace: "34" });
  assert.deepEqual([holds(m).B1, holds(m).B2, holds(m).C2], [3400, 34, "0034"]);
  assert.equal(m.sheets.s1.cells.B3.v, "2026-34-10");
  assert.equal(m.sheets.s1.cells.C3.v, 0.34);
});

test("match case, whole cells, a range, every sheet, and signs that mean something in a pattern", () => {
  const m = book([["Tea", "tea", "tea time"], ["a.b", "axb", "$1 (x)"]]);
  assert.equal(run(m, { find: "Tea", replace: "T", matchCase: true }).results[0].count, 1);
  assert.equal(run(m, { find: "TEA", replace: "T", whole: true }).results[0].count, 1);
  assert.equal(holds(m).C1, "tea time");
  assert.equal(run(m, { find: "a.b", replace: "$& $1" }).results[0].count, 1);
  assert.deepEqual([holds(m).A2, holds(m).B2], ["$& $1", "axb"]);
  assert.equal(run(m, { find: "x", replace: "", range: "C1:C9" }).results[0].count, 1);
  assert.deepEqual([holds(m).B2, holds(m).C2], ["axb", "$1 ()"]);
  assert.equal(run(m, { find: "tea", replace: "", all: true }).results[0].cells, 2);
  assert.equal(holds(m, "s2").A1, undefined);
  assert.equal(run(m, { find: "a", replace: "b", skip: [2] }).results[0].count, 0);
  assert.throws(() => run(m, { find: "", replace: "x" }), /find is the text/);
});

test("in formulas: references and names change, and one that would not be a formula any more stays and is said", () => {
  const m = book([[1, 2, "=A1+B1", "=SUM(A1:B1)"]]);
  assert.deepEqual(run(m, { find: "A1", replace: "B1", in: "formulas" }).results[0], { count: 2, cells: 2 });
  assert.deepEqual([holds(m).C1, holds(m).D1], ["=B1+B1", "=SUM(B1:B1)"]);
  assert.deepEqual(run(m, { find: "SUM(", replace: "MAX", in: "both" }).results[0], { count: 0, cells: 0, kept: ["D1"] });
  assert.equal(holds(m).D1, "=SUM(B1:B1)");
});

test("the page: one by one and all, what a filter hides left alone, with what an agent wrote meanwhile kept", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Item", "Shop"], ["tea", "North"], ["tea", "South"], ["jam", "North"]] },
    { op: "table.add", range: "A1:B4" }, { op: "filter.set", col: "B", values: ["North"] }, { op: "sheet.add", name: "Two", id: "s2" }, { op: "cells.set", sheet: "s2", at: "B2", values: [["iced tea"]] }]);
  const { page } = p, opts = { scope: "all" };
  const hits = await page.findIn("tea", opts);
  assert.deepEqual(hits.map((h) => [h.sid, h.a]), [["s1", "A2"], ["s2", "B2"]]);
  assert.equal((await page.findIn("tea", { scope: "tab" })).length, 1);
  assert.equal((await page.findIn("tea", { scope: "all", whole: true })).length, 1);
  assert.equal(await page.replaceIn("tea", "cake", false, hits[0], opts), 1);
  await p.agent([{ op: "cells.set", at: "A4", values: [["tea jam"]] }]).then((a) => a.hear());
  await until(() => shown("A4") === "tea jam");
  assert.equal(await page.replaceIn("tea", "cake", true, null, opts), 2);
  await until(async () => (await p.cells("s2")).B2 === "iced cake");
  assert.deepEqual(await p.cells(), { A1: "Item", B1: "Shop", A2: "cake", B2: "North", A3: "tea", B3: "South", A4: "cake jam", B4: "North" });
  // Escape closes the find bar with the focus in it: the grid has the keys again, and Cmd+Z takes the Replace all back
  document.activeElement = document.body;
  page.refocus();
  assert.equal(document.activeElement, $(".sx-sink"));
  key($(".sx-sink"), "z", { metaKey: true });
  await until(async () => (await p.cells("s2")).B2 === "iced tea");
  assert.equal((await p.cells()).A4, "tea jam");
  assert.equal((await p.cells()).A2, "cake");
  await p.stop();
});

test("Find goes to what a pivot table and a list of SORT's show, too; Replace leaves those as they are", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Product", "Total"], ["Mug", 24], ["Vase", 80], ["Bowl", 135]] },
    { op: "pivot.add", from: "Sheet1!A1:B4", rows: ["Product"], values: [{ field: "Total", by: "sum" }], at: "D1" },
    { op: "cells.set", at: "G2", values: [["=SORT(A2:B4)"]] },
    { op: "cells.format", range: "D4", style: { b: true } },
  ]), page = p.page;
  const opts = { scope: "all" }, hits = await page.findIn("vase", opts);
  assert.deepEqual(hits.map((h) => h.a), ["A3", "D4", "G4"]);
  assert.deepEqual((await page.findIn("135", opts)).map((h) => h.a), ["E2", "H2", "B4"]);
  assert.equal(await page.replaceIn("vase", "Jar", false, hits[1], opts), 0);
  assert.equal(await page.replaceIn("vase", "Jar", true, null, opts), 1);
  assert.deepEqual((await page.findIn("jar", opts)).map((h) => h.a), ["A3", "D3", "G3"]);
  await p.stop();
});
