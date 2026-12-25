// Suggesting in a doc (viewer/doc-editor.js, doc-side.js, doc-edits.js suggestSpan): the doc itself never changes, and
// what is typed, selected, deleted, corrected or composed by a phone keyboard becomes the suggestion it looks like.
// shown() is the line as it shows: [suggested] and ~struck~ words.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick } from "./doc-dom.mjs";
import { acceptInto, placeOf, suggestSpan } from "../viewer/doc-edits.js";
import { parseDoc, serializeDoc, plainOf } from "../viewer/doc-md.js";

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
    // (toEnd: while suggesting it only puts the caret at the end, it adds no line)
    // (dropSpot reads where a drop goes; undoOnly makes a toast's Undo, which calls undo, held as it is)
    dropSpot: 1, undoOnly: 1,
    toEnd: 1, selectedBlocks: 1, selMarkdown: 1, ranges: 1, words: 1, renderStatic: 1, focus: 1, held: 1, selectText: 1, setDecorations: 1, setGhosts: 1, renameMark: 1,
    // Loading a tab or an edit from elsewhere, and the plumbing around a change.
    setBlocks: 1, leave: 1, leave: 1, replaceKeepingCaret: 1, renderAll: 1, reconcile: 1, draw: 1, numberAll: 1, remember: 1, sealTyping: 1, changed: 1,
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
    insertBlocks: [[P]], insertInline: [[{ text: "x" }]], insertMedia: [png], insertMediaAll: [[png]], replaceMedia: [E.blocks[0].id, png], pasteMarkdown: ["hi\n\nthere"],
    moveBlock: [E.blocks[0].id, 3], moveBy: [E.blocks[0].id, 1], removeBlock: [E.blocks[0].id], updateBlock: [p().id, (b) => { b.inl = [{ text: "gone" }]; }], tableAct: [E.blocks.find((b) => b.type === "table")?.id, "rowAdd"],
    deleteSelection: [{ a: { bid: p().id, off: 0 }, f: { bid: p().id, off: 3 } }], insertTextAt: [{ a: { bid: p().id, off: 0 }, f: { bid: p().id, off: 0 } }, "x"],
    setOpen: [E.blocks.find((b) => b.type === "toggle"), false], fold: [E.blocks[0]], putBlocks: [[P], { at: 1 }],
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
  E.toEnd();
  await tick();
  assert.equal(d.md(), before, "E.toEnd adds no line while suggesting");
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
  for (const [key, o] of [["z", { metaKey: true }], ["z", { metaKey: true, shiftKey: true }], ["y", { metaKey: true }], ["b", { metaKey: true }], ["i", { metaKey: true }], ["u", { metaKey: true }], ["e", { metaKey: true }], ["x", { metaKey: true, shiftKey: true }], ["8", { metaKey: true, shiftKey: true, code: "Digit8" }], ["1", { metaKey: true, altKey: true, code: "Digit1" }], ["Tab", {}]])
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
  // (words on one line pasted are a suggestion, test/doc-clip-keys.test.mjs; more than a line says so)
  await says("a paste of more than a line", S, () => { d.caret(p, 2); fire(d.root, "paste", { clipboardData: { files: [], getData: () => "two\nlines" } }); });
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

// ---------- typing beside your own suggestion

test("typing right before your own suggested words goes before them, right after them after, inside them inside", () => {
  const d = suggesting("Work here\n");
  d.caret(0, 4); d.type("ng");
  assert.equal(d.shown(), "Work[ng] here");
  d.caret(0, 4); d.type("i");
  assert.equal(d.shown(), "Work[ing] here");
  assert.equal(d.caretAt(), 5, "the caret stays after what was typed");
  d.type("i");
  assert.equal(d.shown(), "Work[iing] here");
  d.back();
  d.caret(0, 7, true); d.type("s");            // the caret after them, in the text that follows
  assert.equal(d.shown(), "Work[ings] here");
  assert.equal(accepted(d, "Work here\n"), "Workings here");
});

test("a caret after your suggestion stays after it when the line is drawn again", () => {
  const d = suggesting("Work here\n");
  d.caret(0, 4); d.type("ng"); d.caret(0, 6, true);
  d.theirs({ quote: "here", before: "Work ", after: "" });
  d.type("s");
  assert.equal(d.shown(), "Work[ngs] ~here~");
});

