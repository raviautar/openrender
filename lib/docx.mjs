// OpenRender: a doc as a Word file (.docx), written here. No dependencies.
//
// A .docx is a zip of XML parts. zip() writes stored entries (no compression) with their CRC-32; docx() turns a
// doc's blocks (viewer/doc-md.js) into WordprocessingML: headings, paragraphs, bold, italic, underline, strike,
// inline code, colours, links, bulleted, numbered and check lists, quotes, callouts, code blocks, dividers, tables,
// toggles (their summary, then their children), footnotes as Word's own footnotes, a table of contents Word fills with
// page numbers, the page number at the foot of each page, Letter or A4 paper, and pictures (the doc's own, its charts and
// its diagrams) with their alt text. Where there is no picture to put in, an image is named in a line, a chart is its
// table and a diagram its code.

import { omml } from "../viewer/doc-math.js";
import { keptOfWord } from "./docx-keep.mjs";
import { headings, tocOf, isRtl, readText, plainRuns, prettyDate, cssColor, COLORS, HIGHLIGHTS, LIST_TYPES, noteNumbers, isCaption } from "../viewer/doc-md.js";
import { safeHref } from "../viewer/links.js";
import { readArt, artAlt, artName, undrawn, onPaper, UNDRAWN } from "../viewer/doc-art.js";
import { FILL, toFill } from "../viewer/doc-columns.js";
import { withoutPending } from "../viewer/doc-pending.js";
import { sliceRuns, textOver } from "../viewer/doc-edits.js";
import { crc32, zip, unzipStored } from "./zip.mjs";
import { roughLayout, wordPage } from "../viewer/doc-text.js";

// ---------- zip: lib/zip.mjs

export { crc32, zip, unzipStored };

// ---------- WordprocessingML

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");
const hex = (c, bg) => {
  const v = cssColor(c, bg);
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (!m) return null;
  return (m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]).toUpperCase();
};

// What a run or a style sets, in the order the format asks for: Word may call a file with another order damaged.
const RPR = ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "strike", "color", "sz", "szCs", "highlight", "u", "shd", "vertAlign", "rtl", "lang"];
// The doc's highlights Word has a highlighter colour for: Word's own highlight (Home > Text Highlight Color), which its
// No Color takes off again. The others (orange, purple, any hex) stay a shading.
const WORD_HL = { yellow: "yellow", green: "green", blue: "cyan", pink: "magenta", red: "red", gray: "lightGray" };
// (Bold, italic and a size are said twice: Word has its own for Arabic and Hebrew.)
const rpr = (s) => (s ? `<w:rPr>${(s.match(/<w:[^>]*\/>/g) || []).flatMap((x) => [x, ...(/^<w:(b|i|sz)[ /]/.test(x) ? [x.replace(/^<w:(b|i|sz)/, "<w:$1Cs")] : [])])
  .map((x) => [RPR.indexOf(/^<w:(\w+)/.exec(x)[1]), x]).sort((a, b) => a[0] - b[0]).filter(([n], i, all) => n !== all[i - 1]?.[0]).map((x) => x[1]).join("")}</w:rPr>` : "");
const RTL = "<w:rtl/>";

