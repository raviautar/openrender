// What every page does for a phone and for a keyboard that composes words: a held finger opens the menu on an iPhone
// and keys of a half-made word stay the keyboard's (viewer/touch-press.js), menus and lists stay in what shows
// (viewer/ui.js, viewer/mentions.js), the view's sums on a turn and a wheel (viewer/view.js), fields at 16 px.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
const winOn = {};
Object.assign(globalThis, {
  document, innerWidth: 390, innerHeight: 844,
  window: { addEventListener: (t, fn) => { (winOn[t] ||= []).push(fn); }, removeEventListener() {} },
  getComputedStyle: () => ({ overflowY: "visible" }), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  CSS: { escape: (s) => s },
  Event: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; } },
});
const create = document.createElement.bind(document);
document.createElement = (tag) => { const el = create(tag); if (tag === "input") el.select = () => {}; return el; };
const { longPress, menuTakesPress, composedKeys, composedKey } = await import("../viewer/touch-press.js");
const { subSpot } = await import("../viewer/ui.js");
const { listTop, mentionBox } = await import("../viewer/mentions.js");
const { wheelZoom, zoomFor, recentred } = await import("../viewer/view.js");
const { initPageList } = await import("../viewer/page-list.js");

// A window that runs its timers when told, and the events a finger makes.
function phone(opts) {
  const on = {}, timers = [];
  const win = {
    addEventListener: (t, fn) => { (on[t] ||= []).push(fn); }, setTimeout: (fn) => timers.push(fn), clearTimeout: (n) => { timers[n - 1] = null; },
    MouseEvent: class { constructor(type, o) { Object.assign(this, o, { type, defaultPrevented: false }); } preventDefault() { this.defaultPrevented = true; } },
  };
  longPress(win, opts);
  const send = (type, o) => { const e = { cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...o }; for (const fn of on[type] || []) fn(e); return e; };
  const at = (x, y) => ({ clientX: x, clientY: y });
  return { on, start: (target, x = 10, y = 10, n = 1) => send("touchstart", { target, touches: Array.from({ length: n }, () => at(x, y)) }),
    move: (x, y) => send("touchmove", { touches: [at(x, y)] }), end: () => send("touchend", { touches: [] }), wait: () => { for (const f of timers.splice(0)) f?.(); } };
}
function thing(tag = "div", handled = true) {
  const el = document.createElement(tag), got = [];
  document.body.append(el);
  el.addEventListener("contextmenu", (e) => { got.push([e.clientX, e.clientY]); if (handled) e.preventDefault(); });
  return { el, got };
}

test("iPhone: a finger held still opens what a right-click opens there, and its lift is no tap", () => {
  const p = phone({ ios: true }), { el, got } = thing();
  p.start(el, 30, 40); p.move(33, 42); p.wait();
  assert.deepEqual(got, [[30, 40]]);
  assert.equal(p.end().defaultPrevented, true);
  p.start(el); assert.equal(p.end().defaultPrevented, false, "a tap stays a tap");
  p.wait();
  assert.equal(got.length, 1);
});

test("iPhone: a finger that moves, a second finger, a field and a link open no menu; elsewhere the browser's own does", () => {
  const p = phone({ ios: true }), { el, got } = thing();
  p.start(el); p.move(60, 10); p.wait();
  p.start(el); p.start(el, 50, 50, 2); p.wait();
  assert.deepEqual(got, []);
  const field = thing("textarea"), link = thing("a");
  link.el.setAttribute("href", "#x");
  p.start(field.el); p.wait(); p.start(link.el); p.wait();
  assert.deepEqual([field.got, link.got], [[], []]);
  const plain = thing("div", false);
  p.start(plain.el); p.wait();
  assert.equal(p.end().defaultPrevented, false, "nothing opened: the tap goes on");
  assert.deepEqual(phone({ ios: false }).on, {});
});

test("iPhone: the second tap of a double-tap that opened a note's words opens no menu, though its lift is never told", () => {
  const p = phone({ ios: true }), { el, got } = thing(), words = document.createElement("textarea");
  for (const fn of p.on.focusin) fn({ target: words });
  p.start(el); p.wait();
  assert.equal(got.length, 0);
  const now = Date.now;
  Date.now = () => now() + 2000;
  try { p.start(el); p.wait(); } finally { Date.now = now; }
  assert.equal(got.length, 1, "a long press later is one again");
});

