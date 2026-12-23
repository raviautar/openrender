// An iPad turned (or a window made wider or narrower) keeps in the middle of a board what was in the middle, as a
// design does; a change of height alone (a keyboard, the bars) leaves the view as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openBoard, view, stage, tell, sleep } from "./wb-page.mjs";

test("a board turned keeps its middle in the middle, and turned back it is where it was", async () => {
  await openBoard({ v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a"], items: { a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "a" } } });
  await sleep(20);
  const size = (w, h) => { Object.defineProperty(stage, "clientWidth", { get: () => w, configurable: true }); Object.defineProperty(stage, "clientHeight", { get: () => h, configurable: true }); tell("resize"); };
  size(820, 1000);                                   // upright
  const v0 = { ...view() };
  const mid0 = { x: (410 - v0.tx) / v0.z, y: (500 - v0.ty) / v0.z };   // the board's point in the middle
  size(1180, 640);                                   // sideways
  const v1 = view();
  const mid1 = { x: (590 - v1.tx) / v1.z, y: (320 - v1.ty) / v1.z };
  assert.ok(Math.abs(mid1.x - mid0.x) < 0.5 && Math.abs(mid1.y - mid0.y) < 0.5, JSON.stringify({ mid0, mid1 }));
  size(820, 1000);                                   // upright again
  assert.deepEqual({ tx: view().tx, ty: view().ty }, { tx: v0.tx, ty: v0.ty });
  size(820, 700);                                    // a keyboard: only the height
  assert.deepEqual({ tx: view().tx, ty: view().ty }, { tx: v0.tx, ty: v0.ty });
  setTimeout(() => process.exit(), 50);
});
