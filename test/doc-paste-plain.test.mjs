// Text pasted with only text/plain (a terminal, a .txt, a plain email): Markdown when it is Markdown, else its words as
// they are written, a paragraph a line, nothing read into its asterisks, backslashes or angle brackets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";
import { looksLikeMarkdown, plainOf } from "../viewer/doc-md.js";
import { setTimeout as wait } from "node:timers/promises";

const paste = (d, text) => fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? text : ""), files: [] } });
const words = (d) => d.E.blocks.map((b, i) => `${b.type}:${d.words(i)}`);

test("plain words keep their asterisks, backslashes and brackets, and say so the same after a save", () => {
  const d = openDoc("Note: (end)\n");
  d.caret(0, 6);
  paste(d, "Total 2*3*4 = 24 and *not italic* here, C:\\Users\\dev and \\*, <https://x.example> ");
  assert.deepEqual(words(d), ["p:Note: Total 2*3*4 = 24 and *not italic* here, C:\\Users\\dev and \\*, <https://x.example> (end)"]);
  const again = openDoc(d.md());
  assert.deepEqual(words(again), words(d));
});

test("plain lines stay lines: an address, Windows line ends, tabs; # and 1. at a line's start in plain words too", () => {
  const d = openDoc("\n");
  d.caret(0, 0);
  paste(d, "Quillmoor Retail Ltd\r\n12 Canal Street\r\n3511 AB Utrecht\r\n");
  assert.deepEqual(words(d), ["p:Quillmoor Retail Ltd", "p:12 Canal Street", "p:3511 AB Utrecht"]);
  const t = openDoc("\n");
  t.caret(0, 0);
  paste(t, "a\tb\nc\td");
  assert.deepEqual(words(t), ["p:a\tb", "p:c\td"]);
  assert.deepEqual(words(openDoc(t.md())), words(t));
});

test("Markdown pasted as plain text is still read as Markdown", () => {
  for (const md of ["# Title\n\nWords", "- one\n- two", "Some **bold** words", "See [the site](https://example.com)", "Run `npm test` first", "| a | b |\n|---|---|\n| 1 | 2 |", "```js\nx()\n```", "1) first\n2) second"]) assert.ok(looksLikeMarkdown(md), md);
  for (const plain of ["Total 2*3*4 = 24", "C:\\Users\\dev", "Dear Ana,\nThanks for the call.\nBest, Ben", "x < y and y > z", "a_b_c snake_case"]) assert.ok(!looksLikeMarkdown(plain), plain);
  const d = openDoc("\n");
  d.caret(0, 0);
  paste(d, "# Plan\n\n- one\n- **two**");
  assert.deepEqual(words(d).slice(0, 3), ["h1:Plan", "bullet:one", "bullet:two"]);
});

test("a long paste: a line says it takes a few seconds before the work holds the page, then it is all there", async () => {
  const d = openDoc("Start\n");
  d.caret(0, 5);
  const lines = Array.from({ length: 12000 }, (_, i) => `Line ${i + 1} of the made-up field notes, with enough words to be long`);
  paste(d, "\n" + lines.join("\n"));
  assert.deepEqual(d.said(), ["Bringing in a long page: a few seconds"]);
  assert.equal(d.E.blocks.length, 1, "nothing yet: the line is drawn first");
  for (let i = 0; i < 100 && d.E.blocks.length < 12000; i++) await wait(20);
  assert.equal(d.words(d.E.blocks.length - 1), lines.at(-1));
  assert.ok(d.E.blocks.length >= 12000, String(d.E.blocks.length));
  // the browser lays out only the lines near the view (doc.css .long); a short doc is drawn whole
  assert.ok(d.root.classList.contains("long"), "a long doc");
  assert.ok(!openDoc("Start\n").root.classList.contains("long"), "a short one isn't");
});

test("⌘⇧V pastes the words exactly as written: no Markdown read into them, no look from a web page", () => {
  const d = openDoc("x\n");
  d.caret(0, 1);
  fire(d.root, "keydown", { key: "V", metaKey: true, shiftKey: true });
  paste(d, "Totals for **Q1**\n# not a heading");
  assert.deepEqual(d.E.blocks.map((b) => [b.type, plainOf(b)]), [["p", "xTotals for **Q1**"], ["p", "# not a heading"]]);
  // the next paste, a plain ⌘V, reads its look again
  d.caret(1, 0);
  paste(d, "Some **bold** words");
  assert.match(d.md(), /^Some \*\*bold\*\* words/m);
});