test("the Enter that ends a Japanese word reaches no field; a real Enter does, on a phone's keyboard too", () => {
  assert.ok(composedKey({ key: "Enter", isComposing: true, keyCode: 229 }));
  assert.ok(composedKey({ key: "Enter", isComposing: false, keyCode: 229 }), "Safari's comes after the word ended");
  assert.ok(composedKey({ key: "Escape", isComposing: true }));
  assert.ok(!composedKey({ key: "Enter", keyCode: 13 }));
  assert.ok(!composedKey({ key: "Enter", isComposing: true, keyCode: 13 }), "Go on a keyboard that underlines the word");
  assert.ok(!composedKey({ key: "a", isComposing: true, keyCode: 229 }), "letters go through");
  let fn = null, capture = null, stopped = 0;
  composedKeys({ addEventListener: (t, f, c) => { fn = f; capture = c; } });
  assert.equal(capture, true, "heard before every field");
  const e = (o) => ({ key: "Enter", keyCode: 229, stopImmediatePropagation: () => { stopped++; }, ...o });
  fn(e({ target: {} })); fn(e({ target: {}, keyCode: 13 }));
  assert.equal(stopped, 1);
  assert.ok((winOn.keydown || []).length >= 1, "set up by ui.js, so every page has it");
});

test("renaming a page: the composed Enter leaves the half-made name, the next one saves it", () => {
  document.body.innerHTML = '<button id="page-button"></button><span id="page-count"></span><ul id="page-list" hidden></ul>';
  const commits = [], pages = [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }];
  const L = initPageList({ kind: "design", id: "x", nested: false, pages: () => pages, current: () => "p1", readOnly: () => false, counts: () => ({}), held: () => ({}), commit: (ops) => { commits.push(ops); return true; }, go() {} });
  L.toggle(true);
  L.rename("p2");
  const input = document.querySelector(".page-input");
  input.value = "計画";
  const press = (o) => {
    let stop = false;
    const e = { type: "keydown", key: "Enter", bubbles: true, target: input, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation: () => { stop = true; }, ...o };
    for (const fn of winOn.keydown) fn(e);
    if (!stop) input.dispatchEvent(e);
  };
  press({ isComposing: true, keyCode: 229 });
  assert.deepEqual(commits, []);
  assert.ok(document.querySelector(".page-input") === input);
  press({ keyCode: 13 });
  assert.equal(commits[0][0].set.name, "計画");
});

test("the Pages menu lists the open page's boards by name, on a phone and a laptop, and a tap or a click goes to one", () => {
  const was = globalThis.matchMedia;
  try {
    for (const onPhone of [true, false]) {
      globalThis.matchMedia = (q) => ({ matches: onPhone && /max-width: 640px/.test(q) });
      document.body.innerHTML = '<button id="page-button"></button><span id="page-count"></span><ul id="page-list" hidden></ul>';
      const went = [], pages = [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }];
      const boards = { p1: Array.from({ length: 40 }, (_, i) => ({ id: `s${i + 1}.dc.html`, name: `${i + 1} Board` })), p2: [{ id: "x.dc.html", name: "Elsewhere" }] };
      const L = initPageList({ kind: "design", id: "x", nested: false, pages: () => pages, current: () => "p1", readOnly: () => false, counts: () => ({}), held: () => ({}), commit: () => true, go() {}, boards: (pid) => boards[pid], goBoard: (id) => went.push(id) });
      L.toggle(true);
      const rows = [...document.querySelectorAll("#page-list li.board-row")];
      assert.equal(rows.length, 40, "the open page's, not the other page's");
      assert.equal(rows[26].textContent.trim(), "27 Board");
      const li = [...document.querySelectorAll("#page-list li")];
      assert.equal(li.indexOf(rows[0]), li.findIndex((x) => x.dataset.page === "p1") + 1, "right under its page");
      rows[26].dispatchEvent(Object.assign(new (globalThis.Event)("click", { bubbles: true }), { stopPropagation() {}, target: rows[26] }));
      assert.deepEqual(went, ["s27.dc.html"]);
      assert.equal(document.querySelector("#page-list").hidden, true, "the list closes");
      went.length = 0;
    }
    // a page of one board: on a laptop no list of one under it
    globalThis.matchMedia = () => ({ matches: false });
    document.body.innerHTML = '<button id="page-button"></button><span id="page-count"></span><ul id="page-list" hidden></ul>';
    const one = initPageList({ kind: "design", id: "y", nested: false, pages: () => [{ id: "p1", name: "One" }], current: () => "p1", readOnly: () => false, counts: () => ({}), held: () => ({}), commit: () => true, go() {}, boards: () => [{ id: "a.dc.html", name: "A" }], goBoard() {} });
    one.toggle(true);
    assert.equal(document.querySelectorAll("#page-list li.board-row").length, 0);
  } finally { globalThis.matchMedia = was; }
});

