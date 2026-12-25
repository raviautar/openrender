// Panning with the right mouse button (0.11.1), on a design and on a whiteboard: a right-drag pans by the pointer's
// movement, a right-click that doesn't move still opens the menu, a right-drag opens none (whether the browser sends
// contextmenu on the press, as macOS and Linux do, or after the release, as Windows does), and a left-drag still
// selects, moves and draws a marquee.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

// The editors run on a fake DOM: document, window and the few globals they read.
const { document } = makeWindow();
Object.assign(globalThis, {
  document,
  window: { addEventListener() {}, removeEventListener() {} },
  innerWidth: 1200, innerHeight: 800,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
});
// A new page for each editor, as artifact.html has it.
let stage = null;
function freshPage() {
  document.body.innerHTML = '<main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main>'
    + '<div id="toolbar"></div><div id="focus" hidden></div>';
  stage = document.querySelector("#stage");
  stage.setPointerCapture = () => {};
  stage.releasePointerCapture = () => {};
}
freshPage();

// A Mac, where a Ctrl+click is a right-click (whatever machine the tests run on).
Object.defineProperty(globalThis, "navigator", { value: { platform: "MacIntel", userAgent: "" }, configurable: true, writable: true });
const { panGesture, rightPress, RIGHT_SLOP } = await import("../viewer/pan.js");
const { initEdit } = await import("../viewer/edit.js");
const { initBoardEdit } = await import("../viewer/wb-edit.js");

// A pointer or mouse event, bubbling from target.
let lastId = 0;
function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 0, clientX: 0, clientY: 0, pointerId: 1, shiftKey: false, altKey: false,
    metaKey: false, ctrlKey: false, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
const down = (t, x, y, button = 0) => fire(t, "pointerdown", { button, buttons: button === 2 ? 2 : 1, clientX: x, clientY: y, pointerId: ++lastId });
const move = (x, y, button = 0) => fire(stage, "pointermove", { button: -1, buttons: button === 2 ? 2 : 1, clientX: x, clientY: y, pointerId: lastId });
const up = (x, y, button = 0) => fire(stage, "pointerup", { button, clientX: x, clientY: y, pointerId: lastId });
const ctrlDown = (t, x, y) => fire(t, "pointerdown", { button: 0, buttons: 1, ctrlKey: true, clientX: x, clientY: y, pointerId: ++lastId });
const ctx = (t, x, y) => fire(t, "contextmenu", { button: 2, clientX: x, clientY: y });
const menus = () => document.querySelectorAll(".menu");
const closeMenus = () => { for (const m of menus()) m.remove(); };

// ---------- the gesture on its own

function gesture(now = () => 0) {
  const el = document.createElement("div");
  const view = { tx: 10, ty: 20 }, views = [], opened = [];
  const g = panGesture({ stage: el, view: () => ({ ...view }), setView: (tx, ty) => views.push([tx, ty]), openMenu: (e, ...a) => opened.push([e, ...a]), now });
  return { el, g, views, opened };
}
const ev = (button, x, y) => ({ button, clientX: x, clientY: y });

test("pan gesture: a right-drag pans by the pointer's movement, with the grabbing cursor, and opens no menu", () => {
  // macOS and Linux: contextmenu right after the press.
  const { el, g, views, opened } = gesture();
  const a = g.act(ev(2, 100, 100));
  assert.equal(a.right, true);
  g.menu(ev(2, 100, 100), { board: "a" });
  a.move(ev(-1, 102, 101));
  assert.deepEqual(views, [], "under the slop it doesn't pan yet");
  assert.equal(el.classList.contains("panning"), false);
  a.move(ev(-1, 160, 70));
  assert.deepEqual(views, [[70, -10]]);
  assert.equal(el.classList.contains("panning"), true);
  a.up();
  assert.equal(el.classList.contains("panning"), false);
  assert.deepEqual(opened, [], "the menu held on the press is dropped");

  // Windows: contextmenu after the release.
  const w = gesture();
  const b = w.g.act(ev(2, 0, 0));
  b.move(ev(-1, -40, 25));
  b.up();
  w.g.menu(ev(2, -40, 25));
  assert.deepEqual(w.views, [[-30, 45]]);
  assert.deepEqual(w.opened, [], "the menu after the release is dropped");
  // The next right-click opens its menu again.
  w.g.menu(ev(2, 5, 5));
  assert.equal(w.opened.length, 1);
});

