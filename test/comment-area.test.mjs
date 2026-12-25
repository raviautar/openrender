// Comments on an area (viewer/comment-area.js): what a dragged rectangle sits on, the press that draws it by mouse and by
// finger, where its card goes, what is inside it for the agent, and the whole way through comments.js and the server.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";
import { areaOn, areaPress, areaSpot, insideWords, elementAt, elementBoxAt, cutTo, tapOnly } from "../viewer/comment-area.js";

const { document } = makeWindow();
const nodeFetch = fetch, realTimeout = setTimeout;
const wait = (ms) => new Promise((r) => realTimeout(r, ms));
const box = (x, y, w, h) => ({ x, y, w, h });

test("a rectangle sits on the smallest thing that holds it, else on the one thing in it, else on their section", () => {
  const boxes = [
    { item: "sec", box: box(0, 0, 1000, 1000) },
    { item: "a", box: box(100, 100, 200, 200), in: "sec" },
    { item: "b", box: box(400, 100, 200, 200), in: "sec" },
    { item: "far", box: box(3000, 0, 100, 100) },
  ];
  assert.deepEqual(areaOn(box(120, 120, 50, 50), boxes), { item: "a" });
  assert.deepEqual(areaOn(box(90, 90, 520, 220), boxes), { item: "sec" });
  assert.deepEqual(areaOn(box(2950, -50, 200, 200), boxes), { item: "far" }, "drawn around one thing: it moves with it");
  assert.equal(areaOn(box(-100, -100, 4000, 1200), boxes), null, "around several: the canvas");
  assert.equal(areaOn(box(5000, 5000, 50, 50), boxes), null);
  assert.deepEqual(areaOn(box(10, 10, 50, 50), [{ board: "Home.dc.html", box: box(0, 0, 390, 844) }]), { board: "Home.dc.html" });
  assert.deepEqual(areaOn(box(-50, -50, 500, 1000), [{ board: "Home.dc.html", box: box(0, 0, 390, 844) }, { note: "n", box: box(10, 10, 5000, 5) }]), { board: "Home.dc.html" });
});

// A press on a stand-in page: what was shown and what came of it.
function press(first = {}, o = {}) {
  const on = new Map(), said = [], shown = [];
  const doc = {
    addEventListener: (t, fn) => on.set(t, fn),
    removeEventListener: (t, fn) => { if (on.get(t) === fn) on.delete(t); },
  };
  const stage = document.createElement("div");
  areaPress({ pointerId: 1, pointerType: "mouse", clientX: 100, clientY: 100, ...first }, {
    stage, doc, toWorld: (x, y) => ({ x: x / 2, y: y / 2 }), hold: 20,
    show: (r) => shown.push(r), done: (r) => said.push(["done", r]), tap: () => said.push(["tap"]), held: () => said.push(["held"]), ...o,
  });
  const fire = (type, x = 0, y = 0, more = {}) => {
    const e = { type, pointerId: 1, clientX: x, clientY: y, stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...more };
    on.get(type)?.(e);
    return e;
  };
  return { fire, said, shown, over: () => on.size === 0, stage };
}

test("a mouse that drags draws the rectangle from any corner, one that doesn't clicks", () => {
  const a = press();
  a.fire("pointermove", 102, 101);
  assert.deepEqual(a.shown, [], "a shaky click draws nothing");
  a.fire("pointermove", 60, 180);
  assert.deepEqual(a.shown.at(-1), box(30, 50, 20, 40));
  a.fire("pointerup", 40, 200);
  assert.deepEqual(a.said, [["done", box(20, 50, 30, 50)]]);
  assert.equal(a.shown.at(-1), null, "the one being drawn is put away");
  assert.ok(a.over());
  const b = press();
  b.fire("pointerup", 101, 100);
  assert.deepEqual(b.said, [["tap"]]);
  const c = press();
  c.fire("pointermove", 200, 103);
  c.fire("pointerup", 200, 103);
  assert.deepEqual(c.said, [["tap"]], "a line is no area");
});

