// Dragging a comment's pin moves the comment, and only the comment (viewer/comments.js): the board, note or item under
// it stays where it is. Where it is let go it sits on what is there, or on the canvas, and the server keeps the new
// spot (PATCH .../comments/<thread> {anchor}, lib/comments.mjs). A still click still opens it, the move is a step of
// the page's undo list, and where pins can't move (a read-only render) a drag still goes to what is under the pin.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";

// ---------- the page

const { document } = makeWindow();
const realTimeout = setTimeout;
// What the design got: a drag handed to it arrives as a new PointerEvent on the stage.
class PointerEvent { constructor(type, o = {}) { Object.assign(this, o, { type, bubbles: true }); this.handed = true; } preventDefault() {} stopPropagation() {} stopImmediatePropagation() {} }
Object.assign(globalThis, {
  document, PointerEvent,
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
const toDesign = [];
for (const type of ["pointerdown", "pointermove", "pointerup"]) stage.addEventListener(type, (e) => { if (e.handed) toDesign.push(type); });
stage.addEventListener("contextmenu", () => toDesign.push("contextmenu"));

const { initComments } = await import("../viewer/comments.js");

// A design at zoom 2: a board at 100, 100 (200 x 300) and the canvas around it.
const Z = 2;
const BOARD = { x: 100, y: 100, w: 200, h: 300 };
const steps = [];
const host = {
  stage, readOnly: false, kind: "design",
  toWorld: (x, y) => ({ x: x / Z, y: y / Z }), toScreen: (x, y) => ({ x: x * Z, y: y * Z }), z: () => Z,
  pageId: () => "p1", pages: () => [{ id: "p1", name: "Page 1" }], go() {}, centerOn() {},
  board: (f) => (f === "Home.dc.html" ? { ...BOARD, title: "Home", page: "p1" } : null), note: () => null, item: () => null,
  hit: (w) => (w.x >= BOARD.x && w.x <= BOARD.x + BOARD.w && w.y >= BOARD.y && w.y <= BOARD.y + BOARD.h ? { board: "Home.dc.html" } : null),
  onView() {}, onRender() {}, focusOpen: () => false,
  recordUndo: (step, label) => steps.push({ step, label }),
};
const msg = { id: "m1", author: { name: "Sam", kind: "person" }, text: "Look here", at: new Date().toISOString() };
const T = { id: "t1", kind: "comment", anchor: { board: "Home.dc.html", x: 20, y: 30, cx: 120, cy: 130 }, page: "p1", resolved: false, messages: [msg] };
const sent = [];
let refuse = false;
const threads = {
  state: { id: "art1", user: { name: "Sam" } },
  comments: () => [T], thread: (id) => (id === "t1" ? T : null),
  moveAnchor: async (tid, anchor) => { sent.push([tid, anchor]); if (refuse) throw Object.assign(new Error("no"), { status: 500 }); return { ...T, anchor }; },
  create: async () => ({}), reply: async () => ({}), subscribe() {}, load: async () => {},
};
initComments(host, threads);
await new Promise((r) => realTimeout(r, 0));      // threads.load() drew the pins
const pin = () => document.querySelector('.pin[data-thread="t1"]');

function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: 0, clientY: 0, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
// A drag from the pin's point (screen x, y) to (x2, y2), in a few moves; the click a browser sends after it.
function drag([x, y], [x2, y2], o = {}) {
  fire(pin(), "pointerdown", { clientX: x, clientY: y, ...o });
  for (let i = 1; i <= 4; i++) fire(document.body, "pointermove", { clientX: x + ((x2 - x) * i) / 4, clientY: y + ((y2 - y) * i) / 4, ...o });
  fire(document.body, "pointerup", { clientX: x2, clientY: y2, buttons: 0, ...o });
  fire(pin(), "click");
}
const settle = () => new Promise((r) => realTimeout(r, 5));
const at = () => [T.anchor.cx ?? T.anchor.x, T.anchor.cy ?? T.anchor.y];

test("dragging a pin moves the comment, not the board under it", async () => {
  toDesign.length = 0; sent.length = 0;
  // The pin's point is at 120, 130 on the canvas: 240, 260 on the screen. Drag it 60, 80 screen px (30, 40 canvas px).
  drag([240, 260], [300, 340]);
  await settle();
  assert.deepEqual(toDesign, [], "the design got no part of the drag: the board stays where it is");
  assert.equal(sent.length, 1, "the new spot is written once");
  assert.deepEqual(sent[0][1], { board: "Home.dc.html", x: 50, y: 70, cx: 150, cy: 170 }, "still on the board, 30, 40 further");
  assert.deepEqual(at(), [150, 170]);
  assert.equal(document.querySelector(".c-thread"), null, "the click after a drag doesn't open it");
});

test("let go off the board, it sits on the canvas; undo and redo put it back and again", async () => {
  sent.length = 0; steps.length = 0;
  drag([300, 340], [700, 900]);
  await settle();
  assert.deepEqual(T.anchor, { x: 350, y: 450 }, "on the canvas now");
  assert.equal(steps.length, 1);
  assert.equal(steps[0].label, "Move comment");
  assert.equal(await steps[0].step.undo(), true);
  assert.deepEqual(T.anchor, { board: "Home.dc.html", x: 50, y: 70, cx: 150, cy: 170 }, "undo: back on the board");
  assert.equal(await steps[0].step.redo(), true);
  assert.deepEqual(T.anchor, { x: 350, y: 450 });
  assert.deepEqual(sent.map(([, a]) => a.board ?? "canvas"), ["canvas", "Home.dc.html", "canvas"], "each is written");
});

test("a still click opens the comment; a wobble of a finger is still a tap", async () => {
  sent.length = 0;
  fire(pin(), "pointerdown", { clientX: 700, clientY: 900, pointerType: "touch" });
  fire(document.body, "pointermove", { clientX: 706, clientY: 904, pointerType: "touch" });
  fire(document.body, "pointerup", { clientX: 706, clientY: 904, pointerType: "touch", buttons: 0 });
  fire(pin(), "click");
  assert.ok(document.querySelector(".c-thread"), "its thread opens");
  assert.equal(sent.length, 0, "nothing moved");
  document.body.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
});

test("a finger moves a pin only after holding still on it; one that moves at once pans, a second finger pinches", async () => {
  // A swipe that starts on a pin: the design pans, the comment stays.
  toDesign.length = 0; sent.length = 0;
  drag([700, 900], [260, 280], { pointerType: "touch" });
  await settle();
  assert.equal(sent.length, 0, "the comment didn't move");
  assert.ok(toDesign.includes("pointerdown") && toDesign.includes("pointermove"), "the design got the swipe");
  // A pinch whose first finger is on a pin: both fingers are the design's.
  toDesign.length = 0;
  fire(pin(), "pointerdown", { clientX: 700, clientY: 900, pointerType: "touch", pointerId: 1 });
  fire(stage, "pointerdown", { clientX: 500, clientY: 600, pointerType: "touch", pointerId: 2 });
  fire(document.body, "pointermove", { clientX: 760, clientY: 960, pointerType: "touch", pointerId: 1 });
  fire(document.body, "pointerup", { clientX: 760, clientY: 960, pointerType: "touch", pointerId: 1, buttons: 0 });
  fire(stage, "pointerup", { clientX: 500, clientY: 600, pointerType: "touch", pointerId: 2, buttons: 0 });
  await settle();
  assert.equal(sent.length, 0, "a pinch never moves it");
  assert.equal(toDesign[0], "pointerdown", "the first finger went to the design before the second");
  // Held still for a moment, the pin lifts, and then it moves.
  fire(pin(), "pointerdown", { clientX: 700, clientY: 900, pointerType: "touch" });
  await new Promise((r) => realTimeout(r, 400));
  assert.ok(pin().classList.contains("lifted"), "the pin lifts under the finger");
  for (let i = 1; i <= 4; i++) fire(document.body, "pointermove", { clientX: 700 + (260 - 700) * i / 4, clientY: 900 + (280 - 900) * i / 4, pointerType: "touch" });
  fire(document.body, "pointerup", { clientX: 260, clientY: 280, pointerType: "touch", buttons: 0 });
  await settle();
  assert.equal(T.anchor.board, "Home.dc.html", "a held finger moved it onto the board");
  assert.ok(!pin().classList.contains("lifted"));
});

test("a finger that held long enough moves the pin on a page too busy to notice in time; so does the phone's own long press", async () => {
  // Every event at once, no timer of the page in between: only the events' own times tell.
  const go = async ([x, y], [x2, y2], ms, { menu = false, late = false } = {}) => {
    const o = { pointerType: "touch" };
    sent.length = toDesign.length = 0;
    fire(pin(), "pointerdown", { ...o, clientX: x, clientY: y, timeStamp: 5000 });
    if (menu) fire(pin(), "contextmenu", { ...o, clientX: x, clientY: y });
    for (const k of [0.5, 1]) {
      fire(document.body, "pointermove", { ...o, clientX: x + (x2 - x) * k, clientY: y + (y2 - y) * k, timeStamp: 5000 + ms + k * 40 });
      if (late) fire(pin(), "contextmenu", { ...o, clientX: x, clientY: y });
    }
    fire(document.body, "pointerup", { ...o, clientX: x2, clientY: y2, buttons: 0, timeStamp: 5100 + ms });
    await settle();
  };
  const [x, y] = at().map((n) => n * 2), was = { ...T.anchor };
  await go([x, y], [x + 40, y + 20], 150);
  assert.equal(sent.length, 0, "a short hold pans");
  assert.equal(toDesign[0], "pointerdown");
  await go([x, y], [x + 40, y + 20], 500);
  assert.deepEqual(toDesign, [], "the design hears nothing of it");
  assert.equal(sent.length, 1, "a long one moves it");
  await go([x + 40, y + 20], [x, y], 200, { menu: true });
  assert.deepEqual(toDesign, [], "no menu of the design");
  assert.equal(sent.length, 1);
  assert.deepEqual([T.anchor.x, T.anchor.y], [was.x, was.y], "and back");
  await go([x, y], [x + 40, y + 20], 500, { late: true });
  assert.deepEqual(toDesign, [], "nor when the long press comes once the pin is on its way");
  assert.equal(sent.length, 1);
});

test("Escape in the middle of a drag puts the pin back", async () => {
  sent.length = 0;
  const was = { ...T.anchor };
  fire(pin(), "pointerdown", { clientX: 260, clientY: 280 });
  fire(document.body, "pointermove", { clientX: 400, clientY: 500 });
  document.body.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  fire(document.body, "pointerup", { clientX: 400, clientY: 500, buttons: 0 });
  await settle();
  assert.deepEqual(T.anchor, was);
  assert.equal(sent.length, 0);
});

test("a move the server refuses goes back where it was, and says so", async () => {
  sent.length = 0; refuse = true;
  const was = T.anchor;
  drag([260, 280], [700, 900]);
  await settle();
  refuse = false;
  assert.equal(sent.length, 1);
  assert.equal(T.anchor, was, "back where it was");
  assert.ok(document.querySelectorAll(".toast").some((t) => /Couldn't move the comment/.test(t.textContent)));
});

test("a right-drag on a pin still pans the design, and on a read-only render a drag goes to the design", async () => {
  toDesign.length = 0; sent.length = 0;
  fire(pin(), "pointerdown", { clientX: 260, clientY: 280, button: 2 });
  assert.deepEqual(toDesign, ["pointerdown"]);
  fire(document.body, "pointerup", { clientX: 260, clientY: 280, button: 2, buttons: 0 });
  toDesign.length = 0;
  host.readOnly = true;
  try {
    drag([260, 280], [400, 400]);
    await settle();
    assert.ok(toDesign.includes("pointerdown") && toDesign.includes("pointermove"), "the design got the drag");
    assert.equal(sent.length, 0, "the comment didn't move");
  } finally { host.readOnly = false; }
});

// ---------- the server

let S;
before(async () => { S = await startServer({ user: "Sam" }); });
after(async () => { await S?.stop(); });

async function call(method, p, body) {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

test("the server moves a comment on a design, a whiteboard or a slide, and keeps an area's size", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "design", title: "Pins" })).json;
  const url = `/api/artifacts/${a.id}/comments`;
  const t = (await call("POST", url, { text: "Here", anchor: { board: "Home.dc.html", x: 10, y: 20, cx: 10, cy: 20 }, page: "p1" })).json;
  let r = await call("PATCH", `${url}/${t.id}`, { anchor: { note: "s1", x: 5, y: 6, cx: 400, cy: 506 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.anchor, { note: "s1", x: 5, y: 6, cx: 400, cy: 506 });
  assert.equal(r.json.page, "p1", "same page");
  r = await call("PATCH", `${url}/${t.id}`, { anchor: { x: 1.26, y: -3 } });
  assert.deepEqual(r.json.anchor, { x: 1.3, y: -3 }, "on the canvas, rounded as a new one is");
  assert.deepEqual((await call("GET", url)).json.threads.find((x) => x.id === t.id).anchor, { x: 1.3, y: -3 }, "kept");

  const area = (await call("POST", url, { text: "This bit", anchor: { board: "Home.dc.html", x: 0, y: 0, w: 120, h: 80 }, page: "p1" })).json;
  r = await call("PATCH", `${url}/${area.id}`, { anchor: { x: 500, y: 600 } });
  assert.deepEqual(r.json.anchor, { x: 500, y: 600, w: 120, h: 80 }, "an area keeps its size");

  // A canvas comment can't turn into another kind, and a sheet's can't be dragged about.
  assert.equal((await call("PATCH", `${url}/${t.id}`, { anchor: { tab: "t", quote: "words" } })).status, 400);
  assert.equal((await call("PATCH", `${url}/${t.id}`, { anchor: { x: "a", y: 1 } })).status, 400);
  const sheet = (await call("POST", "/api/artifacts", { type: "sheet", title: "Cells" })).json;
  const c = (await call("POST", `/api/artifacts/${sheet.id}/comments`, { text: "This cell", anchor: { sheet: "s1", cell: "B4" } })).json;
  assert.equal((await call("PATCH", `/api/artifacts/${sheet.id}/comments/${c.id}`, { anchor: { x: 1, y: 2 } })).status, 400);
});
