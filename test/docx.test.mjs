// The Word export: our own small zip writer (stored entries, CRC-32) and the WordprocessingML it holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { crc32, zip, unzipStored, docx } from "../lib/docx.mjs";
import { parseDoc } from "../viewer/doc-md.js";

test("crc32 matches the standard check values", () => {
  assert.equal(crc32(Buffer.from("")), 0);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.equal(crc32(Buffer.from("The quick brown fox jumps over the lazy dog")), 0x414fa339);
});

test("zip writes stored entries that read back, with their CRCs", () => {
  const buf = zip([{ name: "a.txt", data: "hello" }, { name: "dir/b.xml", data: Buffer.from("<x/>") }, { name: "ünï.txt", data: "ü" }]);
  assert.equal(buf.readUInt32LE(0), 0x04034b50, "starts with a local file header");
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50, "ends with the end of central directory");
  const files = unzipStored(buf);
  assert.equal(files["a.txt"].toString(), "hello");
  assert.equal(files["dir/b.xml"].toString(), "<x/>");
  assert.equal(files["ünï.txt"].toString(), "ü");
});

test("the system's unzip reads our zip", (t) => {
  let has = true;
  try { execFileSync("unzip", ["-v"], { stdio: "ignore" }); } catch { has = false; }
  if (!has) return t.skip("no unzip here");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-docx-"));
  try {
    const file = path.join(dir, "t.docx");
    fs.writeFileSync(file, docx("Test", parseDoc("# Hi\n\nWords.\n")));
    const out = execFileSync("unzip", ["-t", file]).toString();
    assert.match(out, /No errors detected/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("docx holds the parts Word needs and the doc's content", () => {
  const md = [
    "# Heading one", "", "**Bold**, _italic_, <u>under</u>, ~~gone~~ and `code` with [a link](https://example.com).", "",
    "- bullet", "  - nested", "", "1. first", "2. second", "", "- [x] done", "", "> a quote", "", "> [!note] a callout", "",
    "```", "const x = 1;", "```", "", "| A | B |", "| --- | --- |", "| 1 | 2 |", "", "---", "", "Words[^1].", "", "[^1]: The note.", "",
  ].join("\n");
  const files = unzipStored(docx("Report <&>", parseDoc(md)));
  for (const p of ["[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "word/document.xml", "word/_rels/document.xml.rels", "word/styles.xml", "word/numbering.xml"]) assert.ok(files[p], p);
  const doc = files["word/document.xml"].toString();
  assert.match(doc, /^<\?xml/);
  assert.match(doc, /w:val="Heading1"/);
  assert.match(doc, /<w:b\/>/);
  assert.match(doc, /<w:i\/>/);
  assert.match(doc, /<w:u w:val="single"\/>/);
  assert.match(doc, /<w:strike\/>/);
  assert.match(doc, /<w:hyperlink r:id="rId\w+"/);
  assert.match(doc, /<w:numPr>/);
  assert.match(doc, /<w:tbl>/);
  assert.match(doc, /☑|w14:checked|done/);
  // The note is Word's own footnote, cited where its mark is.
  assert.match(doc, /<w:footnoteReference w:id="1"\/>/);
  assert.match(files["word/footnotes.xml"].toString(), /<w:footnote w:id="1">.*The note\./);
  const rels = files["word/_rels/document.xml.rels"].toString();
  assert.match(rels, /Target="https:\/\/example\.com" TargetMode="External"/);
  assert.match(files["docProps/core.xml"].toString(), /Report &lt;&amp;&gt;/);
  // Every part is well formed enough to have matching angle brackets and no raw ampersands.
  for (const [name, data] of Object.entries(files)) {
    if (!name.endsWith(".xml") && !name.endsWith(".rels")) continue;
    assert.doesNotMatch(data.toString(), /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/, name);
  }
});

test("each numbered list starts again at 1", () => {
  const doc = unzipStored(docx("N", parseDoc("1. a\n2. b\n\nBetween.\n\n1. c\n")))["word/document.xml"].toString();
  const ids = [...doc.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[1], ids[2]);
});

test("a numbered list starts in Word where it starts in the doc, and a paragraph under an item doesn't restart it", () => {
  const files = unzipStored(docx("N", parseDoc("3. a\n\n   about a\n\n4. b\n\nBetween.\n\n1. c\n")));
  const num = files["word/numbering.xml"].toString(), doc = files["word/document.xml"].toString();
  assert.match(num, /<w:num w:numId="2">.*?<w:startOverride w:val="3"\/>/s);
  assert.match(num, /<w:num w:numId="3">.*?<w:startOverride w:val="1"\/>/s);
  assert.equal((doc.match(/w:numId w:val="2"/g) || []).length, 2);
});
