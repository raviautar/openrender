// A dashboard by keyboard alone, on its page and in its frame: the one shortcut list is read the same in both, each key
// on it does something, F6 goes round, and what had the focus has it again when a panel, a card or the page is drawn anew.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { pressKey } from "./fake-dom.mjs";
import { useServer, openPage, closePages, until, sleep, api } from "./dash-page-dom.mjs";
import { openFrame, hear, ok } from "./dash-ears.mjs";

let S, keys, presses;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());

const HTML = `<h1 id="h">Sales</h1><section id="one"><h2>Total</h2><b id="k" data-source="sales" data-field="amount" data-row="0"></b></section><section id="two"><h2>All</h2><table data-source="sales" data-row-key="region"><thead><tr><th data-field="region">Region</th><th data-field="amount">Amount</th></tr></thead><tbody data-draw="rows"></tbody></table></section>
<script>dash.draw("rows", (el) => { el.innerHTML = (dash.data("sales").data || []).map((r) => "<tr><td>" + r.region + "</td><td>" + r.amount + "</td></tr>").join(""); });
dash.onData(() => { document.querySelector("#k").textContent = (dash.data("sales").data || [{}])[0].amount; });</script>`;
const html = (text) => ({ op: "set", path: "files/index.html", data: { text } });
async function dashboard(writes = [html(HTML)]) {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Sales" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["region", "amount"], ["North", 100], ["South", 50]] }] });
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Page" }), b = `/api/artifacts/${a.id}/dash`;
  const write = (w) => api("POST", `${b}/write`, { writes: w, as: "agent", name: "Writer" });
  await write([{ op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "sheet", artifact: sh.id } } }, ...writes]);
  const p = await openPage({ a, b });
  keys ||= await import("../viewer/keys.js");
  presses ||= await import("./key-presses.mjs");
  await until(() => p.text("#k") === "100" && p.el("#k").getAttribute("tabindex") === "0", "the numbers, and a way to them");
  return Object.assign(p, { write, sheet: sh.id });
}
// The page's keyboard: a key to what has the focus, then to the window; a key the frame passes on goes the same way.
async function page(...a) {
  const p = await dashboard(...a);
  globalThis.KeyboardEvent = class { constructor(type, o) { Object.assign(this, { type }, o); } };
  p.doc.dispatchEvent = (e) => p.key(e.key, e);
  p.key = (key, o = {}) => pressKey(p.doc, key, { code: "", shiftKey: !!o.shiftKey, altKey: !!o.altKey, metaKey: !!o.metaKey, ctrlKey: !!o.ctrlKey, ...(o.code ? { code: o.code } : {}) }, { rest: [(e) => p.fire("keydown", e)] });
  return p;
}
const within = (p) => p.st.frame.el.frame.document;
// a key pressed in the frame, and what it passes on done on the page
const inside = async (p, key, o) => { const e = pressKey(within(p), key, o); await sleep(15); return e; };
const at = (el, want, why) => assert.ok(el === want, `${why || "the focus"}: on ${el?.localName} "${el ? hear(el) : ""}"`);

test("the frame reads a press as the list does", async () => {
  await dashboard();
  const f = await openFrame('<b data-source="sales" data-field="amount" data-row="0">1</b>');
  await f.send({ sales: ok([{ amount: 1 }]) });
  const PASSED = ["area", "areaBack", "find", "search", "help", "full", "print", "save", "toolbar", "undo", "redo", "select", "pencil", "sources", "comment"];
  const odd = [{ key: "-", code: "Slash", metaKey: true }, { key: "м", code: "KeyV" }, { key: "ы", code: "KeyS" }, { key: "/", code: "Digit7", metaKey: true, shiftKey: true }, { key: "с", code: "KeyC", altKey: true, metaKey: true }];
  for (const p of [...presses.everyPress(), ...odd.map((o) => ({ shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...o }))]) {
    const n = f.posted("key").length, is = keys.pressed("data", p), e = pressKey(f.doc, p.key, p, { target: f.doc.body });
    if (p.key === "Escape") continue;
    const want = PASSED.some((id) => is.has(id));
    assert.equal(f.posted("key").length - n, want ? 1 : 0, `${presses.nameOf(p)} is ${[...is]}`);
    if (want) assert.ok(e.defaultPrevented, `${presses.nameOf(p)}: the browser's own use of it`);
  }
});

test("F6 goes round the top bar, the dashboard, its panel and its tools, from inside the dashboard too", async () => {
  const p = await page();
  p.q(".subbar .left").innerHTML = '<button id="top">Menu</button>';
  p.q("#toolbar").innerHTML ||= '<button id="tool">Tool</button>';
  const area = () => { const a = p.doc.activeElement; return a.localName === "iframe" ? "dashboard" : a.closest(".subbar, .topbar") ? "top" : a.closest(".dx-panel") ? "panel" : a.closest("#toolbar") ? "tools" : a.closest(".dx-card") ? "card" : a.localName; };
  p.q("#dx-sources").focus(); p.key("s"); await sleep(40);
  const round = [];
  for (let i = 0; i < 4; i++) { if (area() === "dashboard") await inside(p, "F6"); else p.key("F6"); await sleep(15); round.push(area()); }
  assert.deepEqual(round, ["tools", "top", "dashboard", "panel"]);
  p.key("F6", { shiftKey: true }); await sleep(15);
  assert.equal(area(), "dashboard");
  await inside(p, "F6", { shiftKey: true });
  assert.equal(area(), "top");
});

