// Word files built the way Word writes them, for test/docx-in.test.mjs and for looking at an import by hand. Made-up words.
import { zip } from "../lib/zip.mjs";
import { writePng } from "../lib/png.mjs";

export const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const png = writePng(Buffer.alloc(40 * 30 * 4, 180), 40, 30);

// A .docx of these parts: body is document.xml's body, the rest as each app adds them.
export function file({ body, styles = "", numbering = "", comments = "", commentsEx = "", footnotes = "", rels = [], media = {}, core = "", sect = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' }) {
  const parts = [["styles", "styles.xml", styles], ["numbering", "numbering.xml", numbering], ["comments", "comments.xml", comments], ["commentsExtended", "commentsExtended.xml", commentsEx], ["footnotes", "footnotes.xml", footnotes]].filter((p) => p[2]);
  return zip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>` },
    ...(core ? [{ name: "docProps/core.xml", data: core }] : []),
    { name: "word/document.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}${sect}</w:body></w:document>` },
    { name: "word/_rels/document.xml.rels", data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map(([t, n], k) => `<Relationship Id="rP${k}" Type="${R}/${t}" Target="${n}"/>`).join("")}${rels.join("")}</Relationships>` },
    ...parts.map(([, n, x]) => ({ name: `word/${n}`, data: `<?xml version="1.0" encoding="UTF-8"?>${x.replace(/^<(w:\w+)/, `<$1 ${W}`)}` })),
    ...Object.entries(media).map(([n, d]) => ({ name: `word/media/${n}`, data: d })),
  ]);
}
export const style = (id, name, more = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${more}</w:style>`;
export const p = (inner, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`;
export const r = (t, rPr = "") => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
export const pic = (rid, alt, cx = 381000, cy = 285750) => `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Picture 1" descr="${alt}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

// Word: its built-in styles by id and name, a bullet and a numbered list from numbering.xml (the numbered one starting at
// 3), a table with a header row, a picture, a footnote, a comment with a reply (commentsExtended) and one marked done.
export const word = () => file({
  styles: `<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>${style("Normal", "Normal")}${style("Title", "Title")}${style("Heading1", "heading 1", '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>')}${style("Heading2", "heading 2", '<w:pPr><w:outlineLvl w:val="1"/></w:pPr>')}${style("ListParagraph", "List Paragraph")}${style("Quote", "Quote")}<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`,
  numbering: `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/><w:lvlText w:val="o"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  footnotes: `<w:footnotes><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:footnoteRef/></w:r>${r(" Baked on Thursday night.")}</w:p></w:footnote></w:footnotes>`,
  comments: `<w:comments><w:comment w:id="0" w:author="Sam Baker" w:date="2026-12-01T10:00:00Z"><w:p w14:paraId="0A000001"><w:r><w:annotationRef/></w:r>${r("Is forty enough?")}</w:p></w:comment><w:comment w:id="1" w:author="Robin Lee"><w:p w14:paraId="0A000002">${r("Yes, with the market.")}</w:p></w:comment><w:comment w:id="2" w:author="Sam Baker"><w:p w14:paraId="0A000003">${r("Fixed the price.")}</w:p></w:comment></w:comments>`,
  commentsEx: `<w15:commentsEx><w15:commentEx w15:paraId="0A000001" w15:done="0"/><w15:commentEx w15:paraId="0A000002" w15:paraIdParent="0A000001" w15:done="0"/><w15:commentEx w15:paraId="0A000003" w15:done="1"/></w15:commentsEx>`.replace("<w15:commentsEx>", `<w15:commentsEx ${W}>`),
  rels: [`<Relationship Id="rL1" Type="${R}/hyperlink" Target="https://example.com/market" TargetMode="External"/>`, `<Relationship Id="rI1" Type="${R}/image" Target="media/image1.png"/>`, `<Relationship Id="rL2" Type="${R}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>`],
  media: { "image1.png": png },
  body: [
    p(r("Bake sale plan"), '<w:pStyle w:val="Title"/>'),
    p(r("The goal"), '<w:pStyle w:val="Heading1"/>'),
    p(`<w:commentRangeStart w:id="0"/>${r("Forty cakes")}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:commentReference w:id="1"/>${r(" by ")}${r("Friday", "<w:i/>")}${r(", ")}<w:r><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>sold</w:t></w:r>${r(" at the ")}<w:hyperlink r:id="rL1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr><w:t>market</w:t></w:r></w:hyperlink>${r(" ")}<w:hyperlink r:id="rL2">${r("bad")}</w:hyperlink><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>${r(".")}`),
    p(r("Stalls"), '<w:pStyle w:val="Heading2"/>'),
    p(r("Bread"), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
    p(r("Rye"), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>'),
    p(r("Cakes"), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
    p(r("Set up"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
    p(r("Tables first"), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr>'),
    p(r("Sell"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
    p(`<w:commentRangeStart w:id="2"/>${r("Price: two pounds each.")}<w:commentRangeEnd w:id="2"/>`, '<w:jc w:val="center"/>'),
    p(r("A good cake sells itself."), '<w:pStyle w:val="Quote"/>'),
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc>${p(r("Item", "<w:b/>"))}</w:tc><w:tc>${p(r("Cost", "<w:b/>"))}</w:tc></w:tr><w:tr><w:tc>${p(r("Flour"))}</w:tc><w:tc>${p(r("12"), '<w:jc w:val="right"/>')}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p(r("Total to come"))}</w:tc></w:tr></w:tbl>`,
    p(pic("rI1", "A cake on a stand")),
    p(`<w:r><w:br w:type="page"/></w:r>`),
    p(r("After the break"), '<w:pStyle w:val="Heading1"/>'),
  ].join(""),
});

