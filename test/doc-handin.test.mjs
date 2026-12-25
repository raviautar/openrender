// A doc to hand in, as Word and PDF: Word's own footnotes, the page number at the foot of each page, a table of
// contents Word fills with page numbers, A4 or Letter, and a table's caption kept on its page. Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { startServer } from "./helpers.mjs";
import { parseDoc, docPage } from "../viewer/doc-md.js";
import { docx } from "../lib/docx.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

function parts(buf) {
  const out = {};
  for (let i = 0; i < buf.length - 30; i++) {
    if (buf.readUInt32LE(i) !== 0x04034b50) continue;
    const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18), n = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const data = buf.slice(i + 30 + n + extra, i + 30 + n + extra + size);
    out[buf.slice(i + 30, i + 30 + n).toString()] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
  }
  return out;
}

const PAPER = `[[toc]]

# Introduction

Cities with more trees stay cooler.[^1] See [the data](https://example.test/data).

*Table 1: Surface heat by district*

| District | Heat |
|---|---|
| North | 34 °C |
| South | 32 °C |

## Method

Sensors on lamp posts.[^2]

| Street | Trees |
|---|---|
| Elm | 40 |

*Table 2: Trees per street*

[^1]: Measured at noon in July, see [the notes](https://example.test/notes).
[^2]: Every ten minutes.
[^3]: A note nobody cites.
`;

test("Word: footnotes are Word's own, at the foot of their page", () => {
  const p = parts(docx("Trees and heat", parseDoc(PAPER)));
  const doc = p["word/document.xml"], notes = p["word/footnotes.xml"];
  assert.deepEqual(doc.match(/<w:footnoteReference w:id="\d+"\/>/g), ['<w:footnoteReference w:id="1"/>', '<w:footnoteReference w:id="2"/>']);
  assert.match(notes, /<w:footnote w:type="separator" w:id="-1">/);
  assert.match(notes, /<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"\/><\/w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"\/><\/w:rPr><w:footnoteRef\/><\/w:r>.*Measured at noon in July/);
  // A link in a note has its own relationship in the notes' part.
  assert.match(notes, /<w:hyperlink r:id="rIdN1" w:history="1">/);
  assert.match(p["word/_rels/footnotes.xml.rels"], /Id="rIdN1".*Target="https:\/\/example.test\/notes"/);
  assert.match(p["word/_rels/document.xml.rels"], /Target="footnotes.xml"/);
  assert.match(p["[Content_Types].xml"], /PartName="\/word\/footnotes.xml"/);
  // The note nobody cites stays at the end of the text, as before.
  assert.match(doc, /A note nobody cites/);
  assert.doesNotMatch(doc, /Measured at noon/);
});

test("Word: the page number at the foot, a contents Word fills with page numbers, Letter or A4", () => {
  const p = parts(docx("Trees and heat", parseDoc(PAPER), { paper: "a4" }));
  const doc = p["word/document.xml"];
  assert.match(doc, /<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"\/><w:pgSz w:w="11906" w:h="16838"\/>/);
  assert.match(p["word/footer1.xml"], /<w:instrText xml:space="preserve"> PAGE <\/w:instrText>/);
  assert.match(doc, /<w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u <\/w:instrText>/);
  assert.equal((doc.match(/PAGEREF _Heading\d+ \\h/g) || []).length, 2);
  assert.match(p["word/settings.xml"], /<w:updateFields w:val="true"\/>/);
  assert.match(p["word/styles.xml"], /w:styleId="TOC1".*<w:tab w:val="right" w:leader="dot" w:pos="9026"\/>/);
  // Letter by default; no contents, no question about fields when Word opens it.
  const q = parts(docx("Plain", parseDoc("# One\n\nWords.\n")));
  assert.match(q["word/document.xml"], /<w:pgSz w:w="12240" w:h="15840"\/>/);
  assert.doesNotMatch(q["word/settings.xml"], /updateFields/);
  assert.ok(!q["word/footnotes.xml"]);
});

test("Word and PDF: a table's caption stays on its page", () => {
  const doc = parts(docx("Trees and heat", parseDoc(PAPER)))["word/document.xml"];
  // Above it: keep with the next (the table).
  assert.match(doc, /<w:p(?: w14:paraId="[0-9A-F]{8}")?><w:pPr><w:keepNext\/><\/w:pPr><w:r><w:rPr><w:i\/>(<w:iCs\/>)?<\/w:rPr><w:t xml:space="preserve">Table 1: Surface heat by district/);
  // Under it: every row of that table keeps with the next.
  const second = doc.slice(doc.indexOf(">Elm<") - 400, doc.indexOf(">Elm<"));
  assert.match(second, /<w:keepNext\/>/);
  const html = docPage("Trees and heat", parseDoc(PAPER), { paper: "a4" });
  assert.match(html, /<p class="cap-next"><em>Table 1: Surface heat by district<\/em><\/p>/);
  assert.match(html, /<p class="cap-after"><em>Table 2: Trees per street<\/em><\/p>/);
  assert.match(html, /p\.cap-next\{break-after:avoid/);
  assert.match(html, /@page\{size:A4;[^}]*@bottom-center\{content:counter\(page\)/);
  assert.doesNotMatch(docPage("x", parseDoc("Words.\n")), /@page\{size/);
});

test("the export takes the paper", async () => {
  const post = async (p, body, method = "POST") => (await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const a = await post("/api/artifacts", { type: "doc", title: "Trees" });
  await post(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: PAPER }, "PUT");
  const get = async (q) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?${q}`)).arrayBuffer());
  assert.match(parts(await get("format=docx&paper=a4"))["word/document.xml"], /w:w="11906"/);
  assert.match(parts(await get("format=docx&paper=letter"))["word/document.xml"], /w:w="12240"/);
  assert.match(parts(await get("format=docx&paper=tabloid"))["word/document.xml"], /w:w="12240"/);
  assert.match((await get("format=print&paper=a4")).toString(), /@page\{size:A4/);
});
