// A whiteboard's shortcut list against its page: what is listed does something, what does something is listed; and the
// board by keyboard alone (keyboard.js).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openBoard, document, sleep, until, shown, view, toasts, fire, at } from "./wb-page.mjs";
import { pressKey } from "./fake-dom.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { checkKeys, same } = await import("./key-presses.mjs");

after(() => setTimeout(() => process.exit(), 50));       // (a test that fails leaves the page waiting)

const item = (x, y, o = {}) => ({ kind: "sticky", x, y, w: 100, h: 100, text: "", page: "p1", ...o });
const board = await openBoard({
  v: 2, pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], order: ["b", "a", "g1", "g2", "c", "x"],
  items: {
    b: item(300, 10, { text: "Second" }), a: item(0, 0, { text: "First" }), c: item(600, 0, { kind: "shape", shape: "rect" }),
    g1: item(0, 400, { text: "G1", group: "g" }), g2: item(200, 400, { text: "G2", group: "g" }), x: item(0, 0, { page: "p2" }),
  },
});
const ui = await import("../viewer/ui.js");
const stage = document.querySelector("#stage"), or = globalThis.openRender, all = (s) => [...document.querySelectorAll(s)];
const press = (key, o = {}) => pressKey(document, key, o);
const step = async (key, o) => { press(key, o); await sleep(8); return or.selection.join(); };
const said = () => document.querySelector(".say")?.textContent || "";
const heard = async (re) => { await until(() => re.test(said()), 3000); return said(); };
async function pick(...ids) {
  const want = ids.join();
  ui.closeMenu();
  stage.focus();
  if (view().page !== "p1") press("PageUp");
  for (let n = 0; n < 6 && or.selection.length; n++) press("Escape");
  for (let n = 0; n < 8 && or.selection.join() !== want; n++) await step("Tab");
  assert.equal(or.selection.join(), want);
}

test("Tab goes along the board in reading order, Return into a group and its words, Shift+Return and Escape out", async () => {
  stage.focus();
  assert.deepEqual([await step("Tab"), await step("Tab"), await step("Tab"), await step("Tab")], ["a", "b", "c", "g1,g2"]);
  assert.equal(await step("Tab", { shiftKey: true }), "c");
  await step("Tab");
  assert.deepEqual([await step("Enter"), await step("Tab"), await step("Tab")], ["g1", "g2", "g1"], "inside a group Tab goes round");
  assert.equal(await step("Enter", { shiftKey: true }), "g1,g2");
  assert.equal(await step("Tab"), "g1,g2");
  assert.notEqual(document.activeElement, stage, "past the last one Tab leaves the board");
  stage.focus();
  assert.equal(await step("Escape"), "");
});

test("what is selected is read out, and after a move only where it is", async () => {
  await pick("a");
  assert.equal(await heard(/First/), "Sticky note “First”, 100 by 100, at 0, 0, 1 of 4");
  press("ArrowRight", { shiftKey: true });
  assert.equal(await heard(/^at/), "at 10, 0");
  press("z", { code: "KeyZ", metaKey: true });
  assert.match(await heard(/at 0, 0/), /at 0, 0$/);
});

test("F6 goes round the page and back to the same tool; arrows go along the tools and move nothing", async () => {
  await pick("a");
  const was = JSON.stringify(shown().items.a), onTools = () => document.activeElement.closest?.("#toolbar");
  for (let n = 0; n < 8 && !onTools(); n++) press("F6");
  press("ArrowRight");
  press("ArrowRight");
  const at = document.activeElement;
  assert.ok(onTools() && at.dataset.tool, "on a tool");
  assert.equal(JSON.stringify(shown().items.a), was);
  assert.equal(all("#toolbar button").filter((b) => b.getAttribute("tabindex") === "0").length, 1, "the tools are one stop for Tab");
  press("F6");
  press("F6", { shiftKey: true });
  assert.equal(document.activeElement, at);
  press("Escape");
  assert.equal(document.activeElement, stage);
});

