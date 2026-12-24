// A dashboard by keyboard and by ear, in its frame (viewer/dash-read.js): Tab goes along what is on it, each says what it
// is from its data, Return goes in and Escape comes out, what changed is said once, and the page itself stays as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openFrame, hear, stops, tick, ok, theirs } from "./dash-ears.mjs";

const ROWS = [{ region: "North", month: "Jan", amount: 100 }, { region: "North", month: "Feb", amount: 300 }, { region: "South", month: "Jan", amount: 50 }, { region: "South", month: "Feb", amount: 150 }];
const SALES = { sales: ok(ROWS) };
const PAGE = `<h1>Sales</h1>
<div role="group" aria-label="Region"><select id="region" aria-label="Region"><option value="">All</option><option value="North">North</option><option value="South">South</option></select></div>
<section id="c1"><h2>Total sales</h2><b data-source="total" id="t">…</b></section>
<section id="c2"><h2>By month</h2><div data-draw="months" data-source="months"></div></section>
<section id="c3"><h2>All rows</h2><table data-source="shown" data-row-key="month"><thead><tr><th data-field="region">Region</th><th data-field="month">Month</th><th data-field="amount">Amount</th></tr></thead><tbody data-draw="rows"></tbody></table></section>
<script>
dash.calc("shown", { title: "Sales shown", inputs: ["sales"], fn: (rows) => rows.filter((r) => !dash.params().region || r.region === dash.params().region) });
dash.calc("total", { title: "Total", inputs: ["shown"], fn: (rows) => d3.sum(rows, (r) => r.amount) });
dash.calc("months", { title: "Sales by month", inputs: ["shown"], fn: (rows) => ["Jan", "Feb"].map((month) => ({ month, amount: d3.sum(rows.filter((r) => r.month === month), (r) => r.amount) })) });
dash.draw("months", (el) => {
  const d = dash.data("months");
  d3.select(el).selectAll("*").remove();
  if (d.status !== "ok") { el.textContent = d.message || "Loading"; return; }
  const svg = d3.select(el).append("svg").attr("width", 600).attr("height", 200);
  svg.append("g").attr("class", "tick").append("text").text("Jan");
  svg.selectAll("rect").data(d.data).join("rect").attr("width", 10).attr("height", (r) => r.amount);
  window.say && window.say(el, d.data);
});
dash.draw("rows", (el) => { el.innerHTML = (dash.data("shown").data || []).map((r) => "<tr><td>" + r.region + "</td><td>" + r.month + "</td><td>" + r.amount + "</td></tr>").join(""); });
dash.onData(() => { const t = dash.data("total"); document.querySelector("#t").textContent = t.status === "ok" ? "€" + t.data : "–"; });
</script>`;
const SAYS = `<script>window.say = (el, rows) => dash.describe(el, { type: "bar", title: "Sales by month" }, { labels: rows.map((r) => r.month), series: [{ name: "Amount", values: rows.map((r) => r.amount), unit: "€" }], over: "Month" });</script>`;
const open = async (html = PAGE, more = {}, results = SALES) => { const f = await openFrame(html, { params: { region: "" }, ...more }); await f.send(results); return f; };
// a press as a browser gives it, to what has the focus; true when the page took it
const press = async (f, key, mods = {}) => { let took = false; const on = f.doc.activeElement; on.dispatchEvent({ type: "keydown", key, code: "", bubbles: true, target: on, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods, preventDefault() { took = true; this.defaultPrevented = true; }, stopPropagation() {} }); await tick(5); return took; };
// (an element is compared by itself: the fake page is too big to print)
const at = (f, el, why) => assert.ok(f.doc.activeElement === el, `${why || "the focus"}: on ${f.doc.activeElement.localName} "${hear(f.doc.activeElement)}"`);
const on = (f) => hear(f.doc.activeElement);

test("Tab stops at each field, figure, chart and table in the order of the page, and each says what it is", async () => {
  const f = await open(SAYS + PAGE);
  assert.deepEqual(stops(f), ["select Region", "Total sales, €600. From Sales.", "Column chart: Sales by month. Amount by Month. Jan: €150; Feb: €450. From Sales.", "All rows | From Sales."]);
  assert.equal(f.check().state, "passed");
  assert.deepEqual(f.hints(), []);
});

