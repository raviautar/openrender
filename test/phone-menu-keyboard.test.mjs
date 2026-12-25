// A menu opened while a phone's keyboard is up stays open as the keyboard goes: that makes the window higher and may scroll
// the page back (viewer/ui.js openMenu; the first press on ··· in a doc only closed the keyboard). Turned or made
// narrower, the window still closes it, and so does a scroll later on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const win = makeWindow(), { document } = win, heard = {};
const on = (t, fn) => (heard[t] ||= new Set()).add(fn), off = (t, fn) => heard[t]?.delete(fn);
const vv = { height: 844, width: 390, scale: 1, offsetTop: 0, addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis, {
  document, innerWidth: 390, innerHeight: 844, visualViewport: vv, matchMedia: () => ({ matches: true, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  window: { addEventListener: on, removeEventListener: off, visualViewport: vv, get innerWidth() { return innerWidth; }, get innerHeight() { return innerHeight; } },
});
const { openMenu, closeMenu, keyboardUp } = await import("../viewer/ui.js");
const say = (t) => { for (const fn of [...(heard[t] || [])]) fn({ type: t, target: document }); };
const size = (w, h) => { innerWidth = w; innerHeight = h; vv.height = h; };
const there = () => !!document.querySelector(".menu");
document.body.innerHTML = '<button id="more">···</button>';
const more = document.querySelector("#more");
const keysUp = () => { size(390, 844); keyboardUp(); size(390, 508); assert.ok(keyboardUp()); };

test("the keyboard goes as the menu comes: it stays", () => {
  keysUp();
  openMenu(more, [{ label: "Undo" }]);
  size(390, 844); say("resize");
  assert.ok(there());
  closeMenu();
});

test("the phone turned: it closes", () => {
  keysUp();
  openMenu(more, [{ label: "Undo" }]);
  size(844, 390); say("resize");
  assert.ok(!there());
});

test("no keyboard up when it opened: another height closes it, as before", () => {
  size(390, 844); keyboardUp();
  openMenu(more, [{ label: "Undo" }]);
  size(390, 700); say("resize");
  assert.ok(!there());
});
