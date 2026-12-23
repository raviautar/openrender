// A click away from an open comment box closes it, on a design, a whiteboard or slides (viewer/comments.js): a new
// comment with words in it folds into its pin as a draft (a click on the pin opens it again, the words still there),
// an empty one goes, an open thread closes and a reply typed in it comes back when it opens again, an edit to a
// message is kept the same way, and all of them come back after a reload (kept in this browser).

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
  localStorage: (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })(),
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
const edited = [];
const threads = {
  state: { id: "art1", user: { name: "Ravi" } },
  edit: async (tid, mid, text) => { edited.push([tid, mid, text]); },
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

test("a comment that finishes posting late doesn't wipe a newer one being typed", async () => {
  const was = threads.create;
  let finish;
  threads.create = () => new Promise((r) => { finish = r; });
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  type(composer().querySelector("textarea"), "First");
  fire(composer().querySelector("textarea"), "keydown", { key: "Enter", bubbles: false });
  // While it posts: a click away folds it, Discard drops it, and a new comment starts.
  fire(stage, "pointerdown", { clientX: 400, clientY: 300 });
  document.querySelectorAll(".toast-action").filter((b) => b.textContent === "Discard").forEach((b) => fire(b, "click"));
  if (!composer()) fire(stage, "pointerdown", { clientX: 600, clientY: 300 });
  const ta = [...document.querySelectorAll(".c-composer textarea")].at(-1);
  type(ta, "Second");
  finish({ id: "t9" });
  await new Promise((r) => realTimeout(r, 0));
  const left = [...document.querySelectorAll(".c-composer textarea")].map((t) => t.value);
  assert.deepEqual(left, ["Second"], "the newer comment is still there, words and all");
  assert.equal(JSON.parse(localStorage.getItem("oa-comment-drafts:art1") || "{}").new?.text, "Second", "and kept in this browser");
  threads.create = was;
  C.setMode(false);
  fire(document.querySelector("#select"), "pointerdown");
  document.querySelectorAll(".toast-action").filter((b) => b.textContent === "Discard").forEach((b) => fire(b, "click"));
  assert.equal(composer(), null);
});

test("an empty new comment just goes on a click away", () => {
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  assert.ok(composer());
  C.setMode(false);
  fire(document.querySelector("#select"), "pointerdown");
  assert.equal(composer(), null);
  assert.equal(draftPin(), null);
});

test("a phone: a tap away from a new comment's box only closes it, the next tap is the next comment; Comment stays on after sending, until tapped again", async () => {
  const tap = (x, y) => fire(stage, "pointerdown", { clientX: x, clientY: y, pointerType: "touch" });
  C.setMode(true);
  tap(100, 100);
  assert.ok(composer());
  tap(400, 300);
  assert.equal(composer(), null, "an empty box goes, and no other opens");
  assert.ok(stage.classList.contains("commenting"), "Comment is still on");
  tap(400, 320);
  assert.ok(composer(), "the next tap is the next comment");
  tap(100, 100);
  assert.equal(composer(), null);
  tap(100, 100);
  type(composer().querySelector("textarea"), "Half of it");
  tap(400, 300);
  assert.equal(composer().hidden, true, "words stay as a draft");
  assert.ok(stage.classList.contains("commenting"));
  fire(draftPin(), "click");
  globalThis.matchMedia = () => ({ matches: true });
  fire(composer().querySelector(".c-send"), "click");
  await new Promise((r) => realTimeout(r, 0)); await new Promise((r) => realTimeout(r, 0));
  delete globalThis.matchMedia;
  assert.equal(composer(), null);
  assert.equal(created.at(-1).text, "Half of it");
  assert.ok(stage.classList.contains("commenting"), "comment after comment, without tapping Comment again");
  C.setMode(false);
});

test("a new comment's pin hangs below its point where it would stand on an artboard's name, as a posted one's does", () => {
  const label = document.createElement("div");
  label.className = "board-label";
  label.getBoundingClientRect = () => ({ left: 90, right: 300, top: 180, bottom: 200 });
  document.body.append(label);
  C.setMode(true);
  for (const [y, below] of [[205, true], [400, false]]) {
    fire(stage, "pointerdown", { clientX: 100, clientY: y });
    fire(stage, "pointerup", { clientX: 100, clientY: y });
    assert.equal(draftPin().classList.contains("below"), below, `at ${y}`);
    fire(document.body, "keydown", { key: "Escape" });
  }
  label.remove();
  C.setMode(false);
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

test("in comment mode, a click away from an open thread only closes it; the next click comments", () => {
  const pin = document.querySelector('.pin[data-thread="t1"]');
  C.setMode(true);
  fire(pin, "click");
  const card = () => document.querySelector(".c-thread");
  assert.ok(card(), "the thread opens");
  fire(stage, "pointerdown", { clientX: 500, clientY: 500 });
  assert.equal(card(), null, "the click closes the thread");
  assert.equal(composer(), null, "and starts no new comment");
  fire(stage, "pointerdown", { clientX: 500, clientY: 500 });
  assert.ok(composer(), "the next click starts one");
  C.setMode(false);
  assert.equal(composer(), null);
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

test("an edit with changes is kept on a click away, and the thread opens on it again", async () => {
  const pin = document.querySelector('.pin[data-thread="t1"]');
  fire(pin, "click");
  fire(document.querySelector(".c-thread .c-more"), "click");
  const item = document.querySelectorAll(".menu [role=menuitem], .menu button").find((b) => /Edit/.test(b.textContent));
  assert.ok(item, "the message's menu has Edit");
  fire(item, "click");
  const ed = () => document.querySelector(".c-thread .c-edit");
  assert.ok(ed(), "the message is being edited");
  type(ed(), "Hi there");

  fire(stage, "pointerdown", { clientX: 500, clientY: 500 });
  assert.equal(document.querySelector(".c-thread"), null, "a click away closes the thread, edit and all");
  assert.ok(toasts().some((t) => /Edit kept/.test(t)));
  assert.deepEqual(edited, [], "nothing was saved");

  fire(pin, "click");
  assert.equal(ed()?.value, "Hi there", "it opens on the edit, words and all");
  fire(ed(), "keydown", { key: "Enter", bubbles: false });
  assert.deepEqual(edited, [["t1", "m1", "Hi there"]]);
  fire(document.querySelector("#select"), "pointerdown");
});

test("an edit that fails to save keeps its words in the box, and in this browser", async () => {
  const pin = document.querySelector('.pin[data-thread="t1"]');
  const was = threads.edit;
  threads.edit = async () => { throw new Error("Couldn't save. Your words are kept, try again."); };
  fire(pin, "click");
  fire(document.querySelector(".c-thread .c-more"), "click");
  fire(document.querySelectorAll(".menu [role=menuitem], .menu button").find((b) => /Edit/.test(b.textContent)), "click");
  const ed = () => document.querySelector(".c-thread .c-edit");
  type(ed(), "Lost words?");
  fire(ed(), "keydown", { key: "Enter", bubbles: false });
  await new Promise((r) => realTimeout(r, 0));
  assert.equal(ed()?.value, "Lost words?", "the box is back with the words");
  assert.ok(toasts().some((t) => /kept/.test(t)));
  fire(document.querySelector("#select"), "pointerdown");
  threads.edit = was;
  fire(pin, "click");
  assert.equal(ed()?.value, "Lost words?", "they come back when the thread opens again");
  fire(ed(), "keydown", { key: "Enter", bubbles: false });
  await new Promise((r) => realTimeout(r, 0));
  assert.deepEqual(edited.at(-1), ["t1", "m1", "Lost words?"]);
  fire(pin, "click"); fire(pin, "click");
  assert.equal(ed(), null, "saved, so it opens as it is");
  fire(document.querySelector("#select"), "pointerdown");
});

test("on a phone, Enter in the edit box saves it (it has no Save button)", async () => {
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try {
    const pin = document.querySelector('.pin[data-thread="t1"]');
    fire(pin, "click");
    fire(document.querySelector(".c-thread .c-more"), "click");
    fire(document.querySelectorAll(".menu [role=menuitem], .menu button").find((b) => /Edit/.test(b.textContent)), "click");
    const ed = document.querySelector(".c-thread .c-edit");
    type(ed, "From the phone");
    const e = fire(ed, "keydown", { key: "Enter", bubbles: false });
    await new Promise((r) => realTimeout(r, 0));
    assert.ok(e.defaultPrevented);
    assert.deepEqual(edited.at(-1), ["t1", "m1", "From the phone"]);
    fire(document.querySelector("#select"), "pointerdown");
  } finally { delete globalThis.matchMedia; }
});

test("an unchanged edit just closes", () => {
  const pin = document.querySelector('.pin[data-thread="t1"]');
  fire(pin, "click");
  fire(document.querySelector(".c-thread .c-more"), "click");
  fire(document.querySelectorAll(".menu [role=menuitem], .menu button").find((b) => /Edit/.test(b.textContent)), "click");
  fire(document.querySelector("#select"), "pointerdown");
  assert.equal(document.querySelector(".c-thread"), null);
  fire(pin, "click");
  assert.equal(document.querySelector(".c-thread .c-edit"), null, "it opens as it was, not editing");
  fire(document.querySelector("#select"), "pointerdown");
});

test("after a reload, the unposted comment is back on its pin and the reply in its thread", async () => {
  // The draft from the Escape test above, and a reply typed now.
  fire(document.querySelector('.pin[data-thread="t1"]'), "click");
  type(document.querySelector(".c-thread textarea"), "Reply after reload");
  fire(document.querySelector("#select"), "pointerdown");

  // A fresh page on the same artifact.
  const fresh = makeWindow().document;
  globalThis.document = fresh;
  fresh.body.innerHTML = '<main id="stage"></main><div id="toolbar"><button id="select" data-tool="select"></button></div>';
  const stage2 = fresh.querySelector("#stage");
  initComments({ ...host, stage: stage2 }, threads);
  await new Promise((r) => realTimeout(r, 0));
  const pin = fresh.querySelector(".pin.draft.kept");
  assert.ok(pin, "the draft's pin is back, closed");
  assert.equal(fresh.querySelector(".c-composer").hidden, true);
  fire(pin, "click");
  assert.equal(fresh.querySelector(".c-composer").hidden, false);
  assert.equal(fresh.querySelector(".c-composer textarea").value, "Keep me");
  fire(fresh.querySelector('.pin[data-thread="t1"]'), "click");
  assert.equal(fresh.querySelector(".c-thread textarea").value, "Reply after reload");
});

test("comment mode drops the selection, and leaves Escape in a field to that field", () => {
  let cleared = 0;
  host.clearSelection = () => { cleared++; };
  C.setMode(true);
  assert.equal(cleared, 1, "entering comment mode clears the selection");
  C.setMode(true);
  assert.equal(cleared, 1, "only on the way in");
  const input = document.createElement("input");
  document.body.append(input);
  fire(input, "keydown", { key: "Escape" });
  assert.equal(C.on, true, "Escape in a rename or the find box doesn't leave comment mode");
  fire(document.body, "keydown", { key: "Escape" });
  assert.equal(C.on, false, "Escape on the design does");
  input.remove();
  delete host.clearSelection;
});

test("Resolve closes the thread and offers Undo, which opens it again in the list", async () => {
  const said = [];
  threads.resolve = async (id, on) => { said.push([id, on]); T.resolved = on; };
  if (!globalThis.document.querySelector(".c-thread")) fire(globalThis.document.querySelector('.pin[data-thread="t1"]'), "click");
  fire(globalThis.document.querySelector(".c-thread .c-resolve"), "click");
  await new Promise((r) => realTimeout(r, 0));
  assert.equal(globalThis.document.querySelector(".c-thread"), null);
  const undo = globalThis.document.querySelectorAll(".toast button").find((b) => b.textContent === "Undo");
  assert.ok(undo, "the toast has Undo");
  fire(undo, "click");
  await new Promise((r) => realTimeout(r, 0));
  assert.deepEqual(said, [["t1", true], ["t1", false]]);
  assert.equal(T.resolved, false);
});
