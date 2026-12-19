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

test("with a mouse and no keyboard the board doesn't move", () => {
  const from = view().ty;
  fire(stage, "dblclick", at(310, 610));
  const t = open();
  fire(t, "input"); tell("vv:resize");
  key("Escape", {}, t);
  assert.equal(view().ty, from);
});
