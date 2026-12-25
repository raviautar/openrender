// A Word file brought in keeps what a doc can't show and gives it back when the doc goes to Word again: its header and
// footer, its sections' pages (a landscape one among them), its headings' numbers, Subtitle and Caption, when its
// comments were written; its tracked changes come in as suggestions by who made them. Said once, after the import.
// Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readDocx } from "../lib/docx-in.mjs";
import { unzipStored } from "../lib/docx.mjs";
import { zip } from "../lib/zip.mjs";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const p = (t, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
function sample() {
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
${p("Harbour plan", "Title")}${p("A made-up plan for the river quay", "Subtitle")}
${p("Goals", "Heading1")}
<w:p><w:commentRangeStart w:id="1"/><w:r><w:t xml:space="preserve">We open the quay in spring.</w:t></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">The budget is </w:t></w:r><w:del w:id="5" w:author="Mira Holt" w:date="2025-03-02T10:00:00Z"><w:r><w:delText>forty</w:delText></w:r></w:del><w:ins w:id="6" w:author="Mira Holt" w:date="2025-03-02T10:00:00Z"><w:r><w:t>fifty</w:t></w:r></w:ins><w:r><w:t xml:space="preserve"> thousand.</w:t></w:r></w:p>
${p("Scope", "Heading2")}
<w:p><w:r><w:t>Before the wide table.</w:t></w:r><w:ins w:id="7" w:author="Tom Reyes" w:date="2025-03-03T09:00:00Z"><w:r><w:t xml:space="preserve"> Added by Tom.</w:t></w:r></w:ins></w:p>
<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>
${p("Wide numbers", "Heading1")}${p("Figure 1: the quay from above", "Caption")}
<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>
${p("Back to tall pages.")}
<w:sectPr><w:headerReference w:type="default" r:id="rId8"/><w:footerReference w:type="default" r:id="rId9"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Heading1"/><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum><w:num w:numId="3"><w:abstractNumId w:val="7"/></w:num></w:numbering>`;
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}>${p("Quay project, draft")}</w:hdr>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}>${p("Made-up footer text")}</w:ftr>`;
  const comments = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${W}><w:comment w:id="1" w:author="Ana Lind" w:date="2025-02-14T08:30:00Z" w:initials="AL"><w:p><w:r><w:t>Which spring?</w:t></w:r></w:p></w:comment></w:comments>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
<Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zip([{ name: "[Content_Types].xml", data: ct }, { name: "_rels/.rels", data: root }, { name: "word/document.xml", data: doc }, { name: "word/_rels/document.xml.rels", data: rels }, { name: "word/styles.xml", data: styles }, { name: "word/numbering.xml", data: numbering }, { name: "word/header1.xml", data: header }, { name: "word/footer1.xml", data: footer }, { name: "word/comments.xml", data: comments }]);
}

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const get = async (p) => { const r = await fetch(S.url + p); if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); return r.json(); };

test("Word in and out again: header, footer, landscape section, heading numbers, Subtitle, Caption, comment dates, tracked changes", async () => {
  const res = await fetch(`${S.url}/api/artifacts/import?file=quay.docx`, { method: "POST", headers: { "content-type": "application/zip" }, body: sample() });
  assert.equal(res.status, 201);
  const r = await res.json();
  const id = r.made[0];
  // Said once: what is kept for Word, and that the changes are suggestions now.
  assert.equal(r.notes.filter((n) => /header and footer/.test(n)).length, 1);
  assert.ok(r.notes.some((n) => /Kept with the doc and given back when you export it as Word: its header and footer, its landscape pages/.test(n)));
  assert.ok(r.notes.some((n) => /tracked changes came in as 2 suggestions by Mira Holt, Tom Reyes/.test(n)));

  // The words as they were before the changes; each change a suggestion by its author, at its time.
  const md = (await get(`/api/artifacts/${id}/doc/tabs/t1`)).markdown;
  assert.match(md, /The budget is forty thousand\./);
  assert.match(md, /^A made-up plan for the river quay \{style=subtitle\}$/m);
  assert.match(md, /^Figure 1: the quay from above \{style=caption\}$/m);
  assert.match(md, /<!-- word-section 1 -->[\s\S]*# Wide numbers[\s\S]*<!-- word-section 2 -->/);
  const sg = (await get(`/api/artifacts/${id}/doc/suggestions`)).items;
  assert.deepEqual(sg.map((s) => [s.quote, s.text, s.author.name, s.at]), [
    ["forty", "fifty", "Mira Holt", "2025-03-02T10:00:00.000Z"],
    ["", " Added by Tom.", "Tom Reyes", "2025-03-03T09:00:00.000Z"],
  ]);
  // A comment keeps when it was written in Word.
  const th = (await get(`/api/artifacts/${id}/comments`)).threads;
  assert.equal(th[0].messages[0].at, "2025-02-14T08:30:00.000Z");
  assert.equal(th[0].messages[0].text, "Ana Lind (in Word): Which spring?");
  // The headings' numbers, for the page and the Word file.
  assert.deepEqual((await get(`/api/artifacts/${id}/doc`)).word, { headNum: ["%1.", "%1.%2"], sections: 2, headFoot: true });

  // Out to Word: the header and footer as they were, each section's page, the headings numbered, the styles kept.
  const out = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`);
  assert.equal(out.status, 200);
  const buf = Buffer.from(await out.arrayBuffer());
  const files = unzipStored(buf), part = (n) => files[n]?.toString("utf8") || "";
  assert.match(part("word/kept/header1.xml"), /Quay project, draft/);
  assert.match(part("word/kept/footer2.xml"), /Made-up footer text/);
  const sects = part("word/document.xml").match(/<w:sectPr>.*?<\/w:sectPr>/gs);
  assert.equal(sects.length, 3);
  assert.match(sects[1], /w:orient="landscape"/);
  assert.match(sects[0], /<w:headerReference w:type="default" r:id="rIdK1"\/><w:footerReference w:type="default" r:id="rIdK2"\/>/);
  assert.match(part("word/_rels/document.xml.rels"), /Id="rIdK1" Type="[^"]+\/header" Target="kept\/header1.xml"/);
  assert.match(part("[Content_Types].xml"), /PartName="\/word\/kept\/footer2.xml" ContentType="[^"]+footer\+xml"/);
  assert.match(part("word/numbering.xml"), /<w:lvlText w:val="%1\.%2"\/>/);
  assert.ok(part("word/numbering.xml").indexOf('w:abstractNumId="2"') < part("word/numbering.xml").indexOf("<w:num "), "every abstractNum before the nums");
  assert.match(part("word/styles.xml"), /w:styleId="Heading2">.*?<w:numPr><w:ilvl w:val="1"\/><w:numId w:val="900"\/><\/w:numPr>/s);
  assert.match(part("word/document.xml"), /<w:pStyle w:val="Subtitle"\/>.*A made-up plan/s);
  // Its suggestions are Word's tracked changes again, by who made them, when.
  assert.match(part("word/document.xml"), /<w:del w:id="\d+" w:author="Mira Holt" w:date="2025-03-02T10:00:00Z"><w:r>(<w:rPr>.*?<\/w:rPr>)?<w:delText xml:space="preserve">forty<\/w:delText><\/w:r><\/w:del><w:ins w:id="\d+" w:author="Mira Holt" w:date="2025-03-02T10:00:00Z"><w:r>(<w:rPr>.*?<\/w:rPr>)?<w:t xml:space="preserve">fifty<\/w:t><\/w:r><\/w:ins>/);
  assert.match(part("word/document.xml"), /<w:ins w:id="\d+" w:author="Tom Reyes"[^>]*><w:r>(<w:rPr>.*?<\/w:rPr>)?<w:t xml:space="preserve"> Added by Tom\.<\/w:t>/);
  assert.equal(decodeURIComponent(out.headers.get("x-openrender-left-out") || ""), "");
  // And in again, it is the same file to us.
  const d = readDocx(buf);
  assert.deepEqual(d.changes.map((c) => [c.del, c.author, c.text]), [[true, "Mira Holt", "forty"], [false, "Mira Holt", "fifty"], [false, "Tom Reyes", " Added by Tom."]]);
  assert.equal(d.sections, 2);
  assert.ok(d.headFoot && d.landscape);
  assert.deepEqual(d.headNum, ["%1.", "%1.%2"]);
  assert.deepEqual(d.comments.map((c) => [c.author, c.at]), [["Ana Lind", "2025-02-14T08:30:00Z"]]);
  assert.ok(d.blocks.some((b) => b.attrs?.style === "subtitle") && d.blocks.some((b) => b.attrs?.style === "caption"));
});

