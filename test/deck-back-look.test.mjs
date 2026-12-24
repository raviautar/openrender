// A deck's PowerPoint come back, taken: a paragraph with a word of its own look in it (a coloured word in a title, a figure
// in bold) keeps that look when what they changed lies in one run of its words; only a change across runs makes the
// paragraph plain words. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { edited } from "../viewer/deck-back.js";

const slide = `<!doctype html><html><body><section><h1 class="t-h1">Grow <span class="accent">faster</span> in 2027</h1><p>Revenue is <b>up 12%</b> this year.</p><p>Two <i>runs</i> changed <b>both</b></p><p>Plain &amp; simple.</p></section></body></html>`;

test("their words in, the look of the paragraph kept", () => {
  const { edits, gone } = edited(slide, [
    { was: "Grow faster in 2027", now: "Grow faster in 2028" },
    { was: "Revenue is up 12% this year.", now: "Revenue is up 14% this year." },
    { was: "Plain & simple.", now: "Plain & simpler." },
  ]);
  assert.deepEqual(gone, []);
  assert.deepEqual(edits.map((e) => e.html), [
    `<h1 class="t-h1">Grow <span class="accent">faster</span> in 2028</h1>`,
    `<p>Revenue is <b>up 14%</b> this year.</p>`,
    `<p>Plain &amp; simpler.</p>`,
  ]);
});

test("a change across runs: the paragraph's new words, plain", () => {
  const { edits } = edited(slide, [{ was: "Two runs changed both", now: "Two walks changed neither" }]);
  assert.equal(edits[0].html, "<p>Two walks changed neither</p>");
});
