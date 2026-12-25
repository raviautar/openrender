// A row put in over the Total line, typed right under the last row or over the Total, ten rows pasted there, or added
// by an agent: the total, the table, the chart, the named range and a sum on another tab all take the new rows in, or
// none does; and one Undo takes back all of it. Made-up words.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps } from "../viewer/sheet-ops.js";
import { startServer } from "./helpers.mjs";
import { openSheet, $, net, type, sleep, until, fire, click } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

process.env.OPENRENDER_FSYNC ??= "0";
const clone = (x) => JSON.parse(JSON.stringify(x));
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().filter((k) => !(Array.isArray(x[k]) && !x[k].length) && !(x[k] && typeof x[k] === "object" && !Array.isArray(x[k]) && !Object.keys(x[k]).length)).map((k) => [k, sorted(x[k])])) : x);
const same = (m) => JSON.stringify(sorted({ names: m.book.names, sheets: m.sheets }));

// Money: a list with a total under it (tight: right under it; gap: a row between; none: the sum up at E1)
const book = (total) => {
  const rows = [["Name", "Amount", "Double"], ["Rent", 100, "=B2*2"], ["Food", 30, "=B3*2"], ["Fuel", 50, "=B4*2"], ["Gym", 20, "=B5*2"]];
  if (total === "gap") rows.push([]);
  if (total !== "none") rows.push(["Total", "=SUM(B2:B5)"]);
  return [
    { op: "sheet.rename", sheet: "s1", name: "Money" },
    { op: "cells.set", sheet: "s1", at: "A1", values: rows },
    { op: "table.add", sheet: "s1", range: "A1:C5", name: "Costs" },
    { op: "chart.add", sheet: "s1", type: "bar", range: "A1:B5", at: "F2", id: "ch1" },
    { op: "name.set", name: "Costs_amounts", ref: "Money!B2:B5" },
    { op: "sheet.add", id: "s2", name: "Notes" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["Average", "=AVERAGE(Money!B2:B5)"]] },
    ...(total === "none" ? [{ op: "cells.set", sheet: "s1", at: "E1", values: [["=SUM(B2:B5)"]] }] : []),
  ];
};
const fresh = (total) => { const m = { book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {} }, sheets: { s1: { cells: {}, tables: [], charts: [], merges: [] } } }; applySheetOps(m, book(total)); return m; };
const totalOf = (m) => Object.values(m.sheets.s1.cells).find((c) => /^=SUM\(/.test(c.f || "")).f;
// how far each reaches: the last row of the list it takes in
function reach(m) {
  const S = m.sheets.s1, end = (t) => +/(\d+)\)?$/.exec(t.replace(/\$/g, ""))[1];
  return { total: end(totalOf(m)), table: end(S.tables[0].range), chart: end(S.charts[0].range), name: end(m.book.names.Costs_amounts), notes: end(m.sheets.s2.cells.B1.f) };
}
const all = (n) => ({ total: n, table: n, chart: n, name: n, notes: n });
const ten = Array.from({ length: 10 }, (_, i) => [`Item ${i + 1}`, i + 1]);
// a page writes cells with grow: false and makes the growing a step of its own (sheet.js growStep)
function page(m, ops) {
  const o = applySheetOps(m, ops.map((x) => (/^cells\.(set|fill|copy)$/.test(x.op) ? { ...x, grow: false } : x)));
  const grow = o.results.flatMap((r) => (r?.grow ? [{ op: "ranges.grow", sheet: r.sheet, ...r.grow }] : []));
  return [o, ...(grow.length ? [applySheetOps(m, grow)] : [])];
}

