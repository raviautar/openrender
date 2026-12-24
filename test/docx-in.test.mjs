// A Word file brought in as a doc (lib/docx-in.mjs): files written the way Word, Google Docs and LibreOffice write
// them, our own export back in without loss, and files made to hurt it. Made-up words throughout.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../lib/zip.mjs";
import { readDocx, isDocx } from "../lib/docx-in.mjs";
import { docx } from "../lib/docx.mjs";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { startServer } from "./helpers.mjs";

import { file, word, p, r, pic, style, png, R } from "./docx-samples.mjs";

const md = (buf) => serializeDoc(readDocx(buf).blocks).trim();

test("a file Word made: title, headings, lists with levels and a start, a table with its header, a picture, a footnote, links, and comments with a reply", () => {
  const d = readDocx(word());
  assert.equal(d.title, "Bake sale plan");
  assert.deepEqual([...d.pictures.keys()], ["image1.png"]);
  assert.equal(md(word()), [
    "# The goal",
    "",
    "Forty cakes by _Friday_, **sold** at the [market](https://example.com/market) bad[^1].",
    "",
    "## Stalls",
    "",
    "- Bread",
    "  - Rye",
    "- Cakes",
    "",
    "3. Set up",
    "   1. Tables first",
    "4. Sell",
    "",
    "Price: two pounds each. {align=center}",
    "",
    "> A good cake sells itself.",
    "",
    "| Item | Cost |",
    "| --- | ---: |",
    "| Flour | 12 |",
    "| Total to come | |",
    "",
    "![A cake on a stand](assets/image1.png)",
    "",
    "<!-- pagebreak -->",
    "",
    "# After the break",
    "",
    "[^1]: Baked on Thursday night.",
  ].join("\n"));
  assert.deepEqual(d.comments.map((c) => [c.quote, c.author, c.text, c.replies.map((x) => x.text), c.resolved]), [
    ["Forty cakes", "Sam Baker", "Is forty enough?", ["Yes, with the market."], false],
    ["Price: two pounds each.", "Sam Baker", "Fixed the price.", [], true],
  ]);
  assert.deepEqual(d.notes, []);
});

