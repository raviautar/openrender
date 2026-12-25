// The cells a number on a dashboard comes from: worked out by leaving rows out (viewer/dash-trace.js), said and led to
// (viewer/dash-cells.js), and asked for in the page's frame, whoever wrote the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { traceOf } from "../viewer/dash-trace.js";
import { sheetRows, addressOf, linkTo, cellsHtml, traceFrom } from "../viewer/dash-cells.js";
import { openFrame, ok, tick } from "./dash-ears.mjs";

const MONTHS = ["Jan", "Feb", "Mar"];
// twelve orders: four a month, the amounts told apart
const ORDERS = Array.from({ length: 12 }, (_, i) => ({ Date: `2026-0${1 + Math.floor(i / 4)}-1${i % 4}`, Product: ["Mugs", "Cards"][i % 2], Qty: 1 + i % 3, Amount: 10 + i * i, Status: i % 5 ? "Paid" : "Open" }));
const sum = (rows, f) => rows.reduce((s, r) => s + r[f], 0);
const trace = (rows, fn, want, more) => { const src = Array.isArray(rows) ? { orders: rows } : rows, ids = Object.keys(src); return traceOf({ source: "calc", data: fn(...ids.map((k) => src[k])), rows: src, columns: Object.fromEntries(ids.map((k) => [k, Object.keys(src[k][0] || {})])), work: (r) => fn(...ids.map((k) => r[k])) }, want, { rest: async () => {}, ...more }); };
const one = async (...a) => { const t = await trace(...a); assert.equal(t.sources?.length, 1, JSON.stringify(t)); return t.sources[0]; };

test("a total comes from its column in every row, a part of it from the rows it is made of", async () => {
  assert.deepEqual(await one(ORDERS, (rows) => [{ total: sum(rows, "Amount") }], { field: "total", row: 0 }), { id: "orders", of: 12, n: 12, rows: [[0, 12]], fields: ["Amount"], by: [] });
  assert.deepEqual(await one(ORDERS, (rows) => [{ mugs: sum(rows.filter((r) => r.Product === "Mugs"), "Amount") }], { field: "mugs", row: 0 }), { id: "orders", of: 12, n: 6, rows: [[0, 1], [2, 1], [4, 1], [6, 1], [8, 1], [10, 1]], fields: ["Amount"], by: [], only: { column: "Product", is: ["Mugs"] } });
  // what it leaves out is said, where that is shorter
  assert.deepEqual((await one([...ORDERS, { ...ORDERS[1], Product: "Pens" }, { ...ORDERS[1], Product: "Bags" }], (rows) => [{ rest: sum(rows.filter((r) => r.Product !== "Cards"), "Amount") }], { field: "rest", row: 0 })).only, { column: "Product", not: ["Cards"] });
  assert.deepEqual((await one(ORDERS.map((r, i) => ({ ...r, Product: `P${i % 6}` })), (rows) => [{ rest: sum(rows.filter((r) => r.Product !== "P2"), "Amount") }], { field: "rest", row: 0 })).only, { column: "Product", not: ["P2"] });
});

test("rows counted name no number column, and say what they are counted by", async () => {
  assert.deepEqual(await one(ORDERS, (rows) => [{ open: rows.filter((r) => r.Status === "Open").length }], { field: "open", row: 0 }), { id: "orders", of: 12, n: 3, rows: [[0, 1], [5, 1], [10, 1]], fields: [], by: [], only: { column: "Status", is: ["Open"] } });
});

test("a row of a table worked out is found by its name in every working out, also when others are gone before it", async () => {
  const byMonth = (rows) => [...new Set(rows.map((r) => r.Date.slice(0, 7)))].map((m) => ({ Month: MONTHS[Number(m.slice(-2)) - 1], Amount: sum(rows.filter((r) => r.Date.startsWith(m)), "Amount") }));
  assert.deepEqual(await one(ORDERS, byMonth, { field: "Amount", row: 1 }), { id: "orders", of: 12, n: 4, rows: [[4, 4]], fields: ["Amount"], by: ["Date"] });
  // that row, all of it: the same rows
  assert.deepEqual((await one(ORDERS, byMonth, { field: null, row: 2 })).rows, [[8, 4]]);
});