test("a figure says its value as a person would, its change, and what is wrong with it", async () => {
  const T = (inner, script = "") => `<div class="cards">${inner}</div><script>dash.calc("k", { title: "Figures", inputs: ["sales"], fn: () => [{ name: "Net revenue", value: 1200000, compare: -0.04 }, { name: "Refunds", value: 12, compare: null }] });dash.onData(() => { dash.data("k"); ${script} });</script>`;
  const f = await open(T('<section><h3>Net revenue</h3><b data-source="k" data-field="value" data-row="0">€1.2M</b><i data-source="k" data-field="compare" data-row="0">▼ 4%</i></section><section><h3>Refunds</h3><b data-source="k" data-field="value" data-row="1">30</b></section><section><b data-source="k" data-field="value" data-row="1">–</b></section><p>In all <b data-source="k" data-field="value" data-row="1">12</b> came back.</p>'));
  const [net, change, wrong, blank, inline] = [...f.all("[data-source]")].map(hear);
  assert.equal(net, "Net revenue, €1.2 million. down 4%. From Sales.");
  assert.equal(change, "Net revenue, down 4%. From Sales.");
  assert.equal(f.all("[data-source]")[1].getAttribute("tabindex"), null, "the change is said with its figure, so it is no stop of its own");
  assert.equal(wrong, "Refunds, 30, doesn’t match its data, which says 12. From Sales.");
  assert.equal(blank, "Refunds, empty, but its data says 12. From Sales.");
  assert.equal(inline, "12 | Refunds. From Sales.", "in a sentence only the number: the words around it say the rest");
  assert.equal(f.check().state, "failed");
});

test("a source that didn't load: the figure and the chart say so, and nothing is made up", async () => {
  const f = await open(PAGE, {}, { sales: { status: "error", message: "the file is gone", rows: [], columns: [] } });
  assert.equal(stops(f)[1], "Total sales, not loaded. From Sales.");
  assert.equal(stops(f)[2], "By month, Sales didn't load: the file is gone. From Sales.");
  assert.equal(f.said().length, 1);
  assert.equal(f.said()[0], "Sales didn’t load: the file is gone.");
});

// ---------- charts

const chart = (draw, head = "<h2>By month</h2>") => `<section id="c">${head}<div data-draw="m"></div></section><script>
dash.calc("months", { title: "Sales by month", inputs: ["sales"], fn: () => [{ month: "Jan", amount: 150 }, { month: "Feb", amount: 450 }] });
dash.draw("m", (el) => { const rows = dash.data("months").data || []; d3.select(el).selectAll("*").remove(); if (!rows.length) return; const svg = d3.select(el).append("svg").attr("width", 600).attr("height", 200); svg.append("g").attr("class", "tick").append("text").text("Jan"); ${draw} });</script>`;
test("a chart that says nothing of itself is told from the rows on its marks, else from the rows it read, else not at all", async () => {
  const say = async (draw, head) => { const f = await open(chart(draw, head)); return stops(f)[0]; };
  assert.equal(await say('svg.selectAll("rect").data(rows).join("rect");'), "Chart: By month. Amount by month. Jan: 150; Feb: 450. From Sales.");
  assert.equal(await say('svg.append("path").datum(rows).attr("d", d3.line().x((r, i) => i * 10).y((r) => r.amount));'), "Line chart: By month. Amount by month. Jan: 150; Feb: 450. From Sales.");
  assert.equal(await say('svg.selectAll("rect").data(rows.map((r) => r.amount * 2)).join("rect");'), "Chart: By month. Made from Sales by month: 2 rows of month and amount. From Sales.");
  assert.equal(await say('svg.attr("aria-label", "Sales went up in spring").selectAll("rect").data(rows).join("rect");'), "Chart: By month. Amount by month. Jan: 150; Feb: 450. The page calls it “Sales went up in spring”. From Sales.");
  const none = await open('<section><h2>Our logo</h2><div data-draw="x"></div></section><script>dash.draw("x", (el) => { d3.select(el).append("svg").attr("width", 600).append("rect"); });</script>');
  assert.equal(stops(none)[0], "Our logo. A drawing without a description.");
});

test("Return on a chart shows the drawn numbers as a table, Escape goes back to the chart", async () => {
  const f = await open(SAYS + PAGE), c = f.$('[data-draw="months"]');
  c.focus();
  assert.ok(await press(f, "Enter"));
  const box = f.$(".oa-numbers"), table = box.querySelector("table");
  at(f, table);
  assert.deepEqual([...table.querySelectorAll("tr")].map((r) => [...r.children].map((x) => x.textContent)), [["Month", "Amount"], ["Jan", "€150"], ["Feb", "€450"]]);
  await press(f, "ArrowDown");
  assert.match(on(f), /Jan/);
  await press(f, "ArrowRight");
  assert.equal(on(f), "Amount: €150");
  await press(f, "Escape");
  at(f, c);
  assert.ok(!f.$(".oa-numbers"));
  assert.ok(!/oa-numbers/.test(f.posted("report").at(-1).page.html));
});

// ---------- in and out

