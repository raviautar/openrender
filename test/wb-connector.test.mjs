// The whiteboard's connector tool (wb-edit.js): an arrow dropped well inside a box beside it leaves the side to the
// connector, so it runs straight into the side facing it (it used to snap to the nearest side midpoint, the top of
// a wide box, and detour over it); dropped near an edge, it joins that edge. And a sticky placed by a click inside
// a section, near its bottom edge, is part of that section, moved fully inside it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { route } from "../viewer/board-geom.js";

const { document } = makeWindow();
Object.assign(globalThis, {
  document,
  window: { addEventListener() {}, removeEventListener() {} },
  innerWidth: 1200, innerHeight: 800,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
});
document.body.innerHTML = '<main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main>'
  + '<div id="toolbar"></div><div id="focus" hidden></div><ul id="page-list" hidden></ul><div id="zoom-menu" hidden></div>';
const stage = document.querySelector("#stage");
stage.setPointerCapture = () => {};
stage.releasePointerCapture = () => {};

const { initBoardEdit } = await import("../viewer/wb-edit.js");

// A sticky, and a wide box beside it at the same height.
const b = {
  v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["st", "bx"],
  items: {
    st: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "From" },
    bx: { kind: "shape", shape: "rect", page: "p1", x: 420, y: 40, w: 220, h: 100, text: "To" },
  },
};
const S = { shown: b, data: b, pageId: "p1", z: 1, tx: 0, ty: 0, els: new Map() };
const boxOf = (id) => { const it = b.items[id]; return it && { x: it.x, y: it.y, w: it.w, h: it.h }; };
const commits = [];
const D = {
  S, stage, world: document.querySelector("#world"), hooks: {}, user: "Tester", readOnly: false,
  pageOf: (it) => it.page ?? "p1", idsOnPage: () => b.order.filter((id) => b.items[id]),
  itemBox: boxOf, boxFor: () => boxOf, el: () => null, routeOf: () => null, has: (id) => !!b.items[id],
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), setView() {},
  preview() {}, commit: (ops) => { commits.push(ops); return true; },
  render() {}, hide() {}, setEditing() {}, measure: () => ({ w: 100, h: 20 }),
};
initBoardEdit(D);

let pid = 0;
function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 1, clientX: 0, clientY: 0, pointerId: pid, shiftKey: false, altKey: false,
    metaKey: false, ctrlKey: false, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
function drag(x0, y0, x1, y1) {
  pid++;
  fire(document.body, "keydown", { key: "l" });
  fire(stage, "pointerdown", { clientX: x0, clientY: y0 });
  fire(stage, "pointermove", { clientX: x1, clientY: y1, button: -1 });
  fire(stage, "pointerup", { clientX: x1, clientY: y1 });
  return commits.at(-1)?.find((o) => o.op === "item.add")?.item;
}

test("dropped in the middle of a box beside it, the arrow runs straight into the side facing it", () => {
  const c = drag(170, 90, 530, 90);
  assert.ok(c, "a connector was made");
  assert.deepEqual(c.to, { item: "bx" }, "no side picked: the connector chooses");
  const pts = route(c, boxOf);
  assert.deepEqual(pts.sides, ["right", "left"]);
  assert.equal(pts.length, 2, "one straight run");
  assert.deepEqual(pts.at(-1), { x: 420, y: 90 });
});

test("dropped near an edge, it joins that edge", () => {
  const c = drag(170, 90, 530, 44);
  assert.deepEqual(c.to, { item: "bx", side: "top" });
});

test("a sticky placed near a section's bottom edge is part of the section, fully inside it", () => {
  b.items.sec = { kind: "section", page: "p1", x: 0, y: 400, w: 600, h: 300, title: "Ideas" };
  b.order.unshift("sec");
  fire(document.body, "keydown", { key: "Escape" });
  fire(document.body, "keydown", { key: "s" });
  pid++;
  fire(stage, "pointerdown", { clientX: 300, clientY: 680 });       // 20 px above the section's bottom
  fire(stage, "pointerup", { clientX: 300, clientY: 680 });
  const it = commits.at(-1).find((o) => o.op === "item.add").item;
  assert.equal(it.kind, "sticky");
  assert.equal(it.parent, "sec", "it belongs to the section");
  assert.ok(it.y + it.h <= 700 && it.y >= 400, `inside the section: y ${it.y}, h ${it.h}`);
});
