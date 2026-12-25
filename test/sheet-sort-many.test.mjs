// Sorting an export of thousands of rows with an empty row, or a row that must stay, every few rows: each piece used to be
// a sort of its own that went through the whole book, so 4,000 rows took half a minute and 40,000 never came back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSort } from "../viewer/sheet-sort.js";
import { applySheetOps } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { addr } from "../viewer/sheet-formula.js";

// rows of data with an empty row after every `every`; a formula in each row (amount = qty * price) when asked
function book(n, every, formulas) {
  const cells = { A1: { v: "Order" }, B1: { v: "Qty" }, C1: { v: "Price" }, D1: { v: "Amount" }, F1: { v: "Total" } };
  let last = 1;
  for (let i = 1; i <= n; i++) {
    if (i % (every + 1) === 0) continue;
    const r = i, q = (i * 7919) % 101, p = ((i * 31) % 17) + 0.5;
    cells[addr(r, 0)] = { v: `o${i}` }; cells[addr(r, 1)] = { v: q }; cells[addr(r, 2)] = { v: p };
    cells[addr(r, 3)] = formulas ? { f: `=B${r + 1}*C${r + 1}` } : { v: q * p };
    last = r;
  }
  if (formulas) cells.F2 = { f: `=SUM(D2:D${last + 1})` };
  const sheet = { cells, cols: {}, rows: {}, frozen: { rows: 0, cols: 0 }, merges: [], tables: [], charts: [], cf: [], protectedRanges: [], groups: [], views: [], sources: [] };
  return { model: { book: { sheets: [{ id: "s1", name: "Export" }], names: {}, locale: "en-US" }, sheets: { s1: sheet } }, last };
}
function sorted(n, every, formulas) {
  const { model, last } = book(n, every, formulas), engine = createEngine(model), value = (r, c) => engine.value("s1", r, c), start = JSON.stringify(model.sheets.s1.cells);
  const t = performance.now(), plan = planSort(model, "s1", { r1: 0, c1: 0, r2: last, c2: 3 }, 1, true, { value, engine, follow: true });
  assert.equal(plan.danger, undefined);
  const out = applySheetOps(model, plan.ops, { engine }); engine.follow(out.changed);
  return { model, engine, value, plan, out, last, start, ms: performance.now() - t };
}

for (const formulas of [false, true]) test(`hundreds of groups are one sort${formulas ? ", formulas and a total beside them" : ""}`, () => {
  const { model, engine, value, plan, out, last, start } = sorted(1200, 5, formulas);
  assert.equal(plan.runs.length, 200);
  assert.equal(plan.ops.length, 1, "one op, not one for every group");
  for (const [r1, r2] of plan.runs) for (let r = r1; r < r2; r++) assert.ok(value(r, 1) >= value(r + 1, 1), `rows ${r + 1} and ${r + 2} are in order`);
  for (let r = 6; r <= last; r += 6) assert.equal(value(r, 0), null, `row ${r + 1} is still the empty one`);
  // every row is whole: its amount is its own quantity times its own price
  for (let r = 1; r <= last; r++) if (value(r, 0) != null) { const i = Number(value(r, 0).slice(1)); assert.deepEqual([value(r, 1), value(r, 2), value(r, 3)], [(i * 7919) % 101, ((i * 31) % 17) + 0.5, ((i * 7919) % 101) * (((i * 31) % 17) + 0.5)]); }
  const back = applySheetOps(model, out.undo, { engine, undo: false }); engine.follow(back.changed);
  const same = (t) => JSON.stringify(Object.entries(JSON.parse(t)).sort(([a], [b]) => (a < b ? -1 : 1)));
  assert.equal(same(JSON.stringify(model.sheets.s1.cells)), same(start), "Undo puts every cell back");
});

test("6,000 rows in a thousand groups take a second or two, not minutes", () => {
  const { ms } = sorted(6000, 5, true);
  assert.ok(ms < 8000, `${Math.round(ms)} ms`);
});