test("a submenu with no room beside its row goes under it or over it, not on top", () => {
  const size = { w: 200, h: 120 }, screen = { W: 390, H: 800 };
  const r = { left: 60, right: 330, top: 100, bottom: 144 };
  assert.deepEqual(subSpot(r, size, screen), { x: 76, y: 146 });
  const low = { ...r, top: 700, bottom: 744 };
  assert.equal(subSpot(low, size, screen).y, 578, "over it near the bottom");
  assert.deepEqual(subSpot({ left: 10, right: 150, top: 100, bottom: 130 }, size, screen), { x: 154, y: 95 }, "beside it when there is room");
  assert.deepEqual(subSpot({ left: 230, right: 380, top: 100, bottom: 130 }, size, screen), { x: 26, y: 95 });
});

test("the people list stays in what shows, also with the page scrolled up under a keyboard", () => {
  assert.equal(listTop({ top: 100, bottom: 140 }, 200, { top: 0, bottom: 800 }), 144);
  assert.equal(listTop({ top: 400, bottom: 440 }, 200, { top: 0, bottom: 460 }), 196, "above the box");
  assert.equal(listTop({ top: 400, bottom: 440 }, 200, { top: 300, bottom: 460 }), 308, "never above what shows");
});

test("a person picked while the keyboard is still composing the name: the composition ends first", () => {
  const ta = document.createElement("textarea"), log = [];
  document.body.append(ta);
  Object.defineProperty(document, "activeElement", { get: () => ta, configurable: true });
  ta.blur = () => log.push("blur " + ta.value); ta.focus = () => log.push("focus " + ta.value);
  ta.setSelectionRange = (a) => { ta.selectionStart = ta.selectionEnd = a; };
  ta.getBoundingClientRect = () => ({ left: 0, top: 100, bottom: 140, width: 300 });
  mentionBox(ta, () => [{ name: "Ravi", kind: "person" }]);
  const ev = (type) => ({ type, bubbles: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  ta.value = "Hi @Ra"; ta.setSelectionRange(6);
  ta.dispatchEvent(ev("compositionstart")); ta.dispatchEvent(ev("input"));
  const b = document.querySelector(".mention-list button");
  b.dispatchEvent({ ...ev("click"), bubbles: true });
  assert.equal(ta.value, "Hi @Ravi ");
  assert.deepEqual(log.slice(0, 2), ["blur Hi @Ra", "focus Hi @Ra"], "ended on the words as typed, before the name went in");
  delete document.activeElement;
});

test("Ctrl and a mouse wheel: a notch is about a quarter, in and out cancel, a trackpad's pinch is as before", () => {
  const n = wheelZoom({ deltaY: -120, deltaMode: 0 });
  assert.ok(n > 1.15 && n < 1.3, String(n));
  assert.ok(Math.abs(n * wheelZoom({ deltaY: 120, deltaMode: 0 }) - 1) < 1e-9);
  assert.equal(wheelZoom({ deltaY: -3, deltaMode: 1 }), n, "Firefox counts lines");
  assert.ok(Math.abs(wheelZoom({ deltaY: -5, deltaMode: 0 }) - Math.exp(0.05)) < 1e-12);
});

test("a turned phone keeps in the middle what was there, and turned back it is where it was", () => {
  const v = { z: 0.9, tx: 12, ty: 56, w: 390, h: 700 };
  const mid = (u, w, h) => [(w / 2 - u.tx) / u.z, (h / 2 - u.ty) / u.z];
  const land = recentred(v, { w: 844, h: 300 });
  assert.deepEqual(mid(land, 844, 300).map(Math.round), mid(v, 390, 700).map(Math.round));
  const back = recentred({ ...land, w: 844, h: 300 }, { w: 390, h: 700 });
  assert.deepEqual([back.tx, back.ty], [12, 56]);
  assert.deepEqual(recentred(v, { w: 390, h: 500 }), { z: 0.9, tx: 12, ty: 56 }, "only lower (a keyboard, a bar): it stays");
  assert.deepEqual(recentred({ z: 1, tx: 1, ty: 2 }, { w: 5, h: 5 }), { z: 1, tx: 1, ty: 2 }, "one kept before sizes were");
});

test("the zoom that fits something stays within what the design zooms to, also on a tiny stage", () => {
  assert.equal(zoomFor(500000, 100, 1200, 800, 80, 1, 0.01), 0.01);
  assert.ok(zoomFor(100, 100, 150, 900, 80, 1, 0.01) > 0.5);
  assert.equal(zoomFor(100, 100, 1200, 800, 80, 1, 0.01), 1);
});

test("on a touch screen every field is 16 px, but for words typed on a canvas or in a cell", () => {
  const css = fs.readFileSync(new URL("../viewer/theme.css", import.meta.url), "utf8");
  const m = /@media \(pointer: coarse\) \{\s*:is\(input, select, textarea\):not\(([^{]*)\) \{ font-size: 16px !important; \}/.exec(css);
  assert.ok(m);
  for (const c of [".note-edit", ".sx-editor textarea", ".sx-input", ".kb-catcher"]) assert.ok(m[1].includes(c));
  const list = /#page-list \{[^}]*\}/.exec(fs.readFileSync(new URL("../viewer/artifact.css", import.meta.url), "utf8"))[0];
  assert.match(list, /100dvh/);
  assert.match(list, /--kb/);
});

test("designs, whiteboards and slides all zoom with the wheel by the same sum", () => {
  for (const f of ["design.js", "whiteboard.js", "slides.js"]) {
    const src = fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8");
    assert.match(src, /wheelZoom\(e, stage\.clientHeight\)/, f);
    assert.doesNotMatch(src, /Math\.exp\(-e\.deltaY/, f);
  }
});

test("a menu that opens under a finger calls off what its press had started; a drawing finger with no menu goes on", () => {
  const on = {}, timers = [];
  const win = {
    document, addEventListener: (t, fn) => { (on[t] ||= []).push(fn); }, setTimeout: (fn) => timers.push(fn),
    PointerEvent: class { constructor(type, o) { Object.assign(this, o, { type }); } },
  };
  let open = true;
  menuTakesPress(win, { open: () => open });
  const { el } = thing(), got = [];
  el.addEventListener("pointercancel", (e) => got.push(e.pointerId));
  const send = (type, o = {}) => { for (const fn of on[type]) fn({ type, pointerId: 7, pointerType: "touch", target: el, clientX: 1, clientY: 2, defaultPrevented: true, ...o }); };
  const run = () => { for (const f of timers.splice(0)) f(); };
  send("pointerdown"); send("contextmenu"); run();
  assert.deepEqual(got, [7]);
  send("pointerup");
  open = false;
  send("pointerdown"); send("contextmenu"); run(); send("pointerup");
  open = true;
  send("pointerdown", { pointerType: "mouse" }); send("contextmenu"); run(); send("pointerup");
  send("pointerdown"); send("pointerup"); send("contextmenu"); run();
  assert.deepEqual(got, [7]);
});

test("the composed Enter is kept from text on boards and titles too, and from a doc's editor never", () => {
  let hear;
  composedKeys({ addEventListener: (t, fn) => { hear = fn; } });
  const heard = (el) => { let stopped = false; hear({ key: "Enter", keyCode: 229, target: el, stopImmediatePropagation() { stopped = true; } }); return !stopped; };
  const title = document.createElement("h1"), doc = document.createElement("div"), p = document.createElement("p");
  title.isContentEditable = p.isContentEditable = true;
  doc.className = "doc-blocks";
  doc.append(p);
  document.body.append(title, doc);
  assert.equal(heard(title), false);
  assert.equal(heard(p), true);
});

test("typing inside an artboard or a slide: the composed Enter ends the word, not the typing", () => {
  const src = fs.readFileSync(new URL("../viewer/dc-shim.js", import.meta.url), "utf8");
  const from = src.indexOf("function onEditKey(e) {"), to = src.indexOf("// Keys kept while this element", from);
  assert.ok(from > 0 && to > from);
  const did = [];
  const key = Function("stopEdit", "enterKey", "tabKey", "document", "editing", "post", src.slice(from, to) + "\nreturn onEditKey;")(
    () => did.push("stop"), () => did.push("enter"), () => did.push("tab"), { body: { classList: { contains: () => true } } }, null, () => {});
  const e = (o) => ({ key: "Enter", keyCode: 13, preventDefault() {}, ...o });
  key(e({ keyCode: 229, isComposing: true })); key(e({ keyCode: 229 })); key(e({ key: "Escape", keyCode: 27, isComposing: true }));
  assert.deepEqual(did, []);
  key(e({})); key(e({ key: "Escape", keyCode: 27 }));
  assert.deepEqual(did, ["enter", "stop"]);
});
