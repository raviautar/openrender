// OpenRender: a deck as a PowerPoint file (.pptx), written here. No dependencies.
//
// A .pptx is a zip (lib/zip.mjs) of PresentationML parts: the presentation, one slide master and one blank layout
// with their theme, one part per slide, and a notes page per slide holding its speaker notes (with the notes master
// and its theme). pptx() takes the slides as the server's Chrome measured them (lib/slides-export.mjs and
// viewer/measure.js): every text box, shape, picture and table where it sits, with its font, size, weight,
// colour and alignment, so the file stays editable. A slide given as a picture instead is one full-bleed picture.
//
// Slide pixels map to EMU at 6350 per pixel: 1920 px is 13.33 in (16:9), 1440 px is 10 in (4:3); so a text size in
// pixels is half as many points.

import crypto from "node:crypto";
import { zip } from "./zip.mjs";
import { dict } from "../viewer/own.js";
import { fontLine } from "./pptx-look.mjs";
import { TEXT_STYLES } from "../viewer/slide-layouts.js";
import { chartPart, chartFrame } from "./pptx-chart-out.mjs";

export const EMU = 6350;
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument";

const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "");
const emu = (px) => Math.round((Number(px) || 0) * EMU);
const clampEmu = (px) => Math.max(0, emu(px));

// "rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)", "#abc", "#aabbcc" -> {hex: "AABBCC", alpha: 0..1} or null.
export function colorOf(c) {
  const s = String(c || "").trim();
  let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    const h = (v) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, "0");
    let a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : Number(m[4]);
    if (!(a > 0)) return null;
    return { hex: (h(m[1]) + h(m[2]) + h(m[3])).toUpperCase(), alpha: Math.min(1, a) };
  }
  m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) {
    const hex = (m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]).toUpperCase();
    return { hex, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  }
  const named = { white: "FFFFFF", black: "000000", red: "FF0000", blue: "0000FF", green: "008000", gray: "808080", grey: "808080" }[s.toLowerCase()];
  return named ? { hex: named, alpha: 1 } : null;
}
const fill = (c, alpha = 1) => {
  const k = colorOf(c);
  if (!k) return "<a:noFill/>";
  const a = k.alpha * alpha;
  return `<a:solidFill><a:srgbClr val="${k.hex}">${a < 0.999 ? `<a:alpha val="${Math.round(a * 100000)}"/>` : ""}</a:srgbClr></a:solidFill>`;
};

// {angle, stops: [{color, at}]} as CSS has it: 0 degrees is up and 90 right; in PowerPoint 0 is right.
function gradXml(g, alpha = 1) {
  const gs = g.stops.map((s) => {
    const k = colorOf(s.color) || { hex: colorOf(String(s.color).replace(/,\s*0(\.0+)?\s*\)$/, ", 1)"))?.hex || "FFFFFF", alpha: 0 };
    const a = k.alpha * alpha;
    return `<a:gs pos="${Math.round(Math.max(0, Math.min(100, s.at)) * 1000)}"><a:srgbClr val="${k.hex}">${a < 0.999 ? `<a:alpha val="${Math.round(a * 100000)}"/>` : ""}</a:srgbClr></a:gs>`;
  });
  return `<a:gradFill rotWithShape="1"><a:gsLst>${gs.join("")}</a:gsLst><a:lin ang="${Math.round(((g.angle - 90 + 360) % 360) * 60000)}" scaled="0"/></a:gradFill>`;
}
function shadowXml(s, alpha = 1) {
  const k = s && colorOf(s.color);
  if (!k) return "";
  const dir = ((Math.atan2(s.dy, s.dx) * 180) / Math.PI + 360) % 360;
  return `<a:effectLst><a:outerShdw blurRad="${clampEmu(s.blur)}" dist="${clampEmu(Math.hypot(s.dx, s.dy))}" dir="${Math.round(dir * 60000)}" algn="ctr" rotWithShape="0"><a:srgbClr val="${k.hex}"><a:alpha val="${Math.round(k.alpha * alpha * 100000)}"/></a:srgbClr></a:outerShdw></a:effectLst>`;
}

// A font every computer has, for "Basic fonts": Courier New for monospace, Georgia for serif, Arial otherwise.
export function basicFont(family) {
  const f = String(family || "").toLowerCase();
  if (/mono|courier|menlo|consolas|monaco/.test(f)) return "Courier New";
  if (/georgia|times|serif/.test(f.replace(/sans-serif/g, "")) && !/sans/.test(f.split(",")[0])) return "Georgia";
  return "Arial";
}

// The width and height of a PNG, JPEG or GIF, or null.
export function imageSize(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.toString("ascii", 0, 3) === "GIF") return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p + 9 < buf.length) {
      if (buf[p] !== 0xff) { p++; continue; }
      const m = buf[p + 1], len = buf.readUInt16BE(p + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) };
      p += 2 + len;
    }
  }
  return null;
}
export function imageExt(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpeg";
  if (buf.toString("ascii", 0, 3) === "GIF") return "gif";
  return null;
}

// ---------- the parts of one slide

function xfrm(it, { rot = true } = {}) {
  const r = rot && it.rotate ? ` rot="${Math.round(it.rotate * 60000)}"` : "";
  return `<a:xfrm${r}><a:off x="${emu(it.x)}" y="${emu(it.y)}"/><a:ext cx="${clampEmu(it.w)}" cy="${clampEmu(it.h)}"/></a:xfrm>`;
}

function runXml(run, font, { fallbackSize = 32, opacity = 1 } = {}) {
  const size = Math.max(1, Math.round((run.size || fallbackSize) * 50));
  const attrs = [`lang="en-US"`, `sz="${size}"`];
  if (run.bold) attrs.push('b="1"');
  if (run.italic) attrs.push('i="1"');
  if (run.underline) attrs.push('u="sng"');
  if (run.strike) attrs.push('strike="sngStrike"');
  if (run.caps) attrs.push('cap="all"');
  if (run.spacing) attrs.push(`spc="${Math.round(run.spacing * 50)}"`);
  if (run.base) attrs.push(`baseline="${Math.round(run.base * 1000)}"`);
  attrs.push('dirty="0"');
  const face = x(font(run)), mark = run.mark && colorOf(run.mark)?.hex;
  return `<a:r><a:rPr ${attrs.join(" ")}>${fill(run.color, opacity)}${mark ? `<a:highlight><a:srgbClr val="${mark}"/></a:highlight>` : ""}<a:latin typeface="${face}"/><a:ea typeface="${face}"/><a:cs typeface="${face}"/>${linkXml(run, OWN_COLOR)}</a:rPr><a:t>${x(run.text)}</a:t></a:r>`;
}

