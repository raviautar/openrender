// A PowerPoint file's own masters and layouts kept with the deck made of it (lib/pptx-template.mjs) and written into the
// PowerPoint that goes out; a slide made later by one of those layouts' names (viewer/deck-ops.js). The fixture is
// test/fixtures/every-kind.pptx (made for the tests, no one's own deck), with PowerPoint's eleven standard layouts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { unzip, zip } from "../lib/zip.mjs";
import { readPptx } from "../lib/pptx-read.mjs";
import { templateOut, ownMaster } from "../lib/pptx-template.mjs";
import { pptx } from "../lib/pptx.mjs";
import { applyDeckOps, normalizeDeck } from "../viewer/deck-ops.js";

const file = fs.readFileSync(path.join(ROOT, "test/fixtures/every-kind.pptx"));
const d = readPptx(file);
const kept = new Map(d.template.files);

test("a file's own layouts are kept by their names, and each slide says which it is on", () => {
  const names = d.template.manifest.layouts.map((l) => l.name);
  assert.ok(names.length >= 11, names.join(", "));
  for (const n of ["Title Slide", "Title and Content", "Section Header", "Two Content", "Comparison", "Title Only", "Blank"]) assert.ok(names.includes(n), n);
  assert.ok(d.slides.every((s) => d.template.manifest.layouts.some((l) => l.part === s.pptxLayout)), "every slide on one of them");
  assert.ok(kept.has("pptx/template.json"));
  for (const p of d.template.manifest.parts) assert.ok(kept.has(p.file), p.part);
  // what a slide made later on a layout starts with: the master's shapes where the layout shows them
  assert.ok(Object.keys(d.starts).length >= 11);
});

test("they go out again: the file's master and layouts with their names, each slide on its own, its words in that layout's placeholders", () => {
  const t = templateOut(d.template.manifest, (f) => kept.get(f) || null);
  assert.ok(t);
  const title = d.template.manifest.layouts.find((l) => l.name === "Title Slide"), two = d.template.manifest.layouts.find((l) => l.name === "Two Content");
  const on = [t.layoutFor({ part: title.part }), t.layoutFor({ part: two.part }), t.layoutFor({ layout: "section" }), t.layoutFor({ layout: "bullets" })];
  const item = (text, style, y) => ({ kind: "text", style, x: 100, y, w: 1200, h: 120, size: 48, paras: [{ runs: [{ text, size: 48 }] }] });
  const slides = [
    { w: 1920, h: 1080, items: [item("Annual plan", "t-display", 300), item("For the board", "t-lead", 600)] },
    { w: 1920, h: 1080, items: [item("Two sides", "t-h2", 80), item("Left words", "t-body", 300)] },
    { w: 1920, h: 1080, items: [item("Part two", "t-h1", 400)] },
    { w: 1920, h: 1080, items: [item("Points", "t-h2", 80), item("A point", "t-body", 300)] },
  ];
  const parts = unzip(pptx({ title: "Plan", slides, template: { ...t, on } }));
  const layoutNames = Object.keys(parts).filter((k) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(k)).map((k) => /<p:cSld name="([^"]*)"/.exec(parts[k].toString())?.[1]);
  assert.deepEqual([...layoutNames].sort(), d.template.manifest.layouts.map((l) => l.name).sort(), "New Slide in PowerPoint offers the file's layouts");
  const layoutOf = (n) => { const rel = parts[`ppt/slides/_rels/slide${n}.xml.rels`].toString(), to = /slideLayouts\/(slideLayout\d+\.xml)/.exec(rel)[1]; return /<p:cSld name="([^"]*)"/.exec(parts[`ppt/slideLayouts/${to}`].toString())[1]; };
  assert.deepEqual([1, 2, 3, 4].map(layoutOf), ["Title Slide", "Two Content", "Section Header", "Title and Content"]);
  assert.match(parts["ppt/slides/slide1.xml"].toString(), /<p:ph type="ctrTitle"\/>[\s\S]*Annual plan/);
  // one master, the file's, listed with its id; its theme is the file's own, and no theme of ours beside it
  const pres = parts["ppt/presentation.xml"].toString();
  assert.equal((pres.match(/<p:sldMasterId /g) || []).length, d.template.manifest.masters.length);
  assert.ok(!parts["ppt/theme/theme1.xml"]);
  const types = parts["[Content_Types].xml"].toString();
  for (const k of Object.keys(parts)) if (/\.xml$/.test(k) && /^ppt\/(slideMasters|slideLayouts|theme)\//.test(k)) assert.ok(types.includes(`PartName="/${k}"`), k);
  // every relationship of the kept parts points at a part that is there
  for (const k of Object.keys(parts).filter((x) => /^ppt\/(slideMasters|slideLayouts|theme)\/_rels\//.test(x))) {
    for (const m of parts[k].toString().matchAll(/Target="([^"]+)"(?! TargetMode)/g)) assert.ok(parts[m[1].replace(/^\//, "")], `${k} -> ${m[1]}`);
  }
});