const WAYS = [
  ["Insert row above the Total", "tight", [{ op: "rows.insert", sheet: "s1", at: 6, widen: true }], 6],
  ["Insert row above the Total, then a row typed in it", "tight", [{ op: "rows.insert", sheet: "s1", at: 6, widen: true }, { op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], 6],
  ["a row typed right over the Total, a row under the list", "gap", [{ op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], 6],
  ["a row typed right under the last one, the sum up top", "none", [{ op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], 6],
  ["ten rows pasted right under the last one", "none", [{ op: "cells.set", sheet: "s1", at: "A6", values: ten }], 15],
  ["ten rows put in over the Total and pasted there", "tight", [{ op: "rows.insert", sheet: "s1", at: 6, count: 10, widen: true }, { op: "cells.set", sheet: "s1", at: "A6", values: ten }], 15],
  ["an agent's row put in over the Total (no widen) and written", "tight", [{ op: "rows.insert", sheet: "s1", at: 6 }, { op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], 6],
  ["an agent's ten rows written over the Total, a row under the list", "gap", [{ op: "rows.insert", sheet: "s1", at: 6, count: 9 }, { op: "cells.set", sheet: "s1", at: "A6", values: ten }], 15],
];

for (const [what, total, ops, to] of WAYS) test(`${what}: the total, the table, the chart, the name and a sum elsewhere all take it in, and Undo takes all of it back`, () => {
  for (const by of ["server", "page"]) {
    const m = fresh(total), was = same(m);
    const outs = by === "page" ? page(m, clone(ops)) : [applySheetOps(m, clone(ops))];
    assert.deepEqual(reach(m), all(to), `${by}: ${JSON.stringify(reach(m))}`);
    // a written row takes the formula of its column in the table
    if (ops.some((o) => o.op === "cells.set")) assert.equal(m.sheets.s1.cells.C6?.f, "=B6*2", by);
    for (const o of outs.reverse()) applySheetOps(m, o.undo);
    assert.equal(same(m), was, `${by}: all of it back`);
  }
});

test("on the page, the growing of a typed row is a step of its own: its Undo takes all of the growing back and keeps the row", () => {
  const m = fresh("gap");
  const [, grow] = page(m, [{ op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }]);
  applySheetOps(m, grow.undo);
  assert.deepEqual(reach(m), all(5));
  assert.equal(m.sheets.s1.cells.A6.v, "Bike");
});

test("a row put in that isn't over a total, or a total that doesn't reach the row above, makes nothing grow", () => {
  const m = fresh("gap");
  applySheetOps(m, [{ op: "rows.insert", sheet: "s1", at: 7, widen: true }]);      // under the empty row: the total moves down
  assert.deepEqual(reach(m), all(5));
  const n = fresh("tight");
  applySheetOps(n, [{ op: "rows.insert", sheet: "s1", at: 3, widen: true }]);      // inside the list: all of it stretches
  assert.deepEqual(reach(n), all(6));
});

// ---------- an agent, through the server, and its change taken back

let S;
after(async () => { await S?.stop().catch(() => {}); setTimeout(() => process.exit(), 50); });       // (the page's own clocks)
async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
test("an agent adds a row over the Total: everything takes it in, it is told so, and taking its change back takes all of it back", async () => {
  S = await startServer({ watch: false, browser: null });
  const a = (await j("POST", "/api/artifacts", { type: "sheet", title: "Grow" })).v, at = `/api/artifacts/${a.id}`;
  assert.ok((await j("POST", `${at}/sheet/ops`, { ops: book("tight") })).status < 300);
  const was = same(S.app.sheets.live(a.id).model);
  const r = await j("POST", `${at}/sheet/ops`, { ops: [{ op: "rows.insert", sheet: "Money", at: 6 }, { op: "cells.set", sheet: "Money", at: "A6", values: [["Bike", 5]] }], as: "agent", name: "A" });
  assert.ok(r.status < 300, JSON.stringify(r.v));
  const grew = r.v.results.flatMap((x) => x?.grew || []).map((g) => g.kind);
  for (const k of ["formula", "table", "chart", "name"]) assert.ok(grew.includes(k), `${k} in ${grew}`);
  assert.deepEqual(reach(S.app.sheets.live(a.id).model), all(6));
  const back = await j("POST", `${at}/agent/changes/latest/undo`, {});
  assert.equal(back.status, 200, JSON.stringify(back.v));
  assert.equal(same(S.app.sheets.live(a.id).model), was);
  await S.stop(); S = null;
});

test("a chart's range set by a page that hadn't heard of a row put in over the Total, and that change's Undo, take the row in too", async () => {
  S = await startServer({ watch: false, browser: null });
  const app = S.app, id = app.store.create({ type: "sheet", title: "Late chart" }).id;
  app.sheets.ops(id, book("tight"));
  const r0 = app.sheets.read(id), on = { seq: r0.seq, run: r0.run, by: ["page"] }, pageModel = clone({ book: r0.book, sheets: r0.sheets });
  // the other tab puts a row in over the total: everything takes it in
  app.sheets.ops(id, [{ op: "rows.insert", sheet: "s1", at: 6, widen: true }, { op: "cells.set", sheet: "s1", at: "A6", values: [["Bike", 5]] }], { client: "page2", batch: "c1", on: { seq: r0.seq, run: r0.run, by: ["page2"] } });
  // the page, not having heard of it, makes the chart show the whole list with the Double column, as it has it, and takes that back
  app.sheets.ops(id, [{ op: "chart.update", sheet: "s1", chart: "ch1", range: "A1:C5" }], { client: "page", batch: "b1", on });
  assert.equal(app.sheets.live(id).model.sheets.s1.charts[0].range, "A1:C6");
  app.sheets.ops(id, [{ op: "cf.add", sheet: "s1", range: "B2:B5", rule: { kind: "gt", value: 7, fill: "#fde2e2" } }], { client: "page", batch: "b1b", on });
  assert.equal(app.sheets.live(id).model.sheets.s1.cf.at(-1).range, "B2:B6", "colours by value too");
  const out = applySheetOps(pageModel, [{ op: "chart.update", sheet: "s1", chart: "ch1", range: "A1:C5" }]);
  app.sheets.ops(id, out.undo, { client: "page", batch: "b2", on });
  assert.equal(app.sheets.live(id).model.sheets.s1.charts[0].range, "A1:B6");
  await S.stop(); S = null;
});

// ---------- on the page

test("on the page, Insert row above on the Total line: the toast says what took the row in, and its Undo takes all of it back", async () => {
  const p = await openSheet(book("tight"));
  try {
    const start = await p.model();
    hooks.X.setSel(5, 0, { range: { r1: 5, r2: 5, c1: 0, c2: 16383 } });
    hooks.X.menus.headerMenu("row", 5, 5);
    click([...document.querySelectorAll(".menu button")].find((b) => /^Insert (1 )?row above/.test(b.textContent.trim())));
    const said = () => [...document.querySelectorAll(".toast")].find((t) => /counts in/.test(t.textContent));
    await until(() => said(), 5000).catch(() => {});
    assert.match(said()?.textContent || "", /Row 6 counts in B7, the table, the chart and the name Costs_amounts now\./, [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
    await until(async () => reach(await p.model()).table === 6, 5000).catch(() => {});
    assert.deepEqual(reach(await p.model()), all(6));
    click([...said().querySelectorAll("button")].find((b) => /Undo/.test(b.textContent)));
    await until(async () => reach(await p.model()).total === 5, 5000).catch(() => {});
    const now = await p.model();
    assert.deepEqual(reach(now), all(5));
    assert.equal(same(now), same(start));
  } finally { net.gate = null; fire("online"); await sleep(100); await p.stop(); }
});

test("on the page, a row typed right over the Total takes the formula of its column and counts everywhere, said in a toast", async () => {
  const p = await openSheet(book("gap"));
  try {
    type("A6", "Bike");      // the table takes the row in with its name (sheet.js afterTyped), the rest with its number
    await until(async () => reach(await p.model()).table === 6, 5000).catch(() => {});
    type("B6", "5");
    const said = () => [...document.querySelectorAll(".toast")].find((t) => /counts in/.test(t.textContent));
    await until(() => said(), 5000).catch(() => {});
    assert.match(said()?.textContent || "", /Row 6 counts in B7, Notes!B1, the chart and the name Costs_amounts now\./, [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
    await until(async () => reach(await p.model()).name === 6, 5000).catch(() => {});
    const m = await p.model();
    assert.deepEqual(reach(m), all(6));
    assert.equal(m.sheets.s1.cells.C6?.f, "=B6*2");
  } finally { net.gate = null; fire("online"); await sleep(100); await p.stop(); }
});