test("Escape, a cancelled press and another finger end it with nothing made", () => {
  for (const [type, more] of [["keydown", { key: "Escape" }], ["pointercancel", {}], ["pointerdown", { pointerId: 2 }]]) {
    const a = press();
    a.fire("pointermove", 200, 200);
    a.fire(type, 0, 0, more);
    a.fire("pointerup", 200, 200);
    assert.deepEqual(a.said, [], type);
    assert.equal(a.shown.at(-1), null);
    assert.ok(a.over(), type);
  }
});

test("a finger pans and taps as before, and draws once it has held still", async () => {
  const pan = press({ pointerType: "touch" });
  assert.ok(!pan.fire("pointermove", 103, 100).stopped, "the pan sees it");
  pan.fire("pointermove", 130, 100);
  await wait(40);
  assert.ok(pan.over());
  assert.deepEqual(pan.said, [], "a swipe never turns into an area");
  const tap = press({ pointerType: "touch" });
  assert.ok(!tap.fire("pointerup", 100, 100).stopped);
  assert.deepEqual(tap.said, [], "the pan's own tap comments");
  const hold = press({ pointerType: "touch" });
  await wait(40);
  assert.deepEqual(hold.said, [["held"]]);
  assert.ok(hold.shown.at(-1).w > 0, "the finger sees that it can draw");
  assert.ok(hold.fire("pointermove", 200, 220).stopped, "the pan doesn't");
  hold.fire("pointerup", 200, 220);
  assert.deepEqual(hold.said, [["held"], ["done", box(50, 50, 50, 60)]]);
  // Held long enough by the events' own times, on a page too busy to notice before the finger moved.
  const busy = press({ pointerType: "touch", timeStamp: 1000 });
  assert.ok(busy.fire("pointermove", 200, 220, { timeStamp: 1050 }).stopped);
  busy.fire("pointerup", 200, 220);
  assert.deepEqual(busy.said, [["held"], ["done", box(50, 50, 50, 60)]]);
  const still = press({ pointerType: "touch" });
  await wait(40);
  still.fire("pointerup", 100, 100);
  assert.deepEqual(still.said, [["held"], ["tap"]], "held and lifted: a comment on the spot");
  const pinch = press({ pointerType: "touch" });
  pinch.fire("pointerdown", 0, 0, { pointerId: 2 });
  await wait(40);
  assert.deepEqual(pinch.said, []);
  assert.ok(pinch.over());
});

test("the card stands beside the rectangle, not over it, and has no place beside one that fills the screen", () => {
  const card = { w: 300, h: 160 }, wide = { W: 1200, H: 800 };
  const clear = (r, s) => s.x >= r.x + r.w || s.x + card.w <= r.x || s.y >= r.y + r.h || s.y + card.h <= r.y;
  for (const r of [box(100, 100, 200, 200), box(900, 600, 250, 150), box(20, 300, 340, 100)]) assert.ok(clear(r, areaSpot(r, card, wide)), JSON.stringify(r));
  const r = box(20, 300, 340, 100);
  assert.ok(clear(r, areaSpot(r, card, { W: 390, H: 700 })), "on a phone under it");
  assert.equal(areaSpot(box(0, 0, 390, 700), card, { W: 390, H: 700 }), null);
});

