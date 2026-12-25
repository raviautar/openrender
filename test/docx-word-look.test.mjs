// A Word file brought in and sent out again looks cared for in Word: a word replaced by two people keeps each one's
// name on its half, a picture is centred and kept with its caption, a highlight is Word's own, a figure's number in
// its caption is Word's numbering field (lib/docx.mjs, lib/docx-in.mjs). Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip } from "../lib/zip.mjs";
import { file, p, r, png, R } from "./docx-samples.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const xmlOf = (buf) => readZip(buf).find((f) => f.name === "word/document.xml").data.toString("utf8");

test("out to Word again: a replace keeps both names, a picture is centred and kept with its caption, highlights and figure numbers are Word's own", async () => {
  const del = `<w:del w:id="1" w:author="Anna Brink" w:date="2026-12-10T09:30:00Z"><w:r><w:delText>forty</w:delText></w:r></w:del>`;
  const ins = `<w:ins w:id="2" w:author="Joris Veld" w:date="2026-12-10T09:00:00Z"><w:r><w:t>fifty</w:t></w:r></w:ins>`;
  const buf = file({
    styles: `<w:styles><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style></w:styles>`,
    rels: [`<Relationship Id="rI1" Type="${R}/image" Target="media/image1.png"/>`], media: { "image1.png": png },
    body: [
      p(`${r("We bake ")}${del}${ins}${r(" cakes a day.")}`),
      p(`${r("Mind the ")}<w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>oven door</w:t></w:r>${r(".")}`),
      p(`<w:r><w:drawing><wp:inline><wp:extent cx="3810000" cy="2857500"/><wp:docPr id="1" name="Picture 1" descr="The oven"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rI1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, '<w:jc w:val="center"/>'),
      p(r("Figure 1: The oven"), '<w:pStyle w:val="Caption"/><w:jc w:val="center"/>'),
    ].join(""),
  });
  const made = await (await fetch(`${S.url}/api/artifacts/import?file=bake.docx`, { method: "POST", body: buf })).json();
  const out = xmlOf(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${made.id}/doc/export?format=docx`)).arrayBuffer()));
  assert.match(out, /<w:del [^>]*w:author="Anna Brink"/, "taken out by Anna");
  assert.match(out, /<w:ins [^>]*w:author="Joris Veld"/, "put in by Joris");
  assert.match(out, /<w:highlight w:val="yellow"\/>/, "Word's own highlight");
  const picPara = out.split("<w:p>").concat(out.split("<w:p ")).find((x) => x.includes("<w:drawing>")) || "";
  assert.match(picPara, /<w:keepNext\/>/, "kept with its caption");
  assert.match(picPara, /<w:jc w:val="center"\/>/, "centred");
  assert.match(out, /SEQ Figure/, "the figure's number is a field");
});

test("the contents list has its page numbers at once: each line's page, rising, about where Word puts it", async () => {
  const { docx } = await import("../lib/docx.mjs");
  const { parseDoc } = await import("../viewer/doc-md.js");
  const md = "[[toc]]\n\n" + Array.from({ length: 12 }, (_, i) => `## Part ${i + 1}\n\n` + "A line of words about the plan that runs on for a while. ".repeat(40) + "\n").join("\n") + "\n<!-- pagebreak -->\n\n## After the break\n\nLast words.\n";
  const z = await docx("Plan", parseDoc(md));
  const x = readZip(z).find((f) => f.name === "word/document.xml").data.toString("utf8");
  const pages = [...x.matchAll(/PAGEREF _Heading\d+ \\h <\/w:instrText><\/w:r><w:r><w:fldChar w:fldCharType="separate"\/><\/w:r><w:r><w:t>(\d+)<\/w:t>/g)].map((m) => Number(m[1]));
  assert.equal(pages.length, 13);
  assert.ok(pages.every((n, i) => n >= 1 && (i === 0 || n >= pages[i - 1])), pages.join(" "));
  assert.ok(pages[11] >= 6 && pages[11] <= 10, pages.join(" "));
  assert.equal(pages[12], pages[11] + 1, "after a page break: the next page");
});

test("a caption's number that Word would count otherwise goes out as it reads, not as a field Word fills in anew", async () => {
  const words = ["Figure 1: Oven", "Table 2.1 Costs", "Figure 3: Shop", "Table 2024 results", "Figure 2a: Door", "Figure 2: Van", "Table 1 Staff"];
  const buf = file({
    styles: `<w:styles><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style></w:styles>`,
    body: words.map((t) => p(r(t), '<w:pStyle w:val="Caption"/>')).join(""),
  });
  const made = await (await fetch(`${S.url}/api/artifacts/import?file=captions.docx`, { method: "POST", body: buf })).json();
  const out = xmlOf(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${made.id}/doc/export?format=docx`)).arrayBuffer()));
  const lines = out.split("</w:p>").filter((x) => x.includes('w:val="Caption"'));
  assert.deepEqual(lines.map((x) => x.replace(/<w:instrText[^>]*>[^<]*<\/w:instrText>/g, "").replace(/<[^>]*>/g, "")), words, "every number reads as it did");
  assert.deepEqual(lines.map((x) => /SEQ \w+/.exec(x)?.[0] || null), ["SEQ Figure", null, null, null, null, "SEQ Figure", "SEQ Table"]);
});
