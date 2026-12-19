// The side panel and the page list by keyboard (viewer/panel.js, page-list.js), on a design's whole page: the layers as a
// tree, their menu and order, the tabs, the names of the fields, and the focus kept when the panel is drawn again.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDesign, sleep, until } from "./deck-page.mjs";

let s = null, page = null, panel = null;
const SHIFT = { shiftKey: true }, ALT = { altKey: true };
const HTML = '<!doctype html><html><body><div style="position:relative"><h1>Hello</h1><div style="display:flex"><button>Go</button><p>Words</p></div></div></body></html>';
const $ = (q) => page.document.querySelector(q), at = () => page.document.activeElement, menu = () => $(".menu");
const row = () => at().dataset?.key, press = (k, o) => page.press(k, o);
const post = async (url, body) => { const r = await fetch(s.url + url, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }), j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };

before(async () => {
  s = await startServer({ watch: false });
  const { id } = await post("/api/artifacts", { type: "design", title: "T" });
  await post(`/api/artifacts/${id}/canvas/ops`, { ops: [
    { op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "First" }, html: HTML }, { op: "note.add", id: "n1", note: { text: "Hi", x: 0, y: 500, w: 200 } },
    { op: "page.add", page: { id: "p2", name: "Two" } }, { op: "page.add", page: { id: "p3", name: "Three" } }] });
  page = await openDesign(s.url, id);
  const { initPanel } = await import("../viewer/panel.js");
  panel = page.in(() => initPanel({ kind: "design", D: page.D }, {}));
  await page.in(() => page.click($("#panel-btn")));
  page.document.body.classList.add("by-keys");       // (as after a Tab)
});
after(async () => { await s.stop(); setTimeout(() => process.exit(), 50); });
const tree = () => $(".sp-layers");

// (A frame that is slow to answer leaves the list without rows for a moment.)
const walk = async (k) => { await until(row, "a row"); press(k); await sleep(5); await until(row, "a row"); };

test("the layers are a tree: one stop for Tab, the arrows along and in and out, each with its level", async () => {
  assert.equal(tree().getAttribute("role"), "tree");
  assert.equal(tree().querySelectorAll('[tabindex="0"]').length, 1);
  page.in(() => tree().querySelector('[tabindex="0"]').focus());
  assert.equal(row(), "n:n1");
  await walk("ArrowDown");
  assert.equal(row(), "b:A.dc.html");
  await walk("ArrowRight");
  assert.equal(at().getAttribute("aria-expanded"), "true");
  assert.equal(row(), "b:A.dc.html", "opened, and the focus still on it");
  await until(() => tree().querySelector('[data-key="e:A.dc.html|0"]'), "its elements");
  assert.equal(row(), "b:A.dc.html", "also when its elements come");
  await walk("ArrowRight");
  assert.equal(row(), "e:A.dc.html|0");
  assert.equal(at().getAttribute("aria-level"), "2");
  await walk("ArrowRight"); await walk("ArrowRight");
  assert.equal(row(), "e:A.dc.html|0.0");
  await walk("ArrowLeft");
  assert.equal(row(), "e:A.dc.html|0");
  await walk("Home");
  assert.equal(row(), "n:n1");
  await walk("End");
  assert.equal(row(), "e:A.dc.html|0.1");
});

test("Return selects a layer, the focus stays on it, and the arrows don't move what is selected", async () => {
  press("Home");
  press("Enter");
  assert.deepEqual(page.D.E.selection(), ["n:n1"]);
  assert.equal(at().getAttribute("aria-selected"), "true");
  const was = JSON.stringify(page.D.canvas.notes.n1);
  press("ArrowDown"); press("ArrowUp");
  assert.equal(JSON.stringify(page.D.canvas.notes.n1), was);
});

test("Shift+F10 on a layer selects it and opens its menu; Escape gives the focus back to the layer", async () => {
  press("ArrowDown");
  press("F10", SHIFT);
  await until(menu, "its menu");
  assert.deepEqual(page.D.E.selection(), ["b:A.dc.html"]);
  press("Escape");
  await sleep(10);
  assert.equal(menu(), null);
  assert.equal(row(), "b:A.dc.html");
});

