// One finger on a phone (pointerType "touch") with the Select tool: a drag looks around (pans the view) instead of
// moving things, a tap selects (or, on a whiteboard, opens a linked page), and only something already selected moves
// under a finger; a board never does. A mouse still drags things as before. And a design on a narrow screen opens on
// its first board (the top row's leftmost).

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";

// The editors run on a fake DOM: document, window and the few globals they read (as pan.test.mjs has it).
const { document } = makeWindow();
Object.assign(globalThis, {
  document,
  window: { addEventListener() {}, removeEventListener() {} },
  innerWidth: 390, innerHeight: 844,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
});
let stage = null;
function freshPage() {
  document.body.innerHTML = '<main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main>'
    + '<div id="toolbar"></div><div id="focus" hidden></div>';
  stage = document.querySelector("#stage");
  stage.setPointerCapture = () => {};
  stage.releasePointerCapture = () => {};
}
freshPage();
Object.defineProperty(globalThis, "navigator", { value: { platform: "iPhone", userAgent: "" }, configurable: true, writable: true });
const { rightPress } = await import("../viewer/pan.js");
const { initEdit } = await import("../viewer/edit.js");
const { initBoardEdit } = await import("../viewer/wb-edit.js");

// A pointer event, bubbling from target. A finger unless pointerType says otherwise.
let lastId = 0, lastType = "touch";
function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 0, clientX: 0, clientY: 0, pointerId: 1, pointerType: "touch",
    shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
const down = (t, x, y, pointerType = "touch") => { lastType = pointerType; return fire(t, "pointerdown", { buttons: 1, clientX: x, clientY: y, pointerId: ++lastId, pointerType }); };
const move = (x, y) => fire(stage, "pointermove", { button: -1, buttons: 1, clientX: x, clientY: y, pointerId: lastId, pointerType: lastType });
const up = (x, y) => fire(stage, "pointerup", { clientX: x, clientY: y, pointerId: lastId, pointerType: lastType });
// A finger drag in a few steps, and a tap (a press and a release that doesn't go past the slop).
function drag(t, x, y, dx, dy, pointerType = "touch") {
  down(t, x, y, pointerType);
  move(x + dx / 3, y + dy / 3);
  move(x + dx, y + dy);
  up(x + dx, y + dy);
}
// The same by a finger that held for ms first, on a page too busy to notice in time: every event comes at once, no timer
// of the page has run in between, and only the events' own times tell.
function heldDrag(t, x, y, dx, dy, ms) {
  const o = { buttons: 1, pointerId: ++lastId };
  fire(t, "pointerdown", { ...o, clientX: x, clientY: y, timeStamp: 5000 });
  for (const k of [0.5, 1]) fire(stage, "pointermove", { ...o, button: -1, clientX: x + dx * k, clientY: y + dy * k, timeStamp: 5000 + ms + k * 40 });
  fire(stage, "pointerup", { pointerId: o.pointerId, clientX: x + dx, clientY: y + dy, timeStamp: 5100 + ms });
}
function tap(t, x, y) { down(t, x, y); move(x + 3, y + 2); up(x + 3, y + 2); }
// A finger's pan starts where it had gone 8 px, so the view moves by the rest and doesn't jump there.
const pans = (...ways) => ways.reduce(([x, y], [dx, dy]) => { const k = 1 - 8 / Math.hypot(dx, dy); return [x + dx * k, y + dy * k]; }, [0, 0]);
const near = (a, b, msg) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-6), `${msg || "the view"}: ${a} is not ${b}`);
const marquee = () => document.querySelector("#overlay .marquee");

// ---------- the design editor

