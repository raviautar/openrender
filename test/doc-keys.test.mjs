// A doc's own keys: folding a section, F6 to the toolbar and back, the extra ways to write, and the list of them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick, document } from "./doc-dom.mjs";
import { headingOver, hasSection } from "../viewer/doc-keys.js";

// The page's dialog element: opened, closed, and gone.
const make = document.createElement.bind(document);
document.createElement = (tag) => { const el = make(tag); if (tag === "dialog") { el.showModal = () => el.setAttribute("open", ""); el.close = () => { el.removeAttribute("open"); fire(el, "close", { bubbles: false }); }; } return el; };

const press = (d, key, o = {}) => fire(document.activeElement || d.root, "keydown", { key, ...o });
const shownOf = (d) => d.E.blocks.filter((b) => !d.E.els.get(b.id).classList.contains("hidden")).map((b) => (b.inl || []).map((r) => r.text).join(""));
const list = () => document.querySelector(".keys-dialog");

test("the section a line is in, and whether a heading has one", () => {
  const bs = ["p", "h1", "p", "h2", "h2", "h1"].map((type) => ({ type }));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => headingOver(bs, i)), [-1, 1, 1, 3, 4, 5]);
  assert.deepEqual([1, 3, 4, 5].map((i) => hasSection(bs, i)), [true, false, false, false]);
});

test("⌥⌘↵ folds the section, from its heading or from inside it, and opens it again; the text stays as it is", () => {
  const md = "# One\n\na\n\n## Two\n\nb\n\n# Three\n";
  const d = openDoc(md);
  d.caret(0, 1); press(d, "Enter", { metaKey: true, altKey: true });
  assert.deepEqual(shownOf(d), ["One", "Three"]);
  press(d, "Enter", { metaKey: true, altKey: true });
  assert.equal(shownOf(d).length, 5);
  d.caret(3, 1); press(d, "Enter", { metaKey: true, altKey: true });
  assert.deepEqual(shownOf(d), ["One", "a", "Two", "Three"]);
  assert.equal(d.E.getSel().a.bid, d.E.blocks[2].id, "the caret goes to the heading, which stays in sight");
  d.caret(4, 1); press(d, "Enter", { ctrlKey: true, altKey: true });
  assert.equal(d.E.els.get(d.E.blocks[4].id).classList.contains("folded"), false, "nothing under it, nothing to fold");
  assert.equal(d.md(), md);
});

test("headings 1 to 6, quote, code, strike and indent by key; none of them while suggesting", () => {
  const d = openDoc("One\n\n- a\n- b\n");
  d.caret(0, 1);
  for (let n = 1; n <= 6; n++) { press(d, String(n), { code: `Digit${n}`, metaKey: true, altKey: true }); assert.equal(d.E.blocks[0].type, "h" + n); }
  press(d, "0", { code: "Digit0", metaKey: true, altKey: true }); assert.equal(d.E.blocks[0].type, "p");
  press(d, "B", { metaKey: true, shiftKey: true }); assert.equal(d.E.blocks[0].type, "quote");
  press(d, "B", { metaKey: true, shiftKey: true }); assert.equal(d.E.blocks[0].type, "p");
  d.caret(2, 1); press(d, "]", { metaKey: true }); assert.equal(d.E.blocks[2].indent, 1);
  press(d, "[", { metaKey: true }); assert.equal(d.E.blocks[2].indent, 0);
  d.select(0, 0, 0, 3); press(d, "S", { metaKey: true, shiftKey: true }); assert.match(d.md(), /^~~One~~/);
  const s = openDoc("One\n", { suggest: true }); s.caret(0, 1);
  press(s, "B", { metaKey: true, shiftKey: true });
  assert.equal(s.md(), "One\n");
  assert.deepEqual(s.said(), ["Switch to Editing to change the kind of line"]);
});

