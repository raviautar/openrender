// A sticky, a text, a rectangle or an oval on a whiteboard turns into another from its menu (Turn into), in place: the
// same item, so its arrows and comments stay on it. Undo takes it back.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, fire, key, at, shown, document, stage } from "./wb-page.mjs";

await openBoard({
  v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a", "b", "ab", "s"],
  items: {
    a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "Drop off", fill: "blue", rot: 2 },
    b: { kind: "text", page: "p1", x: 300, y: 0, w: 180, text: "Fix" },
    ab: { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "b" } },
    s: { kind: "section", page: "p1", x: 0, y: 600, w: 400, h: 300, title: "Shop" },
  },
});
const click = (x, y) => { fire(stage, "pointerdown", at(x, y)); fire(stage, "pointerup", at(x, y)); };
const menuItem = (label) => [...document.querySelectorAll(".menu button")].find((b) => b.textContent.trim().startsWith(label));
const more = () => fire(document.querySelector('#float-bar [data-b="more"]'), "click");
const turn = (to) => { more(); fire(menuItem("Turn into"), "click"); fire(menuItem(to), "click"); };

test("a sticky turns into an oval and a text into a sticky, the arrow between them kept; undo turns the oval back", () => {
  click(90, 90);
  turn("Oval");
  assert.deepEqual(shown().items.a, { kind: "shape", shape: "ellipse", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "Drop off", fill: "blue" });
  key("Escape");
  click(310, 5);
  turn("Sticky");
  assert.equal(shown().items.b.kind, "sticky");
  assert.ok(shown().items.b.w === 180 && shown().items.b.h >= 180, JSON.stringify(shown().items.b));
  assert.deepEqual(shown().items.ab, { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "b" } });
  key("z", { code: "KeyZ", metaKey: true });
  key("z", { code: "KeyZ", metaKey: true });
  assert.equal(shown().items.a.kind, "sticky");
  assert.equal(shown().items.a.rot, 2, "it is the sticky it was");
});

test("a section has no Turn into", () => {
  key("Escape");
  click(200, 750);
  more();
  assert.equal(menuItem("Turn into"), undefined);
  key("Escape", {}, document.querySelector(".menu"));
  setTimeout(() => process.exit(), 50);
});