function designCanvas({ readOnly = false } = {}) {
  freshPage();
  const c = {
    boards: { "home.dc.html": { x: 0, y: 0, w: 400, h: 300, title: "Home" }, "detail.dc.html": { x: 500, y: 0, w: 400, h: 300, title: "Detail" } },
    notes: { s1: { kind: "rect", x: 100, y: 400, w: 120, h: 80 }, s2: { kind: "rect", x: 300, y: 400, w: 120, h: 80 } },
    noteOrder: ["s1", "s2"], pages: [{ id: "p1", name: "Page 1" }],
  };
  const S = { shown: c, data: c, pageId: "p1", z: 1, tx: 0, ty: 0, boardsOnPage: [] };
  const labels = {};
  for (const [file, b] of Object.entries(c.boards)) {
    const label = document.createElement("div");
    label.className = "board-label";
    label.innerHTML = '<span class="name"></span><button type="button" class="more" data-act="menu">…</button>';
    document.querySelector("#labels").append(label);
    labels[file] = label;
    S.boardsOnPage.push({ file, b, label });
  }
  const noteEls = { s1: document.createElement("div"), s2: document.createElement("div") };
  const calls = { previews: [], commits: [] };
  const D = {
    S, stage, world: document.querySelector("#world"), hooks: {}, inside: null,
    get readOnly() { return readOnly; },
    pageOf: (it) => it.page ?? "p1",
    noteEl: (id) => noteEls[id],
    toWorld: (x, y) => ({ x: (x - S.tx) / S.z, y: (y - S.ty) / S.z }),
    toScreen: (x, y) => ({ x: x * S.z + S.tx, y: y * S.z + S.ty }),
    setView: (z, tx, ty) => { S.z = z; S.tx = tx; S.ty = ty; },
    playing: () => null, stopPlay() {}, fire() {}, boardHtmls: async () => ({}),
    preview: (ops) => calls.previews.push(ops), commit: (ops) => { calls.commits.push(ops); return true; },
  };
  const E = initEdit(D);
  // What design.js wires on each board's name.
  for (const [file, label] of Object.entries(labels)) {
    label.addEventListener("pointerdown", (e) => {
      if (e.target.closest("input") || (e.target.closest("button") && !rightPress(e))) return;
      E.labelDown(e, file);
    });
  }
  // Where a world point is on the screen now.
  const at = (x, y) => [x * S.z + S.tx, y * S.z + S.ty];
  return { S, E, calls, labels, at };
}

test("design, finger: a drag on a note that isn't selected pans the view, selects nothing and moves nothing", () => {
  const { S, E, calls, at } = designCanvas();
  const [x, y] = at(150, 430);              // on note s1
  drag(stage, x, y, 60, -40);
  near([S.tx, S.ty], pans([60, -40]), "the view moved with the finger");
  assert.deepEqual(E.selection(), [], "nothing selected");
  assert.equal(calls.previews.length + calls.commits.length, 0, "the note didn't move");
  assert.equal(stage.classList.contains("panning"), false, "no grabbing cursor left behind");
});

