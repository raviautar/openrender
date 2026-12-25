// Lists, tables, footnotes and folds by keys, as a writer used to Google Docs and Word expects them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openDoc, fire, tick, document } from "./doc-dom.mjs";
const APP = new URL("..", import.meta.url).pathname;

// The browser typing: beforeinput, the letter in the text at the caret when the page leaves it, then input.
function type(d, text) {
  for (const ch of text) {
    if (d.input("insertText", ch).defaultPrevented) continue;
    const s = document.getSelection(), r = s.getRangeAt(0);
    let n = r.startContainer, o = r.startOffset;
    if (n.nodeType !== 3) { const t = document.createTextNode(""); n.insertBefore(t, n.childNodes[o] || null); n = t; o = 0; }
    n.data = n.data.slice(0, o) + ch + n.data.slice(o);
    s.setBaseAndExtent(n, o + 1, n, o + 1);
    fire(d.root, "input", { inputType: "insertText", data: ch });
  }
}
const rows = (d, i = 0) => d.E.blocks[i].rows.map((r) => r.map((c) => c.map((x) => x.text || "").join("")).join("|"));

test('"1. ", "- " and "> " make a list or a quote, and one Undo right after gives the typed marks back as words', () => {
  for (const [mark, kind] of [["1. ", "number"], ["- ", "bullet"], ["* ", "bullet"], ["> ", "quote"]]) {
    const d = openDoc("x\n");
    d.caret(0, 1); d.input("insertParagraph"); type(d, mark);
    assert.equal(d.E.blocks[1].type, kind);
    d.E.undo();
    assert.equal(d.words(1), mark, `${mark}: the marks stay as words`);
    assert.equal(d.E.blocks[1].type, "p");
    type(d, "w");
    assert.equal(d.words(1), mark + "w", "the caret is after them");
  }
});

test("Return twice in a table's last cell leaves the table on a new empty line; the line under it keeps its words", () => {
  const d = openDoc("| a | b |\n| --- | --- |\n| 1 | 2 |\n\nAfter\n");
  d.E.caret(d.E.blocks[0].id, 1, [1, 1]);
  d.input("insertParagraph"); d.input("insertParagraph");
  type(d, "New");
  assert.deepEqual(d.E.blocks.map((b) => b.type), ["table", "p", "p"]);
  assert.deepEqual([d.words(1), d.words(2)], ["New", "After"]);
  assert.deepEqual(rows(d), ["a|b", "1|2"]);
});

test("Backspace over cells of a table empties them; the rows stay", () => {
  const d = openDoc("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n");
  d.E.setSel({ bid: d.E.blocks[0].id, off: 0, cell: [1, 0] }, { bid: d.E.blocks[0].id, off: 1, cell: [1, 1] });
  d.back();
  assert.deepEqual(rows(d), ["a|b", "|", "3|4"]);
  d.E.undo();
  assert.deepEqual(rows(d), ["a|b", "1|2", "3|4"]);
});

test("one Undo after a footnote is added takes away both its number and its note", () => {
  const d = openDoc("One two.\n");
  d.caret(0, 3); d.bars.run("footnote");
  assert.equal(d.md(), "One[^1] two.\n\n[^1]:\n");
  d.E.undo();
  assert.equal(d.md(), "One two.\n");
});

test("a folded section is printed: what a folded heading hides shows on paper, a closed toggle stays closed", () => {
  const d = openDoc("# One\n\na\n\n<details>\n<summary>T</summary>\n\nb\n\n</details>\n\n# Two\n");
  const el = (i) => d.E.els.get(d.E.blocks[i].id);
  d.E.setOpen(d.E.blocks[2], false);
  d.caret(0, 3); fire(d.root, "keydown", { key: "Enter", code: "", metaKey: true, altKey: true });
  assert.ok(el(1).classList.contains("hidden") && el(3).classList.contains("hidden"));
  assert.ok(el(1).classList.contains("by-fold"), "a: hidden by the fold only");
  assert.ok(!el(3).classList.contains("by-fold"), "b: inside a closed toggle");
  const css = readFileSync(APP + "viewer/doc.css", "utf8");
  assert.match(css, /@media not print \{ \.doc-blocks \.hidden\.by-fold \{ display: none !important; \} \}/);
});

test("⌘↵ puts a page break at the caret and ⌥⌘F a footnote, as in Google Docs and Word; ⌘↵ still ticks a to-do", async () => {
  const d = openDoc("One two\n\n- [ ] task\n");
  d.caret(0, 3); fire(d.root, "keydown", { key: "Enter", code: "Enter", metaKey: true });
  assert.deepEqual(d.E.blocks.map((b) => b.type + (b.page ? "-page" : "")), ["p", "divider-page", "p", "check"]);
  await tick(5);
  d.caret(0, 3); await tick(5);
  fire(d.root, "keydown", { key: "ƒ", code: "KeyF", metaKey: true, altKey: true });
  assert.match(d.md(), /^One\[\^1\]/);
  assert.equal(d.E.blocks.at(-1).type, "footnote");
  const t = d.E.blocks.findIndex((b) => b.type === "check");
  d.caret(t, 2); fire(d.root, "keydown", { key: "Enter", code: "Enter", metaKey: true });
  assert.equal(d.E.blocks[t].checked, true);
});

test("Backspace at the start of a heading under a line of words joins it to that line; at the top it becomes text", () => {
  const d = openDoc("Above it.\n\n## Head\n\nAfter.\n");
  d.caret(1, 0); d.back();
  assert.equal(d.md(), "Above it.Head\n\nAfter.\n");
  d.E.undo();
  assert.equal(d.md(), "Above it.\n\n## Head\n\nAfter.\n");
  const t = openDoc("## Top\n\nNext.\n");
  t.caret(0, 0); t.back();
  assert.equal(t.md(), "Top\n\nNext.\n");
});