test("Return on a figure goes to its source, comment and Ask agent; Escape comes out, Tab goes on", async () => {
  const f = await open(), t = f.$("#t");
  t.focus();
  assert.ok(await press(f, "Enter"));
  assert.equal(f.doc.activeElement.textContent, "Source");
  await press(f, "ArrowRight");
  const second = f.doc.activeElement;
  assert.notEqual(second.textContent, "Source");
  await press(f, "ArrowLeft");
  f.doc.activeElement.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  assert.equal(f.posted("pick").at(-1).info.source, "total");
  assert.equal(f.posted("pick").at(-1).key, true);
  t.focus(); await press(f, "Enter");
  await press(f, "Escape");
  at(f, t);
});

test("in a table the arrows go from cell to cell, each with its column, and Escape comes out", async () => {
  const f = await open(), table = f.$("table");
  table.focus();
  await press(f, "Enter");
  assert.equal(on(f), "Region: North");
  await press(f, "End");
  assert.equal(on(f), "Amount: 100");
  await press(f, "ArrowDown");
  assert.equal(on(f), "North, Amount: 300");
  for (let i = 0; i < 9; i++) await press(f, "ArrowDown");
  assert.equal(on(f), "South, Amount: 150", "the last row holds");
  await press(f, "Escape");
  at(f, table);
  assert.equal(f.all("td[tabindex]").length, 0, "nothing stays on the cells");
});

test("the page's own keys stay its own: Return on its button, letters in its field", async () => {
  const f = await open('<button id="b">Go</button><input id="i" aria-label="Find"><b id="t2" data-source="sales" data-field="amount" data-row="0">100</b>');
  f.$("#b").focus(); assert.equal(await press(f, "Enter"), false);
  f.$("#i").focus(); for (const k of ["s", "c", "v", "e", "Enter", "ArrowLeft"]) assert.equal(await press(f, k), false, k);
  assert.equal(f.posted("key").length, 0);
  assert.ok(await press(f, "F6"), "but F6 leaves it");
});

// ---------- the page stays as it was