test("an average keeps the rows that happen to lie on it; of two as high, the first is named", async () => {
  const flat = [4, 6, 5, 5].map((Score, i) => ({ Name: `P${i}`, Score }));
  assert.equal((await one(flat, (rows) => [{ mean: sum(rows, "Score") / rows.length }], { field: "mean", row: 0 })).n, 4);
  const high = [3, 9, 2, 9].map((Score, i) => ({ Name: `P${i}`, Score }));
  assert.deepEqual((await one(high, (rows) => [{ top: Math.max(...rows.map((r) => r.Score)) }], { field: "top", row: 0 })).rows, [[1, 1]]);
});

test("which is highest rests on all that are compared; a name that stands in the sheet is found there", async () => {
  const most = (key) => (rows) => { const at = {}; for (const r of rows) at[key(r)] = (at[key(r)] || 0) + r.Amount; const k = Object.keys(at).sort((a, b) => at[b] - at[a])[0]; return [{ highest: k }]; };
  assert.deepEqual(await one(ORDERS, most((r) => MONTHS[Number(r.Date.slice(5, 7)) - 1]), { field: "highest", row: 0 }), { id: "orders", of: 12, n: 12, rows: [[0, 12]], fields: ["Amount"], by: ["Date"] });
  assert.deepEqual(await one(ORDERS, most((r) => r.Product), { field: "highest", row: 0 }), { id: "orders", of: 12, n: 6, rows: [[1, 1], [3, 1], [5, 1], [7, 1], [9, 1], [11, 1]], fields: ["Product"], by: [] });
});

test("a row passed on as it stands is that very row, the second of two alike too", async () => {
  const twice = [ORDERS[0], ORDERS[3], ORDERS[3], ORDERS[5]];
  assert.deepEqual((await one(twice, (rows) => rows.slice(1), { field: "Amount", row: 1 })).rows, [[2, 1]]);
});

test("two sources: only the one it needs is named, or both", async () => {
  const src = { orders: ORDERS, goals: [{ Goal: 400 }] };
  assert.deepEqual((await trace(src, (o, g) => [{ total: sum(o, "Amount"), short: g[0].Goal - sum(o, "Amount") }], { field: "total", row: 0 })).sources.map((s) => s.id), ["orders"]);
  assert.deepEqual((await trace(src, (o, g) => [{ total: sum(o, "Amount"), short: g[0].Goal - sum(o, "Amount") }], { field: "short", row: 0 })).sources.map((s) => [s.id, s.fields]), [["orders", ["Amount"]], ["goals", ["Goal"]]]);
});

test("a number that isn't in the rows says so", async () => {
  let k = 0;
  assert.deepEqual(await trace(ORDERS, () => [{ n: ++k }], { field: "n", row: 0 }), { unknown: "other" });
  assert.deepEqual(await trace(ORDERS, () => [{ n: 42 }], { field: "n", row: 0 }), { sources: [] });
  assert.deepEqual(await trace({}, () => [{ n: 42 }], { field: "n", row: 0 }), { unknown: "nothing" });
  assert.deepEqual(await trace(ORDERS, (rows) => [{ n: rows.length }], { field: "gone", row: 0 }), { unknown: "row" });
});

test("20,000 rows: within its time, enough for the number, and it says there may be too many", async () => {
  const rows = Array.from({ length: 20000 }, (_, i) => ({ Name: `N${i}`, Kind: i % 3 ? "a" : "b", Amount: i % 97 }));
  const t0 = Date.now(), t = await trace(rows, (r) => [{ b: sum(r.filter((x) => x.Kind === "b"), "Amount") }], { field: "b", row: 0 }, { ms: 300 });
  assert.ok(Date.now() - t0 < 3000);
  assert.deepEqual(t.sources[0].fields, ["Amount"]);
  assert.ok(t.sources[0].n >= 6667 - 70 && t.sources[0].n < 20000, String(t.sources[0].n));
});

// ---------- said, with where it stands in the sheet

const place = { artifact: "abc", tab: "s1", name: "Orders 2026", cols: ["A", "B", "C", "D", "E"], rows: [[2, 4], [8, 8]] };      // rows 6 and 7 aren't among the answer's
const answer = { status: "ok", rows: ORDERS, columns: Object.keys(ORDERS[0]), place };
const T = (over = {}) => ({ sources: [{ id: "orders", of: 12, n: 6, rows: [[2, 4], [10, 2]], fields: ["Amount"], by: ["Status"], ...over }] });
const table = (cols, rows) => `<table>${cols.join("|")};${rows.map((r) => cols.map((c) => r[c]).join("|")).join(";")}</table>`;