test("Backspace and Delete beside your own suggestion take the letter next to the caret", () => {
  const d = suggesting("Work here\n");
  d.caret(0, 4); d.type("ng"); d.caret(0, 4);
  d.forward();
  assert.equal(d.shown(), "Work[g] here", "Delete before them takes their first letter");
  d.caret(0, 4); d.back();
  assert.equal(d.shown(), "Wor~k~[g] here", "Backspace before them strikes the doc's letter");
  assert.equal(accepted(d, "Work here\n"), "Worg here");
});

test("typing in words you struck puts the new words in their place", () => {
  const d = suggesting("One two three\n");
  d.select(0, 4, 0, 7); d.back();
  d.caret(0, 6); d.type("2");
  assert.deepEqual(d.suggestions(), [["two", "2"]]);
  assert.equal(accepted(d, "One two three\n"), "One 2 three");
});

// ---------- a selection that isn't all yours or all the doc's

const ng = () => { const d = suggesting("Work here now\n"); d.caret(0, 4); d.type("ng"); return d; };    // Work[ng] here now

test("a selection from inside your suggestion into the doc's words: deleted, both go", () => {
  const d = ng();
  d.select(0, 5, 0, 11); d.back();
  assert.equal(accepted(d, "Work here now\n"), "Workn now");
  assert.equal(d.suggestions().length, 1, "as one suggestion");
});
test("a selection from inside your suggestion into the doc's words: typed over, the new words take their place", () => {
  const d = ng();
  d.select(0, 5, 0, 11); d.type("xy");
  assert.equal(accepted(d, "Work here now\n"), "Worknxy now");
});
test("a selection from the doc's words into your suggestion", () => {
  const d = ng();
  d.select(0, 2, 0, 5); d.back();
  assert.equal(accepted(d, "Work here now\n"), "Wog here now");
  const e = ng();
  e.select(0, 2, 0, 5); e.type("xy");
  assert.equal(accepted(e, "Work here now\n"), "Woxyg here now");
  assert.equal(e.caretAt() > 0 && e.E.getSel().a.insOff, 2, "the caret is after what was typed");
});
test("a selection over several suggestions of yours is one suggestion after", () => {
  const d = suggesting("One two three four\n");
  d.caret(0, 3); d.type("A"); d.caret(0, 9); d.type("B");          // One[A] two [B]three four
  d.select(0, 1, 0, 12); d.back();
  assert.equal(d.suggestions().length, 1);
  assert.equal(accepted(d, "One two three four\n"), "Oree four");
});
test("a selection that starts in words you struck keeps them struck and takes the rest", () => {
  const d = suggesting("One two three\n");
  d.select(0, 0, 0, 5); d.back(); d.select(0, 3, 0, 9); d.back();
  assert.deepEqual(d.suggestions(), [["One two t", ""]]);
});
test("someone else's suggestion in the middle stays; on its own it isn't yours to take out", () => {
  const d = suggesting("One two three\n");
  d.theirs({ text: " new", before: "One", after: " two three" });      // One[ new] two three
  d.select(0, 2, 0, 11); d.back();
  assert.ok(d.S.items.some((s) => s.author.name === "Someone" && s.text === " new"));
  assert.deepEqual(d.S.items.filter((s) => s.author.name === "Me").map((s) => [s.quote, s.text]), [["e two", ""]]);
  const e = suggesting("One two three\n");
  e.theirs({ text: " new", before: "One", after: " two three" });
  e.select(0, 4, 0, 7); e.back();
  assert.equal(e.S.items.length, 1, "no letter of the doc is struck instead");
  assert.match(e.said().at(-1), /Someone else suggested/);
});
test("a whole selected suggestion of yours is taken back", () => {
  const d = ng();
  d.select(0, 4, 0, 6); d.back();
  assert.deepEqual(d.suggestions(), []);
  assert.equal(d.caretAt(), 4);
});
test("a triple-clicked line is one line; words over two lines say so and change nothing", () => {
  const d = suggesting("One two\n\nThree\n");
  d.E.setSel({ bid: d.E.blocks[0].id, off: 0 }, { bid: d.E.blocks[1].id, off: 0 });
  d.back();
  assert.deepEqual(d.suggestions(), [["One two", ""]]);
  const e = suggesting("One two\n\nThree\n");
  e.select(0, 4, 1, 2); e.back(); e.type("x");
  assert.deepEqual(e.suggestions(), []);
  assert.match(e.said().at(-1), /one paragraph/);
});

