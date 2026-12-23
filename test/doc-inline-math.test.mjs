// An equation in a line ($…$) is drawn, not shown as its dollars, in the page, the HTML, the PDF and Word, and comes
// back from Word the same; HTML's named signs (&copy;, &mdash;) read as the signs. Round 10's walk: an agent's
// $E_{\text{yes}}$ under a formula showed as typed, so it rewrote its own words as "E yes".

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, docHtml, inlineHtml, readText } from "../viewer/doc-md.js";
import { mathml } from "../viewer/doc-math.js";
import { docx, unzipStored } from "../lib/docx.mjs";
import { readDocx } from "../lib/docx-in.mjs";

const inl = (md) => parseDoc(md)[0].inl;

test("$…$ in a line is an equation; prices, code and escaped dollars stay words, and all is written back as it was", () => {
  assert.deepEqual(inl("Total is $B + \\sum E_{\\text{yes}}$ euros."), [{ text: "Total is " }, { atom: "math", tex: "B + \\sum E_{\\text{yes}}" }, { text: " euros." }]);
  assert.deepEqual(inl("Inline $$x^2$$ too.")[1], { atom: "math", tex: "x^2", two: true });
  for (const md of ["Between $5 and $10, US$5 to US$6.", "Use `$x$` in code.", "Here $x$5 and $ y$.", "Escaped \\$x\\$ stays.", "$HOME and $PATH"]) assert.ok(inl(md).every((r) => !r.atom), md);
  for (const md of ["Total is $a+b$ euros, and $5 is cheap.\n", "**$x$** and $$y$$ and $E_{\\text{yes}}$\n", "Between $5 and $10.\n"]) assert.equal(serializeDoc(parseDoc(md)), md, md);
  // Words typed with dollars in them stay words: they are written escaped.
  const typed = [{ type: "p", inl: [{ text: "costs $x$ today" }], attrs: {}, indent: 0 }];
  assert.deepEqual(parseDoc(serializeDoc(typed))[0].inl, [{ text: "costs $x$ today" }]);
  // A reader of the words sees its LaTeX.
  assert.equal(readText(inl("Area $\\pi r^2$ here")), "Area \\pi r^2 here");
});

test("an equation in a line is drawn in the HTML and PDF as MathML, and is Word's own equation in a .docx, both ways", () => {
  const blocks = parseDoc("Area $\\pi r^2$ here.\n");
  const html = docHtml(blocks, { math: mathml });
  assert.match(html, /Area <span class="math-in"><math[^>]*>.*<\/math><\/span> here\./s);
  assert.doesNotMatch(html, /\$/);
  assert.match(inlineHtml(blocks[0].inl), /<code>\$\\pi r\^2\$<\/code>/, "without a drawer its LaTeX shows as code");
  const x = unzipStored(docx("Area", blocks))["word/document.xml"].toString();
  assert.match(x, /<w:t xml:space="preserve">Area <\/w:t><\/w:r><m:oMath>.*<\/m:oMath><w:r>/s);
  const back = readDocx(docx("Area", blocks));
  const p = back.blocks.find((b) => b.type === "p" && readText(b.inl).includes("Area"));
  assert.deepEqual(p.inl.map((r) => r.atom || r.text), ["Area ", "math", " here."]);
  assert.match(p.inl[1].tex, /\\pi/);
  // A sum with no limits was Word's plain ∑ and came back as that sign: it is \sum again.
  const sum = serializeDoc(readDocx(docx("S", parseDoc("$$\nB + \\sum E_{\\text{yes}}\n$$\n"))).blocks);
  assert.match(sum, /B\+\\sum \{?E\}?_\{\\text\{yes\}\}/);
});

test("HTML's named signs read as the signs; an unknown name stays as written", () => {
  assert.deepEqual(inl("Made by &copy; 2026 &mdash; &euro;5 &frac12; &Eacute;&eacute; &bogus;"), [{ text: "Made by © 2026 — €5 ½ Éé " }, { text: "&bogus;", md: true }]);
  assert.equal(serializeDoc(parseDoc("Made by &copy; 2026 &mdash; now\n")), "Made by &copy; 2026 &mdash; now\n", "kept as written until edited");
});
