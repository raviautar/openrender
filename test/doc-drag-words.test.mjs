// Words dragged with the mouse, as in Google Docs and Word: moved where they are let go (Option held: copied there),
// one Undo puts them back. The browser's own halves (deleteByDrag, insertFromDrop) are done by the editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";

const box = () => { const data = {}; return { setData: (k, v) => { data[k] = v; }, getData: (k) => data[k] || "", files: [], types: [] }; };
// Where line i, n characters in, is, as a range the browser gives for a drop.
function placeAt(d, i, n) { d.caret(i, n); const r = getSelection().getRangeAt(0); return { startContainer: r.startContainer, startOffset: r.startOffset, endContainer: r.startContainer, endOffset: r.startOffset }; }
function dragWords(d, [i, n, j, m], [ti, tn], { copy = false } = {}) {
  const to = placeAt(d, ti, tn);
  d.select(i, n, j, m);
  const dt = box();
  fire(d.root, "dragstart", { dataTransfer: dt });
  if (!copy) assert.ok(d.input("deleteByDrag").defaultPrevented);
  const e = d.input("insertFromDrop", null, { dataTransfer: dt, getTargetRanges: () => [to] });
  fire(d.root, "dragend", {});
  return e;
}

test("words dragged later in their line move there, and one Undo puts them back", () => {
  const md = "The quick brown fox jumps\n";
  const d = openDoc(md);
  assert.ok(dragWords(d, [0, 4, 0, 10], [0, 20]).defaultPrevented);
  assert.equal(d.words(0), "The brown fox quick jumps");
  d.E.undo();
  assert.equal(d.md(), md);
});

test("a whole word dragged takes its space along and gets one where it lands (Word's smart spaces)", () => {
  const d = openDoc("Alpha beta gamma\n\nOne two\n");
  dragWords(d, [0, 11, 0, 16], [0, 0]);
  assert.equal(d.words(0), "gamma Alpha beta");
  dragWords(d, [0, 0, 0, 5], [1, 4]);
  assert.equal(d.words(0), "Alpha beta");
  assert.equal(d.words(1), "One gamma two");
  d.E.undo();
  assert.equal(d.words(0), "gamma Alpha beta");
  assert.equal(d.words(1), "One two");
});

test("bold words keep their look when moved; let go inside themselves, nothing changes", () => {
  const d = openDoc("Pay **now** or later\n");
  dragWords(d, [0, 4, 0, 7], [0, 16]);
  assert.equal(d.md().trim(), "Pay or later **now**");
  const was = d.md();
  dragWords(d, [0, 4, 0, 10], [0, 6]);
  assert.equal(d.md(), was);
});

test("a word let go right beside itself stays where it is", () => {
  const d = openDoc("Red and blue\n");
  dragWords(d, [0, 4, 0, 7], [0, 3]);
  assert.equal(d.words(0), "Red and blue");
});

test("with Option held (no take-out), the words are copied where they're let go", () => {
  const d = openDoc("Red and blue\n");
  dragWords(d, [0, 0, 0, 3], [0, 12], { copy: true });
  assert.equal(d.words(0), "Red and blueRed");
});

test("whole lines dragged move as lines: below the line let go at its end, above it at its start; one Undo", () => {
  const md = "First\n\nSecond\n\nThird\n";
  const d = openDoc(md);
  dragWords(d, [0, 0, 1, 6], [2, 5]);
  assert.deepEqual(d.E.blocks.map((b, i) => d.words(i)), ["Third", "First", "Second"]);
  d.E.undo();
  assert.equal(d.md(), md);
  dragWords(d, [1, 0, 2, 5], [0, 0]);
  assert.deepEqual(d.E.blocks.map((b, i) => d.words(i)), ["Second", "Third", "First"]);
  // One whole line on its own is its words, as in Word: they go into the line where they're let go.
  dragWords(d, [2, 0, 2, 5], [0, 0]);
  assert.deepEqual(d.E.blocks.map((b, i) => d.words(i)), ["First Second", "Third", ""]);
});

test("words across two lines dragged to a third line go there, one Undo; let go inside them, a word why", () => {
  const md = "Alpha beta\n\nOne two\n\nEnd\n";
  const d = openDoc(md);
  dragWords(d, [0, 6, 1, 3], [2, 3]);
  assert.deepEqual(d.E.blocks.map((b, i) => d.words(i)), ["Alpha  two", "Endbeta", "One"]);
  d.E.undo();
  assert.equal(d.md(), md);
  dragWords(d, [0, 6, 1, 3], [1, 5]);
  assert.equal(d.md(), md);
  assert.ok(d.said().some((t) => /Let go outside/.test(t)));
});

test("while suggesting, a drop is still refused with a word why", () => {
  const d = openDoc("Red and blue\n");
  d.D.mode = "suggest";
  const to = placeAt(d, 0, 12);
  d.select(0, 0, 0, 3);
  fire(d.root, "dragstart", { dataTransfer: box() });
  d.input("deleteByDrag");
  d.input("insertFromDrop", null, { dataTransfer: box(), getTargetRanges: () => [to] });
  assert.equal(d.words(0), "Red and blue");
  assert.ok(d.said().some((t) => /Switch to Editing to move words/.test(t)));
});

