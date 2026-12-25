// A dashboard's figures against its rows: calcs that sort or change what they are given, a source that is cut, marks on
// nothing the data can answer, names that say a unit, tables with two header lines or names of their own, and a
// downloaded copy's filters. Every right value here is counted by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { oddNumbers } from "../mcp/dash-tools.mjs";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const ok = (rows, more = {}) => ({ status: "ok", rows, columns: Object.keys(rows[0] || {}), ...more });
function page(html, { datasets = ["t"], ...more } = {}) {
  const dom = makeWindow({ html, init: { datasets: Object.fromEntries(datasets.map((k) => [k, { title: k }])), defaults: {}, params: {}, user: "you", theme: "light", mode: "select", scripts: [], ...more } });
  return loadFrame(dom);
}
const text = (dom, sel) => dom.document.querySelector(sel).textContent;
async function checked(html, rows, { script = "", more = {}, ...opts } = {}) {
  const dom = page(html, opts);
  if (script) dom.run(script);
  await tick();
  dom.win.send({ t: "data", results: { t: ok(rows, more) } });
  let r;
  for (let t = 0; t < 400 && !(r = dom.posted.find((m) => m.t === "report" && m.check.state !== "still_loading")); t++) await tick(25);
  assert.ok(r, "the page reports");
  return { dom, said: r.check.page.map((p) => p.what), state: r.check.state };
}

test("a calc that sorts its rows leaves the order of them alone for everybody else", async () => {
  const rows = [{ month: "Jan", n: 100 }, { month: "Feb", n: 300 }, { month: "Mar", n: 200 }];
  const { dom } = await checked(`<b data-source="top"></b><b data-source="last"></b><i data-draw="first"></i>`, rows, { script: `
    dash.calc('top', { inputs: ['t'], fn: (rows) => rows.sort((a, b) => b.n - a.n)[0].n });
    dash.calc('last', { inputs: ['t'], fn: (rows) => rows[rows.length - 1].n });
    dash.calc('best', { inputs: ['t'], fn: (rows) => rows.find((r) => r.n === 300) });
    dash.draw('first', (el) => { document.querySelector('[data-source=top]').textContent = dash.data('top').data; document.querySelector('[data-source=last]').textContent = dash.data('last').data; const r = dash.data('t'); el.textContent = r.data.map((x) => x.month).join() + ' ' + r.data.indexOf(dash.data('best').data); });` });
  assert.equal(text(dom, "[data-source=top]"), "300");
  assert.equal(text(dom, "[data-source=last]"), "200");
  assert.equal(text(dom, "[data-draw=first]"), "Jan,Feb,Mar 1", "a row a calc picks is still the row itself");
});

test("a calc that changes its rows in place begins anew with every filter change", async () => {
  const { dom } = await checked(`<b data-source="total"></b><i data-draw="d"></i>`, [{ n: 100 }], { defaults: { rate: 2 }, script: `
    dash.calc('total', { inputs: ['t'], fn: (rows) => d3.sum(rows.map((x) => { x.n = x.n * dash.params().rate; return x; }), (x) => x.n) });
    dash.draw('d', () => { document.querySelector('[data-source=total]').textContent = dash.data('total').data; });` });
  const seen = [text(dom, "[data-source=total]")];
  for (const rate of [3, 2]) { dom.run(`dash.setParams({ rate: ${rate} })`); await tick(60); seen.push(text(dom, "[data-source=total]")); }
  assert.deepEqual(seen, ["200", "300", "200"]);
});

test("a source that is cut is said, unless the page says it itself", async () => {
  const html = `<b data-source="n"></b><i data-draw="d"></i>`, calc = `dash.calc('n', { inputs: ['t'], fn: (rows) => rows.length });`, more = { truncated: true };
  const silent = await checked(html, [{ a: 1 }, { a: 2 }], { more, script: `${calc} dash.draw('d', () => { document.querySelector('[data-source=n]').textContent = dash.data('n').data; });` });
  assert.equal(silent.said.length, 1); assert.match(silent.said[0], /t has more rows than the 2 that came/);
  const said = await checked(html, [{ a: 1 }, { a: 2 }], { more, script: `${calc} dash.draw('d', (el) => { const r = dash.data('n'); document.querySelector('[data-source=n]').textContent = r.data; if (r.truncated) el.textContent = 'only the first rows'; });` });
  assert.deepEqual(said.said, []);
  assert.deepEqual((await checked(`<b data-source="t" data-field="a">1</b>`, [{ a: 1 }])).said, []);
});

