// Suggesting in a doc (viewer/doc-editor.js, doc-side.js, doc-edits.js suggestSpan): the doc itself never changes, and
// what is typed, selected, deleted, corrected or composed by a phone keyboard becomes the suggestion it looks like.
// shown() is the line as it shows: [suggested] and ~struck~ words.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick } from "./doc-dom.mjs";
import { acceptInto } from "../viewer/doc-edits.js";
import { parseDoc, plainOf } from "../viewer/doc-md.js";

const suggesting = (md) => openDoc(md, { suggest: true });
// What the first line reads once every suggestion is accepted, and the doc must still be as it was.
function accepted(d, md) {
  assert.equal(d.md(), md, "the doc itself is as it was");
  const blocks = parseDoc(md);
  for (const s of d.S.items) acceptInto(blocks, s);
  return plainOf(blocks[0]);
}

// ---------- the doc never changes

const MD = `# Title

One two three

- [ ] a task

<details><summary>More</summary>

hidden words

</details>

\`\`\`js
let a = 1
\`\`\`

| a | b |
| --- | --- |
| c | d |

Last line
`;

test("while suggesting, no command a menu or a bar calls changes the doc", async () => {
  // Every function the editor hands out is either one of these, which change nothing, or is called below.
  const SAFE = {
    byId: 1, indexOf: 1, markdown: 1, getSel: 1, setSel: 1, caret: 1, caretRect: 1, restoreSel: 1, plainLen: 1, readRuns: 1, txOf: 1, state: 1, span: 1,
    selectedBlocks: 1, ranges: 1, words: 1, renderStatic: 1, focus: 1, held: 1, selectText: 1, setDecorations: 1, setGhosts: 1,
    // Loading a tab or an edit from elsewhere, and the plumbing around a change.
    setBlocks: 1, replaceKeepingCaret: 1, renderAll: 1, reconcile: 1, draw: 1, numberAll: 1, remember: 1, changed: 1,
  };
  const d = openDoc(MD);
  const { E } = d;
  const p = () => E.blocks.find((b) => b.type === "p" && plainOf(b).startsWith("One"));
  const sel = (n = 3) => E.setSel({ bid: p().id, off: 0 }, { bid: p().id, off: n });
  // Something to undo, and something to redo.
  sel(); E.toggleMark("b"); E.toggleMark("i"); E.undo();
  const before = d.md();
  d.D.mode = "suggest";
  const P = { type: "p", inl: [{ text: "new" }], indent: 0, attrs: {} };
  const png = { name: "a.png", type: "image/png", size: 10 };
  const calls = {
    undo: [], redo: [], toggleMark: ["b"], setMark: ["link", "https://a.b"], setType: ["h2"], toggleList: ["bullet"], setAttr: ["align", "center"], indent: [1],
    insertBlocks: [[P]], insertInline: [[{ text: "x" }]], insertMedia: [png], insertMediaAll: [[png]], pasteMarkdown: ["hi\n\nthere"],
    moveBlock: [E.blocks[0].id, 3], removeBlock: [E.blocks[0].id], updateBlock: [p().id, (b) => { b.inl = [{ text: "gone" }]; }],
    deleteSelection: [{ a: { bid: p().id, off: 0 }, f: { bid: p().id, off: 3 } }], insertTextAt: [{ a: { bid: p().id, off: 0 }, f: { bid: p().id, off: 0 } }, "x"],
    setOpen: [E.blocks.find((b) => b.type === "toggle"), false], fold: [E.blocks[0]],
  };
  for (const name of Object.keys(E)) {
    if (typeof Object.getOwnPropertyDescriptor(E, name).value !== "function" || SAFE[name]) continue;
    assert.ok(calls[name], `E.${name} is new: does it change the doc? Gate it (COMMANDS in doc-editor.js) and call it here`);
    sel();
    d.said();
    await E[name](...calls[name]);
    await tick();
    assert.equal(d.md(), before, `E.${name} changed the doc`);
    if (name !== "setOpen" && name !== "fold") assert.match(d.said().join(), /^Switch to Editing to /, `E.${name} says why nothing happened`);
  }
  // The same calls do change it in Editing, so the test above means something.
  d.D.mode = "edit";
  sel(); E.setType("h2");
  assert.notEqual(d.md(), before);
});

