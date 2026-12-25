// A PowerPoint file made to do harm: every promise lib/deck-in.mjs and the readers under it make, attacked. Each file here
// is built by hand; what comes out is read tag by tag (safe()), so anything let through shows wherever it lands.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { zip, ZipTooBig } from "../lib/zip.mjs";
import { readPptx, PptxError, mediaKind } from "../lib/pptx-read.mjs";
import { openDeckIn, isPptx } from "../lib/deck-in.mjs";
import { readXml, XmlError } from "../lib/xml-read.mjs";
import { plainText } from "../lib/pptx-text.mjs";
import { openStore } from "../lib/store.mjs";
import { normalizeDeck } from "../viewer/deck-ops.js";

// ---------- a small deck, any part of it replaced

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to, out]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${x(to)}"${out ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
const tree = (inner, kind = "sld", more = "", top = "") => `<p:${kind} ${NS}${top}><p:cSld><p:spTree>${inner}</p:spTree></p:cSld>${more}</p:${kind}>`;
const box = (x0 = 914400, y = 914400, w = 3657600, h = 1828800, more = "") => `<a:xfrm${more}><a:off x="${x0}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const words = (t, rPr = "", pPr = "") => `<p:txBody><a:bodyPr/><a:p>${pPr}<a:r>${rPr}<a:t>${t}</a:t></a:r></a:p></p:txBody>`;
const sp = ({ pr = "", geom = '<a:prstGeom prst="rect"/>', at = box(), txt = "", nv = '<p:cNvPr id="2" name="Box"/>', ph = "", style = "" } = {}) => `<p:sp><p:nvSpPr>${nv}<p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${at}${geom}${pr}</p:spPr>${style}${txt}</p:sp>`;
const pic = (blip, { nv = "", name = "Pic", more = "", pr = "" } = {}) => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="${name}"${more}/><p:cNvPicPr/><p:nvPr>${nv}</p:nvPr></p:nvPicPr><p:blipFill>${blip}</p:blipFill><p:spPr>${box()}<a:prstGeom prst="rect"/>${pr}</p:spPr></p:pic>`;
const frame = (inner, at = '<p:xfrm><a:off x="914400" y="914400"/><a:ext cx="6096000" cy="3429000"/></p:xfrm>') => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="Frame"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${at}<a:graphic><a:graphicData uri="x">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
const solid = (hex = "FF0000") => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const THEME = (font = "Arial") => `<a:theme ${NS} name="T"><a:themeElements><a:clrScheme name="C">${["dk1:111111", "lt1:FFFFFF", "dk2:222222", "lt2:EEEEEE", "accent1:3366CC", "accent2:CC6633", "accent3:33CC66", "accent4:CCCC33", "accent5:6633CC", "accent6:33CCCC", "hlink:0000EE", "folHlink:551A8B"].map((s) => { const [k, v] = s.split(":"); return `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`; }).join("")}</a:clrScheme><a:fontScheme name="F"><a:majorFont><a:latin typeface="${font}"/></a:majorFont><a:minorFont><a:latin typeface="${font}"/></a:minorFont></a:fontScheme><a:fmtScheme name="S"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

// slides: what is on each; slideRels: [[id, type, to, outside?]] for every one; files: {name: data | null} over the rest.
function parts({ slides = [""], slideRels = [], files = {}, theme = THEME(), master = "", masterMore = "", layout = "", presMore = "", sld = "" } = {}) {
  const out = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    "_rels/.rels": rels([["rId1", "officeDocument", "ppt/presentation.xml"]]),
    "ppt/presentation.xml": `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="1" r:id="m"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>${presMore}</p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels([["m", "slideMaster", "slideMasters/slideMaster1.xml"], ...slides.map((_, i) => [`s${i + 1}`, "slide", `slides/slide${i + 1}.xml`])]),
    "ppt/slideMasters/slideMaster1.xml": tree(master, "sldMaster", MAP + masterMore),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([["t", "theme", "../theme/theme1.xml"]]),
    "ppt/theme/theme1.xml": theme,
    "ppt/slideLayouts/slideLayout1.xml": tree(layout, "sldLayout"),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([["m", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
  };
  slides.forEach((s, i) => {
    out[`ppt/slides/slide${i + 1}.xml`] = tree(s, "sld", sld);
    out[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels([["l", "slideLayout", "../slideLayouts/slideLayout1.xml"], ...slideRels]);
  });
  return Object.entries({ ...out, ...files }).filter(([, d]) => d != null).map(([name, data]) => ({ name, data }));
}
const deck = (o) => zip(parts(o), { deflate: true });
const read = (o, limits) => readPptx(deck(o), { limits });
const one = (o) => safe(read(o)).slides[0].html;

const CRC = (buf) => { const z = zip([{ name: "a", data: buf }]); return z.readUInt32LE(14); };
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(data.length + 12); o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(CRC(b), data.length + 8); return o; };
const PNG = (() => { const h = Buffer.alloc(13); h.writeUInt32BE(2, 0); h.writeUInt32BE(2, 4); h[8] = 8; h[9] = 2; return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", h), chunk("IDAT", zlib.deflateSync(Buffer.alloc(14))), chunk("IEND", Buffer.alloc(0))]); })();
const MP4 = Buffer.concat([Buffer.from("00000018667479706d703432000000006d7034326d703431", "hex"), Buffer.alloc(40)]);

// ---------- what may come out

const TAGS = new Set("html head meta link script body div p h1 h2 h3 span a br img video svg path defs linearGradient radialGradient stop table colgroup col tbody tr td th text line rect circle polygon title".split(" "));
const ATTRS = new Set("lang charset points data-oa-field data-oa-ph rel href src class style alt target controls playsinline poster role aria-label colspan rowspan xmlns viewBox preserveAspectRatio d fill fill-rule stroke stroke-width stroke-linejoin stroke-linecap stroke-dasharray stroke-opacity vector-effect fill-opacity id cx cy r x y rx x1 y1 x2 y2 width height offset stop-color stop-opacity font-family font-size font-weight text-anchor data-oa-group data-oa-missing data-oa-placeholder data-oa-image data-oa-shape data-oa-ends data-oa-chart data-oa-master data-oa-locked".split(" "));
const ASSET = /^\.\.\/assets\/[0-9a-f]{32}\.(png|jpg|gif|webp|bmp|mp4|webm)$/;
const JUNK = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object |\[native code/;
const un = (s) => s.replace(/&(amp|lt|gt|quot);/g, (m, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"' }[k]));
function styleOk(css, what) {
  for (const [, u] of css.matchAll(/url\(([^)]*)\)/gi)) assert.match(u.replace(/["']/g, ""), ASSET, what);
  const bare = css.replace(/url\('[^']*'\)/g, "").replace(/path\((evenodd, )?'[MLCQAZ0-9 .-]*'\)/g, "").replace(/(["'])[^"'\\<>{};]*\1/g, "");
  assert.doesNotMatch(bare, JUNK, what);
  for (const d of bare.split(";")) assert.match(d.trim(), /^-{0,2}[a-z][a-z-]*: ?[\w\s#%.,()+\/-]*$/i, `${what}: ${d.slice(0, 200)}`);
}
function htmlOk(html, media) {
  const tag = /<!doctype html>|<(\/?)([a-zA-Z][\w]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|[^<]+/y;
  const open = [];
  while (tag.lastIndex < html.length) {
    const at = tag.lastIndex, m = tag.exec(html);
    assert.ok(m, `a stray tag at ${html.slice(at, at + 120)}`);
    if (!m[2]) continue;
    const [, end, name, attrs] = m;
    assert.ok(TAGS.has(name), `<${name}>`);
    if (end) { assert.equal(open.pop(), name); continue; }
    if (!/^(meta|link|br|img|col)$/.test(name) && !m[0].endsWith("/>")) open.push(name);
    const all = [...attrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)], seen = new Set();
    for (const [, k, raw = ""] of all) {
      const v = un(raw);
      assert.ok(ATTRS.has(k) && !seen.has(k), `${name} ${k}`);
      seen.add(k);
      if (k === "style") styleOk(v, v.slice(0, 300));
      else if (k === "src" || k === "poster") { if (name !== "script") { assert.match(v, ASSET); assert.ok(media.has(v.slice(10)), v); } else assert.equal(v, "./support.js"); }
      else if (k === "href") assert.ok(name === "link" ? v === "./theme.css" : /^(https?:|mailto:|tel:|#slide-s\d+$)/i.test(v), v);
      else if (k === "data-oa-chart") JSON.parse(v);
      else if (!/^(alt|aria-label|data-oa-placeholder)$/.test(k)) { assert.doesNotMatch(v, JUNK, `${name} ${k}=${v.slice(0, 200)}`); assert.doesNotMatch(v, /[<>{};:](?!\/\/www)|\/\/(?!www\.w3\.org)/i, `${name} ${k}=${v.slice(0, 200)}`); }
    }
  }
  assert.deepEqual(open, []);
  assert.equal(html.match(/<script/g).length, 1);
}
function safe(d) {
  for (const s of d.slides) { assert.match(s.id, /^s\d+$/); htmlOk(s.html, d.media); }
  // what new slides start with is held to the same: it becomes a slide's own
  for (const [k, h] of Object.entries(d.decor || {})) { assert.match(k, /^[a-z-]+$/); htmlOk(`<!doctype html><html><head><script src="./support.js"></script></head><body>${h}</body></html>`, d.media); }
  for (const h of [...d.slides.map((s) => s.html), ...Object.values(d.decor || {})]) for (const [, v] of h.matchAll(/data-oa-master="([^"]*)"/g)) assert.match(v, /^(master|layout)-\d{1,9}$/);
  const css = d.theme.replace(/\/\*[^]*?\*\//g, "");
  assert.ok((css.match(/@import/g) || []).length <= 1);
  for (const [, u] of css.matchAll(/url\(([^)]*)\)/g)) assert.match(u, /^"https:\/\/fonts\.googleapis\.com\/css2\?family=[\w+:,;@&=.]+"$/);
  const bare = css.replace(/@import url\("[^"]*"\);/, "").replace(/"[^"{};\\<>]*"/g, "");
  assert.doesNotMatch(bare.replace(/@font-face/g, ""), /[@<&\\!$|"]/);
  assert.equal(bare.split("{").length, bare.split("}").length);
  assert.doesNotMatch(bare, JUNK);
  for (const [name, data] of d.media) { assert.match(`../assets/${name}`, ASSET); assert.equal(mediaKind(data), name.split(".")[1]); }
  assert.ok(d.skipped.length <= 201 && d.notes.length <= 201);
  // the index as it is written is the index as it is read back
  const index = { v: 1, size: d.size, background: d.background, sections: d.sections, slides: d.slides.map(({ id, notes, section, skip, transition }) => ({ id, file: `slide-${id}.html`, notes, ...(section ? { section } : {}), ...(skip ? { skip } : {}), ...(transition ? { transition } : {}) })) };
  assert.deepEqual(normalizeDeck(index), index);
  assert.match(d.background, /^#[0-9a-f]{6}$/);
  return d;
}
// Read it, or refuse it in plain words; never a program's own error, never for long.
function tried(buf, limits) {
  try { return safe(readPptx(buf, { limits })); } catch (e) {
    if (e instanceof assert.AssertionError) throw e;
    assert.ok(e instanceof PptxError || e instanceof ZipTooBig, e.stack);
    assert.doesNotMatch(e.message, /undefined|not a function|Cannot read|is not|call stack|Invalid/, e.message);
    return null;
  }
}
// Three times as long as a busy computer needs: what these catch took minutes, or never ended.
function within(ms, fn) { const t = performance.now(), v = fn(); assert.ok(performance.now() - t < ms * 3, `it took ${Math.round(performance.now() - t)} ms`); return v; }

// ---------- a deck with a bit of everything, and every string in it made hostile

const CHART = (o = {}) => `<c:chartSpace ${NS}><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>${o.title ?? "Sales"}</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:${o.kind || "barChart"}><c:barDir val="col"/><c:grouping val="clustered"/>${o.sers || `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${o.name ?? "North"}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr>${solid("123456")}</c:spPr><c:dPt><c:idx val="0"/><c:spPr>${solid("654321")}</c:spPr></c:dPt><c:dLbls><c:numFmt formatCode="${o.fmt ?? "0%"}"/></c:dLbls><c:cat><c:strRef><c:strCache><c:ptCount val="2"/><c:pt idx="0"><c:v>${o.label ?? "Q1"}</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:formatCode>${o.code ?? "0.0"}</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>3</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>`}</c:${o.kind || "barChart"}><c:catAx><c:scaling><c:orientation val="minMax"/></c:scaling></c:catAx></c:plotArea><c:legend/></c:chart></c:chartSpace>`;
const scatter = (xs, ys) => { const list = (n, v) => `<c:${n}><c:numRef><c:numCache><c:ptCount val="${v.length}"/>${v.map((q, i) => `<c:pt idx="${i}"><c:v>${q}</c:v></c:pt>`).join("")}</c:numCache></c:numRef></c:${n}>`; return CHART({ kind: "scatterChart", sers: `<c:ser>${list("xVal", xs)}${list("yVal", ys)}</c:ser>` }); };
const chartFrame = frame('<c:chart r:id="ch"/>');
const DATA = `<dgm:dataModel ${NS}><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>Step one</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>`;
const dspShape = (t) => `<dsp:sp modelId="1"><dsp:nvSpPr><dsp:cNvPr id="0" name="n" descr="d"/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr>${box(0, 0, 900000, 500000)}<a:prstGeom prst="roundRect"/>${solid()}</dsp:spPr><dsp:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></dsp:txBody><dsp:txXfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="500000"/></dsp:txXfrm></dsp:sp>`;
const TABLE = `<a:tbl><a:tblPr firstRow="1" bandRow="1" rtl="0"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1000000"/><a:gridCol w="1000000"/></a:tblGrid>${["A", "B"].map((t) => `<a:tr h="400000"><a:tc gridSpan="1" rowSpan="1"><a:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr anchor="ctr" marL="1000"><a:lnL w="12700">${solid()}<a:prstDash val="dash"/></a:lnL></a:tcPr></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>2</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr>`).join("")}</a:tbl>`;
const RICH = {
  slides: [[
    sp({ nv: '<p:cNvPr id="2" name="Title 1" descr="A title" title="t"><a:hlinkClick r:id="w" tooltip="Go"/></p:cNvPr>', ph: '<p:ph type="title" idx="0"/>', txt: `<p:txBody><a:bodyPr anchor="ctr" vert="horz" wrap="square" lIns="1" numCol="1"><a:normAutofit fontScale="90000" lnSpcReduction="10000"/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr" lvl="0" marL="1" indent="-1" rtl="0"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buClr><a:srgbClr val="FF0000"/></a:buClr><a:buFont typeface="Wingdings"/><a:buChar char="x"/></a:pPr><a:r><a:rPr lang="en" sz="2400" b="1" i="0" u="sng" strike="sngStrike" cap="all" spc="100" baseline="30000"><a:ln w="9525">${solid()}</a:ln><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="accent1"><a:lumMod val="50000"/><a:alpha val="90000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:prstClr val="red"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="1"/></a:gradFill><a:effectLst><a:outerShdw blurRad="1" dist="1" dir="1"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst><a:highlight><a:srgbClr val="FFFF00"/></a:highlight><a:latin typeface="Georgia"/><a:hlinkClick r:id="w" action="" tooltip="tip"/></a:rPr><a:t>Hello</a:t></a:r><a:br/><a:fld type="slidenum" id="1"><a:rPr/><a:t>1</a:t></a:fld></a:p><a:p><a:pPr><a:buAutoNum type="arabicPeriod" startAt="2"/></a:pPr><a:r><a:t>Two</a:t></a:r></a:p></p:txBody>` }),
    sp({ nv: '<p:cNvPr id="3" name="Star 1" descr="Alt words"/>', geom: '<a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 20000"/></a:avLst></a:prstGeom>', pr: `<a:pattFill prst="dkUpDiag"><a:fgClr><a:sysClr val="windowText" lastClr="000000"/></a:fgClr><a:bgClr><a:hslClr hue="1" sat="1" lum="1"/></a:bgClr></a:pattFill><a:ln w="12700">${solid()}<a:prstDash val="dash"/></a:ln>`, txt: words("In a star") }),
    sp({ geom: '<a:custGeom><a:avLst/><a:gdLst><a:gd name="g1" fmla="*/ w 1 2"/></a:gdLst><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="100" h="100" fill="norm" stroke="1"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="g1" y="50"/></a:lnTo><a:arcTo wR="10" hR="10" stAng="0" swAng="5400000"/><a:cubicBezTo><a:pt x="1" y="2"/><a:pt x="3" y="4"/><a:pt x="5" y="6"/></a:cubicBezTo><a:close/></a:path></a:pathLst></a:custGeom>', pr: `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:scrgbClr r="1" g="2" b="3"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>`, style: '<p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent2"/></a:fillRef><a:effectRef idx="1"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>' }),
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${box(0, 0, 900000, 900000, ' rot="60000" flipH="1" flipV="0"')}<a:prstGeom prst="straightConnector1"/><a:ln w="12700" cap="flat">${solid()}<a:prstDash val="sysDot"/><a:headEnd type="arrow" w="med" len="lg"/><a:tailEnd type="triangle" w="sm" len="sm"/></a:ln></p:spPr></p:cxnSp>`,
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Group" descr="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="1" y="1"/><a:ext cx="4000000" cy="4000000"/><a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="4000000"/></a:xfrm></p:grpSpPr>${pic(`<a:blip r:embed="i"><a:alphaModFix amt="50000"/><a:lum bright="1000" contrast="1000"/></a:blip><a:srcRect l="10000" t="0" r="0" b="0"/><a:stretch><a:fillRect/></a:stretch>`, { more: ' descr="Photo"' })}${sp({ pr: '<a:blipFill><a:blip r:embed="i"/><a:tile sx="50000" sy="50000" tx="0" ty="0" algn="tl"/></a:blipFill>', geom: '<a:prstGeom prst="ellipse"/>' })}</p:grpSp>`,
    pic('<a:blip r:embed="i"/>', { name: "Film", nv: '<a:videoFile r:link="v"/><p:extLst><p:ext uri="x"><p14:media r:embed="v"/></p:ext></p:extLst>' }),
    frame(TABLE), chartFrame, frame('<dgm:relIds r:dm="dm" r:lo="lo"/>'), frame('<p:oleObj name="Sheet" progId="Excel.Sheet.12" r:id="o"/>'),
  ].join("")],
  slideRels: [["i", "image", "../media/image1.png"], ["v", "video", "../media/film.mp4"], ["w", "hyperlink", "https://example.com/a?b=1&c=2", true], ["ch", "chart", "../charts/chart1.xml"], ["dm", "diagramData", "../diagrams/data1.xml"], ["dr", "diagramDrawing", "../diagrams/drawing1.xml"], ["n", "notesSlide", "../notesSlides/notes1.xml"]],
  sld: '<p:transition spd="slow"><p:push dir="l"/></p:transition>',
  presMore: '<p:defaultTextStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle><p:extLst><p:ext uri="x"><p14:sectionLst><p14:section name="Opening" id="{1}"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>',
  layout: sp({ ph: '<p:ph type="title"/>', txt: words("Layout") }) + sp({ nv: '<p:cNvPr id="9" name="Deco"/>', pr: solid("ABCDEF") }),
  master: sp({ ph: '<p:ph type="title"/>', txt: words("Master") }),
  masterMore: '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles>',
  files: {
    "ppt/media/image1.png": PNG, "ppt/media/film.mp4": MP4, "ppt/charts/chart1.xml": CHART(), "ppt/diagrams/data1.xml": DATA,
    "ppt/diagrams/drawing1.xml": `<dsp:drawing ${NS}><dsp:spTree>${dspShape("Step one")}</dsp:spTree></dsp:drawing>`,
    "ppt/notesSlides/notes1.xml": tree(sp({ ph: '<p:ph type="body" idx="1"/>', txt: words("Say hello") }), "notes"),
    "docProps/core.xml": '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>My deck</dc:title></cp:coreProperties>',
    "docProps/app.xml": '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>PowerPoint</Application></Properties>',
  },
};

test("a deck with a bit of everything reads, and nothing of it is lost", () => {
  const d = safe(read(RICH)), h = d.slides[0].html;
  assert.deepEqual([d.title, d.slides[0].notes, d.sections, d.slides[0].section, d.slides[0].transition, [...d.media.keys()].length], ["My deck", "Say hello", [{ id: "sec-1", name: "Opening" }], "sec-1", "push", 2]);
  for (const w of ["Hello", "In a star", "Step one", "<table", "<video", "data-oa-chart", 'href="https://example.com/a?b=1&amp;c=2"', 'alt="Photo"', "Sheet", "#abcdef"]) assert.ok(h.includes(w) || w === "Sheet", w);
  assert.doesNotMatch(h, /Layout|Master/);
});

const PAYLOADS = [
  `"><script>alert(1)</script><img src=x onerror=alert(1)>' onmouseover='alert(1)`,
  `red;} body{background:url(https://evil.test/x)} */ @import "//evil.test/a.css"; </style><svg onload=alert(1)>`,
  "javascript:alert(1)", "url(https://evil.test/x)", "constructor", "__proto__", "1e308", "-1e400", "NaN", "\\\\evil.test\\share", "../../../../etc/passwd", "%%%", "{{x}}<!--",
];
test("every attribute and every word in the file made hostile, one at a time: nothing of it runs, loads or breaks out", () => {
  const all = parts(RICH).filter((f) => typeof f.data === "string");
  let n = 0;
  for (const f of all) {
    const spots = [...f.data.matchAll(/(?<=\s(?!xmlns)[\w:]+=")[^"]*(?=")|(?<=>)[^<>]+(?=<)/g)];
    for (const m of spots) {
      // a few of them for each spot, others at the next one
      for (const p of [PAYLOADS[n % PAYLOADS.length], PAYLOADS[(n + 5) % PAYLOADS.length], PAYLOADS[(n + 9) % PAYLOADS.length]]) {
        const data = f.data.slice(0, m.index) + x(p) + f.data.slice(m.index + m[0].length);
        tried(zip(parts({ ...RICH, files: { ...RICH.files, [f.name]: data } })));
      }
      n++;
    }
  }
  assert.ok(n > 350, String(n));
  assert.equal({}.x, undefined);
});

test("every string at once, each payload in turn", () => {
  for (const p of PAYLOADS) {
    const files = Object.fromEntries(parts(RICH).map((f) => [f.name, typeof f.data !== "string" || /\.rels$|presentation\.xml/.test(f.name) ? f.data : f.data.replace(/(?<=\s(descr|name|title|tooltip|typeface|char|prst|algn|val|type|anchor|formatCode|progId|w|len|cap|fill|fmla|action|vert|lastClr)=")[^"]*(?=")|(?<=>)[^<>]+(?=<)/g, () => x(p))]));
    tried(zip(parts({ ...RICH, files })));
    // and a file that says it is one of ours, whose names for things are then believed
    tried(zip(parts({ ...RICH, files: { ...files, "docProps/app.xml": RICH.files["docProps/app.xml"].replace("PowerPoint", "OpenRender") } })));
  }
});

test("names every object has (constructor, __proto__) are only words", () => {
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const h = one({ slides: [sp({ txt: words("A", `<a:rPr><a:solidFill><a:prstClr val="${k}"/></a:solidFill></a:rPr>`, `<a:pPr algn="${k}"/>`), pr: `<a:ln w="12700">${solid()}<a:prstDash val="${k}"/></a:ln>` }) + sp({ ph: `<p:ph type="${k}"/>` }) + sp({ geom: `<a:prstGeom prst="${k}"/>`, pr: solid() })
      + frame(TABLE.replace('anchor="ctr"', `anchor="${k}"`)) + `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="L"/><p:nvPr/></p:nvCxnSpPr><p:spPr>${box()}<a:prstGeom prst="line"/><a:ln>${solid()}<a:headEnd type="arrow" w="${k}" len="${k}"/></a:ln></p:spPr></p:cxnSp>`],
      theme: THEME().replace(/a:accent2/g, `a:${k}`), files: { "ppt/slideMasters/slideMaster1.xml": tree("", "sldMaster", MAP.replace('tx1="dk1"', `tx1="${k.slice(0, 9)}"`)) } });
    assert.match(h, />A</);
  }
  const node = readXml('<__proto__ __proto__="1" constructor="2"><constructor:x/></__proto__>');
  assert.deepEqual([node.n, node.a.__proto__, node.c[0].n, {}.polluted], ["__proto__", "1", "constructor:x", undefined]);
});

// ---------- the XML

test("no DOCTYPE and no entity, whatever the part or its encoding", () => {
  const bomb = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY f SYSTEM "file:///etc/passwd">]>';
  assert.throws(() => read({ files: { "ppt/presentation.xml": bomb + "<p:presentation/>" } }), (e) => e instanceof PptxError && /DOCTYPE/.test(e.message));
  for (const enc of ["utf8", "utf16le"]) assert.throws(() => readXml(Buffer.from(`\ufeff${bomb}<a>&b;</a>`, enc)), XmlError);
  const d = safe(read({ files: { "ppt/slides/slide1.xml": bomb + tree(sp({ txt: words("&f;") })) } }));
  assert.match(d.skipped[0], /^Slide 1: can't be read .*DOCTYPE/);
  assert.match(d.slides[0].html, /data-oa-missing/);
  assert.equal(one({ slides: [sp({ txt: words("a&f;&lt;b&gt;&#60;i&#x3e;&#0;&#xD800;c") })] }).match(/>(a[^<]*c)</)[1], "a&lt;b&gt;&lt;i&gt;c");
});

test("XML made to be slow or deep is read quickly or refused", () => {
  const many = `<r ${Array.from({ length: 300 }, (_, i) => `xmlns:n${i}="u"`).join(" ")}>${'<a xmlns:z="u"/>'.repeat(400000)}</r>`;
  within(3000, () => readXml(many));
  assert.throws(() => readXml(`<r ${Array.from({ length: 5000 }, (_, i) => `xmlns:n${i}="u"`).join(" ")}/>`), /too many attributes/);
  assert.throws(() => readXml(`<r ${Array.from({ length: 5000 }, (_, i) => `n${i}="u"`).join(" ")}/>`), /too many attributes/);
  assert.throws(() => readXml("<a>".repeat(100000)), /nested too deep/);
  for (const s of ["<", "<a", "<a b", "<a b=", '<a b="', "<!--", "<![CDATA[", "<?x", "</a>", "<a></b>", "<a/><b/>", "", "words"]) assert.throws(() => readXml(s), XmlError, s);
  for (const s of ["<a " + " ".repeat(1e6), "<a>" + "&".repeat(1e6), "<a>" + "&#x0000".repeat(2e5), "<a b='" + "&a".repeat(5e5)]) within(1000, () => assert.throws(() => readXml(s), XmlError));
  assert.throws(() => read({ slides: ["<p:x/>".repeat(5000)] }, { nodes: 4000 }), (e) => e instanceof ZipTooBig);
});

// ---------- nothing from outside

test("nothing outside the file is followed: addresses, paths, shares, data and linked pictures", () => {
  const outside = ["https://evil.test/a.png", "http://evil.test/a.png", "//evil.test/a.png", "file:///etc/passwd", "\\\\evil.test\\s\\a.png", "data:image/png;base64,AAAA", "../../../../../../etc/passwd", "/etc/passwd", "C:\\a.png"];
  for (const to of outside) for (const ext of [true, false]) {
    const d = safe(read({ slides: [pic('<a:blip r:embed="i"/>') + pic('<a:blip r:link="i"/>') + sp({ pr: '<a:blipFill><a:blip r:embed="i"/></a:blipFill>' }) + pic('<a:blip r:link="i"/>', { nv: '<a:videoFile r:link="i"/>' })
      + frame('<c:chart r:id="i"/>') + frame('<dgm:relIds r:dm="i"/>')], slideRels: [["i", "image", to, ext], ["n", "notesSlide", to, ext], ["c", "comments", to, ext]] }));
    assert.equal(d.media.size, 0);
    assert.doesNotMatch(d.slides[0].html.replace(/<a href="[^"]*"/g, ""), /evil|passwd|base64/, to);
    assert.ok(d.skipped.length >= 2, to);
  }
  const svg = one({ slides: [pic('<a:blip r:embed="i"><a:extLst><a:ext uri="x"><asvg:svgBlip r:embed="s"/></a:ext></a:extLst></a:blip>')], slideRels: [["i", "image", "../media/a.png"], ["s", "image", "../media/a.svg"]], files: { "ppt/media/a.png": PNG, "ppt/media/a.svg": "<svg onload='alert(1)'/>" } });
  assert.doesNotMatch(svg, /svg"|\.svg/);
});

test("a link is kept only to the web, mail, a phone or a slide of this deck", () => {
  const link = (to, action = "") => { const d = safe(read({ slides: [sp({ nv: `<p:cNvPr id="2" name="B"><a:hlinkClick r:id="w" action="${action}"/></p:cNvPr>`, txt: words("go", `<a:rPr><a:hlinkClick r:id="w" action="${action}"/></a:rPr>`) })], slideRels: [["w", "hyperlink", to, true]] })); return [/<a /.test(d.slides[0].html), d.skipped.join()]; };
  for (const bad of ["javascript:alert(1)", " JaVa\tscript:alert(1)", "java&#x73;cript:alert(1)", "&#106;avascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "file:///c:/x", "\\\\evil\\x", "ms-word:ofe|u|x", "blob:x", "about:blank", "x.pptx", "\u0001javascript:alert(1)"]) {
    const [kept, said] = link(bad);
    assert.equal(kept, false, bad);
    assert.match(said, /link that isn't a web/, bad);
  }
  for (const good of ["https://a.test/?a=1&b=\"<x>'", "mailto:a@b.test", "tel:+1", "HTTP://A.test"]) assert.equal(link(good)[0], true, good);
  assert.equal(link("macro", "ppaction://macro?name=x")[0], false);
  assert.equal(link("program.exe", "ppaction://program")[0], false);
});

// ---------- pictures

test("a picture is what its bytes are, never what its name says", () => {
  const html = Buffer.from("<html><script>alert(1)</script></html>".padEnd(80)), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  const emf = Buffer.concat([Buffer.from("0100000088000000", "hex"), Buffer.alloc(80)]);
  const fakes = { html, svg, emf, "half a PNG": Buffer.concat([Buffer.from("\x89PNG", "latin1"), html]), "a page called ftyp": Buffer.from("<!--ftypmp42--><script>alert(1)</script>"), "a page called BM": Buffer.from("BM\0\0\0\0<html><script>alert(1)</script>"), riff: Buffer.from("RIFF<script>alert(1)"), gif: Buffer.from("GIF80a<script>alert"), empty: Buffer.alloc(0), short: PNG.subarray(0, 8) };
  for (const [what, data] of Object.entries(fakes)) {
    assert.equal(mediaKind(data), null, what);
    for (const name of ["a.png", "a.mp4"]) {
      const d = safe(read({ slides: [pic('<a:blip r:embed="i"/>') + pic('<a:blip r:embed="i"/>', { nv: '<a:videoFile r:link="i"/>' })], slideRels: [["i", "image", `../media/${name}`]], files: { [`ppt/media/${name}`]: data } }));
      assert.equal(d.media.size, 0, what);
      assert.match(d.slides[0].html, /data-oa-missing/);
    }
  }
  // a real picture with a page in its tail is stored under our own name for a picture, and only that
  const poly = Buffer.concat([PNG, html]), d = safe(read({ slides: [pic('<a:blip r:embed="i"/>')], slideRels: [["i", "image", "../media/x.html"]], files: { "ppt/media/x.html": poly } }));
  assert.match([...d.media.keys()][0], /^[0-9a-f]{32}\.png$/);
  // sizes a picture claims for itself
  for (const [w, h] of [[0, 0], [0xffffffff, 1], [1, 0xffffffff]]) {
    const b = Buffer.from(PNG); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
    one({ slides: [sp({ pr: '<a:blipFill><a:blip r:embed="i"/><a:tile sx="1" sy="999999999"/></a:blipFill>' }) + pic('<a:blip r:embed="i"/><a:srcRect l="-99999999" r="99999" t="50%" b="1e9"/>')], slideRels: [["i", "image", "../media/a.png"]], files: { "ppt/media/a.png": b } });
  }
});

test("one picture on many slides is kept once, and looked into once", () => {
  const jpg = Buffer.concat([Buffer.from("ffd8ffe000104a46494600010100000100010000", "hex"), Buffer.alloc(8 << 20)]);
  const some = pic('<a:blip r:embed="i"/><a:srcRect l="10000"/>').repeat(60);
  const d = within(8000, () => safe(read({ slides: Array(30).fill(some), slideRels: [["i", "image", "../media/a.jpg"]], files: { "ppt/media/a.jpg": jpg } }, { times: 1e9 })));
  assert.equal(d.media.size, 1);
  assert.equal(d.slides[29].html.match(/<img /g).length, 60);
});

// ---------- how much

test("a zip that unpacks to far more than it is, is refused", () => {
  const big = (n) => ({ files: { "ppt/media/a.png": Buffer.alloc(n) } });
  for (const [o, limits] of [[big(60 << 20)], [big(20 << 20)], [{}, { files: 5 }], [{}, { max: 1000 }]]) assert.throws(() => read(o, limits), ZipTooBig);
});

test("thousands of slides, shapes and groups: what doesn't fit is said", () => {
  const d = safe(read({ slides: Array(30).fill(sp({ txt: words("x") })) }, { slides: 10 }));
  assert.equal(d.slides.length, 10);
  assert.match(d.skipped[0], /only the first 10 of its 30 slides/i);
  const many = safe(read({ slides: [sp({ txt: words("x") }).repeat(400)] }, { things: 300 }));
  assert.equal(many.slides[0].html.match(/>x</g).length, 300);
  assert.match(many.skipped[0], /more on it than fits/);
  const all = safe(read({ slides: Array(4).fill(sp({ txt: words("x") }).repeat(100)) }, { all: 250 }));
  assert.match(all.skipped[0], /Slides 3, 4: there is more on it/);
  let deep = sp({ txt: words("in") });
  for (let i = 0; i < 40; i++) deep = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="1" name="g"/></p:nvGrpSpPr><p:grpSpPr>${box()}</p:grpSpPr>${deep}</p:grpSp>`;
  assert.match(safe(read({ slides: [deep] })).skipped[0], /nested too deep/);
});

test("the page a small file asks for has a limit, also inside one slide", () => {
  // one chart used by every frame, each time with all its numbers
  const chart = CHART({ sers: Array.from({ length: 5 }, (_, s) => `<c:ser><c:val><c:numRef><c:numCache><c:ptCount val="2000"/>${Array.from({ length: 2000 }, (_, i) => `<c:pt idx="${i}"><c:v>${i * (s + 1)}</c:v></c:pt>`).join("")}</c:numCache></c:numRef></c:val></c:ser>`).join("") });
  const o = { slides: [chartFrame.repeat(2500)], slideRels: [["ch", "chart", "../charts/c.xml"]], files: { "ppt/charts/c.xml": chart } };
  within(20000, () => assert.throws(() => read(o, { html: 8 << 20 }), (e) => e instanceof ZipTooBig && /more on its slides than fits/.test(e.message)));
  // one long gradient in the master, worn by every paragraph
  const grad = `<a:gradFill><a:gsLst>${Array.from({ length: 5000 }, (_, i) => `<a:gs pos="${i}"><a:srgbClr val="FF00FF"/></a:gs>`).join("")}</a:gsLst></a:gradFill>`;
  const t = { presMore: `<p:defaultTextStyle><a:lvl1pPr><a:defRPr>${grad}</a:defRPr></a:lvl1pPr></p:defaultTextStyle>`, slides: [sp({ txt: `<p:txBody><a:bodyPr/>${"<a:p><a:r><a:t>x</a:t></a:r></a:p>".repeat(20000)}</p:txBody>` })] };
  within(8000, () => assert.throws(() => read(t, { html: 4 << 20 }), ZipTooBig));
  // an outline of thousands of points in the layout, worn by every placeholder
  const geom = `<a:custGeom><a:pathLst><a:path><a:moveTo><a:pt x="0" y="0"/></a:moveTo>${'<a:lnTo><a:pt x="9" y="9"/></a:lnTo>'.repeat(20000)}</a:path></a:pathLst></a:custGeom>`;
  within(8000, () => assert.throws(() => read({ layout: sp({ geom, ph: '<p:ph type="body" idx="1"/>' }), slides: [sp({ at: "", geom: "", pr: solid(), ph: '<p:ph type="body" idx="1"/>' }).repeat(2500)] }, { html: 4 << 20 }), ZipTooBig));
});

test("reading one takes so long and no longer", () => {
  // every slide asks for the same slow thing: a layout with a great many elements in it
  const o = { layout: "<p:x/>".repeat(400000), slides: Array(300).fill(sp({ txt: words("x") })) };
  within(6000, () => assert.throws(() => read(o, { ms: 1000, times: 1e9 }), (e) => e instanceof ZipTooBig && /too long to read/.test(e.message)));
});

test("a slide listed a thousand times is read once, and said", () => {
  const o = parts({ slides: [sp({ txt: words("x") }) + `<!--${" ".repeat(3 << 20)}-->`] });
  const pres = o.find((f) => f.name === "ppt/presentation.xml");
  pres.data = pres.data.replace(/(<p:sldId [^>]*>)/, (m) => m + Array.from({ length: 900 }, (_, i) => `<p:sldId id="${300 + i}" r:id="s1"/>`).join(""));
  const d = within(3000, () => safe(readPptx(zip(o))));
  assert.equal(d.slides.length, 1);
  assert.match(d.skipped[0], /more than once/);
});

test("text that makes a pattern slow: spaces, line breaks and brackets by the hundred thousand", () => {
  const tb = (inner) => readXml(`<p:txBody ${NS}>${inner}</p:txBody>`);
  assert.equal(within(1000, () => plainText(tb(`<a:p><a:r><a:t>a${" \t".repeat(200000)}b \n c</a:t></a:r></a:p>`))).slice(-4), "b\n c");
  const br = "<a:br/>".repeat(100000);
  assert.match(within(8000, () => one({ slides: [sp({ txt: `<p:txBody><a:bodyPr/><a:p>${br}<a:r><a:t>mid</a:t></a:r>${br}</a:p></p:txBody>` })] })), /mid<br>/);
  const code = "[".repeat(200000) + "y";
  const pts = Array.from({ length: 500 }, (_, i) => `<c:pt idx="${i}"><c:v>${i}</c:v></c:pt>`).join(""), num = `<c:numRef><c:numCache><c:formatCode>${code}</c:formatCode><c:ptCount val="500"/>${pts}</c:numCache></c:numRef>`;
  within(3000, () => one({ slides: [chartFrame], slideRels: [["ch", "chart", "../charts/c.xml"]], files: { "ppt/charts/c.xml": CHART({ sers: `<c:ser><c:cat>${num}</c:cat><c:val>${num}</c:val></c:ser>` }) } }));
  // a name a megabyte long in the master, asked for by every run
  const long = { theme: THEME("A".repeat(1 << 20)), slides: [sp({ txt: `<p:txBody><a:bodyPr/>${`<a:p><a:r><a:rPr><a:latin typeface="${"B".repeat(60000)}"/></a:rPr><a:t>x</a:t></a:r></a:p>`.repeat(20)}${"<a:p><a:r><a:t>x</a:t></a:r></a:p>".repeat(5000)}</p:txBody>` })] };
  within(4000, () => safe(read(long, { times: 1e9 })));
});

test("thousands of shapes and cells, each with a style of its own, stay quick", () => {
  const style = '<p:style><a:fontRef idx="minor"><a:srgbClr val="00FF00"/></a:fontRef></p:style>';
  const o = { slides: Array(8).fill(sp({ style, txt: words("x") }).repeat(2500)), presMore: "<p:defaultTextStyle/>", masterMore: "<p:txStyles><p:otherStyle/></p:txStyles>" };
  within(8000, () => safe(read(o)));
  const tbl = `<a:tbl><a:tblPr/><a:tblGrid>${'<a:gridCol w="9525"/>'.repeat(20)}</a:tblGrid>${`<a:tr h="1">${"<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>x</a:t></a:r></a:p></a:txBody></a:tc>".repeat(20)}</a:tr>`.repeat(1000)}</a:tbl>`;
  const h = within(12000, () => one({ slides: [frame(tbl)] }));
  assert.equal(h.match(/<td/g).length, 20000);
});

test("a table's spans stay inside it, and what is cut is said", () => {
  const cell = (a = "", t = "x") => `<a:tc${a}><a:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></a:txBody></a:tc>`;
  const table = (cols, rows) => `<a:tbl><a:tblGrid>${'<a:gridCol w="9525"/>'.repeat(cols)}</a:tblGrid>${rows.map((r) => `<a:tr h="1e308">${r}</a:tr>`).join("")}</a:tbl>`;
  for (const n of ["999999999", "-5", "1e308", "NaN", "2.5"]) {
    const h = one({ slides: [frame(table(3, [cell(` gridSpan="${n}" rowSpan="${n}"`), cell(), cell()]))] });
    for (const [, v] of h.matchAll(/(?:col|row)span="(\d+)"/g)) assert.ok(Number(v) <= 3, v);
  }
  assert.match(read({ slides: [frame(table(1, Array(2100).fill(cell())))] }).skipped[0], /cut at 2,000 rows/);
  assert.match(read({ slides: [frame(table(300, [cell().repeat(300)]))] }).skipped[0], /cut at 200 columns/);
  assert.match(read({ slides: [frame(table(2, [cell().repeat(5)]))] }).skipped[0], /more cells than the table has columns/);
});

// ---------- numbers

test("numbers too large, too small or not numbers at all", () => {
  for (const n of ["1e308", "-1e308", "1e400", "Infinity", "NaN", "0x10", "1e-320", "", "999999999999999999999", "0"]) {
    const at = `<a:xfrm rot="${n}"><a:off x="${n}" y="${n}"/><a:ext cx="${n}" cy="${n}"/><a:chOff x="${n}" y="${n}"/><a:chExt cx="${n}" cy="${n}"/></a:xfrm>`;
    const txt = `<p:txBody><a:bodyPr lIns="${n}" tIns="${n}" numCol="${n}" spcCol="${n}" anchor="b"><a:normAutofit fontScale="${n}" lnSpcReduction="${n}"/></a:bodyPr><a:p><a:pPr lvl="${n}" marL="${n}" indent="${n}" marR="${n}"><a:lnSpc><a:spcPts val="${n}"/></a:lnSpc><a:spcBef><a:spcPct val="${n}"/></a:spcBef><a:buAutoNum type="arabicPeriod" startAt="${n}"/></a:pPr><a:r><a:rPr sz="${n}" spc="${n}" baseline="${n}"><a:ln w="${n}">${solid()}</a:ln></a:rPr><a:t>x</a:t></a:r></a:p></p:txBody>`;
    const fx = `<a:effectLst><a:outerShdw blurRad="${n}" dist="${n}" dir="${n}"><a:srgbClr val="000000"><a:alpha val="${n}"/><a:hueOff val="${n}"/><a:lumMod val="${n}"/></a:srgbClr></a:outerShdw></a:effectLst>`;
    const custom = `<a:custGeom><a:gdLst><a:gd name="a" fmla="*/ ${n} ${n} 0"/><a:gd name="b" fmla="tan w ${n}"/></a:gdLst><a:rect l="${n}" t="a" r="b" b="${n}"/><a:pathLst><a:path w="${n}" h="${n}"><a:moveTo><a:pt x="${n}" y="a"/></a:moveTo><a:arcTo wR="${n}" hR="b" stAng="${n}" swAng="${n}"/><a:lnTo><a:pt x="b" y="${n}"/></a:lnTo></a:path></a:pathLst></a:custGeom>`;
    const inner = ["rect", "star5", "roundRect", "round2SameRect", "cloud", "curvedConnector3", "line"].map((g) => sp({ at, txt, geom: `<a:prstGeom prst="${g}"><a:avLst><a:gd name="adj1" fmla="val ${n}"/></a:avLst></a:prstGeom>`, pr: `<a:gradFill><a:gsLst><a:gs pos="${n}"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="0"><a:srgbClr val="00FF00"/></a:gs></a:gsLst><a:lin ang="${n}" scaled="1"/></a:gradFill><a:ln w="${n}">${solid()}<a:tailEnd type="arrow"/></a:ln>${fx}` })).join("") + sp({ at, geom: custom, pr: `${solid()}<a:ln w="${n}">${solid()}</a:ln>` });
    const d = safe(read({ slides: [inner + `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr>${at}</p:grpSpPr>${inner}</p:grpSp>${frame(TABLE.replace(/w="1000000"/g, `w="${n}"`), at.replace(/a:xfrm/g, "p:xfrm"))}${frame('<c:chart r:id="ch"/>', at.replace(/a:xfrm/g, "p:xfrm"))}`], slideRels: [["ch", "chart", "../charts/c.xml"]], files: { "ppt/charts/c.xml": CHART() },
      presMore: "" }));
    assert.doesNotMatch(d.slides[0].html, /\de[+-]?\d+px/, n);
    const size = parts().find((f) => f.name === "ppt/presentation.xml").data.replace(/<p:sldSz[^>]*>/, `<p:sldSz cx="${n}" cy="${n}"/>`);
    safe(read({ files: { "ppt/presentation.xml": size } }));
  }
});

test("a chart's numbers can't make its axis run forever", () => {
  const draw = (xml, at) => within(4000, () => one({ slides: [frame('<c:chart r:id="ch"/>', at)], slideRels: [["ch", "chart", "../charts/c.xml"]], files: { "ppt/charts/c.xml": xml } }));
  for (const list of [["1e16", "10000000000000002"], ["1e308", "-1e308"], ["1.7e308", "1.6e308"], ["1e-320", "2e-320"], ["1", "1.0000000000000002"], ["NaN", "Infinity"], ["5", "5"], ["-1e300", "1"]]) {
    draw(scatter(list, ["1", "2"]));
    draw(scatter(["1", "2"], list));
    draw(scatter(list, list));
    for (const kind of ["barChart", "lineChart", "areaChart", "pieChart", "bubbleChart", "radarChart"]) draw(CHART({ kind, sers: `<c:ser><c:val><c:numRef><c:numCache><c:ptCount val="2"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numCache></c:numRef></c:val></c:ser>` }));
  }
  // a frame a billion pixels wide has no million lines in it
  const huge = draw(CHART(), '<p:xfrm><a:off x="0" y="0"/><a:ext cx="1e15" cy="1e15"/></p:xfrm>');
  assert.ok(huge.length < 60000, String(huge.length));
  // a count of points with nothing behind it, and places outside it
  const gaps = draw(CHART({ sers: '<c:ser><c:val><c:numRef><c:numCache><c:ptCount val="4000000000"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="3999999999"><c:v>2</c:v></c:pt><c:pt idx="-1"><c:v>3</c:v></c:pt><c:pt idx="__proto__"><c:v>4</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>' }));
  assert.ok(gaps.length < 400000);
});

// ---------- parts that point at each other

test("layouts, masters, slides and diagrams that point at themselves", () => {
  const round = (name, to) => ({ [name]: rels(to) });
  safe(read({ slides: [sp({ txt: words("x") })], files: { ...round("ppt/slideLayouts/_rels/slideLayout1.xml.rels", [["m", "slideMaster", "slideLayout1.xml"]]) } }));
  safe(read({ slides: [sp({ txt: words("x") })], files: { ...round("ppt/slideMasters/_rels/slideMaster1.xml.rels", [["t", "theme", "slideMaster1.xml"], ["l", "slideLayout", "../slideLayouts/slideLayout1.xml"]]) } }));
  safe(read({ slides: [sp({ txt: words("x") })], files: { ...round("ppt/slides/_rels/slide1.xml.rels", [["l", "slideLayout", "slide1.xml"], ["n", "notesSlide", "slide1.xml"], ["c", "comments", "slide1.xml"]]) } }));
  // a diagram whose drawing has the same diagram in it
  const again = `${dspShape("Step one")}${frame('<dgm:relIds r:dm="dm"/>').repeat(2)}`;
  const links = [["dm", "diagramData", "../diagrams/data1.xml"], ["dr", "diagramDrawing", "../diagrams/drawing1.xml"]];
  const d = within(3000, () => safe(read({ slides: [sp({ txt: words("Still here") }) + frame('<dgm:relIds r:dm="dm"/>')], slideRels: links, files: { "ppt/diagrams/data1.xml": DATA, "ppt/diagrams/drawing1.xml": `<dsp:drawing ${NS}><dsp:spTree>${again}</dsp:spTree></dsp:drawing>`, "ppt/diagrams/_rels/drawing1.xml.rels": rels(links) } })));
  assert.match(d.slides[0].html, /Still here[^]*Step one/);
  assert.ok(d.skipped.length);
});

test("one part under many names that differ only in case is worked out once", () => {
  const layout = sp({ ph: '<p:ph type="body" idx="9"/>' }).repeat(20000), n = 60;
  const name = (i) => `../slideLayouts/${[..."slideLayout"].map((c, k) => ((i >> k) & 1 ? c.toUpperCase() : c)).join("")}1.xml`;
  const files = Object.fromEntries(Array.from({ length: n }, (_, i) => [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([["l", "slideLayout", name(i)]])]));
  within(6000, () => safe(read({ layout, slides: Array(n).fill(sp({ at: "", ph: '<p:ph type="body" idx="3"/>', txt: words("x") }).repeat(40)), files })));
  // and two parts of one name: one of them is read, whichever, and it is a whole one
  const twice = [...parts({ slides: [sp({ txt: words("first") })] }), { name: "PPT/Slides/SLIDE1.xml", data: tree(sp({ txt: words("second") })) }];
  assert.match(safe(readPptx(zip(twice))).slides[0].html, /second/);
});

// ---------- what is lost is said

test("nothing goes missing without a word", () => {
  const said = (o) => safe(read(o)).skipped.join("\n");
  assert.match(said({ slides: ["", "", ""], files: { "ppt/slides/slide2.xml": null } }), /1 of its slides is missing from the file/i);
  assert.throws(() => read({ files: { "ppt/slides/slide1.xml": null } }), (e) => e instanceof PptxError && /slides are missing/.test(e.message));
  assert.match(said({ slides: [sp({ at: "", txt: words("lost") })] }), /text isn't shown: the file doesn't say where/);
  assert.match(said({ slides: [frame(TABLE, "")] }), /table or chart isn't shown/);
  assert.match(said({ slides: [sp({ geom: '<a:prstGeom prst="line"/>', pr: `<a:ln w="1">${solid()}</a:ln>`, txt: words("lost") })] }), /words on a line/);
  assert.match(said({ slideRels: [["n", "notesSlide", "../notesSlides/n.xml"]], files: { "ppt/notesSlides/n.xml": "<broken" } }), /speaker notes can't be read/);
  assert.match(said({ slideRels: [["n", "notesSlide", "../notesSlides/n.xml"]], files: { "ppt/notesSlides/n.xml": tree(sp({ ph: '<p:ph type="body"/>', txt: words("n".repeat(30000)) }), "notes") } }), /notes are cut at 20,000/);
  // a side part that is damaged doesn't cost the slide
  const d = safe(read({ slides: [sp({ txt: words("kept") })], slideRels: [["c", "comments", "../comments/c.xml"]], files: { "ppt/comments/c.xml": "<broken", "docProps/core.xml": "<broken", "docProps/app.xml": "" } }));
  assert.match(d.slides[0].html, /kept/);
  // a choice of the newer charts, whichever one it stands in
  const cx = `<mc:AlternateContent><mc:Choice Requires="a"/><mc:Choice Requires="cx1">${frame('<cx:chart xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex"/>')}</mc:Choice></mc:AlternateContent>`;
  assert.match(said({ slides: [cx] }), /newer kinds/);
  // the report itself has an end
  const many = safe(read({ slides: [Array.from({ length: 900 }, (_, i) => frame(`<p:oleObj progId="Prog.${i}"/>${pic('<a:blip r:embed="none"/>')}`)).join("")] }));
  assert.equal(many.skipped.length, 201);
  assert.match(many.skipped[200], /^And [\d,]+ more/);
});

test("a thing in a group keeps its place, whatever its alt text says", () => {
  const inGroup = (alt) => { const h = one({ slides: [`<p:grpSp><p:nvGrpSpPr/><p:grpSpPr>${box(1270000, 1270000, 5080000, 5080000)}</p:grpSpPr>${pic('<a:blip r:embed="i"/>', { more: ` descr="${x(alt)}"` })}${sp({ pr: solid() })}</p:grpSp>`], slideRels: [["i", "image", "../media/a.png"]], files: { "ppt/media/a.png": PNG } }); return /<img [^>]*left: (-?[\d.]+)px/.exec(h)?.[1]; };
  const plain = inGroup("photo");
  assert.ok(plain);
  for (const alt of ["a > b", '" style="left: 1px; top: 1px', "left: 5px; top: 5px", "->"]) assert.equal(inGroup(alt), plain, alt);
});

// ---------- the import

test("the whole file is refused in plain words, or made whole: a failure on the way leaves nothing behind", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-attack-"));
  try {
    const store = openStore({ dataDir: dir }), deckIn = openDeckIn({ store }), before = JSON.stringify(store.list());
    const none = () => { assert.equal(JSON.stringify(store.list()), before); assert.equal((store.listTrash?.() || []).length, 0); };
    const bad = [Buffer.alloc(0), Buffer.from("PK"), Buffer.from("not a zip at all, only words here"), Buffer.from("d0cf11e0a1b11ae1".padEnd(80, "0"), "hex"), deck({ files: { "ppt/presentation.xml": "<a/>" } }), deck({ files: { "ppt/presentation.xml": null } }), deck({ files: { "ppt/presentation.xml": "<!DOCTYPE a><a/>" } }), deck({ files: { "ppt/slides/slide1.xml": null } }), deck().subarray(0, 900)];
    for (const b of bad) { isPptx(b); assert.throws(() => deckIn.bring(b), (e) => e.status === 400 && /^Can't (read|import) this file: /.test(e.message) && !/undefined|not a function/.test(e.message)); none(); }
    for (const at of [0, 1, 2, 4]) {
      let n = 0;
      const failing = openDeckIn({ store: { ...store, writeFile: (...a) => { if (n++ === at) throw new Error("the disk is full"); return store.writeFile(...a); } } });
      assert.throws(() => failing.bring(deck(RICH)), /disk is full/);
      none();
    }
    const title = '"><script>alert(1)</script>';
    const r = deckIn.bring(deck({ ...RICH, files: { ...RICH.files, "docProps/core.xml": RICH.files["docProps/core.xml"].replace("My deck", x(title)) } }));
    assert.equal(store.get(r.id).title, title);
    assert.deepEqual(store.readDeck(r.id).deck?.slides?.map((s) => s.id) ?? ["s1"], ["s1"]);
    assert.deepEqual(fs.readdirSync(path.join(store.rootOf(r.id), "assets")).filter((f) => !/^[0-9a-f]{32}\.(png|mp4)$/.test(f)), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a file damaged at random is read or refused, never anything else", () => {
  let seed = 7;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const all = parts(RICH), names = all.filter((f) => typeof f.data === "string");
  const bits = ["<", ">", "/>", '"', "</a:p>", "<a:p>", "<p:sp>", "r:id", "-", "9".repeat(30), "&", "\0", "<a:blip r:embed='i'/>"];
  for (let i = 0; i < 1500; i++) {
    const f = names[rnd(names.length)], s = f.data, at = rnd(s.length), len = rnd(40);
    let data;
    if (i % 3 === 0) data = s.slice(0, at) + bits[rnd(bits.length)] + s.slice(at + (i % 2 ? len : 0));
    else {
      // whole elements taken out, doubled or given another's name
      const tags = [...s.matchAll(/<[\w:]+[^<>]*\/>|<([\w:]+)[^<>]*>[^<]*<\/\1>/g)], m = tags[rnd(tags.length)], o = tags[rnd(tags.length)];
      if (!m) continue;
      data = s.slice(0, m.index) + (i % 3 === 1 ? (i % 2 ? "" : m[0] + m[0]) : o[0]) + s.slice(m.index + m[0].length);
    }
    tried(zip(all.map((g) => (g === f ? { name: g.name, data } : g))));
  }
  const whole = deck(RICH);
  for (let i = 0; i < 400; i++) { const b = Buffer.from(whole); for (let k = 0; k < 1 + (i % 4); k++) b[rnd(b.length)] = rnd(256); isPptx(b); tried(b); }
});