test("rows of the answer are said as rows of the sheet, around the ones it leaves out", () => {
  assert.deepEqual(sheetRows([[2, 4], [10, 2]], place.rows), [[4, 2], [8, 2], [14, 2]]);
  assert.deepEqual(sheetRows([[0, 12]], place.rows), [[2, 4], [8, 8]]);
  assert.deepEqual(addressOf(T().sources[0], answer), { tab: "s1", name: "Orders 2026", ranges: ["D4:D5", "D8:D9", "D14:D15"], more: 0 });
  // counted by a column: that column; by nothing: the rows whole; two columns side by side: one block
  assert.deepEqual(addressOf(T({ fields: [] }).sources[0], answer).ranges[0], "E4:E5");
  assert.deepEqual(addressOf(T({ fields: [], by: [] }).sources[0], answer).ranges[0], "A4:E5");
  assert.deepEqual(addressOf(T({ fields: ["Amount", "Qty"] }).sources[0], answer).ranges[0], "C4:D5");
  assert.equal(addressOf(T().sources[0], { ...answer, place: undefined }), null);
});

test("the way to the sheet names the tab, the cells, the number and what it is", () => {
  const u = new URL(linkTo(T().sources[0], answer, { value: "1,470", title: "Amount & co" }), "http://x"), h = new URLSearchParams(u.hash.slice(1));
  assert.equal(u.pathname, "/a/abc");
  assert.deepEqual(Object.fromEntries(h), { cells: "s1!D4:D5,D8:D9,D14:D15", value: "1,470", of: "Amount & co" });
});

