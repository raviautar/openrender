// Pinch to zoom on a touch screen (pinch.js): two fingers zoom the design, the whiteboard and slides around the point
// between them and pan as it moves; what the first finger started is cancelled; the bars and the page never zoom.

import { test } from "node:test";
import assert from "node:assert/strict";

const { pinchView, pinchGesture, pinchPage, HOLD_MS, HOLD_SLOP } = await import("../viewer/pinch.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);
const P = (x, y) => ({ x, y });

// ---------- the view math

test("pinchView: fingers twice as far apart double the zoom, and the point between them stays put", () => {
  const v0 = { z: 1, tx: 0, ty: 0 };
  const v = pinchView(v0, P(100, 100), P(200, 100), P(50, 100), P(250, 100));
  near(v.z, 2, "z");
  // The world point under the midpoint (150, 100) is still under it.
  near(150 * v.z + v.tx, 150, "x"); near(100 * v.z + v.ty, 100, "y");
});

test("pinchView: two fingers that move together pan by that much, at the same zoom", () => {
  const v = pinchView({ z: 0.5, tx: 10, ty: 20 }, P(100, 100), P(200, 200), P(130, 60), P(230, 160));
  near(v.z, 0.5, "z"); near(v.tx, 40, "tx"); near(v.ty, -20, "ty");
});

test("pinchView: zoom and pan at once keep the world point under the fingers' midpoint", () => {
  const v0 = { z: 0.25, tx: -300, ty: 80 };
  const a0 = P(120, 300), b0 = P(260, 420), a1 = P(40, 200), b1 = P(380, 500);
  const v = pinchView(v0, a0, b0, a1, b1);
  const w = { x: (190 - v0.tx) / v0.z, y: (360 - v0.ty) / v0.z };       // under the first midpoint
  near(w.x * v.z + v.tx, 210, "x"); near(w.y * v.z + v.ty, 350, "y");   // under the new one
  assert.ok(v.z > v0.z);
});

test("pinchView: the zoom stops at its limits, and the midpoint still holds", () => {
  const v = pinchView({ z: 1, tx: 0, ty: 0 }, P(0, 0), P(10, 0), P(-500, 0), P(510, 0), 0.1, 8);
  near(v.z, 8, "z"); near(5 * v.z + v.tx, 5, "x");
  const w = pinchView({ z: 1, tx: 0, ty: 0 }, P(0, 0), P(1000, 0), P(499, 0), P(501, 0), 0.1, 8);
  near(w.z, 0.1, "z min");
});

test("pinchView: fingers on one spot leave the zoom as it was", () => {
  const v = pinchView({ z: 2, tx: 5, ty: 6 }, P(10, 10), P(10, 10), P(20, 30), P(20, 30));
  near(v.z, 2, "z"); near(v.tx, 15, "tx"); near(v.ty, 26, "ty");
});

// ---------- the gesture

// A tiny window: capture listeners first (as pinch.js registers), then the page's own; stopImmediatePropagation
// stops the rest.
function fakeWindow() {
  const cap = {}, bub = {};
  return {
    addEventListener(t, fn, o) { ((o === true || o?.capture) ? cap : bub)[t] ||= []; ((o === true || o?.capture) ? cap : bub)[t].push(fn); },
    removeEventListener() {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame() {},
    fire(e) {
      for (const fn of [...(cap[e.type] || []), ...(bub[e.type] || [])]) { fn(e); if (e.stopped) break; }
      return e;
    },
  };
}
// An element; what is dispatched on it is recorded, then goes through the window as the page would get it.
let currentWin = null;
function el(name, parent = null) {
  return {
    name, parent, isConnected: true, hidden: false, got: [],
    contains(x) { for (let n = x; n; n = n.parent) if (n === this) return true; return false; },
    closest(sel) { for (let n = this; n; n = n.parent) if (n.name === sel.replace(/^\./, "")) return n; return null; },
    getBoundingClientRect: () => ({ left: 0, top: 40, width: 390, height: 700 }),
    dispatchEvent(e) {
      this.got.push(e);
      Object.assign(e, { target: this, stopImmediatePropagation() { this.stopped = true; }, preventDefault() {} });
      currentWin?.fire(e);
    },
  };
}
globalThis.PointerEvent ||= class { constructor(type, init) { Object.assign(this, init, { type }); } };

function setup() {
  const win = currentWin = fakeWindow();
  const stage = el("stage"), board = el("board", stage), pop = el("pop", stage), bar = el("toolbar");
  const view = { z: 1, tx: 0, ty: 0 }, sets = [], page = [];
  for (const t of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) win.addEventListener(t, (e) => page.push([t, e.pointerId]));
  let starts = 0, ends = 0;
  const g = pinchGesture({
    stage, win, view: () => view, setView: (z, tx, ty) => { Object.assign(view, { z, tx, ty }); sets.push({ z, tx, ty }); },
    min: 0.05, max: 8, skip: ".pop", start: () => starts++, end: () => ends++,
  });
  const ev = (type, id, x, y, target = board, pointerType = "touch") => win.fire({
    type, pointerId: id, pointerType, clientX: x, clientY: y, target, cancelable: true, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; },
  });
  return { win, stage, board, pop, bar, view, sets, page, g, ev, counts: () => ({ starts, ends }) };
}

test("one finger is the page's: a tap goes on whole, press, moves and lift in order, where they were", () => {
  const { ev, page, sets, board } = setup();
  ev("pointerdown", 1, 100, 140); ev("pointermove", 1, 102, 141);
  assert.deepEqual(page, [], "held a moment: it may be the first finger of a pinch");
  ev("pointerup", 1, 102, 141);
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown", "pointermove", "pointerup"]);
  assert.deepEqual(board.got.map((e) => [e.type, e.pointerId, e.clientX, e.clientY, e.button]), [["pointerdown", 1, 100, 140, undefined], ["pointermove", 1, 102, 141, undefined]]);
  assert.equal(sets.length, 0);
});

test("one finger that holds still goes on to the page after HOLD_MS, and one that drags goes on at once", async () => {
  const { ev, page } = setup();
  ev("pointerdown", 1, 100, 140);
  await sleep(HOLD_MS + 20);
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown"]);
  ev("pointermove", 1, 130, 140);
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown", "pointermove"], "after that, its moves go straight through");
  ev("pointerup", 1, 130, 140);
  const { ev: ev2, page: page2 } = setup();
  ev2("pointerdown", 1, 100, 140); ev2("pointermove", 1, 103, 140); ev2("pointermove", 1, 100 + HOLD_SLOP + 2, 140);
  assert.deepEqual(page2.map((p) => p[0]), ["pointerdown", "pointermove", "pointermove"]);
  ev2("pointerup", 1, 120, 140);
});

test("two fingers landing close together: the page never hears of the first one", async () => {
  const { ev, page, board, g } = setup();
  ev("pointerdown", 1, 100, 140); ev("pointermove", 1, 101, 140);
  ev("pointerdown", 2, 200, 140);
  assert.equal(g.active, true);
  await sleep(HOLD_MS + 20);
  ev("pointermove", 2, 260, 140); ev("pointerup", 1, 100, 140); ev("pointerup", 2, 260, 140);
  assert.deepEqual(page, []);
  assert.deepEqual(board.got, [], "no press, no cancel: nothing got selected on the way into the pinch");
});

test("a second finger after the hold starts a pinch: the first finger's act gets a pointercancel, and the view zooms around the fingers", async () => {
  const { ev, page, sets, view, board, g, counts } = setup();
  ev("pointerdown", 1, 100, 140);
  await sleep(HOLD_MS + 20);                            // the page's now (a select or move may have begun)
  const d2 = ev("pointerdown", 2, 200, 140);
  assert.ok(d2.stopped && d2.defaultPrevented, "the second press is the pinch's");
  assert.equal(g.active, true);
  assert.equal(counts().starts, 1);
  // What the first finger began on the page is called off, where it began.
  assert.deepEqual(board.got.map((e) => [e.type, e.pointerId, e.pointerType]), [["pointerdown", 1, "touch"], ["pointercancel", 1, "touch"]]);
  // Fingers apart: zoom in around their midpoint (150, 100 in stage coordinates: the stage's top is 40).
  ev("pointermove", 1, 50, 140); ev("pointermove", 2, 250, 140);
  near(view.z, 2, "z"); near(150 * view.z + view.tx, 150, "x"); near(100 * view.z + view.ty, 100, "y");
  // None of the pinch's moves reach the page.
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown", "pointercancel"]);
  assert.ok(sets.length >= 1);
});

test("a pinch whose first finger lands on a comment pin (over the canvas, outside it) zooms; the pin never hears of it", async () => {
  const { ev, page, board, g, view } = setup();
  const pin = el("pin");
  ev("pointerdown", 1, 100, 140, pin);
  ev("pointerdown", 2, 200, 140);
  assert.equal(g.active, true, "a pinch");
  ev("pointermove", 2, 300, 140, pin);
  assert.ok(view.z > 1.5, "it zooms");
  ev("pointerup", 1, 100, 140, pin); ev("pointerup", 2, 300, 140);
  assert.deepEqual(page, [], "neither the pin nor the canvas got the press");
  assert.deepEqual([pin.got, board.got], [[], []]);
});

test("a finger it already follows, handed on to the canvas by a pin, goes through as it is", async () => {
  const { ev, page, win } = setup();
  const pin = el("pin");
  ev("pointerdown", 1, 100, 140, pin);
  ev("pointermove", 1, 100 + HOLD_SLOP + 4, 140, pin);         // a swipe: the press goes on to the pin
  win.fire({ type: "pointerdown", pointerId: 1, pointerType: "touch", clientX: 100, clientY: 140, target: el("stage"), stopImmediatePropagation() { this.stopped = true; } });
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown", "pointermove", "pointerdown"], "the pin's hand-on reaches the page");
  ev("pointerup", 1, 120, 140, pin);
});

test("two fingers moving together pan the view", () => {
  const { ev, view } = setup();
  ev("pointerdown", 1, 100, 140); ev("pointerdown", 2, 200, 140);
  ev("pointermove", 1, 130, 200); ev("pointermove", 2, 230, 200);
  near(view.z, 1, "z"); near(view.tx, 30, "tx"); near(view.ty, 60, "ty");
});

test("after a pinch, the finger left down does nothing until it lifts; then one finger is the page's again", () => {
  const { ev, page, sets, g, counts } = setup();
  ev("pointerdown", 1, 100, 140); ev("pointerdown", 2, 200, 140);
  ev("pointermove", 2, 260, 140);
  ev("pointerup", 2, 260, 140);
  assert.equal(g.active, false);
  assert.equal(counts().ends, 1);
  const n = sets.length;
  ev("pointermove", 1, 10, 10); ev("pointerup", 1, 10, 10);
  assert.equal(sets.length, n, "the finger left behind moves nothing");
  assert.deepEqual(page, [], "and the page never sees it");
  ev("pointerdown", 3, 50, 50); ev("pointerup", 3, 50, 50);
  assert.deepEqual(page.map((p) => p[0]), ["pointerdown", "pointerup"]);
});

test("a third finger is ignored, and the pinch goes on with the two left when one of them lifts", () => {
  const { ev, view, page } = setup();
  ev("pointerdown", 1, 100, 140); ev("pointerdown", 2, 200, 140);
  const d3 = ev("pointerdown", 3, 300, 300);
  assert.ok(d3.stopped);
  ev("pointermove", 1, 50, 140); ev("pointermove", 2, 250, 140);
  const z = view.z;
  near(z, 2, "z");
  ev("pointerup", 1, 50, 140);                          // 2 and 3 carry on, from the view as it is
  ev("pointermove", 3, 300, 300);
  near(view.z, z, "no jump");
  ev("pointermove", 2, 280, 260);                       // 2 moves towards 3: closer, zoom out
  assert.ok(view.z < z);
  assert.deepEqual(page, []);
});

test("a mouse or pen is never a pinch, and a finger that lands on a menu or outside the canvas is left alone", () => {
  const { ev, sets, pop, bar, g } = setup();
  ev("pointerdown", 1, 100, 140, undefined, "mouse"); ev("pointerdown", 2, 200, 140, undefined, "mouse");
  ev("pointermove", 2, 300, 140, undefined, "mouse");
  assert.equal(sets.length, 0);
  ev("pointerdown", 5, 100, 140, pop); ev("pointerdown", 6, 200, 140, bar);
  assert.equal(g.active, false);
  assert.equal(g.touches, 0);
});

test("Safari's trackpad pinch (gesture events, no touches) zooms around the pointer", () => {
  const win = fakeWindow(), stage = el("stage"), zooms = [];
  pinchGesture({ stage, win, view: () => ({ z: 1, tx: 0, ty: 0 }), setView() {}, zoomAt: (x, y, f) => zooms.push([x, y, f]) });
  const g = (type, scale) => win.fire({ type, scale, clientX: 200, clientY: 240, preventDefault() { this.prevented = true; } });
  assert.ok(g("gesturestart", 1).prevented);
  g("gesturechange", 1.5); g("gesturechange", 3);
  g("gestureend", 3);
  assert.deepEqual(zooms, [[200, 200, 1.5], [200, 200, 2]]);
});

test("on a phone, the gesture events Safari sends for two fingers (on the bars too) zoom nothing", () => {
  const win = fakeWindow(), stage = el("stage"), zooms = [];
  pinchGesture({ stage, win, view: () => ({ z: 1, tx: 0, ty: 0 }), setView() {}, zoomAt: (x, y, f) => zooms.push([x, y, f]) });
  win.fire({ type: "touchstart", touches: [{}, {}] });
  const g = (type, scale) => win.fire({ type, scale, clientX: 200, clientY: 60, preventDefault() { this.prevented = true; } });
  assert.ok(g("gesturestart", 1).prevented, "and the page doesn't zoom either");
  assert.ok(g("gesturechange", 2).prevented);
  win.fire({ type: "touchend", touches: [] });
  assert.deepEqual(zooms, []);
});

// ---------- docs: the words get bigger, the line under the fingers stays put

test("pinchPage: two fingers apart zoom the page's words, the line under them stays under them; together, back to 1", () => {
  const win = fakeWindow();
  const listeners = {};
  let scrollTop = 0;
  const page = { style: { zoom: "" } };
  // A block whose top on screen moves with the zoom and the scroll: top = 300·zoom − scroll.
  const blk = {
    isConnected: true, closest: (s) => (s.startsWith(".blk,") ? blk : null),
    getBoundingClientRect: () => { const z = Number(page.style.zoom || 1); return { top: 300 * z - scrollTop, height: 40 * z }; },
  };
  const scroller = {
    ownerDocument: { elementFromPoint: () => blk },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    get scrollTop() { return scrollTop; }, set scrollTop(v) { scrollTop = v; },
  };
  const z = pinchPage({ scroller, page, win, min: 0.8, max: 2.5 });
  const touch = (type, pts) => {
    const e = { type, cancelable: true, touches: pts.map(([x, y]) => ({ clientX: x, clientY: y })), preventDefault() { this.prevented = true; } };
    listeners[type](e);
    return e;
  };
  assert.ok(touch("touchstart", [[100, 310], [200, 310]]).prevented, "the browser doesn't zoom or scroll on two fingers");
  assert.ok(touch("touchmove", [[50, 310], [250, 310]]).prevented);
  near(z.zoom, 2, "zoom");
  assert.equal(page.style.zoom, "2");
  // The block's point that was under the fingers (310: a quarter down it) is still at 310.
  const r = blk.getBoundingClientRect();
  near(r.top + 0.25 * r.height, 310, "anchor");
  touch("touchend", []);
  // Back together: under 1 by a hair snaps to 1 (no zoom style left).
  touch("touchstart", [[50, 310], [250, 310]]);
  touch("touchmove", [[102, 310], [198, 310]]);
  touch("touchend", []);
  assert.equal(z.zoom, 1);
  assert.equal(page.style.zoom, "");
});

test("pinchPage: a picture pinched again right after a pinch stays lifted; the first one's ease-back doesn't drop it", async () => {
  const listeners = {}, on = {};
  const img = {
    style: {}, offsetWidth: 100, closest: (s) => (s === ".blk img" ? img : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    addEventListener: (t, fn) => { on[t] = fn; },
  };
  const scroller = { ownerDocument: { elementFromPoint: () => img }, addEventListener: (t, fn) => { listeners[t] = fn; }, scrollTop: 0 };
  pinchPage({ scroller, page: { style: {} }, win: fakeWindow() });
  const touch = (type, pts) => listeners[type]({ type, cancelable: true, touches: pts.map(([x, y]) => ({ clientX: x, clientY: y })), preventDefault() {} });
  touch("touchstart", [[40, 50], [60, 50]]);
  touch("touchend", []);
  touch("touchstart", [[40, 50], [60, 50]]);   // again, inside the 300 ms ease-back
  on.transitionend?.();
  await new Promise((r) => setTimeout(r, 330));
  assert.equal(img.style.zIndex, "60", "still above the page while the second pinch holds it");
  assert.equal(img.style.position, "relative");
  touch("touchend", []);
  await new Promise((r) => setTimeout(r, 330));
  assert.equal(img.style.zIndex, "", "and back in place once it ends");
});

test("pinchPage: one finger scrolls as always (nothing prevented)", () => {
  const listeners = {};
  const scroller = { ownerDocument: { elementFromPoint: () => null }, addEventListener: (t, fn) => { listeners[t] = fn; }, scrollTop: 0 };
  pinchPage({ scroller, page: { style: {} }, win: fakeWindow() });
  const e = { touches: [{ clientX: 1, clientY: 1 }], cancelable: true, preventDefault() { this.prevented = true; } };
  listeners.touchstart(e); listeners.touchmove(e);
  assert.ok(!e.prevented);
});