test("deleting letter by letter, by word and by line", () => {
  const d = suggesting("One two three\n");
  d.caret(0, 7); d.back(); d.back();
  assert.deepEqual(d.suggestions(), [["wo", ""]]);
  d.back("deleteWordBackward");
  assert.deepEqual(d.suggestions(), [["two", ""]], "joined with the letters beside it");
  d.caret(0, 7); d.forward(); d.forward();
  assert.deepEqual(d.suggestions(), [["two t", ""]]);
  const e = ng();
  e.caret(0, 11); e.back("deleteSoftLineBackward");
  assert.equal(accepted(e, "Work here now\n"), " now", "the line up to the caret, your own words in it too");
  const f = ng();
  f.caret(0, 4); f.forward("deleteWordForward");
  assert.deepEqual(f.suggestions(), [], "the word after the caret is the one you suggested");
  f.caret(0, 4); f.forward("deleteWordForward");
  assert.deepEqual(f.suggestions(), [[" here", ""]]);
});

test("suggestSpan: nothing to take out is null, a typed word beside isn't mixed in", () => {
  assert.equal(suggestSpan([], { off: 3 }, { off: 3 }, ""), null);
  const s = { id: "a", text: "ng", quote: "" }, at = { start: 4, end: 4 };
  assert.deepEqual(suggestSpan([{ s, at }], { off: 4, past: ["a"] }, { off: 6, past: ["a"] }, "").used, []);
  assert.deepEqual(suggestSpan([{ s, at }], { off: 4, past: [] }, { off: 6, past: ["a"] }, ""), { start: 4, end: 6, text: "", caret: 0, used: [s] });
});

// ---------- autocorrect on a computer

test("an autocorrect or a spell checker's pick replaces the word it names, not the caret's place", () => {
  const d = suggesting("I saw teh cat\n");
  d.caret(0, 10); d.replaceWord(0, 6, 9, "the");
  assert.deepEqual(d.suggestions(), [["teh", "the"]]);
  assert.equal(accepted(d, "I saw teh cat\n"), "I saw the cat");
});

test("words spoken to a phone become a suggestion", () => {
  const d = suggesting("I saw\n");
  d.caret(0, 5); d.input("insertDictationResult", " a cat");
  assert.deepEqual(d.suggestions(), [["", " a cat"]]);
});

// ---------- an Android keyboard (Gboard): it composes the whole word the caret touches

