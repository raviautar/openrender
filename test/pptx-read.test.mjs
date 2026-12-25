// A PowerPoint file as a deck: the safe XML reader, what each part of a file becomes (lib/pptx-read.mjs), what is marked
// and told, the design made from it (lib/deck-in.mjs), and the ways in: HTTP, the MCP tool and the CLI.
// test/fixtures/every-kind.pptx was made for this with python-pptx: no one's own deck.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { zip, unzip } from "../lib/zip.mjs";
import { readXml, kid, within, XmlError } from "../lib/xml-read.mjs";
import { readPptx } from "../lib/pptx-read.mjs";
import { isPptx } from "../lib/deck-in.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeFileTools } from "../mcp/file-tools.mjs";
import { linkGoal } from "../viewer/present.js";
import { rescaleSlide, isSize, sizeOf } from "../viewer/slide-layouts.js";

const FILE = path.join(ROOT, "test", "fixtures", "every-kind.pptx"), every = fs.readFileSync(FILE);

// ---------- a small deck to say one thing with

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to, out]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"${out ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
// slides: the shapes' XML of each, or {xml, rels, notes, hidden, after}. files: more of them.
function deck(slides, files = {}, { size = [12192000, 6858000], pres = "" } = {}) {
  const f = {
    "_rels/.rels": rels([["rId1", "officeDocument", "ppt/presentation.xml"]]),
    "ppt/presentation.xml": `<p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${size[0]}" cy="${size[1]}"/>${pres}</p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels(slides.map((_, i) => [`s${i + 1}`, "slide", `slides/slide${i + 1}.xml`])),
  };
  slides.forEach((s, i) => {
    const o = typeof s === "string" ? { xml: s } : s;
    f[`ppt/slides/slide${i + 1}.xml`] = `<p:sld ${NS}${o.hidden ? ' show="0"' : ""}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${o.xml}</p:spTree></p:cSld>${o.after || ""}</p:sld>`;
    if (o.rels) f[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels(o.rels);
  });
  return zip(Object.entries({ ...f, ...files }).map(([name, data]) => ({ name, data: Buffer.from(data) })), { deflate: true });
}
const at = (x, y, w, h, more = "") => `<a:xfrm${more}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const box = (text, pr = "", nv = "") => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Box">${nv}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at(635000, 635000, 1270000, 635000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${pr}</p:spPr><p:txBody><a:bodyPr/>${text}</p:txBody></p:sp>`;
// a 2 x 2 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGNgYGD4z8DAAAAEAAH3ZG3vAAAAAElFTkSuQmCC", "base64");
const one = (...a) => readPptx(deck(...a)), body = (d, n = 0) => d.slides[n].html.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, "");

// ---------- the XML

test("XML: prefixes are the known ones whatever the file calls them; entities and a DOCTYPE are refused", () => {
  const t = readXml('<x:a xmlns:x="http://schemas.openxmlformats.org/drawingml/2006/main" k="1 &lt; 2 &#x41;"><x:b>Hi &amp; bye</x:b><!-- no --><x:b><![CDATA[<i>]]></x:b></x:a>');
  assert.deepEqual([t.n, t.a.k, kid(t, "a:b").t, within(t, "a:b").length], ["a:a", "1 < 2 A", "Hi & bye", 2]);
  assert.equal(within(t, "a:b")[1].t, "<i>");
  for (const bad of ['<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>', "<a><b></a>", "<a", ""]) assert.throws(() => readXml(bad), XmlError, bad);
});

// ---------- what a file becomes

test("a whole deck: slides in order, notes, a hidden slide, its theme, its pictures and charts, and what it says is missing", () => {
  const d = readPptx(every);
  assert.deepEqual([d.size, d.slides.length, d.slides.map((s) => !!s.skip).lastIndexOf(true)], ["16:9", 7, 6]);
  assert.equal(d.slides[0].notes, "Say hello.\nThen the numbers.");
  assert.match(body(d), /<h1 class="t-display"[^>]*>Quarterly review<\/h1>/);
  assert.match(d.theme, /--accent: #4f81bd/);
  const bullets = body(d, 1);
  assert.equal((bullets.match(/oa-bullet/g) || []).length, 5);
  assert.match(bullets, /margin-left: 117px[^>]*>A level below/);
  assert.match(bullets, /<span style="color: #c80000">red <\/span>/);
  assert.match(bullets, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener"/);
  assert.match(body(d, 4), /<td[^>]* colspan="2"|<td colspan="2"/);
  const charts = [...body(d, 5).matchAll(/data-oa-chart="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")));
  assert.deepEqual(charts.map((c) => c.type).slice(0, 5), ["bar", "column", "line", "pie", "stacked"]);
  assert.deepEqual(charts[0].series[0], { name: "2025", values: [12.5, 8, 15, 6], unit: "" });
  // a surface chart has no kind here: a marked place that says so, its numbers kept, and a line in the report
  assert.match(body(d, 5), /<div class="t-caption oa-missing" data-oa-missing data-oa-placeholder="Surface chart: OpenRender has no surface chart" data-oa-chart="/);
  assert.deepEqual(d.skipped, ["Slide 6: a surface chart isn't drawn: OpenRender has no surface chart"]);
  assert.equal(d.media.size, 1, "one picture used three times is kept once");
  assert.match(body(d, 6), /overflow: hidden"><img src="\.\.\/assets\/\w+\.png"/, "a crop about one side");
  for (const s of d.slides) assert.doesNotMatch(s.html, /NaN|undefined|Infinity|\[object/);
});

test("a deck's section slides make its sections, and what differs is told with the slides it is on", () => {
  // a master, a title layout and a section layout (PowerPoint's Section Header); the deck's words are in Calibri
  const master = `<p:sldMaster ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:sldMaster>`;
  const layout = (type) => `<p:sldLayout ${NS} type="${type}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`;
  const title = (t) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${at(0, 0, 9000000, 1000000)}</p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"><a:latin typeface="Calibri"/></a:rPr><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const on = (l, t) => ({ xml: title(t), rels: [["l", "slideLayout", `../slideLayouts/slideLayout${l}.xml`]] });
  const files = {
    "ppt/slideMasters/slideMaster1.xml": master,
    "ppt/slideLayouts/slideLayout1.xml": layout("title"), "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([["m", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/slideLayouts/slideLayout2.xml": layout("secHead"), "ppt/slideLayouts/_rels/slideLayout2.xml.rels": rels([["m", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
  };
  const d = readPptx(deck([on(1, "Opening"), on(2, "Where we stand"), on(1, "Highlights"), on(2, "The new depot"), on(1, "Layout")], files));
  assert.deepEqual(d.sections, [{ id: "sec-1", name: "Where we stand" }, { id: "sec-2", name: "The new depot" }]);
  assert.deepEqual(d.slides.map((s) => s.section || null), [null, "sec-1", "sec-1", "sec-2", "sec-2"], "before the first section slide: in none");
  assert.deepEqual(d.sectionsMade, d.sections, "said to be made here, not the file's (a PowerPoint made of it again leaves them out)");
  assert.deepEqual(d.report, [{ text: "It uses Calibri; a computer without it shows a similar font", slides: ["s1"] }]);
  // a file with sections of its own keeps those
  const own = `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="All of it" id="{1}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>`;
  assert.deepEqual(readPptx(deck([on(1, "Opening"), on(2, "Where we stand")], files, { pres: own })).sections.map((x) => x.name), ["All of it"]);
  assert.equal(readPptx(deck([on(1, "Opening"), on(2, "Where we stand")], files, { pres: own })).sectionsMade, undefined, "the file's own are not made here");
  // what is left out says the slide it is on, by its id
  assert.deepEqual(readPptx(every).report[0], { text: "A surface chart isn't drawn: OpenRender has no surface chart", slides: ["s6"] }, "left out comes first");
});

test("a slide made later in a deck from a file is laid out as the file's own layouts: its title, text, columns and picture where they are there", () => {
  const t = readPptx(every).theme.split("/* new slides")[1], rule = (sel) => new RegExp(`\\n${sel.replace(/[.>]/g, (c) => `\\${c}`)} \\{ ([^}]*)\\}`).exec(t)?.[1] || "";
  // the file's Title and Content layout: the title in its box, centred; the points start where its text box does
  for (const l of ["bullets", "title-body", "table"]) {
    assert.match(rule(`body.layout-${l} > .t-h2`), /^position: absolute; left: 96px; top: 43\.25px; width: 1728px; height: 180px;.*justify-content: center;.*text-align: center;/, l);
    assert.match(rule(`body.layout-${l}`), /^padding: 259\.2px 110\.4px 122\.45px 110\.4px; justify-content: flex-start; $/, l);
  }
  assert.match(rule("body.layout-bullets > .oa-bullet"), /margin-left: 54px; padding-left: 0px/, "its points' indent");
  // its Title Slide, for ours and for the closing one; its Section Header with the look of its words there
  for (const l of ["title", "closing"]) assert.match(rule(`body.layout-${l} > .t-display`), /left: 144px; top: 335\.5px; width: 1632px;.*text-align: center/);
  assert.match(rule("body.layout-title > .t-lead"), /left: 288px; top: 612px; width: 1344px/);
  assert.match(rule("body.layout-section > .t-h1"), /font-size: 80px; font-weight: 700;.*text-transform: uppercase;.*left: 151\.67px; top: 694px/);
  assert.match(rule("body.layout-section > .t-eyebrow"), /color: #898989;.*top: 457\.75px;.*justify-content: flex-end/);
  // two columns across both of its Two Content boxes, the gap between them kept; its picture where Picture with Caption has it
  assert.match(rule("body.layout-two-columns"), /^padding: 259\.2px 110\.4px/);
  assert.match(rule("body.layout-two-columns .oa-cols"), /^gap: 60\.8px; $/);
  assert.match(rule("body.layout-two-columns .oa-col > .t-h3"), /^font-size: 48px; font-weight: 700;/, "its headings as its Comparison layout has them");
  assert.match(rule("body.layout-image-caption > .oa-image"), /^position: absolute; left: 376\.33px; top: 96\.5px; width: 1152px; height: 648px/);
  assert.match(rule("body.layout-image-caption > .t-body"), /top: 845\.25px/, "its words where its text box is");
  assert.match(rule("body.layout-image-caption > .t-body"), /font-size: 28px/, "in its size");
  assert.doesNotMatch(t, /NaN|undefined|\{ ; \}/);
  // a file without layouts of these kinds: ours as they are
  assert.doesNotMatch(one([box("<a:p><a:r><a:t>Hi</a:t></a:r></a:p>")]).theme, /new slides|layout-bullets \{ padding/);
});

test("a master's band and logo are marked and locked on the slides that show them, and kept per layout for new slides", () => {
  const band = `<p:sp><p:nvSpPr><p:cNvPr id="90" name="Band"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at(0, 0, 12192000, 228600)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="14828C"/></a:solidFill></p:spPr></p:sp>`;
  const logo = `<p:pic><p:nvPicPr><p:cNvPr id="91" name="Logo" descr="Pond logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="lg"/></p:blipFill><p:spPr>${at(11430000, 6096000, 533400, 533400)}</p:spPr></p:pic>`;
  const tree = (more) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${more}</p:spTree></p:cSld>`;
  const map = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const toMaster = rels([["m", "slideMaster", "../slideMasters/slideMaster1.xml"]]);
  const files = {
    "ppt/slideMasters/slideMaster1.xml": `<p:sldMaster ${NS}>${tree(band + logo)}${map}</p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([["l1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["l2", "slideLayout", "../slideLayouts/slideLayout2.xml"], ["lg", "image", "../media/logo.png"]]),
    "ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout ${NS} type="title" showMasterSp="0">${tree("")}</p:sldLayout>`, "ppt/slideLayouts/_rels/slideLayout1.xml.rels": toMaster,
    "ppt/slideLayouts/slideLayout2.xml": `<p:sldLayout ${NS} type="obj">${tree("")}</p:sldLayout>`, "ppt/slideLayouts/_rels/slideLayout2.xml.rels": toMaster,
    "ppt/media/logo.png": PNG,
  };
  const on = (l) => ({ xml: box("<a:p><a:r><a:t>Words</a:t></a:r></a:p>"), rels: [["l", "slideLayout", `../slideLayouts/slideLayout${l}.xml`]] });
  const d = readPptx(deck([on(1), on(2)], files));
  assert.doesNotMatch(body(d, 0), /data-oa-master/, "the Title layout hides the master's shapes");
  assert.match(body(d, 1), /^\s*<div data-oa-master="master-1" data-oa-locked data-oa-shape="rect"[^>]*width: 1920px; height: 36px[\s\S]*<img data-oa-master="master-1" data-oa-locked src="\.\.\/assets\/\w+\.png" alt="Pond logo"/);
  assert.equal(d.decor.title, undefined);
  assert.match(d.decor.bullets, /data-oa-master="master-1"[\s\S]*alt="Pond logo"/);
  assert.equal(d.decor.bullets, d.decor["title-body"]);
  // a file with no shapes on its master: no decor
  assert.equal(readPptx(every).decor, undefined);
});

test("words: styles, a break, levels and numbers; places and sizes in slide pixels", () => {
  const p = (pr, r) => `<a:p>${pr}${r}</a:p>`, r = (t, pr = "") => `<a:r><a:rPr lang="en"${pr}/><a:t>${t}</a:t></a:r>`;
  const d = one([box(p("", r("Plain ") + r("bold", ' b="1"') + "<a:br/>" + r("a &lt;b&gt; tag", ' i="1" u="sng" sz="4000"')) + p('<a:pPr algn="r"><a:buAutoNum type="arabicPeriod"/></a:pPr>', r("One")) + p('<a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>', r("Two")))]);
  const h = body(d);
  assert.match(h, /left: 100px; top: 100px; width: 200px/);
  assert.match(h, /<span style="[^"]*font-weight: 700[^"]*">bold<\/span><br>/);
  assert.match(h, /<p style="font-size: 80px; font-style: italic[\s\S]*<span style="text-decoration: underline">a &lt;b&gt; tag<\/span>/);
  assert.match(h, /text-align: right[^"]*"[^>]*>One/);
  assert.deepEqual(d.skipped, []);
});

test("shapes, a line with an arrow, a group turned and stretched, a hidden thing, a link to a slide", () => {
  const shape = (x, kind, more = "") => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="S"${more}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at(x, 0, 635000, 635000)}<a:prstGeom prst="${kind}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;
  const d = one([{
    xml: `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="2540000" cy="635000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="635000"/></a:xfrm></p:grpSpPr>${shape(0, "ellipse")}${shape(635000, "star5")}</p:grpSp>${shape(0, "rect", ' hidden="1"')}
      <p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="L"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${at(0, 3175000, 1270000, 0)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="38100"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>`
      + box("<a:p><a:r><a:t>Next</a:t></a:r></a:p>", "", '<a:hlinkClick r:id="j" action="ppaction://hlinksldjump"/>'),
    rels: [["j", "slide", "slide2.xml"]],
  }, ""]);
  const h = body(d);
  assert.match(h, /<div data-oa-group style="position: absolute; left: 200px; top: 200px; width: 400px; height: 100px">\n\s*<div data-oa-shape="ellipse" style="position: absolute; left: 0px; top: 0px; width: 200px; height: 100px/);
  assert.match(h, /data-oa-shape="star5" style="[^"]*clip-path: polygon\(/);
  assert.match(h, /data-oa-shape="(line|arrow)"|<svg/);
  assert.doesNotMatch(h, /data-oa-shape="rect"/);
  assert.match(h, /<a href="#slide-s2"/);
});

test("what can't be read is a marked place and a line, never silence; the file's own size is kept", () => {
  const pic = (id) => `<p:pic><p:nvPicPr><p:cNvPr id="5" name="P" descr="Our plan"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/></p:blipFill><p:spPr>${at(0, 0, 6350000, 635000)}</p:spPr></p:pic>`;
  const d = one([{ xml: pic("a") + pic("b") + pic("c"), rels: [["a", "image", "../media/x.emf"], ["b", "image", "https://example.com/x.png", true], ["c", "image", "../media/none.png"]] }], { "ppt/media/x.emf": "\x01\0\0\0EMF" }, { size: [6858000, 9144000] });
  const h = body(d);
  assert.equal((h.match(/data-oa-missing/g) || []).length, 3);
  assert.match(h, /data-oa-placeholder="Picture “Our plan”: /);
  assert.doesNotMatch(h, /<img|example\.com/);
  assert.equal(d.skipped.length >= 2, true, d.skipped.join("\n"));
  for (const s of d.skipped) assert.match(s, /^Slide 1: /);
  assert.equal(d.size, "1080x1440");
  assert.ok(isSize(d.size));
  assert.deepEqual([sizeOf(d.size).w, sizeOf(d.size).h], [1080, 1440]);
});

test("files that aren't one are refused in words a person can act on", () => {
  assert.throws(() => readPptx(zip([{ name: "word/document.xml", data: Buffer.from("<a/>") }])), /PowerPoint/);
  assert.equal(isPptx(every), true);
  assert.equal(isPptx(zip([{ name: "canvas.json", data: Buffer.from("{}") }])), false);
  assert.equal(isPptx(Buffer.from("hello")), false);
  const old = Buffer.alloc(600); old.writeUInt32BE(0xd0cf11e0, 0);
  assert.equal(isPptx(old), true);
  assert.throws(() => readPptx(old), /\.pptx/);
});

// ---------- the deck's own parts

test("a group's things go along when the deck changes shape", () => {
  const h = '<body class="slide"><div data-oa-group style="position: absolute; left: 960px; top: 100px; width: 400px; height: 100px"><div style="position: absolute; left: 200px; top: 0px; width: 100px; height: 100px"></div></div></body>';
  assert.match(rescaleSlide(h, "16:9", "4:3"), /left: 720px; top: 100px; width: 300px[\s\S]*left: 150px; top: 0px; width: 75px/);
});

test("a link while presenting: a slide of the show, an address, or nowhere", () => {
  const list = [{ id: "a", file: "slide-a.html" }, { id: "b", file: "slide-b.html" }];
  assert.deepEqual(linkGoal("#slide-b", list), { slide: 1 });
  assert.equal(linkGoal("#slide-zz", list), null);
  assert.deepEqual(linkGoal("https://example.com/x", list), { open: "https://example.com/x" });
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "/a/x", "", null, {}]) assert.equal(linkGoal(bad, list), null, String(bad));
});

// ---------- the ways in

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S.stop(); });
const post = (buf, q = "file=Review.pptx") => fetch(`${S.url}/api/artifacts/import?${q}`, { method: "POST", headers: { "content-type": "application/zip" }, body: buf });

test("the same import sent again gives the same deck with its report, in the folder it was made for; without an id it is another one", async () => {
  const f = await (await fetch(`${S.url}/api/folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Talks" }) })).json();
  const q = `file=Review.pptx&mid=import-0001&folder=${f.id}`, a = await (await post(every, q)).json(), b = await (await post(every, q)).json();
  assert.equal(b.id, a.id);
  assert.deepEqual([b.url, b.skipped, b.slides], [a.url, a.skipped, a.slides]);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${a.id}`)).json()).folder, f.id);
  assert.notEqual((await (await post(every)).json()).id, a.id);
  await fetch(`${S.url}/api/artifacts/${a.id}`, { method: "DELETE" });
  assert.notEqual((await (await post(every, q)).json()).id, a.id, "deleted since: made again");
});

test("over HTTP: an ordinary deck that takes ops, undoes and exports; refused whole, with nothing left behind", async () => {
  const res = await post(every), r = await res.json();
  assert.equal(res.status, 201);
  assert.deepEqual([r.type, r.title, r.slides, r.skipped.length], ["slides", "Review", 7, 1], "the file's name, where its title is only PowerPoint's");
  assert.equal((await (await post(every, "title=Mine&file=x.pptx")).json()).title, "Mine");
  const d = await (await fetch(`${S.url}/api/artifacts/${r.id}/deck`)).json();
  assert.deepEqual(d.deck.slides.map((s) => s.id), ["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
  const ops = await fetch(`${S.url}/api/artifacts/${r.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "slide.move", slide: "s7", to: 0 }, { op: "deck.update", size: "4:3" }] }) });
  assert.equal(ops.status, 200, await ops.text());
  const lame = await (await post(deck([box("<a:p/>"), box("<a:p><a:r><a:t>Two</a:t></a:r></a:p>")], { "ppt/slides/slide1.xml": "<!DOCTYPE a><a/>" }))).json();
  assert.deepEqual([lame.slides, lame.skipped.length > 0 && /^Slide 1: /.test(lame.skipped[0])], [2, true], "one slide that can't be read is said, and the rest comes in");
  const count = async () => Object.values(await (await fetch(`${S.url}/api/artifacts`)).json()).flat().length, before = await count();
  assert.ok(before > 1);
  const bad = await post(deck([box("<a:p/>")], { "ppt/presentation.xml": "<!DOCTYPE a><a/>" }));
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /^Can't (read|import) this file: /);
  assert.equal(await count(), before);
});

test("an exported deck comes back the same", { skip: !findBrowser() && "no Chrome on this computer" }, async () => {
  const json = (m, p, b) => fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((x) => x.json());
  const a = await json("POST", "/api/artifacts", { type: "slides", title: "There and back" });
  await json("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", layout: "title", text: { title: "Hello", subtitle: "And more" }, notes: "Say it\ntwice", transition: "magic" },
    { op: "slide.add", id: "two", layout: "bullets", text: { title: "Why", points: ["First", "Second"] }, transition: "fade" },
    { op: "slide.add", id: "three", html: '<p class="t-body">See <a href="https://example.com/">the site</a> or <a href="#slide-one">the start</a></p><div data-oa-shape="rounded" style="position: absolute; left: 200px; top: 400px; width: 300px; height: 200px; background: #ff0000; display: flex; align-items: center; justify-content: center">In it</div>' },
    { op: "section.add", name: "Opening", slides: ["one", "two"] }] });
  const out = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/export?format=pptx`)).arrayBuffer());
  const r = await (await post(out, "file=Other%20name.pptx")).json();
  assert.equal(r.title, "There and back");
  assert.deepEqual(r.skipped, []);
  const was = (await (await fetch(`${S.url}/api/artifacts/${a.id}/deck`)).json()).deck.slides.filter((s) => ["one", "two", "three"].includes(s.id));
  const d = (await (await fetch(`${S.url}/api/artifacts/${r.id}/deck`)).json()).deck, mine = d.slides.slice(-3);
  assert.deepEqual(mine.map((s) => [s.notes || "", s.transition || "none"]), was.map((s) => [s.notes || "", s.transition || "none"]));
  assert.deepEqual(d.sections.map((s) => s.name).includes("Opening"), true);
  const read = async (s) => (await fetch(`${S.url}/api/artifacts/${r.id}/files/project/${s.file}`)).text();
  assert.match(await read(mine[0]), /class="t-display"[^>]*>Hello</);
  assert.match(await read(mine[1]), /oa-bullet[\s\S]*First[\s\S]*oa-bullet[\s\S]*Second/);
  const h = await read(mine[2]);
  assert.match(h, /href="https:\/\/example\.com\/"/);
  assert.match(h, new RegExp(`href="#slide-${mine[0].id}"`));
  assert.match(h, /<div[^>]*data-oa-shape="rounded"[^>]*left: 200px; top: 400px; width: 300px; height: 200px[^>]*background: #ff0000[^>]*>In it<\/div>/);
});

test("for agents: import_deck and openrender import say what came and what differs", async () => {
  const client = { call: (m, p, b) => fetch(S.url + p, { method: m, body: b }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; }) };
  const make = (platform) => makeFileTools({ client, link: (u) => `http://or.test${u}`, agent: () => "Codex", platform, ToolError: Error }).handlers;
  const said = await make().import_deck({ path: FILE });
  assert.match(said, /^Made the deck "every-kind" \(\w+\): 7 slides\nhttp:\/\/or\.test\/a\/\w+\nWhat differs from the file[^\n]*\n- Slide 6: a surface chart/);
  await assert.rejects(make().import_deck({ path: path.join(S.base, "none.pptx") }), /there is no file .*none\.pptx/);
  await assert.rejects(make("hosted").import_deck({ path: FILE }), /can't be read from here: send it in the call/);
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), "import", FILE, "From a shell"], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } });
  let out = "";
  p.stdout.on("data", (x) => (out += x));
  assert.equal(await new Promise((r) => p.on("close", r)), 0);
  assert.match(out, /^Made the deck "From a shell" \(\w+\): 7 slides\n/);
});

test("words in a box that doesn't wrap stay on one line, also in a font wider than the file's (Basic fonts out and in again)", () => {
  const p = `<a:p><a:r><a:rPr lang="en-US"><a:latin typeface="Arial"/></a:rPr><a:t>Sign up for the open day</a:t></a:r></a:p>`;
  const nowrap = body(one([box(p).replace("<a:bodyPr/>", '<a:bodyPr wrap="none"/>')]));
  assert.match(nowrap, /white-space: ?nowrap/);
  const wraps = body(one([box(p)]));
  assert.doesNotMatch(wraps, /white-space: ?nowrap/);
});
