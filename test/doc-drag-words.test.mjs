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