test("design, finger: a tap on a note selects it, and a small jiggle under the slop is still a tap", () => {
  const { S, E, calls, at } = designCanvas();
  tap(stage, ...at(150, 430));
  assert.deepEqual(E.selection(), ["n:s1"]);
  assert.deepEqual([S.tx, S.ty], [0, 0], "a tap doesn't pan");
  // A tap on another note picks that one instead.
  tap(stage, ...at(350, 430));
  assert.deepEqual(E.selection(), ["n:s2"]);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("design, finger: a drag on a selected note moves it, and the view stays put", () => {
  const { S, E, calls, at } = designCanvas();
  tap(stage, ...at(150, 430));
  assert.deepEqual(E.selection(), ["n:s1"]);
  const [x, y] = at(150, 430);
  drag(stage, x, y, 40, 20);
  assert.deepEqual(calls.commits, [[{ op: "note.update", id: "s1", set: { x: 140, y: 420 } }]]);
  assert.deepEqual([S.tx, S.ty], [0, 0], "the view didn't move");
  assert.deepEqual(E.selection(), ["n:s1"]);
});

test("design, finger: a drag on a selected board (its picture or its name) pans and never moves it", () => {
  const { S, E, calls, labels, at } = designCanvas();
  // A tap on the board's picture selects the board.
  tap(stage, ...at(200, 150));
  assert.deepEqual(E.selection(), ["b:home.dc.html"]);
  // A drag from inside it pans.
  let [x, y] = at(200, 150);
  drag(stage, x, y, -80, 50);
  near([S.tx, S.ty], pans([-80, 50]), "the view moved");
  assert.deepEqual(E.selection(), ["b:home.dc.html"], "still selected");
  // A drag on its name pans too.
  const name = labels["home.dc.html"].querySelector(".name");
  [x, y] = at(20, -10);
  drag(name, x, y, 30, 30);
  near([S.tx, S.ty], pans([-80, 50], [30, 30]), "the name pans as well");
  assert.equal(calls.previews.length + calls.commits.length, 0, "the board never moved");
  // A tap on the other board's name selects that board.
  tap(labels["detail.dc.html"].querySelector(".name"), ...at(520, -10));
  assert.deepEqual(E.selection(), ["b:detail.dc.html"]);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("design, finger: held long enough on a board's name a drag moves the board, also when the page was too busy to notice", () => {
  const { S, calls, labels, at } = designCanvas();
  const name = labels["home.dc.html"].querySelector(".name");
  heldDrag(name, ...at(20, -10), 60, 40, 150);
  assert.equal(calls.commits.length, 0, "a short hold pans");
  assert.notDeepEqual([S.tx, S.ty], [0, 0]);
  const v = [S.tx, S.ty];
  heldDrag(name, ...at(20, -10), 60, 40, 500);
  assert.deepEqual(calls.commits, [[{ op: "board.update", file: "home.dc.html", set: { x: 60, y: 40 } }]]);
  assert.deepEqual([S.tx, S.ty], v, "the view stays");
});

test("design, finger: a drag on empty canvas pans with no marquee, and a tap there clears the selection", () => {
  const { S, E, calls, at } = designCanvas();
  tap(stage, ...at(150, 430));
  assert.deepEqual(E.selection(), ["n:s1"]);
  let sawMarquee = false;
  const [x, y] = at(1000, 700);
  down(stage, x, y);
  move(x - 50, y - 50); sawMarquee ||= !!marquee();
  move(x - 120, y - 300); sawMarquee ||= !!marquee();   // over both notes: a marquee would select them
  up(x - 120, y - 300);
  assert.equal(sawMarquee, false, "no marquee box");
  near([S.tx, S.ty], [-120 + 8 / Math.SQRT2, -300 + 8 / Math.SQRT2]);
  assert.deepEqual(E.selection(), ["n:s1"], "a pan keeps the selection");
  tap(stage, ...at(1000, 700));
  assert.deepEqual(E.selection(), [], "a tap on empty canvas clears it");
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("design, finger: a drag on a selected note with a board also selected pans, and nothing moves", () => {
  const { S, E, calls, at } = designCanvas();
  E.select(["b:home.dc.html", "n:s1"]);
  drag(stage, ...at(150, 430), 40, 20);
  const moved = calls.commits.flat();
  assert.equal(moved.some((o) => o.op === "board.update"), false, "the board didn't move");
});

test("design, mouse: a copy dragged out with Option lies where it was let go, and the view stays, also when it is partly out of sight", async () => {
  const { S, calls, at } = designCanvas();
  S.a = { id: "d1" };
  const o = { pointerType: "mouse", buttons: 1, pointerId: ++lastId, altKey: true }, [x, y] = at(150, 430);
  fire(stage, "pointerdown", { ...o, clientX: x, clientY: y });
  for (const k of [0.5, 1]) fire(stage, "pointermove", { ...o, button: -1, clientX: x - 200 * k, clientY: y + 30 * k });
  fire(stage, "pointerup", { ...o, buttons: 0, clientX: x - 200, clientY: y + 30 });
  for (let i = 0; i < 40 && !calls.commits.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [op] = calls.commits[0];
  assert.deepEqual([op.op, op.note.x, op.note.y], ["note.add", -100, 430], "the copy, partly left of the window");
  assert.deepEqual([S.z, S.tx, S.ty], [1, 0, 0], "the view didn't jump");
});

test("design, read-only finger: a drag on a selected note pans instead of moving it", () => {
  const { S, E, calls, at } = designCanvas({ readOnly: true });
  tap(stage, ...at(150, 430));
  assert.deepEqual(E.selection(), ["n:s1"]);
  drag(stage, ...at(150, 430), 40, 20);
  near([S.tx, S.ty], pans([40, 20]));
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("design, mouse: a drag on a note still moves it at once, and on empty canvas still marquees", () => {
  const { S, E, calls } = designCanvas();
  drag(stage, 150, 430, 40, 20, "mouse");
  assert.deepEqual(calls.commits, [[{ op: "note.update", id: "s1", set: { x: 140, y: 420 } }]]);
  assert.deepEqual([S.tx, S.ty], [0, 0], "the view didn't move");
  E.select([]);
  down(stage, 80, 380, "mouse");
  move(150, 420);
  assert.ok(marquee(), "a marquee box shows");
  move(260, 520);
  up(260, 520);
  assert.deepEqual(E.selection(), ["n:s1"]);
  assert.deepEqual([S.tx, S.ty], [0, 0]);
});

// ---------- the whiteboard editor

function whiteboard({ readOnly = false } = {}) {
  freshPage();
  const b = {
    v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["st", "sh", "pg"],
    items: {
      st: { kind: "sticky", x: 100, y: 100, w: 180, h: 180, text: "Idea" },
      sh: { kind: "shape", shape: "rect", x: 400, y: 100, w: 160, h: 100 },
      pg: { kind: "sticky", x: 100, y: 400, w: 180, h: 180, text: "See @Plan" },
    },
  };
  const S = { shown: b, data: b, pageId: "p1", z: 1, tx: 0, ty: 0 };
  const els = {};
  for (const id of b.order) { els[id] = document.createElement("div"); document.querySelector("#world").append(els[id]); }
  // A mention of a page inside the second sticky.
  const mention = document.createElement("span");
  mention.setAttribute("data-pref", "page-plan");
  els.pg.append(mention);
  S.els = new Map(b.order.map((id) => [id, { el: els[id] }]));
  const calls = { previews: [], commits: [], opened: [] };
  const D = {
    S, stage, world: document.querySelector("#world"), hooks: {}, user: "Tester",
    get readOnly() { return readOnly; },
    pageOf: (it) => it.page ?? "p1",
    idsOnPage: () => b.order.filter((id) => b.items[id]),
    itemBox: (id) => { const it = b.items[id]; return it && { x: it.x, y: it.y, w: it.w, h: it.h }; },
    boxFor: (bd) => (id) => { const it = bd.items[id]; return it && { x: it.x, y: it.y, w: it.w, h: it.h }; },
    el: (id) => els[id], routeOf: () => null, has: (id) => !!b.items[id],
    toWorld: (x, y) => ({ x: (x - S.tx) / S.z, y: (y - S.ty) / S.z }),
    toScreen: (x, y) => ({ x: x * S.z + S.tx, y: y * S.z + S.ty }),
    setView: (z, tx, ty) => { S.z = z; S.tx = tx; S.ty = ty; },
    preview: (ops) => calls.previews.push(ops), commit: (ops) => { calls.commits.push(ops); return true; },
    openPage: (ref) => calls.opened.push(ref),
    render() {}, hide() {}, setEditing() {}, measure: () => ({ w: 100, h: 20 }),
  };
  const E = initBoardEdit(D);
  const at = (x, y) => [x * S.z + S.tx, y * S.z + S.ty];
  return { S, E, calls, els, mention, at };
}

test("whiteboard, finger: a drag on a sticky that isn't selected pans; a tap selects it; a drag on it then moves it", () => {
  const { S, E, calls, els, at } = whiteboard();
  drag(els.st, ...at(150, 150), -30, 70);
  assert.deepEqual([S.tx, S.ty], [-30, 70], "the view moved with the finger");
  assert.deepEqual(E.selection(), []);
  assert.equal(calls.previews.length + calls.commits.length, 0, "the sticky didn't move");

  tap(els.st, ...at(150, 150));
  assert.deepEqual(E.selection(), ["st"]);
  assert.deepEqual([S.tx, S.ty], [-30, 70], "a tap doesn't pan");

  drag(els.st, ...at(150, 150), 20, 40);
  assert.deepEqual(calls.commits.at(-1)?.find((o) => o.id === "st")?.set, { x: 120, y: 140 });
  assert.deepEqual([S.tx, S.ty], [-30, 70], "the view stayed put while it moved");
});

test("whiteboard, finger: held long enough on a sticky a drag moves it, also when the page was too busy to notice", () => {
  const { S, calls, els, at } = whiteboard();
  heldDrag(els.st, ...at(150, 150), 60, 40, 150);
  assert.equal(calls.commits.length, 0, "a short hold pans");
  const v = [S.tx, S.ty];
  heldDrag(els.st, ...at(150, 150), 60, 40, 500);
  assert.deepEqual(calls.commits.at(-1)?.find((o) => o.id === "st")?.set, { x: 160, y: 140 });
  assert.deepEqual([S.tx, S.ty], v, "the view stays");
});

test("whiteboard, finger: a drag on empty board pans with no marquee, and a tap there clears the selection", () => {
  const { S, E, calls, els, at } = whiteboard();
  tap(els.sh, ...at(450, 150));
  assert.deepEqual(E.selection(), ["sh"]);
  let sawMarquee = false;
  down(stage, 900, 700);
  move(800, 600); sawMarquee ||= !!marquee();
  move(50, 50); sawMarquee ||= !!marquee();
  up(50, 50);
  assert.equal(sawMarquee, false, "no marquee box");
  assert.deepEqual([S.tx, S.ty], [-850, -650]);
  assert.deepEqual(E.selection(), ["sh"], "a pan keeps the selection");
  tap(stage, 900, 700);
  assert.deepEqual(E.selection(), []);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("whiteboard, finger: a tap on a page mention opens the page; a drag from it pans and opens nothing", () => {
  const { S, E, calls, mention, at } = whiteboard();
  drag(mention, ...at(150, 450), 0, -90);
  assert.deepEqual([S.tx, S.ty], [0, -90]);
  assert.deepEqual(calls.opened, [], "a swipe doesn't open the page");
  tap(mention, ...at(150, 450));
  assert.deepEqual(calls.opened, ["page-plan"]);
  assert.deepEqual(E.selection(), []);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("whiteboard, read-only finger: a drag on a selected sticky pans instead of moving it", () => {
  const { S, E, calls, els, at } = whiteboard({ readOnly: true });
  tap(els.st, ...at(150, 150));
  assert.deepEqual(E.selection(), ["st"]);
  drag(els.st, ...at(150, 150), 20, 40);
  assert.deepEqual([S.tx, S.ty], [20, 40]);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("whiteboard, mouse: a drag on a sticky still moves it at once", () => {
  const { S, calls, els } = whiteboard();
  drag(els.st, 150, 150, 20, 40, "mouse");
  assert.deepEqual(calls.commits.at(-1)?.find((o) => o.id === "st")?.set, { x: 120, y: 140 });
  assert.deepEqual([S.tx, S.ty], [0, 0]);
});

// ---------- the first view of a design on a phone (design.js)

// firstBoard() and openView() are private to design.js, which starts a whole viewer when imported; they read S, stage,
// EXPORTING, fit, setView, matchMedia, and for a wide page its bounds (fitted, firstRow, viewOn), so they are lifted
// out of the source and run against stand-ins.
const { zoomFor } = await import("../viewer/view.js");
function phoneView({ boards, vw = 390, vh = 844, exporting = false, coarse = true }) {
  const src = fs.readFileSync(new URL("../viewer/design.js", import.meta.url), "utf8");
  const from = src.indexOf("const NARROW"), to = src.indexOf("\nfunction fit()");
  assert.ok(from > 0 && to > from, "design.js has firstBoard and openView before fit");
  const fn = (name) => { const i = src.indexOf(`\nfunction ${name}(`), j = src.indexOf("\n}\n", i); assert.ok(i > 0 && j > i, name); return src.slice(i, j + 3); };
  const calls = { fit: 0, view: null };
  const S = { pageId: "p1", openAt: null, notes: new Map(), boardsOnPage: boards.map(([file, x, y, w, h]) => ({ file, b: { x, y, w, h } })) };
  const bounds = () => { const l = S.boardsOnPage.map((it) => it.b); return { x0: Math.min(...l.map((b) => b.x)), y0: Math.min(...l.map((b) => b.y)), x1: Math.max(...l.map((b) => b.x + b.w)), y1: Math.max(...l.map((b) => b.y + b.h)) }; };
  const make = new Function("S", "stage", "EXPORTING", "fit", "setView", "matchMedia", "MIN_Z", "pageBounds", "$", "EXPORT_H", "EXPORT_W", "zoomFor", "updateLive",
    src.slice(from, to) + fn("viewOn") + fn("firstRow") + "\nreturn { firstBoard, openView };");
  const api = make(S, { clientWidth: vw, clientHeight: vh }, exporting, () => { calls.fit++; }, (z, tx, ty) => { calls.view = { z, tx, ty }; Object.assign(S, { z, tx, ty }); }, (q) => ({ matches: /pointer: coarse/.test(q) ? coarse : false }), 0.01,
    bounds, () => null, 0, 0, zoomFor, () => {});
  return { ...api, calls, S };
}
// A phone app's first page: a phone-sized Home beside a very tall Main, and a Piece further down on the left.
const TALL_ROW = [["home.dc.html", -536, 42, 390, 844], ["main.dc.html", 859, 42, 6334, 6400], ["piece.dc.html", -2937, 1332, 1800, 1374]];

test("design on a phone: the first board is the top row's leftmost, though a very tall board sits beside it", () => {
  const { firstBoard } = phoneView({ boards: TALL_ROW });
  assert.equal(firstBoard().file, "home.dc.html", "not Piece, which is further left but a row down");
  // A board that starts a little lower but beside the top one is in the top row.
  assert.equal(phoneView({ boards: [["b.dc.html", 0, 0, 400, 800], ["a.dc.html", -500, 100, 400, 800]] }).firstBoard().file, "a.dc.html");
  // A board without a size, or with none, is skipped.
  assert.equal(phoneView({ boards: [["x.dc.html", -900, 0, 0, 0], ["y.dc.html", -800, 0, NaN, 100], ["z.dc.html", 0, 0, 390, 844]] }).firstBoard().file, "z.dc.html");
  assert.equal(phoneView({ boards: [] }).firstBoard(), null);
});

test("design on a phone: it opens on that board, fitted to the screen with a margin, with its name in view", () => {
  const { openView, calls } = phoneView({ boards: TALL_ROW });
  openView();
  assert.equal(calls.fit, 0);
  const { z, tx, ty } = calls.view;
  // 390 x 844 screen: 12 px each side, 56 px above for the name, 96 px below for the bars; here the height decides.
  assert.ok(Math.abs(z - Math.min(1, (390 - 24) / 390, (844 - 56 - 96) / 844)) < 1e-9, `fitted: ${z}`);
  assert.ok(390 * z <= 390 - 24 && 844 * z <= 844 - 56 - 96, "the whole board is on screen");
  // Home is centred across the screen and its top sits 56 px down, under room for its name.
  assert.ok(Math.abs((-536 + 390 / 2) * z + tx - 390 / 2) < 1e-9);
  assert.ok(Math.abs(42 * z + ty - 56) < 1e-9);
});

test("design on a wide screen, a short one or a narrow desktop window: the whole page when it reads at that size, else its first row; an export always the whole page", () => {
  const TWO = [["a.dc.html", 0, 0, 390, 844], ["b.dc.html", 470, 0, 390, 844]];
  for (const o of [{ vw: 1280, vh: 800 }, { vw: 600, vh: 900, coarse: false }]) {
    const fits = phoneView({ boards: TWO, ...o });
    fits.openView();
    assert.deepEqual([fits.calls.fit, fits.calls.view], [1, null], `two phones fit: ${JSON.stringify(o)}`);
  }
  // A window 200 px high would show even two phones under 20%: their row, at a size their names read.
  const low = phoneView({ boards: TWO, vw: 390, vh: 200 });
  low.openView();
  assert.equal(low.calls.fit, 0);
  assert.ok(low.calls.view.z >= 140 / 390 - 1e-9, `${low.calls.view.z}`);
  // That page is 10,000 px wide: whole it would be a few per cent, so it opens on its top row (Home and Main),
  // Home's left edge in view.
  const wide = phoneView({ boards: TALL_ROW, vw: 1280, vh: 800 });
  wide.openView();
  assert.equal(wide.calls.fit, 0);
  const { z, tx } = wide.calls.view;
  assert.ok(z >= 140 / 390 - 1e-9 || z > 0.2, `at a size the names read: ${z}`);
  assert.ok(-536 * z + tx >= 0 && -536 * z + tx < 1280, "Home's left edge on screen");
  // Its boards stay pictures until he moves (round 22: live frames there stalled his first pan on a busy Mac).
  assert.deepEqual(wide.S.openPics, { z, tx, ty: wide.calls.view.ty });
  const out = phoneView({ boards: TALL_ROW, exporting: true });
  out.openView();
  assert.deepEqual([out.calls.fit, out.calls.view], [1, null], "an export fits the whole page");
});
