// How a text is shared over slides (lib/turn-deck.mjs): what goes on the title slide, a tab that opens with its own
// name, and small headings that keep their text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deckOf } from "../lib/turn-deck.mjs";
import { parseDoc } from "../viewer/doc-md.js";

const blocksOf = (md) => { const d = parseDoc(md); return Array.isArray(d) ? d : d.blocks; };
const deck = (title, ...parts) => deckOf({ title, parts: parts.map(([name, md]) => ({ title: name, blocks: blocksOf(md) })) }).ops
  .map((o) => ({ text: o.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), notes: o.notes || "", h2: /<h2[^>]*>(.*?)<\/h2>/.exec(o.html)?.[1] || "" }));

test("a longer paragraph that stands alone before the first heading gives its first sentence to the title slide, the rest to its notes", () => {
  const rest = "Everything after it is detail that a person can read later, when the plan is on their own desk and there is time to go over each of the steps once more with the others.";
  const d = deck("Plan", ["Plan", `# Plan\n\nFour steps take it from an idea to a race. ${rest}\n\n## One\n\nGo.\n\n## Two\n\nStop.`]);
  assert.equal(d.length, 3);
  assert.match(d[0].text, /Plan Four steps take it from an idea to a race\.$/);
  assert.match(d[0].notes, /once more with the others/);
});

test("a tab that opens with its own name is one slide with its first lines, not two", () => {
  const d = deck("Both", ["(draft) Plans", "# Plans (draft)\n\nShort.\n\n## A\n\nx\n\n## B\n\ny"], ["(draft) Routes", "# Routes (draft)\n\nWhere we run.\n\n## C\n\nz\n\n## D\n\nw"]);
  assert.equal(d.filter((s) => /Plans/.test(s.text)).length, 1);
  assert.deepEqual(d.filter((s) => /Routes/.test(s.text)).map((s) => s.text), ["Routes (draft) Where we run."]);
});

test("the text of a small heading never goes on over the next one's slide without its name", () => {
  const point = (n) => `- Point ${n} says one thing about the week that takes about two lines of a slide when it is written out in full, like this.`;
  const of = (from, n) => Array.from({ length: n }, (_, i) => point(from + i)).join("\n");
  const d = deck("Rules", ["Rules", `# Plan\n\n## Rules\n\n### Offered\n\n${of(1, 9)}\n\n### Started\n\n${of(20, 3)}\n\n### Ended\n\n${of(30, 3)}\n\n## Other\n\nx`]);
  for (const s of d) {
    const nums = [...s.text.matchAll(/Point (\d+)/g)].map((m) => Number(m[1]));
    if (nums.some((n) => n < 20)) assert.match(s.text, /Offered/, s.text.slice(0, 80));
    if (nums.some((n) => n >= 20 && n < 30)) assert.match(s.text, /Started/);
    if (nums.some((n) => n >= 30)) assert.match(s.text, /Ended/);
    // Two of the same size stand under the heading above, neither under the other.
    if (/Started/.test(s.text) && /Ended/.test(s.text)) assert.equal(s.h2, "Rules");
  }
  assert.equal(d.flatMap((s) => [...s.text.matchAll(/Point \d+/g)]).length, 15, "all of them, once");
});
