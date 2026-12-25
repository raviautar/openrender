// Keys that move and delete as in Google Docs and Word: a table's Up and Down keep the column, a line deleted at a
// line's end joins the next line on the model, ⌘⇧↑/↓ select (on a Mac the line moves by ⌃⇧), and on a Mac ⌃ is not ⌘.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick, document } from "./doc-dom.mjs";

// Every box one line high where the fake caret is, so "the cell's first line" and "its last line" hold.
{ let P = Object.getPrototypeOf(document.createElement("div")); while (P && !Object.prototype.hasOwnProperty.call(P, "getBoundingClientRect")) P = Object.getPrototypeOf(P); P.getBoundingClientRect = () => ({ left: 0, top: 100, right: 600, bottom: 120, width: 600, height: 20, x: 0, y: 100 }); }

const at = (d) => { const s = d.E.getSel(); return [d.E.indexOf(s.a.bid), s.a.off, s.a.cell && s.a.cell.join(",")]; };
const T = "Above the table line\n\n| abcdefgh | x |\n| --- | --- |\n| ab | y |\n| abcdefgh | z |\n\nBelow the table line\n";

test("Down through a short cell comes back to the column it started at, and out of the table under it", async () => {
  const d = openDoc(T), t = d.E.blocks[1].id;
  d.E.caret(t, 6, [0, 0]); await tick();
  d.key("ArrowDown"); assert.deepEqual(at(d), [1, 2, "1,0"], "the short cell: its end");
  d.key("ArrowDown"); assert.deepEqual(at(d), [1, 6, "2,0"], "the long cell: the column it started at");
  d.key("ArrowDown"); assert.deepEqual(at(d), [2, 6, null], "out of the table: the same column, not the line's start");
});

test("Up from under a table goes into its last row at the caret's column, not to the first cell's start", async () => {
  const d = openDoc(T);
  d.caret(2, 5); await tick();
  d.key("ArrowUp"); assert.deepEqual(at(d), [1, 5, "2,0"]);
});

test("⌘Fn⌫ (to the line's end) at the end of a line joins the line under it, on the model, as Fn⌫ does", () => {
  for (const t of ["deleteSoftLineForward", "deleteHardLineForward"]) {
    const d = openDoc("One\n\nTwo\n");
    d.caret(0, 3);
    assert.equal(d.input(t).defaultPrevented, true, `${t} isn't left to the browser`);
    assert.equal(d.md(), "OneTwo\n");
    d.key("z", { metaKey: true });
    assert.equal(d.md(), "One\n\nTwo\n", "one Undo");
  }
});

test("⌘⇧↓ with words picked doesn't move the line (Docs and Word select to the end); ⌃⇧↓ moves it", () => {
  const d = openDoc("Alpha one\n\nBeta two\n\nGamma three\n");
  d.select(0, 2, 0, 5);
  d.key("ArrowDown", { metaKey: true, shiftKey: true });
  assert.equal(d.md(), "Alpha one\n\nBeta two\n\nGamma three\n");
  d.key("ArrowDown", { ctrlKey: true, shiftKey: true });
  assert.equal(d.md(), "Beta two\n\nAlpha one\n\nGamma three\n");
});

test("on a Mac, ⌃E, ⌃B and ⌃Y are the system's text keys (line end, back a letter, put back), not code, bold and redo", () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "Mac" } });
  try {
    for (const k of ["e", "b", "y"]) {
      const d = openDoc("Alpha one\n");
      d.select(0, 0, 0, 5);
      assert.equal(d.key(k, { ctrlKey: true }).defaultPrevented, false, `⌃${k.toUpperCase()} goes to the browser`);
      assert.equal(d.md(), "Alpha one\n");
    }
  } finally { if (was) Object.defineProperty(globalThis, "navigator", was); else delete globalThis.navigator; }
});

test("words selected up to a table's start (Shift+Right at the end of the line above) and deleted: the table stays", () => {
  const d = openDoc("Before the table, some words.\n\n| Item | Amount |\n| --- | --- |\n| Flour | 12 |\n\nAfter the table.\n");
  d.caret(0, 10);
  const from = getSelection().getRangeAt(0), tbl = d.E.els.get(d.E.blocks[1].id);
  getSelection().setBaseAndExtent(from.startContainer, from.startOffset, tbl, 0);
  d.back();
  assert.equal(d.md(), "Before the\n\n| Item | Amount |\n| --- | --- |\n| Flour | 12 |\n\nAfter the table.\n");
  d.E.undo();
  assert.equal(d.words(0), "Before the table, some words.");
});
