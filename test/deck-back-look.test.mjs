// A deck's PowerPoint come back, taken: a paragraph with a word of its own look in it (a coloured word in a title, a figure
// in bold) keeps that look when what they changed lies in one run of its words; only a change across runs makes the
// paragraph plain words. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { edited } from "../viewer/deck-take.js";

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

test("two words changed, each in its own run: both looks kept", () => {
  const { edits } = edited(slide, [{ was: "Two runs changed both", now: "Two walks changed neither" }]);
  assert.equal(edits[0].html, "<p>Two <i>walks</i> changed <b>neither</b></p>");
});

// A link, a mark without words and two bold figures stay when each change lies in one run; a change across runs in a
// line with a link or a mark is left to do by hand, not taken as plain words that would drop them.
test("a link, a dot and two bold figures kept; a change across them waits, to do by hand", () => {
  const page = (b) => `<!doctype html><html><body><section>${b}</section></body></html>`;
  const one = (b, was, now) => edited(page(b), [{ was, now, n: 1, ctx: [null, null], box: true }]);
  assert.equal(one(`<p>See <a href="https://x.example">the plan</a> on Monday</p>`, "See the plan on Monday", "Read the plan on Tuesday").edits[0].html, `<p>Read <a href="https://x.example">the plan</a> on Tuesday</p>`);
  assert.equal(one(`<p><i class="dot"></i>Rent <b>900</b> a month</p>`, "Rent 900 a month", "Costs 950 a month").edits[0].html, `<p><i class="dot"></i>Costs <b>950</b> a month</p>`);
  assert.equal(one(`<p>From <b>12%</b> to <b>14%</b> in June</p>`, "From 12% to 14% in June", "From 13% to 15% in June").edits[0].html, `<p>From <b>13%</b> to <b>15%</b> in June</p>`);
  const across = one(`<p>See <a href="https://x.example">the plan</a> on Monday</p>`, "See the plan on Monday", "Seethe plans on Monday");
  assert.deepEqual([across.edits.length, across.apart.map((e) => e.apart)], [0, ["look"]]);
  // a mark right behind a changed word is a piece of its own: both bolds and the colour stay
  assert.equal(one(`<p>Lane hire up <b>12%</b>, lessons <b>full</b> since <span style="color: red">March</span>.</p>`, "Lane hire up 12%, lessons full since March.", "Lane hire up 14%, lessons full since March.").edits[0].html, `<p>Lane hire up <b>14%</b>, lessons <b>full</b> since <span style="color: red">March</span>.</p>`);
  // a change across two looks, with only bold to lose, waits too
  const two = one(`<p>Up <b>12</b> now</p>`, "Up 12 now", "Up12now");
  assert.deepEqual([two.edits.length, two.apart.map((e) => e.apart)], [0, ["look"]]);
});