test("Option+arrow changes an element's order, and the focus goes with it", async () => {
  // (The artboard's layers are read again after the test before this one: End is the last of them once they are there.)
  const to = async (k, want) => { for (let n = 0; n < 100 && row() !== want; n++) { if (row()) press(k); await sleep(20); } assert.equal(row(), want); };
  await to("End", "e:A.dc.html|0.1");
  await to("ArrowRight", "e:A.dc.html|0.1.0");
  press("ArrowDown", ALT);
  await until(async () => /Words.*Go/s.test((await fetch(`${s.url}/a/${page.D.id}/files/project/A.dc.html`).then((r) => r.text()))), "the new order on the server");
  await until(() => row() === "e:A.dc.html|0.1.1", "the focus on the same element, one further down", 5000);
});

test("the tabs turn with the arrows, every field says what it is, and Escape closes the panel", async () => {
  page.in(() => page.D.E.select(["b:A.dc.html"]));
  await sleep(30);
  for (const c of $("#sp-body").querySelectorAll("input, select, textarea, button")) assert.ok(c.getAttribute("aria-label") || c.title || c.textContent.trim(), c.outerHTML.slice(0, 160));
  const names = $("#sp-body").querySelectorAll(".sp-field input").map((i) => i.getAttribute("aria-label"));
  assert.ok(names.includes("Width") && names.includes("Height"), names.join());
  page.in(() => $('[data-tab="properties"]').focus());
  press("ArrowRight");
  assert.equal(at().dataset.tab, "code");
  assert.equal(at().getAttribute("aria-selected"), "true");
  assert.equal($("#sp-body").getAttribute("aria-labelledby"), at().id);
  press("End");
  assert.equal(at().dataset.tab, "tweaks");
  press("Escape");
  assert.equal($("#side-panel"), null);
  await sleep(10);
  assert.notEqual(at(), page.document.body, "the focus is somewhere");
});

test("the page list: arrows, its menu by key, Option+arrow moves a page, and going on from it closes it", async () => {
  const list = $("#page-list"), names = () => list.querySelectorAll(".pname").map((x) => x.textContent);
  page.in(() => $("#page-button").focus());
  press("Enter");
  assert.equal(list.hidden, false);
  press("ArrowDown");
  assert.equal(at().dataset.page, "p2");
  press("ArrowDown", ALT);
  assert.deepEqual(names().slice(-2), ["Three", "Two"]);
  assert.equal(at().dataset.page, "p2", "the focus on the page that moved");
  press("F10", SHIFT);
  await until(menu, "the page's menu");
  assert.ok(menu().contains(at()));
  press("Escape");
  await sleep(10);
  assert.equal(at().dataset.page, "p2");
  press("Escape");
  assert.equal(list.hidden, true);
  assert.equal(at(), $("#page-button"));
});

test("the page button closes its open list, also when the press on it takes the focus there first", async () => {
  const list = $("#page-list"), button = $("#page-button");
  page.in(() => button.click());
  assert.equal(list.hidden, false);
  page.in(() => { list.querySelector("li").dispatchEvent({ type: "focusout", bubbles: true, relatedTarget: button, target: list.querySelector("li") }); button.click(); });
  assert.equal(list.hidden, true);
});

test("after a click on a layer the keys are the design's: an arrow moves it, Escape lets it go and leaves the panel open", async () => {
  page.in(() => { if (!$("#sp-tab-properties")) $("#panel-btn").click(); page.click($("#sp-tab-properties")); page.D.E.select([]); });
  await until(() => tree()?.querySelector('[data-key="n:n1"]'), "the panel, open again");
  page.document.body.classList.remove("by-keys");
  page.in(() => { const r = tree().querySelector('[data-key="n:n1"]'); r.focus(); r.click(); });
  await until(() => page.D.E.selection().join() === "n:n1", "the note selected");
  const x = page.D.canvas.notes.n1.x;
  press("ArrowRight");
  assert.notEqual(page.D.canvas.notes.n1.x, x);
  assert.equal(row(), "n:n1", "the list wasn't walked");
  press("Escape");
  assert.ok($(".sp-layers"), "the panel is still there");
});