test("pan gesture: a right-click that doesn't move opens the menu where it was pressed, in either order", () => {
  const mac = gesture();
  const a = mac.g.act(ev(2, 300, 200));
  const press = ev(2, 300, 200);
  mac.g.menu(press, { board: "a.dc.html" });
  assert.deepEqual(mac.opened, [], "held while the button is down");
  a.move(ev(-1, 300 + RIGHT_SLOP - 1, 200));
  a.up();
  assert.deepEqual(mac.views, []);
  assert.equal(mac.opened.length, 1);
  assert.equal(mac.opened[0][0], press);
  assert.deepEqual(mac.opened[0][1], { board: "a.dc.html" });

  const win = gesture();
  const b = win.g.act(ev(2, 300, 200));
  b.up();
  assert.deepEqual(win.opened, []);
  win.g.menu(ev(2, 300, 200));
  assert.equal(win.opened.length, 1);
});

test("pan gesture: a late contextmenu long after a right-drag opens; a cancelled press opens nothing; middle pans at once", () => {
  let t = 0;
  const { g, views, opened, el } = gesture(() => t);
  const a = g.act(ev(2, 0, 0));
  a.move(ev(-1, 50, 0));
  a.up();
  t = 5000;
  g.menu(ev(2, 1, 1));
  assert.equal(opened.length, 1, "a right-click long after the drag is a new one");

  const c = g.act(ev(2, 0, 0));
  g.menu(ev(2, 0, 0));
  c.cancel();
  assert.equal(opened.length, 1);

  const m = g.act(ev(1, 0, 0));
  assert.equal(m.right, false);
  assert.equal(el.classList.contains("panning"), true, "the middle button grabs at once");
  m.move(ev(-1, 1, 2));
  assert.deepEqual(views.at(-1), [11, 22], "and pans by a pixel");
  m.up();
  assert.equal(el.classList.contains("panning"), false);
});

// ---------- the design editor