test("Android: a letter after a word is that letter, not the word a second time", () => {
  const d = suggesting("Say hello now\n");
  d.caret(0, 9); d.compose(0, 4, 9, ["hellox", "helloxy"]);
  assert.equal(d.shown(), "Say hello[xy] now");
  assert.equal(d.caretAt(), 11);
  d.type(" ");
  assert.equal(d.shown(), "Say hello[xy ] now");
});
test("Android: a word typed after a space, one composing after another", () => {
  const d = suggesting("Say \n");
  d.caret(0, 3); d.type(" ");
  d.compose(0, 4, 4, ["h", "he", "hey"]); d.type(" "); d.compose(0, 8, 8, ["y", "yo"]);
  assert.equal(d.shown(), "Say[ hey yo]");
});
test("Android: typing in the middle of a word with a double letter keeps the caret where it was", () => {
  const d = suggesting("hello\n");
  d.caret(0, 3); d.compose(0, 0, 5, ["helllo"], { caret: 4 });
  assert.equal(d.shown(), "hel[l]lo");
  assert.equal(d.caretAt(), 4);
});
test("Android: Backspace in the doc's word strikes the letter, and Backspace on your own words takes it out", () => {
  const d = suggesting("Say hello now\n");
  d.caret(0, 9); d.compose(0, 4, 9, ["hell", "hel"]);
  assert.equal(d.shown(), "Say hel~lo~ now");
  const e = ng();
  e.caret(0, 6); e.compose(0, 0, 6, ["Workn"]);
  assert.equal(e.shown(), "Work[n] here now");
  e.compose(0, 0, 5, ["Work", "Wor"]);
  assert.equal(e.shown(), "Wor~k~ here now");
});
test("Android: autocorrect over the doc's word and your own words together", () => {
  const d = ng();
  d.caret(0, 6); d.compose(0, 0, 6, ["Working"]);
  assert.equal(d.shown(), "Work[ing] here now");
  assert.equal(d.caretAt(), 7, "the caret is after the word, so the next one goes after it");
  d.type(" ");
  assert.equal(accepted(d, "Work here now\n"), "Working  here now");
  const e = ng();
  e.caret(0, 6); e.compose(0, 0, 6, ["Worm"]);
  assert.equal(accepted(e, "Work here now\n"), "Worm here now");
});
test("Android: typing on a line with someone else's suggestion leaves theirs as it is", () => {
  const d = suggesting("One two three\n");
  d.theirs({ text: " new", before: "One", after: " two three" });      // One[ new] two three
  d.caret(0, 11); d.compose(0, 8, 11, ["twox"]);
  assert.equal(d.shown(), "One[ new] two[x] three");
  d.caret(0, 7); d.compose(0, 4, 7, ["newer"]);
  assert.ok(d.S.items.some((s) => s.author.name === "Someone" && s.text === " new"));
  assert.equal(d.md(), "One two three\n");
});
test("Android: composing that began with no known caret is still a suggestion, and Enter in it splits no line", () => {
  const d = suggesting("hello\n");
  getSelection().removeAllRanges();
  d.compose(0, 0, 5, ["hellox"]);
  assert.equal(d.shown(), "hello[x]");
  d.caret(0, 2);
  fire(d.root, "compositionstart", {});
  assert.ok(d.input("insertParagraph", null, { isComposing: true }).defaultPrevented);
  fire(d.root, "compositionend", { data: "" });
  assert.equal(d.md(), "hello\n");
});
test("Android: a word being composed stays when the save of the words before it comes back", async () => {
  const d = suggesting("Say\n");
  d.caret(0, 3); d.type(" "); d.compose(0, 4, 4, ["hey"]); d.type(" ");
  await d.compose(0, 8, 8, ["y", "yo"], { during: () => d.side.flushSuggestions() });
  assert.deepEqual([d.shown(), d.suggestions(), d.caretAt()], ["Say[ hey yo]", [["", " hey yo"]], 10]);
});
test("a word being composed stays when a comment or a suggestion lands on its line, and they show once it is done", () => {
  for (const suggest of [false, true]) {
    const d = openDoc("Say hello\n\nNext\n", { suggest });
    d.caret(0, 9);
    d.compose(0, 9, 9, [" yo"], { during: () => {
      d.threads.comments().push({ id: "c9", resolved: false, messages: [{ id: "m", author: { name: "Bo", kind: "person" }, text: "hm" }], anchor: { tab: "t1", quote: "Say", before: "", after: " hello" } });
      d.theirs({ text: " well", before: "Say", after: " hello" });
      d.theirs({ text: " one", before: "Next", after: "" });
      assert.equal(d.shown(1), "Next[ one]", "another line shows it at once");
    } });
    assert.equal(d.shown(), suggest ? "Say[ well] hello[ yo]" : "Say[ well] hello yo");
    assert.ok(d.root.querySelector("[data-thread=c9]"));
    assert.equal(d.md(), suggest ? "Say hello\n\nNext\n" : "Say hello yo\n\nNext\n");
  }
});
test("Android: typing over words selected across paragraphs changes nothing, shows them all and says why", () => {
  const md = "One two three\n\nFour five six\n\nSeven eight\n\nLast\n", d = suggesting(md);
  d.composeOver(0, 4, 2, 5, "x");
  assert.deepEqual([0, 1, 2, 3].map((i) => d.shown(i)), ["One two three", "Four five six", "Seven eight", "Last"]);
  assert.deepEqual([d.root.querySelectorAll(".blk").length, d.suggestions(), d.md()], [4, [], md]);
  assert.deepEqual(d.said(), ["In Suggesting mode, select words in one paragraph"]);
  const s = d.E.getSel();
  assert.deepEqual([d.E.indexOf(s.a.bid), s.a.off, d.E.indexOf(s.f.bid), s.f.off], [0, 4, 2, 5], "the words stay selected");
  // A triple click ends at the start of the next line: that is one line.
  d.composeOver(1, 0, 2, 0, "x");
  assert.deepEqual([d.shown(1), d.shown(2)], ["~Four five six~[x]", "Seven eight"]);
});