test("an arrow dropped on the empty board offers a box: Return makes it, and doesn't go into what it came from", async () => {
  await pick("a");
  const n = Object.keys(shown().items).length;
  await until(() => document.querySelector(".wb-dot.d-bottom"));
  fire(document.querySelector(".wb-dot.d-bottom"), "pointerdown", at(50, 100));
  fire(stage, "pointermove", at(50, 250));
  fire(stage, "pointerup", at(50, 250));
  assert.ok(document.querySelector(".wb-ghost"), "the box on offer");
  press("Enter");
  await sleep(10);
  assert.ok(!document.querySelector(".wb-ghost"), "the box on offer is gone");
  assert.equal(Object.keys(shown().items).length, n + 2, "the box and its arrow");
  assert.notEqual(or.selection.join(), "a");
  for (let i = 0; i < 3; i++) press("Escape");
  press("z", { code: "KeyZ", metaKey: true });
  await until(() => Object.keys(shown().items).length === n);
});

test("a press on a side's dot, without a drag, offers a box straight on from there; where one stands already, one beside it", async () => {
  await pick("c");
  const n = Object.keys(shown().items).length, dot = () => document.querySelector(".wb-dot.d-right"), ghost = () => document.querySelector(".wb-ghost");
  const offer = async () => { await until(dot); fire(dot(), "pointerdown", at(700, 50)); fire(stage, "pointermove", at(701, 50)); fire(stage, "pointerup", at(701, 50)); assert.ok(ghost(), "the box on offer"); };
  await offer();
  fire(ghost(), "click", at(700, 50));
  assert.ok(ghost(), "the click of that same press makes nothing yet");
  press("Escape");
  assert.ok(!ghost(), "Escape: no box");
  assert.equal(Object.keys(shown().items).length, n);
  await pick("c");
  const make = async () => { await offer(); fire(ghost(), "pointerdown", at(800, 50)); fire(ghost(), "click", at(800, 50)); await sleep(10); const it = shown().items[or.selection[0]]; for (let i = 0; i < 3; i++) press("Escape"); return it; };
  const one = await make();
  assert.deepEqual([one.kind, one.shape, one.x > 700, one.y], ["shape", "rect", true, 0]);
  await pick("c");
  const two = await make();
  assert.equal(two.x, one.x);
  assert.ok(two.y >= one.y + one.h || two.y + two.h <= one.y, `beside it, not on it (${two.y})`);
  assert.equal(Object.keys(shown().items).length, n + 4, "two boxes, an arrow to each");
  for (let i = 0; i < 2; i++) press("z", { code: "KeyZ", metaKey: true });
  await until(() => Object.keys(shown().items).length === n);
});

test("the shortcut list is the board's: every key in it does something, and no other key does", async () => {
  const page = {
    contexts: { nothing: () => pick(), note: () => pick("b"), group: () => pick("g1", "g2"), "the last page": async () => { await pick(); press("PageDown"); } },
    press: (p) => press(p.key, p),
    state: () => JSON.stringify([stage.className, stage.dataset.tool, document.body.className, view(), or.selection, toasts().length, all(".menu, .pop, .wb-pop, dialog").length,
      all('[data-tool][aria-pressed="true"]').map((b) => b.dataset.tool), shown().items]),
    async fresh() {
      ui.closeMenu();
      for (const fn of document._listeners.get("keyup") || []) fn({ type: "keyup", key: " ", preventDefault() {} });
      stage.focus();
      for (let n = 0; n < 4; n++) press("Escape");
      while (board.history.canUndo) { board.history.undo(); await sleep(5); }
      or.setView(1, 300, 60);
    },
  };
  const { silent, unlisted } = await checkKeys("whiteboard", page, { rest: () => sleep(5) });
  same(unlisted, [], "done and not listed");
  // These are the page's round it (artifact.js, comments.js, details.js: keys.test.mjs), and ⌘V waits for the paste event.
  same(silent, ["paste ⌘V", "find ⌘F", "search ⌘K", "search ⇧⌘K", "comment C", "comment ⌥⌘M", "hideComments ⇧⌥⌘M", "help ⌘/", "help ?", "toolbar ⌥⌘.", "select V", "full ⇧⌘F"], "listed and silent");
});