test("a percent or a unit that the field's name gives is the one the figure must show", async () => {
  const one = async (field, value, shown, beside = []) => (await checked(`<b data-source="t" data-field="${field}" data-row="0">${shown}</b>`, [{ [field]: value }, ...beside.map((v) => ({ [field]: v }))])).said.length === 0;
  for (const [field, value, shown, beside] of [["growth_pct", 2.5, "2.5%"], ["growth_pct", 0.8, "0.8%", [3]], ["conversion_pct", 0.034, "3.4%"], ["margin_pct", 0.34, "34%"], ["share", 0.45, "45%"], ["revenue_k", 1200, "$1.2M"], ["revenue_k", 1200, "1,200"], ["revenue_k", 1200, "$1,200k"], ["revenue_mln", 5000000, "$5M"], ["revenue_mln", 5, "$5M"], ["distance_m", 1200, "1.2K"], ["401k_balance", 52000, "$52K"], ["401k", 52000, "$52K"], ["disk", 1200, "1.2K"]]) assert.equal(await one(field, value, shown, beside), true, `${shown} for ${field} ${value}`);
  for (const [field, value, shown, beside] of [["growth_pct", 2.5, "250%"], ["growth_pct", 0.8, "80%", [3]], ["revenue_k", 1200, "$1.2k"], ["revenueMln", 1200, "1.2K"]]) assert.equal(await one(field, value, shown, beside), false, `${shown} for ${field} ${value}`);
});