function designCanvas({ readOnly = false } = {}) {
  freshPage();
  const c = {
    boards: { "home.dc.html": { x: 0, y: 0, w: 400, h: 300, title: "Home" }, "detail.dc.html": { x: 500, y: 0, w: 400, h: 300, title: "Detail" } },
    notes: { s1: { kind: "rect", x: 100, y: 400, w: 120, h: 80 } },
    noteOrder: ["s1"], pages: [{ id: "p1", name: "Page 1" }],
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
  const noteEls = { s1: document.createElement("div") };
  const calls = { views: [], previews: [], commits: [] };
  const D = {
    S, stage, world: document.querySelector("#world"), hooks: {}, inside: null,
    get readOnly() { return readOnly; },
    pageOf: (it) => it.page ?? "p1",
    noteEl: (id) => noteEls[id],
    toWorld: (x, y) => ({ x: (x - S.tx) / S.z, y: (y - S.ty) / S.z }),
    toScreen: (x, y) => ({ x: x * S.z + S.tx, y: y * S.z + S.ty }),
    setView: (z, tx, ty) => { S.z = z; S.tx = tx; S.ty = ty; calls.views.push([tx, ty]); },
    playing: () => null, stopPlay() {}, fire() {},
    preview: (ops) => calls.previews.push(ops), commit: (ops) => { calls.commits.push(ops); return true; },
  };
  const E = initEdit(D);
  // What design.js wires on each board's name.
  for (const [file, label] of Object.entries(labels)) {
    label.addEventListener("pointerdown", (e) => {
      if (e.target.closest("input") || (e.target.closest("button") && !rightPress(e))) return;
      E.labelDown(e, file);
    });
    label.addEventListener("contextmenu", (e) => { e.preventDefault(); E.contextMenu(e, { board: file }); });
  }
  return { S, D, E, calls, labels, noteEls };
}

test("design: a right-drag pans from empty canvas, a board, its name and a note, and opens no menu", () => {
  const { S, E, calls, labels } = designCanvas();
  const starts = [
    ["empty canvas", stage, 1000, 600],
    ["inside a board", stage, 200, 150],
    ["a note", stage, 150, 430],
    ["a board's name", labels["detail.dc.html"].querySelector(".name"), 520, -10],
    ["a board name's menu button", labels["home.dc.html"].querySelector("button"), 380, -10],
  ];
  for (const [what, target, x, y] of starts) {
    // Each start once with contextmenu on the press (macOS) and once after the release (Windows).
    for (const late of [false, true]) {
      closeMenus();
      const tx = S.tx, ty = S.ty;
      const sel = E.selection();
      down(target, x, y, 2);
      if (!late) ctx(target, x, y);
      move(x + 30, y + 10, 2);
      assert.equal(stage.classList.contains("panning"), true, `${what}: grabbing while it pans`);
      move(x + 80, y - 40, 2);
      up(x + 80, y - 40, 2);
      if (late) ctx(target, x + 80, y - 40);
      assert.deepEqual([S.tx - tx, S.ty - ty], [80, -40], `${what}: pans by the pointer's movement`);
      assert.equal(stage.classList.contains("panning"), false);
      assert.equal(menus().length, 0, `${what}: no menu after a right-drag (${late ? "late" : "early"} contextmenu)`);
      assert.deepEqual(E.selection(), sel, `${what}: the selection is untouched`);
    }
  }
  assert.equal(calls.previews.length + calls.commits.length, 0, "nothing moved");
});

test("design: a still right-click opens the menu at the press, on a board, a board's name and the canvas", () => {
  const { S, E, labels } = designCanvas();
  S.tx = 0; S.ty = 0;
  for (const late of [false, true]) {
    // On a board's inside: the board's menu, the board selected.
    closeMenus();
    down(stage, 520, 100, 2);
    if (!late) ctx(stage, 520, 100);
    move(522, 101, 2);
    up(522, 101, 2);
    if (late) ctx(stage, 522, 101);
    assert.equal(menus().length, 1, `a menu opens (${late ? "late" : "early"} contextmenu)`);
    const m = menus()[0];
    assert.equal(m.style.left, late ? "522px" : "520px", "where the contextmenu was");
    assert.match(m.textContent, /Rename/);
    assert.deepEqual(E.selection(), ["b:detail.dc.html"]);

    // On a board's name.
    closeMenus();
    const name = labels["home.dc.html"].querySelector(".name");
    down(name, 20, -10, 2);
    if (!late) ctx(name, 20, -10);
    up(20, -10, 2);
    if (late) ctx(name, 20, -10);
    assert.equal(menus().length, 1);
    assert.deepEqual(E.selection(), ["b:home.dc.html"]);

    // On empty canvas: the canvas menu, the selection cleared.
    closeMenus();
    down(stage, 1100, 700, 2);
    if (!late) ctx(stage, 1100, 700);
    up(1100, 700, 2);
    if (late) ctx(stage, 1100, 700);
    assert.equal(menus().length, 1);
    assert.match(menus()[0].textContent, /Select all/);
    assert.deepEqual(E.selection(), []);
  }
  assert.equal(stage.classList.contains("panning"), false);
  closeMenus();
});

test("design: a left-drag still marquees and moves, and doesn't pan", () => {
  const { S, E, calls } = designCanvas();
  const tx = S.tx, ty = S.ty;
  closeMenus();
  // A marquee from empty canvas over the note.
  down(stage, 80, 380);
  move(150, 420);
  assert.ok(document.querySelector("#overlay .marquee"), "a marquee box shows");
  move(260, 520);
  up(260, 520);
  assert.deepEqual(E.selection(), ["n:s1"]);
  assert.equal(document.querySelector("#overlay .marquee"), null);
  // A drag on the note moves it.
  down(stage, 150, 430);
  move(190, 450);
  up(190, 450);
  assert.deepEqual(calls.commits.at(-1), [{ op: "note.update", id: "s1", set: { x: 140, y: 420 } }]);
  assert.deepEqual([S.tx, S.ty], [tx, ty], "the view didn't move");
  assert.equal(stage.classList.contains("panning"), false);
  assert.equal(menus().length, 0);
});

test("design, read-only: a right-drag pans and a still right-click opens the menu", () => {
  const { S, calls } = designCanvas({ readOnly: true });
  const tx = S.tx;
  closeMenus();
  down(stage, 1000, 600, 2);
  ctx(stage, 1000, 600);
  move(1050, 600, 2);
  up(1050, 600, 2);
  assert.equal(S.tx - tx, 50);
  assert.equal(menus().length, 0);
  down(stage, 1000, 600, 2);
  ctx(stage, 1000, 600);
  up(1000, 600, 2);
  assert.equal(menus().length, 1);
  assert.equal(calls.commits.length, 0);
  closeMenus();
});

// ---------- the whiteboard editor

function whiteboard({ readOnly = false } = {}) {
  freshPage();
  const b = {
    v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["st", "sh"],
    items: { st: { kind: "sticky", x: 100, y: 100, w: 180, h: 180, text: "Idea" }, sh: { kind: "shape", shape: "rect", x: 400, y: 100, w: 160, h: 100 } },
  };
  const S = { shown: b, data: b, pageId: "p1", z: 1, tx: 0, ty: 0 };
  const els = {};
  for (const id of b.order) { els[id] = document.createElement("div"); document.querySelector("#world").append(els[id]); }
  S.els = new Map(b.order.map((id) => [id, { el: els[id] }]));
  const calls = { previews: [], commits: [] };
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
    render() {}, hide() {}, setEditing() {}, measure: () => ({ w: 100, h: 20 }),
  };
  const E = initBoardEdit(D);
  return { S, E, calls, els };
}

