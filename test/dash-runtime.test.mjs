// The dashboard runtime in Node with a fake DOM: what it asks the app page for, calcs worked out once per change and
// in order, drawings rerun only when what they read changes, mount/update/unmount, hidden parts, filters, marks
// checked against the data, and the report back (passed, failed with where).
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { ROOT } from "./helpers.mjs";

const RUNTIME = path.join(ROOT, "viewer", "dash-runtime.js");
const D3 = path.join(ROOT, "viewer", "dash-d3.js");
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const ok = (rows, columns) => ({ status: "ok", rows, columns: columns || Object.keys(rows[0] || {}) });

function page(html, { datasets = { sales: {}, people: {} }, params = {}, defaults = {}, scripts = [] } = {}) {
  const dom = makeWindow({
    html,
    init: { datasets: Object.fromEntries(Object.keys(datasets).map((k) => [k, { title: k }])), defaults, params, user: "you", theme: "light", mode: "select", scripts },
  });
  dom.load(D3);
  dom.load(RUNTIME);
  return dom;
}
const sent = (dom, t) => dom.posted.filter((m) => m.t === t);
const lastReport = (dom) => sent(dom, "report").at(-1);
const plain = (v) => JSON.parse(JSON.stringify(v));

test("asks for the datasets the page marks and its drawings read, once, in one message", async () => {
  const dom = page(`<p><b id="total" data-source="sales" data-field="amount">—</b></p><div data-draw="chart" data-source="sales"></div>`);
  dom.run(`dash.draw('chart', (el) => { const r = dash.data('sales'); const p = dash.data('people'); el.textContent = r.status + '/' + p.status; });`);
  await tick();
  const needs = sent(dom, "need");
  assert.equal(needs.length, 1);
  assert.deepEqual(needs[0].ids.sort(), ["people", "sales"]);
  assert.equal(dom.document.querySelector("[data-draw=chart]").textContent, "loading/loading");
});

test("calcs run in order, once per change of their inputs; drawings rerun only for what they read", async () => {
  const dom = page(`<div data-draw="a"></div><div data-draw="b"></div><span id="x" data-source="double"></span>`);
  dom.run(`
    window.calls = { total: 0, double: 0, a: 0, b: 0, onData: 0, order: [] };
    dash.onData(() => { calls.onData++; calls.order.push('onData'); });
    dash.calc('double', { inputs: ['total'], fn: (t) => { calls.double++; return t * 2; } });
    dash.calc('total', { inputs: ['sales'], fn: (rows) => { calls.total++; return rows.reduce((s, r) => s + r.amount, 0); } });
    dash.draw('a', (el) => { calls.a++; calls.order.push('a'); const r = dash.data('double'); el.textContent = r.status === 'ok' ? String(r.data) : r.status; document.getElementById('x').textContent = el.textContent; });
    dash.draw('b', (el) => { calls.b++; const r = dash.data('people'); el.textContent = r.status === 'ok' ? r.data.length + ' people' : r.status; });
  `);
  await tick();
  const c = dom.win.calls;
  assert.equal(dom.document.querySelector("[data-draw=a]").textContent, "loading");
  const before = { a: c.a, b: c.b };
  dom.win.send({ t: "data", results: { sales: ok([{ amount: 2 }, { amount: 3 }]) } });
  await tick(40);
  assert.equal(dom.document.querySelector("[data-draw=a]").textContent, "10");
  assert.equal(c.total, 1, "total worked out once");
  assert.equal(c.double, 1, "double worked out once, after total");
  assert.equal(c.b, before.b, "b reads people, not sales: it did not rerun");
  assert.ok(c.a > before.a);
  assert.ok(c.order.lastIndexOf("onData") < c.order.lastIndexOf("a"), "onData runs before the drawings");
  dom.win.send({ t: "data", results: { people: ok([{ name: "Ann" }]) } });
  await tick(40);
  assert.equal(dom.document.querySelector("[data-draw=b]").textContent, "1 people");
  assert.equal(c.total, 1, "people changing does not work out total again");
  await tick(500);
  const r = lastReport(dom);
  assert.equal(r.check.state, "passed", JSON.stringify(r.check));
  assert.deepEqual(plain(r.calcs.map((x) => [x.id, x.value]).sort()), [["double", 10], ["total", 5]]);
});