// A link on words or on a thing: to: {rid, action}, set by pptx() below.
const linkXml = (it, more = "") => (it.to ? `<a:hlinkClick r:id="${it.to.rid}"${it.to.action ? ` action="${it.to.action}"` : ""}${more ? `>${more}</a:hlinkClick>` : "/>"}` : "");
// Linked words keep their own colour: without this PowerPoint paints them the theme's blue.
const OWN_COLOR = '<a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst>';
const named = (id, name, it, more = "") => `<p:cNvPr id="${id}" name="${name} ${id}"${more}${it.to ? `>${linkXml(it)}</p:cNvPr>` : "/>"}`;

const ALIGN = { left: "l", start: "l", center: "ctr", right: "r", end: "r", justify: "just", "-webkit-center": "ctr" };

const fontOf = (paras, font) => { const r = (paras || []).flatMap((p) => p.runs || []).find((x) => x.text); return r ? font(r) : "Arial"; };
// The room a bullet or a number takes left of its words, in pixels.
const markRoom = (size) => (size || 32) * 1.2;
// bullet: a list-style-type; a marker of its own ('– ') is that character.
const ownMark = (b) => { const m = /^["'](.*)["']$/.exec(String(b || "")); return m ? [...m[1].trim()][0] || "•" : null; };
const buXml = (bullet, startAt) => (bullet === "decimal" ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${startAt > 1 ? ` startAt="${startAt}"` : ""}/>`
  : bullet ? `<a:buFont typeface="Arial"/><a:buChar char="${x(ownMark(bullet) || (bullet === "square" ? "▪" : bullet === "circle" ? "◦" : "•"))}"/>` : "<a:buNone/>");
// column (a list measured as one box, viewer/measure.js): each paragraph has its own bullet, start, indent (its words'
// left, from the box's left without the markers' room), before, align, lineHeight and size; left: where that box starts
// inside the text box.
function parasXml(paras, { align, lineHeight, size, bullet, start, rtl, opacity, font, column = false, left = 0 }) {
  const lnOf = (lh) => (lh ? `<a:lnSpc><a:spcPct val="${Math.round(Math.max(0.5, Math.min(3, lh / fontLine(fontOf(paras, font)))) * 100000)}"/></a:lnSpc>` : "");
  const ind = bullet ? Math.round(markRoom(size) * EMU) : 0;
  const list = (paras && paras.length ? paras : [{ runs: [] }]);
  let num = null;      // the number the last numbered paragraph had: the next follows it without being told
  // a list's levels, as PowerPoint counts them (Tab and Shift-Tab there): each indent further in is one more
  const indents = column ? [...new Set(list.map((p) => Math.round(p.indent || 0)))].sort((a, b) => a - b) : [0];
  return list.map((p) => {
    const runs = (p.runs || []).filter((r) => r.text);
    const own = column ? p : { align, lineHeight, size, bullet, start, indent: 0 };
    const endSize = Math.max(1, Math.round(((runs[0]?.size) || own.size || size || 32) * 50));
    let mar = "", startAt = own.start;
    if (column) {
      const marL = Math.round(((own.indent || 0) + left) * EMU), mark = own.bullet ? Math.round(markRoom(own.size || size) * EMU) : 0;
      mar = marL || mark ? ` marL="${marL}" indent="${-mark}"` : "";
      if (own.bullet === "decimal") { if (num != null && own.start === num + 1) startAt = null; num = own.start ?? (num ?? 0) + 1; } else if (own.bullet || p.before != null) num = null;
    } else if (bullet) mar = ` marL="${ind}" indent="-${ind}"`;
    // said even when nothing: on a PowerPoint file's own layout a placeholder's words would take its indents and room
    mar ||= ' marL="0" indent="0"';
    const before = `<a:spcBef><a:spcPts val="${column && p.before > 0 ? Math.round(p.before * 50) : 0}"/></a:spcBef>`;
    const lvl = column ? Math.min(8, indents.indexOf(Math.round(own.indent || 0))) : 0;
    return `<a:p><a:pPr${lvl > 0 ? ` lvl="${lvl}"` : ""} algn="${ALIGN[own.align] || "l"}"${rtl ? ' rtl="1"' : ""}${mar}>${lnOf(own.lineHeight)}${before}${buXml(own.bullet, startAt)}</a:pPr>${runs.map((r) => runXml(r, font, { fallbackSize: own.size || size, opacity })).join("")}<a:endParaRPr lang="en-US" sz="${endSize}" dirty="0"/></a:p>`;
  }).join("");
}

const anchorOf = (it) => (it.valign === "center" ? "ctr" : it.valign === "end" || it.valign === "flex-end" ? "b" : "t");
// Words are named for their text style, which is also how a deck brought back knows it (lib/pptx-read.mjs).
const styleName = (cls) => TEXT_STYLES.find((s) => s.cls === cls)?.name || "Text";
// (the room inside the box isn't a line: a button's words padded all round are still one line, and must not wrap
// where another computer's font is a little wider)
const isOneLine = (it) => (it.paras || []).length <= 1 && it.h - (it.pad?.[0] || 0) - (it.pad?.[2] || 0) < (it.size || 32) * (it.lineHeight || 1.2) * 1.6;
const words = (it, font, left = 0) => parasXml(it.paras, { align: it.align, lineHeight: it.lineHeight, size: it.size, bullet: it.bullet, start: it.start, rtl: it.rtl, opacity: it.opacity ?? 1, font, column: !!it.column, left });
// The slide's title and its one body of text go as PowerPoint's own placeholders, so its outline, a screen reader and
// the accessibility check have the title: each where it is and as it looks, nothing moved. The title is the top one
// of its headings (h1, h2), else of its words in a title style; the body, the one text or list below it in a body
// style, when there is only one.
const TITLE_STYLES = ["t-display", "t-h1", "t-h2"], BODY_STYLES = ["t-body", "t-lead"];
const hasWords = (it) => (it.paras || []).some((p) => (p.runs || []).some((r) => r.text && r.text.trim()));
export function placesOf(items) {
  const texts = items.filter((it) => it.kind === "text" && !it.master && !it.rotate && it.w > 0 && hasWords(it));
  const heads = texts.filter((it) => it.head && it.head <= 2), pool = heads.length ? heads : texts.filter((it) => TITLE_STYLES.includes(it.style));
  const title = pool.reduce((a, b) => (!a || b.y < a.y - 1 || (Math.abs(b.y - a.y) <= 1 && (b.size || 0) > (a.size || 0)) ? b : a), null);
  const bodies = texts.filter((it) => it !== title && (it.column || BODY_STYLES.includes(it.style)) && (!title || it.y >= title.y + title.h - 1));
  return { title, body: bodies.length === 1 ? bodies[0] : null };
}
const PH = { title: '<p:ph type="title"/>', body: '<p:ph type="body" idx="1"/>' };
let phNow = PH;          // the placeholders of the layout of the slide being written (a file's own: lib/pptx-template.mjs)
const spLocks = (ph, box) => (ph ? '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' : box ? '<p:cNvSpPr txBox="1"/>' : "<p:cNvSpPr/>");

// Words that all link to one place: the link goes on their box, and the words keep their own look (PowerPoint underlines
// linked words, and a button's words aren't underlined on the page).
function linkedBox(it, text = it) {
  const runs = (text.paras || []).flatMap((p) => p.runs || []).filter((r) => r.text && r.text.trim());
  const one = runs.length && runs.every((r) => r.to && r.to.rid === runs[0].to.rid) ? runs[0].to : null;
  if (!one || (it.to && it.to.rid !== one.rid)) return { it, text };
  const bare = { ...text, paras: text.paras.map((p) => ({ ...p, runs: p.runs.map((r) => (r.to ? { ...r, to: null } : r)) })) };
  return text === it ? { it: { ...bare, to: one }, text: null } : { it: { ...it, to: one }, text: bare };
}
function textXml(it0, id, font) {
  const it = linkedBox(it0).it;
  const pad = it.pad || [0, 0, 0, 0];
  let { x: X, w: W } = it, left = 0;
  // A list item's marker sits left of its box: the box grows to hold it. A list's box, the widest marker of its own.
  if (it.column) { left = Math.max(0, ...(it.paras || []).map((p) => (p.bullet ? markRoom(p.size || it.size) - (p.indent || 0) : 0))); if (!it.rtl) X -= left; W += left; }
  else if (it.bullet) { const d = markRoom(it.size); if (!it.rtl) X -= d; W += d; }
  const oneLine = isOneLine(it);
  const box = { ...it, x: X, w: W + (oneLine ? 2 : 0) };
  return `<p:sp><p:nvSpPr>${named(id, styleName(it.style), it)}${spLocks(it.ph, true)}<p:nvPr>${phNow[it.ph] || ""}</p:nvPr></p:nvSpPr>`
    + `<p:spPr>${xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
    + `<p:txBody><a:bodyPr wrap="${oneLine ? "none" : "square"}" lIns="${emu(pad[3])}" tIns="${emu(pad[0])}" rIns="${emu(pad[1])}" bIns="${emu(pad[2])}" anchor="${anchorOf(it)}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>`
    + words(it, font, left)
    + `</p:txBody></p:sp>`;
}

const GEOM = dict({ rect: "rect", roundRect: "roundRect", rounded: "roundRect", ellipse: "ellipse", diamond: "diamond",
  "arrow-right": "rightArrow", "arrow-left": "leftArrow", "arrow-up": "upArrow", "arrow-down": "downArrow" });

function lineXml(ln, opacity) {
  if (!ln || !ln.w) return "<a:ln><a:noFill/></a:ln>";
  const dash = ln.dash === "dashed" ? '<a:prstDash val="dash"/>' : ln.dash === "dotted" ? '<a:prstDash val="sysDot"/>' : "";
  return `<a:ln w="${emu(ln.w)}">${fill(ln.color, opacity)}${dash}</a:ln>`;
}

// What a box and its own words are together: how far in the words start, or null when PowerPoint would put them elsewhere.
function insets(shape, text) {
  if (text.own == null || text.own !== shape.own || text.bullet || (shape.rotate || 0) !== (text.rotate || 0) || !["rect", "roundRect", "rounded", "poly"].includes(shape.geom)) return null;
  const lw = (shape.line?.w || 0) / 2, r = shape.geom === "rect" || shape.geom === "poly" ? 0 : (Math.min(shape.radius || 0, Math.min(shape.w, shape.h) / 2)) * 0.29289;
  const pad = (text.pad || [0, 0, 0, 0]).map((v) => v - (shape.line?.outside ? -lw : lw) - r);
  if (pad.every((v) => v >= -0.01)) return pad;
  // Words in the middle stay there when the room round them is a little less: a rounded box without padding.
  const even = text.align === "center" && text.valign === "center" && Math.abs(pad[0] - pad[2]) < 1 && Math.abs(pad[1] - pad[3]) < 1;
  return even && Math.min(...pad) > -24 ? pad.map((v) => Math.max(0, v)) : null;
}
function shapeXml(it0, id, text0 = null, font = null) {
  const { it, text } = text0 ? linkedBox(it0, text0) : { it: it0, text: null };
  const op = it.opacity ?? 1;
  if (it.geom === "line" || it.geom === "arrow") {
    const y = it.y + it.h / 2;
    const end = (n, on) => (on ? `<a:${n} type="triangle" w="med" len="med"/>` : ""), dash = it.dash === "dashed" ? '<a:prstDash val="dash"/>' : it.dash === "dotted" ? '<a:prstDash val="sysDot"/>' : "";
    const ln = `<a:ln w="${Math.max(EMU, emu(it.lineW || it.h))}">${fill(it.fill || "#141a2e", op)}${dash}${end("headEnd", it.ends === "start" || it.ends === "both")}${end("tailEnd", it.geom === "arrow" || it.ends === "end" || it.ends === "both")}</a:ln>`;
    return `<p:cxnSp><p:nvCxnSpPr>${named(id, "Line", it)}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>`
      + `<p:spPr>${xfrm({ ...it, y, h: 0 })}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${ln}</p:spPr></p:cxnSp>`;
  }
  const prst = GEOM[it.geom] || "rect";
  let av = "<a:avLst/>";
  if (prst === "roundRect" && it.radius) av = `<a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(50000, (Math.max(0, it.radius - (it.line?.outside ? -1 : 1) * (it.line?.w || 0) / 2) / Math.max(1, Math.min(it.w, it.h))) * 100000))}"/></a:avLst>`;
  // Drawn in the shape's own size: macOS's Quick Look and Mail don't scale a path to its shape, so one drawn in shares came out as a dot.
  const pw = Math.max(1, emu(it.w)), ph = Math.max(1, emu(it.h)), pt = (p) => `<a:pt x="${Math.round(p[0] * pw)}" y="${Math.round(p[1] * ph)}"/>`;
  const geom = it.geom === "poly" ? `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${pw}" h="${ph}"><a:moveTo>${pt(it.points[0])}</a:moveTo>${it.points.slice(1).map((p) => `<a:lnTo>${pt(p)}</a:lnTo>`).join("")}<a:close/></a:path></a:pathLst></a:custGeom>`
    : `<a:prstGeom prst="${prst}">${av}</a:prstGeom>`;
  const pad = text && insets(it, text);
  const place = pad && text.ph;
  return `<p:sp><p:nvSpPr>${named(id, place ? styleName(text.style) : it.geom === "poly" && /^[\w-]{1,30}$/.test(it.named || "") ? it.named : "Shape", it)}${spLocks(place, false)}<p:nvPr>${phNow[place] || ""}</p:nvPr></p:nvSpPr>`
    + `<p:spPr>${xfrm(it)}${geom}${it.grad ? gradXml(it.grad, op) : fill(it.fill, op)}${lineXml(it.line, op)}${shadowXml(it.shadow, op)}</p:spPr>`
    + (pad ? `<p:txBody><a:bodyPr wrap="${isOneLine(text) ? "none" : "square"}" lIns="${emu(pad[3])}" tIns="${emu(pad[0])}" rIns="${emu(pad[1])}" bIns="${emu(pad[2])}" anchor="${anchorOf(text)}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${words(text, font)}</p:txBody></p:sp>`
      : `<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody></p:sp>`);
}

function picXml(it, id, rid, size) {
  // object-fit: cover crops the picture to the box; contain and fill stretch it into the box.
  let crop = "";
  if (size && it.fit === "cover" && it.w > 0 && it.h > 0) {
    const ra = size.w / size.h, rb = it.w / it.h;
    if (ra > rb) { const c = Math.round(((1 - rb / ra) / 2) * 100000); crop = `<a:srcRect l="${c}" r="${c}"/>`; }
    else if (ra < rb) { const c = Math.round(((1 - ra / rb) / 2) * 100000); crop = `<a:srcRect t="${c}" b="${c}"/>`; }
  }
  const geom = it.radius ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(50000, (it.radius / Math.max(1, Math.min(it.w, it.h))) * 100000))}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  return `<p:pic><p:nvPicPr>${named(id, "Picture", it, ` descr="${x(it.alt)}"`)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${rid}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + `<p:spPr>${xfrm(it)}${geom}</p:spPr></p:pic>`;
}

function tableXml(it, id, font) {
  const rows = it.rows || [];
  if (!rows.length) return "";
  const first = rows.find((r) => r.cells.length) || rows[0];
  const cols = Math.max(...rows.map((r) => r.cells.reduce((s, c) => s + (c.span || 1), 0)), 1);
  // Column widths from the widest row of single cells; the rest share what is left.
  const widths = [];
  const full = rows.find((r) => r.cells.length === cols) || first;
  for (const c of full.cells) widths.push(c.w);
  while (widths.length < cols) widths.push(it.w / cols);
  const total = widths.reduce((s, v) => s + v, 0) || 1;
  const scaled = widths.map((v) => (v / total) * it.w);
  const grid = scaled.map((w) => `<a:gridCol w="${clampEmu(w)}"/>`).join("");
  const none = "<a:noFill/>";
  const trs = rows.map((r) => {
    const tcs = r.cells.map((c) => {
      const pad = c.pad || [0, 0, 0, 0];
      const bottom = c.border ? `<a:lnB w="${emu(c.border.w)}">${fill(c.border.color)}</a:lnB>` : `<a:lnB w="0">${none}</a:lnB>`;
      const props = `<a:tcPr marL="${emu(pad[3])}" marR="${emu(pad[1])}" marT="${emu(pad[0])}" marB="${emu(pad[2])}" anchor="${c.valign === "middle" ? "ctr" : c.valign === "bottom" ? "b" : "t"}"><a:lnL w="0">${none}</a:lnL><a:lnR w="0">${none}</a:lnR><a:lnT w="0">${none}</a:lnT>${bottom}${c.fill ? fill(c.fill) : none}</a:tcPr>`;
      const span = (c.span || 1) > 1 ? ` gridSpan="${c.span}"` : "";
      const body = `<a:txBody><a:bodyPr/><a:lstStyle/>${parasXml(c.paras, { align: c.align, rtl: c.rtl, size: c.paras?.[0]?.runs?.[0]?.size || 32, font })}</a:txBody>`;
      let out = `<a:tc${span}>${body}${props}</a:tc>`;
      for (let k = 1; k < (c.span || 1); k++) out += `<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></a:txBody><a:tcPr/></a:tc>`;
      return out;
    });
    let n = r.cells.reduce((s, c) => s + (c.span || 1), 0);
    while (n++ < cols) tcs.push(`<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></a:txBody><a:tcPr/></a:tc>`);
    return `<a:tr h="${clampEmu(r.h)}">${tcs.join("")}</a:tr>`;
  }).join("");
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm><a:off x="${emu(it.x)}" y="${emu(it.y)}"/><a:ext cx="${clampEmu(it.w)}" cy="${clampEmu(it.h)}"/></p:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"${it.rtl ? ' rtl="1"' : ""}/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

const TRANSITION = {
  fade: '<p:transition spd="med"><p:fade/></p:transition>',
  push: '<p:transition spd="med"><p:push dir="u"/></p:transition>',
  // Magic move is PowerPoint's Morph; one from before 2019 fades.
  magic: '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159"><p:transition spd="med"><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback><p:transition spd="med"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>',
};

// The shapes of a slide, a layout or the master, numbered from id.
// dom: shape id -> the place on the slide of the words it holds (the measured n, in the page's order), for a file that
// comes back (lib/deck-back.mjs): which of two equal words she changed.
function shapesXml(list, { font, media, charts = new Map(), dom = null }, id = 2) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
      const it = list[i], n = out.length;
      if (!(it.w > 0) && it.kind !== "shape") continue;
      if (it.kind === "text") { if (dom && Number.isFinite(it.n)) dom[id] = it.n; out.push({ it, xml: textXml(it, id++, font) }); }
      // a box and the words right on it are one thing
      else if (it.kind === "shape") { const t = list[i + 1]?.kind === "text" && insets(it, list[i + 1]) ? list[++i] : null; if (dom && t && Number.isFinite(t.n)) dom[id] = t.n; out.push({ it, xml: shapeXml(it, id++, t, font) }); }
      else if (it.kind === "table") { if (dom && Number.isFinite(it.n)) dom[id] = it.n; out.push({ it, xml: tableXml(it, id++, font) }); }
      else if (it.kind === "pic") { const m = media.get(it); if (m) out.push({ it, xml: picXml(it, id++, m.rid, m.size) }); }
      else if (it.kind === "chart") { const rid = charts.get(it); if (rid) out.push({ it, xml: chartFrame(it, id++, rid) }); }
      if (out.length > n) out[n].g = it.ph ? 0 : it.group || 0;
  }
  // What was grouped on the slide (it.group) and sits one after another here is one group in PowerPoint: moved,
  // sized and copied as one thing there too. A title or body place stays out of it (PowerPoint keeps those apart).
  const shapes = [];
  for (let i = 0; i < out.length;) {
    let j = i + 1;
    if (out[i].g) while (j < out.length && out[j].g === out[i].g) j++;
    if (j - i < 2) { shapes.push(out[i].xml); i = j; continue; }
    const run = out.slice(i, j), x = Math.min(...run.map((o) => o.it.x)), y = Math.min(...run.map((o) => o.it.y));
    const box = { x, y, w: Math.max(...run.map((o) => o.it.x + o.it.w)) - x, h: Math.max(...run.map((o) => o.it.y + o.it.h)) - y };
    const at = `<a:off x="${emu(box.x)}" y="${emu(box.y)}"/><a:ext cx="${clampEmu(box.w)}" cy="${clampEmu(box.h)}"/>`;
    const g = id++;
    shapes.push(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${g}" name="Group ${g}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${at}${at.replace("<a:off", "<a:chOff").replace("<a:ext", "<a:chExt")}</a:xfrm></p:grpSpPr>${run.map((o) => o.xml).join("")}</p:grpSp>`);
    i = j;
  }
  return shapes;
}

