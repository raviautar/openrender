// A doc's numbered list made into slides (lib/turn-deck.mjs) is a list the browser counts, as an imported one is,
// so PowerPoint gets one box with a numbered list (pptx-lists-charts.test.mjs goes there and back); Enter on an item
// (viewer/board-edits.js bulletAfter) counts on from it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deckOf } from "../lib/turn-deck.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { bulletAfter } from "../viewer/board-edits.js";

const blocksOf = (md) => { const d = parseDoc(md); return Array.isArray(d) ? d : d.blocks; };
const slides = (md) => deckOf({ title: "Plan", parts: [{ title: "Plan", blocks: blocksOf(md) }] }).ops.map((o) => o.html);
const items = (html) => [...html.matchAll(/<p class="t-body oa-bullet"[^>]*style="([^"]*)"[^>]*>([^<]*)<\/p>/g)].map((m) => ({ style: m[1], text: m[2] }));

test("a numbered list is one list of counted items, not a number in a box of its own before each line", () => {
  const html = slides("# Plan\n\nWhy.\n\n## Timeline\n\n1. Freeze on 3 March\n2. Fix the bugs\n3. Send the beta\n4. Launch\n").find((h) => /Timeline/.test(h));
  const its = items(html);
  assert.deepEqual(its.map((i) => i.text), ["Freeze on 3 March", "Fix the bugs", "Send the beta", "Launch"]);
  for (const i of its) assert.match(i.style, /list-style-type: decimal/);
  assert.match(its[0].style, /counter-set: list-item 1;/);
  for (const i of its.slice(1)) assert.doesNotMatch(i.style, /counter-set/, "the rest count on");
  assert.doesNotMatch(html, /inline-block; width: 46px|data-oa-n/);
});

test("a list that starts at 3, and one right after bullets, say where they start", () => {
  const html = slides("# Plan\n\nWhy.\n\n## Steps\n\n- Ready\n- Set\n\n3. Third\n4. Fourth\n").find((h) => /Steps/.test(h));
  const nums = items(html).filter((i) => /decimal/.test(i.style));
  assert.deepEqual(nums.map((i) => i.text), ["Third", "Fourth"]);
  assert.match(nums[0].style, /counter-set: list-item 3;/);
  assert.doesNotMatch(nums[1].style, /counter-set/);
});

test("a long numbered list cut over two slides goes on at its own number on the second", () => {
  const md = "# Plan\n\nWhy.\n\n## Steps\n\n" + Array.from({ length: 16 }, (_, i) => `${i + 1}. Step ${i + 1} is one thing to do that takes about a line or two of a slide when written out.`).join("\n") + "\n";
  const withSteps = slides(md).filter((h) => /Step \d/.test(h));
  assert.ok(withSteps.length >= 2, "cut in two");
  for (const h of withSteps) {
    const its = items(h), first = Number(/Step (\d+)/.exec(its[0].text)[1]);
    assert.match(its[0].style, new RegExp(`counter-set: list-item ${first};`), its[0].text);
  }
});

test("Enter on a numbered item: the next counts on, it doesn't start the list again", () => {
  const text = '<body>\n<h2 class="t-h2">T</h2>\n<p class="t-body oa-bullet" style="list-style-type: decimal; margin-left: 46px; counter-set: list-item 1;">A</p>\n</body>';
  const { edits } = bulletAfter(text, [1]);
  assert.match(edits[0].html, /list-style-type: decimal; margin-left: 46px;/);
  assert.doesNotMatch(edits[0].html, /counter-set/);
});