test("the panel says the cells and shows their rows; without a sheet, the rows; what can't be led back says so", () => {
  const say = (trace, pick = {}, r = answer) => cellsHtml(trace, { pick: { source: "calc", shown: "77", ...pick }, name: () => "Orders", result: () => r, table });
  const html = say(T());
  assert.match(html, /<b>Amount<\/b> in 6 of 12 rows, by Status/);
  assert.match(html, /Orders 2026!D4:D5, D8:D9, D14:D15/);
  assert.match(html, /<table>Row\|Date\|Status\|Amount\|Product\|Qty;4\|2026-01-12\|Paid\|14\|/);
  assert.match(html, /All 6 rows/);
  assert.match(say(T({ by: [], only: { column: "Status", is: ["Open", "Late"] } })), /in 6 of 12 rows with “Open” or “Late” in Status</);
  assert.match(say(T({ by: [], only: { column: "Status", not: [""] } })), /in 6 of 12 rows with something in Status</);
  const file = say(T(), {}, { ...answer, place: undefined });
  assert.doesNotMatch(file, /Show in the sheet|<table>Row/);
  assert.match(file, /<table>Date\|/);
  assert.match(say({ unknown: "loose" }), /Nothing ties this number to the data/);
  assert.match(say({ unknown: "other" }), /can&#39;t be named|can't be named/);
  assert.match(say({ sources: [] }), /can&#39;t be named|can't be named/);
  assert.match(say({ whole: true, ...T() }, { untied: true }), /which cells make this one number can.{1,5}t be said/);
  assert.equal(say(null), "");
  assert.doesNotMatch(say(T(), {}, { ...answer, place: { ...place, name: "<img src=x>" } }), /<img/);
});

// ---------- in the page's frame

const PAGE = `<h1>Orders</h1><p id="p"><b class="t" data-source="total" data-field="v">—</b></p>
<div id="c" data-draw="chart" data-source="byProduct"></div><p id="typed">We sold 99 mugs in 2026.</p>
<script>
dash.calc("total", { inputs: ["orders"], fn: (rows) => [{ v: rows.filter((r) => r.Status === "Open").reduce((s, r) => s + r.Amount, 0) }] });
dash.calc("byProduct", { inputs: ["orders"], fn: (rows) => ["Mugs", "Cards"].map((Product) => ({ Product, Amount: rows.filter((r) => r.Product === Product).reduce((s, r) => s + r.Amount, 0) })) });
document.querySelector(".t").textContent = "";
dash.draw("chart", (el) => { const d = dash.data("byProduct"); if (d.status !== "ok") return; const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); for (const r of d.data) { const b = document.createElementNS("http://www.w3.org/2000/svg", "rect"); b.__data__ = r; s.append(b); } el.replaceChildren(s); });
</script>`;
const asked = async (f, info) => { const n = f.dom.posted.length; f.dom.win.send({ t: "trace", n: 7, info }); for (let i = 0; i < 100 && !f.dom.posted.slice(n).some((m) => m.t === "traced"); i++) await tick(10); return f.dom.posted.slice(n).find((m) => m.t === "traced"); };

test("an answer the dashboard's own script makes up puts no markup in the panel", () => {
  const bad = "<img src=x onerror=alert(1)>", table = (cols, rows) => rows.map((r) => Object.values(r || {}).join(" ")).join("\n");
  const t = traceFrom({ sources: [{ id: "orders", n: bad, of: bad, rows: [[bad, 1], [0, bad], [2, 3]], fields: [bad, 4], by: bad, only: { column: bad, is: [bad, 5] }, made: bad }, { id: 9 }], late: bad, unknown: bad });
  assert.deepEqual(t, { sources: [{ id: "orders", of: 0, n: 0, rows: [[2, 3]], fields: [bad], by: [], only: { column: bad, is: [bad] } }] });
  const html = cellsHtml(t, { pick: {}, name: () => bad, result: () => null, table });
  assert.doesNotMatch(html, /<img/);
  assert.deepEqual(traceFrom("x"), { unknown: "loading" });
  assert.deepEqual(traceFrom({ pending: true }), { pending: true });
  assert.deepEqual(traceFrom({ unknown: "nothing" }), { unknown: "nothing" });
  const real = { sources: [{ id: "orders", of: 12, n: 3, rows: [[0, 1], [5, 1]], fields: ["Amount"], by: [], only: { column: "Status", is: ["Open"] }, made: true }], whole: true };
  assert.deepEqual(traceFrom(real), real);
});

test("the frame works a calc's number out again without touching the page, and leaves no trace of it", async () => {
  const f = await openFrame(PAGE, { datasets: ["orders"] });
  await f.send({ orders: ok(ORDERS) });
  const before = f.doc.querySelector("#c").innerHTML, m = await asked(f, { source: "total", field: "v", row: 0 });
  assert.equal(m.n, 7);
  assert.deepEqual(JSON.parse(JSON.stringify(m.trace)), { sources: [{ id: "orders", of: 12, n: 3, rows: [[0, 1], [5, 1], [10, 1]], fields: ["Amount"], by: [], only: { column: "Status", is: ["Open"] } }] });
  assert.equal(f.doc.querySelector("#c").innerHTML, before);
  assert.deepEqual(JSON.parse(JSON.stringify((await asked(f, { source: "total", whole: true })).trace.whole)), true);
  assert.equal((await asked(f, { source: "nope", field: "v", row: 0 })).trace.unknown, "loading");
});

test("rows a loader let through are led back to the source's own; rows it made can't be", async () => {
  const load = (fn) => PAGE.replace("<script>", `<script>dash.loader("orders", { fn: async ({ answer }) => (${fn})(answer) });`);
  let f = await openFrame(load(`(rows) => rows.filter((r) => r.Qty > 1)`), { datasets: ["orders"] });
  await f.send({ orders: ok(ORDERS) });
  const t = (await asked(f, { source: "total", field: "v", row: 0 })).trace;
  assert.deepEqual(JSON.parse(JSON.stringify(t.sources?.[0].rows || t)), [[5, 1], [10, 1]]);
  f = await openFrame(load(`(rows) => rows.map((r) => ({ ...r, Amount: r.Amount * 2 }))`), { datasets: ["orders"] });
  await f.send({ orders: ok(ORDERS) });
  const s = (await asked(f, { source: "total", field: "v", row: 0 })).trace.sources[0];
  assert.equal(s.made, true);
  assert.equal(s.n, 12);
});

test("a calc that gives one value, with a step in between, is led back as precisely as a field", async () => {
  const f = await openFrame(PAGE.replace("<script>", `<script>
dash.calc("open", { inputs: ["orders"], fn: (rows) => rows.filter((r) => r.Status === "Open") });
dash.calc("openN", { inputs: ["open"], fn: (rows) => rows.length });
dash.calc("read", { inputs: [], fn: () => dash.data("openN").data * 2 });`), { datasets: ["orders"] });
  await f.send({ orders: ok(ORDERS) });
  // (a press sends no row and no field: null, and null is not the first row)
  for (const source of ["openN", "read"]) { const t = (await asked(f, { source, field: null, row: null, where: null })).trace; assert.deepEqual([t.whole, t.sources?.[0].rows, t.sources?.[0].only].map((x) => x && JSON.parse(JSON.stringify(x))), [undefined, [[0, 1], [5, 1], [10, 1]], { column: "Status", is: ["Open"] }], source); }
});