test("whiteboard: a right-drag pans from empty board, a sticky and a shape, and opens no menu", () => {
  const { S, E, calls, els } = whiteboard();
  for (const [what, target, x, y] of [["empty board", stage, 900, 600], ["a sticky", els.st, 150, 150], ["a shape", els.sh, 450, 150]]) {
    for (const late of [false, true]) {
      closeMenus();
      const tx = S.tx, ty = S.ty;
      down(target, x, y, 2);
      if (!late) ctx(target, x, y);
      move(x - 20, y + 60, 2);
      assert.equal(stage.classList.contains("panning"), true, `${what}: grabbing while it pans`);
      up(x - 20, y + 60, 2);
      if (late) ctx(target, x - 20, y + 60);
      assert.deepEqual([S.tx - tx, S.ty - ty], [-20, 60], `${what}: pans by the pointer's movement`);
      assert.equal(stage.classList.contains("panning"), false);
      assert.equal(menus().length, 0, `${what}: no menu after a right-drag (${late ? "late" : "early"} contextmenu)`);
    }
  }
  assert.deepEqual(E.selection(), []);
  assert.equal(calls.previews.length + calls.commits.length, 0);
});

test("whiteboard: a still right-click opens the item's menu, and a left-drag still marquees and moves", () => {
  const { S, E, calls, els } = whiteboard();
  for (const late of [false, true]) {
    closeMenus();
    E.select([]);
    // On the sticky.
    const x = 150 + S.tx, y = 150 + S.ty;
    down(els.st, x, y, 2);
    if (!late) ctx(els.st, x, y);
    move(x + 2, y + 1, 2);
    up(x + 2, y + 1, 2);
    if (late) ctx(els.st, x + 2, y + 1);
    assert.equal(menus().length, 1, `a menu opens (${late ? "late" : "early"} contextmenu)`);
    assert.match(menus()[0].textContent, /Delete/);
    assert.deepEqual(E.selection(), ["st"]);
  }
  closeMenus();
  E.select([]);
  const tx = S.tx, ty = S.ty;
  // A marquee over the shape.
  down(stage, 380, 80);
  move(420, 120);
  assert.ok(document.querySelector("#overlay .marquee"), "a marquee box shows");
  move(600, 260);
  up(600, 260);
  assert.deepEqual(E.selection(), ["sh"]);
  // A drag on the sticky moves it.
  down(els.st, 150, 150);
  move(170, 190);
  up(170, 190);
  assert.deepEqual(calls.commits.at(-1)?.find((o) => o.id === "st")?.set, { x: 120, y: 140 });
  assert.deepEqual([S.tx, S.ty], [tx, ty], "the view didn't move");
  assert.equal(menus().length, 0);
});

