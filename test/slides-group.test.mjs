// Several things picked on a slide (Shift-click) and grouped with ⌘G are one thing: one positioned box with them in it
// at their places, moved, sized and copied as one; ungrouped they are back where they were. PowerPoint out has the
// group as a group. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../viewer/board-source.js";
import { elementEdits, groupMany } from "../viewer/board-edits.js";
import { pptx } from "../lib/pptx.mjs";
import { unzip } from "../lib/zip.mjs";
import { readPptx } from "../lib/pptx-read.mjs";

const slide = (body) => `<!doctype html>\n<html lang="en">\n<head>\n<link rel="stylesheet" href="./theme.css">\n</head>\n<body class="slide">\n${body}\n</body>\n</html>\n`;
const apply = (text, { edits }) => B.applyEdits(text, edits).text;
const body = (text) => /<body[^>]*>([\s\S]*)<\/body>/.exec(text)[1].trim();

const PIC = `<img src="../assets/a.jpg" alt="" style="position: absolute; left: 200px; top: 300px; width: 400px; height: 200px">`;
const CAP = `<p class="t-body" style="position: absolute; left: 700px; top: 300px; width: 300px">Harbour at dawn</p>`;

test("⌘G with a picture and its words picked: one box at their place, each inside at the same spot; ungroup puts them back", () => {
  const t = slide(`<h2 class="t-h2">The coast</h2>\n${PIC}\n${CAP}`);
  const picks = [{ path: [2], rect: { x: 700, y: 300, w: 300, h: 60 } }, { path: [1], rect: { x: 200, y: 300, w: 400, h: 200 } }];
  const r = groupMany(t, picks);
  const g = apply(t, r);
  assert.match(g, /<div data-oa-group style="position: absolute; left: 200px; top: 300px; width: 800px; height: 200px">/);
  assert.match(g, /<img [^>]*left: 0%; top: 0%; width: 50%; height: 100%/);
  assert.match(g, /<p [^>]*left: 62\.5%; top: 0%; width: 37\.5%[^"]*">Harbour at dawn<\/p>/);
  assert.doesNotMatch(/<p [^>]*>Harbour/.exec(g)[0], /height/, "words keep their own height");
  assert.deepEqual(r.select, [1], "the group is selected, in the place of the frontmost");
  assert.equal(B.kids(B.nodeAt(B.parse(g), [])).length, 2, "the title and the group");
  // the group is one thing: ⌘D copies it whole, 40 px off
  const d = elementEdits(g, [1], "duplicate", { offset: 40 });
  const dd = apply(g, d);
  assert.match(dd, /left: 240px; top: 340px; width: 800px; height: 200px">\n<img[^>]*>\n<p[^>]*>Harbour at dawn/);
  assert.equal(dd.match(/Harbour at dawn/g).length, 2);
  // ungroup: back to px on the slide, where they were
  const u = apply(g, elementEdits(g, [1], "ungroup"));
  assert.match(u, /<img [^>]*left: 200px; top: 300px; width: 400px; height: 200px/);
  assert.match(u, /<p [^>]*left: 700px; top: 300px; width: 300px[^"]*">Harbour at dawn/);
  assert.doesNotMatch(u, /data-oa-group/);
});

test("⌘G on words in the flow wraps them where the first one was; things one inside another are refused", () => {
  const t = slide(`<h2 class="t-h2">Plan</h2>\n<p class="t-body">First</p>\n<p class="t-body">Second</p>\n<ul><li>Point</li></ul>`);
  const g = apply(t, groupMany(t, [{ path: [1] }, { path: [2] }]));
  assert.match(body(g), /^<h2[^>]*>Plan<\/h2>\n<div data-oa-group>\n<p class="t-body">First<\/p>\n<p class="t-body">Second<\/p>\n<\/div>\n<ul>/);
  assert.throws(() => groupMany(t, [{ path: [1] }, { path: [3, 0] }]), /same place/);
  assert.throws(() => groupMany(t, [{ path: [1] }]), /two or more/);
});

test("PowerPoint out: what was grouped is a group there (p:grpSp), and it comes back with all of it", () => {
  const txt = (s, x, group) => ({ kind: "text", x, y: 300, w: 300, h: 60, group, paras: [{ runs: [{ text: s, size: 32, color: "#152038", font: "Arial" }] }] });
  const box = (x, group) => ({ kind: "shape", geom: "rect", fill: "#c0502e", line: null, radius: 0, x, y: 500, w: 200, h: 100, group });
  const file = pptx({ w: 1920, h: 1080, slides: [{ items: [txt("Alone", 100), box(600, 1), txt("Harbour at dawn", 900, 1), box(1400, 2)] }] });
  const xml = unzip(file)["ppt/slides/slide1.xml"].toString();
  const grp = xml.match(/<p:grpSp>[\s\S]*?<\/p:grpSp>/g) || [];
  assert.equal(grp.length, 1, "one group: a lone one in its own group isn't one");
  assert.match(grp[0], /Harbour at dawn/);
  assert.equal((grp[0].match(/<p:sp>/g) || []).length, 2);
  assert.doesNotMatch(grp[0], /Alone/);
  assert.match(grp[0], /<a:off x="3810000" y="1905000"\/><a:ext cx="3810000" cy="1905000"\/><a:chOff x="3810000" y="1905000"\/><a:chExt cx="3810000" cy="1905000"\/>/);
  const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "every id once");
  const back = readPptx(file).slides[0].html;
  for (const w of ["Alone", "Harbour at dawn"]) assert.match(back, new RegExp(w));
});

test("⌘G inside a box that is itself placed: the group's left and top are from that box, not the slide", () => {
  const t = slide(`<div style="position: absolute; left: 100px; top: 50px; width: 1200px; height: 600px">\n<img src="../assets/a.jpg" alt="" style="position: absolute; left: 20px; top: 30px; width: 200px; height: 100px">\n<p style="position: absolute; left: 300px; top: 30px; width: 200px">Shed</p>\n</div>`);
  // where they show on the slide: the box's 100, 50 plus their own
  const g = apply(t, groupMany(t, [{ path: [0, 0], rect: { x: 120, y: 80, w: 200, h: 100 } }, { path: [0, 1], rect: { x: 400, y: 80, w: 200, h: 40 } }]));
  assert.match(g, /<div data-oa-group style="position: absolute; left: 20px; top: 30px; width: 480px; height: 100px">/);
});