// ---------- any order of typing, deleting and selecting: the line without its struck words reads as if it had been
// edited directly, the doc stays as it was, and accepting everything gives what shows

const dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const reads = (d) => d.shown().replace(/~[^~]*~/g, "").replace(/[[\]]/g, "");
// How many letters that stay are before a place n letters into the line as it shows.
function staying(shown, n) {
  let o = 0, v = 0, struck = false;
  for (const ch of shown) { if (ch === "~") { struck = !struck; continue; } if (ch === "[" || ch === "]") continue; if (o >= n) break; o++; if (!struck) v++; }
  return v;
}

test("random edits on a computer read as if typed directly", () => {
  const R = dice(1), base = "alpha beta gamma";
  for (let run = 0; run < 80; run++) {
    const d = suggesting(base + "\n"), log = [];
    for (let k = 0; k < 12; k++) {
      const len = d.shown().replace(/[[\]~]/g, "").length, was = reads(d), shown = d.shown(), op = R(4);
      let want = null;
      if (op < 2) { const n = R(len + 1), v = staying(shown, n); d.caret(0, n, !!R(2)); if (op) { d.type("X"); want = was.slice(0, v) + "X" + was.slice(v); } else d.back(); log.push(`${op ? "type" : "back"}@${n}`); }
      else {
        const a = R(len + 1), b = R(len + 1), lo = Math.min(a, b), hi = Math.max(a, b);
        if (lo === hi) continue;
        d.select(0, lo, 0, hi);
        if (op === 2) d.back(); else d.type("Q");
        want = was.slice(0, staying(shown, lo)) + (op === 2 ? "" : "Q") + was.slice(staying(shown, hi)); log.push(`${op === 2 ? "del" : "over"} ${lo}-${hi}`);
      }
      const why = `run ${run}: ${log.join(", ")}: ${d.shown()}`;
      if (want != null) assert.equal(reads(d), want, why);
      let all = base;
      for (const { s, at } of d.S.items.map((x) => ({ s: x, at: placeOf(d.E.blocks, x) })).sort((x, y) => y.at.end - x.at.end || !!x.s.quote - !!y.s.quote)) all = all.slice(0, at.start) + s.text + all.slice(at.end);
      assert.equal(all, reads(d), why);
      assert.equal(d.md().trim(), base, why);
    }
  }
});

test("random words composed on Android read as the keyboard had them, with the caret where it left it", () => {
  const R = dice(7);
  for (let run = 0; run < 400; run++) {
    const d = suggesting("hello all been\n");
    for (let k = R(3); k > 0; k--) { d.caret(0, R(d.shown().replace(/[[\]]/g, "").length + 1), !!R(2)); d.type("le"[R(2)]); }
    const was = reads(d), shown = d.shown(), a = R(was.length + 1), b = Math.min(was.length, a + R(4)), put = ["", "l", "e", "ll", "x"][R(5)];
    const now = was.slice(0, a) + put + was.slice(b), why = `run ${run}: ${shown} to ${now}`;
    if (now === was) continue;
    d.caret(0, b); d.compose(0, 0, was.length, [now], { caret: a + put.length });
    assert.equal(reads(d), now, why);
    assert.equal(staying(d.shown(), d.caretAt()), a + put.length, `${why}: the caret`);
    assert.equal(d.md(), "hello all been\n", why);
  }
});

