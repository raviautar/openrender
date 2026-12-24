// A dashboard made from a sheet somebody goes on working in: it finds its table again when rows and columns come and go,
// and says so when it can't, instead of reading other cells (lib/sheet-place.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { placeRows } from "../lib/sheet-place.mjs";
import { MESSY_OPS } from "./messy-sales.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";

let srv, turn, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; turn = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

const V = [["Region", "Shop", "Sales"], ["North", "A", 100], ["South", "B", 300]];
const ROWS = [["North", "A", 100], ["South", "B", 300]];
const set = (at, values) => ({ op: "cells.set", at, values }), col = (at) => ({ op: "cols.insert", at, count: 1 }), row = (at) => ({ op: "rows.insert", at, count: 1 });
function made(ops = [], values = V) {
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [set("A1", values), ...ops]);
  const d = turn.turnInto(id, "data").id, [key, { source }] = Object.entries(app.dash.read(d).datasets).find(([, x]) => x.source.columns);
  return { id, d, key, source, then: (...ops) => app.sheets.ops(id, ops), read: async () => app.dash.run(d, key) };
}
// its three columns, whatever else came along
const cells = (r, names = V[0]) => { assert.equal(r.status, "ok", r.message); return r.rows.map((x) => names.map((n) => x[n])); };
const TABLE = [{ op: "table.add", range: "A1:C3", name: "Shops" }];

for (const [kind, ops] of [["a plain block of cells", []], ["a table", TABLE]]) {
  test(`${kind}: a row under the last one, a column put in on the left, a title row put in on top`, async () => {
    let m = made(ops);
    m.then(set("A4", [["East", "C", 50]]));
    assert.deepEqual(cells(await m.read()), [...ROWS, ["East", "C", 50]]);
    m = made(ops);
    m.then(col("A"), set("A1", [["Notes"], ["x"]]));
    assert.deepEqual(cells(await m.read()), ROWS);
    m = made(ops);
    m.then(row(1), set("A1", [["Sales of 2026"]]));
    assert.deepEqual(cells(await m.read()), ROWS);
    // all three, one after the other, and a column in between
    m = made(ops);
    m.then(row(1), set("A1", [["Sales of 2026"]]), col("A"), col("C"), set("C2", [["City"], ["Aldham"], ["Birk"]]), set("B5", [["East", "Corvo", "C", 50]]));
    const r = await m.read();
    assert.deepEqual(cells(r), [...ROWS, ["East", "C", 50]]);
    assert.deepEqual(cells(r, ["City"]), [["Aldham"], ["Birk"], ["Corvo"]], "the new column comes along");
  });
}

test("the sheet itself is as it was: no table and no name is made in it", () => {
  const m = made(), book = (id) => app.sheets.live(id).model, tables = (id) => Object.values(book(id).sheets)[0].tables || [];
  assert.deepEqual([tables(m.id), book(m.id).book.names || {}], [[], {}]);
  assert.deepEqual(m.source.columns, V[0]);
  const t = made(TABLE);
  assert.equal(t.source.range, tables(t.id)[0].id, "a table by its id, so its name can change");
});

test("a table made plain cells again, or with another name, is still found", async () => {
  const under = [...TABLE, set("A4", [["Source: the shops"]])];
  for (const ops of [TABLE, under]) {
    const m = made(ops);
    m.then({ op: "table.update", table: "Shops", name: "Stores" }, row(1));
    assert.deepEqual(cells(await m.read()), ROWS);
    m.then({ op: "table.remove", table: "Stores" }, col("A"));
    assert.deepEqual(cells(await m.read()).slice(0, 2), ROWS);
  }
});

test("what stands under it stays out, also when rows go or come in between", async () => {
  const under = [set("A6", [["Costs", "Who", "Amount"], ["Rent", "Ann", 900], ["Power", "Bo", 80]])];
  let m = made(under);
  assert.equal(m.source.until, "gap");
  m.then({ op: "rows.delete", at: 2, count: 1 });
  assert.deepEqual(cells(await m.read()), [ROWS[1]]);
  m = made(under);
  for (let i = 0; i < 6; i++) m.then(row(3), set("A3", [["East", "C", i]]));
  assert.equal(cells(await m.read()).length, 8);
});

