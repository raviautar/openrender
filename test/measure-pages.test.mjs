// A PowerPoint export measures its slides in as few browser starts as fit (lib/slides-export.mjs): 120 full HD slides
// in one page (each start is half a second: 12 to a page took 7.6 s for a deck of 120), big boards fewer to a page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { measurePages } from "../lib/slides-export.mjs";

test("a deck of 120 slides is one page; 121 are two; tall boards of a design fewer to a page", () => {
  const hd = (n) => Array.from({ length: n }, (_, i) => ({ file: `s${i}.html`, w: 1920, h: 1080 }));
  assert.deepEqual(measurePages(hd(120)).map((p) => p.length), [120]);
  assert.deepEqual(measurePages(hd(121)).map((p) => p.length), [120, 1]);
  assert.deepEqual(measurePages(Array.from({ length: 50 }, () => ({ w: 1440, h: 6000 }))).map((p) => p.length), [28, 22]);
  assert.deepEqual(measurePages([]), []);
  assert.deepEqual(measurePages(hd(3)).flat().map((f) => f.file), ["s0.html", "s1.html", "s2.html"], "in order");
});