// (One between two others can lose every word it was found by; it then says so and stays to look at, about 1 in 100.
// Before, any two changes around added words did that: 1 in 5.)
test("several suggestions in one sentence can be accepted in any order, and none lands in the wrong place", () => {
  let lost = 0;
  const R = dice(3), base = "We will ship the new app next week to every user of the team", words = base.split(" ");
  for (let run = 0; run < 200; run++) {
    const d = suggesting(base + "\n");
    for (let k = 2 + R(3); k > 0; k--) {
      const w = words[R(words.length)], at = (" " + d.shown().replace(/[[\]~]/g, "") + " ").indexOf(` ${w} `), how = R(3);
      if (at < 0) continue;
      if (!how) { d.caret(0, at); d.type("very "); } else { d.select(0, at, 0, at + w.length); if (how === 1) d.type("ZZ"); else d.back(); }
    }
    const want = reads(d), blocks = parseDoc(base + "\n"), order = [...d.S.items].sort(() => R(3) - 1);
    try { for (const s of order) acceptInto(blocks, s); } catch (e) { assert.match(e.message, /no longer there/); lost++; continue; }
    assert.equal(plainOf(blocks[0]), want, `${d.shown()} in the order ${order.map((s) => `${s.quote}>${s.text}`).join(", ")}`);
  }
  assert.ok(lost <= 6, `${lost} of 200 lost their place`);
});
test("a suggested word whose line was rewritten around it isn't put somewhere else", () => {
  const s = { kind: "text", quote: "", text: "very ", before: "We are ", after: "happy to see you", hint: 0, blockText: "We are happy to see you" };
  assert.equal(placeOf(parseDoc("Something quite different\n\nAnd one more line\n"), s), null);
});

// ---------- saving suggestions

test("a suggestion made offline isn't lost: it is sent once the server is back, and says so once", async () => {
  const was = globalThis.fetch, got = [];
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  try {
    const d = suggesting("One\n");
    d.caret(0, 3); d.type("!");
    await d.side.flushSuggestions(); await d.side.flushSuggestions();
    const said = d.said();
    assert.equal(said.length, 1, JSON.stringify(said));
    assert.equal(d.shown(), "One[!]");
    globalThis.fetch = async (url, o) => { got.push([o.method, JSON.parse(o.body).text]); return { ok: true, status: 200, json: async () => ({ id: "s-1" }) }; };
    d.type("?");
    await d.side.flushSuggestions();
    assert.deepEqual(got, [["POST", "!?"]]);
    assert.equal(d.S.items[0].id, "s-1");
    await d.side.flushSuggestions();
    assert.equal(got.length, 1, "and only once");
  } finally { globalThis.fetch = was; }
});

test("accepting a suggestion over styled words keeps their style, and over an address its link goes where it says", () => {
  const take = (md, from, to, text) => {
    const d = suggesting(md);
    d.select(0, from, 0, to); d.type(text);
    const blocks = parseDoc(md);
    for (const s of d.S.items) acceptInto(blocks, s);
    return serializeDoc(blocks).trim();
  };
  assert.equal(take("Some *slanted* word\n", 5, 12, "leaning"), "Some _leaning_ word");
  assert.equal(take("Some **bold** word\n", 5, 9, "strong"), "Some **strong** word");
  assert.equal(take("**bold** word\n", 0, 4, "strong"), "**strong** word");
  assert.equal(take("See [the docs](https://a.b/c) now\n", 4, 12, "our guide"), "See [our guide](https://a.b/c) now");
  assert.equal(take("**bold** word\n", 5, 9, "text"), "**bold** text", "plain after bold stays plain");
  assert.equal(take("See https://old.com/docs now\n", 12, 15, "new"), "See https://new.com/docs now");
  assert.equal(take("See https://old.com/docs now\n", 4, 24, "https://new.com"), "See https://new.com now");
  assert.equal(take("Some *slanted* word\n", 12, 12, "er"), "Some _slanteder_ word", "words only added go on in the style before them");
});
test("typing over words in two paragraphs takes the style of the first of them", () => {
  const d = openDoc("Some *slanted* word\n\nNext one\n");
  d.select(0, 5, 1, 4); d.input("insertText", "X");
  assert.equal(d.md(), "Some _X_ one\n");
  const e = openDoc("See [docs](https://a.b)\n\nNext one\n");
  e.select(0, 4, 1, 4); e.input("insertText", "X");
  assert.equal(e.md(), "See X one\n", "a link only from inside it");
});
