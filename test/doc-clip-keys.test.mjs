// What a writer from Google Docs and Word expects of the clipboard and Undo: Word's bold and italic come along in a
// paste, words pasted while suggesting are a suggestion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, document } from "./doc-dom.mjs";

// htmlToMarkdown reads with DOMParser: the fake page's own HTML reader stands in (Word's bare and single-quoted
// attribute values written as a browser reads them).
globalThis.DOMParser ??= class { parseFromString(html) {
  const body = document.createElement("div");
  body.innerHTML = String(html).replace(/<!--[\s\S]*?-->/g, "").replace(/(\s[\w:-]+)='([^']*)'/g, (m, a, v) => `${a}="${v.replace(/"/g, "&quot;")}"`).replace(/(\s[\w:-]+)=([^\s"'>]+)/g, '$1="$2"').replace(/<\/?o:p>/g, "");
  return { body, querySelectorAll: (q) => body.querySelectorAll(q), querySelector: (q) => body.querySelector(q), createTreeWalker: (n) => document.createTreeWalker(n) };
} };

const paste = (d, plain, html = "") => fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? plain : k === "text/html" ? html : ""), files: [] } });
function typeIn(root, text) {
  for (const ch of text) {
    const e = fire(root, "beforeinput", { inputType: "insertText", data: ch });
    if (e.defaultPrevented) continue;
    const sel = getSelection(), r = sel.getRangeAt(0);
    let t = r.startContainer, o = r.startOffset;
    if (t.nodeType !== 3) { const x = document.createTextNode(""); t.insertBefore(x, t.childNodes[o] || null); t = x; o = 0; }
    t.data = t.data.slice(0, o) + ch + t.data.slice(o);
    sel.setBaseAndExtent(t, o + 1, t, o + 1);
    fire(root, "input", { inputType: "insertText", data: ch });
  }
}

test("Word's bold and italic stay bold and italic when pasted (Word marks each with mso-bidi-…:normal)", () => {
  const d = openDoc("\n");
  d.caret(0, 0);
  paste(d, "Pay the Goods now", "<p class=MsoNormal>Pay the <b style='mso-bidi-font-weight:normal'>Goods</b> <i style='mso-bidi-font-style:normal'>now</i><o:p></o:p></p>");
  assert.equal(d.md().trim(), "Pay the **Goods** _now_");
  // Google Docs' wrapper still isn't bold, its weight-700 words still are.
  const g = openDoc("\n");
  g.caret(0, 0);
  paste(g, "Plain bold", '<b style="font-weight:normal;" id="docs-internal-guid-x"><span style="font-weight:400">Plain </span><span style="font-weight:700">bold</span></b>');
  assert.equal(g.md().trim(), "Plain **bold**");
});

test("words on one line pasted while suggesting are a suggestion, as typed ones are", () => {
  const d = openDoc("Fresh bread\n", { suggest: true });
  d.caret(0, 5);
  paste(d, " rye");
  assert.deepEqual(d.suggestions(), [["", " rye"]]);
  assert.equal(d.shown(0), "Fresh[ rye] bread");
  assert.equal(d.md(), "Fresh bread\n", "the doc itself is as it was");
  assert.deepEqual(d.said(), []);
});

test("as a word ends, -- becomes a dash, (c) ©, 1/2 ½ and -> →, as Google Docs and Word do; one Undo gives the letters back", () => {
  const cases = [["word -- word ", "word — word "], ["word--word ", "word—word "], ["(c) 2026 (tm) ", "© 2026 ™ "], ["1/2 cup, 11/2 ", "½ cup, 11/2 "], ["a -> b ", "a → b "]];
  for (const [typed, shows] of cases) {
    const d = openDoc("\n");
    d.caret(0, 0);
    typeIn(d.root, typed);
    assert.equal(d.words(0), shows, typed);
  }
  const d = openDoc("\n");
  d.caret(0, 0);
  typeIn(d.root, "(c) ");
  d.E.undo();
  assert.equal(d.words(0), "(c) ");
  const r = openDoc("\n");
  r.caret(0, 0);
  typeIn(r.root, "--- ");
  assert.equal(r.E.blocks[0].type, "divider", "--- on its own line is still a rule");
});

test("pasted from a web page: a colour or a highlight somebody chose comes along, the page's own black, grey, white and link blue don't", () => {
  const d = openDoc("\n");
  d.caret(0, 0);
  paste(d, "x", '<p style="color: rgb(32, 33, 36); background-color: rgb(255, 255, 255);">Plain words, <span style="color: rgb(200, 0, 0);">red ones</span>, <span style="background-color: rgb(255, 255, 0);">marked ones</span>, <mark>a mark</mark>, <span style="color:#777">grey</span>, <a href="https://x.test" style="color: rgb(26, 13, 171)">a link</a>, <code style="background:#f1f3f4">code</code>.</p>');
  assert.equal(d.md().trim(), "Plain words, [red ones]{color=#c80000}, [marked ones]{bg=#ffff00}, [a mark]{bg=#ffff00}, grey, [a link](https://x.test), `code`.");
});

test("pasted from a page that writes all its words in one colour (navy): that colour is the page's, it goes; Google Docs' black too", () => {
  const d = openDoc("\n");
  d.caret(0, 0);
  const navy = (t) => `<p style="color:#1b2a6b">${t}</p>`;
  paste(d, "x", navy("The plan for the new shop opens with the rent, then the ovens, then who works when.") + navy("Then the money: what comes in each week and what goes out, and the <span style=\"color:#d00000\">risk</span> in it."));
  assert.equal(d.md().trim(), "The plan for the new shop opens with the rent, then the ovens, then who works when.\n\nThen the money: what comes in each week and what goes out, and the [risk]{color=#d00000} in it.");
  const g = openDoc("\n");
  g.caret(0, 0);
  paste(g, "x", '<b style="font-weight:normal;" id="docs-internal-guid-x"><span style="color:#000000;background-color:transparent;font-weight:400">Black words </span><span style="color:#000000;background-color:#ffff00">marked</span></b>');
  assert.equal(g.md().trim(), "Black words [marked]{bg=#ffff00}");
});
