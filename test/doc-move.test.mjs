// Minutes taken live: a line or block moves one place up or down by Cmd+Shift+Up and Down (Ctrl+Shift elsewhere) and
// by Move up and Move down in its block menu; a list item takes its own items along, a table's row moves within the
// table under its header, the caret goes along, Undo takes it back, and while suggesting it says why not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick } from "./doc-dom.mjs";
import { document } from "./doc-dom.mjs";

const up = (d) => d.key("ArrowUp", { metaKey: true, shiftKey: true });
const down = (d) => d.key("ArrowDown", { metaKey: true, shiftKey: true });

test("Cmd+Shift+Up and Down move the line, the caret goes along, and Undo puts it back", async () => {
  const d = openDoc("First line\n\nSecond line\n\nThird line\n");
  d.caret(0, 3);
  down(d);
  assert.equal(d.md(), "Second line\n\nFirst line\n\nThird line\n");
  assert.deepEqual([d.E.getSel().a.bid, d.E.getSel().a.off], [d.E.blocks[1].id, 3]);
  down(d);
  assert.equal(d.md(), "Second line\n\nThird line\n\nFirst line\n");
  down(d);                                                     // at the end already: nothing
  assert.equal(d.md(), "Second line\n\nThird line\n\nFirst line\n");
  up(d);
  assert.equal(d.md(), "Second line\n\nFirst line\n\nThird line\n");
  d.E.undo();
  assert.equal(d.md(), "Second line\n\nThird line\n\nFirst line\n");
  // Ctrl+Shift does the same.
  d.caret(2, 0);
  d.key("ArrowUp", { ctrlKey: true, shiftKey: true });
  assert.equal(d.md(), "Second line\n\nFirst line\n\nThird line\n");
});

test("a list item moves with its own items, past the whole item before it", async () => {
  const d = openDoc("- Ada: bench parts\n  - order by 12 January\n- Lars: newsletter\n  - ask for quotes\n  - pick one\n- Mina: party\n");
  const lars = d.E.blocks.findIndex((b) => b.inl?.[0]?.text?.startsWith("Lars"));
  d.caret(lars, 0);
  up(d);
  assert.equal(d.md(), "- Lars: newsletter\n  - ask for quotes\n  - pick one\n- Ada: bench parts\n  - order by 12 January\n- Mina: party\n");
  down(d);
  down(d);
  assert.equal(d.md(), "- Ada: bench parts\n  - order by 12 January\n- Mina: party\n- Lars: newsletter\n  - ask for quotes\n  - pick one\n");
});

test("in a table the row moves, under its header; the cell keeps the caret", async () => {
  const d = openDoc("| Who | What |\n| --- | --- |\n| Ada | Bench |\n| Tom | Party |\n");
  const t = d.E.blocks[0];
  d.E.caret(t.id, 1, [2, 1]);
  up(d);
  assert.equal(d.md(), "| Who | What |\n| --- | --- |\n| Tom | Party |\n| Ada | Bench |\n");
  assert.deepEqual(d.E.getSel().a.cell, [1, 1]);
  up(d);                                                       // the header stays on top
  assert.equal(d.md(), "| Who | What |\n| --- | --- |\n| Tom | Party |\n| Ada | Bench |\n");
});

test("Move up and Move down are in the block menu; while suggesting nothing moves and it says why", async () => {
  const d = openDoc("One\n\nTwo\n\nThree\n");
  d.bars.blockMenu(d.E.blocks[1].id, d.E.els.get(d.E.blocks[1].id));
  const items = [...document.querySelectorAll(".menu [role=menuitem]")];
  const mv = items.find((b) => /Move down/.test(b.textContent));
  assert.ok(items.some((b) => /Move up/.test(b.textContent)) && mv, "Move up and Move down are there");
  mv.click();
  await tick();
  assert.equal(d.md(), "One\n\nThree\n\nTwo\n");
  const s = openDoc("One\n\nTwo\n", { suggest: true });
  s.caret(0, 1);
  down(s);
  assert.equal(s.md(), "One\n\nTwo\n");
  assert.match(s.said().join(), /Switch to Editing to move it/);
});
