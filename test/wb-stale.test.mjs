// What a whiteboard page holds on to (a selection, a picked cell, a drag, a half-made connector) when the thing it is
// about goes away under it: deleted by an agent, left behind on another page, or taken over by the browser.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, net, theirs, fire, key, at, shown, until, sleep, toasts, document, stage } from "./wb-page.mjs";

const sticky = (x, page = "p1") => ({ kind: "sticky", page, x, y: 0, w: 180, h: 180, text: "x" });
const stroke = (x) => ({ kind: "stroke", page: "p1", x, y: 400, w: 50, h: 2, d: "M0 1 L50 1", tool: "pen" });
const page = await openBoard({
  v: 2, pages: [{ id: "p1", name: "Page 1" }, { id: "p2", name: "Two" }], order: ["a", "b", "tb", "s1", "s2", "o"],
  items: {
    a: sticky(0), b: sticky(300), o: sticky(0, "p2"), s1: stroke(0), s2: stroke(100),
    tb: { kind: "table", page: "p1", x: 600, y: 0, w: 240, h: 108, rows: [["A", "B"], ["1", "2"], ["3", "4"]] },
  },
});
const R = globalThis.openRender;
const press = (x, y, o) => fire(stage, "pointerdown", { ...at(x, y), ...o }), move = (x, y) => fire(stage, "pointermove", at(x, y)), lift = (x, y) => fire(stage, "pointerup", at(x, y));
const click = (x, y) => { press(x, y); lift(x, y); };
const agent = async (...ops) => { theirs(...ops); await page.refresh(); };
const menuItem = (label) => [...document.querySelectorAll(".menu button")].find((b) => b.textContent.includes(label));

test("a selected sticky the agent deletes leaves the selection, also in the middle of a drag, and the next drag works", async () => {
  click(90, 90);
  assert.deepEqual(R.selection, ["a"]);
  press(90, 90); move(150, 90);
  assert.equal(shown().items.a.x, 60);
  await agent({ op: "item.remove", id: "a" });
  move(200, 90); lift(200, 90);
  assert.deepEqual(R.selection, []);
  assert.equal(net.posts.length, 0, "nothing is sent for it");
  press(390, 90); move(390, 190); lift(390, 190);
  assert.equal(shown().items.b.y, 100);
  await until(() => net.board.items.b.y === 100);
});

test("a drag or a stroke the browser takes over leaves nothing behind", () => {
  const n = net.posts.length;
  press(390, 190); move(390, 290);
  fire(stage, "pointercancel");
  assert.equal(shown().items.b.y, 100);
  key("p");
  press(0, 600); move(50, 650);
  assert.ok(document.querySelector(".wb-stroke.draft"));
  fire(stage, "pointercancel");
  assert.equal(document.querySelector(".draft"), null);
  key("Escape");
  assert.equal(net.posts.length, n);
});

test("the eraser over two strokes, one of them deleted meanwhile: the other still goes", async () => {
  key("p");
  fire(document.querySelector('[data-pen="eraser"]'), "click");
  press(25, 401); move(125, 401);
  await agent({ op: "item.remove", id: "s1" });
  lift(125, 401);
  key("Escape");
  await until(() => !net.board.items.s2);
  assert.deepEqual(toasts().filter((t) => /no item/.test(t)), []);
});

test("a cell picked in a row the agent took away is no longer picked: Delete row can't take another", async () => {
  click(620, 90);
  await sleep(5);
  await agent({ op: "item.update", id: "tb", set: { rows: [["A", "B"], ["1", "2"]], h: 72 } });
  fire(document.querySelector('#float-bar [data-b="trows"]'), "click");
  assert.equal(menuItem("Delete row").getAttribute("aria-disabled"), "true");
  key("Escape", {}, document.querySelector(".menu"));
});

test("Connect to… ends with the page it began on", () => {
  click(390, 190);
  fire(document.querySelector('#float-bar [data-b="more"]'), "click");
  fire(menuItem("Connect to"), "click");
  assert.ok(stage.classList.contains("connecting"));
  key("PageDown");
  assert.equal(R.view.page, "p2");
  assert.ok(!stage.classList.contains("connecting"));
  click(90, 90);
  assert.ok(!Object.values(shown().items).some((it) => it.kind === "connector"));
  key("PageUp");
});

test("a picture dropped on one page lands there, also when another page shows before it is uploaded", async () => {
  let go;
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => (o.method === "PUT" ? new Promise((r) => { go = () => r({ ok: true, json: async () => ({}) }); }) : real(u, o));
  globalThis.Image = class { set src(v) { setTimeout(() => this.onerror()); } };
  URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
  const file = { type: "image/png", arrayBuffer: async () => new ArrayBuffer(4) };
  fire(stage, "drop", { ...at(50, 50), dataTransfer: { files: [file] } });
  await until(() => go);
  key("PageDown");
  go();
  await until(() => Object.values(shown().items).some((it) => it.kind === "image"));
  assert.equal(Object.values(shown().items).find((it) => it.kind === "image").page, "p1");
  globalThis.fetch = real;
  key("PageUp");
});

test("a sticky nudged out of its section leaves it, and one nudged in joins it, as after a drag", async () => {
  await agent({ op: "item.add", id: "sec", item: { kind: "section", page: "p1", x: 0, y: 1000, w: 400, h: 400, title: "" } }, { op: "item.add", id: "in", item: { ...sticky(215), y: 1100, parent: "sec" } });
  click(300, 1190);
  assert.deepEqual(R.selection, ["in"]);
  const nudge = (k) => { for (let i = 0; i < 12; i++) key(k, { shiftKey: true }); };
  nudge("ArrowRight");
  assert.deepEqual([shown().items.in.x, shown().items.in.parent], [335, undefined]);
  nudge("ArrowLeft");
  assert.deepEqual([shown().items.in.x, shown().items.in.parent], [215, "sec"]);
  await until(() => net.board.items.in.parent === "sec" && net.board.items.in.x === 215);
});

test("someone else moves the sticky being dragged: it lands where this hand lets it go, not their move and this one added up", async () => {
  key("Escape");
  const b0 = { x: net.board.items.b.x, y: net.board.items.b.y };
  click(b0.x + 90, b0.y + 90);
  press(b0.x + 90, b0.y + 90); move(b0.x + 140, b0.y + 90);
  // their move of the same sticky, 1000 to the right, comes in meanwhile
  await agent({ op: "item.update", id: "b", set: { x: b0.x + 1000 } });
  move(b0.x + 190, b0.y + 140); lift(b0.x + 190, b0.y + 140);
  await until(() => net.board.items.b.y === b0.y + 50);
  assert.deepEqual([net.board.items.b.x, net.board.items.b.y], [b0.x + 100, b0.y + 50], "where it was let go: 100 right and 50 down of where it was taken");
});
