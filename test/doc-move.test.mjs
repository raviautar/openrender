// Minutes taken live: a line or block moves one place up or down by Cmd+Shift+Up and Down (Ctrl+Shift elsewhere) and
// by Move up and Move down in its block menu; a list item takes its own items along, a table's row moves within the
// table under its header, the caret goes along, Undo takes it back, and while suggesting it says why not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick, fire } from "./doc-dom.mjs";
import { document } from "./doc-dom.mjs";

const up = (d) => d.key("ArrowUp", { ctrlKey: true, shiftKey: true });
const down = (d) => d.key("ArrowDown", { ctrlKey: true, shiftKey: true });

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

// Letters as the browser types them in Editing: the page may refuse one (beforeinput); else it goes into the text at
// the caret, the caret after it, then input.
function typeIn(d, text) {
  for (const ch of text) {
    const e = fire(d.root, "beforeinput", { inputType: "insertText", data: ch });
    if (e.defaultPrevented) continue;
    const sel = getSelection(), r = sel.getRangeAt(0);
    let t = r.startContainer, o = r.startOffset;
    if (t.nodeType !== 3) { const x = document.createTextNode(""); t.insertBefore(x, t.childNodes[o] || null); t = x; o = 0; }
    t.data = t.data.slice(0, o) + ch + t.data.slice(o);
    sel.setBaseAndExtent(t, o + 1, t, o + 1);
    fire(d.root, "input", { inputType: "insertText", data: ch });
  }
}

test("in a to-do, a list mark typed at its start is absorbed: '[ ] ', '- [ ] ' and '[x] '", async () => {
  const d = openDoc("- [ ] Ada: bench parts\n");
  d.E.caret(d.E.blocks[0].id, 0);
  typeIn(d, "[ ] ");
  assert.equal(d.md(), "- [ ] Ada: bench parts\n");
  typeIn(d, "- [ ] ");
  assert.equal(d.md(), "- [ ] Ada: bench parts\n");
  typeIn(d, "[x] ");
  assert.equal(d.md(), "- [x] Ada: bench parts\n");
  const b = openDoc("- Lars: newsletter\n");
  b.E.caret(b.E.blocks[0].id, 0);
  typeIn(b, "[] ");
  assert.equal(b.md(), "- [ ] Lars: newsletter\n");
});

test("a web address pasted into a table's cell is a link; over words picked in a cell, it links them", async () => {
  const paste = (d, text) => fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? text : ""), files: [] } });
  const d = openDoc("| Who | Where |\n| --- | --- |\n| Ada | plan |\n");
  const t = d.E.blocks[0];
  d.E.caret(t.id, 0, [1, 0]);
  d.E.setSel({ bid: t.id, off: 3, cell: [1, 0] });
  paste(d, "https://example.org/plan ");
  assert.equal(d.md(), "| Who | Where |\n| --- | --- |\n| Ada[https://example.org/plan](https://example.org/plan) | plan |\n");
  d.E.setSel({ bid: t.id, off: 0, cell: [1, 1] }, { bid: t.id, off: 4, cell: [1, 1] });
  paste(d, "https://example.org/street-party");
  assert.match(d.md(), /\| \[plan\]\(https:\/\/example\.org\/street-party\) \|\n$/);
});

test("Cmd+Down in a table's cell goes to the doc's end (a new line after a table that ends it), Cmd+Up to its start", async () => {
  const d = openDoc("# Minutes\n\n| Who | What |\n| --- | --- |\n| Ada | Bench |\n");
  const t = d.E.blocks[1];
  d.E.caret(t.id, 1, [1, 0]);
  d.key("ArrowDown", { metaKey: true });
  const s = d.E.getSel();
  assert.equal(s.a.cell, null);
  assert.equal(d.E.indexOf(s.a.bid), 2, "a line after the table");
  d.E.caret(t.id, 1, [1, 1]);
  d.key("ArrowUp", { metaKey: true });
  assert.deepEqual([d.E.indexOf(d.E.getSel().a.bid), d.E.getSel().a.off], [0, 0]);
});

test("bold ends at the end of its words: a space typed after them, and the words after, are plain; Cmd+B there first keeps it", async () => {
  const d = openDoc("**Ada Brook**\n");
  d.E.caret(d.E.blocks[0].id, 9);
  typeIn(d, " and Lars");
  assert.equal(d.md(), "**Ada Brook** and Lars\n");
  const k = openDoc("**Ada Brook** said\n");
  k.E.caret(k.E.blocks[0].id, 8);                            // inside the bold word: it goes on
  typeIn(k, "e");
  assert.equal(k.md(), "**Ada Brooek** said\n");
  const c = openDoc("**Ada**\n");
  c.E.caret(c.E.blocks[0].id, 3);
  c.key("b", { metaKey: true });                             // off, then on again: bold on purpose
  c.key("b", { metaKey: true });
  typeIn(c, " Brook");
  assert.equal(c.md(), "**Ada Brook**\n");
});
