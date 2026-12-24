// The list of all comments says of each open one whether it asks him something (the agent opened it, or its last words
// are a question to him, and he hasn't said anything since: first, "Asks you"), the agent answered what he asked, or it
// still waits for the agent, and shows each of those or all, with how many of each (viewer/comments.js renderPanel,
// viewer/threads.js statusOf; the agent's list_comments says the same, lib/comments.mjs stateOf).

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
document.body.innerHTML = '<main id="stage"></main><div id="toolbar"></div><button id="comments-btn"></button>';
const stage = document.querySelector("#stage");
const { initComments } = await import("../viewer/comments.js");

const host = {
  stage, readOnly: false, kind: "design",
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), z: () => 1,
  pageId: () => "p1", pages: () => [{ id: "p1", name: "Page 1" }], go() {}, centerOn() {},
  board: () => null, note: () => null, item: () => null, hit: () => null,
  onView() {}, onRender() {}, focusOpen: () => false,
};
const me = { name: "Sam", kind: "person" }, agent = { name: "Claude", kind: "agent" };
const at = (i) => new Date(Date.UTC(2026, 11, 23, 9, i)).toISOString();
const msg = (id, author, text, i) => ({ id, author, text, at: at(i) });
// 60 on one page: 22 the agent answered, 4 of those with a reply of the person's after it, 1 waiting for the connection.
const list = Array.from({ length: 60 }, (_, i) => {
  const ms = [msg(`m${i}`, me, `Comment ${i + 1}`, i)];
  if (i < 22) ms.push(msg(`a${i}`, agent, "Done.", i + 1));
  if (i < 4) ms.push(msg(`r${i}`, me, "Still too small.", i + 2));
  return { id: `t${i}`, anchor: { x: 10, y: 10 }, page: "p1", resolved: false, createdAt: at(i), messages: ms };
});
// The agent opened one and asks; it answered one with a question; it opened one he answered: that waits for the agent.
list.push({ id: "q1", anchor: { x: 10, y: 10 }, page: "p1", resolved: false, createdAt: at(80), messages: [msg("q1a", agent, "Should the logo sit left or in the middle?", 80)] });
list.push({ id: "q2", anchor: { x: 10, y: 10 }, page: "p1", resolved: false, createdAt: at(81), messages: [msg("q2m", me, "Make the button bigger", 81), msg("q2a", agent, "Done at 48 px. Bigger still, or is this right?", 82)] });
list.push({ id: "q3", anchor: { x: 10, y: 10 }, page: "p1", resolved: false, createdAt: at(83), messages: [msg("q3a", agent, "Which colour for the footer?", 83), msg("q3m", me, "Dark blue", 84)] });
list.push({ id: "wm1", anchor: { x: 10, y: 10 }, page: "p1", resolved: false, waiting: true, createdAt: at(70), messages: [{ ...msg("mw", me, "Offline one", 70), waiting: true }] });
const threads = {
  state: { id: "art1", user: me, loaded: true },
  comments: () => list, thread: (id) => list.find((t) => t.id === id) || null,
  subscribe() {}, load: async () => {},
};
const C = initComments(host, threads);
await new Promise((r) => realTimeout(r, 0));

test("each open comment says whether it asks him, was answered or waits, and the list shows each or all, with counts; what asks comes first", () => {
  C.togglePanel(true);
  const panel = document.querySelector(".c-panel");
  const seg = () => [...panel.querySelectorAll(".c-seg [data-show]")].filter((b) => !b.hidden).map((b) => [b.textContent.replace(/\s+/g, " ").trim(), b.getAttribute("aria-pressed")]);
  assert.deepEqual(seg(), [["Asks you 2", "false"], ["Not answered 44", "false"], ["Answered 18", "false"], ["All 64", "true"]]);
  const state = (tid) => panel.querySelector(`[data-thread="${tid}"] .c-state`)?.textContent.trim();
  assert.equal(state("t10"), "Agent answered");
  assert.equal(state("t30"), "Not answered yet");
  assert.equal(state("t1"), "Your reply not answered yet", "the person wrote after its answer");
  assert.equal(state("wm1"), "Waiting for the connection");
  assert.equal(state("q1"), "Asks you", "the agent opened it with a question");
  assert.equal(state("q2"), "Asks you", "its answer ends in a question to him");
  assert.equal(state("q3"), "Your reply not answered yet", "he answered the agent's question");
  assert.deepEqual([...panel.querySelectorAll(".c-item")].slice(0, 2).map((x) => x.dataset.thread), ["q1", "q2"], "what asks him comes first");
  assert.equal(panel.querySelector(".c-asks .c-group")?.textContent.trim(), "Asks you");
  const show = (k) => { const b = panel.querySelector(`.c-seg [data-show="${k}"]`); panel.querySelector(".c-seg").dispatchEvent(Object.assign(new Event("click", { bubbles: true }), { target: b })); };
  show("asks");
  assert.deepEqual([...panel.querySelectorAll(".c-item")].map((x) => x.dataset.thread), ["q1", "q2"]);
  panel.querySelector('.c-seg [data-show="waits"]').dispatchEvent(Object.assign(new Event("click", { bubbles: true }), { target: panel.querySelector('.c-seg [data-show="waits"]') }));
  assert.equal(panel.querySelectorAll(".c-item").length, 44);
  assert.ok(![...panel.querySelectorAll(".c-item .c-state")].some((s) => s.textContent.includes("Agent answered")));
  panel.querySelector('.c-seg [data-show="answered"]').dispatchEvent(Object.assign(new Event("click", { bubbles: true }), { target: panel.querySelector('.c-seg [data-show="answered"]') }));
  assert.equal(panel.querySelectorAll(".c-item").length, 18);
  assert.deepEqual(seg().map((x) => x[1]), ["false", "false", "true", "false"]);
});

test("the agent's list_comments says asked where the page says Asks you", async () => {
  const { stateOf } = await import("../lib/comments.mjs");
  const { statusOf } = await import("../viewer/threads.js");
  const of = (id) => list.find((t) => t.id === id);
  assert.deepEqual(["q1", "q2", "q3", "t10", "t30", "t1"].map((id) => stateOf(of(id))), ["asked", "asked", "open", "answered", "open", "open"]);
  assert.deepEqual(["q1", "q2", "q3", "t10", "t30", "t1"].map((id) => statusOf(of(id))), ["asks", "asks", "open", "answered", "open", "open"]);
  assert.equal(stateOf({ ...of("q1"), resolved: true }), "resolved");
});
