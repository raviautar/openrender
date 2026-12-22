// Comments while something else happens: someone replies while you edit yours, words typed while a comment is still
// sending, a thread deleted under you, and Delete, which asks first (viewer/comments.js).

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
const realTimeout = setTimeout;
const subs = [];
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
document.body.innerHTML = '<main id="stage"></main><div id="toolbar"><button id="select" data-tool="select"></button></div>';
const stage = document.querySelector("#stage");
const { initComments } = await import("../viewer/comments.js");
const { leftOver } = await import("../viewer/send-box.js");

const host = {
  stage, readOnly: false, kind: "design",
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), z: () => 1,
  pageId: () => null, pages: () => [], go() {}, centerOn() {},
  board: () => null, note: () => null, item: () => null, hit: () => null,
  onView() {}, onRender() {}, focusOpen: () => false,
};
const msg = (id, text, kind = "person") => ({ id, author: { name: kind === "agent" ? "Claude" : "Ravi", kind }, text, at: new Date().toISOString() });
let list = [];
const reset = () => { list = [{ id: "t1", anchor: { x: 40, y: 40 }, page: null, messages: [msg("m1", "Hi"), msg("m2", "Second")] }]; notify(); };
const notify = () => { for (const fn of subs) fn(); };
const calls = [];
const threads = {
  state: { id: "race", user: { name: "Ravi" } },
  comments: () => list, thread: (id) => list.find((t) => t.id === id) || null,
  create: async () => ({ id: "t2" }), reply: async () => ({}), edit: async () => {},
  removeThread: async (id) => { calls.push(id); list = list.filter((t) => t.id !== id); notify(); },
  removeMessage: async (id, mid) => { calls.push(id + "/" + mid); const t = list.find((x) => x.id === id); t.messages = t.messages.filter((m) => m.id !== mid); notify(); },
  subscribe: (fn) => subs.push(fn), load: async () => {},
};
const C = initComments(host, threads);
const tick = () => new Promise((r) => realTimeout(r, 5));
await tick();

function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 1, clientX: 0, clientY: 0, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
const type = (ta, text) => { ta.value = text; fire(ta, "input", { bubbles: false }); };
const $ = (s) => document.querySelector(s);
const toasts = () => document.querySelectorAll(".toast").map((t) => t.textContent);
const away = () => fire($("#select"), "pointerdown");
const open = () => { away(); fire($('.pin[data-thread="t1"]'), "click"); };
// A message's ⋯ menu, and one of its items.
function choose(mid, label) {
  fire(document.querySelectorAll(".c-more").find((b) => b.dataset.m === mid), "click");
  const it = document.querySelectorAll(".menu button").find((b) => label.test(b.textContent));
  assert.ok(it, `${label} is in the menu`);
  fire(it, "click");
}
// The confirm dialog has no showModal here: the test answers it.
const dialogs = [];
const make = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = make(tag);
  if (tag === "dialog") { el.showModal = () => dialogs.push(el); el.close = () => fire(el, "close", { bubbles: false }); }
  return el;
};
const answer = (v) => fire(dialogs.at(-1).querySelector(`[value="${v}"]`), "click");

test("someone replies while you edit your comment: your box stays the same one, and their reply shows", () => {
  reset();
  open();
  choose("m1", /Edit/);
  const ed = $(".c-edit");
  type(ed, "Hi th");
  ed.selectionStart = 2;
  list[0].messages.push(msg("m3", "A reply from the agent", "agent"));
  notify();
  assert.ok($(".c-edit") === ed, "the box wasn't made anew (caret, and a word being composed, stay)");
  assert.ok(ed.isConnected);
  assert.equal(ed.value, "Hi th");
  assert.equal(ed.selectionStart, 2);
  assert.deepEqual(document.querySelectorAll(".c-msg").map((m) => m.dataset.m), ["m1", "m2", "m3"], "in order, each once");
  list[0].messages.splice(1, 1);
  notify();
  assert.deepEqual(document.querySelectorAll(".c-msg").map((m) => m.dataset.m), ["m1", "m3"]);
  fire(ed, "keydown", { key: "Escape", bubbles: false });
  assert.ok($(".c-edit") === null, "Escape still ends the edit");
  away();
});