function runXml(r, ctx, extra = "") {
  if (r.atom === "img") { const p = ctx.image(r.src); if (p) return inlinePicture(ctx, p, r, extra); }
  if (r.atom === "fn") {
    // A Word footnote, numbered and placed at the foot of its page by Word; a second mention of it is its number.
    const note = ctx.notes?.get(r.id);
    if (note && !note.cited) { note.cited = true; return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${note.id}"/></w:r>`; }
    return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>${x(ctx.fnNum.get(r.id) ?? r.id)}</w:t></w:r>`;
  }
  if (r.atom === "img") return runXml({ text: `[Picture: ${r.alt || r.src}]`, i: true, color: "gray" }, ctx, extra);
  // A comment's words: where they start and end, and its mark (Word shows the comment there).
  if (r.atom === "cstart") return r.ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join("");
  if (r.atom === "cend") return r.ids.map((id) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`).join("");
  // An equation in the line: Word's own, as the ones on a line of their own.
  if (r.atom === "math") return omml(r.tex || "");
  if (r.atom) return `<w:r>${rpr(extra)}<w:t xml:space="preserve">${x(r.atom === "date" ? prettyDate(r.value) : r.options?.[r.selected] ?? "")}</w:t></w:r>`;
  let pr = extra;
  if (r.b) pr += "<w:b/>";
  if (r.i) pr += "<w:i/>";
  if (r.u) pr += '<w:u w:val="single"/>';
  if (r.s) pr += "<w:strike/>";
  if (r.code) pr += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1F2F5"/>';
  else if (r.font && !["serif", "sans"].includes(r.font)) pr += `<w:rFonts w:ascii="${x(r.font)}" w:hAnsi="${x(r.font)}"/>`;
  else if (r.font === "serif" || (r.font && ctx?.look?.sans)) { const n = x(r.font === "serif" ? ctx?.look?.serif || "Georgia" : ctx.look.sans); pr += `<w:rFonts w:ascii="${n}" w:hAnsi="${n}"/>`; }
  const col = r.color ? hex(r.color, false) : null;
  if (col) pr += `<w:color w:val="${col}"/>`;
  const bg = r.bg ? hex(r.bg, true) : null;
  if (bg && !r.code && WORD_HL[r.bg]) pr += `<w:highlight w:val="${WORD_HL[r.bg]}"/>`;
  else if (bg && !r.code) pr += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
  if (r.size) pr += `<w:sz w:val="${Math.round(Number(r.size) * 2)}"/>`;
  const tag = r.trk?.del ? "w:delText" : "w:t";
  // (a tab, from a Word file, goes back as Word's own; an empty line keeps its empty text)
  const wt = (t) => `<${tag} xml:space="preserve">${x(t)}</${tag}>`;
  const parts = String(r.text).split("\n").map((l) => (l.includes("\t") ? l.split("\t").map((t) => (t ? wt(t) : "")).join("<w:tab/>") : wt(l))).join("<w:br/>");
  const run = `<w:r>${rpr(pr)}${parts}</w:r>`;
  // A tracked change: Word shows it as taken out or put in, by who suggested it, when.
  if (r.trk) { const w = r.trk.del ? "w:del" : "w:ins"; return `<${w} w:id="${r.trk.id}" w:author="${x(r.trk.author)}"${r.trk.date ? ` w:date="${r.trk.date}"` : ""}>${run}</${w}>`; }
  return run;
}

const slugIn = (link) => { try { return decodeURIComponent(link.slice(1)); } catch { return link.slice(1); } };
function runsXml(runs, ctx, extra = "") {
  let out = "";
  if (isRtl(runs)) extra += RTL;
  for (let i = 0; i < (runs || []).length;) {
    const r = runs[i];
    if (safeHref(r.link)) {
      let j = i; while (j < runs.length && runs[j].link === r.link) j++;
      // To a heading here: to its bookmark. (One that goes nowhere is only its words.)
      if (r.link.startsWith("#")) {
        const mark = ctx.marks.get(slugIn(r.link)), words = runs.slice(i, j).map((y) => runXml(y, ctx, extra + (mark ? '<w:rStyle w:val="Hyperlink"/>' : ""))).join("");
        out += mark ? `<w:hyperlink w:anchor="${mark}" w:history="1">${words}</w:hyperlink>` : words;
        i = j;
        continue;
      }
      const rid = ctx.link(r.link);
      out += `<w:hyperlink r:id="${rid}" w:history="1">${runs.slice(i, j).map((y) => runXml(y, ctx, extra + '<w:rStyle w:val="Hyperlink"/>')).join("")}</w:hyperlink>`;
      i = j;
      continue;
    }
    out += runXml(r, ctx, extra);
    i++;
  }
  return out;
}

// A caption that starts "Figure 3" or "Table 2": its number as Word's own (References > Insert Caption), a SEQ field, so
// Word numbers it again when one is added or moved and its Table of Figures finds it. Only where Word would count to the
// same number: with a table of contents it counts all of them again as the file opens, and "Table 2.1" or a first
// "Figure 4" would have become 1.
function captionXml(inl, ctx) {
  const r0 = inl?.[0], m = r0 && !r0.atom && !r0.link && !r0.trk && !isRtl(inl) && /^(Figure|Table)(\s+)(\d+)(?![\p{L}\d]|[.,-]\d)/u.exec(r0.text || ""), n = m && (ctx.seq?.[m[1]] || 0) + 1;
  if (!m || m[3] !== String(n)) return runsXml(inl, ctx);
  ctx.seq = { ...ctx.seq, [m[1]]: n };
  const fld = (t) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`, rest = r0.text.slice(m[0].length);
  const num = `${fld("begin")}<w:r><w:instrText xml:space="preserve"> SEQ ${m[1]} \\* ARABIC </w:instrText></w:r>${fld("separate")}${runXml({ ...r0, text: m[3] }, ctx)}${fld("end")}`;
  return runXml({ ...r0, text: m[1] + m[2] }, ctx) + num + runsXml([...(rest ? [{ ...r0, text: rest }] : []), ...inl.slice(1)], ctx);
}
// A short line all in bold with words under it (a heading typed as bold words): it stays on the page of what follows.
const leadLine = (b, next) => !b.attrs?.style && next && !/^h\d$|^divider$|^toc$/.test(next.type)
  && (b.inl || []).some((r) => r.text?.trim()) && (b.inl || []).every((r) => !r.atom && (r.b || !r.text.trim())) && readText(b.inl).trim().length <= 80;

const CALLOUT = { tip: "E4F5EA", important: "EFE8FC", warning: "FDF0DC", caution: "FDECEA" };   // as on the page; a note is the style's blue
// The numbering Word's headings take when the Word file a doc came in as numbered them.
const HEAD_NUM = 900;
const ALIGN = { center: "center", right: "right", justify: "both" };
function para(style, body, { align, spacing, ind, num, border, keep, fill, rtl = false } = {}) {
  let pr = style ? `<w:pStyle w:val="${style}"/>` : "";
  if (keep) pr += "<w:keepNext/>";
  if (num) pr += `<w:numPr><w:ilvl w:val="${num.lvl}"/><w:numId w:val="${num.id}"/></w:numPr>`;
  if (border) pr += '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9D1DF"/></w:pBdr>';
  if (fill) pr += `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  if (rtl) pr += "<w:bidi/>";
  if (spacing) pr += `<w:spacing w:line="${Math.round(240 * spacing * 1.15)}" w:lineRule="auto"/>`;
  if (ind) pr += `<w:ind w:left="${ind}"/>`;
  // (In a line that runs from the right Word means the other side by left and right.)
  if (rtl && (align === "left" || align === "right")) pr += align === "left" ? '<w:jc w:val="right"/>' : "";
  else if (align && ALIGN[align]) pr += `<w:jc w:val="${ALIGN[align]}"/>`;
  return `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ""}${body}</w:p>`;
}

// A column is as wide as its words ask for next to the others: a column of numbers leaves its room to the sentences, one
// left empty to be filled in keeps some.
function colWidths(rows, n, width) {
  const text = (cell) => (cell || []).map((r) => r.text ?? "").join("");
  const asks = Array.from({ length: n }, (_, ci) => rows.reduce((m, row) => { const t = text(row[ci]); return Math.max(m, Math.min(36, t.length), ...t.split(/\s+/).map((w) => Math.min(24, w.length))); }, toFill(rows.map((row) => text(row[ci]))) ? Math.min(FILL, 90 / n) : 5) + 2);
  const all = asks.reduce((a, b) => a + b, 0);
  return asks.map((a) => Math.floor((width * a) / all));
}

function tableXml(b, ctx, { keepAll = false } = {}) {
  const n = Math.max(1, ...b.rows.map((r) => r.length));
  const width = ctx.textTw || 9360;                      // the text width of the page with 1 inch margins
  const cols = colWidths(b.rows, n, width);
  const line = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="${ctx.look.line || "D8DDE6"}"/>`;
  const none = (side) => `<w:${side} w:val="nil"/>`;
  const borders = b.borders === "none" ? ["top", "left", "bottom", "right", "insideH", "insideV"].map(none).join("")
    : b.borders === "rows" ? [none("top"), none("left"), line("bottom"), none("right"), line("insideH"), none("insideV")].join("")
      : ["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("");
  const rtl = isRtl(b.rows[0]?.find((c) => c.length));
  // Many columns: smaller words and less room beside them, as on the PDF's paper, so an amount isn't broken in two.
  const small = n > 11 ? '<w:sz w:val="13"/>' : n > 8 ? '<w:sz w:val="16"/>' : "", pad = small ? 45 : 100;
  let out = `<w:tbl><w:tblPr>${rtl ? "<w:bidiVisual/>" : ""}<w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:left w:w="${pad}" w:type="dxa"/><w:right w:w="${pad}" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
  out += `<w:tblGrid>${cols.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  b.rows.forEach((row, ri) => {
    const head = ri === 0 && b.header !== false;
    // A row stays whole, and the header row keeps with the two rows under it (as in the PDF: PRINT_BREAKS in doc-md.js).
    const keep = keepAll || (b.header !== false && ri < 2 && ri < b.rows.length - 1);
    out += `<w:tr><w:trPr><w:cantSplit/>${head ? "<w:tblHeader/>" : ""}</w:trPr>`;
    for (let ci = 0; ci < n; ci++) {
      const cell = row[ci] || [];
      out += `<w:tc><w:tcPr><w:tcW w:w="${cols[ci]}" w:type="dxa"/>${head ? `<w:shd w:val="clear" w:color="auto" w:fill="${ctx.look.soft || "F3F5F8"}"/>` : ""}</w:tcPr>`;
      out += para(null, runsXml(cell, ctx, (head ? "<w:b/>" : "") + small), { align: b.aligns?.[ci], keep, rtl: isRtl(cell) });
      out += "</w:tc>";
    }
    out += "</w:tr>";
  });
  // A small gap under it; without one Word also makes one table of two that follow each other.
  return `${out}</w:tbl><w:p><w:pPr><w:spacing w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:p>`;
}

// A picture in a line of its own: w and h in pixels on the page (96 to the inch), at most the text's width and a page high.
const EMU = 9525, TEXT_W = 624, TEXT_H = 800;
function drawingXml(ctx, { data, ext, w, h, alt, name }) {
  const k = Math.min(1, (ctx.textW || TEXT_W) / w, TEXT_H / h), cx = Math.round(w * k * EMU), cy = Math.round(h * k * EMU), rid = ctx.picture(data, ext), n = ctx.pictures.length;
  const a = "http://schemas.openxmlformats.org/drawingml/2006/main", pic = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  return `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="${x(name || `Picture ${n}`)}" descr="${x(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${a}" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="${a}"><a:graphicData uri="${pic}"><pic:pic xmlns:pic="${pic}"><pic:nvPicPr><pic:cNvPr id="${n}" name="${x(name || `Picture ${n}`)}" descr="${x(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}
const pictureXml = (ctx, p, { align = "center", keep = false } = {}) => para(null, `<w:r>${drawingXml(ctx, p)}</w:r>`, { align, keep });
// A picture in a line of words: as big as the line gives it ("=48x"), else its own size.
function inlinePicture(ctx, p, r, extra) {
  const d = /^=(\d*)x(\d*)$/.exec(r.dim || ""), w = Number(d?.[1]) || (Number(d?.[2]) ? (p.w * d[2]) / p.h : p.w);
  return `<w:r>${rpr(extra)}${drawingXml(ctx, { ...p, w, h: Number(d?.[2]) || (p.h * w) / p.w, alt: r.alt || "" })}</w:r>`;
}

// art: the pictures of its charts and diagrams, a block's text -> {png, w, h} (doc-art-export.mjs); image(src) -> the
// picture of an image block, {data, ext, w, h}, or null.
// paper: "letter" or "a4".
export const PAPER = { letter: { w: 12240, h: 15840 }, a4: { w: 11906, h: 16838 } };
// comments: [{bi, start, end, done, messages: [{author, at, text}]}], each on words of a block (plain offsets), or on
// words of a table's cell ({bi, cell: [r, c], start, end}) or on a table's row ({bi, row}): Word's own comments, the first
// message the comment and the others its replies.
// word: {original, headNum} for a doc that came in as a Word file: its header, footer and sections go back from the
// original (lib/docx-keep.mjs), its headings numbered as they were ("%1.%2" a level).
// tracked: the doc's open suggestions, Word's tracked changes in its file: {kind: "text", bi, start, end, text, cell?}
// (words taken out and put in, in a table's cell [r, c] when cell), {kind: "del", bi} (a block taken out), {kind: "add", afterBi, blocks} (blocks put in), each with
// author and at.
// source: the doc's id, kept in the file's custom properties (Word keeps them): the file can come back onto that doc.
export function docx(title, blocks, { creator = "OpenRender", when = new Date(), art = new Map(), image = () => null, paper = "letter", comments = [], word = null, tracked = [], source = null, look = null, marked = null } = {}) {
  // look: the faces and colours of the doc's design system and Style (doc-look.mjs), {body, head, sans, serif, ink, ink2, headInk, link, line, soft}.
  blocks = withoutPending(blocks);
  const kept = word?.original ? keptOfWord(word.original) : null;
  const headNum = Array.isArray(word?.headNum) && word.headNum.some(Boolean) ? word.headNum.slice(0, 6) : null;
  const rels = [];
  const page = PAPER[paper] || PAPER.letter, textTw = page.w - 2880, TEXT_W = Math.round(textTw / 15);
  // The footnotes the words cite go to Word's own footnotes; one nothing cites stays a note at the end.
  const cites = new Set();
  for (const b of blocks) for (const r of [...(b.inl || []), ...(b.rows || []).flat(2)]) if (r?.atom === "fn") cites.add(r.id);
  const notesOf = new Map(blocks.filter((b) => b.type === "footnote" && cites.has(b.fid)).map((b, k) => [b.fid, { id: k + 1, block: b, cited: false }]));
  const ctx = {
    textTw, textW: TEXT_W, notes: notesOf, look: look || {},
    image,
    fnNum: noteNumbers(blocks),
    pictures: [],
    picture(data, ext) { const n = ctx.pictures.length + 1; ctx.pictures.push({ id: `rIdP${n}`, name: `picture${n}.${ext}`, data, ext }); return `rIdP${n}`; },
    link(url) {
      const have = rels.find((r) => r.url === url);
      if (have) return have.id;
      const id = `rIdL${rels.length + 1}`;
      rels.push({ id, url });
      return id;
    },
  };
  let hs = headings(blocks);
  ctx.marks = new Map(hs.map((h, k) => [h.slug, `_Heading${k + 1}`]));
  let markOf = new Map(hs.map((h, k) => [h.index, k + 1]));
  let trkId = 20000;
  const change = (t, del) => ({ id: trkId++, del, author: String(t.author || "OpenRender").slice(0, 60), date: t.at && !Number.isNaN(Date.parse(t.at)) ? new Date(t.at).toISOString().replace(/\.\d+Z$/, "Z") : null });
  // The comments' marks go into their blocks' words (after the headings are named, so their links stay).
  const said = [];                 // {id, author, at, text, parent, done}
  if (comments.length || tracked.length) {
    const at = new Map();          // block, or a table's cell ("bi:r:c") -> [{off, atom, order}]
    const put = (k, off, atom, order) => { const list = at.get(k) || []; list.push({ off, atom, order }); at.set(k, list); };
    // Words changed: taken out (kept, marked so) and put in after them. Placed by where they end, so marks inside the
    // words taken out, done after it, are still where they were.
    for (const t of tracked) {
      // (words in a table's cell: there)
      const k = t.cell && blocks[t.bi]?.rows?.[t.cell[0]] ? `${t.bi}:${t.cell[0]}:${t.cell[1]}` : blocks[t.bi]?.inl ? t.bi : null;
      if (t.kind === "text" && k != null && t.end >= t.start) { const list = at.get(k) || []; list.push({ off: t.end, order: 2, start: t.start, text: t.text || "", del: change(t, true), ins: change(t.insBy ? { author: t.insBy.name, at: t.insBy.at } : t, false) }); at.set(k, list); }
    }
    for (const c of comments) {
      const b = blocks[c.bi];
      if (!c.messages?.length) continue;
      const cells = b?.type === "table" && b.rows?.[c.cell ? c.cell[0] : c.row];
      if (!b?.inl && !cells) continue;
      const ids = c.messages.map((m, k) => { const id = said.length; said.push({ id, ...m, parent: k ? said.length - k : null, done: !!c.done }); return id; });
      // Words in a table's cell: there. A table's row: from its first cell's start to its last one's end.
      if (c.cell) { put(`${c.bi}:${c.cell[0]}:${c.cell[1]}`, c.end, { atom: "cend", ids }, 0); put(`${c.bi}:${c.cell[0]}:${c.cell[1]}`, c.start, { atom: "cstart", ids }, 1); }
      else if (cells) { const l = cells.length - 1; put(`${c.bi}:${c.row}:${l}`, plainRuns(cells[l] || []).length, { atom: "cend", ids }, 0); put(`${c.bi}:${c.row}:0`, 0, { atom: "cstart", ids }, 1); }
      else { put(c.bi, c.end, { atom: "cend", ids }, 0); put(c.bi, c.start, { atom: "cstart", ids }, 1); }
    }
    // from the end back, so each offset is still where it was; at one place an end before a start
    const marked = (inl, list) => {
      for (const e of list.sort((x, y) => y.off - x.off || y.order - x.order)) {
        if (e.del) inl = [...sliceRuns(inl, 0, e.start), ...sliceRuns(inl, e.start, e.off).map((r) => (r.atom ? r : { ...r, trk: e.del })), ...textOver(inl, e.start, e.off, e.text).map((r) => ({ ...r, trk: e.ins })), ...sliceRuns(inl, e.off)];
        else inl = [...sliceRuns(inl, 0, e.off), e.atom, ...sliceRuns(inl, e.off)];
      }
      return inl;
    };
    blocks = blocks.map((b, i) => {
      if (b.type === "table" && b.rows) {
        if (![...at.keys()].some((k) => typeof k === "string" && k.startsWith(`${i}:`))) return b;
        return { ...b, rows: b.rows.map((row, r) => row.map((cell, c) => (at.has(`${i}:${r}:${c}`) ? marked(cell || [], at.get(`${i}:${r}:${c}`)) : cell))) };
      }
      return at.has(i) ? { ...b, inl: marked(b.inl, at.get(i)) } : b;
    });
  }
  // Blocks taken out and put in.
  if (tracked.some((t) => t.kind !== "text")) {
    const mark = (b, c) => ({ ...b, ...(b.inl ? { inl: b.inl.map((r) => (r.atom ? r : { ...r, trk: c })) } : {}), ...(b.rows ? { rows: b.rows.map((row) => row.map((cell) => (cell || []).map((r) => (r.atom ? r : { ...r, trk: c })))) } : {}) });
    const gone = new Map(tracked.filter((t) => t.kind === "del" && blocks[t.bi]).map((t) => [t.bi, change(t, true)]));
    const adds = new Map();
    for (const t of tracked) if (t.kind === "add" && Array.isArray(t.blocks)) { const k = Number.isInteger(t.afterBi) ? t.afterBi : -1; const c = change(t, false); adds.set(k, [...(adds.get(k) || []), ...t.blocks.map((b) => mark(b, c))]); }
    const out = [...(adds.get(-1) || [])];
    blocks.forEach((b, i) => { out.push(gone.has(i) ? mark(b, gone.get(i)) : b); out.push(...(adds.get(i) || [])); });
    blocks = out;
    hs = headings(blocks);
    ctx.marks = new Map(hs.map((h, k) => [h.slug, `_Heading${k + 1}`]));
    markOf = new Map(hs.map((h, k) => [h.index, k + 1]));
  }
  const nums = [];                 // numbered lists: each gets its own numId so it starts at 1
  let numId = null, numFrom = 0, lastWasNumber = false, listLvl = -1;
  const body = [];
  if (title) body.push(para("Title", runXml({ text: title }, ctx)));
  // The contents' page numbers as Word will about lay them out, so the list has them at once (in Protected View too); Word
  // puts its own in when it opens the file and may update its fields.
  const laid = blocks.some((b) => b.type === "toc") ? roughLayout(blocks, wordPage(TEXT_W, Math.round((page.h - 2880) / 15), !!title)) : null;
  const notes = [];
  blocks.forEach((b, i) => {
    const ind = (b.indent || 0) * 360;
    const a = b.attrs || {}, rtl = isRtl(b.inl);
    // A numbered list runs on through nested items; anything else at the top ends it.
    // (A paragraph under an item doesn't end it.)
    // (A paragraph under an item doesn't end it, as in the editor: indented at most one level under a list item.)
    const inItem = b.type === "p" && !b.loose && (b.indent || 0) > 0 && (b.indent || 0) <= listLvl + 1;
    if (!inItem && (!LIST_TYPES.includes(b.type) || ((b.indent || 0) === 0 && b.type !== "number"))) lastWasNumber = false;
    if (LIST_TYPES.includes(b.type)) listLvl = b.indent || 0; else if (!inItem) listLvl = -1;
    switch (b.type) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
        body.push(para(`Heading${b.type[1]}`, `<w:bookmarkStart w:id="${markOf.get(i)}" w:name="_Heading${markOf.get(i)}"/>${runsXml(b.inl, ctx)}<w:bookmarkEnd w:id="${markOf.get(i)}"/>`, { align: a.align, keep: true, rtl }));
        break;
      case "p":
        // A caption right above a table stays with it on one page. Word's Subtitle and Caption keep their style.
        body.push(para(a.style === "subtitle" ? "Subtitle" : a.style === "caption" ? "Caption" : null, a.style === "caption" ? captionXml(b.inl, ctx) : runsXml(b.inl, ctx), { align: a.align, spacing: a.spacing, ind, rtl, keep: (blocks[i + 1]?.type === "table" && isCaption(b.inl)) || leadLine(b, blocks[i + 1]) }));
        break;
      case "bullet":
        body.push(para("ListParagraph", runsXml(b.inl, ctx), { num: { id: 1, lvl: Math.min(8, b.indent || 0) }, align: a.align, spacing: a.spacing, rtl }));
        break;
      case "number": {
        // (A list that began under another's item, "a.", is not the one that starts further out.)
        if (!lastWasNumber || (b.indent || 0) < numFrom) { numFrom = b.indent || 0; numId = 2 + nums.length; nums.push({ id: numId, start: (b.indent || 0) === 0 ? b.start ?? 1 : 1 }); }
        lastWasNumber = true;
        body.push(para("ListParagraph", runsXml(b.inl, ctx), { num: { id: numId, lvl: Math.min(8, b.indent || 0) }, align: a.align, spacing: a.spacing, rtl }));
        break;
      }
      case "check":
        body.push(para("ListParagraph", runXml({ text: b.checked ? "☒ " : "☐ " }, ctx) + runsXml(b.inl, ctx, b.checked ? '<w:color w:val="6B7280"/>' : ""), { ind: 360 + ind, rtl }));
        break;
      case "toggle":
        body.push(para(null, runXml({ text: "▸ " }, ctx) + runsXml(b.inl, ctx, "<w:b/>"), { ind, rtl }));
        break;
      case "quote":
        body.push(para("Quote", runsXml(b.inl, ctx), { align: a.align, rtl }));
        break;
      case "callout":
        body.push(para("Callout", runsXml(b.inl, ctx), { align: a.align, fill: CALLOUT[b.kind], rtl }));
        break;
      case "code":
        // An equation as one Word can edit (Insert > Equation), centred on its own line.
        if (b.lang === "math") { body.push(para(null, `<m:oMathPara>${omml(b.text || "")}</m:oMathPara>`)); break; }
        // (its language in a bookmark nobody sees, which Word keeps: back in, the block has it again)
        if (b.lang) { const n = 9000 + i, name = `_oaLang_${[...b.lang.slice(0, 20)].map((ch) => (/[A-Za-z0-9]/.test(ch) ? ch : `_${ch.codePointAt(0).toString(16)}_`)).join("")}`.slice(0, 40); body.push(para("Code", `<w:bookmarkStart w:id="${n}" w:name="${name}"/>${runXml({ text: b.text || "" }, ctx)}<w:bookmarkEnd w:id="${n}"/>`)); break; }
        body.push(para("Code", runXml({ text: b.text || "" }, ctx)));
        break;
      case "divider":
        // A section break from Word: that section's page, header and footer, as the file had them.
        if (b.page && b.section && kept?.sections[b.section - 1]) body.push(`<w:p><w:pPr>${kept.sections[b.section - 1]}</w:pPr></w:p>`);
        else body.push(b.page ? para(null, '<w:r><w:br w:type="page"/></w:r>') : para(null, "", { border: true }));
        break;
      case "toc": {
        // Word's own table of contents (References > Table of Contents): each line names its heading, links to it and has
        // its page as about laid out here; Word fills in its own when the file is opened (settings: updateFields).
        ctx.toc = true;
        body.push(para("TOCHeading", runXml({ text: "Contents" }, ctx)));
        const list = tocOf(hs, b), deep = b.depth ? Math.min(9, b.depth) : Math.max(1, ...list.map((h) => h.level));
        const fld = (t) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`, instr = (t) => `<w:r><w:instrText xml:space="preserve"> ${t} </w:instrText></w:r>`;
        if (!list.length) { body.push(para(null, `${fld("begin")}${instr(`TOC \\o "1-${deep}" \\h \\z \\u`)}${fld("separate")}${runXml({ text: "Headings you add show up here." }, ctx)}${fld("end")}`)); break; }
        list.forEach((h, k) => {
          const mark = ctx.marks.get(h.slug);
          const pageRef = `${fld("begin")}${instr(`PAGEREF ${mark} \\h`)}${fld("separate")}<w:r><w:t>${laid?.at[h.index] ?? ""}</w:t></w:r>${fld("end")}`;
          const line = `<w:hyperlink w:anchor="${mark}" w:history="1">${runXml({ text: h.text }, ctx)}<w:r><w:tab/></w:r>${pageRef}</w:hyperlink>`;
          body.push(para(`TOC${Math.min(9, h.level)}`, (k === 0 ? `${fld("begin")}${instr(`TOC \\o "1-${Math.min(9, deep)}" \\h \\z \\u`)}${fld("separate")}` : "") + line + (k === list.length - 1 ? fld("end") : "")));
        });
        break;
      }
      case "chart": case "diagram": {
        const said = readArt(b), p = art.get(b.text), alt = artAlt(b, { beside: !!art.get(b.text) });
        const cap = said.caption ? para("Caption", runXml({ text: said.caption }, ctx)) : "";
        const at = p && b.type === "diagram" ? onPaper(p, said.width, { w: TEXT_W, h: TEXT_H }) : null;
        if (p) body.push(pictureXml(ctx, { data: p.png, ext: "png", ...(at || { w: said.width ? (TEXT_W * said.width) / 100 : p.w, h: said.width ? (p.h * TEXT_W * said.width) / 100 / p.w : p.h }), alt, name: artName(b).slice(0, 200) }, { keep: !!cap }));
        else if (b.type === "chart") {
          if (said.title) body.push(para(null, runXml({ text: said.title, b: true }, ctx), { keep: true }));
          if (said.big) for (const r of said.rows) body.push(para("Code", runXml({ text: r.join(", ") }, ctx)));
          else if (said.rows.length) body.push(tableXml({ rows: said.rows.map((r) => r.map((c) => [{ text: c }])), aligns: said.rows[0].map((_, k) => (k ? "right" : "")), header: true }, ctx));
        } else {
          body.push(para("Code", runXml({ text: said.code }, ctx)));
          if (said.code.trim()) body.push(para("Caption", runXml({ text: UNDRAWN }, ctx)));
        }
        const rest = p && b.type === "chart" ? undrawn(said) : "";
        if (rest) body.push(para("Caption", runXml({ text: rest }, ctx)));
        if (cap) body.push(cap);
        break;
      }
      case "image": {
        const p = !b.video && image(b.src);
        if (p) { const w = b.width ? (TEXT_W * b.width) / 100 : p.w; body.push(pictureXml(ctx, { ...p, w, h: (p.h * w) / p.w, alt: b.alt || "" }, { align: b.float || (b.width ? "center" : "left"), keep: blocks[i + 1]?.type === "p" && isCaption(blocks[i + 1].inl) })); break; }
        body.push(para(null, runXml({ text: `[${b.video ? "Video" : "Picture"}: ${b.alt || b.src}]`, i: true, color: "gray" }, ctx)));
        break;
      }
      case "footnote":
        if (!notesOf.has(b.fid)) notes.push(b);
        break;
      case "table":
        // A caption right under it: every row keeps with the next, so the last one stays with the caption.
        body.push(tableXml(b, ctx, { keepAll: blocks[i + 1]?.type === "p" && isCaption(blocks[i + 1].inl) && b.rows.length <= 25 }));
        break;
    }
  });
  if (notes.length) {
    body.push(para(null, "", { border: true }));
    for (const n of notes) body.push(para("FootnoteText", `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>${x(ctx.fnNum.get(n.fid) ?? n.fid)}</w:t></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>` + runsXml(n.inl, ctx), { rtl: isRtl(n.inl) }));
  }
  body.push("<w:p/>");
  // Each paragraph its own id (w14:paraId, as Word writes them; from 10000000, apart from the comments' 00000001 on): when
  // the file comes back, which of two lines that read the same she changed is told by it (lib/docx-in.mjs back).
  let pid = 0x10000000;
  const ided = body.join("").replace(/<w:p(?=[ >/])(?![^>]*w14:paraId)/g, () => `<w:p w14:paraId="${(pid++).toString(16).toUpperCase()}"`);
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="w14"><w:body>${ided}${kept?.last || `<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="${page.w}" w:h="${page.h}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`}</w:body></w:document>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
${notesOf.size ? '<Relationship Id="rIdFootnotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' : ""}
${said.length ? '<Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/><Relationship Id="rIdCommentsEx" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>' : ""}
${ctx.pictures.map((p) => `<Relationship Id="${p.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${p.name}"/>`).join("\n")}
${rels.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(r.url)}" TargetMode="External"/>`).join("\n")}
${(kept?.rels || []).map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("\n")}
</Relationships>`;

  const level = (k, fmt, text, font) => `<w:lvl w:ilvl="${k}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + k * 360}" w:hanging="360"/></w:pPr>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr>` : ""}</w:lvl>`;
  const bullets = ["•", "◦", "▪"];
  const numFmts = ["decimal", "lowerLetter", "lowerRoman"];
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, k) => level(k, "bullet", bullets[k % 3])).join("")}</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, k) => level(k, numFmts[k % 3], `%${k + 1}.`)).join("")}</w:abstractNum>
${headNum ? `<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="multilevel"/>${Array.from({ length: 9 }, (_, k) => `<w:lvl w:ilvl="${k}"><w:start w:val="1"/><w:numFmt w:val="${headNum[k] ? "decimal" : "none"}"/>${k < 6 ? `<w:pStyle w:val="Heading${k + 1}"/>` : ""}<w:suff w:val="space"/><w:lvlText w:val="${x(headNum[k] || "")}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="0" w:firstLine="0"/></w:pPr></w:lvl>`).join("")}</w:abstractNum>` : ""}
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
${nums.map(({ id, start }) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`).join("\n")}
${headNum ? `<w:num w:numId="${HEAD_NUM}"><w:abstractNumId w:val="2"/></w:num>` : ""}
</w:numbering>`;

  const numbered = (k, ppr) => (headNum?.[k - 1] ? ppr.replace("<w:keepNext/>", `<w:keepNext/><w:numPr><w:ilvl w:val="${k - 1}"/><w:numId w:val="${HEAD_NUM}"/></w:numPr>`) : ppr);
  const style = (id, name, ppr, rp, extra = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra}<w:qFormat/>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${rpr(rp)}</w:style>`;
  const L = look || {}, face = (n) => `<w:rFonts w:ascii="${x(n)}" w:hAnsi="${x(n)}" w:cs="${x(n)}"/>`, soft = L.ink2 || "4A5468";
  const serif = face(L.head || "Georgia"), heading = `${serif}${L.headInk ? `<w:color w:val="${L.headInk}"/>` : ""}`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${x(L.body || "Arial")}" w:hAnsi="${x(L.body || "Arial")}" w:eastAsia="${x(L.body || "Arial")}" w:cs="${x(L.body || "Arial")}"/>${L.ink ? `<w:color w:val="${L.ink}"/>` : ""}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style("Title", "Title", '<w:spacing w:after="240"/>', `${heading}<w:sz w:val="52"/>`)}
${style("Heading1", "heading 1", numbered(1, '<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/>'), `${heading}<w:sz w:val="36"/>`)}
${style("Heading2", "heading 2", numbered(2, '<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/>'), `${heading}<w:sz w:val="30"/>`)}
${style("Heading3", "heading 3", numbered(3, '<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/>'), `${heading}<w:sz w:val="26"/>`)}
${style("Heading4", "heading 4", numbered(4, '<w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="3"/>'), `${serif}<w:b/>${L.headInk ? `<w:color w:val="${L.headInk}"/>` : ""}<w:sz w:val="24"/>`)}
${style("Heading5", "heading 5", numbered(5, '<w:keepNext/><w:spacing w:before="180" w:after="60"/><w:outlineLvl w:val="4"/>'), `${serif}<w:b/><w:sz w:val="22"/><w:color w:val="${soft}"/>`)}
${style("Heading6", "heading 6", numbered(6, '<w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="5"/>'), `${serif}<w:b/><w:sz w:val="20"/><w:color w:val="6B7280"/>`)}
${style("Subtitle", "Subtitle", '<w:spacing w:after="240"/>', `<w:sz w:val="30"/><w:color w:val="${soft}"/>`)}
${style("Caption", "caption", '<w:spacing w:before="60" w:after="200"/><w:jc w:val="center"/>', `<w:sz w:val="19"/><w:color w:val="${soft}"/>`)}
${style("ListParagraph", "List Paragraph", '<w:spacing w:after="40"/><w:contextualSpacing/>', "")}
${style("Quote", "Quote", '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C9D1DF"/></w:pBdr><w:ind w:left="360"/>', `<w:color w:val="${soft}"/>`)}
${style("Callout", "Callout", '<w:shd w:val="clear" w:color="auto" w:fill="E8EFFC"/><w:ind w:left="120" w:right="120"/>', "")}
${style("Code", "Code", '<w:shd w:val="clear" w:color="auto" w:fill="F4F5F7"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>')}
${style("TOCHeading", "TOC Heading", '<w:keepNext/>', "<w:b/>")}
${style("FootnoteText", "footnote text", '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>', `<w:sz w:val="19"/><w:color w:val="${soft}"/>`)}
${[1, 2, 3, 4, 5, 6].map((k) => style(`TOC${k}`, `toc ${k}`, `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${textTw}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${(k - 1) * 240}"/>`, "")).join("\n")}
${style("Footer", "footer", '<w:spacing w:after="0"/><w:jc w:val="center"/>', '<w:sz w:val="18"/><w:color w:val="6B7280"/>')}
${style("CommentText", "annotation text", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="20"/>')}
<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="${L.link || "2A5BD7"}"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${[...new Set(ctx.pictures.map((p) => p.ext))].map((e) => `<Default Extension="${e}" ContentType="image/${e === "jpg" ? "jpeg" : e}"/>`).join("\n")}
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
${notesOf.size ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ""}
${(kept?.defaults || []).filter(([e]) => !ctx.pictures.some((p) => p.ext === e)).map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join("\n")}
${(kept?.types || []).map(([n, t]) => `<Override PartName="${n}" ContentType="${t}"/>`).join("\n")}
${said.length ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/>' : ""}
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
${source ? '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>' : ""}
</Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
${source ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>' : ""}
</Relationships>`;
  // The page number at the foot of every page.
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr ${W}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  // Word's footnotes: the two lines it draws above them, then each note, its links in a rels part of its own.
  const noteRels = [];
  const nctx = { ...ctx, image: () => null, link(url) { const have = noteRels.find((r) => r.url === url); if (have) return have.id; const id = `rIdN${noteRels.length + 1}`; noteRels.push({ id, url }); return id; } };
  const footnotes = notesOf.size ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${[...notesOf.values()].map(({ id, block }) => `<w:footnote w:id="${id}"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/>${isRtl(block.inl) ? "<w:bidi/>" : ""}</w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${runsXml(block.inl, nctx)}</w:p></w:footnote>`).join("")}</w:footnotes>` : null;
  const footnoteRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${noteRels.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(r.url)}" TargetMode="External"/>`).join("\n")}
</Relationships>`;
  // updateFields: Word fills in the contents' page numbers when the file is opened (it asks first).
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings ${W}>${ctx.toc ? '<w:updateFields w:val="true"/>' : ""}<w:defaultTabStop w:val="720"/>${notesOf.size ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ""}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
  const iso = when.toISOString().replace(/\.\d+Z$/, "Z");
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dc:creator>${x(creator)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;

  // Word's comments: each message a comment, a reply tied to the first by commentsExtended (paraIdParent), as Word writes.
  const paraId = (id) => (id + 1).toString(16).toUpperCase().padStart(8, "0");
  const initials = (n) => String(n || "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
  const commentsXml = said.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments ${W} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml">${said.map((m) => {
    const lines = String(m.text || "").split("\n");
    const date = m.at && !Number.isNaN(Date.parse(m.at)) ? ` w:date="${new Date(m.at).toISOString().replace(/\.\d+Z$/, "Z")}"` : "";
    return `<w:comment w:id="${m.id}" w:author="${x(m.author || "Someone")}"${date} w:initials="${x(initials(m.author))}">${lines.map((l, k) => `<w:p${k === lines.length - 1 ? ` w14:paraId="${paraId(m.id)}"` : ""}><w:pPr><w:pStyle w:val="CommentText"/></w:pPr>${k ? "" : '<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:annotationRef/></w:r>'}<w:r><w:t xml:space="preserve">${x(l)}</w:t></w:r></w:p>`).join("")}</w:comment>`;
  }).join("")}</w:comments>` : null;
  const commentsEx = said.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">${said.map((m) => `<w15:commentEx w15:paraId="${paraId(m.id)}"${m.parent != null ? ` w15:paraIdParent="${paraId(m.parent)}"` : ""} w15:done="${m.done ? 1 : 0}"/>`).join("")}</w15:commentsEx>` : null;

  // What a Word file of it must still say when it comes back (wordsMark), and the caller told it (lib/docs.mjs keeps what
  // went out under it).
  const mark = source ? wordsMark(document, (kept?.parts || []).filter((p) => /^word\/(header|footer)\d*\.xml$/.test(p.name)).map((p) => String(p.data)), 3) : null;
  if (mark) marked?.(mark);
  return zip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rootRels },
    { name: "docProps/core.xml", data: core },
    ...(source ? [{ name: "docProps/custom.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="${SOURCE_PROP}"><vt:lpwstr>${x(source)}</vt:lpwstr></property><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="3" name="${WORDS_PROP}"><vt:lpwstr>${mark}</vt:lpwstr></property></Properties>` }] : []),
    { name: "word/document.xml", data: document },
    { name: "word/_rels/document.xml.rels", data: docRels },
    { name: "word/styles.xml", data: styles },
    { name: "word/numbering.xml", data: numbering },
    { name: "word/settings.xml", data: settings },
    { name: "word/footer1.xml", data: footer },
    ...(footnotes ? [{ name: "word/footnotes.xml", data: footnotes }, { name: "word/_rels/footnotes.xml.rels", data: footnoteRels }] : []),
    ...(commentsXml ? [{ name: "word/comments.xml", data: commentsXml }, { name: "word/commentsExtended.xml", data: commentsEx }] : []),
    ...ctx.pictures.map((p) => ({ name: `word/media/${p.name}`, data: p.data })),
    ...(kept?.parts || []),
  ], when);
}

export { readText, COLORS, HIGHLIGHTS };
export const SOURCE_PROP = "OpenRender doc";
// The words of the file as it went out, before any tracked change (what a <w:ins> or <w:moveTo> puts in left out, what a
// <w:del> takes out kept), as a mark: a file come back whose mark differs had words changed in Word without tracking them,
// and those would be lost if only its tracked changes came onto the doc. "2-": every character but spaces (a sign or a
// point in a figure, 1.250 to 12.50, counts), where its lines and line breaks end (a line split or joined counts), and the
// words of its headers and footers (more: their XML). Not counted: what Word writes another way by itself (curly quotes,
// dashes, an ellipsis, a no-break space, runs split), and what a field shows (a page number, the contents), which Word
// fills in again when it opens the file. "3-" (written now): the same, and its tabs count (a tab put in or taken out
// is a change). An older file's mark has no "2-": letters and digits only (wordsMarkV1).
export const WORDS_PROP = "OpenRender words";
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const typed = (t) => t.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m))
  .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\u2026/g, "...").replace(/\s+/gu, "");
function markText(xml, tabs = false) {
  const x = String(xml).replace(/<w:(ins|moveTo)\b[^>]*\/>/g, "").replace(/<w:(ins|moveTo)\b[^>]*>[\s\S]*?<\/w:\1>/g, "");
  // (pieces in a list, the last one remembered: asking a string being built whether it ends in ¶ copied it each time)
  const t = [];
  let simple = 0, last = "";
  const fields = [];
  const add = (s) => { if (s) { t.push(s); last = s[s.length - 1]; } };
  for (const m of x.matchAll(/<w:(t|delText)\b[^>]*>([^<]*)<\/w:\1>|<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*>|<w:fldSimple\b[^>]*?(\/?)>|<\/w:fldSimple>|<\/w:p>|<w:(?:br|cr)\b[^>]*\/>|<w:p?tab\b[^>]*\/>/g)) {
    const s = m[0];
    if (m[3]) { if (m[3] === "begin") fields.push("code"); else if (m[3] === "separate") fields[fields.length - 1] = "shown"; else fields.pop(); continue; }
    if (s.startsWith("<w:fldSimple")) { if (m[4] !== "/") simple++; continue; }
    if (s === "</w:fldSimple>") { simple = Math.max(0, simple - 1); continue; }
    if (simple || (fields.length && fields.includes("shown"))) continue;
    if (s === "</w:p>") { if (t.length && last !== "\u00b6") add("\u00b6"); continue; }
    if (/^<w:p?tab\b/.test(s)) { if (tabs) add("\u21e5"); continue; }
    if (!m[1]) { add("\u21b5"); continue; }
    add(typed(m[2]));
  }
  return t.join("").replace(/\u00b6+$/, "");
}
export function wordsMark(documentXml, more = [], v = 2) {
  const t = [markText(documentXml, v >= 3), ...more.map((m) => markText(m, v >= 3)).filter(Boolean)].join("\u00a7");
  return `${v}-${t.length}-${crc32(Buffer.from(t)).toString(16)}`;
}
export function wordsMarkV1(documentXml) {
  const x = String(documentXml).replace(/<w:(ins|moveTo)\b[^>]*\/>/g, "").replace(/<w:(ins|moveTo)\b[^>]*>[\s\S]*?<\/w:\1>/g, "");
  let t = "";
  for (const m of x.matchAll(/<w:(t|delText)\b[^>]*>([^<]*)<\/w:\1>/g)) t += m[2].replace(/&[#\w]+;/g, " ");
  t = (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join("");
  return `${t.length}-${crc32(Buffer.from(t)).toString(16)}`;
}