test("a figure on a calc with several values has to be one of them", async () => {
  const calc = `dash.calc('kpi', { inputs: ['t'], fn: () => ({ now: 120, before: 100 }) });`;
  assert.match((await checked(`<b data-source="kpi">999</b>`, [{ a: 1 }], { script: calc })).said.join(), /none of kpi's values.*data-field/);
  assert.deepEqual((await checked(`<b data-source="kpi">120</b><p data-source="kpi">999 orders so far</p>`, [{ a: 1 }], { script: calc })).said, []);
});

test("what Sources says of a figure is the data's value, never the page's own", async () => {
  const { dom } = await checked(`<b id="a" data-source="t">999 orders</b><b id="b" data-source="t" data-field="n" data-where="r=LATAM">999</b><b id="c" data-source="t" data-field="n" data-where="r=EMEA">10</b>`, [{ r: "EMEA", n: 10 }, { r: "APAC", n: 20 }]);
  const pick = async (sel) => { dom.document.querySelector(sel).click(); await tick(); const { value, shown, untied } = dom.posted.filter((m) => m.t === "pick").at(-1).info; return { value, shown, untied }; };
  assert.deepEqual(await pick("#a"), { value: null, shown: "999 orders", untied: true });
  assert.deepEqual(await pick("#b"), { value: null, shown: "999", untied: true });
  assert.deepEqual(await pick("#c"), { value: "10", shown: "10", untied: undefined });
});

test("a picked figure's value follows the page, and goes when its element does", async () => {
  const { dom } = await checked(`<b id="a" data-source="t" data-field="n">100</b>`, [{ n: 100 }]);
  dom.document.querySelector("#a").click(); await tick();
  const picks = () => dom.posted.filter((m) => m.t === "pick").length, n = picks(), moved = () => dom.posted.filter((m) => m.t === "repick");
  dom.document.querySelector("#a").textContent = "7";
  dom.win.send({ t: "data", results: { t: ok([{ n: 7 }]) } }); await tick(60);
  assert.equal(moved().at(-1)?.info?.value, "7");
  dom.document.querySelector("#a").remove(); dom.run("dash.refresh('t')"); dom.win.send({ t: "data", results: { t: ok([{ n: 8 }]) } }); await tick(60);
  assert.equal(moved().at(-1)?.info, null);
  assert.equal(picks(), n, "nothing opens the panel again");
});

test("tables: two header lines, and a key shown under another name", async () => {
  const two = `<table data-source="t" data-row-key="r"><thead><tr><th rowspan="2" data-field="r">Region</th><th colspan="2">2026</th></tr><tr><th data-field="a">Q1</th><th data-field="b">Q2</th></tr></thead><tbody><tr><td>EMEA</td><td>10</td><td>20</td></tr><tr><td>APAC</td><td>5</td><td>WRONG</td></tr></tbody></table>`;
  const rows = [{ r: "EMEA", a: 10, b: 20 }, { r: "APAC", a: 5, b: 8 }];
  assert.deepEqual((await checked(two.replace("WRONG", "8"), rows)).said, []);
  assert.match((await checked(two.replace("WRONG", "9"), rows)).said.join(), /shows "9" but t\.b for APAC is 8/);
  const named = (n) => `<table data-source="t" data-row-key="c"><thead><tr><th data-field="c">Country</th><th data-field="n">Orders</th></tr></thead><tbody><tr data-key="DE"><td>Germany</td><td>${n}</td></tr><tr data-key="NL"><td>Netherlands</td><td>20</td></tr></tbody></table>`;
  const at = [{ c: "DE", n: 10 }, { c: "NL", n: 20 }];
  assert.deepEqual((await checked(named(10), at)).said, []);
  assert.match((await checked(named(11), at)).said.join(), /shows "11"/);
});

test("data-where that fits several rows says which one was read", async () => {
  const rows = [{ region: "EMEA", n: 10 }, { region: "EMEA", n: 30 }];
  assert.match((await checked(`<b data-source="t" data-field="n" data-where="region=EMEA">40</b>`, rows)).said.join(), /is 10 \(the first of 2 rows with region=EMEA\)/);
  assert.deepEqual((await checked(`<b data-source="t" data-field="n" data-where="region=EMEA">10</b>`, rows)).said, []);
});

test("a downloaded copy knows its own filter again, as text or as a number", async () => {
  const dom = page(`<b data-draw="d"></b>`, { static: true, defaults: { y: 2024 }, filters: { t: ["y"] }, results: { t: ok([{ n: 10 }]) } });
  dom.run(`dash.draw('d', (el) => { const r = dash.data('t'); el.textContent = r.status === 'ok' ? r.data[0].n : r.status; });`);
  await tick(60);
  const seen = [text(dom, "[data-draw=d]")];
  for (const y of ["2023", "2024"]) { dom.run(`dash.setParams({ y: '${y}' })`); await tick(60); seen.push(text(dom, "[data-draw=d]")); }
  assert.deepEqual(seen, ["10", "error", "10"]);
});

test("a print says when its rows were loaded, not that they are as of the moment it is printed", async () => {
  const { dom } = await checked(`<b data-source="t" data-field="n">1</b>`, [{ n: 1 }], { more: { at: "2020-01-01T12:00:00.000Z" } });
  dom.win.send({ t: "print", on: true }); await tick();
  const foot = text(dom, ".oa-print-foot");
  assert.match(foot, /^Printed .+\. Data loaded .*2020/); assert.doesNotMatch(foot, /as of/i);
});

test("a source's columns whose text isn't all plain numbers are told to the agent", () => {
  const rows = [["950", "Ann", "2026-01-02", "12%", "1.234", "01.02.2026", 3], ["1,200", "12", "2026-01-03", "15%", "2.5", "02.02.2026", 4], [null, "Bob", "2026-01-04", "", "3", "03.02.2026", 5], ["(800)", "Eve", "2026-01-05", "9%", "4", "04.02.2026", 6]].map((r) => Object.fromEntries(r.map((v, i) => ["amount", "name", "day", "share", "n", "dotted", "num"].map((k, j) => (i === j ? [k, v] : null)).find(Boolean))));
  assert.deepEqual(oddNumbers(Object.keys(rows[0]), rows), ['amount: 2 of 3 aren\'t plain numbers, like "1,200", so + gives NaN for them', 'share: 3 of 3 aren\'t plain numbers, like "12%", so + gives NaN for them']);
});

test("a file with a comma for its decimals: a column with 1.234 for a thousand and more is told to the agent too", () => {
  const rows = [["Bolt", "1.234", "12,50", "52.3702"], ["Nut", "980", "3,75", "4.8952"], ["Rod", "12.500", "1.250,00", "51.9244"]].map(([Artikel, Aantal, Prijs, Lat]) => ({ Artikel, Aantal, Prijs, Lat }));
  assert.deepEqual(oddNumbers(Object.keys(rows[0]), rows), [
    'Aantal: 2 of 3 are thousands written with a point, like "1.234", as Prijs has a comma for its decimals ("12,50"): Number() reads them as one and a bit, so take the points out first',
    'Prijs: 3 of 3 aren\'t plain numbers, like "12,50", so + gives NaN for them',
  ]);
  // in one column; and where nothing shows a comma, 1.234 is what it says
  assert.match(oddNumbers(["n"], [{ n: "1.234" }, { n: "0,5" }]).join(), /1 of 2 is a thousand and more written with a point, like "1\.234": Number\(\) reads it/);
  assert.deepEqual(oddNumbers(["n"], [{ n: "1.234" }, { n: "980" }]), []);
  // a place on the map and a version have a point of their own
  assert.deepEqual(oddNumbers(["lat", "Longitude", "app version", "fee"], [{ lat: "52.370", Longitude: "4.895", "app version": "1.200", fee: "2,50" }, { lat: "51.924", Longitude: "4.478", "app version": "1.300", fee: "3,75" }]).map((x) => x.split(":")[0]), ["fee"]);
});
