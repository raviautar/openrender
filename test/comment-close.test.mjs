// A click away from an open comment box closes it, on a design, a whiteboard or slides (viewer/comments.js): a new
// comment with words in it folds into its pin as a draft (a click on the pin opens it again, the words still there),
// an empty one goes, an open thread closes and a reply typed in it comes back when it opens again.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
const realTimeout = setTimeout;
Object.assign(globalThis, {
  document,
  window: { addEventListener() {}, removeEventListener() {} },
  location: { hash: "", origin: "http://localhost", pathname: "/a/x" },
  innerWidth: 1200, innerHeight: 800,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  setInterval: () => 0,
  setTimeout: (fn, ms, ...a) => { const t = realTimeout(fn, ms, ...a); t.unref?.(); return t; },
  Event: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; } },
});
document.body.innerHTML = '<main id="stage"></main><div id="toolbar"><button id="select" data-tool="select"></button></div>'
  + '<button id="comments-btn"></button>';
const stage = document.querySelector("#stage");

const { initComments } = await import("../viewer/comments.js");

const host = {
  stage, readOnly: false, kind: "design",
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), z: () => 1,
  pageId: () => null, pages: () => [], go() {}, centerOn() {},
  board: () => null, note: () => null, item: () => null, hit: () => null,
  onView() {}, onRender() {}, focusOpen: () => false,
};
const T = { id: "t1", anchor: { x: 40, y: 40 }, page: null, resolved: false, messages: [{ id: "m1", author: { name: "Ravi", kind: "person" }, text: "Hi", at: new Date().toISOString() }] };
const created = [];
const threads = {
  state: { user: { name: "Ravi" } },
  comments: () => [T], thread: (id) => (id === "t1" ? T : null),
  create: async (t) => { created.push(t); return { id: "t2" }; },
  reply: async () => ({}),
  subscribe() {}, load: async () => {},
};
const C = initComments(host, threads);
await new Promise((r) => realTimeout(r, 0));      // threads.load() drew the pins

function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 1, clientX: 0, clientY: 0, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
const composer = () => document.querySelector(".c-composer");
const draftPin = () => document.querySelector(".pin.draft");
const toasts = () => document.querySelectorAll(".toast").map((t) => t.textContent);
const type = (ta, text) => { ta.value = text; fire(ta, "input", { bubbles: false }); };

test("a new comment with words folds into a draft pin on a click away, and opens again with its words", () => {
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  assert.ok(composer() && !composer().hidden, "the comment box opens");
  type(composer().querySelector("textarea"), "Move this up");

  // A click on the canvas away from it, with the comment tool still on.
  fire(stage, "pointerdown", { clientX: 400, clientY: 300 });
  assert.equal(composer().hidden, true, "the box closes");
  assert.ok(draftPin().classList.contains("kept"), "its pin stays, as a draft");
  assert.equal(document.querySelectorAll(".c-composer").length, 1, "no second box opened");
  assert.ok(toasts().some((t) => /kept as a draft/.test(t)), "a toast says it was kept");

  fire(draftPin(), "click");
  assert.equal(composer().hidden, false, "a click on the pin opens it again");
  assert.equal(composer().querySelector("textarea").value, "Move this up", "with its words");
  assert.ok(!draftPin().classList.contains("kept"));

  // A click outside the canvas (the toolbar), the comment tool off: it closes again.
  C.setMode(false);
  fire(draftPin(), "click");
  fire(document.querySelector("#select"), "pointerdown");
  assert.equal(composer().hidden, true);
  assert.equal(composer().querySelector("textarea").value, "Move this up");

  // Discard on the toast throws it away.
  const discard = document.querySelectorAll(".toast-action").find((b) => b.textContent === "Discard");
  fire(discard, "click");
  assert.equal(composer(), null);
  assert.equal(draftPin(), null);
});

test("an empty new comment just goes on a click away", () => {
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  assert.ok(composer());
  composer().querySelector("textarea").value = "";     // a real text box starts empty
  C.setMode(false);
  fire(document.querySelector("#select"), "pointerdown");
  assert.equal(composer(), null);
  assert.equal(draftPin(), null);
});

test("an open thread closes on a click away, and a reply typed in it comes back", () => {
  const pin = document.querySelector('.pin[data-thread="t1"]');
  assert.ok(pin, "the thread's pin is drawn");
  fire(pin, "click");
  const card = () => document.querySelector(".c-thread");
  assert.ok(card(), "the thread opens");
  type(card().querySelector("textarea"), "Half a reply");

  fire(stage, "pointerdown", { clientX: 500, clientY: 500 });
  assert.equal(card(), null, "a click on the canvas closes it");
  assert.ok(toasts().some((t) => /Reply kept/.test(t)));

  fire(pin, "click");
  assert.equal(card().querySelector("textarea").value, "Half a reply", "the reply is still there");
  fire(document.querySelector("#select"), "pointerdown");
  assert.equal(card(), null);
});

test("Escape closes a new comment with words as a draft too, not throwing them away", () => {
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  const ta = composer().querySelector("textarea");
  type(ta, "Keep me");
  fire(ta, "keydown", { key: "Escape", bubbles: false });
  assert.equal(composer().hidden, true);
  assert.equal(composer().querySelector("textarea").value, "Keep me");
  C.setMode(false);
});
