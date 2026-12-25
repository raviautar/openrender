// Two people and an agent in one doc, saves that are late, fail, lose their answer or arrive twice, pages that are closed
// and opened again (doc-sim.mjs): nobody's words are lost, doubled or put somewhere else. `node test/doc-sim.mjs 1 20000`
// runs as many as you like; about 1 in 1,500 still has a word twice, when a line is joined, moved and changed at once.
// WINDOWS=1 with more windows of each of them, whose lines drop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, plainOf, blockKey } from "../viewer/doc-md.js";
import { merge3 } from "../viewer/doc-merge.js";
import { locateSpan } from "../viewer/doc-edits.js";
import { run } from "./doc-sim.mjs";

test("500 runs of two people and an agent writing at once over a bad network", async () => {
  // (195, 2267, 3221, 3750: an Undo right after the page was opened again, with words it had kept)
  for (const seed of [195, 2267, 3221, 3750, ...Array.from({ length: 500 }, (_, i) => 601 + i)]) assert.deepEqual(await run(seed), [], `seed ${seed}: node test/doc-sim.mjs ${seed}`);
});

test("400 runs with several windows of each, lines that drop and windows closed without one: what they kept goes in once", async () => {
  for (let seed = 1; seed <= 400; seed++) assert.deepEqual(await run(seed, { windows: true }), [], `seed ${seed}: WINDOWS=1 node test/doc-sim.mjs ${seed}`);
});

// ---------- words that go to another block while someone else writes there

let n = 0;
const page = (md) => parseDoc(md).map((b) => ({ ...b, id: "p" + n++ }));
const merge = (base, mine, theirs) => { const r = merge3(parseDoc(base), page(mine), parseDoc(theirs)); return { lines: r.blocks.map(plainOf), told: r.conflicts.map(plainOf), ids: r.blocks.map((b) => b.id) }; };
const both = (base, a, b, want) => {
  assert.deepEqual(merge(base, a, b).lines, want, "mine joins or splits");
  assert.deepEqual(merge(base, b, a).lines, want, "they do");
};
const BASE = "The first line here.\n\nAnd a second one.\n\nLast.\n";

test("a line joined to the one above while the other side writes in either of them", () => {
  const joined = "The first line here. And a second one.\n\nLast.\n";
  both(BASE, joined, "The first long line here.\n\nAnd a second one.\n\nLast.\n", ["The first long line here. And a second one.", "Last."]);
  both(BASE, joined, "The first line here.\n\nAnd a short second one.\n\nLast.\n", ["The first line here. And a short second one.", "Last."]);
  both(BASE, joined, "The first long line here.\n\nAnd a short second one.\n\nLast line.\n", ["The first long line here. And a short second one.", "Last line."]);
  // A line of theirs between the two: it stays a line, after the joined one.
  const r = merge(BASE, "The first line here. And a short second one.\n\nLast.\n", "The first line here.\n\nNew.\n\nAnd a second one, theirs.\n\nLast.\n");
  assert.deepEqual([r.lines, r.told], [["The first line here. And a short second one, theirs.", "New.", "Last."], []]);
});

test("one side splits a line, the other joins it to the line above, or splits it at the same place", () => {
  both(BASE, "The first line here.\n\nAnd a\n\nsecond one.\n\nLast.\n", "The first line here. And a second one.\n\nLast.\n", ["The first line here. And a", "second one.", "Last."]);
  both(BASE, "The first\n\nline here.\n\nAnd a second one.\n\nLast.\n", "The first\n\nline here.\n\nAnd a second one.\n\nLast.\n", ["The first", "line here.", "And a second one.", "Last."]);
});

test("the same words changed while a line was joined: both are kept whole, and it is said", () => {
  const r = merge(BASE, "The first line here. And a third one.\n\nLast.\n", "The first line here.\n\nAnd a fourth one.\n\nLast.\n");
  assert.deepEqual(r.lines, ["The first line here. And a third one.", "The first line here.", "And a fourth one.", "Last."]);
  assert.equal(r.told.length, 2);
});

test("a paragraph they wrote anew doesn't get a word of mine in the middle of it", () => {
  const r = merge("We ship the app soon.\n", "We ship the new app soon.\n", "Nothing goes out before June.\n");
  assert.deepEqual(r.lines, ["We ship the new app soon.", "Nothing goes out before June."]);
  assert.equal(r.told.length, 1);
});

test("a word at the end of a line from each side: no letters they have in common are shared", () => {
  assert.equal(merge("We run\n", "We run  test\n", "We run  best\n").lines.join("|").replace(/ +/g, " "), "We run best test");
  assert.deepEqual(merge("One two\n", "One two three\n", "One two three four\n").lines, ["One two three four"]);
});