test("what is in an area of an artboard: each element once, in the order of the page, no bare boxes", () => {
  const node = (path, role, words, rect, kids = 0) => ({ path, role, words, kids, rect });
  const nodes = [
    node([0, 1, 0], "Text", "Save", box(20, 110, 40, 10)),
    node([0], "Column", "", box(0, 0, 400, 400), 2),
    node([0, 0], "Heading", "Welcome  back", box(10, 10, 200, 40)),
    node([0, 1], "Button", "Save", box(10, 100, 80, 30), 1),
    node([0, 2], "Image", "", box(10, 150, 80, 80)),
    node([0, 10], "Text", "Under the fold", box(10, 380, 80, 20)),
    node([0, 3], "Text", "", box(0, 0, 10, 10)),
    node([0, 4], "Text", "Hidden", null),
  ];
  assert.deepEqual(insideWords(nodes, box(0, 0, 300, 260)), ['Heading "Welcome back"', 'Button "Save"', "Image"]);
  assert.deepEqual(insideWords(nodes, box(0, 90, 300, 45)), ['Button "Save"']);
  assert.equal(insideWords(nodes, box(0, 0, 300, 260), 1).length, 1);
  // Drawn over the top third of the button only: nothing is mostly inside, so the element at its middle.
  assert.deepEqual(insideWords(nodes, box(0, 95, 300, 12)), ['Button "Save"']);
  assert.deepEqual(insideWords(nodes, box(250, 250, 40, 40)), []);
  // A spot: the button its words are in, not the line inside it; a picture by its kind; the bare column is nothing.
  assert.equal(elementAt(nodes, 30, 115), 'Button "Save"');
  assert.equal(elementAt(nodes, 85, 105), 'Button "Save"');
  assert.equal(elementAt(nodes, 50, 200), "Image");
  assert.equal(elementAt(nodes, 50, 30), 'Heading "Welcome back"');
  assert.equal(elementAt(nodes, 300, 300), null);
  // ...and its box, to outline it: the button's, not the line of words inside it.
  assert.deepEqual(elementBoxAt(nodes, 30, 115), { rect: box(10, 100, 80, 30), name: 'Button "Save"' });
  assert.deepEqual(elementBoxAt(nodes, 50, 200), { rect: box(10, 150, 80, 80), name: "Image" });
  assert.equal(elementBoxAt(nodes, 300, 300), null);
});

// ---------- the server

let S;
before(async () => { S = await startServer({ user: "Ravi" }); });
after(async () => { await S.stop(); });
async function call(method, p, body) {
  const res = await nodeFetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[1]}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
// As an agent reads them.
const readThreads = (id) => ok("GET", `/api/comments?id=${id}`);

test("a whiteboard: the agent reads what is in the area now, also after the item it sits on moved", async () => {
  const { id } = await ok("POST", "/api/artifacts", { type: "whiteboard", title: "Plan" });
  const ops = (list) => ok("POST", `/api/artifacts/${id}/board/ops`, { ops: list });
  await ops([
    { op: "item.add", id: "sec", item: { kind: "section", x: 0, y: 0, w: 1000, h: 600, title: "Ideas" } },
    { op: "item.add", id: "a", item: { kind: "sticky", x: 40, y: 80, w: 160, h: 160, text: "Draft  it", parent: "sec" } },
    { op: "item.add", id: "b", item: { kind: "sticky", x: 300, y: 80, w: 160, h: 160, text: "Ship it", parent: "sec" } },
    { op: "item.add", id: "c", item: { kind: "sticky", x: 800, y: 80, w: 160, h: 160, text: "Later", parent: "sec" } },
    { op: "item.add", id: "l", item: { kind: "connector", from: { item: "a" }, to: { item: "b" }, label: "then" } },
  ]);
  const t = await ok("POST", `/api/artifacts/${id}/comments`, { text: "Tidy these", anchor: { item: "sec", x: 20, y: 60, w: 480, h: 220, cx: 20, cy: 60 } });
  assert.deepEqual(t.anchor, { item: "sec", x: 20, y: 60, cx: 20, cy: 60, w: 480, h: 220 }, "a point's anchor with a size: an older copy shows a pin at the corner");
  const at = async () => (await readThreads(id)).find((x) => x.thread === t.id).anchor;
  const want = [
    { item: "a", kind: "sticky", text: "Draft it" }, { item: "b", kind: "sticky", text: "Ship it" },
    { item: "l", kind: "connector", from: "a", to: "b", text: "then" },
  ];
  let an = await at();
  assert.deepEqual([an.item, an.area, an.inside], ["sec", { w: 480, h: 220 }, want]);
  await ops([{ op: "item.update", id: "sec", set: { x: 2000 } }, ...["a", "b", "c"].map((k, i) => ({ op: "item.update", id: k, set: { x: 2000 + [40, 300, 800][i] } }))]);
  an = await at();
  assert.deepEqual(an.inside, want, "it moved with its section");
  await ops([{ op: "item.remove", id: "b" }]);
  assert.deepEqual((await at()).inside.map((x) => x.item), ["a"], "what is there now");
  const gone = await ok("POST", `/api/artifacts/${id}/comments`, { text: "And this", anchor: { item: "c", x: -10, y: -10, w: 200, h: 200, cx: 2790, cy: 70 } });
  await ops([{ op: "item.remove", id: "c" }]);
  const last = (await readThreads(id)).find((x) => x.thread === gone.id).anchor;
  assert.deepEqual([last.gone, last.area, last.inside], [true, { w: 200, h: 200 }, []]);
});

