// A developer's README (made up, test/fixtures/readme-made-up.md) pasted into an empty doc, edited in two places, then
// written out: every line comes back as it went in, in its order, apart from the two edits. Bullets written with *,
// emphasis with *, a table's rule row, an <https://…> link, a two-line quote and <details> stay as they were written.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openDoc, fire } from "./doc-dom.mjs";

const README = fs.readFileSync(new URL("./fixtures/readme-made-up.md", import.meta.url), "utf8");
const paste = (d, text) => fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? text : ""), files: [] } });

test("a README pasted into an empty doc comes back out line for line", () => {
  const d = openDoc("");
  d.caret(0, 0);
  paste(d, README);
  assert.equal(d.md(), README);
});

test("a README pasted, then a word and a line of code added: only those two lines differ", () => {
  const d = openDoc("");
  d.caret(0, 0);
  paste(d, README);
  const para = d.E.blocks.findIndex((b, i) => b.type === "p" && /^Jobs are plain/.test(d.words(i)));
  d.E.insertTextAt({ a: { bid: d.E.blocks[para].id, off: 14 }, f: { bid: d.E.blocks[para].id, off: 14 }, collapsed: true }, " JSON");
  const code = d.E.blocks.find((b) => b.type === "code" && /pool\.add/.test(b.text));
  d.E.insertTextAt({ a: { bid: code.id, off: code.text.length }, f: { bid: code.id, off: code.text.length }, collapsed: true }, "\nawait pool.drain();");
  const want = README.replace("Jobs are plain objects.", "Jobs are plain JSON objects.").replace("width: 640 });\n```", "width: 640 });\nawait pool.drain();\n```");
  assert.equal(d.md(), want);
});

test("pasted in the middle of a line: the words after the caret end up after the pasted part, and it is written anew", () => {
  const d = openDoc("Before after.\n");
  d.caret(0, 7);
  paste(d, "one\n\n* two\n* three\n\nfour *five*");
  // The list as it was written; the last line joined the words after the caret, so it is written anew.
  assert.equal(d.md(), "Before one\n\n* two\n* three\n\nfour <i>five</i>after.\n");
});

test("the Markdown export of that README is the README, <details> and all", async () => {
  const { parseDoc, serializeDoc } = await import("../viewer/doc-md.js");
  const { plainMarkdown } = await import("../viewer/doc-text.js");
  assert.equal(serializeDoc(plainMarkdown(parseDoc(README), { origin: "http://example.com" })), README);
});
