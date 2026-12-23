// The list of all comments says of each open one whether the agent answered it (its words are the last) or it still
// waits, and shows the ones that wait, the answered ones or all, with how many of each (viewer/comments.js renderPanel).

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
list.push({ id: "wm1", anchor: { x: 10, y: 10 }, page: "p1", resolved: false, waiting: true, createdAt: at(70), messages: [{ ...msg("mw", me, "Offline one", 70), waiting: true }] });
const threads = {
  state: { id: "art1", user: me, loaded: true },
  comments: () => list, thread: (id) => list.find((t) => t.id === id) || null,
  subscribe() {}, load: async () => {},
};
const C = initComments(host, threads);
await new Promise((r) => realTimeout(r, 0));

test("each open comment says answered or not, and the list shows those that wait, the answered or all, with counts", () => {
  C.togglePanel(true);
  const panel = document.querySelector(".c-panel");
  const seg = () => [...panel.querySelectorAll(".c-seg [data-show]")].map((b) => [b.textContent.replace(/\s+/g, " ").trim(), b.getAttribute("aria-pressed")]);
  assert.deepEqual(seg(), [["Not answered 43", "false"], ["Answered 18", "false"], ["All 61", "true"]]);
  const state = (tid) => panel.querySelector(`[data-thread="${tid}"] .c-state`)?.textContent.trim();
  assert.equal(state("t10"), "Agent answered");
  assert.equal(state("t30"), "Not answered yet");
  assert.equal(state("t1"), "Your reply not answered yet", "the person wrote after its answer");
  assert.equal(state("wm1"), "Waiting for the connection");
  panel.querySelector('.c-seg [data-show="waits"]').dispatchEvent(Object.assign(new Event("click", { bubbles: true }), { target: panel.querySelector('.c-seg [data-show="waits"]') }));
  assert.equal(panel.querySelectorAll(".c-item").length, 43);
  assert.ok(![...panel.querySelectorAll(".c-item .c-state")].some((s) => s.textContent.includes("Agent answered")));
  panel.querySelector('.c-seg [data-show="answered"]').dispatchEvent(Object.assign(new Event("click", { bubbles: true }), { target: panel.querySelector('.c-seg [data-show="answered"]') }));
  assert.equal(panel.querySelectorAll(".c-item").length, 18);
  assert.deepEqual(seg().map((x) => x[1]), ["false", "true", "false"]);
});