test("whiteboard, read-only: a right-drag pans and a still right-click opens the menu", () => {
  const { S } = whiteboard({ readOnly: true });
  closeMenus();
  down(stage, 900, 600, 2);
  ctx(stage, 900, 600);
  move(900, 640, 2);
  up(900, 640, 2);
  assert.equal(S.ty, 40);
  assert.equal(menus().length, 0);
  down(stage, 900, 600, 2);
  up(900, 600, 2);
  ctx(stage, 900, 600);
  assert.equal(menus().length, 1);
  closeMenus();
});

// ---------- what Ravi hit: a right-drag that didn't pan on a Mac (c1 of the Phoenix run)

test("pan gesture: on a Mac a Ctrl+press is a right press; elsewhere it is a left one", () => {
  assert.equal(rightPress({ button: 0, ctrlKey: true }, true), true);
  assert.equal(rightPress({ button: 0, ctrlKey: true }, false), false);
  assert.equal(rightPress({ button: 0, ctrlKey: false }, true), false);
  assert.equal(rightPress({ button: 2 }, false), true);
  const { g, views, opened } = gesture();
  const a = g.act({ button: 0, ctrlKey: true, clientX: 0, clientY: 0 });
  assert.equal(a.right, true);
  g.menu(ev(0, 0, 0));
  a.move(ev(-1, 40, 30));
  a.up();
  assert.deepEqual(views, [[50, 50]]);
  assert.deepEqual(opened, [], "no menu after a Ctrl+drag");
});

test("pan gesture: a right press that scrolls (two fingers on a trackpad) opens no menu, and a drag after goes on from there", () => {
  const view = { tx: 0, ty: 0 }, opened = [];
  let t = 0;
  const g = panGesture({ stage: document.createElement("div"), view: () => ({ ...view }), setView: (tx, ty) => { view.tx = tx; view.ty = ty; }, openMenu: (...a) => opened.push(a), now: () => t });
  const a = g.act(ev(2, 100, 100));
  g.menu(ev(2, 100, 100));
  view.ty -= 120;               // the wheel pans the design
  g.scrolled();
  a.up();
  assert.deepEqual(opened, [], "the menu held on the press is dropped");
  assert.deepEqual(view, { tx: 0, ty: -120 });

  const b = g.act(ev(2, 100, 100));
  b.move(ev(-1, 110, 100));
  view.ty -= 50;
  g.scrolled();
  b.move(ev(-1, 130, 100));
  b.up();
  assert.deepEqual(view, { tx: 30, ty: -170 }, "the scroll is kept and the drag adds to it");
  g.scrolled();                 // no press: nothing
  t = 5000;
  g.menu(ev(2, 5, 5));
  assert.equal(opened.length, 1, "a later right-click opens its menu");
});