// Google Docs: every run with its font, size and black colour spelled out, bold as w:val="1", headings by style id
// with an outline level, a list per numId, and its comments' ranges.
test("a file Google Docs made: its spelled-out fonts, sizes and black don't come in as marks; its lists and headings do", () => {
  const g = (t, more = "") => r(t, `<w:rFonts w:ascii="Arial" w:cs="Arial" w:eastAsia="Arial" w:hAnsi="Arial"/>${more}<w:color w:val="000000"/><w:sz w:val="22"/><w:szCs w:val="22"/>`);
  const buf = file({
    styles: `<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>${style("Normal", "normal")}${style("Heading1", "heading 1", '<w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:sz w:val="40"/></w:rPr>')}${style("Title", "Title")}</w:styles>`,
    numbering: `<w:numbering><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="●"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/><w:lvlText w:val="○"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num></w:numbering>`,
    body: [
      p(g("Garden club"), '<w:pStyle w:val="Title"/>'),
      p(g("Plan", '<w:b w:val="1"/>'), '<w:pStyle w:val="Heading1"/><w:keepNext w:val="0"/>'),
      p(g("Dig ") + g("early", '<w:b w:val="1"/>') + g(" and ") + g("water", '<w:i w:val="1"/><w:highlight w:val="yellow"/>') + g(" daily, ") + r("in red", '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="A3301F"/><w:sz w:val="22"/>') + g(".")),
      p(g("Seeds"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
      p(g("Beans"), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr>'),
      p(g("Sow"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
      p(g("Wait"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
      p(r("x = 1", '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:color w:val="000000"/><w:sz w:val="22"/>')),
    ].join(""),
  });
  const d = readDocx(buf);
  assert.equal(d.title, "Garden club");
  assert.equal(serializeDoc(d.blocks).trim(), "# Plan\n\nDig **early** and [_water_]{bg=yellow} daily, [in red]{color=red}.\n\n- Seeds\n  - Beans\n\n1. Sow\n2. Wait\n\n```\nx = 1\n```");
});

// LibreOffice: its own style names (Heading 1, Quotations, Preformatted Text, Text Body), a floating picture
// (wp:anchor), a field for a link, and its table without a header row.
test("a file LibreOffice made: its style names, a picture that floats, a link in a field, a table with no header", () => {
  const buf = file({
    styles: `<w:styles>${style("Normal", "Normal")}${style("Heading1", "Heading 1")}${style("Quotations", "Quotations")}${style("PreformattedText", "Preformatted Text")}${style("TextBody", "Text Body")}</w:styles>`,
    rels: [`<Relationship Id="rId9" Type="${R}/image" Target="media/image1.png"/>`],
    media: { "image1.png": png },
    body: [
      p(r("Choir notes"), '<w:pStyle w:val="Heading1"/>'),
      p(r("Sing softly, see ") + '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.org/score" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' + r("the score") + '<w:r><w:fldChar w:fldCharType="end"/></w:r>' + r("."), '<w:pStyle w:val="TextBody"/>'),
      p(r("Music is the space between notes."), '<w:pStyle w:val="Quotations"/>'),
      p(r("tempo: 72"), '<w:pStyle w:val="PreformattedText"/>'),
      p(r("key: G"), '<w:pStyle w:val="PreformattedText"/>'),
      p(`<w:r><w:drawing><wp:anchor><wp:extent cx="190500" cy="142875"/><wp:docPr id="2" name="Image1" descr="Choir logo"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`, '<w:jc w:val="right"/>'),
      `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="single"/><w:right w:val="nil"/><w:insideH w:val="single"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr><w:tr><w:tc>${p(r("Alto"))}</w:tc><w:tc>${p(r("4"))}</w:tc></w:tr><w:tr><w:tc>${p(r("Bass"))}</w:tc><w:tc>${p(r("3"))}</w:tc></w:tr></w:tbl>`,
    ].join(""),
  });
  assert.equal(md(buf), "# Choir notes\n\nSing softly, see [the score](https://example.org/score).\n\n> Music is the space between notes.\n\n```\ntempo: 72\nkey: G\n```\n\n<img src=\"assets/image1.png\" alt=\"Choir logo\" width=\"3%\" align=\"right\">\n\n| Alto | 4 |\n| --- | --- |\n| Bass | 3 |\n{header=off borders=rows}");
});

test("our own Word file back in: what the doc had, as it was", async () => {
  const src = `## Goal

Forty **cakes** by _Friday_, <u>under</u>, ~~gone~~, [a link](https://example.com) and \`code\` with a note[^1].

Centered words {align=center}

- one
  - nested
- two

3. third
4. fourth
   1. inner

- [x] done
- [ ] todo
  - [ ] nested todo
  - [x] nested done

> a quote

> [!tip] A tip here

| Item | Cost |
| --- | ---: |
| Van | 120 |
| **Boxes** | 30 |

![A cake](assets/cake.png)

---

\`\`\`
let a = 1;
let b = 2;
\`\`\`

[Red]{color=red} and [hi]{bg=yellow} and [big]{size=18}.

See [the goal](#goal).

$$
\\frac{1}{2} + \\sqrt{x}
$$

$$
\\sum_{i=1}^{n} i^2
$$

$$
\\hat{A} = D^{-1/2} A D^{-1/2}
$$

$$
M = \\begin{pmatrix} 1-\\alpha & \\alpha \\\\ \\alpha & 1-\\alpha \\end{pmatrix}
$$

$$
\\alpha(k) = \\begin{cases} \\frac{1}{2} & k < 10 \\\\ \\frac{1}{k} & k \\geq 10 \\end{cases}
$$

[^1]: The note text.`;
  const buf = docx("Bake sale", parseDoc(src), { image: (s) => (s === "assets/cake.png" ? { data: png, ext: "png", w: 40, h: 30 } : null) });
  const d = readDocx(buf);
  assert.equal(d.title, "Bake sale");
  const back = serializeDoc(d.blocks).trim(), want = src.replace("assets/cake.png", "assets/picture1.png");
  // the equations come back as LaTeX that draws the same, written Word's way round
  const { mathml } = await import("../viewer/doc-math.js");
  const eqs = (t) => [...t.matchAll(/\$\$\n([\s\S]*?)\n\$\$/g)].map((m) => m[1]);
  const drawn = (t) => mathml(t).replace(/<annotation[\s\S]*<\/annotation>/, "").replace(/<\/?mrow>/g, "");
  assert.deepEqual(eqs(back).map(drawn), eqs(want).map(drawn));
  assert.equal(back.replace(/\$\$\n[\s\S]*?\n\$\$/g, "$$$$"), want.replace(/\$\$\n[\s\S]*?\n\$\$/g, "$$$$"));
  assert.deepEqual(d.notes, []);
});

test("Word's own: x² and H₂O raised and lowered, a Wingdings ✓, a Symbol α, capitals shown as capitals, an equation among words", () => {
  const sym = (font, ch) => `<w:r><w:sym w:font="${font}" w:char="${ch}"/></w:r>`;
  const buf = file({ body: [
    p(r("E = mc") + '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r>' + r(" and H") + '<w:r><w:rPr><w:vertAlign w:val="subscript"/></w:rPr><w:t>2</w:t></w:r>' + r("O")),
    p(r("done ") + sym("Wingdings", "F0FC") + r(" and ") + sym("Symbol", "F061") + r(" and ") + sym("Wingdings", "F0F0")),
    p('<w:r><w:rPr><w:caps/></w:rPr><w:t xml:space="preserve">small caps text</w:t></w:r>'),
    p(r("Area ") + '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>π</m:t></m:r><m:sSup><m:e><m:r><m:t>r</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>' + r(" here")),
  ].join("") });
  const d = readDocx(buf);
  assert.deepEqual(serializeDoc(d.blocks).trim().split("\n\n"), ["E = mc² and H₂O", "done ✓ and α and ", "SMALL CAPS TEXT", "Area $\\pi {r}^{2}$ here"]);
  assert.deepEqual(d.notes, ["A sign from a symbol font with no letter like it was left out."]);
});

test("what can't come along is said in a sentence each: header and footer, tracked changes, an equation, a chart, a picture browsers can't show", () => {
  const buf = file({
    rels: [`<Relationship Id="h1" Type="${R}/header" Target="header1.xml"/>`, `<Relationship Id="e1" Type="${R}/image" Target="media/image1.emf"/>`],
    media: { "image1.emf": Buffer.from("emf") },
    body: [
      p(r("Kept") + '<w:ins w:id="1">' + r(" and added") + '</w:ins><w:del w:id="2"><w:r><w:delText> and taken out</w:delText></w:r></w:del>'),
      p('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>a+b</m:t></m:r></m:oMath>'),
      p('<w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="x"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'),
      p(pic("e1", "old picture")),
    ].join(""),
  });
  const d = readDocx(buf);
  assert.equal(serializeDoc(d.blocks).trim(), "Kept and added\n\n$a+b$");
  // (Its header and footer, and its tracked changes, are said by whoever brings it in: kept and given back, or
  // suggestions; lib/docx-in.mjs bring and into, test/docx-word-keep.test.mjs.)
  assert.ok(d.headFoot);
  assert.equal(d.counts.tracked, 2);
  assert.deepEqual(d.notes, [
    "A chart didn't come in: in Word, copy it as a picture first.",
    "Pictures in a format a browser can't show (EMF) didn't come in.",
  ]);
});

test("files made to hurt it end in a plain sentence, in time: an old or locked file, a DOCTYPE, a deep nest, too many parts, a link that runs a script, a part outside the zip", () => {
  const ole = Buffer.alloc(64); ole.writeUInt32BE(0xd0cf11e0, 0);
  assert.equal(isDocx(ole), true);
  assert.throws(() => readDocx(ole), /old Word file \(\.doc\) or a locked one/);
  assert.equal(isDocx(Buffer.from("just text, called .docx")), false);
  assert.throws(() => readDocx(zip([{ name: "word/document.xml", data: '<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document/>' }])), /DOCTYPE/);
  const deep = "<w:sdt><w:sdtContent>".repeat(400) + p(r("x")) + "</w:sdtContent></w:sdt>".repeat(400);
  assert.throws(() => readDocx(file({ body: deep })), /nested too deep/);
  const many = p(r("x")).repeat(30000);
  const t0 = Date.now();
  assert.throws(() => readDocx(file({ body: many }), { limits: { nodes: 50000 } }), /more in it than fits here/);
  assert.ok(Date.now() - t0 < 3000);
  // A relationship that climbs out of the package finds nothing; a script link is only its words.
  const out = file({ rels: [`<Relationship Id="x" Type="${R}/image" Target="../../../../etc/passwd"/>`, `<Relationship Id="j" Type="${R}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>`], body: p(pic("x", "nope")) + p('<w:hyperlink r:id="j">' + r("click") + "</w:hyperlink>") });
  assert.equal(md(out), "click");
  // Too many pictures: the first ones, and the rest said.
  const pics = file({ rels: Array.from({ length: 5 }, (_, k) => `<Relationship Id="i${k}" Type="${R}/image" Target="media/p${k}.png"/>`), media: Object.fromEntries(Array.from({ length: 5 }, (_, k) => [`p${k}.png`, png])), body: Array.from({ length: 5 }, (_, k) => p(pic(`i${k}`, `p${k}`))).join("") });
  const d = readDocx(pics, { limits: { pictures: 2 } });
  assert.equal(d.pictures.size, 2);
  assert.deepEqual(d.notes, ["Only the first 2 pictures came in; 3 more didn't."]);
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const send = async (name, body) => { const res = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": "application/zip" }, body }); return { status: res.status, r: await res.json() }; };

test("the import: a Word file is a doc named by its title, its picture under assets, its comments on their words with the reply and the one done; what isn't a Word file is said so", async () => {
  const { status, r } = await send("Plan.docx", word());
  assert.equal(status, 201);
  assert.equal(r.type, "doc");
  assert.equal(r.title, "Bake sale plan");
  assert.equal(r.comments, 2);
  const tab = (await (await fetch(`${S.url}/api/artifacts/${r.id}/doc`)).json());
  const t = tab.tabs?.[0]?.id || "t1";
  const text = (await (await fetch(`${S.url}/api/artifacts/${r.id}/doc/tabs/${t}`)).json()).markdown;
  assert.match(text, /^# The goal\n/);
  assert.equal((await fetch(`${S.url}/a/${r.id}/files/assets/image1.png`)).status, 200);
  const threads = await (await fetch(`${S.url}/api/artifacts/${r.id}/comments`)).json();
  const list = threads.threads || threads;
  assert.deepEqual(list.map((x) => [x.anchor.quote, x.messages.map((m) => m.text), x.resolved]), [
    ["Forty cakes", ["Sam Baker (in Word): Is forty enough?", "Robin Lee (in Word): Yes, with the market."], false],
    ["Price: two pounds each.", ["Sam Baker (in Word): Fixed the price."], true],
  ]);
  const bad = await send("Letter.docx", Buffer.from("not a zip at all"));
  assert.equal(bad.status, 400);
  assert.match(bad.r.error, /isn't a Word file\. It may be another kind of file given a Word name/);
  const old = Buffer.alloc(64); old.writeUInt32BE(0xd0cf11e0, 0);
  const o = await send("Old.docx", old);
  assert.equal(o.status, 400);
  assert.match(o.r.error, /old Word file \(\.doc\) or a locked one/);
});

test("the import: a Word file with no title of its own is named by its first heading, which then leaves the text", async () => {
  const h = await send("Minutes.docx", file({ styles: `<w:styles>${style("Heading1", "heading 1")}</w:styles>`, body: p(r("Minutes of the club"), '<w:pStyle w:val="Heading1"/>') + p(r("We met at six.")) }));
  assert.equal(h.r.title, "Minutes of the club");
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${h.r.id}/doc/tabs/t1`)).json()).markdown.trim(), "We met at six.");
});

test("our own Word file back in: a code block's language and a contents list's depth come back", () => {
  const src = "[[toc: 2]]\n\n# A\n\n## B\n\n### C\n\n```js\nlet a = 1;\n```\n\n```c++\nint x;\n```\n\n```\nplain\n```\n";
  assert.equal(serializeDoc(readDocx(docx("T", parseDoc(src))).blocks), src);
});

test("the import: a file that starts one comment in every paragraph, or names comments it hasn't, makes one comment and comes in at once", async () => {
  const comments = `<w:comments><w:comment w:id="0" w:author="Sam Baker"><w:p>${r("Check this")}</w:p></w:comment></w:comments>`;
  const body = Array.from({ length: 8000 }, (_, i) => `<w:p><w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="${i + 1}"/>${r(`Line ${i}`)}<w:commentRangeEnd w:id="${i + 1}"/></w:p>`).join("")
    + Array.from({ length: 2000 }, (_, i) => p(`${r("x")}<w:r><w:commentReference w:id="${9000 + i}"/></w:r>`)).join("");
  const t0 = Date.now();
  const { status, r: got } = await send("Marks.docx", file({ body, comments }));
  assert.equal(status, 201, JSON.stringify(got));
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  assert.equal(got.comments, 1);
  const threads = await (await fetch(`${S.url}/api/artifacts/${got.id}/comments`)).json();
  assert.deepEqual((threads.threads || threads).map((x) => [x.anchor.quote, x.messages[0].text]), [["Line 0", "Sam Baker (in Word): Check this"]]);
});
