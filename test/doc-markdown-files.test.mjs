// A Markdown file's own ways stay its own after an edit (LOG Docs 9f): a list numbered 1) 2), and reference links
// [text][ref], [ref][] and [ref] with their [ref]: definitions, which are links on the page and in the HTML.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, docHtml } from "../viewer/doc-md.js";

const edited = (blocks, k, inl) => blocks.map((b, i) => (i === k ? { ...b, inl, raw: null, dirty: true } : b));

test("a list numbered 1) is written with ) after an edit, a new item too, and shows 1) in the HTML", () => {
  const b = parseDoc("1) one\n2) two\n\nText.\n");
  assert.equal(serializeDoc(edited(b, 0, [{ text: "one more" }])), "1) one more\n2) two\n\nText.\n");
  const added = [...b.slice(0, 2), { type: "number", inl: [{ text: "three" }], attrs: {}, indent: 0 }, ...b.slice(2)];
  assert.equal(serializeDoc(added), "1) one\n2) two\n3) three\n\nText.\n");
  assert.match(docHtml(b), /<ol class="paren">/);
  assert.equal(serializeDoc(edited(parseDoc("1. a\n2. b\n"), 0, [{ text: "A" }])), "1. A\n2. b\n");
});

test("reference links are links, and are written as they were; an address changed since is written out in full", () => {
  const md = "See [the docs][d] and [d][], [d]. Also [Text][D2].\n\n[d]: https://e.com/docs (The docs)\n[d2]: <https://e.com/two>\n";
  const b = parseDoc(md), links = b[0].inl.filter((r) => r.link);
  assert.deepEqual(links.map((r) => [r.text, r.link, r.tip ?? null]), [["the docs", "https://e.com/docs", "The docs"], ["d", "https://e.com/docs", "The docs"], ["d", "https://e.com/docs", "The docs"], ["Text", "https://e.com/two", null]]);
  assert.match(docHtml(b), /See <a href="https:\/\/e\.com\/docs" title="The docs">the docs<\/a>/);
  // Words around them changed: the links are written as the file wrote them.
  const inl = b[0].inl.map((r, i) => (i === 0 ? { ...r, text: "Read " } : r));
  assert.equal(serializeDoc(edited(b, 0, inl)), md.replace("See ", "Read "));
  // The address of one changed on the page: that one is written out, so it isn't sent back to the old one.
  const moved = b[0].inl.map((r) => (r.text === "the docs" ? { ...r, link: "https://e.com/new" } : r));
  assert.match(serializeDoc(edited(b, 0, moved)), /^See \[the docs\]\(https:\/\/e\.com\/new "The docs"\) and \[d\]\[\], \[d\]\./);
  // Without a definition they stay the words they are.
  assert.ok(parseDoc("[text][nope] and [nope]\n")[0].inl.every((r) => !r.link));
});