test("F6: to the bar over picked words, else the one at the bottom; arrows move, Escape and F6 go back", () => {
  const d = openDoc("One two\n");
  d.caret(0, 3); press(d, "F6");
  const first = document.activeElement;
  assert.ok(first.closest(".doc-dock") === d.bars.dock);
  press(d, "ArrowRight"); assert.ok(document.activeElement !== first);
  press(d, "Home"); assert.ok(document.activeElement === first);
  press(d, "Escape"); assert.ok(document.activeElement === d.root);
  assert.equal(d.caretAt(), 3);
  press(d, "F10", { altKey: true }); assert.ok(d.bars.dock.contains(document.activeElement));
  press(d, "F6", { metaKey: true }); assert.ok(document.activeElement === d.root);
  d.select(0, 0, 0, 3); d.bars.showBar(d.E.getSel()); press(d, "F6");
  assert.ok(document.activeElement.closest(".doc-textbar") === d.bars.bar);
});

test("F6 in a table opens what can be done with it, and Escape goes back to the cell", async () => {
  const d = openDoc("| a | b |\n| --- | --- |\n| 1 | 2 |\n");
  d.E.caret(d.E.blocks[0].id, 1, [1, 1]);
  press(d, "F6");
  assert.match(document.querySelector(".menu")?.textContent || "", /Delete this row/);
  press(d, "Escape"); await tick(5);
  assert.ok(!document.querySelector(".menu"));
  assert.deepEqual(d.E.getSel().a.cell, [1, 1]);
});

test("⌘/ opens the docs list while writing, and what it lists is what docs have", () => {
  const d = openDoc("One\n");
  d.caret(0, 2); press(d, "/", { code: "Slash", metaKey: true });
  assert.ok(list());
  const words = list().textContent;
  for (const w of ["Heading 1 to 6", "Fold or open the section", "An emoji by name", "Comment on what is selected"]) assert.ok(words.includes(w), w);
  for (const w of ["Artboard", "Sticky", "Ellipse"]) assert.ok(!words.includes(w), w);
  list().querySelector(".sh-close").click();
  assert.ok(!list());
  assert.ok(document.activeElement === d.root);
  assert.equal(d.caretAt(), 2, "the caret is where it was");
  assert.equal(d.md(), "One\n");
});

test("a spell checker's word or dictated words go in over a selection across paragraphs; with no words it stays as it is", () => {
  const given = (text) => ({ dataTransfer: { getData: () => text } });
  for (const [type, data, o] of [["insertReplacementText", null, given("WORD")], ["insertReplacementText", "WORD", {}], ["insertDictationResult", "WORD", {}], ["insertDictationResult", null, given("WORD")], ["insertText", "WORD", {}]]) {
    const d = openDoc("One two three\n\nFour five six\n");
    d.select(0, 4, 1, 4);
    d.input(type, data, o);
    assert.equal(d.md(), "One WORD five six\n", type);
    d.E.undo();
    assert.equal(d.md(), "One two three\n\nFour five six\n", "one Undo brings the words back");
  }
  const d = openDoc("One two three\n\nFour five six\n");
  d.select(0, 4, 1, 4);
  assert.ok(d.input("insertReplacementText", null, given("")).defaultPrevented);
  assert.equal(d.md(), "One two three\n\nFour five six\n");
});