test("design, Mac: a Ctrl+drag pans from the canvas, a board and its name, and opens no menu; a still Ctrl+click opens it", () => {
  const { S, E, calls, labels } = designCanvas();
  for (const [what, target, x, y] of [["empty canvas", stage, 1000, 600], ["inside a board", stage, 200, 150], ["a board's name", labels["detail.dc.html"].querySelector(".name"), 520, -10]]) {
    closeMenus();
    const tx = S.tx, ty = S.ty, sel = E.selection();
    ctrlDown(target, x, y);
    ctx(target, x, y);          // macOS sends contextmenu on a Ctrl+press
    move(x + 50, y + 20);
    up(x + 50, y + 20);
    assert.deepEqual([S.tx - tx, S.ty - ty], [50, 20], `${what}: pans`);
    assert.equal(menus().length, 0, `${what}: no menu`);
    assert.deepEqual(E.selection(), sel, `${what}: no marquee, nothing selected`);
    assert.equal(document.querySelector("#overlay .marquee"), null);
  }
  closeMenus();
  S.tx = 0; S.ty = 0;
  ctrlDown(stage, 520, 100);
  ctx(stage, 520, 100);
  up(520, 100);
  assert.equal(menus().length, 1, "a still Ctrl+click opens the menu");
  assert.deepEqual(E.selection(), ["b:detail.dc.html"]);
  assert.equal(calls.previews.length + calls.commits.length, 0, "nothing moved");
  closeMenus();
});

test("design: a right press inside a board that takes the pointer (edited or played) pans through the board, or opens its menu", () => {
  const { S, E } = designCanvas();
  closeMenus();
  const tx = S.tx, ty = S.ty;
  // What design.js passes on from the board's shim, in this page's coordinates.
  E.framePointer("down", 200, 150, "home.dc.html");
  E.framePointer("menu", 200, 150, "home.dc.html");
  E.framePointer("move", 202, 151, "home.dc.html");
  assert.deepEqual([S.tx, S.ty], [tx, ty], "under the slop");
  E.framePointer("move", 260, 100, "home.dc.html");
  assert.equal(stage.classList.contains("panning"), true);
  E.framePointer("move", 300, 90, "home.dc.html");
  E.framePointer("up", 300, 90, "home.dc.html");
  assert.deepEqual([S.tx - tx, S.ty - ty], [100, -60]);
  assert.equal(stage.classList.contains("panning"), false);
  assert.equal(menus().length, 0, "no menu after the drag");

  // A press from another board doesn't steer this one; a still right-click opens the board's menu.
  E.framePointer("down", 200, 150, "home.dc.html");
  E.framePointer("move", 400, 400, "detail.dc.html");
  E.framePointer("up", 200, 150, "home.dc.html");
  assert.deepEqual([S.tx - tx, S.ty - ty], [100, -60]);
  assert.equal(menus().length, 0);
  E.framePointer("menu", 200, 150, "home.dc.html");
  assert.equal(menus().length, 1, "the late contextmenu of a still click opens");
  assert.deepEqual(E.selection(), ["b:home.dc.html"]);
  closeMenus();
});

test("design: a right press that scrolls the design (two fingers on a trackpad) opens no menu", () => {
  const { E } = designCanvas();
  closeMenus();
  down(stage, 1000, 600, 2);
  ctx(stage, 1000, 600);
  E.scrolled();                 // what design.js's wheel handler calls
  up(1000, 600, 2);
  assert.equal(menus().length, 0);
});

test("whiteboard: a right press that scrolls opens no menu", async () => {
  // The whiteboard editor exposes the same hook for its wheel handler.
  const src = (await import("node:fs")).readFileSync(new URL("../viewer/whiteboard.js", import.meta.url), "utf8");
  assert.match(src, /E\?\.scrolled\?\.\(\)/);
  const wsrc = (await import("node:fs")).readFileSync(new URL("../viewer/wb-edit.js", import.meta.url), "utf8");
  assert.match(wsrc, /scrolled\(\) \{ panner\.scrolled\(\); viewMoved\(\); \}/);
});

