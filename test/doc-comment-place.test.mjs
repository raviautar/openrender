// A comment in a doc keeps its own words after a reload when lines are put in or taken out above it, also when the
// same words stand in another line (viewer/doc-side.js decorate, doc-edits.js locate). Its own line doesn't change, so
// only where that line is changed; the saved place has to follow, or a reload puts the comment on the other copy.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick } from "./doc-dom.mjs";
import { anchorSpan, locateSpan } from "../viewer/doc-edits.js";
import { parseDoc } from "../viewer/doc-md.js";

const on = (md, bi, start, bi2, end, id = "c1") => ({
  id, resolved: false, anchor: { tab: "t1", ...anchorSpan(parseDoc(md), bi, start, bi2, end) },
  messages: [{ id: "m1", author: { name: "Pat", kind: "person" }, text: "Which ones?", at: new Date().toISOString() }],
});
const marked = (d, id) => d.root.querySelectorAll(`.dm.cm[data-thread="${id}"]`).map((x) => x.textContent);
// Where the comment lands when the page is opened again: the doc as saved, the comment as saved.
const reload = (d, id = "c1") => locateSpan(parseDoc(d.md()), d.threads.thread(id).anchor);
const write = (d, i, n, text) => { const b = d.E.blocks[i]; d.E.insertTextAt({ a: { bid: b.id, off: n }, f: { bid: b.id, off: n } }, text); d.side.refresh(); };
const enter = (d, i, n) => { d.caret(i, n); d.input("insertParagraph"); d.side.refresh(); };

test("the same words typed as a new line above a commented line: after a reload the comment is still on its own line", async () => {
  const md = "Plan\n\n- Tomatoes in the south bed\n- Beans along the fence\n- Herbs by the shed\n";
  const d = openDoc(md, { comments: [on(md, 2, 0, 2, 21)] });
  assert.deepEqual(marked(d, "c1"), ["Beans along the fence"]);
  // Typed at the start of the line above, then Return: a new line with the same words, above the commented one.
  write(d, 1, 0, "Beans along the fence");
  enter(d, 1, 21);
  assert.equal(d.words(1), "Beans along the fence");
  assert.equal(d.words(3), "Beans along the fence");
  assert.equal(d.root.querySelector('[data-thread="c1"]').closest(".blk").dataset.bid, d.E.blocks[3].id, "on its own line while the page is open");
  await tick(1300);
  assert.equal(reload(d)?.bi, 3, "and after a reload");
});

test("lines taken out above a commented line, with the same words higher up: a reload keeps it on its own line", async () => {
  const md = "Intro\n\nBeans along the fence\n\nOne\n\nTwo\n\nThree\n\nFour\n\nBeans along the fence\n";
  const d = openDoc(md, { comments: [on(md, 6, 0, 6, 21)] });
  for (let k = 0; k < 4; k++) { d.E.removeBlock(d.E.blocks[2].id); d.side.refresh(); }
  assert.equal(d.root.querySelector('[data-thread="c1"]').closest(".blk").dataset.bid, d.E.blocks[2].id);
  await tick(1300);
  assert.equal(reload(d)?.bi, 2);
});

test("a comment over two lines follows lines put in above it, and nothing is saved while nothing moved", async () => {
  const md = "Top\n\nSame first line\n\nSame last line\n\nEnd\n";
  const d = openDoc(md, { comments: [on(md, 1, 5, 2, 9)] });
  d.side.refresh(); await tick(1300);
  assert.equal(d.sent.length, 0, "a redraw with nothing moved sends nothing");
  const P = (t) => ({ type: "p", inl: [{ text: t }], indent: 0, attrs: {} });
  d.E.caret(d.E.blocks[1].id, 0); d.E.insertBlocks([P("Same first line"), P("Same last line")]); d.side.refresh();
  assert.deepEqual([1, 2, 3, 4].map((i) => d.words(i)), ["Same first line", "Same last line", "Same first line", "Same last line"]);
  assert.deepEqual(marked(d, "c1"), ["first line", "Same last"]);
  await tick(1300);
  const at = reload(d);
  assert.deepEqual([at?.bi, at?.bi2], [3, 4]);
});