test("a line with a note mark moved above another: the notes are listed in their new number order, one Undo", () => {
  const md = "First line.[^x]\n\nSecond line.[^y]\n\n[^x]: Why it is so.\n\n[^y]: An example.\n";
  const d = openDoc(md);
  d.caret(1, 3);
  d.key("ArrowUp", { ctrlKey: true, shiftKey: true });
  const out = d.md();
  assert.ok(out.indexOf("Second line.") < out.indexOf("First line."), out);
  assert.ok(out.indexOf("[^y]: An example.") < out.indexOf("[^x]: Why it is so."), out);
  d.E.undo();
  assert.equal(d.md(), md);
});

// Points anywhere, a table's cell too: [line, offset] or [line, [row, column], offset].
const pt = (d, [i, x, y]) => (Array.isArray(x) ? { bid: d.E.blocks[i].id, cell: x, off: y } : { bid: d.E.blocks[i].id, off: x });
function dragTo(d, a, f, to, meanwhile = null) {
  d.E.setSel(pt(d, a), pt(d, f));
  const dt = box();
  fire(d.root, "dragstart", { dataTransfer: dt });
  meanwhile?.();
  d.E.setSel(pt(d, to)); const r = getSelection().getRangeAt(0), at = { startContainer: r.startContainer, startOffset: r.startOffset };
  d.input("deleteByDrag");
  d.input("insertFromDrop", null, { dataTransfer: dt, getTargetRanges: () => [at] });
  fire(d.root, "dragend", {});
}
const TABLE = "| Item | Jan |\n| --- | --- |\n| Rent [lease](https://example.com) | 900 |\n| Paint @2026-05-06 | 40 |\n";

test("words with a date or a link go into a table's cell, and from cell to cell, as they are", () => {
  const d = openDoc(`Due @2026-07-08 at noon\n\n${TABLE}`);
  dragTo(d, [0, 0], [0, 5], [1, [1, 1], 0]);
  assert.deepEqual(d.E.blocks[1].rows[1][1].map((r) => r.value || r.text), ["Due ", "2026-07-08", "900"]);
  assert.equal(d.E.blocks[1].rows[1][1][1].atom, "date");
  d.E.undo();
  dragTo(d, [1, [1, 0], 5], [1, [1, 0], 10], [1, [2, 1], 2]);
  assert.match(d.md(), /\| Rent \| 900 \|\n\| Paint @2026-05-06 \| 40 \[lease\]\(https:\/\/example\.com\) \|/);
  // and out of the table, to a line
  dragTo(d, [1, [2, 0], 0], [1, [2, 0], 7], [0, 0]);
  assert.match(d.md(), /^Paint @2026-05-06 ?Due @2026-07-08 at noon\n/);
});

test("somebody else's change to the line while its words are dragged: nothing moves, and it says why", () => {
  const d = openDoc("Rent is 900 a month\n\nEnd\n");
  dragTo(d, [0, 8], [0, 11], [1, 3], () => { const next = d.E.blocks.map((b) => ({ ...b })); next[0] = { ...next[0], inl: [{ text: "The new rent is 900 a month" }], raw: null }; d.E.replaceKeepingCaret(next); });
  assert.equal(d.words(0), "The new rent is 900 a month");
  assert.equal(d.words(1), "End");
  assert.ok(d.said().some((t) => /changed while you dragged/.test(t)));
});

test("a part of a table isn't doubled or lost by a drag", () => {
  const md = `First line\n\n${TABLE}\nEnd\n`, d = openDoc(md), was = d.md();
  dragTo(d, [0, 6], [1, [1, 0], 4], [2, 3]);
  assert.equal(d.md(), was);
  dragTo(d, [1, [1, 1], 0], [1, [2, 1], 2], [2, 3]);
  assert.equal(d.md(), was);
});

test("a selection that ends inside code takes out what is selected; the rest of the code stays", () => {
  const d = openDoc("Alpha beta\n\n```\none two\n```\n");
  d.E.setSel(pt(d, [0, 5]), pt(d, [1, 4]));
  d.input("deleteContentBackward");
  assert.equal(d.md(), "Alpha\n\n```\ntwo\n```\n");
});

test("a picture or a table put in while the caret is in a note goes in before the notes, which stay at the end", () => {
  const d = openDoc("Words.[^a]\n\nMore words.\n\n[^a]: A note.\n");
  const note = d.E.blocks.findIndex((b) => b.type === "footnote");
  d.caret(note, 3);
  d.E.insertBlocks?.([{ type: "divider", indent: 0, attrs: {} }]);
  const types = d.E.blocks.map((b) => b.type);
  assert.equal(types.at(-1), "footnote", types.join(","));
  assert.ok(types.indexOf("divider") > -1 && types.indexOf("divider") < types.indexOf("footnote"), types.join(","));
});
