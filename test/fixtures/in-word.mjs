// Word's pass over a doc's Word file as somebody else makes it (Mila Okafor, made up): a tracked change and a comment.
// For a doc whose tab is fixtures' MD below.
import assert from "node:assert/strict";
import { readZip, zip } from "../../lib/zip.mjs";

export const MD = "## Plan\n\nWe open the second spot in June 2027.\n\nThe shop gives a discount on drills.\n";
// Word's pass over the file: a tracked change (June becomes July, by Mila) and a comment of hers, in its XML.
export function inWord(buf) {
  const files = readZip(buf);
  const part = (n) => files.find((f) => f.name === n);
  const doc = part("word/document.xml");
  const A = 'w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
  let x = doc.data.toString("utf8");
  x = x.replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">We open the second spot in June 2027\.<\/w:t><\/w:r>/, (m, rpr = "") =>
    `<w:r>${rpr}<w:t xml:space="preserve">We open the second spot in </w:t></w:r><w:del w:id="901" ${A}><w:r>${rpr}<w:delText>June</w:delText></w:r></w:del><w:ins w:id="902" ${A}><w:r>${rpr}<w:t>July</w:t></w:r></w:ins><w:r>${rpr}<w:t xml:space="preserve"> 2027.</w:t></w:r>`);
  x = x.replace(/(<w:r>(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">The shop gives a discount on drills\.<\/w:t><\/w:r>)/, '<w:commentRangeStart w:id="90"/>$1<w:commentRangeEnd w:id="90"/><w:r><w:commentReference w:id="90"/></w:r>');
  assert.match(x, /w:del w:id="901"/, "the file has the sentence as one run");
  doc.data = Buffer.from(x);
  const comment = `<w:comment w:id="90" ${A} w:initials="MO"><w:p><w:r><w:t>Which shop? Name it.</w:t></w:r></w:p></w:comment>`;
  const had = part("word/comments.xml");
  if (had) had.data = Buffer.from(had.data.toString("utf8").replace("</w:comments>", `${comment}</w:comments>`));
  else {
    files.push({ name: "word/comments.xml", data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${comment}</w:comments>`) });
    const ct = part("[Content_Types].xml"), rels = part("word/_rels/document.xml.rels");
    ct.data = Buffer.from(ct.data.toString("utf8").replace("</Types>", '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>'));
    rels.data = Buffer.from(rels.data.toString("utf8").replace("</Relationships>", '<Relationship Id="rIdC9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>'));
  }
  return zip(files);
}