test("a design: an artboard's area keeps the words the page read, the canvas's lists artboards and notes; a point is as it was", async () => {
  const { id } = await ok("POST", "/api/artifacts", { type: "design", title: "App" });
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [
    { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: "<!doctype html><p>Home</p>" },
    { op: "board.add", file: "Away.dc.html", entry: { page: "p1", x: 5000, y: 0, w: 390, h: 844, title: "Away" }, html: "<!doctype html><p>Away</p>" },
    { op: "note.add", id: "s1", note: { page: "p1", x: 0, y: 900, w: 240, text: "A sticky" } },
  ] });
  const add = (anchor) => ok("POST", `/api/artifacts/${id}/comments`, { text: "Here", anchor, page: "p1" });
  const on = await add({ board: "Home.dc.html", x: 10, y: 20, w: 200, h: 100, inside: ['Heading "Home"', "", 7, 'Button  "Go"'] });
  const free = await add({ x: -50, y: -50, w: 500, h: 1300 });
  const point = await add({ board: "Home.dc.html", x: 10, y: 20, inside: ["not an area"] });
  assert.deepEqual(point.anchor, { board: "Home.dc.html", x: 10, y: 20 });
  const by = Object.fromEntries((await readThreads(id)).map((t) => [t.thread, t.anchor]));
  assert.deepEqual([by[on.id].area, by[on.id].inside], [{ w: 200, h: 100 }, ['Heading "Home"', 'Button "Go"']]);
  assert.deepEqual(by[free.id].inside, [{ board: "Home.dc.html", title: "Home" }, { note: "s1", kind: "sticky", text: "A sticky" }]);
  assert.ok(!("area" in by[point.id]) && !("inside" in by[point.id]));
  for (const bad of [{ w: 100 }, { w: 0, h: 10 }, { w: -5, h: 10 }, { w: "wide", h: 10 }]) assert.equal((await call("POST", `/api/artifacts/${id}/comments`, { text: "No", anchor: { x: 0, y: 0, ...bad } })).status, 400, JSON.stringify(bad));
});

// ---------- the page

