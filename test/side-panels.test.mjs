// A selection's bar beside an open side panel (viewer/ui.js barLeft): in sight, not under Chat or Properties.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
Object.assign(globalThis, { document, window: globalThis, addEventListener() {}, innerWidth: 1200, innerHeight: 800, localStorage: { getItem: () => null, setItem() {} } });
const { barLeft } = await import("../viewer/ui.js");
const stage = { clientWidth: 1200, getBoundingClientRect: () => ({ left: 0 }) };
const panel = (id, left, width) => {
  const el = document.createElement("aside");
  el.id = id;
  el.getBoundingClientRect = () => ({ left, width, right: left + width });
  document.body.append(el);
  return el;
};

test("the bar stays beside Chat and Properties, and keeps to the window without them", () => {
  assert.equal(barLeft(1000, 300, stage), 892);
  const chat = panel("chat-panel", 840, 360);
  assert.equal(barLeft(1000, 300, stage), 532);
  assert.equal(barLeft(100, 300, stage), 100, "where there is room it stays where it is");
  chat.remove();
  const side = panel("side-panel", 906, 284);
  assert.equal(barLeft(1000, 300, stage), 598);
  assert.equal(barLeft(1000, 300, { clientWidth: 1000, getBoundingClientRect: () => ({ left: 200 }) }), 398, "a stage that starts further in");
  side.remove();
});

test("a panel over the whole width of a phone is no edge", () => {
  globalThis.innerWidth = 390;
  const chat = panel("chat-panel", 0, 390);
  assert.equal(barLeft(300, 200, { clientWidth: 390, getBoundingClientRect: () => ({ left: 0 }) }), 182);
  chat.remove();
});

test("the tool bar moves aside for a panel on designs and whiteboards too", () => {
  const css = fs.readFileSync(new URL("../viewer/artifact.css", import.meta.url), "utf8");
  assert.match(css, /:is\(\.chat-open, \.vh-open\) \.toolbar \{ left: max\(50% - 180px/);
  assert.match(css, /\.side-open \.toolbar \{ left: max\(50% - 150px/);
});

test("the bar is placed again when a panel opens or closes, not for a toast, a menu or what it draws itself", async () => {
  globalThis.innerWidth = 1200;
  const { onPanels } = await import("../viewer/ui.js");
  let seen = null, n = 0;
  globalThis.MutationObserver = class { constructor(fn) { seen = fn; } observe() {} };
  onPanels(() => { n++; });
  seen();
  const start = n;
  document.body.append(document.createElement("div"));
  seen(); seen();
  assert.equal(n, start);
  const chat = panel("chat-panel", 840, 360);
  seen(); seen();
  assert.equal(n, start + 1);
  chat.remove();
  seen();
  assert.equal(n, start + 2);
  delete globalThis.MutationObserver;
});