test("while suggesting, no key, click or menu changes the doc, and each says so", async () => {
  const d = openDoc(MD);
  const { E, bars } = d;
  const p = E.blocks.findIndex((b) => b.type === "p" && plainOf(b).startsWith("One"));
  E.caret(E.blocks.at(-1).id, 4); E.insertInline([{ atom: "date", value: "2026-01-02" }]);
  const before = d.md();
  d.D.mode = "suggest";
  const says = async (what, re, run) => {
    d.said();
    await run(); await tick();
    assert.equal(d.md(), before, `${what} changed the doc`);
    const said = d.said();
    if (re) assert.ok(said.length === 1 && re.test(said[0]), `${what} says why, once: ${JSON.stringify(said)}`);
  };
  const S = /^Switch to Editing to /;
  for (const [key, o] of [["z", { metaKey: true }], ["z", { metaKey: true, shiftKey: true }], ["y", { ctrlKey: true }], ["b", { metaKey: true }], ["i", { metaKey: true }], ["u", { metaKey: true }], ["e", { metaKey: true }], ["x", { metaKey: true, shiftKey: true }], ["8", { metaKey: true, shiftKey: true, code: "Digit8" }], ["1", { metaKey: true, altKey: true, code: "Digit1" }], ["Tab", {}]])
    await says(`${key} ${JSON.stringify(o)}`, S, () => { d.select(p, 0, p, 3); d.key(key, o); });
  for (const t of ["historyUndo", "historyRedo"]) await says(t, S, () => { d.caret(p, 2); d.input(t); });
  for (const t of ["formatBold", "deleteByDrag", "insertParagraph", "insertLineBreak", "insertTranspose"]) await says(t, null, () => { d.select(p, 0, p, 3); d.input(t); });
  await says("dropping dragged words", S, () => { d.caret(p, 2); d.input("insertFromDrop", "One"); });
  assert.deepEqual(d.suggestions(), [], "and none of it made a suggestion");
  const el = (s) => d.root.querySelector(s);
  await says("the check box", S, () => fire(el(".mk.ck"), "click"));
  await says("a date", S, () => fire(el(".atom.date"), "click"));
  await says("the code language", S, () => fire(el(".code-lang"), "click"));
  await says("the table's + (column)", S, () => fire(el(".tbl-add.col"), "click"));
  await says("the table's + (row)", S, () => fire(el(".tbl-add.row"), "click"));
  const files = [{ name: "a.png", type: "image/png", size: 1 }];
  await says("a dropped picture", S, () => fire(d.root, "drop", { dataTransfer: { files } }));
  await says("a paste", S, () => { d.caret(p, 2); fire(d.root, "paste", { clipboardData: { files: [], getData: () => "words" } }); });
  const copied = {};
  await says("a cut", /^Copied/, () => { d.select(p, 0, p, 3); fire(d.root, "cut", { clipboardData: { setData: (k, v) => { copied[k] = v; } } }); });
  assert.equal(copied["text/plain"], "One", "a cut still copies");
  for (const id of ["h1", "bullet", "table", "code", "divider", "toc", "media", "date", "select", "footnote", "callout", "align-center", "indent", "outdent"]) await says(`/${id}`, null, () => { d.caret(p, 2); bars.run(id); });
  for (const a of ["b", "i", "u", "code", "list"]) await says(`the text bar's ${a}`, null, () => { d.select(p, 0, p, 3); fire(bars.bar.querySelector(`[data-a="${a}"]`), "click"); });
  // Tab in a table's last cell adds a row in Editing; here it says why it doesn't.
  const table = E.blocks.find((b) => b.type === "table");
  await says("Tab in the last cell", /add rows or columns/, () => { E.caret(table.id, 0, [1, 1]); d.key("Tab"); });
  // Markdown typed at a line's start stays words in a suggestion.
  await says("# and a space", null, () => { d.caret(p, 0); d.type("# "); });
  assert.deepEqual(d.suggestions(), [["", "# "]]);
});

test("a card or an upload begun in Editing doesn't finish into the doc once you switch to Suggesting", async () => {
  const d = openDoc("```js\na\n```\n\nOne\n");
  const { E } = d;
  E.caret(E.blocks[1].id, 3); E.insertInline([{ atom: "date", value: "2026-01-02" }]);
  // The code language menu and the date card, opened before the switch, picked after it.
  fire(d.root.querySelector(".atom.date"), "click");
  const form = document.querySelector(".doc-card form");
  fire(d.root.querySelector(".code-lang"), "click");
  const item = document.querySelectorAll(".menu button").find((b) => /python/.test(b.textContent));
  const before = d.md();
  const up = E.insertMediaAll([{ name: "a.png", type: "image/png", size: 1 }]);
  d.D.mode = "suggest";
  form.querySelector("input").value = "2027-01-01";
  fire(form, "submit"); item.click(); await up; await tick();
  assert.equal(d.md(), before);
});

test("opening a toggle to read it while suggesting opens it here only", () => {
  const d = suggesting(MD);
  const t = d.E.blocks.findIndex((b) => b.type === "toggle"), id = d.E.blocks[t].id;
  const el = () => d.E.els.get(id);
  const before = d.md(), open = el().classList.contains("open");
  fire(el().querySelector(".mk.tg"), "click");
  assert.equal(el().classList.contains("open"), !open, "it opens or closes on the page");
  assert.equal(d.md(), before, "and the doc keeps what it said");
  assert.equal(d.D.saves, 0, "with nothing to save");
  d.D.mode = "edit";
  fire(el().querySelector(".mk.tg"), "click");
  assert.equal(el().classList.contains("open"), open, "one click puts it back");
});

test("in Editing, dragging selected words leaves them where they are instead of deleting them", () => {
  const d = openDoc("One two\n");
  d.select(0, 0, 0, 3);
  assert.ok(d.input("deleteByDrag").defaultPrevented);
  assert.ok(d.input("insertFromDrop").defaultPrevented);
  assert.equal(d.md(), "One two\n");
});