test("a name that changed is read where it stood and said, and columns that are gone are an error, not other cells", async () => {
  const m = made();
  m.then(set("C1", [["Turnover"]]));
  const r = await m.read();
  assert.equal(r.status, "ok");
  assert.equal(r.message, "“Sales” is called “Turnover” in the sheet now; it is still “Sales” here");
  // the dashboard goes on with its numbers, never a blank page
  assert.deepEqual(cells(r), ROWS);
  m.then(row(1), set("A1", [["2026"]]));
  const gone = await m.read();
  assert.equal(gone.status, "error");
  assert.match(gone.message, /“Region”, “Shop” and “Sales” aren't on the sheet/);
});

test("two places with the same names: the one that stayed is read, else it asks", async () => {
  const m = made([set("A10", V)]);
  assert.deepEqual(cells(await m.read()), ROWS);
  m.then(row(1));
  const r = await m.read();
  assert.equal(r.status, "error");
  assert.match(r.message, /2 rows of “.*” have the columns/);
});

test("an empty corner, two columns of one name and dates as names are found again", async () => {
  const m = made([], [[null, "2025", "2026"], ["North", 1, 2], ["South", 3, 4]]);
  m.then(col("A"), row(1), set("A1", [["Plan"]]));
  assert.deepEqual(cells(await m.read(), ["A", "2025", "2026"]), [["North", 1, 2], ["South", 3, 4]]);
  const n = made([], [["Region", "Sales", "Sales"], ["North", 1, 2], ["South", 3, 4]]);
  n.then(col("A"), row(1));
  assert.deepEqual(cells(await n.read(), ["Region", "Sales", "Sales_2"]), [["North", 1, 2], ["South", 3, 4]]);
  const d = made([{ op: "cells.format", range: "B1:C1", fmt: "mmm yyyy" }], [["Region", "2026-01-01", "2026-02-01"], ["North", 1, 2], ["South", 3, 4]]);
  d.then(col("A"));
  assert.deepEqual(cells(await d.read(), d.source.columns), [["North", 1, 2], ["South", 3, 4]]);
});

// ---------- cells that are no table, found by their labels

const said = (r) => r.rows.map((x) => Object.values(x).map((v) => v ?? "").join("|")).join(" / ");
function loose(values, ops = []) {
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [set("A1", V), set("F10", values), ...ops]);
  const d = makeTurn(id), [key, { source }] = Object.entries(app.dash.read(d).datasets).find(([, x]) => x.source.labels);
  return { id, d, source, page: app.dash.read(d).files["index.html"], then: (...ops) => app.sheets.ops(id, ops), read: async () => app.dash.run(d, key) };
}
const makeTurn = (id) => turn.turnInto(id, "data").id;

for (const [kind, values, want] of [["a number beside its label", [["Target", 2000]], "Target|2000"], ["a number under its label", [["Target"], [2000]], "Target / 2000"], ["a few of them", [["Target", 2000], ["Owner", "Finance"]], "Target|2000 / Owner|Finance"]]) {
  test(`${kind}: rows and columns put in around it`, async () => {
    for (const ops of [[row(1)], [row(5), row(5), row(5)], [col("A")], [row(1), set("A1", [["Sales of 2026"]]), col("A"), col("C")], [{ op: "rows.delete", at: 5, count: 2 }]]) {
      const m = loose(values);
      assert.equal(said(await m.read()), want);
      m.then(...ops);
      assert.equal(said(await m.read()), want, JSON.stringify(ops));
    }
    const m = loose(values);
    m.then(row(1), { op: "cells.set", at: kind === "a number under its label" ? "F12" : "G11", values: [[2500]] });
    assert.equal(said(await m.read()), want.replace("2000", "2500"), "and follows the number");
  });
}