test("design: a still right-click on a board's name opens the board's menu, though the browser sends contextmenu to the canvas", () => {
  // The press captures the pointer, so Chrome retargets the contextmenu to the stage (seen in Chrome, c1).
  const { S, E, labels } = designCanvas();
  S.tx = 0; S.ty = 0;
  closeMenus();
  const name = labels["detail.dc.html"].querySelector(".name");
  down(name, 520, -10, 2);
  ctx(stage, 520, -10);
  up(520, -10, 2);
  assert.equal(menus().length, 1);
  assert.match(menus()[0].textContent, /Rename/, "the board's menu, not the canvas's");
  assert.deepEqual(E.selection(), ["b:detail.dc.html"]);
  closeMenus();
});

// A finger on a phone (edit.js selectDown and touchPan).
const tDown = (x, y) => fire(stage, "pointerdown", { pointerType: "touch", button: 0, buttons: 1, clientX: x, clientY: y, pointerId: ++lastId });
const tMove = (x, y) => fire(stage, "pointermove", { pointerType: "touch", button: -1, buttons: 1, clientX: x, clientY: y, pointerId: lastId });
const tUp = (x, y) => fire(stage, "pointerup", { pointerType: "touch", button: 0, clientX: x, clientY: y, pointerId: lastId });

// A finger's pan starts where it had gone 8 px, so the view moves by the rest and doesn't jump there.
const pans = (...ways) => ways.reduce(([x, y], [dx, dy]) => { const k = 1 - 8 / Math.hypot(dx, dy); return [x + dx * k, y + dy * k]; }, [0, 0]);
const near = (a, b, msg) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-6), `${msg || "the view"}: ${a} is not ${b}`);
test("design, touch: a drag pans (even from a board), a still tap selects, a tap on empty canvas clears", () => {
  const { S, E, calls } = designCanvas();
  tDown(200, 150); tMove(203, 152);
  assert.deepEqual([S.tx, S.ty], [0, 0], "under the slop: nothing yet");
  tMove(260, 190); assert.equal(stage.classList.contains("panning"), true);
  tUp(260, 190);
  near([S.tx, S.ty], pans([60, 40]));
  S.tx = 60; S.ty = 40;
  assert.equal(stage.classList.contains("panning"), false);
  assert.deepEqual(E.selection(), []);
  assert.equal(calls.previews.length + calls.commits.length, 0);
  tDown(460, 190); tUp(462, 191);
  assert.deepEqual(E.selection(), ["b:home.dc.html"]);
  assert.equal(stage.classList.contains("panning"), false, "a tap leaves no grab");
  tDown(1100, 700); tUp(1100, 700);
  assert.deepEqual(E.selection(), []);
});

test("design, touch: a drag from a selected note moves it, from a selected board pans; a second finger ends a pan", () => {
  const { S, E, calls } = designCanvas();
  tDown(150, 430); tUp(150, 430); assert.deepEqual(E.selection(), ["n:s1"]);
  tDown(150, 430); tMove(190, 450); tUp(190, 450);
  assert.equal(calls.commits.length, 1); assert.deepEqual([S.tx, S.ty], [0, 0]);
  tDown(200, 150); tUp(200, 150); assert.deepEqual(E.selection(), ["b:home.dc.html"]);
  tDown(200, 150); tMove(260, 190); tUp(260, 190);
  assert.equal(calls.commits.length, 1, "the board didn't move");
  near([S.tx, S.ty], pans([60, 40]), "the design panned");
  tDown(1000, 600); tMove(1030, 600);
  fire(stage, "pointercancel", { pointerType: "touch", pointerId: lastId });
  assert.equal(stage.classList.contains("panning"), false);
  tDown(1100, 700); tUp(1100, 700);
  assert.deepEqual(E.selection(), [], "the pan was let go");
});

test("design, touch: read-only, a drag from what is selected still pans", () => {
  const { S, E, calls } = designCanvas({ readOnly: true });
  tDown(150, 430); tUp(150, 430); assert.deepEqual(E.selection(), ["n:s1"]);
  tDown(150, 430); tMove(210, 470); tUp(210, 470);
  near([S.tx, S.ty], pans([60, 40])); assert.equal(calls.commits.length, 0);
});