test("an edit in the middle of a thread stays in its place", () => {
  reset();
  open();
  choose("m2", /Edit/);
  const ed = $(".c-edit");
  list[0].messages.push(msg("m3", "Third"));
  list[0].messages[0].text = "Hi, changed";
  notify();
  assert.ok($(".c-edit") === ed);
  assert.deepEqual(document.querySelectorAll(".c-msg").map((m) => m.dataset.m), ["m1", "m2", "m3"]);
  assert.match(document.querySelectorAll(".c-msg")[0].textContent, /Hi, changed/);
  fire(ed, "keydown", { key: "Escape", bubbles: false });
  away();
});

test("the message you were editing is deleted elsewhere: the box goes and says so, and Escape works again", () => {
  reset();
  open();
  choose("m2", /Edit/);
  type($(".c-edit"), "My long words");
  list[0].messages.splice(1, 1);
  notify();
  assert.ok($(".c-edit") === null);
  assert.ok(toasts().some((t) => /was deleted/.test(t) && /Copy your words/.test(t)));
  fire(document.body, "keydown", { key: "Escape" });
  assert.ok($(".c-thread") === null, "Escape closes the thread");
});

test("Delete comment asks first, and Cancel keeps it", async () => {
  reset();
  calls.length = 0;
  open();
  choose("m1", /Delete comment/);
  assert.equal(dialogs.length, 1, "it asks");
  assert.match(dialogs.at(-1).textContent, /1 reply go for good|1 reply/);
  answer("no");
  await tick();
  assert.deepEqual(calls, [], "nothing was deleted");
  assert.ok($(".c-thread"));
  choose("m1", /Delete comment/);
  answer("yes");
  await tick();
  assert.deepEqual(calls, ["t1"]);
  assert.ok($(".c-thread") === null, "its box closes");
  assert.ok(!toasts().some((t) => /This comment was deleted/.test(t)), "no news about your own delete");
});

test("deleting a reply asks too", async () => {
  reset();
  calls.length = 0;
  open();
  choose("m2", /Delete/);
  assert.deepEqual(calls, []);
  answer("yes");
  await tick();
  assert.deepEqual(calls, ["t1/m2"]);
  away();
});

test("the reply you are editing can't be deleted just now: your words are still in its box; deleted, it goes without news", async () => {
  reset();
  open();
  choose("m2", /Edit/);
  type($(".c-edit"), "Second, longer");
  const real = threads.removeMessage;
  threads.removeMessage = async () => { throw new Error("no connection"); };
  choose("m2", /Delete/);
  answer("yes");
  await tick();
  assert.equal($(".c-edit")?.value, "Second, longer");
  threads.removeMessage = real;
  const before = toasts().length;
  choose("m2", /Delete/);
  answer("yes");
  await tick();
  assert.ok($(".c-edit") === null);
  assert.ok(!toasts().slice(before).some((t) => /was deleted/.test(t)));
  away();
});

test("Delete comment: a reply that comes in while it asks is asked about; gone elsewhere meanwhile, nothing is sent", async () => {
  reset();
  calls.length = 0;
  open();
  choose("m1", /Delete comment/);
  const asked = dialogs.length;
  list[0].messages.push(msg("m3", "Done", "agent"));
  notify();
  answer("yes");
  await tick();
  assert.deepEqual(calls, []);
  assert.equal(dialogs.length, asked + 1);
  assert.match(dialogs.at(-1).textContent, /2 replies/);
  list = [];
  notify();
  answer("yes");
  await tick();
  assert.deepEqual(calls, []);
  away();
});

test("a reply sent, its thread closed and opened, and Enter again while it is still on its way: it goes once", async () => {
  reset();
  open();
  let done, n = 0;
  const real = threads.reply;
  threads.reply = () => { n++; return new Promise((r) => { done = r; }); };
  const enter = () => fire($(".c-thread textarea"), "keydown", { key: "Enter", bubbles: false });
  type($(".c-thread textarea"), "Once");
  enter();
  open();
  enter();
  done({});
  await tick();
  assert.equal(n, 1);
  assert.equal($(".c-thread textarea").value, "");
  threads.reply = real;
  away();
});

test("a thread deleted elsewhere while you write a reply: it says so, not that the reply is kept", () => {
  reset();
  open();
  type($(".c-thread textarea"), "Half a reply");
  const before = toasts().length;
  list = [];
  notify();
  assert.ok($(".c-thread") === null);
  const said = toasts().slice(before);
  assert.ok(said.some((t) => /This comment was deleted/.test(t) && /Copy your words/.test(t)));
  assert.ok(!said.some((t) => /Reply kept/.test(t)));
});