test("a space typed at the end of a line is no change: theirs comes in as it is, and code keeps its spaces", () => {
  const mine = page("One two\n\nThree\n");
  mine[0].inl = [{ text: "One two " }];
  const r = merge3(parseDoc("One two\n\nThree\n"), mine, parseDoc("One 2\n\nThree\n"));
  assert.deepEqual([r.blocks.map(plainOf), r.conflicts.length], [["One 2", "Three"], 0]);
  assert.deepEqual(merge("```\na\n```\n", "```\na\n```\n", "```\na  \n```\n").lines, ["a  "]);
});

// ---------- Markdown: a text nobody edited is the same text

const same = (md) => assert.equal(serializeDoc(parseDoc(md)), md, JSON.stringify(md));
test("a comment on words an older version read with other space between them is still on them", () => {
  const blocks = parseDoc("* **length(string)**<br />\n  Calculates the length of a string.\n\nOther words.\n");
  const at = locateSpan(blocks, { quote: "length(string) Calculates the length of a string.", before: "", after: "", hint: 0, blockText: "length(string) Calculates the" });
  assert.equal(at?.bi, 0);
  assert.match(plainOf(blocks[0]).slice(at.start, at.end), /^length.*string\.$/s);
  assert.equal(locateSpan(blocks, { quote: "length(string) Counts the length", before: "", after: "", hint: 0 }), null);
});

test("blocks that stand right under each other stay so, also after an edit further down", () => {
  for (const md of ["# Title\nWords right under it.\n- a\n- b\n\nMore.\n", "**Scores:**\n- A\n- B\n", "<!-- note -->\n[![x](https://a.io/b.png)](https://a.io)\n<!-- end -->\n", "- item\n  ```js\n  a = 1\n  ```\n- next\n", "Words\n| a | b |\n| --- | --- |\n| 1 | 2 |\nafter\n"]) {
    same(md);
    const blocks = parseDoc(md + "\nlast\n");
    Object.assign(blocks.at(-1), { inl: [{ text: "edited" }], raw: null, dirty: true });
    assert.equal(serializeDoc(blocks), md + "\nedited\n");
  }
  // The block above is edited: an empty line comes between, and words that were set in under it don't become code.
  const blocks = parseDoc("> a quote\n    goes on here\n");
  Object.assign(blocks[0], { inl: [{ text: "edited" }], raw: null, dirty: true });
  assert.deepEqual(parseDoc(serializeDoc(blocks)).map((b) => [b.type, plainOf(b)]), [["quote", "edited"], ["p", "goes on here"]]);
});

test("a toggle or code nobody closed doesn't grow at every save, words after </details> aren't doubled, a list may start at 0", () => {
  for (const md of ["<details><summary>s</summary>\n\nwords\n", "```js\nnever closed\n", " 0. zero\n 1. one\n"]) same(md);
  const md = "<details><summary>s</summary>in</details>== \n", once = serializeDoc(parseDoc(md));
  assert.deepEqual(parseDoc(once).map(blockKey), parseDoc(md).map(blockKey));
  assert.equal(serializeDoc(parseDoc(once)), once);
  const list = parseDoc("0. zero\n1. one\n");
  for (const b of list) b.raw = null;
  assert.equal(serializeDoc(list), "0. zero\n1. one\n");
});

test("a long paragraph pasted over a long list, or a list joined into one: the other side's change merges in quickly", () => {
  const W = "Rent for the shop in Leiden goes up this year and the lamps are paid by the owner".split(" "), line = (i, n) => Array.from({ length: n }, (_, k) => W[(i * 7 + k * 5) % W.length]).join(" ");
  const list = Array.from({ length: 3000 }, (_, i) => `${line(i, 2)} ${i}`), long = Array.from({ length: 1700 }, (_, i) => line(i, 12)).join(" "), D = (l) => parseDoc(`${l.join("\n\n")}\n`);
  for (const [what, was, now] of [["a paragraph over a list", list, [long]], ["the list joined", list, [list.join(" ")]], ["cut into a list", [list.join(" ")], list]]) {
    const a = D(was), mine = D([...was, "Mine at the end"]), theirs = D(now), t0 = process.cpuUsage().user, { blocks } = merge3(a, mine, theirs), ms = (process.cpuUsage().user - t0) / 1000;
    assert.ok(ms < 2500, `${what}: ${Math.round(ms)} ms`);
    assert.equal(plainOf(blocks.at(-1)), "Mine at the end", what);
    assert.ok(blocks.map(plainOf).join("\n").includes(now[0]), what);
  }
});
