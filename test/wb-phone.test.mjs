// A whiteboard on a phone: the words being typed stay above the keyboard, the dots and pen colours can be hit with a
// finger, the sticker picker opens without the keyboard, and two fingers zoom also from the words being typed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openBoard, net, fire, key, tell, at, view, shown, until, sleep, toasts, document, stage, viewport } from "./wb-page.mjs";
import { sightShift } from "../viewer/wb-keyboard.js";

net.touch = true;
const page = await openBoard({
  v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a", "b", "tb"],
  items: {
    a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "a" }, b: { kind: "sticky", page: "p1", x: 300, y: 600, w: 180, h: 180, text: "b" },
    tb: { kind: "table", page: "p1", x: 600, y: 0, w: 240, h: 72, rows: [["A", "B"], ["1", "2"]] },
  },
});
const open = () => [...document.querySelectorAll("*")].find((e) => e.contentEditable === "plaintext-only");
const rect = (top, bottom) => ({ left: 0, right: 100, top, bottom, width: 100, height: bottom - top });

test("what is typed moves between the bar and the keyboard: the item, or the caret of a tall one; not when it shows", () => {
  const shows = { top: 100, bottom: 460 }, line = (y) => ({ top: y, bottom: y + 20 });
  assert.equal(sightShift({ ...shows, box: rect(150, 330), caret: line(200) }), 0);
  assert.equal(sightShift({ ...shows, box: rect(500, 680), caret: line(520) }), -280, "a third down what shows");
  assert.equal(sightShift({ ...shows, box: rect(300, 600), caret: line(320) }), -156, "higher, so its end shows");
  assert.equal(sightShift({ ...shows, box: rect(20, 200), caret: line(40) }), 200, "down again, from behind the bar");
  assert.equal(sightShift({ ...shows, box: rect(120, 900), caret: line(300) }), 0, "taller than that: the caret shows already");
  assert.equal(sightShift({ ...shows, box: rect(120, 900), caret: line(700) }), -480);
  assert.equal(sightShift({ ...shows, box: rect(300, 600), caret: line(320), typing: true }), 0, "typing on moves nothing while the caret shows");
  assert.notEqual(sightShift({ ...shows, box: rect(300, 600), caret: line(450), typing: true }), 0);
});

test("the keyboard coming up over a sticky pans the board once; a person's own pan after it stays; typing under it brings the caret back", async () => {
  fire(stage, "dblclick", at(310, 610));
  const t = open(), item = t.closest(".wb-item");
  const from = view().ty;
  item.getBoundingClientRect = () => rect(600 + view().ty - from, 700 + view().ty - from);
  net.caret = rect(620, 640);
  viewport.height = 440;
  tell("vv:resize");
  const ty = view().ty;
  assert.ok(ty < from, "the board moved up");
  const b = item.getBoundingClientRect();
  assert.ok(b.top >= 0 && b.bottom <= 440, `it shows: ${b.top} to ${b.bottom}`);
  globalThis.openRender.setView(view().z, view().tx, ty + 300);
  tell("vv:resize");
  assert.equal(view().ty, ty + 300, "the person's pan stays");
  net.caret = rect(500, 520);
  fire(t, "input");
  assert.notEqual(view().ty, ty + 300);
  net.caret = null;
  viewport.height = 800;
  tell("vv:resize");
  key("Escape", {}, t);
  const done = view().ty;
  viewport.height = 440; tell("vv:resize"); viewport.height = 800; tell("vv:resize");
  assert.equal(view().ty, done, "nothing moves once the typing is over");
});

test("the keyboard gone, the board is back where it was, unless the person moved it meanwhile", () => {
  for (const own of [0, 40]) {
    const from = view().ty;
    fire(stage, "dblclick", at(310, 610));
    const t = open(), item = t.closest(".wb-item");
    item.getBoundingClientRect = () => rect(600 + view().ty - from, 700 + view().ty - from);
    net.caret = rect(620, 640);
    viewport.height = 440; tell("vv:resize");
    const up = view().ty;
    assert.ok(up < from);
    if (own) globalThis.openRender.setView(view().z, view().tx, up + own);
    key("Escape", {}, t);
    viewport.height = 800; tell("vv:resize");
    assert.equal(view().ty, own ? up + own : from);
    net.caret = null;
  }
});

test("with a mouse and no keyboard the board doesn't move", () => {
  const from = view().ty;
  fire(stage, "dblclick", at(310, 610));
  const t = open();
  fire(t, "input"); tell("vv:resize");
  key("Escape", {}, t);
  assert.equal(view().ty, from);
});

