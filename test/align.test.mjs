// Align inside an artboard (viewer/inspect-more.js): where a box placed by position goes, in a parent that is positioned and
// in one that isn't.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

Object.assign(globalThis, { document: makeWindow().document, window: globalThis, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } });
const { alignedAt } = await import("../viewer/inspect-more.js");
const box = { x: 0, y: 0, w: 40, h: 20 };
const parent = { rect: { x: 100, y: 50, w: 224, h: 124 }, padding: [10, 10, 10, 10], border: [2, 2] };
const all = (from) => ["left", "center", "right", "top", "middle", "bottom"].map((w) => Object.values(alignedAt(w, box, parent, from))[0]);

test("in a positioned parent, left and top count from inside its border", () => {
  assert.deepEqual(all({ x: 102, y: 52 }), ["10px", "90px", "170px", "10px", "50px", "90px"]);
});

test("in a parent that isn't positioned they count from the box it is placed against, so it lands in the same spot", () => {
  assert.deepEqual(all({ x: 0, y: 0 }), ["112px", "192px", "272px", "62px", "102px", "142px"]);
  assert.deepEqual(alignedAt("left", box, parent, { x: 20, y: 0 }), { left: "92px" });
});