test("a Word file with tracked changes put into an open doc: as they stand, and said", async () => {
  const { id } = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "Plan" }) })).json();
  const r = await (await fetch(`${S.url}/api/artifacts/${id}/doc/word`, { method: "POST", headers: { "content-type": "application/zip" }, body: sample() })).json();
  assert.match(r.markdown, /The budget is fifty thousand\./);
  assert.ok(r.notes.some((n) => /tracked changes came in as they stand/.test(n)));
  assert.ok(r.notes.some((n) => /header and footer stay in the Word file/.test(n)));
});

test("a tracked change in a table's cell: a suggestion in that cell, never the table taken out and put in whole; the words outside still suggestions", async () => {
  const tc = (t) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
<w:p><w:r><w:t xml:space="preserve">Prices </w:t></w:r><w:ins w:id="1" w:author="Ana Lind" w:date="2025-03-01T09:00:00Z"><w:r><w:t>for spring</w:t></w:r></w:ins></w:p>
<w:tbl><w:tr>${tc("Item")}${tc("Price")}</w:tr><w:tr>${tc("Pear")}<w:tc><w:p><w:del w:id="2" w:author="Ana Lind" w:date="2025-03-01T09:00:00Z"><w:r><w:delText>3</w:delText></w:r></w:del><w:ins w:id="3" w:author="Ana Lind" w:date="2025-03-01T09:00:00Z"><w:r><w:t>4</w:t></w:r></w:ins></w:p></w:tc></w:tr></w:tbl>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const buf = zip([{ name: "[Content_Types].xml", data: ct }, { name: "_rels/.rels", data: root }, { name: "word/document.xml", data: doc }, { name: "word/_rels/document.xml.rels", data: rels }]);
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=prices.docx`, { method: "POST", headers: { "content-type": "application/zip" }, body: buf })).json();
  const id = r.made[0];
  assert.ok(!r.notes.some((n) => /inside a table/.test(n)), r.notes.join(" | "));
  const md = (await get(`/api/artifacts/${id}/doc/tabs/t1`)).markdown;
  assert.match(md, /\| Pear \| 3 \|/, "the table as it was before her change: her change waits for a yes");
  const sg = (await get(`/api/artifacts/${id}/doc/suggestions`)).items;
  assert.deepEqual(sg.map((s) => [s.kind, s.quote, s.text.trim(), s.author.name]), [["text", "", "for spring", "Ana Lind"], ["text", "3", "4", "Ana Lind"]]);
  // each accepted on its own; the table is still there, with her number
  for (const s of sg) await fetch(`${S.url}/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.match((await get(`/api/artifacts/${id}/doc/tabs/t1`)).markdown, /Prices for spring[\s\S]*\| Pear \| 4 \|/);
});