function slideXml(s, { font, media, charts, dom = null }) {
  let items = s.items || [];
  if (!s.picture) { const { title, body } = placesOf(items); items = items.map((it) => (it === title ? { ...it, ph: "title" } : it === body ? { ...it, ph: "body" } : it)); }
  const shapes = s.picture ? [picXml({ x: 0, y: 0, w: s.w, h: s.h }, 2, s.picture.rid, null)] : shapesXml(items, { font, media, charts, dom });
  const bg = colorOf(s.bg) ? `<p:bg><p:bgPr>${fill(s.bg)}<a:effectLst/></p:bgPr></p:bg>` : "";
  // a skipped slide is a hidden one, as PowerPoint keeps it: in the file, left out when presenting
  // (a slide whose master's shapes aren't its layout's: PowerPoint's Hide background graphics, and its own written out)
  return `${HEAD}<p:sld ${NS}${s.skip ? ' show="0"' : ""}${s.ownMaster ? ' showMasterSp="0"' : ""}><p:cSld${s.id ? ` name="${x(String(s.id))}"` : ""}>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
    + `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`
    + shapes.join("") + `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${TRANSITION[s.transition] || ""}</p:sld>`;
}

function notesXml(text) {
  const paras = String(text || "").split(/\r?\n/).map((l) => `<a:p>${l ? `<a:r><a:rPr lang="en-US" dirty="0"/><a:t>${x(l)}</a:t></a:r>` : ""}<a:endParaRPr lang="en-US" dirty="0"/></a:p>`).join("");
  return `${HEAD}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`
    + `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>`
    + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="3"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>'}</p:txBody></p:sp>`
    + `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

// ---------- the parts every file has

// colours: the deck's own, by the names its slides call them (viewer/measure.js), as the theme PowerPoint offers.
function themeXml(name, font = "Arial", colours = null) {
  const f = x(font), own = (n, v) => (/^#[0-9a-f]{6}$/i.test(colours?.[n] || "") ? colours[n].slice(1).toUpperCase() : v);
  const c = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${x(name)}"><a:themeElements>`
    + `<a:clrScheme name="OpenRender">${colours?.ink ? c("dk1", own("ink", "000000")) : '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>'}${colours?.paper ? c("lt1", own("paper", "FFFFFF")) : '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'}`
    + c("dk2", own("ink-2", "141A2E")) + c("lt2", own("soft", "EEF1F6")) + c("accent1", own("accent", "3D6DF2")) + c("accent2", own("accent-2", "7B61FF")) + c("accent3", own("accent-3", "4FB3F6")) + c("accent4", own("accent-4", "30A46C"))
    + c("accent5", own("accent-5", "F76B15")) + c("accent6", own("accent-6", "D6409F")) + c("hlink", own("link", own("accent", "3D6DF2"))) + c("folHlink", "7B61FF") + `</a:clrScheme>`
    + `<a:fontScheme name="OpenRender"><a:majorFont><a:latin typeface="${f}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${f}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>`
    + `<a:fmtScheme name="OpenRender"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>`
    + `<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>`
    + `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>`
    + `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>`
    + `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

const CLRMAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

// The places a layout has: a title and a body, where a slide that has its own keeps them (a slide's own
// placeholder is where its words are).
const phShape = (id, ph, name, at = null) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${PH[ph]}</p:nvPr></p:nvSpPr>`
  + `<p:spPr>${at ? xfrm(at) : ""}</p:spPr><p:txBody><a:bodyPr${at ? ' lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"' : ""}>${at ? "<a:noAutofit/>" : ""}</a:bodyPr><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody></p:sp>`;
const placeShapes = (w, h) => (w ? phShape(900001, "title", "Title Placeholder 1", { x: w * 0.05, y: h * 0.05, w: w * 0.9, h: h * 0.14 }) + phShape(900002, "body", "Text Placeholder 2", { x: w * 0.05, y: h * 0.23, w: w * 0.9, h: h * 0.68 })
  : phShape(900001, "title", "Title 1") + phShape(900002, "body", "Text Placeholder 2"));
function masterXml(shapes = "", layouts = 1, size = { w: 1920, h: 1080 }) {
  const lvl = (n, sz) => `<a:lvl${n}pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="${sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n}pPr>`;
  return `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GRP}${placeShapes(size.w, size.h)}${shapes}</p:spTree></p:cSld>${CLRMAP}`
    + `<p:sldLayoutIdLst>${Array.from({ length: layouts }, (_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldLayoutIdLst>`
    + `<p:txStyles><p:titleStyle>${lvl(1, 4400)}</p:titleStyle><p:bodyStyle>${lvl(1, 2800)}</p:bodyStyle><p:otherStyle>${lvl(1, 1800)}</p:otherStyle></p:txStyles></p:sldMaster>`;
}
function layoutXml(shapes = "", { name = "Title and Content", master = true } = {}) {
  return `${HEAD}<p:sldLayout ${NS} type="obj" preserve="1"${master ? "" : ' showMasterSp="0"'}><p:cSld name="${x(name)}"><p:spTree>${GRP}${placeShapes()}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}
function notesMasterXml() {
  return `${HEAD}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GRP}`
    + `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>`
    + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Notes</a:t></a:r></a:p></p:txBody></p:sp>`
    + `</p:spTree></p:cSld>${CLRMAP}<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
}

const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type.startsWith("http") ? r.type : `${REL}/${r.type}`}" Target="${x(r.target)}"${r.outside ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

const guid = (s) => { const h = crypto.createHash("sha256").update(s).digest("hex").toUpperCase(); return `{${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}}`; };
// The deck's sections, which PowerPoint wants every slide to be in: those in none are in one without a name.
function sectionsXml(sections, n) {
  if (!sections.length || !n) return "";
  const runs = [], of = new Map(sections.flatMap((s, i) => s.slides.map((j) => [j, i])));
  for (let j = 0; j < n; j++) { const i = of.get(j) ?? -1; if (runs.at(-1)?.i === i) runs.at(-1).slides.push(j); else runs.push({ i, slides: [j] }); }
  return `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">${runs.map((r, k) => `<p14:section name="${x(sections[r.i]?.name || "")}" id="${guid(`${k}:${sections[r.i]?.name || ""}`)}"><p14:sldIdLst>${r.slides.map((j) => `<p14:sldId id="${256 + j}"/>`).join("")}</p14:sldIdLst></p14:section>`).join("")}</p14:sectionLst></p:ext></p:extLst>`;
}

