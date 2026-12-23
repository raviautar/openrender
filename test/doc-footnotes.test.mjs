// Footnotes in the editor: the number at the foot goes back to where it is cited; deleting the only mark in the text
// takes its note away in the same step (Undo brings both back), so a new one is "1" again and not a second "1"; a note an
// agent wrote without a mark stays, with a dash instead of a number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick } from "./doc-dom.mjs";

const notes = (d) => d.E.blocks.filter((b) => b.type === "footnote").map((b) => b.fid);
const shown = (d) => [...d.root.querySelectorAll(".fnref")].map((x) => x.textContent.replace("Footnote ", ""));

test("deleting a footnote's only mark takes its note too, Undo brings both back, and a new one is 1", () => {
  const d = openDoc("One[^a] two.\n\n[^a]: Note A\n");
  assert.deepEqual(notes(d), ["a"]);
  d.E.setSel({ bid: d.E.blocks[0].id, off: 4 });
  d.input("deleteContentBackward");
  assert.doesNotMatch(d.md(), /\[\^a\]/, d.md());
  assert.deepEqual(notes(d), [], "the note went with its mark");
  d.E.undo();
  assert.match(d.md(), /One\[\^a\] two\.\n\n\[\^a\]: Note A/, d.md());
  d.E.redo();
  d.caret(0, 3); d.bars.run("footnote");
  assert.deepEqual(shown(d), ["1"]);
  assert.equal(notes(d).length, 1, "one note, not an old 1 and a new 1");
});

test("a note cited twice stays while one mark is left; one an agent wrote without a mark stays, with a dash", () => {
  const d = openDoc("One[^a] two[^a].\n\n[^a]: Note A\n\n[^z]: An end note\n");
  d.E.setSel({ bid: d.E.blocks[0].id, off: 4 });
  d.input("deleteContentBackward");
  assert.match(d.md(), /^One two\[\^a\]\./, d.md());
  assert.deepEqual(notes(d), ["a", "z"]);
  d.caret(0, 1); d.type("x");
  assert.deepEqual(notes(d), ["a", "z"]);
  const marks = [...d.root.querySelectorAll('.blk[data-type="footnote"] .mk.fn')].map((x) => x.textContent);
  assert.deepEqual(marks, ["1", "–"]);
});

test("the number at the foot goes back to where it is cited", async () => {
  const d = openDoc("First line.\n\nOne[^a] two.\n\n[^a]: Note A\n");
  const mk = d.root.querySelector('.blk[data-type="footnote"] .mk.fn');
  fire(mk, "click");
  await tick(10);
  const s = d.E.getSel();
  assert.equal(d.E.indexOf(s.a.bid), 1, "the caret in the line that cites it");
  assert.equal(s.a.off, 4, "right after the mark");
});
