// A brainstorm on a whiteboard (wb-edit.js): notes dragged onto a section from all around it all go in, in rows under
// what it holds, and the section grows to hold them; and votes go on one after another without picking the sticker again.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openBoard, document, sleep, until, shown, fire, at, toasts } from "./wb-page.mjs";
import { pressKey } from "./fake-dom.mjs";

after(() => setTimeout(() => process.exit(), 50));       // (a test that fails leaves the page waiting)

const note = (x, y, text, o = {}) => ({ kind: "sticky", page: "p1", x, y, w: 180, h: 180, text, ...o });
await openBoard({
  v: 2, pages: [{ id: "p1", name: "Ideas" }], order: ["sec", "in", "a", "b", "c"],
  items: {
    sec: { kind: "section", page: "p1", x: 0, y: 0, w: 460, h: 300, title: "People" },
    in: note(40, 60, "Already in", { parent: "sec" }),
    a: note(800, 0, "Buddy finder"), b: note(1400, 600, "Group chat"), c: note(800, 900, "Swap meet"),
  },
});
const stage = document.querySelector("#stage"), or = globalThis.openRender;
const press = (key, o = {}) => pressKey(document, key, o);
const click = (x, y, o = {}) => { fire(stage, "pointerdown", { ...at(x, y), ...o }); fire(stage, "pointerup", { ...at(x, y), ...o }); };

test("three notes from around a section, let go on it: all three go in, in rows in reading order, and it grows", async () => {
  click(890, 90);
  click(1490, 690, { shiftKey: true });
  click(890, 990, { shiftKey: true });
  assert.deepEqual([...or.selection].sort(), ["a", "b", "c"]);
  fire(stage, "pointerdown", at(890, 90));
  fire(stage, "pointermove", at(500, 100));
  fire(stage, "pointermove", at(200, 150));
  fire(stage, "pointerup", at(200, 150));
  await sleep(10);
  const it = shown().items, place = (id) => [it[id].x, it[id].y, it[id].parent];
  // Two to a row in its 460: under the note it held (60 + 180 + 24), 24 apart.
  assert.deepEqual([place("a"), place("b"), place("c")], [[24, 264, "sec"], [228, 264, "sec"], [24, 468, "sec"]]);
  assert.deepEqual([it.sec.w, it.sec.h], [460, 672], "the section grew down to hold them");
  assert.deepEqual([it.in.x, it.in.y], [40, 60], "what it held stays");
  press("z", { code: "KeyZ", metaKey: true });
  await until(() => shown().items.a.x === 800);
  assert.deepEqual([shown().items.b.x, shown().items.sec.h, shown().items.a.parent], [1400, 300, undefined], "one undo takes it all back");
});

test("votes: a sticker picked once goes on note after note, with nothing selected to cover the next; Escape ends it", async () => {
  for (let n = 0; n < 4 && or.selection.length; n++) press("Escape");
  fire(document.querySelector('[data-tool="sticker"]'), "click");
  await until(() => document.querySelector('.wb-st[data-st="me"]'));
  fire(document.querySelector('.wb-st[data-st="me"]'), "click");
  assert.match(toasts().at(-1), /as often as you like\. Esc when done/);
  const stickers = () => Object.values(shown().items).filter((x) => x.kind === "sticker");
  click(860, 60);
  click(900, 100);
  click(1470, 670);
  await until(() => stickers().length === 3);
  assert.equal(stage.dataset.tool, "sticker", "still placing");
  assert.deepEqual(or.selection, [], "nothing selected");
  assert.deepEqual(stickers().map((s) => [s.name, s.initial]), [["me", "T"], ["me", "T"], ["me", "T"]]);
  await until(() => document.querySelector("#labels .wb-votes"));
  assert.equal(document.querySelector("#labels .wb-votes").textContent, "2", "two votes on the first note");
  pressKey(document, "Escape", {}, { target: document.body });      // (the page's focus, as in Chrome: the picker is gone)
  assert.equal(stage.dataset.tool, "select");
  click(890, 990);
  assert.equal(stickers().length, 3, "a click after Escape selects");
  assert.deepEqual(or.selection, ["c"]);
});