test("design: Option held when a drag lets go leaves the original and puts a copy there", async () => {
  const { S, D, calls } = designCanvas();
  S.a = { id: "art" };
  D.boardHtmls = async () => ({});
  closeMenus();
  down(stage, 150, 430);
  fire(stage, "pointermove", { buttons: 1, clientX: 190, clientY: 450, pointerId: lastId, altKey: true });
  fire(stage, "pointerup", { clientX: 190, clientY: 450, pointerId: lastId, altKey: true });
  await new Promise((r) => setTimeout(r, 20));
  const last = calls.commits.at(-1);
  assert.equal(last.length, 1);
  assert.equal(last[0].op, "note.add", "a copy, not a move");
  assert.notEqual(last[0].id, "s1");
  assert.deepEqual([last[0].note.x, last[0].note.y], [140, 420]);
  assert.ok(!calls.commits.some((ops) => ops.some((o) => o.op === "note.update" && o.id === "s1")), "the original stays");
});

test("design keys: Lock is Shift+Cmd+L (Cmd+L alone is the browser's); Cmd+[ never goes Back", () => {
  const { calls } = designCanvas();
  closeMenus();
  down(stage, 150, 430); up(150, 430);
  const n = calls.commits.length;
  const plain = fire(document.body, "keydown", { key: "l", code: "KeyL", metaKey: true });
  assert.equal(calls.commits.length, n, "Cmd+L locks nothing");
  assert.equal(plain.defaultPrevented, false, "and stays the browser's");
  fire(document.body, "keydown", { key: "L", code: "KeyL", metaKey: true, shiftKey: true });
  assert.equal(calls.commits.length, n + 1);
  assert.deepEqual(calls.commits.at(-1).map((o) => [o.op, o.id, o.set?.locked]), [["note.update", "s1", true]]);
  const back = fire(document.body, "keydown", { key: "[", code: "BracketLeft", metaKey: true });
  assert.equal(back.defaultPrevented, true, "Cmd+[ is Send backward here, not the browser's Back");
  const plus = fire(document.body, "keydown", { key: "+", code: "BracketRight", metaKey: true });
  assert.equal(plus.defaultPrevented, false, "a German + key (where ] sits on a US one) stays zoom");
});

test("menus: single-key hints (K, X, ], ⇧A) go while single-key shortcuts are off; ⌘ ones stay", async () => {
  const { openMenu } = await import("../viewer/ui.js");
  const items = [{ label: "Scale", hint: "K", onSelect() {} }, { label: "Flex", hint: "⇧A", onSelect() {} }, { label: "Copy", hint: "⌘C", onSelect() {} }];
  const hints = () => [...document.querySelectorAll(".menu .hint")].map((h) => h.textContent);
  closeMenus();
  openMenu(document.body, items, { x: 10, y: 10 });
  assert.deepEqual(hints(), ["K", "⇧A", "⌘C"]);
  closeMenus();
  const was = localStorage.getItem;
  localStorage.getItem = (k) => (k === "oa-single-keys" ? "off" : null);
  try {
    const other = document.createElement("button");
    document.body.append(other);
    openMenu(other, items, { x: 10, y: 10 });
    assert.deepEqual(hints(), ["⌘C"]);
  } finally { localStorage.getItem = was; closeMenus(); }
});

test("shortcuts sheet on a read-only design: no editing keys, the view and copy ones stay", async () => {
  const { readOnlyDesignKeys } = await import("../viewer/keys.js");
  const names = readOnlyDesignKeys().flatMap(([, rows]) => rows.map(([, n]) => n));
  for (const gone of ["Undo", "Paste", "Delete", "Duplicate", "Lock or unlock", "Text", "Bold", "Remove fill", "Align left"]) assert.ok(!names.includes(gone), gone);
  for (const kept of ["Copy", "Find", "Copy link", "Hand", "Fit artboards", "Zoom in"]) assert.ok(names.includes(kept), kept);
});