test("what is put on the page is in nothing an agent reads, the pencil saves or the check sees", async () => {
  const f = await open(SAYS + PAGE), html = () => f.posted("report").at(-1).page.html;
  assert.doesNotMatch(html(), /tabindex|aria-roledescription|aria-description|data-oa-own|role="img"/);
  assert.match(html(), /aria-label="Column chart: Sales by month\./, "only what the drawing said of itself");
  await f.post({ t: "mode", mode: "pencil" });
  assert.ok(f.all("[aria-roledescription]").every(theirs), "not while the pencil is out");
  assert.equal(f.all("[aria-roledescription]").length, 0);
  await f.post({ t: "mode", mode: "select" });
  await tick(100);
  assert.equal(stops(f).length, 4);
});

test("a chart that drew nothing and a figure left blank still fail the check", async () => {
  const f = await open('<section><h2>Empty</h2><div data-draw="e" data-source="all"></div></section><section><h2>Blank</h2><b data-source="sales" data-field="amount" data-row="0"></b></section><script>dash.calc("all", { inputs: ["sales"], fn: (rows) => d3.sum(rows, (r) => r.amount) }); dash.draw("e", () => { dash.data("all"); });</script>');
  assert.equal(f.check().state, "failed");
  assert.equal(f.check().page.length, 2, JSON.stringify(f.check().page));
});

test("what the page set itself comes back when ours goes", async () => {
  const f = await open('<section><h2>Top</h2><b id="x" role="note" aria-label="Biggest sale" data-source="sales" data-field="amount" data-row="1">300</b></section>');
  assert.equal(hear(f.$("#x")), "Biggest sale, 300. From Sales.");
  assert.equal(f.$("#x").getAttribute("role"), "note");
  await f.post({ t: "mode", mode: "pencil" });
  assert.equal(f.$("#x").getAttribute("aria-label"), "Biggest sale");
  assert.equal(f.$("#x").getAttribute("tabindex"), null);
});

// ---------- drawn again

test("the focus stays when what had it is drawn again, also in a table's cell", async () => {
  const f = await open(SAYS + PAGE);
  f.$("table").focus(); await press(f, "Enter"); await press(f, "ArrowRight");
  const n = f.posted("report").length;
  await f.send({ sales: ok(ROWS.map((r) => ({ ...r, amount: r.amount + 1 }))) });
  assert.ok(f.posted("report").length > n);
  assert.equal(f.doc.activeElement.textContent, "Jan");
  f.$('[data-draw="months"]').focus();
  await f.send(SALES);
  at(f, f.$('[data-draw="months"]'));
  assert.match(on(f), /Jan: €150; Feb: €450/);
});

test("filter buttons that draw themselves again keep the one that was pressed, and it says what it did", async () => {
  const f = await open(PAGE.replace(/<select[\s\S]*?<\/select>/, '<span data-draw="buttons"></span>').replace("<script>", '<script>dash.draw("buttons", (el) => { el.innerHTML = ""; for (const v of ["", "North", "South"]) { const b = document.createElement("button"); b.textContent = v || "All"; b.setAttribute("aria-pressed", String(dash.params().region === v)); b.addEventListener("click", () => dash.setParams({ region: v })); el.append(b); } });'));
  const south = () => f.all("button").find((b) => b.textContent === "South"), was = south(), n = f.dom.posted.length;
  was.focus();
  was.click();
  await f.settled(n, "settled");
  assert.ok(south() !== was, "drawn again");
  at(f, south());
  assert.deepEqual(f.said(), ["Region: South. 2 of 4 rows."]);
});

// ---------- said once

const pick = async (f, v) => { const s = f.$("#region"); s.focus(); s.value = v; const n = f.dom.posted.length; f.run(`dash.setParams({ region: ${JSON.stringify(v)} })`); await f.post({ t: "report" }); await f.settled(n, "settled"); };
test("a filter: its name, its value and how many rows are left, once", async () => {
  const f = await open();
  assert.deepEqual(f.said(), [], "nothing on opening");
  await pick(f, "North");
  assert.deepEqual(f.said(), ["Region: North. 2 of 4 rows."]);
  await pick(f, "");
  assert.equal(f.said().at(-1), "Region: All. 4 of 4 rows.");
});

test("no count when it isn't sure that the rows are the source's own", async () => {
  const f = await open(PAGE.replace("rows.filter((r) => !dash.params().region || r.region === dash.params().region)", "rows.filter((r) => !dash.params().region || r.region === dash.params().region).map((r) => ({ ...r }))"));
  await pick(f, "North");
  assert.deepEqual(f.said(), ["Region: North."]);
});

test("loaded again: asked for, it says how many numbers changed; by itself, only when some did", async () => {
  const f = await open();
  const again = async (why, rows) => { const n = f.said().length; await f.post({ t: "again" }); await f.post({ t: "again", why }); await f.send({ sales: ok(rows) }); await tick(400); return f.said().slice(n); };
  assert.deepEqual(await again("timer", ROWS), []);
  assert.deepEqual(await again("asked", ROWS), ["Numbers loaded again, nothing changed."]);
  assert.deepEqual(await again("timer", ROWS.map((r, i) => (i ? r : { ...r, amount: 101 }))), ["Numbers loaded again, 1 changed."]);
  assert.deepEqual(await again("asked", ROWS), ["Numbers loaded again, 1 changed."]);
});

test("a source that fails is said once, and again when it is back", async () => {
  const f = await open(), bad = { sales: { status: "error", message: "timed out", rows: [], columns: [] } };
  for (const r of [bad, bad, SALES]) { await f.send(r); await tick(400); }
  assert.deepEqual(f.said().map((t) => t.replace(/ \d+ numbers? .*/, "")), ["Sales didn’t load: timed out.", "Sales loads again."]);
});

// ---------- what the check tells an agent

test("hints: a chart that says nothing of itself, numbers that are in no row, a nameless field; the check passes with them", async () => {
  const bare = await open(chart('svg.selectAll("rect").data(rows).join("rect");'));
  assert.equal(bare.check().state, "passed");
  assert.match(bare.hints()[0].what, /call dash\.describe/);
  const odd = await open(chart('svg.append("rect"); dash.describe(el, "bar", { labels: ["Jan", "Feb"], series: [{ name: "Amount", values: [150, 451] }] });'));
  assert.match(odd.hints()[0].what, /^1 of the numbers given to dash\.describe \(like 451\) is in no row of months/);
  const bad = await open(chart('svg.append("rect"); dash.describe(el, "bar", { labels: ["Jan"], series: [{ name: "Amount", values: [150, 450] }] });'));
  assert.match(bad.hints()[0].what, /needs as many values/);
  const field = await open('<input id="q"><label>Month <select id="m"><option>Jan</option></select></label>');
  assert.deepEqual(field.hints().map((h) => h.what), ["a field without a name: give it a <label> or an aria-label"]);
});

test("a downloaded copy speaks for itself", async () => {
  const f = await openFrame(SAYS + PAGE, { params: { region: "" }, static: true, results: SALES });
  await tick(300);
  assert.equal(stops(f).length, 4);
  assert.equal(f.$(".oa-say").getAttribute("role"), "status");
  f.$("#region").focus(); f.$("#region").value = "South";
  f.run('dash.setParams({ region: "South" })');
  for (let i = 0; i < 200 && !f.$(".oa-say").textContent; i++) await tick();
  assert.equal(f.$(".oa-say").textContent, "Region: South. 2 of 4 rows.");
  f.$("#t").focus();
  await press(f, "Enter");
  at(f, f.$("#t"), "no app, so no comments to go to");
  f.$('[data-draw="months"]').focus(); await press(f, "Enter");
  assert.deepEqual([...f.all(".oa-numbers button")].map((b) => b.textContent), ["Close"]);
});