const EVERYWHERE = new Set(["arial", "georgia", "courier new", "times new roman", "verdana", "tahoma", "trebuchet ms", "system-ui", "sans-serif", "serif", "monospace"]);
// What to say of a file whose words are in their own fonts ([{what, why, boards}], for what came along with an export).
export function fontsToKnow(items) {
  const faces = new Set();
  for (const it of items) for (const p of it.kind === "table" ? it.rows.flatMap((r) => r.cells.flatMap((c) => c.paras)) : it.paras || []) for (const r of p.runs) if (r.font && !EVERYWHERE.has(r.font.toLowerCase())) faces.add(r.font);
  const rare = [...faces];
  return rare.length ? [{ what: `The font${rare.length > 1 ? "s" : ""} ${rare.slice(0, 6).join(", ")}${rare.length > 6 ? " and more" : ""}`, why: "PowerPoint shows them only on a computer that has them; Basic fonts looks the same everywhere", boards: [] }] : [];
}

// slides: [{w, h, bg, items, notes, transition, id?} or {w, h, picture: Buffer, notes}]; an id is what a link to the slide
// names (#slide-<id>). sections: [{name, slides: [their places, from 0]}]. fonts: "current" or "basic".
// fetchImage is not needed here: a picture item carries its bytes as it.data (lib/slides-export.mjs reads them).
// source: the deck's id and when it went out ("<id> <stamp>"), kept in the file's custom properties (PowerPoint keeps them),
// and each slide's id as its name: the file can come back onto that deck (lib/deck-back.mjs).
export const DECK_PROP = "OpenRender deck";
export function pptx({ title = "Presentation", w = 1920, h = 1080, slides = [], sections = [], colours = null, fonts = "current", creator = "OpenRender", when = new Date(), source = null, places = null, template = null } = {}) {
  // template (lib/pptx-template.mjs templateOut, with on: each slide's layout): the file's own masters and layouts in
  // place of ours, each slide on its layout and its title and body that layout's placeholders.
  const T = template && template.on?.length === slides.length && template.on.every(Boolean) ? template : null;
  const font = fonts === "basic" ? (run) => basicFont(run.family || run.font) : (run) => run.font || "Arial";
  const files = [];
  const media = [];          // {name, data}
  const kept = new Map();    // a picture's hash -> its name
  const types = new Set();
  let chartNo = 0;           // charts in the file, each with its workbook
  // A picture in a part: kept once in the file, named in the part's rels (rel), its rId the next one there.
  const mediaIn = (rel, next) => (data) => {
    const ext = imageExt(data);
    if (!ext) return null;
    types.add(ext);
    // The same picture on many slides is kept once.
    const hash = crypto.createHash("sha256").update(data).digest("hex");
    const name = kept.get(hash) || `image${media.length + 1}.${ext}`;
    if (!kept.has(hash)) { kept.set(hash, name); media.push({ name, data }); }
    const rid = next();
    rel.push({ id: rid, type: "image", target: `../media/${name}` });
    return { rid, size: imageSize(data) };
  };

  // A deck's master and layout shapes (it.master, viewer/measure.js: a logo, a band) go out once: the master's in the
  // slide master, a layout's own in a layout of its own. A slide is on the layout with the ones it shows, and keeps
  // only a copy it moved or changed.
  const same = (a, b) => a.kind === b.kind && ["x", "y", "w", "h"].every((k) => Math.abs((a[k] || 0) - (b[k] || 0)) < 1) && JSON.stringify(a.paras || a.src || a.fill || "") === JSON.stringify(b.paras || b.src || b.fill || "");
  const marked = (sl) => (sl.picture || T ? [] : (sl.items || []).filter((it) => it.master));
  const counts = new Map();
  for (const sl of slides) for (const k of new Set(marked(sl).map((it) => it.master).filter((k) => /^master/.test(k)))) counts.set(k, (counts.get(k) || 0) + 1);
  const masterKey = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const masterItems = masterKey ? marked(slides.find((sl) => marked(sl).some((it) => it.master === masterKey))).filter((it) => it.master === masterKey) : [];
  const layouts = [], layoutOf = new Map();       // {shows, keys, items}; combination -> its number
  const placeOf = (sl) => {
    const m = marked(sl), shows = !!masterKey && m.some((it) => it.master === masterKey), keys = [...new Set(m.map((it) => it.master).filter((k) => k !== masterKey))].sort();
    const c = `${shows ? 1 : 0}|${keys.join(",")}`;
    if (!layoutOf.has(c)) { layouts.push({ shows, keys, items: m.filter((it) => keys.includes(it.master)) }); layoutOf.set(c, layouts.length); }
    return layoutOf.get(c);
  };
  const on = slides.map((sl) => (sl.picture ? (masterItems.length ? placeOf({ items: [] }) : 1) : placeOf(sl)));
  if (!layouts.length) layouts.push({ shows: true, keys: [], items: [] });
  const lifted = (sl, n) => [...masterItems, ...layouts[n - 1].items];

  const slideParts = slides.map((s, i) => {
    const n = i + 1;
    const rel = [{ id: "rId1", type: "slideLayout", target: T ? `../slideLayouts/${T.on[i].split("/").pop()}` : `../slideLayouts/slideLayout${on[i]}.xml` }, { id: "rId2", type: "notesSlide", target: `../notesSlides/notesSlide${n}.xml` }];
    const map = new Map();
    let k = 3;
    const addMedia = mediaIn(rel, () => `rId${k++}`);
    // Links: an address outside, or another slide of this file.
    const to = new Map(), linked = (it) => {
      if (!it.href) return it;
      if (!to.has(it.href)) {
        const m = /^#slide-(.+)$/.exec(it.href), j = m ? slides.findIndex((q) => q.id != null && q.id === m[1]) : -1, ok = m ? j >= 0 : /^(https?:|mailto:|tel:)/i.test(it.href), rid = `rId${k}`;
        if (ok) { k++; rel.push(m ? { id: rid, type: "slide", target: `slide${j + 1}.xml` } : { id: rid, type: "hyperlink", target: it.href, outside: true }); }
        to.set(it.href, ok ? { rid, action: m ? "ppaction://hlinksldjump" : "" } : null);
      }
      return { ...it, to: to.get(it.href) };
    };
    const runsIn = (paras) => (paras || []).map((p) => ({ ...p, runs: (p.runs || []).map(linked) }));
    const one = { ...s, w: s.w || w, h: s.h || h };
    // (on the file's own layout its shapes are there already, unless this slide has its own: ownMaster, lib/slides-export.mjs)
    if (!T) delete one.ownMaster;
    if (!s.picture) one.items = (s.items || []).filter((it) => !(it.master && (T ? !one.ownMaster : lifted(s, on[i]).some((q) => same(q, it))))).map((it) => ({ ...linked(it), ...(it.paras ? { paras: runsIn(it.paras) } : {}), ...(it.rows ? { rows: it.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, paras: runsIn(c.paras) })) })) } : {}) }));
    if (s.picture) {
      const m = addMedia(s.picture);
      one.picture = m;
      if (!m) delete one.picture;
    } else for (const it of one.items) if (it.kind === "pic" && it.data) { const m = addMedia(it.data); if (m) map.set(it, m); }
    const charts = new Map();
    if (!s.picture) for (const it of one.items) if (it.kind === "chart" && it.chart && it.w > 0) {
      const c = ++chartNo, part = chartPart(it.chart, { fontPx: it.fontPx, when }), rid = `rId${k++}`;
      rel.push({ id: rid, type: "chart", target: `../charts/chart${c}.xml` });
      files.push({ name: `ppt/charts/chart${c}.xml`, data: part.xml });
      files.push({ name: `ppt/charts/_rels/chart${c}.xml.rels`, data: rels([{ id: "rId1", type: "package", target: `../embeddings/Microsoft_Excel_Worksheet${c}.xlsx` }]) });
      files.push({ name: `ppt/embeddings/Microsoft_Excel_Worksheet${c}.xlsx`, data: part.workbook });
      charts.set(it, rid);
    }
    phNow = (T && T.placesOf(T.on[i])) || PH;
    try { files.push({ name: `ppt/slides/slide${n}.xml`, data: slideXml(one, { font, media: map, charts, dom: places ? (places[n - 1] = {}) : null }) }); } finally { phNow = PH; }
    files.push({ name: `ppt/slides/_rels/slide${n}.xml.rels`, data: rels(rel) });
    files.push({ name: `ppt/notesSlides/notesSlide${n}.xml`, data: notesXml(s.notes) });
    files.push({ name: `ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, data: rels([{ id: "rId1", type: "notesMaster", target: "../notesMasters/notesMaster1.xml" }, { id: "rId2", type: "slide", target: `../slides/slide${n}.xml` }]) });
    return n;
  });
  // the master and its layouts, with their own shapes and pictures
  const part = (items) => {
    const rel = [], map = new Map();
    let k = 100;
    const add = mediaIn(rel, () => `rId${k++}`);
    for (const it of items) if (it.kind === "pic" && it.data) { const m = add(it.data); if (m) map.set(it, m); }
    return { rel, shapes: shapesXml(items.filter((it) => it.kind !== "chart"), { font, media: map }).join("") };
  };
  const mp = part(masterItems);
  if (T) files.push(...T.files);
  else files.push({ name: "ppt/slideMasters/slideMaster1.xml", data: masterXml(mp.shapes, layouts.length, { w, h }) });
  if (!T) files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: rels([...layouts.map((_, j) => ({ id: `rId${j + 1}`, type: "slideLayout", target: `../slideLayouts/slideLayout${j + 1}.xml` })), { id: `rId${layouts.length + 1}`, type: "theme", target: "../theme/theme1.xml" }, ...mp.rel]) });
  if (!T) layouts.forEach((l, j) => {
    const lp = part(l.items);
    files.push({ name: `ppt/slideLayouts/slideLayout${j + 1}.xml`, data: layoutXml(lp.shapes, { name: l.keys.length ? `Layout ${j + 1}` : "Title and Content", master: l.shows || !masterItems.length }) });
    files.push({ name: `ppt/slideLayouts/_rels/slideLayout${j + 1}.xml.rels`, data: rels([{ id: "rId1", type: "slideMaster", target: "../slideMasters/slideMaster1.xml" }, ...lp.rel]) });
  });
  for (const m of media) files.push({ name: `ppt/media/${m.name}`, data: m.data });

  const presRels = [
    ...(T ? T.masters.map((m, j) => ({ id: j ? `rIdM${j + 1}` : "rId1", type: "slideMaster", target: m.name.replace(/^ppt\//, "") })) : [{ id: "rId1", type: "slideMaster", target: "slideMasters/slideMaster1.xml" }]),
    { id: "rId2", type: "notesMaster", target: "notesMasters/notesMaster1.xml" },
    { id: "rId3", type: "theme", target: T?.theme ? T.theme.replace(/^ppt\//, "") : "theme/theme1.xml" },
    { id: "rId4", type: "presProps", target: "presProps.xml" },
    { id: "rId5", type: "viewProps", target: "viewProps.xml" },
    { id: "rId6", type: "tableStyles", target: "tableStyles.xml" },
    ...slideParts.map((n) => ({ id: `rId${10 + n}`, type: "slide", target: `slides/slide${n}.xml` })),
  ];
  const cx = emu(w), cy = emu(h);
  const presentation = `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst>${T ? T.masters.map((m, j) => `<p:sldMasterId id="${/^\d{10}$/.test(m.id) ? m.id : 2147483648}" r:id="${j ? `rIdM${j + 1}` : "rId1"}"/>`).join("") : '<p:sldMasterId id="2147483648" r:id="rId1"/>'}</p:sldMasterIdLst>`
    + `<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>`
    + (slideParts.length ? `<p:sldIdLst>${slideParts.map((n) => `<p:sldId id="${255 + n}" r:id="rId${10 + n}"/>`).join("")}</p:sldIdLst>` : "")
    + `<p:sldSz cx="${cx}" cy="${cy}"${Math.abs(w / h - 4 / 3) < 0.01 ? ' type="screen4x3"' : ""}/><p:notesSz cx="6858000" cy="9144000"/>`
    + `<p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:defaultTextStyle>${sectionsXml(sections, slideParts.length)}</p:presentation>`;
  const firstFont = fonts === "basic" ? "Arial" : (slides.flatMap((s) => s.items || []).find((it) => it.kind === "text")?.paras?.[0]?.runs?.[0]?.font || "Arial");
  const iso = when.toISOString().replace(/\.\d+Z$/, "Z");
  files.unshift(
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + [...types].map((t) => `<Default Extension="${t}" ContentType="image/${t}"/>`).join("")
      + (T ? T.defaults.filter(([e]) => !types.has(e) && !["xml", "rels", "xlsx"].includes(e)).map(([e, ct]) => `<Default Extension="${x(e)}" ContentType="${x(ct)}"/>`).join("") : "")
      + (chartNo ? `<Default Extension="xlsx" ContentType="${CT}.spreadsheetml.sheet"/>` + Array.from({ length: chartNo }, (_, i) => `<Override PartName="/ppt/charts/chart${i + 1}.xml" ContentType="${CT}.drawingml.chart+xml"/>`).join("") : "")
      + `<Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentationml.presentation.main+xml"/>`
      + (T ? T.overrides.map(([n, ct]) => `<Override PartName="${x(n)}" ContentType="${x(ct)}"/>`).join("")
        : `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.presentationml.slideMaster+xml"/>`
        + layouts.map((_, j) => `<Override PartName="/ppt/slideLayouts/slideLayout${j + 1}.xml" ContentType="${CT}.presentationml.slideLayout+xml"/>`).join(""))
      + `<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="${CT}.presentationml.notesMaster+xml"/>`
      + slideParts.map((n) => `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="${CT}.presentationml.slide+xml"/><Override PartName="/ppt/notesSlides/notesSlide${n}.xml" ContentType="${CT}.presentationml.notesSlide+xml"/>`).join("")
      + (T ? "" : `<Override PartName="/ppt/theme/theme1.xml" ContentType="${CT}.theme+xml"/>`) + `<Override PartName="/ppt/theme/theme2.xml" ContentType="${CT}.theme+xml"/>`
      + `<Override PartName="/ppt/presProps.xml" ContentType="${CT}.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="${CT}.presentationml.viewProps+xml"/>`
      + `<Override PartName="/ppt/tableStyles.xml" ContentType="${CT}.presentationml.tableStyles+xml"/>`
      + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="${CT}.extended-properties+xml"/>`
      + (source ? `<Override PartName="/docProps/custom.xml" ContentType="${CT}.custom-properties+xml"/>` : "") + `</Types>` },
    { name: "_rels/.rels", data: rels([
      { id: "rId1", type: "officeDocument", target: "ppt/presentation.xml" },
      { id: "rId2", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", target: "docProps/core.xml" },
      { id: "rId3", type: "extended-properties", target: "docProps/app.xml" },
      ...(source ? [{ id: "rId4", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties", target: "docProps/custom.xml" }] : []),
    ]) },
    ...(source ? [{ name: "docProps/custom.xml", data: `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="${DECK_PROP}"><vt:lpwstr>${x(source)}</vt:lpwstr></property></Properties>` }] : []),
    { name: "docProps/core.xml", data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dc:creator>${x(creator)}</dc:creator><cp:lastModifiedBy>${x(creator)}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>` },
    { name: "docProps/app.xml", data: `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>OpenRender</Application><Slides>${slideParts.length}</Slides><Notes>${slideParts.length}</Notes><PresentationFormat>${Math.abs(w / h - 16 / 9) < 0.01 ? "Widescreen" : Math.abs(w / h - 4 / 3) < 0.01 ? "On-screen Show (4:3)" : "Custom"}</PresentationFormat></Properties>` },
    { name: "ppt/presentation.xml", data: presentation },
    { name: "ppt/_rels/presentation.xml.rels", data: rels(presRels) },
    { name: "ppt/presProps.xml", data: `${HEAD}<p:presentationPr ${NS}/>` },
    { name: "ppt/viewProps.xml", data: `${HEAD}<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>` },
    { name: "ppt/tableStyles.xml", data: `${HEAD}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>` },
    { name: "ppt/notesMasters/notesMaster1.xml", data: notesMasterXml() },
    { name: "ppt/notesMasters/_rels/notesMaster1.xml.rels", data: rels([{ id: "rId1", type: "theme", target: "../theme/theme2.xml" }]) },
    ...(T ? [] : [{ name: "ppt/theme/theme1.xml", data: themeXml("OpenRender", firstFont, colours) }]),
    { name: "ppt/theme/theme2.xml", data: themeXml("Notes", "Arial") },
  );
  return zip(files, when, { deflate: true });
}