test("the comment tool: a drag comments on the area with its outline shown, the outline follows the board, and closes with the thread", async () => {
  const store = new Map(), subs = [], made = [];
  Object.assign(globalThis, {
    document, window: { addEventListener() {}, removeEventListener() {} }, location: { hash: "", origin: "http://localhost", pathname: "/a/x" },
    innerWidth: 1200, innerHeight: 800, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    setInterval: () => 0,
  });
  document.body.innerHTML = '<main id="stage"></main><div id="toolbar"><button id="select" data-tool="select"></button><button data-tool="comment"></button></div>';
  const stage = document.querySelector("#stage"), board = { x: 50, y: 50, w: 300, h: 400, title: "Home", page: null };
  const { initComments } = await import("../viewer/comments.js");
  let list = [], draw = () => {};
  const C = initComments({
    stage, readOnly: false, kind: "design", toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), z: () => 1,
    pageId: () => null, pages: () => [], go() {}, centerOn() {}, board: (f) => (f === "Home.dc.html" ? board : null), note: () => null, item: () => null,
    hit: () => ({ board: "Home.dc.html" }), areas: () => [{ board: "Home.dc.html", box: board }], describeArea: async () => ['Heading "Home"'],
    onView(fn) { draw = fn; }, onRender() {}, focusOpen: () => false,
  }, {
    state: { id: "area", user: { name: "Ravi" } }, comments: () => list, thread: (id) => list.find((t) => t.id === id) || null,
    async create(o) { made.push(o); const t = { id: "t1", anchor: o.anchor, page: null, messages: [{ id: "m", author: { name: "Ravi", kind: "person" }, text: o.text, at: new Date().toISOString() }] }; list = [t]; subs.forEach((fn) => fn()); return t; },
    reply: async () => ({}), edit: async () => {}, removeThread: async () => {}, removeMessage: async () => {}, subscribe: (fn) => subs.push(fn), load: async () => {},
  });
  const fire = (target, type, o = {}) => target.dispatchEvent({ type, bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...o });
  const at = () => { const el = document.querySelector(".c-area"); return el && [el.style.left, el.style.top, el.style.width, el.style.height].map(parseFloat); };
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 100, clientY: 120 });
  fire(stage, "pointermove", { clientX: 220, clientY: 200 });
  assert.deepEqual(at(), [100, 120, 120, 80], "as it is drawn");
  fire(stage, "pointerup", { clientX: 240, clientY: 220 });
  assert.deepEqual(at(), [100, 120, 140, 100], "and while the comment is written");
  const ta = document.querySelector("textarea");
  ta.value = "Roomier"; fire(ta, "input", { bubbles: false });
  fire(document.querySelector(".c-send"), "click");
  await wait(20);
  assert.deepEqual(made[0].anchor, { board: "Home.dc.html", x: 50, y: 70, cx: 100, cy: 120, w: 140, h: 100, inside: ['Heading "Home"'] });
  if (!document.querySelector(".c-pop")) fire(document.querySelector('.pin[data-thread="t1"]'), "click");
  assert.deepEqual(at(), [100, 120, 140, 100], "the open thread shows it");
  board.x = 500; draw();
  assert.deepEqual(at(), [550, 120, 140, 100], "it moves with its artboard");
  C.setMode(false);
  fire(document.querySelector('.pin[data-thread="t1"]'), "click");
  assert.equal(at(), null, "gone with the thread");
  fire(document.querySelector('.pin[data-thread="t1"]'), "pointerenter", { bubbles: false });
  assert.deepEqual(at(), [550, 120, 140, 100], "and while the mouse is on its pin");
  fire(document.querySelector('.pin[data-thread="t1"]'), "pointerleave", { bubbles: false });
  assert.equal(at(), null);
  // A new area whose box is closed empty: the box goes, and its outline with it. So does a discarded draft's.
  C.setMode(true);
  fire(stage, "pointerdown", { clientX: 300, clientY: 300 });
  fire(stage, "pointermove", { clientX: 380, clientY: 360 });
  fire(stage, "pointerup", { clientX: 380, clientY: 360 });
  assert.deepEqual(at(), [300, 300, 80, 60]);
  fire(document.querySelector(".c-card textarea"), "keydown", { key: "Escape" });
  assert.equal(document.querySelector(".c-card textarea"), null, "the empty box is gone");
  assert.equal(at(), null, "and its outline");
  // Escape in the middle of a drag: nothing is made, and Comment stays on, so the next click comments; a second
  // Escape ends Comment.
  fire(stage, "pointerdown", { clientX: 300, clientY: 300 });
  fire(stage, "pointermove", { clientX: 380, clientY: 360 });
  assert.deepEqual(at(), [300, 300, 80, 60], "being drawn");
  fire(document.body, "keydown", { key: "Escape" });
  fire(stage, "pointermove", { clientX: 400, clientY: 380 });
  fire(stage, "pointerup", { clientX: 400, clientY: 380 });
  assert.equal(at(), null, "called off");
  assert.equal(document.querySelector(".c-card textarea"), null, "no box");
  assert.equal(C.on, true, "Comment stays on");
  fire(document.body, "keydown", { key: "Escape" });
  assert.equal(C.on, false, "a second Escape ends it");
});

test("pins that would lie on each other, gathered by their places", async () => {
  const { gather } = await import("../viewer/comments.js");
  const p = (x, y = 0) => ({ x, y });
  assert.deepEqual(gather([], 28), []);
  assert.deepEqual(gather([p(0), p(100), p(27)], 28), [[0, 2], [1]]);
  assert.deepEqual(gather([p(0), p(28), p(0, 28)], 28), [[0], [1], [2]], "side by side they stay themselves");
  assert.deepEqual(gather([p(0), p(20), p(40), p(60)], 28), [[0, 1], [2, 3]], "a long row is several, not one");
});