test("words typed while a reply is sending stay in the box and in this browser", async () => {
  reset();
  open();
  let done;
  threads.reply = () => new Promise((r) => { done = r; });
  const ta = $(".c-thread textarea");
  type(ta, "First");
  fire(ta, "keydown", { key: "Enter", bubbles: false });
  type(ta, "First and one more thing");
  done({});
  await tick();
  assert.equal(ta.value, "and one more thing");
  away();
  fire($('.pin[data-thread="t1"]'), "click");
  assert.equal($(".c-thread textarea").value, "and one more thing", "they come back when the thread opens again");
  type($(".c-thread textarea"), "");
  away();
});

test("a reply that finished sending after its thread was closed and opened again leaves no copy of itself", async () => {
  reset();
  open();
  let done;
  threads.reply = () => new Promise((r) => { done = r; });
  type($(".c-thread textarea"), "Sent");
  fire($(".c-thread textarea"), "keydown", { key: "Enter", bubbles: false });
  away();
  fire($('.pin[data-thread="t1"]'), "click");
  assert.equal($(".c-thread textarea").value, "Sent");
  type($(".c-thread textarea"), "Sent plus");
  done({});
  await tick();
  assert.equal($(".c-thread textarea").value, "plus");
  away();
  fire($('.pin[data-thread="t1"]'), "click");
  assert.equal($(".c-thread textarea").value, "plus");
  type($(".c-thread textarea"), "");
  away();
});

test("an edit on its way to be saved isn't open again when its thread is; refused, its words are back in the box", async () => {
  reset();
  const real = threads.edit;
  let fail, done;
  threads.edit = () => new Promise((r, no) => { done = r; fail = no; });
  const save = (text) => { choose("m2", /Edit/); type($(".c-edit"), text); fire($(".c-edit"), "keydown", { key: "Enter", bubbles: false }); };
  open();
  save("Second, saved");
  away();
  open();
  assert.ok($(".c-thread") && $(".c-edit") === null, "not editing: it was sent");
  done();
  await tick();
  assert.ok($(".c-edit") === null);
  save("Second, refused");
  away();
  open();
  assert.ok($(".c-edit") === null);
  fail(new Error("no connection"));
  await tick();
  assert.equal($(".c-edit")?.value, "Second, refused");
  fire($(".c-edit"), "keydown", { key: "Escape", bubbles: false });
  threads.edit = real;
  away();
});

test("words typed while a new comment is sending become a reply to it", async () => {
  reset();
  let done;
  threads.create = () => new Promise((r) => { done = () => { list.push({ id: "t9", anchor: { x: 9, y: 9 }, page: null, messages: [msg("m9", "New")] }); r(list.at(-1)); }; });
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 100 });
  const ta = $(".c-composer textarea");
  type(ta, "New");
  fire(ta, "keydown", { key: "Enter", bubbles: false });
  type(ta, "New and the colour too");
  done();
  await tick();
  assert.ok($(".c-composer") === null, "the new comment's box is gone");
  assert.equal($(".c-thread textarea")?.value, "and the colour too", "its thread opens on the rest");
  type($(".c-thread textarea"), "");
  C.setMode(false);
  away();
});

test("a word being composed when a reply lands isn't pulled from under the keyboard", async () => {
  reset();
  open();
  let done;
  threads.reply = () => new Promise((r) => { done = r; });
  const ta = $(".c-thread textarea");
  ta.focus();
  type(ta, "はい");
  fire(ta, "keydown", { key: "Enter", bubbles: false });
  fire(ta, "compositionstart", { bubbles: false });
  type(ta, "はいにほ");
  done({});
  await tick();
  assert.equal(ta.value, "はいにほ", "untouched while composing");
  ta.value = "はい日本";
  fire(ta, "compositionend", { bubbles: false });
  await tick();
  assert.equal(ta.value, "日本");
  type(ta, "");
  away();
});

test("what is left of a box once it was sent", () => {
  assert.equal(leftOver("Hi", "Hi"), "");
  assert.equal(leftOver("Hi", "Hi there"), "there");
  assert.equal(leftOver(" Hi ", "Hi"), "");
  assert.equal(leftOver("Hi", "Oh Hi"), "Oh Hi", "changed inside: kept whole rather than guessed at");
});