test("a label that is gone, or stands in two places as near: said, and no number", async () => {
  let m = loose([["Target", 2000]]);
  m.then(set("F10", [["Goal"]]));
  let r = await m.read();
  assert.equal(r.status, "error");
  assert.match(r.message, /“Target” isn't on “.*” any more, so its number can't be told/);
  m = loose([["Target", 2000]]);
  m.then(set("F20", [["Target", 900]]));
  assert.equal(said(await m.read()), "Target|2000", "the one that stayed where it was");
  // a row put in above: the one nearest to where it was is it
  m.then(row(1));
  assert.equal(said(await m.read()), "Target|2000", "the one a row put in above moved");
  // two as near: asked about, by their rows
  m = loose([["Target", 2000]]);
  m.then(set("F8", [["Target", 900]]), row(1));
  r = await m.read();
  assert.equal(r.status, "error");
  assert.deepEqual(r.rows, []);
  assert.match(r.message, /“Target” is in rows 9 and 11 of “.*” now, both one row from row 10 where this dashboard found it, so it can't tell which one to show\. Tell your agent which row is right/);
  // the name of a column that has no number beside it is no second place
  m = loose([["Target", 2000]]);
  m.then(set("J1", [["Target", "Month"], ["a", "b"]]), row(1));
  assert.equal(said(await m.read()), "Target|2000");
});

test("a row put in between or under them comes along, a label that changed is named", async () => {
  const m = loose([["Target", 3000], ["Stretch", 2500], ["Owner", "Finance"]]);
  m.then(row(11), set("F11", [["Floor", 1500]]), set("F14", [["Since", "May"]]), row(1));
  assert.equal(said(await m.read()), "Target|3000 / Floor|1500 / Stretch|2500 / Owner|Finance / Since|May");
  m.then(set("F11", [["Goal"]]));
  const r = await m.read();
  assert.equal(said(r), "Goal|3000 / Floor|1500 / Stretch|2500 / Owner|Finance / Since|May");
  assert.match(r.message, /“Target” isn't there any more/);
});

test("a column put in between a label and its number", async () => {
  const m = loose([["Target", 3000], ["Owner", "Finance"]]);
  m.then(col("G"), col("G"));
  assert.equal(said(await m.read()), "Target|||3000 / Owner|||Finance");
});

test("a number keeps its look when it moves, and one without words says it goes by its address", async () => {
  const m = loose([["Margin", 0.25], ["Budget", 2000]], [{ op: "cells.format", range: "G10", fmt: "0.0%" }, { op: "cells.format", range: "G11", fmt: "€#,##0" }]);
  m.then(row(1), row(12), set("F12", [["Cost", 5]]));
  // the numbers as numbers (a chart or a slide reading this source counts them), their look beside them for the page
  const r = await m.read();
  assert.equal(said(r), "Margin|0.25 / Cost|5 / Budget|2000");
  assert.deepEqual(r.meta.looks, [{ B: "25.0%" }, {}, { B: "€2,000" }]);
  assert.deepEqual(await shownCells(m.d, r), ["Margin 25.0%", "Cost 5", "Budget €2,000"]);
  assert.doesNotMatch(m.page, /by its place/);
  const n = loose([[2000]]);
  assert.deepEqual(n.source.labels, []);
  assert.match(n.page, /Cell F10 of “.*”, by its place: with a row put in above, this shows what stands there then\./);
  assert.equal(said(await n.read()), "2000");
});

// the dashboard's page drawn with the results, in a page of its own: what its box of loose cells says, row by row
async function shownCells(id, result) {
  const d = app.dash.read(id), html = d.files["index.html"], key = Object.keys(d.datasets).find((k) => d.datasets[k].source.labels);
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params: {}, user: "you", theme: "light" } });
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? d.files[src] : text);
  await new Promise((r) => setTimeout(r, 20));
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = k === key ? result : await app.dash.run(id, k);
  dom.win.send({ t: "data", results });
  const rows = () => [...dom.document.querySelectorAll(".cells tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent).filter(Boolean).join(" "));
  for (const end = Date.now() + 5000; !rows().length && Date.now() < end;) await new Promise((r) => setTimeout(r, 5));
  return rows();
}

test("a source with columns or until written wrong is refused", () => {
  const m = made(), put = (more) => app.dash.write(m.d, [{ op: "set", path: "datasets/x", data: { title: "X", source: { kind: "sheet", artifact: m.id, ...more } } }]);
  assert.throws(() => put({ columns: "Region" }), /source\.columns is the names/);
  assert.throws(() => put({ until: "end" }), /source\.until is "gap"/);
  assert.throws(() => put({ labels: ["Target"] }), /source\.labels needs range/);
  put({ columns: ["Region"], until: "gap" });
});

test("a block read until its gap goes on being found when it becomes a table, is renamed, grows and is plain cells again", async () => {
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [set("A1", [["Sales of the half year"]]), set("A4", [...V, ["East", "C", 50]]), set("A9", [["Region", "Rep"], ["North", "Ana"]])]);
  const d = turn.turnInto(id, "data").id, [key, { source }] = Object.entries(app.dash.read(d).datasets).find(([, x]) => x.source.columns && x.source.range?.startsWith("A4"));
  assert.equal(source.until, "gap");
  const read = () => app.dash.run(d, key), then = (...ops) => app.sheets.ops(id, ops), want = [...ROWS, ["East", "C", 50]];
  assert.deepEqual(cells(await read()), want);
  then({ op: "table.add", range: "A4:C7", name: "Sales" });
  assert.deepEqual(cells(await read()), want);
  then({ op: "table.update", table: "Sales", name: "Sales_H1" });
  assert.deepEqual(cells(await read()), want);
  then({ op: "rows.insert", at: 6, count: 1 }, set("A6", [["West", "D", 70]]));
  assert.deepEqual(cells(await read()), [ROWS[0], ["West", "D", 70], ROWS[1], ["East", "C", 50]]);
  then({ op: "table.remove", table: "Sales_H1" });
  assert.deepEqual(cells(await read()), [ROWS[0], ["West", "D", 70], ROWS[1], ["East", "C", 50]]);
  // a source that had rows and has none: said in words, not only dashes
  then({ op: "cells.clear", range: "A5:C8" });
  const r = await read();
  assert.equal(r.rows.length, 0);
  assert.match(r.message, /A4:C\d+ of “Sheet1” gives no rows under “Region”, “Shop”, “Sales” now, where it gave 4 before: the cells may have moved, been emptied or had their names changed/);
});

