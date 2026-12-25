// Words picked on a Markdown file's page are found again in the file, marks and links and all, and the other way round
// (viewer/md-words.js); and each block of the page says the line of the file it starts on (viewer/doc-md.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { align, inFile, onPage, said, sentences } from "../viewer/md-words.js";
import { parseDoc, docHtml } from "../viewer/doc-md.js";

const TEXT = `---
title: x
---

# Garden *club* plan

See [the list](https://example.com/list) and **bold words** here, 2 \\* 3 &amp; more <https://a.example/x>.
A second line of it with ![pic](a.png) after.

- [x] Seeds for **spring**
- [ ] Tools
  - spades _and_ forks
1. One
2. Two

| Bed | Crop |
| --- | --- |
| 1 | Beans **big** |

\`\`\`sh
npm start -- --x
echo hi
\`\`\`

> Meets in \`May\`.
> And June.

Setext head
===

Last words.
`;

test("each block says the line it starts on, on the page too", () => {
  const at = new Map(), blocks = parseDoc(TEXT, at), lines = TEXT.split("\n");
  const first = blocks.map((b) => lines[at.get(b)]);
  assert.deepEqual(first, ["---", "# Garden *club* plan", "See [the list](https://example.com/list) and **bold words** here, 2 \\* 3 &amp; more <https://a.example/x>.",
    "- [x] Seeds for **spring**", "- [ ] Tools", "  - spades _and_ forks", "1. One", "2. Two", "| Bed | Crop |", "```sh", "> Meets in `May`.", "Setext head", "Last words."]);
  const html = docHtml(blocks, { lines: at });
  assert.deepEqual([...html.matchAll(/<([a-z]\w*)[^>]* data-l="(\d+)"|<([a-z]\w*) data-l="(\d+)"/g)].map((m) => `${m[1] || m[3]} ${m[2] || m[4]}`),
    ["pre 1", "h1 5", "p 7", "li 10", "li 11", "li 12", "li 13", "li 14", "table 16", "pre 20", "blockquote 25", "h1 28", "p 31"]);
  assert.ok(!docHtml(parseDoc(TEXT)).includes("data-l"), "nothing more in a doc's own HTML");
});

test("words on the page are found in the file, and back", () => {
  const raw = TEXT.split("\n").slice(6, 8).join("\n"), shown = "See the list and bold words here, 2 * 3 & more https://a.example/x. A second line of it with  after.";
  const words = (w) => { const a = shown.indexOf(w), r = inFile(raw, shown, a, a + w.length); return r && raw.slice(...r); };
  assert.equal(words("the list"), "the list");
  assert.equal(words("bold words here"), "bold words** here");
  assert.equal(words("2 * 3 & more"), "2 \\* 3 &amp; more");
  assert.equal(words("https://a.example/x"), "https://a.example/x");
  assert.equal(words("with  after"), "with ![pic](a.png) after");
  const from = raw.indexOf("bold words**"), back = onPage(raw, shown, from, from + "bold words** here".length);
  assert.equal(shown.slice(...back), "bold words here");
  assert.equal(onPage(raw, shown, raw.indexOf("https://example.com"), raw.indexOf("/list)")), null, "a link's address shows nothing");
});

// Brackets and tags in code are its words: taken for links and markup, the block's words weren't found, and a comment on
// them said the block's first line.
test("code, in a block and in a line, is found letter for letter", () => {
  const code = ["const a = list[0](x);", "  <b>Hall</b> 900", "# not a heading", "", "f(a, b) => a &amp; b"], shown = code.join("\n");
  for (const raw of [`\`\`\`js\n${shown}\n\`\`\``, `~~~\n${shown}\n~~~`, `- \`\`\`js\n${shown}\n  \`\`\``]) for (const l of code.filter(Boolean)) {
    const w = l.trim(), a = shown.indexOf(w), r = inFile(raw, shown, a, a + w.length);
    assert.equal(r && raw.slice(...r), w, raw);
    assert.equal(shown.slice(...onPage(raw, shown, ...r)), w);
  }
  const raw = "Use `<b>` or `a[1](2)`, **not** ``a`b``, [here](x.html).", page = "Use <b> or a[1](2), not a`b, here.";
  for (const [w, file] of [["<b>", "<b>"], ["a[1](2)", "a[1](2)"], ["a`b", "a`b"], ["here", "here"], ["or a[1]", "or `a[1]"]]) {
    const a = page.indexOf(w), r = inFile(raw, page, a, a + w.length);
    assert.equal(r && raw.slice(...r), file);
  }
  const t = Date.now();
  align("`a ".repeat(20000) + "x", "x"); align("```\n".repeat(20000) + "x", "x");
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test("a list's mark, a table's bars, a quote's and a fence are not words", () => {
  const all = (raw, shown) => { const r = inFile(raw, shown, 0, shown.length); return r && raw.slice(...r); };
  assert.equal(all("- [x] Seeds for **spring**", "Seeds for spring"), "Seeds for **spring");
  assert.equal(all("12. One", "One"), "One");
  assert.equal(all("### Plan", "Plan"), "Plan");
  assert.equal(all("> Meets in `May`.\n> And June.", "Meets in May. And June."), "Meets in `May`.\n> And June.");
  const table = "| Bed | Crop |\n| --- | --- |\n| 1 | Beans **big** |", cells = "BedCrop1Beans big";
  const a = cells.indexOf("Beans"), r = inFile(table, cells, a, cells.length);
  assert.equal(table.slice(...r), "Beans **big");
  assert.equal(all("```sh\nnpm start -- --x\necho hi\n```", "npm start -- --x\necho hi"), "npm start -- --x\necho hi");
  assert.equal(all("Something else", "Other words"), null, "never a guess");
  // a piece of the file as a person reads it, also when it starts or ends inside a mark
  assert.deepEqual(["The north bed is **dry** in May.", "- [ ] Buy a hose", "dry** in May", "[The list](x.html), `path`\n- two", "## Beds", "plain"].map(said), ["The north bed is dry in May.", "Buy a hose", "dry in May", "The list, path\ntwo", "Beds", "plain"]);
  // long lines and odd marks end, and soon
  const t = Date.now();
  align("[".repeat(20000) + "x", "x"); align("<".repeat(20000) + "x", "x"); align("> ".repeat(20000) + "x", "x");
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test("the sentences of a block: over the file's own line ends, and none cut at a number or a short form", () => {
  const cut = (t) => sentences(t).map(([a, b]) => t.slice(a, b));
  assert.deepEqual(cut("We meet on Tuesday evenings\nin the shed. Bring gloves."), ["We meet on Tuesday evenings\nin the shed.", "Bring gloves."]);
  assert.deepEqual(cut("It costs 4.50 a day, e.g. for one bed. Ask first!"), ["It costs 4.50 a day, e.g. for one bed.", "Ask first!"]);
  assert.deepEqual(cut("  no full stop  "), ["no full stop"]);
  assert.deepEqual(cut("我们周二见面。请带手套。"), ["我们周二见面。", "请带手套。"]);
  assert.deepEqual(cut(" "), []);
});
