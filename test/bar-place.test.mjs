// A selected text's tool bar never covers the words around it, and a comment pin never sits on it (viewer/bar-place.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { barTop } from "../viewer/bar-place.js";

// A slide 200 to 760 down a 900 high page; the title's words at 250 to 290, the first point's at 300 to 330.
const title = { x: 300, y: 250, w: 400, h: 40 }, point = { x: 260, y: 300, w: 300, h: 30 }, second = { x: 260, y: 340, w: 300, h: 30 };
const more = [200 - 36 - 6, 760 + 6], H = 900, bar = { x: 300, w: 320, h: 36 };

test("over the text where the line above leaves room", () => {
  assert.equal(barTop({ ...bar, r: { x: 300, y: 450, w: 400, h: 40 }, near: [title, point], more, H }), 450 - 36 - 10);
});

test("a point under the title: the bar goes under the point, not over the title", () => {
  const y = barTop({ ...bar, r: point, near: [title, second], more, H });
  assert.equal(y, more[0], "under it is the next point, so above the slide");
  assert.equal(barTop({ ...bar, r: point, near: [title], more, H }), 340, "with nothing under it: right under it");
});

test("a title near the top of the slide: over it, past the slide's edge, never over the subtitle", () => {
  const sub = { x: 300, y: 300, w: 400, h: 30 };
  assert.equal(barTop({ ...bar, r: { x: 300, y: 210, w: 400, h: 40 }, near: [sub], more, H }), 210 - 36 - 10);
});

test("a comment pin is kept off the bar where a place without one is there", () => {
  const pin = { x: 400, y: 410, w: 28, h: 28, pin: true };
  assert.equal(barTop({ ...bar, r: { x: 300, y: 450, w: 400, h: 40 }, near: [pin], more, H }), 500, "under the text");
});

test("every place covers some: the one covering least; no room at all: over the text", () => {
  const all = [{ x: 0, y: 160, w: 1000, h: 30 }, { x: 0, y: 404, w: 1000, h: 2 }, { x: 0, y: 500, w: 1000, h: 20 }, { x: 0, y: 766, w: 1000, h: 40 }];
  assert.equal(barTop({ ...bar, r: { x: 300, y: 450, w: 400, h: 40 }, near: all, more, H }), 404);
  assert.equal(barTop({ ...bar, r: { x: 0, y: 10, w: 100, h: 20 }, near: [], more: [], H: 40 }), 8);
});