test("a date from the menu is the day where the writer is, and stands free of the word before it", () => {
  const zone = process.env.TZ;
  try {
    // At any moment one of these two is on another day than UTC.
    for (const tz of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      process.env.TZ = tz;
      const n = new Date(), day = `@${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
      const put = (md, at, what = "date") => { const d = openDoc(md); d.caret(0, at); d.bars.run(what); return d.md().trim(); };
      assert.equal(put("Due\n", 3), `Due ${day}`);
      assert.equal(put("Due (soon)\n", 5), `Due (${day} soon)`);
      assert.equal(put("Due soon\n", 4), `Due ${day} soon`);
      assert.equal(put("Pick\n", 4, "select"), "Pick [[select: *Option 1 | Option 2 | Option 3]]");
    }
  } finally { if (zone == null) delete process.env.TZ; else process.env.TZ = zone; }
});

test("the bar of a selection longer than the screen stays on the screen, above the tool bar", () => {
  const d = openDoc("One two three\n\nFour five six\n"), box = (top, bottom) => ({ left: 20, top, right: 370, bottom, width: 350, height: bottom - top, x: 20, y: top });
  const P = Object.getPrototypeOf(document.createRange()), was = P.getBoundingClientRect, high = globalThis.innerHeight;
  const at = (top, bottom) => { P.getBoundingClientRect = () => box(top, bottom); d.select(0, 0, 1, 4); d.bars.showBar(d.E.getSel()); return parseInt(d.bars.bar.style.top, 10); };
  try {
    globalThis.innerHeight = 700;
    d.bars.dock.getBoundingClientRect = () => box(630, 690);
    Object.defineProperty(d.bars.bar, "offsetHeight", { value: 40 });
    assert.equal(at(-300, 1400), 582);
    assert.equal(at(300, 340), 250, "over words on the screen");
    assert.equal(at(50, 90), 100, "under them at the top");
    d.bars.dock.getClientRects = () => [];
    assert.equal(at(-300, 1400), 652, "with the tool bar away, at the bottom");
  } finally { P.getBoundingClientRect = was; globalThis.innerHeight = high; }
});

test("the tips of the tool bar at the bottom open above it, where there is room", () => {
  const tips = openDoc("One\n").bars.dock.querySelectorAll("[data-tip]");
  assert.ok(tips.length > 4);
  assert.deepEqual(tips.filter((b) => b.getAttribute("data-tip-pos") !== "top").map((b) => b.getAttribute("data-tip")), []);
});

test("a screen reader hears headings with their level, list items with theirs, and which row of an open list is marked", () => {
  const d = openDoc("# One\n\n### Two\n\n- a\n  - b\n\nText\n"), el = (i) => d.E.els.get(d.E.blocks[i].id);
  assert.deepEqual([0, 1].map((i) => { const t = el(i).querySelector(":scope > .tx"); return [t.getAttribute("role"), t.getAttribute("aria-level")]; }), [["heading", "1"], ["heading", "3"]]);
  assert.deepEqual([2, 3].map((i) => [el(i).getAttribute("role"), el(i).getAttribute("aria-level")]), [["listitem", "1"], ["listitem", "2"]]);
  assert.equal(el(4).getAttribute("role"), null);
  assert.ok(d.root.getAttribute("aria-label"));
  const now = () => { const id = d.root.getAttribute("aria-activedescendant"), row = id && document.querySelector("#" + id); return row ? [row.getAttribute("aria-selected"), row.querySelector(".label").textContent, row.closest("[role=listbox]").id === d.root.getAttribute("aria-controls")] : null; };
  d.bars.openSlash({ bid: d.E.blocks[4].id, off: 4 });
  const [on, first, its] = now();
  assert.deepEqual([on, its], ["true", true]);
  press(d, "ArrowDown");
  assert.notEqual(now()[1], first);
  assert.equal(document.querySelectorAll(".doc-slash [aria-selected=true]").length, 1);
  press(d, "Escape");
  assert.deepEqual([now(), d.root.getAttribute("aria-controls")], [null, null]);
  d.caret(4, 4); d.at.start("at");
  assert.ok(now()?.[2], "the list of days and people too");
  press(d, "Escape");
  assert.equal(now(), null);
});

test("a footnote in a table's cell is numbered in its turn, and a new one before it moves the numbers on", () => {
  const d = openDoc("One.\n\n| x |\n| --- |\n| y[^b] |\n\nTwo[^c].\n\n[^b]: B\n\n[^c]: C\n"), shown = () => d.root.querySelectorAll(".fnref").map((x) => x.textContent.replace("Footnote ", ""));
  assert.deepEqual(shown(), ["1", "2"]);
  d.caret(0, 3); d.bars.run("footnote");
  assert.deepEqual(shown(), ["1", "2", "3"]);
});
