// An Excel file of a sheet as a bookkeeper sends it back (test/sheet-back*.test.mjs): the file as it went out, two figures
// changed (C3, D5), a column put in (E: VAT code), two comments (on C3 and E1), saved by Mira Smit. Made-up figures.
import { readXlsx, xlsx } from "../../lib/xlsx.mjs";
import { readBack } from "../../lib/xlsx-back.mjs";
import { openZip, zip } from "../../lib/zip.mjs";

export function bookkeeper(buf) {
  const f = readXlsx(buf), back = readBack(buf), sid = f.book.sheets[0].id, c = f.sheets[sid].cells;
  c.C3 = { v: -146.2 };                                  // the bakery was 146.20, not 164.20
  c.D5 = { v: "Coffee beans" };                          // a category of his, worded their way
  c.E1 = { v: "VAT code" }; c.E2 = { v: "H" }; c.E3 = { v: "L" }; c.E4 = { v: "H" }; c.E5 = { v: "L" };
  const out = xlsx(f, { source: { id: back.source, sent: back.sent } });
  const parts = openZip(out).map((p) => ({ name: p.name, data: p.read() }));
  const put = (name, data) => { const p = parts.find((x) => x.name === name); if (p) p.data = Buffer.from(data); else parts.push({ name, data: Buffer.from(data) }); };
  const text = (name) => parts.find((x) => x.name === name)?.data.toString("utf8") || "";
  put("xl/comments1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Mira Smit</author></authors><commentList><comment ref="C3" authorId="0"><text><r><rPr><b/></rPr><t>Mira Smit:</t></r><r><t xml:space="preserve">
The receipt says 146.20.</t></r></text></comment><comment ref="E1" authorId="0"><text><t>H is 21%, L is 9%. Fill the rest the same way.</t></text></comment></commentList></comments>`);
  const rels = text("xl/worksheets/_rels/sheet1.xml.rels") || `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  put("xl/worksheets/_rels/sheet1.xml.rels", rels.replace("</Relationships>", `<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/></Relationships>`));
  put("[Content_Types].xml", text("[Content_Types].xml").replace("</Types>", `<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/></Types>`));
  put("docProps/core.xml", text("docProps/core.xml").replace("</cp:coreProperties>", "<cp:lastModifiedBy>Mira Smit</cp:lastModifiedBy></cp:coreProperties>"));
  return zip(parts);
}

