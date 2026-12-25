// A PowerPoint file's own masters and layouts kept with the deck made of it (lib/pptx-template.mjs) and written into the
// PowerPoint that goes out; a slide made later by one of those layouts' names (viewer/deck-ops.js). The fixture is
// test/fixtures/every-kind.pptx (made for the tests, no one's own deck), with PowerPoint's eleven standard layouts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { unzip } from "../lib/zip.mjs";
import { readPptx } from "../lib/pptx-read.mjs";
import { templateOut } from "../lib/pptx-template.mjs";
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
