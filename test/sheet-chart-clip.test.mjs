// A chart scrolls under the column letters and the frozen rows and columns, and never covers them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HH, HW } from "../viewer/sheet-grid.js";
import { makeWindow } from "./fake-dom.mjs";

globalThis.document ??= makeWindow().document;
const { paneClip } = await import("../viewer/sheet-side.js");

const L = { fr: 1, frH: 23, fc: 0, fcW: 0 };

test("a chart in the scrolling part loses what slides under the frozen top row", () => {
  // anchored at G6 and scrolled so its top is 30px above where the frozen row ends
  const y = HH + 23 - 30;
  assert.deepEqual(paneClip(L, 5, 6, 600, y), { top: 30, left: 0 });
});

test("a chart in full view is not cut", () => {
  assert.deepEqual(paneClip(L, 5, 6, 600, 200), { top: 0, left: 0 });
});

test("without frozen rows a chart still goes under the column letters and row numbers", () => {
  assert.deepEqual(paneClip({ fr: 0, frH: 0, fc: 0, fcW: 0 }, 3, 2, HW - 10, HH - 5), { top: 5, left: 10 });
});

test("a chart anchored inside the frozen rows stays whole below the letters", () => {
  assert.deepEqual(paneClip({ fr: 3, frH: 69, fc: 0, fcW: 0 }, 1, 4, 300, HH + 23), { top: 0, left: 0 });
});

test("frozen columns cut from the left", () => {
  assert.deepEqual(paneClip({ fr: 0, frH: 0, fc: 2, fcW: 200 }, 4, 5, HW + 150, 300), { top: 0, left: 50 });
});
