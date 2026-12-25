// A dashboard changed by hand is its page's own file changed (viewer/dash-hand.js): what an agent wrote on it by itself
// goes on working after a filter is put at the top, a card is deleted, a part made wider; and a page that comes in while a
// part is held doesn't leave the open one behind for good. On the fake DOM, against the real server.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, until, sleep, api } from "./dash-page-dom.mjs";
import { partAt, without, withFilter, firstFilter, lastPart, widened, sized, isWide } from "../viewer/dash-hand.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const html = (text) => ({ op: "set", path: "files/index.html", data: { text } });
const boardAt = (a) => { const b = `/api/artifacts/${a.id}/dash`; return { a, b, get: () => api("GET", b), stored: async () => (await api("GET", b)).files["index.html"], write: (text) => api("POST", `${b}/write`, { writes: [html(text)], as: "agent", name: "Writer" }) }; };
const board = async (text) => { const d = boardAt(await api("POST", "/api/artifacts", { type: "data", title: "Page" })); await d.write(text); return d; };

test("a first filter: an agent's own calculations follow it too, whichever way they read the rows, and the ones past the rows are counted", async () => {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Picnic" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Kind", "Cost"], ["Tea", "Drink", 3], ["Bread", "Food", 2], ["Blanket", "Thing", 5], ["Jam", "Food", 9]] }] });
  const d = boardAt(await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" }));
  const made = await d.stored(), end = made.lastIndexOf("</script>");
  const mine = made.slice(0, end) + `dash.calc("both", {inputs: ["picnic_rows", "picnic"], title: "Both", fn: (rows, all) => [{ n: rows.length }]});
dash.draw("m1", (el) => { const r = dash.data("both"); el.textContent = r.status === "ok" ? r.data[0].n : ""; });
const SRC = 'picnic_rows';
dash.draw("m2", (el) => { const r = dash.data(SRC); el.textContent = r.status === "ok" ? r.data.length : ""; });
` + made.slice(end).replace("</script>", '</script>\n<b id="m1" data-draw="m1"></b> <b id="m2" data-draw="m2"></b>');
  const f = firstFilter(mine);
  assert.ok(f?.left.includes("Kind"), "the page was made without a filter");
  const { text, own } = withFilter(mine, f, "Kind", { esc });
  assert.equal(own, 1, "the one that reads the source itself besides");
  assert.equal(withFilter(made, firstFilter(made), "Kind", { esc }).own, 0);
  await d.write(text);
  const p = await openPage(d);
  await until(() => p.text("#m1") === "4" && p.text("#m2") === "4", "every row before anything is picked");
  p.run('dash.setParams({ pick1: "Food" })');
  await until(() => p.text("#m1") === "2" && p.text("#m2") === "2", "the two of Food in both");
  assert.match(p.text("#counted"), /4|four/i, "the line at the top still counts every row");
});

const FILLS = `<h1>Orders</h1>
<div class="charts">
<section class="card" id="late"><h3>Late</h3><b id="late_n"></b></section>
<section class="card" id="open"><h3>Open</h3><b id="open_n"></b></section>
<section class="card" id="paid" title="paid > 100"><h3>Paid</h3><b id="paid_n"></b></section>
</div>
<p id="p" data-draw="go"></p>
<script>
const put = (id, v) => { document.getElementById(id).textContent = v; };
dash.draw("go", () => { put("open_n", 7); put("late_n", 3); put("paid_n", "1,840"); });
</script>`;
test("one card deleted, the others keep their figures when one script fills them all by id", async () => {
  const { text } = without(FILLS, "open");
  const d = await board(text), p = await openPage(d);
  await until(() => p.text("#paid_n") === "1,840", "the last one is filled");
  assert.equal(p.text("#late_n"), "3");
  assert.match(text, /<div hidden style="display:none" data-deleted><section class="card" id="open">/, "it is there for the script, and nobody sees it");
  // the next part added goes under one that shows
  assert.equal(lastPart(without(FILLS, "paid").text), partAt(FILLS, "open").end);
  // a part no script looks up goes whole
  const drawn = '<section id="a"><b data-draw="a"></b></section>\n<section id="b"><b data-draw="b"></b></section>\n<script>dash.draw("a", (el) => {}); dash.draw("b", (el) => {});</script>';
  assert.equal(without(drawn, "a").text, drawn.slice(drawn.indexOf('<section id="b"')));
});

test("a part with a > in one of its attributes is found and cut whole", () => {
  const p = partAt(FILLS, "paid");
  assert.equal(p.tag, '<section class="card" id="paid" title="paid > 100">');
  assert.ok(FILLS.slice(p.at, p.end).endsWith("</b></section>"));
  // across the whole row and back again: the tag as it was
  const wide = widened(p.tag, true);
  assert.equal(wide, '<section class="card" id="paid" title="paid > 100" style="grid-column:1/-1">');
  assert.equal(widened(wide, false), p.tag);
  assert.equal(widened('<section title="a > b" style=\'color:red\' id="q">', true), '<section title="a > b" style=\'grid-column:1/-1;color:red\' id="q">');
  // so many columns, whatever quotes the page is written in, and the width it had is gone
  assert.equal(sized("<section id='q' style='color:red'>", "grid-column:span 2"), "<section id='q' style='grid-column:span 2;color:red'>");
  assert.equal(sized("<section id='q' style='grid-column: span 2; color:red'>", ""), "<section id='q' style='color:red'>");
  assert.equal(sized('<section style="grid-column:span 2" id="q">', ""), '<section id="q">');
  assert.equal(widened('<section id="q" style="grid-column: span 2">', true), '<section id="q" style="grid-column:1/-1">', "not both: the later one would hold");
  assert.equal(sized('<section id="q" style="background:url(data:image/png;base64,AA)">', "grid-column:span 3"), '<section id="q" style="grid-column:span 3;background:url(data:image/png;base64,AA)">');
  assert.ok(isWide('<section style="color:red; grid-column: 1 / -1">'), "as an agent writes it");
  // an id that only stands in another attribute's words is none
  assert.equal(partAt('<p title="id=&quot;x&quot; > id=x"></p><p id="x">y</p>', "x").tag, '<p id="x">');
});

test("an agent's new page that comes in while a part is held shows once it is let go, and what it writes after that too", async () => {
  const page = (w) => `<h1 id="t">${w}</h1>\n<div class="charts">\n<section class="card" id="c1"><h3>One</h3></section>\n<section class="card" id="c2"><h3>Two</h3></section>\n</div>\n`;
  const d = await board(page("one"));
  const p = await openPage(d);
  await until(() => p.text("#t") === "one", "the page is up");
  const held = p.st.frame, win = held.el.frame.win, from = (m) => win.parent.postMessage({ oa: "dash", ...m });
  // the new page is being drawn when the part is picked up
  await d.write(page("two"));
  await until(() => p.st.next, "the new page is on its way");
  from({ t: "lift", on: true });
  await until(() => p.st.liftHeld, "it waits");
  await sleep(150);
  assert.equal(p.st.frame, held, "the page the part is held in stays");
  from({ t: "lift", on: false });
  await until(() => p.text("#t") === "two", "let go: the page as it is now");
  await d.write(page("three"));
  await until(() => p.text("#t") === "three", "and it goes on following");
});
