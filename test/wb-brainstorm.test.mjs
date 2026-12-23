// A brainstorm on a whiteboard (wb-edit.js): notes dragged onto a section from all around it all go in, in rows under
// what it holds, and the section grows to hold them; and votes go on one after another without picking the sticker again.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openBoard, document, sleep, until, shown, fire, at, toasts, theirs } from "./wb-page.mjs";
import { pressKey } from "./fake-dom.mjs";

after(() => setTimeout(() => process.exit(), 50));       // (a test that fails leaves the page waiting)

const note = (x, y, text, o = {}) => ({ kind: "sticky", page: "p1", x, y, w: 180, h: 180, text, ...o });
const page = await openBoard({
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

test("the votes on a note go where it goes: dragged, nudged, gathered into a section; the other note's vote stays", async () => {
  const it = () => shown().items, mine = () => Object.entries(it()).filter(([, x]) => x.kind === "sticker");
  const onA = mine().filter(([, s]) => s.x < 1000).map(([k]) => k), onB = mine().filter(([, s]) => s.x > 1300).map(([k]) => k);
  assert.deepEqual([onA.length, onB.length], [2, 1]);
  const offsets = () => onA.map((k) => [it()[k].x - it().a.x, it()[k].y - it().a.y]);
  const was = offsets(), b0 = [it()[onB[0]].x, it()[onB[0]].y];
  fire(stage, "pointerdown", at(960, 160));       // (beside the dots: a press on a dot takes the dot)
  fire(stage, "pointermove", at(960, 360));
  fire(stage, "pointermove", at(960, 560));
  fire(stage, "pointerup", at(960, 560));
  await until(() => it().a.y === 400);
  assert.deepEqual(offsets(), was, "dragged");
  stage.focus();
  press("ArrowRight", { shiftKey: true });
  await until(() => it().a.x === 810);
  assert.deepEqual(offsets(), was, "nudged");
  click(970, 570);
  click(890, 990, { shiftKey: true });
  assert.deepEqual([...or.selection].sort(), ["a", "c"]);
  fire(stage, "pointerdown", at(970, 570));
  fire(stage, "pointermove", at(500, 300));
  fire(stage, "pointermove", at(200, 150));
  fire(stage, "pointerup", at(200, 150));
  await until(() => it().a.parent === "sec");
  assert.deepEqual([it().a.x, it().a.y], [24, 264]);
  assert.deepEqual(offsets(), was, "gathered");
  assert.deepEqual([it()[onB[0]].x, it()[onB[0]].y], b0, "b didn't move, nor did its vote");
  await sleep(20);
  assert.equal(document.querySelector("#labels .wb-votes")?.textContent, "2", "still two votes on it");

  // Tidy up with everything selected: the section and the note beside it line up; no dot is laid out as a thing of its own.
  const offB = () => [it()[onB[0]].x - it().b.x, it()[onB[0]].y - it().b.y], wasB = offB();
  stage.focus();
  press("a", { code: "KeyA", metaKey: true });
  await until(() => or.selection.length > 5);
  const tidy = document.querySelector('#float-bar [data-b="tidy"]');
  fire(tidy, "click");
  await until(() => it().b.x !== 1400);
  assert.deepEqual([offsets(), offB()], [was, wasB], "tidied");
});

test("a note already in the section, picked with two from outside, goes into the rows with them: none lies on another", async () => {
  theirs({ op: "item.add", id: "sec2", item: { kind: "section", page: "p1", x: 0, y: 3000, w: 460, h: 300, title: "Learning" } },
    { op: "item.add", id: "k1", item: note(24, 3024, "Coach hour", { parent: "sec2" }) },
    { op: "item.add", id: "m1", item: note(800, 3000, "Kids' lessons") }, { op: "item.add", id: "m2", item: note(800, 3300, "Stretch class") });
  await page.refresh();
  for (let n = 0; n < 4 && or.selection.length; n++) press("Escape");
  click(150, 3150);
  click(890, 3090, { shiftKey: true });
  click(890, 3390, { shiftKey: true });
  assert.deepEqual([...or.selection].sort(), ["k1", "m1", "m2"]);
  fire(stage, "pointerdown", at(150, 3150));
  fire(stage, "pointermove", at(200, 3180));
  fire(stage, "pointermove", at(250, 3200));
  fire(stage, "pointerup", at(250, 3200));
  await until(() => shown().items.m1.parent === "sec2");
  const it = shown().items, place = (id) => [it[id].x, it[id].y];
  assert.deepEqual([place("k1"), place("m1"), place("m2")], [[24, 3024], [228, 3024], [24, 3228]]);
});