test("suggestions out to Word: a paragraph taken out and paragraphs put in are tracked too, and come back as suggestions", async () => {
  const { docx: write } = await import("../lib/docx.mjs");
  const { parseDoc } = await import("../viewer/doc-md.js");
  const blocks = parseDoc("Keep this.\n\nTake this out.\n\nThe end.\n");
  const buf = write("Plan", blocks, { tracked: [{ kind: "del", bi: 1, author: "Ana Lind", at: "2025-01-02T03:04:05Z" }, { kind: "add", afterBi: 0, blocks: parseDoc("A new line.\n"), author: "Tom Reyes" }] });
  const doc = unzipStored(buf)["word/document.xml"].toString();
  assert.match(doc, /<w:ins w:id="\d+" w:author="Tom Reyes"><w:r><w:t xml:space="preserve">A new line\.<\/w:t><\/w:r><\/w:ins>/);
  assert.match(doc, /<w:del w:id="\d+" w:author="Ana Lind" w:date="2025-01-02T03:04:05Z"><w:r><w:delText xml:space="preserve">Take this out\.<\/w:delText><\/w:r><\/w:del>/);
  const d = readDocx(buf);
  assert.deepEqual(d.changes.map((c) => [c.del, c.author]), [[false, "Tom Reyes"], [true, "Ana Lind"]]);
});