test("a dot's reach for a finger runs along its side between the corners, and starts outside the item", () => {
  key("Escape");
  const tap = (x, y) => { fire(stage, "pointerdown", { ...at(x, y), pointerType: "touch" }); fire(stage, "pointerup", { ...at(x, y), pointerType: "touch" }); };
  tap(90, 90);
  const dots = () => document.querySelectorAll(".wb-dot");
  assert.deepEqual(dots().map((d) => d.className), ["wb-dot d-top", "wb-dot d-right", "wb-dot d-bottom", "wb-dot d-left"]);
  for (const [z, want] of [[1, 36], [0.2, 24], [0.1, 14]]) {
    globalThis.openRender.setView(z, 0, 0);
    assert.deepEqual(dots().map((d) => d.style.getPropertyValue("--hit")), Array(4).fill(`${want}px`), `at ${z}`);
  }
  globalThis.openRender.setView(1, 0, 0);
  // The dot stands 14 px off the item: what is added towards the item stays short of that.
  const css = fs.readFileSync(new URL("../viewer/whiteboard.css", import.meta.url), "utf8");
  const coarse = [...css.matchAll(/@media \(pointer: coarse\) \{\n([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  const px = (side, prop) => Number([...coarse.matchAll(new RegExp(`\\.d-${side}::before \\{[^}]*${prop}: calc\\(50% - (\\d+)px\\)`, "g"))].at(-1)[1]);
  assert.ok(px("bottom", "top") < 14 && px("right", "left") < 14 && 36 - 24 < 14);
  assert.match(coarse, /\.wb-ink::before/);
});

test("a finger's tap beside an item, within a dot's reach, selects what shows there; a drag from it connects", () => {
  const dot = document.querySelector(".wb-dot.d-bottom"), p = at(310, 610);
  fire(dot, "pointerdown", { ...p, pointerType: "touch" });
  fire(stage, "pointermove", { clientX: p.clientX + 3, clientY: p.clientY, pointerType: "touch" });
  fire(stage, "pointerup", { ...p, pointerType: "touch" });
  assert.deepEqual(globalThis.openRender.selection, ["b"]);
  assert.equal(Object.keys(shown().items).length, 3, "and makes nothing");
  fire(stage, "pointerdown", { ...at(90, 90), pointerType: "touch" }); fire(stage, "pointerup", { ...at(90, 90), pointerType: "touch" });
  fire(document.querySelector(".wb-dot.d-bottom"), "pointerdown", { ...at(90, 194), pointerType: "touch" });
  fire(stage, "pointermove", { ...at(390, 690), pointerType: "touch" });
  fire(stage, "pointerup", { ...at(390, 690), pointerType: "touch" });
  const c = Object.values(shown().items).find((it) => it.kind === "connector");
  assert.deepEqual([c.from, c.to], [{ item: "a", side: "bottom" }, { item: "b" }]);
});

test("the sticker picker doesn't raise the keyboard on a phone, and its words are for a finger; with a mouse the search has the focus", () => {
  const button = () => document.querySelector('[data-tool="sticker"]');
  for (const [touch, words] of [[true, /: tap the board to place it/], [false, /: click the board to place it/]]) {
    net.touch = touch;
    document.activeElement = document.body;
    fire(button(), "click");
    const tray = document.querySelector(".wb-tray-stickers");
    assert.equal(document.activeElement === tray.querySelector("input"), !touch);
    fire(tray.querySelector(".wb-st"), "click");
    assert.match(toasts().at(-1), words);
    key("Escape");
  }
  net.touch = true;
});

test("a double-tap on a sticky opens it once: the second tap, on the sticky, goes on typing", () => {
  key("Escape");
  globalThis.openRender.setView(1, 0, 0);
  const tap = (x, y) => { for (const t of ["pointerdown", "pointerup"]) fire(stage, t, { ...at(x, y), pointerType: "touch" }); };
  tap(20, 20);
  assert.equal(open(), undefined, "the first tap selects");
  tap(20, 20);
  const t = open();
  assert.ok(t, "a tap on the selected one opens it");
  tap(20, 20); fire(stage, "dblclick", at(20, 20));
  assert.equal(open(), t);
  tap(500, 20);
  assert.equal(open(), undefined, "a tap elsewhere ends it");
});

test("two fingers zoom the board also when the first one lands on the words being typed, which stay open", () => {
  globalThis.openRender.setView(1, 0, 0);
  fire(stage, "dblclick", at(310, 610));
  const t = open();
  globalThis.PointerEvent ||= class { constructor(type, init) { Object.assign(this, init, { type }); } };
  const finger = (type, id, x, y, target) => tell(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, target, cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  finger("pointerdown", 1, 100, 100, t);
  finger("pointerdown", 2, 200, 100, stage);
  finger("pointermove", 2, 300, 100, stage);
  assert.equal(view().z, 2);
  finger("pointerup", 1, 100, 100, t); finger("pointerup", 2, 300, 100, stage);
  assert.equal(open(), t);
  key("Escape", {}, t);
});
