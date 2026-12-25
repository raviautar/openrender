// The whiteboard's pen (wb-edit.js): a press that only closes a menu or the page list draws nothing (it used to
// save an invisible dot), Escape leaves the pen at once, tray and all, and a page switch puts the pen down.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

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

const b = { v: 2, pages: [{ id: "p1", name: "Page 1" }], order: [], items: {} };
const S = { shown: b, data: b, pageId: "p1", z: 1, tx: 0, ty: 0, els: new Map() };
const commits = [];
const D = {
  S, stage, world: document.querySelector("#world"), hooks: {}, user: "Tester", readOnly: false,
  pageOf: (it) => it.page ?? "p1", idsOnPage: () => [], itemBox: () => null, boxFor: () => () => null,
  el: () => null, routeOf: () => null, has: () => false,
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), setView() {},
  preview() {}, commit: (ops) => { commits.push(ops); return true; },
  render() {}, hide() {}, setEditing() {}, measure: () => ({ w: 100, h: 20 }),
};
const E = initBoardEdit(D);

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
const key = (k) => fire(document.body, "keydown", { key: k });
const tap = (o = {}) => { pid++; fire(stage, "pointerdown", { clientX: 300, clientY: 300, ...o }); fire(stage, "pointerup", { clientX: 300, clientY: 300 }); };
const tray = () => document.querySelector(".wb-tray-draw");

test("a press that only closes a menu or the page list draws nothing; a real one draws", () => {
  key("p");
  assert.equal(stage.dataset.tool, "draw");
  assert.ok(tray(), "the pen's tray is open");

  tap({ oaClosedMenu: true });          // ui.js marks the press that closed its menu
  assert.equal(commits.length, 0, "closing a menu drew nothing");

  document.querySelector("#page-list").hidden = false;
  tap();
  document.querySelector("#page-list").hidden = true;
  assert.equal(commits.length, 0, "closing the page list drew nothing");

  tap();
  assert.equal(commits.length, 1, "a press on the board itself still draws");
  assert.equal(commits[0][0].item.kind, "stroke");
});

test("Escape leaves the pen at once, its tray too", () => {
  key("p");
  assert.ok(tray());
  key("Escape");
  assert.equal(stage.dataset.tool, "select");
  assert.equal(tray(), null);
});

test("a page switch puts the pen down", () => {
  key("p");
  E.pageChanged();
  assert.equal(stage.dataset.tool, "select");
  assert.equal(tray(), null);
});

test("a picture put on the board puts the pen down, so a drag on it moves it", async () => {
  globalThis.Image = class { set src(v) { setTimeout(() => this.onload()); } };
  URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
  D.upload = async () => "assets/a.png";
  key("p");
  assert.equal(stage.dataset.tool, "draw");
  const n = commits.length;
  fire(stage, "drop", { clientX: 50, clientY: 50, dataTransfer: { files: [{ type: "image/png" }], types: ["Files"] } });
  for (let i = 0; i < 100 && commits.length === n; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(commits.at(-1)[0].item.kind, "image");
  assert.equal(stage.dataset.tool, "select");
  assert.equal(tray(), null);
});

test("a picture put on a board is whole in view: on a phone, and close by", async () => {
  Object.defineProperties(stage, { clientWidth: { value: 390 }, clientHeight: { value: 740 } });
  const put = async (z) => {
    S.z = z;
    const n = commits.length;
    fire(stage, "drop", { clientX: 195, clientY: 370, dataTransfer: { files: [{ type: "image/png" }], types: ["Files"] } });
    for (let i = 0; i < 100 && commits.length === n; i++) await new Promise((r) => setTimeout(r, 10));
    return commits.at(-1)[0].item;
  };
  const far = await put(1), near = await put(1.6);      // (nothing measures a picture here: it is 320 by 240)
  assert.deepEqual([far.w, far.h], [320, 240], "one that fits keeps its size");
  assert.ok(near.w * 1.6 <= 390 - 48 && Math.abs(near.w / near.h - 4 / 3) < 0.02, `${near.w} by ${near.h}, in its own shape`);
  S.z = 1;
});
