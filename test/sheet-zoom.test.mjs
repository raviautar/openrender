// Two fingers on a sheet zoom its grid (an iPad or a phone), not the whole page: the cells, the headers and what lies
// over them grow together, the point between the fingers stays under them, and a tap still lands on its cell.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $ } from "./sheet-page.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { hooks } = await import("../viewer/sheet.js");

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

const touch = (el, type, pts) => {
  let stopped = false;
  const e = { type, cancelable: true, touches: pts.map(([x, y]) => ({ clientX: x, clientY: y })), preventDefault() { stopped = true; } };
  for (const fn of el._listeners.get(type) || []) fn(e);
  return stopped;
};

test("two fingers spread apart make the grid twice as big about the point between them", async () => {
  const s = await openSheet([{ op: "cells.set", sheet: "s1", at: "A1", values: [["Day", 3], ["Mon", 40]] }]);
  try {
    const grid = hooks.X.grid, sc = grid.scroller;
    const b1 = grid.cellBox(1, 1);                       // B2 as it is
    assert.equal(grid.zoom(), 1);
    assert.equal(touch(sc, "touchstart", [[150, 50], [250, 50]]), true, "Safari's page zoom is kept out");
    assert.equal(touch(sc, "touchmove", [[100, 50], [300, 50]]), true);
    touch(sc, "touchend", []);
    assert.equal(grid.zoom(), 2);
    const b2 = grid.cellBox(1, 1);
    assert.equal(b2.w, b1.w * 2);
    assert.equal(b2.h, b1.h * 2);
    // the sheet's point that was at (200, 50) is still there: B2's left edge moved away from it twice as far
    assert.ok(Math.abs((200 - b2.x) - 2 * (200 - b1.x)) < 1, `${b1.x} -> ${b2.x}`);
    // a finger on the middle of B2, where it is drawn now, is on B2
    const h = grid.hit(b2.x + b2.w / 2, b2.y + b2.h / 2);
    assert.deepEqual([h.area, h.r, h.c], ["cell", 1, 1]);
    // the editor's words grow with it (10 pt is 13.33 px)
    hooks.X.setSel(1, 1);
    hooks.X.startEdit();
    assert.equal(Math.round(parseFloat($(".sx-editor").style.fontSize)), 27);
    hooks.X.cancelEdit();
  } finally { s.stop(); }
});

test("it stops at half and at three times, and one finger doesn't zoom", async () => {
  const s = await openSheet([{ op: "cells.set", sheet: "s1", at: "A1", values: [["x"]] }]);
  try {
    const grid = hooks.X.grid, sc = grid.scroller;
    assert.equal(touch(sc, "touchstart", [[100, 50]]), false);
    touch(sc, "touchmove", [[300, 50]]);
    assert.equal(grid.zoom(), 1);
    touch(sc, "touchstart", [[190, 50], [210, 50]]);
    touch(sc, "touchmove", [[0, 50], [600, 50]]);
    assert.equal(grid.zoom(), 3);
    touch(sc, "touchend", []);
    touch(sc, "touchstart", [[0, 50], [600, 50]]);
    touch(sc, "touchmove", [[290, 50], [310, 50]]);
    assert.equal(grid.zoom(), 0.5);
  } finally { s.stop(); }
});
