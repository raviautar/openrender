// Shapes and words drawn on a design board with the canvas tools become elements of the board's file: placed by
// position where they were drawn, inside the x-dc wrapper, and a shape is marked so its words sit in it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { BLANK_BOARD } from "../viewer/canvas-ops.js";
import * as B from "../viewer/board-source.js";
import { drawnHtml, topParent, insertAt, tableHtml } from "../viewer/board-edits.js";

const add = (text, kind, box) => {
  const r = insertAt(text, topParent(text), drawnHtml(kind, box));
  return { text: B.applyEdits(text, r.edits).text, select: r.select };
};

test("a rectangle drawn on a blank board goes in its x-dc, placed where it was drawn", () => {
  assert.deepEqual(topParent(BLANK_BOARD), [0]);
  const { text, select } = add(BLANK_BOARD, "rect", { left: 40, top: 50, w: 320, h: 80 });
  assert.deepEqual(select, [0, 0]);
  const el = B.nodeAt(B.parse(text), select);
  assert.equal(el.tag, "div");
  assert.equal(B.attrOf(el, "data-oa-shape"), "rect");
  const style = B.attrOf(el, "style");
  for (const want of ["position: absolute", "left: 40px", "top: 50px", "width: 320px", "height: 80px"]) assert.ok(style.includes(want), want);
  assert.equal(B.roleOf({ tag: "div", kids: 0, text: false, attrs: { shape: "rect" } }), "Shape");
});

test("an ellipse is round, words are a paragraph that reads Text until typed over, and both stack in order", () => {
  let { text } = add(BLANK_BOARD, "oval", { left: 10, top: 10, w: 60, h: 60 });
  ({ text } = add(text, "text", { left: 20, top: 200 }));
  const xdc = B.nodeAt(B.parse(text), [0]);
  const [oval, p] = B.kids(xdc);
  assert.equal(B.attrOf(oval, "data-oa-shape"), "ellipse");
  assert.ok(B.attrOf(oval, "style").includes("border-radius: 50%"));
  assert.equal(p.tag, "p");
  assert.equal(B.textOf(p, text), "Text");
  assert.ok(B.attrOf(p, "style").includes("top: 200px"));
});

test("a board without an x-dc wrapper takes drawn shapes in its body", () => {
  const plain = "<!doctype html><html><body><main>Hi</main></body></html>";
  assert.deepEqual(topParent(plain), []);
  const { select } = add(plain, "rect", { left: 0, top: 0 });
  assert.deepEqual(select, [1]);
});

test("new boards and tables use a sans-serif face", () => {
  assert.match(BLANK_BOARD, /font-family:system-ui/);
  assert.match(tableHtml(), /font-family: system-ui/);
});