test("a drawing as {mount, update, unmount}: mounted once, updated on each change", async () => {
  const dom = page(`<div data-draw="m" data-source="sales"></div>`);
  dom.run(`window.log = []; dash.draw('m', { mount: (el) => { log.push('mount'); return { n: 0 }; }, update: (el, st) => { st.n++; log.push('update' + st.n + ':' + dash.data('sales').status); } });`);
  await tick();
  dom.win.send({ t: "data", results: { sales: ok([{ amount: 1 }]) } });
  await tick(30);
  dom.win.send({ t: "data", results: { sales: ok([{ amount: 2 }]) } });
  await tick(30);
  assert.equal(dom.win.log.filter((x) => x === "mount").length, 1);
  assert.deepEqual(plain(dom.win.log.slice(-2)), ["update2:ok", "update3:ok"]);
});

test("a hidden part neither loads nor draws until it is shown", async () => {
  const dom = page(`<section id="tab2" hidden><div data-draw="h" data-source="people"></div></section>`);
  dom.run(`window.drew = 0; dash.draw('h', (el) => { drew++; dash.data('people'); });`);
  await tick();
  assert.equal(dom.win.drew, 0);
  assert.equal(sent(dom, "need").length, 0);
  dom.document.getElementById("tab2").removeAttribute("hidden");
  await tick(30);
  assert.equal(dom.win.drew, 1);
  assert.deepEqual(sent(dom, "need")[0].ids, ["people"]);
});