test("F6 leaves a comment being written, and a source's request", async () => {
  const p = await page();
  p.key("c"); await sleep(20);
  assert.equal(p.doc.activeElement.localName, "textarea");
  p.key("F6"); await sleep(15);
  assert.ok(!p.doc.activeElement.closest(".dx-card"), "out of the card");
});

test("the panel: the focus goes in, back to what opened it, and stays on what was drawn anew", async () => {
  const p = await page(), button = p.q("#dx-sources");
  button.focus(); p.key("s"); await sleep(60);
  assert.ok(p.q(".dx-panel").contains(p.doc.activeElement));
  p.q('.dx-src[data-id="sales"]').focus(); p.doc.activeElement.click(); await sleep(30);
  assert.equal(p.doc.activeElement.getAttribute("aria-label"), "All sources", "the way back is the first thing in a source");
  p.doc.activeElement.click(); await sleep(30);
  assert.equal(p.doc.activeElement.dataset.id, "sales", "and back in the list it is on that source");
  await api("POST", `/api/artifacts/${p.sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "B2", values: [[101]] }] });
  await p.write([{ op: "update", path: "datasets/sales", data: { title: "Sales 2026" } }]);
  await until(() => /Sales 2026/.test(p.q(".dx-panel").textContent), "the new title");
  assert.equal(p.doc.activeElement.dataset.id, "sales", "drawn again under the focus");
  p.key("Escape"); await sleep(20);
  assert.ok(!p.q(".dx-panel"));
  at(p.doc.activeElement, button);
});

test("Return on a figure, Source: the panel has the focus; Escape goes back to the figure", async () => {
  const p = await page(), d = within(p);
  d.querySelector("#k").focus();
  await inside(p, "Enter");
  await inside(p, "Enter");            // (Source is the first in the small bar)
  await sleep(60);
  assert.ok(p.q(".dx-panel").contains(p.doc.activeElement));
  p.key("Escape"); await sleep(30);
  assert.equal(p.doc.activeElement.localName, "iframe");
  at(d.activeElement, d.querySelector("#k"));
});

test("a comment by key: its card has the focus and names the figure, and closing it goes back there", async () => {
  const p = await page(), d = within(p);
  d.querySelector("#k").focus();
  await inside(p, "c"); await sleep(30);
  const card = p.q(".dx-card");
  assert.equal(p.doc.activeElement.localName, "textarea");
  assert.equal(card.getAttribute("role"), "dialog");
  assert.match(card.getAttribute("aria-label"), /^Comment on .*100/);
  p.key("Escape"); await sleep(30);
  assert.ok(card.hidden);
  at(d.activeElement, d.querySelector("#k"));
});

test("an agent writes the page anew: who was in it is at the same place, and who wasn't is left alone", async () => {
  const p = await page();
  p.doc.querySelector("#dash-stage iframe").focus();
  within(p).querySelector("table").focus();
  await inside(p, "Enter"); await inside(p, "ArrowRight");
  assert.equal(within(p).activeElement.textContent, "100");
  const was = p.st.frame;
  await p.write([html(HTML.replace("<h2>All</h2>", "<h2>All of them</h2>"))]);
  await until(() => p.st.frame !== was && p.text("#two h2") === "All of them" && within(p).activeElement?.textContent === "100", "the cell again", 8000);
  assert.equal(p.doc.activeElement.localName, "iframe");
  p.q("#dx-sources").focus();
  const now = p.st.frame;
  await p.write([html(HTML)]);
  await until(() => p.st.frame !== now && p.text("#two h2") === "All", "the next page", 8000);
  await sleep(100);
  at(p.doc.activeElement, p.q("#dx-sources"));
});

test("every key of the list does something, on the page or in the dashboard", async () => {
  const p = await page();
  const toolbar = p.st.tool, silent = [];
  let printed = 0; globalThis.print = () => { printed++; };
  for (const { id, keys: ks } of presses.rowsOf("data")) {
    if (["find", "search", "help", "full", "toolbar", "playShort", "chapter", "next", "prev", "post", "done", "newline", "bold", "italic", "cells", "rowEnds", "in", "menu", "undo", "cancel"].includes(id)) continue;      // every page's, the browser's, a short's; and in and out, and a part's menu: above, in dash-reader.test.mjs and dash-kind-browser.test.mjs
    for (const k of ks) for (const x of presses.pressesOf(k)) {
      p.q("#dx-sources").focus();
      const state = () => JSON.stringify([p.st.tool, !!p.q(".dx-panel"), p.q(".dx-card")?.hidden, p.doc.activeElement === p.q("#dx-sources")]), was = state();
      const e = p.key(x.key, x); await sleep(10);
      if (!e.defaultPrevented && state() === was && !(id === "select" && toolbar === "select")) silent.push(`${id} ${k}`);
      p.q(".dx-card").hidden = true;
    }
  }
  assert.deepEqual(silent, []);
});
