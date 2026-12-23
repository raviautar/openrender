// A comment on a slide's words follows them (viewer/comments.js, the slide's host.findWords): when they move (a line
// added above them) the pin goes with them, where on them it was; when they're gone the pin stays where it was, faded,
// and its card says so, as a doc's comment does. The server keeps the words and the spot on them (lib/comments.mjs).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";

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

// A slide at zoom 1 at 0, 0; its lines where findWords says they are now.
const SLIDE = "slide-r.html";
let lines = { "The press may come late": { x: 100, y: 300, w: 900, h: 60 } };
const asked = [];
let rendered = () => {};
const host = {
  stage, readOnly: false, kind: "slides",
  toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), z: () => 1,
  pageId: () => "r", pages: () => [{ id: "r", name: "Slide 1" }], go() {}, centerOn() {},
  board: (f) => (f === SLIDE ? { x: 0, y: 0, w: 1920, h: 1080, title: "Slide 1", page: "r" } : null), note: () => null, item: () => null,
  hit: () => ({ board: SLIDE }),
  onView() {}, onRender(fn) { rendered = fn; }, focusOpen: () => false,
  async findWords(file, words, x, y) { asked.push({ file, words, x, y }); return Object.hasOwn(lines, words) ? lines[words] : null; },
};
const msg = { id: "m1", author: { name: "Sam", kind: "person" }, text: "Is the date fixed?", at: new Date().toISOString() };
const T = { id: "t1", kind: "comment", anchor: { board: SLIDE, x: 340, y: 320, words: "The press may come late", ex: 240, ey: 20 }, page: "r", resolved: false, messages: [msg] };
const threads = {
  state: { id: "art1", user: { name: "Sam" } },
  comments: () => [T], thread: (id) => (id === "t1" ? T : null),
  moveAnchor: async (tid, anchor) => ({ ...T, anchor }),
  create: async () => ({}), reply: async () => ({}), subscribe() {}, load: async () => {},
};
initComments(host, threads);
const settle = () => new Promise((r) => realTimeout(r, 10));
await settle();
const pin = () => document.querySelector('.pin[data-thread="t1"]');
const spot = () => /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(pin().style.transform)?.slice(1).map(Number);

test("a line added above the words: the pin goes down with them, at the same place on them", async () => {
  rendered();
  await settle();
  const first = spot();
  assert.deepEqual(asked.at(-1), { file: SLIDE, words: "The press may come late", x: 100, y: 300 }, "asked near where they were");
  lines = { "The press may come late": { x: 100, y: 380, w: 900, h: 60 } };
  rendered();
  await settle();
  const now = spot();
  assert.equal(now[1] - first[1], 80, "80 px lower, as the words are");
  assert.equal(now[0], first[0]);
  assert.ok(!pin().classList.contains("gone"));
});

test("the words gone: the pin stays where it was, faded, and its card says the words are gone", async () => {
  lines = {};
  rendered();
  await settle();
  assert.ok(pin().classList.contains("gone"));
  pin().dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  await settle();
  assert.match(document.querySelector(".c-status")?.textContent || "", /The words this comment was on are no longer on the slide\./);
  // back again (the agent's change undone): on them, and the card says nothing of it
  lines = { "The press may come late": { x: 100, y: 300, w: 900, h: 60 } };
  rendered();
  await settle();
  assert.ok(!pin().classList.contains("gone"));
  assert.doesNotMatch(document.querySelector(".c-status")?.textContent || "", /no longer/);
});

let S = null;
after(async () => { await S?.stop(); });
test("the server keeps the words a comment on a slide is on and the spot on them; not for an area", async () => {
  S = await startServer({ watch: false, browser: null });
  const call = async (m, p, body) => (await fetch(S.url + p, { method: m, headers: { "content-type": "application/json", connection: "close" }, body: body && JSON.stringify(body) })).json();
  const { id } = await call("POST", "/api/artifacts", { type: "slides", title: "Plan" });
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "r", layout: "title", text: { title: "Risks" } }] });
  const t = await call("POST", `/api/artifacts/${id}/comments`, { text: "Date?", page: "r", anchor: { board: "slide-r.html", x: 340, y: 320, words: "  The press   may come late ", ex: 240.04, ey: 20 } });
  assert.deepEqual(t.anchor, { x: 340, y: 320, board: "slide-r.html", words: "The press may come late", ex: 240, ey: 20 });
  const area = await call("POST", `/api/artifacts/${id}/comments`, { text: "All of it", page: "r", anchor: { board: "slide-r.html", x: 0, y: 0, w: 100, h: 100, words: "x" } });
  assert.equal(area.anchor.words, undefined);
  // moved by hand: what it is on now
  const moved = await call("PATCH", `/api/artifacts/${id}/comments/${t.id}`, { anchor: { board: "slide-r.html", x: 400, y: 500, words: "Rain", ex: 3, ey: 4 } });
  assert.deepEqual([moved.anchor.words, moved.anchor.ex, moved.anchor.ey], ["Rain", 3, 4]);
});