test("a drawing that throws and a mark that disagrees with its data: failed, with where", async () => {
  const dom = page(`<div id="card"><b data-source="sales" data-field="amount" data-row="0">99</b></div><div id="chart-box"><div data-draw="bad" data-source="sales"></div></div>`);
  dom.run(`dash.draw('bad', (el) => { if (dash.data('sales').status === 'ok') null.width; });`);
  await tick();
  dom.win.send({ t: "data", results: { sales: ok([{ amount: 12 }]) } });
  await tick(500);
  const r = lastReport(dom);
  assert.equal(r.check.state, "failed");
  const all = r.check.page.map((e) => `${e.what} @ ${e.where}`).join("\n");
  assert.match(all, /drawing bad threw.*@ data-draw="bad" in #chart-box/);
  assert.match(all, /shows "99" but sales\.amount is 12 @ #card/);
  assert.ok(r.runs.marks.length >= 1);
  assert.ok(r.page.html.includes('id="card"'));
  // the wrong figure is flagged on the page, numbered for the Sources warning, and the flag doesn't hide it from the next check
  const b = dom.document.querySelector("#card b");
  assert.equal(b.getAttribute("data-oa-wrong"), "0");
  const m = r.runs.marks.find((x) => x.shown === "99");
  assert.equal(m.k, 0);
  assert.equal(m.el, undefined, "no element leaves the frame");
  dom.win.send({ t: "report" });
  await tick(500);
  assert.equal(lastReport(dom).check.state, "failed", "still failed after the flag is set");
  assert.equal(plain(lastReport(dom).runs.marks).some((x) => x.shown === "99"), true);
  // fixed figure: the flag goes
  b.textContent = "12";
  dom.win.send({ t: "report" });
  await tick(500);
  assert.equal(b.hasAttribute("data-oa-wrong"), false);
});

test("figures that agree with their data pass: rounding, thousands, percentages, dates", async () => {
  const dom = page(`<span data-source="t" data-field="amount">1,234.6</span><span data-source="share">34%</span><span data-source="t" data-field="day">Oct 5, 2026</span><table data-source="t" data-row-key="name"><thead><tr><th data-field="name">Name</th><th data-field="amount">Amount</th></tr></thead><tbody><tr><td>Ann</td><td>1,234.56</td></tr></tbody></table>`, { datasets: { t: {} } });
  dom.run(`dash.calc('share', { inputs: ['t'], fn: () => 0.3402 });`);
  await tick();
  dom.win.send({ t: "data", results: { t: ok([{ name: "Ann", amount: 1234.56, day: "2026-10-05" }]) } });
  await tick(500);
  const r = lastReport(dom);
  assert.equal(r.check.state, "passed", JSON.stringify(r.check.page));
  assert.ok(dom.document.querySelector("td").hasAttribute("data-oa-field"), "the table's cells are marked");
});

test("filters: setParams tells the app page and reruns; a source that didn't load shows as an error", async () => {
  const dom = page(`<div data-draw="d" data-source="sales"></div>`, { defaults: { region: "EMEA" } });
  dom.run(`window.seen = []; dash.draw('d', () => { seen.push(dash.params().region + ':' + dash.data('sales').status); });`);
  await tick();
  dom.run(`dash.setParams({ region: "APAC" })`);
  await tick(30);
  const p = sent(dom, "params").at(-1);
  assert.deepEqual(p.params, { region: "APAC" });
  assert.deepEqual(p.names, ["region"]);
  dom.win.send({ t: "data", results: { sales: { status: "error", message: "refused: region: \"Mars\" is not one of ..." } } });
  await tick(30);
  assert.equal(dom.win.seen.at(-1), "APAC:error");
  dom.run(`dash.resetParams()`);
  await tick(30);
  assert.equal(dom.win.seen.at(-1).split(":")[0], "EMEA");
});

test("saved rows go to the app page and come back answered", async () => {
  const dom = page(`<div id="x"></div>`);
  dom.run(`claude.use('db').then((db) => db.collection('notes').add({ text: 'hi' })).then((r) => { window.saved = r; }, (e) => { window.failed = e.message; });`);
  await tick();
  const rpc = sent(dom, "rpc").at(-1);
  assert.deepEqual(rpc.body, { op: "add", path: "notes", data: { text: "hi" } });
  dom.win.send({ t: "rpc", id: rpc.id, ok: true, result: { id: "n1", path: "data/notes/n1" } });
  await tick();
  assert.deepEqual(plain(dom.win.saved), { id: "n1", path: "data/notes/n1" });
});

test("the pencil marks words the HTML holds, never drawn numbers, and serializes an edit with its drawings kept", async () => {
  const dom = page(`<h1 id="t" data-oa-n="0">Sales</h1><p id="l" data-oa-n="1">Up <b data-oa-n="2" data-draw="n" data-source="sales">—</b> this week</p>`);
  dom.run(`dash.draw('n', (el) => { el.textContent = '12'; });`);
  await tick();
  dom.win.send({ t: "mode", mode: "pencil" });
  await tick();
  const edits = [...dom.document.querySelectorAll(".oa-edit")].map((e) => e.id);
  assert.deepEqual(edits, ["t", "l"]);
  assert.equal(dom.document.querySelector("[data-draw=n]").getAttribute("contenteditable"), "false");
  const inner = dom.win.__dashTest.serialize(dom.document.getElementById("l"));
  assert.equal(inner, 'Up <oa-keep n="2"></oa-keep> this week');
});

test("the pencil leaves a new dashboard's hint alone: it is the app talking, not the page's words", async () => {
  const { starterPage } = await import("../lib/dash-files.mjs");
  assert.match(starterPage("X"), /<p id="lede" data-dash-hint>/);
  const dom = page(`<div class="oa-start" id="start" data-oa-n="0"><h1 id="title" data-oa-n="1">X</h1><p id="lede" data-oa-n="2" data-dash-hint>No data here yet.</p></div><div class="oa-start" data-oa-n="3"><p id="lede" data-oa-n="4">Old hint</p></div>`);
  await tick();
  dom.win.send({ t: "mode", mode: "pencil" });
  await tick();
  assert.deepEqual([...dom.document.querySelectorAll(".oa-edit")].map((e) => e.id), ["title"]);
});

test("a throw inside a drawing or a calc names its line in index.html, from the stack", async () => {
  // line 1 of the frame's document is index.html line 40 here, as the app page maps it
  const dom = page(`<div id="box-card"><div data-draw="box" data-source="sales"></div></div>`, { scripts: [{ n: null, line: 1, srcLine: 40, file: "index.html" }] });
  dom.run([
    "dash.calc('total', { inputs: ['sales'], fn: (rows) => {",
    "  return rows.nope.length; } });",
    "dash.draw('box', (el) => {",
    "  if (dash.data('sales').status === 'ok') { dash.data('total'); null.width; }",
    "});",
  ].join("\n"), "about:srcdoc");
  await tick();
  dom.win.send({ t: "data", results: { sales: ok([{ amount: 1 }]) } });
  await tick(500);
  const all = lastReport(dom).check.page.map((e) => `${e.what} @ ${e.where}`).join("\n");
  assert.match(all, /the drawing box threw: .* @ data-draw="box" in #box-card, index\.html line 43/);
  assert.match(all, /the calc total threw: .* @ dash\.calc\('total'\), index\.html line 41/);
});