test("a block read until its gap and made a table since: the table's rows, also once the empty row under it is taken out", async () => {
  // the walker's sheet: the rows, their subtotal, an empty row, another block; the rows made a table for another dashboard
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [set("A1", [["Sales of the half year"]]), set("A4", [...V, ["East", "C", 50]]), set("A8", [["Q1 subtotal", null, 450]]), set("A10", [["Region", "Rep"], ["North", "Ana"], ["South", "Tom"]])]);
  const d = turn.turnInto(id, "data").id, [key, { source }] = Object.entries(app.dash.read(d).datasets).find(([, x]) => x.source.columns && x.source.range?.startsWith("A4"));
  assert.equal(source.until, "gap");
  const read = () => app.dash.run(d, key), then = (...ops) => app.sheets.ops(id, ops), want = [...ROWS, ["East", "C", 50]];
  then({ op: "table.add", range: "A4:C7" });
  assert.deepEqual(cells(await read()), want);
  then({ op: "rows.delete", at: 9, count: 1 });
  assert.deepEqual(cells(await read()), want);
});

test("the walker's half year: read until its gap, its Q1 rows made a table since and the empty row under them taken out: the Q2 rows of the same columns come along", () => {
  const id = app.store.create({ type: "sheet", title: "regional-sales-H1" }).id;
  app.sheets.ops(id, MESSY_OPS);
  const read = () => placeRows(app.sheets.live(id), (g) => app.sheets.rows(id, g), { sheet: "s1", range: "A4:F17", columns: ["Month", "Region", "Sales rep", "Sales", "Target", "Notes"], until: "gap" }).rows.map((r) => r.Month);
  // as it was made: the first quarter, down to the empty row
  assert.ok(!read().includes("4/28/2026"));
  // the empty row taken out and the Q1 rows made a table (the table stops at "Q1 subtotal"): all of it, the subtotals and
  // the TOTAL with it, which the dashboard leaves out of its sums and says so
  app.sheets.ops(id, [{ op: "rows.delete", at: 18, count: 1 }, { op: "table.add", range: "A4:F16" }]);
  const all = read();
  assert.equal(all.length, 27);
  assert.deepEqual([all[0], all[12], all[13], all.at(-1)], ["1/28/2026", "Q1 subtotal", "4/28/2026", "TOTAL"]);
});

test("a table whose Amount is renamed Revenue after the dashboard was made: the dashboard keeps its numbers and says the new name", async () => {
  const m = made([...TABLE]);
  m.then(set("C1", [["Revenue"]]), set("A4", [["East", "C", 50]]));
  const r = await m.read();
  assert.equal(r.status, "ok", r.message);
  assert.deepEqual(cells(r), [...ROWS, ["East", "C", 50]]);
  assert.equal(r.message, "“Sales” is called “Revenue” in the sheet now; it is still “Sales” here");
});
