// ``` typed at a line's start makes a code block at once; a language's name typed as its first line and then Return
// is the block's language (```ts), not a line of code. Anything else stays code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";

// What a browser does with a key the editor leaves to it: the letters go in at the caret (as in doc-undo.test.mjs).
function press(d, text) {
  for (const ch of text) {
    const e = fire(d.root, "beforeinput", { inputType: "insertText", data: ch });
    if (e.defaultPrevented) continue;
    const s = getSelection();
    let n = s.anchorNode, o = s.anchorOffset;
    if (n.nodeType !== 3) { const t = document.createTextNode(""); n.insertBefore(t, n.childNodes[o] || null); n = t; o = 0; }
    n.data = n.data.slice(0, o) + ch + n.data.slice(o);
    s.setBaseAndExtent(n, o + 1, n, o + 1);
    fire(d.root, "input", { inputType: "insertText", data: ch });
  }
}

test("```ts and Return: a code block in ts, the caret in it; ```x = 1 and Return: code", () => {
  const d = openDoc("\n");
  d.caret(0, 0);
  press(d, "```ts");
  d.input("insertParagraph");
  const b = d.E.blocks[0];
  assert.deepEqual([b.type, b.lang, b.text], ["code", "ts", ""]);
  press(d, "let a = 1;");
  assert.equal(d.md(), "```ts\nlet a = 1;\n```\n");
  d.E.undo();
  assert.deepEqual([d.E.blocks[0].lang, d.E.blocks[0].text], ["ts", ""]);

  const c = openDoc("\n");
  c.caret(0, 0);
  press(c, "```main");
  c.input("insertParagraph");
  press(c, "x");
  assert.deepEqual([c.E.blocks[0].lang, c.E.blocks[0].text], ["", "main\nx"]);
});
