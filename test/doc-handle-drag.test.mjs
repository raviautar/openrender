// The doc's block handle (viewer/doc-bars.js pressDrag): a touch the browser cancels mid-drag ends the drag with
// nothing moved and no menu, and leaves no listener behind for the next press.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

globalThis.document ??= makeWindow().document;

const { pressDrag } = await import("../viewer/doc-bars.js");

function target() {
  const ls = new Map();
  return {
    addEventListener: (t, f) => { if (!ls.has(t)) ls.set(t, new Set()); ls.get(t).add(f); },
    removeEventListener: (t, f) => ls.get(t)?.delete(f),
    fire: (type, o = {}) => [...(ls.get(type) || [])].forEach((f) => f({ type, ...o })),
    count: () => [...ls.values()].reduce((n, s) => n + s.size, 0),
  };
}

test("a cancelled touch ends the drag as cancelled and drops every listener", () => {
  const h = target(), moves = [], ends = [];
  pressDrag(h, (e) => moves.push(e.clientY), (c) => ends.push(c));
  h.fire("pointermove", { clientY: 40 });
  h.fire("pointercancel");
  assert.deepEqual(moves, [40]);
  assert.deepEqual(ends, [true], "ends once, as cancelled");
  assert.equal(h.count(), 0, "nothing left listening");
  h.fire("pointerup");
  assert.deepEqual(ends, [true], "the next press's lift doesn't run the old drag's end");
});

test("a lift ends the drag as done, once", () => {
  const h = target(), ends = [];
  pressDrag(h, () => {}, (c) => ends.push(c));
  h.fire("pointerup");
  h.fire("pointercancel");
  assert.deepEqual(ends, [false]);
  assert.equal(h.count(), 0);
});