test("a slide made by one of the file's layout names: our layout of its kind, the file's layout in PowerPoint, its background and the deck's footer", () => {
  const sec = d.template.manifest.layouts.find((l) => l.name === "Section Header");
  const deck = normalizeDeck({ size: "16:9", pptxLayouts: d.template.manifest.layouts.map(({ part, name, type }) => ({ part, name, type, ...d.starts[part], ...(type === "secHead" ? { bg: "#14213d", foot: true } : {}) })),
    slides: [{ id: "s1", file: "slide-s1.html", pptxLayout: sec.part }] });
  const files = { "slide-s1.html": '<!doctype html>\n<html><body class="slide">\n  <p data-oa-ph="ftr" style="position: absolute; left: 96px; top: 1001px">Made-up Ltd · Internal</p>\n</body></html>' };
  const r = applyDeckOps(deck, [{ op: "slide.add", id: "n1", layout: "section header", text: { title: "Next steps" } }], { read: (f) => files[f] ?? null });
  const s = r.deck.slides.find((x) => x.id === "n1");
  assert.deepEqual([s.layout, s.pptxLayout], ["section", sec.part]);
  const html = r.files.write.get(s.file);
  assert.match(html, /<body[^>]*background: #14213d/);
  assert.match(html, /data-oa-ph="ftr"[^>]*>Made-up Ltd · Internal</);
  assert.match(html, /Next steps/);
  // a name that is neither ours nor the file's says both
  assert.throws(() => applyDeckOps(deck, [{ op: "slide.add", layout: "Fancy" }]), /"Section Header"/);
});

// The file's layout a slide goes out on follows its layout here: changed (by name, or to one of ours), undone, the slide
// taken out and put back, duplicated (25 Dec 2026: it kept the layout it came in on, and lost it on Undo).
test("a slide's layout changed here goes out on that layout, and Undo, Duplicate and a slide put back keep the file's", () => {
  const L = d.template.manifest.layouts, partOf = (n) => L.find((l) => l.name === n).part;
  const deck = normalizeDeck({ size: "16:9", pptxLayouts: L.map(({ part, name, type }) => ({ part, name, type, ...d.starts[part] })), slides: d.slides.map((s) => ({ id: s.id, file: `slide-${s.id}.html`, pptxLayout: s.pptxLayout })) });
  let files = Object.fromEntries(d.slides.map((s) => [`slide-${s.id}.html`, s.html]));
  const run = (dk, ops) => { const r = applyDeckOps(dk, ops.map((o) => ({ ...o, undo: true })), { read: (n) => files[n] ?? null }); files = { ...files }; for (const n of r.files.remove) delete files[n]; for (const [k, v] of r.files.write) files[k] = v; return { deck: r.deck, undo: r.results.flatMap((x) => x?.undo || []).reverse() }; };
  const first = deck.slides[0].id, on = (dk) => dk.slides.find((s) => s.id === first)?.pptxLayout ?? null;
  assert.equal(on(deck), partOf("Title Slide"));
  for (const [layout, want] of [["Section Header", partOf("Section Header")], ["two-columns", null], ["Blank", partOf("Blank")]]) {
    const a = run(deck, [{ op: "slide.layout", slide: first, layout }]);
    assert.equal(on(a.deck), want, layout);
    assert.equal(on(run(a.deck, a.undo).deck), partOf("Title Slide"), `${layout} undone`);
  }
  for (const op of [{ op: "slide.update", slide: first, layout: "two-columns" }, { op: "slide.remove", slide: first }]) {
    const a = run(deck, [op]);
    assert.equal(on(run(a.deck, a.undo).deck), partOf("Title Slide"), `${op.op} undone`);
  }
  const c = run(deck, [{ op: "slide.add", id: "dup1", html: files[`slide-${first}.html`], layout: "title", pptxLayout: partOf("Title Slide") }]);
  assert.equal(c.deck.slides.find((s) => s.id === "dup1").pptxLayout, partOf("Title Slide"));
  assert.throws(() => run(deck, [{ op: "slide.add", id: "dup2", html: "<h1>x</h1>", pptxLayout: "ppt/slideLayouts/nothing.xml" }]), /no layout/);
});

// A slide whose shapes from the master aren't its layout's (one changed or taken off here, or hidden in the file) goes
// out hiding the layout's and with its own, as PowerPoint's Hide background graphics (25 Dec 2026: they went as in the file).
test("a slide whose master shapes changed here goes out with its own and the layout's hidden", () => {
  // the fixture with a band on its master, and its second slide hiding the master's shapes
  const src = unzip(file), mk = Object.keys(src).find((k) => /slideMasters\/slideMaster1\.xml$/.test(k));
  src[mk] = Buffer.from(src[mk].toString().replace("</p:spTree>", '<p:sp><p:nvSpPr><p:cNvPr id="901" name="Band"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2000000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="AA0011"/></a:solidFill></p:spPr></p:sp></p:spTree>'));
  src["ppt/slides/slide2.xml"] = Buffer.from(src["ppt/slides/slide2.xml"].toString().replace(/<p:sld /, '<p:sld showMasterSp="0" '));
  const z = zip(Object.entries(src).map(([name, data]) => ({ name, data }))), e = readPptx(Buffer.isBuffer(z) ? z : Buffer.from(z));
  const s0 = e.slides[0], decor = e.starts[s0.pptxLayout]?.decor || "", s1 = e.slides[1];
  assert.ok(/data-oa-master/.test(s0.html) && decor, "the first slide shows the band");
  assert.equal(ownMaster(s0.html, decor), false, "as it came in");
  assert.equal(ownMaster(s1.html, e.starts[s1.pptxLayout]?.decor || ""), true, "the second hides it in the file");
  assert.equal(ownMaster(s0.html.replace(/(data-oa-master="[^"]*"[^>]*?)>/, '$1 style="background:#00aa55">'), decor), true, "one changed");
  assert.equal(ownMaster(s0.html.split("\n").filter((l) => !/data-oa-master/.test(l)).join("\n"), decor), true, "taken off");
  // a box of the master with its words on the lines after its tag: a word changed there is its own too
  const box = (y) => `<body>\n  <div data-oa-master="master" data-oa-locked style="left:0">\n    <p>Annual report</p>\n    <p>${y}</p>\n  </div>\n  <h1>Words</h1>\n</body>`;
  assert.equal(ownMaster(box(2025), box(2025).replace("<h1>Words</h1>", "<h1>Other words</h1>")), false);
  assert.equal(ownMaster(box(2026), box(2025)), true, "2025 made 2026 in the master's box");
  const t = templateOut(d.template.manifest, (f) => kept.get(f) || null);
  const band = { kind: "shape", geom: "rect", x: 0, y: 0, w: 300, h: 47, fill: "#00aa55", master: "master-1" };
  const words = { kind: "text", style: "t-h2", x: 100, y: 300, w: 1200, h: 120, size: 48, paras: [{ runs: [{ text: "Words", size: 48 }] }] };
  const p = unzip(pptx({ title: "T", slides: [{ w: 1920, h: 1080, items: [band, words], ownMaster: true }, { w: 1920, h: 1080, items: [band, words] }], template: { ...t, on: d.slides.slice(0, 2).map((s) => t.layoutFor({ part: s.pptxLayout })) } }));
  const one = p["ppt/slides/slide1.xml"].toString(), two = p["ppt/slides/slide2.xml"].toString();
  assert.match(one, /<p:sld [^>]*showMasterSp="0"/);
  assert.match(one, /00AA55/i);
  assert.doesNotMatch(two, /showMasterSp|00AA55/i);
});
