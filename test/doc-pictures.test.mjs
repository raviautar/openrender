// Pictures going into a doc (viewer/doc-pictures.js): one only Safari shows goes in as a JPEG or PNG, or not at all.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openDoc, fire, tick } from "./doc-dom.mjs";
import { isMedia, webPicture } from "../viewer/doc-pictures.js";

const file = (name, type) => new File(["x"], name, { type });
const opens = async () => ({ naturalWidth: 10, naturalHeight: 10 });
const drawn = [];
const draw = async (_, type) => { drawn.push(type); return new Blob(["y"], { type }); };

test("a picture every browser shows goes in as it is", async () => {
  for (const [n, t] of [["a.png", "image/png"], ["a.jpg", "image/jpeg"], ["a.svg", "image/svg+xml"], ["a.webp", "image/webp"]]) {
    const f = file(n, t);
    assert.equal(await webPicture(f, { open: opens, draw }), f);
  }
  const v = file("a.mov", "video/quicktime");
  assert.equal(await webPicture(v, { open: () => { throw new Error("not asked"); } }), v);
  assert.deepEqual(drawn, []);
});

test("a HEIC goes in as a JPEG and a TIFF as a PNG where the browser can open them, with or without a type", async () => {
  for (const [n, t, name, type] of [["IMG 1.HEIC", "image/heic", "IMG 1.jpg", "image/jpeg"], ["IMG.heic", "", "IMG.jpg", "image/jpeg"], ["scan.tif", "image/tiff", "scan.png", "image/png"]]) {
    const f = await webPicture(file(n, t), { open: opens, draw });
    assert.deepEqual([f.name, f.type], [name, type]);
  }
});

test("a picture the browser can't open isn't added, and says what to do", async () => {
  const open = async () => { throw new Error("no"); };
  await assert.rejects(webPicture(file("a.heic", "image/heic"), { open }), /can't open HEIC pictures\. Save it as a JPEG or PNG/);
  await assert.rejects(webPicture(file("a.png", "image/png"), { open }), /doesn't open as a picture/);
  await assert.rejects(webPicture(file("a.tiff", "image/tiff"), { open: opens, draw: async () => null }), /TIFF/);
});

test("a paste of Excel's cells or Word's words with a picture of them beside is the words; a picture copied alone is the picture", async () => {
  const { wordsBeside } = await import("../viewer/doc-pictures.js"), of = (html, plain = "") => ({ getData: (t) => (t === "text/html" ? html : plain) });
  assert.ok(wordsBeside(of("<html><head><style>td{color:red}</style></head><body><table><!--StartFragment--><tr><td>5</td></tr></table></body></html>", "5")));
  assert.ok(wordsBeside(of('<p class="MsoNormal">Words</p>', "Words")));
  for (const alone of ['<meta charset="utf-8"><img src="https://example.com/a.png" alt="A tree">', '<html><body>\n<!--StartFragment--><img src="a.png"/><!--EndFragment-->\n</body></html>', ""]) assert.ok(!wordsBeside(of(alone, "photo.png")), alone);
});

test("every picture a doc uploads is checked first", () => {
  const js = fs.readFileSync(new URL("../viewer/doc.js", import.meta.url), "utf8");
  assert.match(js, /async function upload\(file\) \{\s+file = await webPicture\(file, /);
});

test("a photo that is more than the hosted site takes goes in as a JPEG that fits; what can't be made smaller isn't sent, and says so", async (t) => {
  const { mostFor, fitsHere, MOST_HOSTED } = await import("../viewer/import-kinds.js");
  const of = (n, name, type) => new File([new Uint8Array(n)], name, { type }), photo = of(7 << 20, "IMG_2031.jpg", "image/jpeg");
  const was = globalThis.fetch;
  t.after(() => { globalThis.fetch = was; });
  let hosted = true, asked = 0;
  globalThis.fetch = async (u) => { assert.equal(u, "/api/info"); asked++; return new Response(JSON.stringify({ hosted })); };
  const most = await mostFor(photo), sides = [];
  assert.equal(most, MOST_HOSTED);
  const smaller = async (_, type, side) => { sides.push(side); return new Blob([new Uint8Array(side > 2000 ? 5 << 20 : 2 << 20)], { type }); };
  const f = await webPicture(photo, { open: opens, draw: smaller, most });
  assert.deepEqual([f.name, f.type, f.size, sides], ["IMG_2031.jpg", "image/jpeg", 2 << 20, [3000, 2000]]);
  await fitsHere(f);
  await assert.rejects(webPicture(of(7 << 20, "party.gif", "image/gif"), { open: opens, draw: smaller, most }), /this picture is 7 MB, and one can be at most 4 MB here/);
  await assert.rejects(fitsHere(of(9 << 20, "walk.mp4", "video/mp4")), /takes files of up to 4 MB, and this one is 9 MB\. Make it shorter or smaller first/);
  await assert.rejects(fitsHere(of(9 << 20, "Report.docx", "")), /this one is 9 MB\. Make its pictures smaller first \(in Word/);
  await assert.rejects(fitsHere(of(9 << 20, "song.m4a", "")), /this one is 9 MB\. Make it shorter or smaller first/);
  hosted = false;
  assert.equal(await webPicture(photo, { open: opens, draw: smaller, most: await mostFor(photo) }), photo, "on a computer of his own it goes in as it is");
  asked = 0;
  assert.equal(await mostFor(of(10, "a.png", "image/png")), Infinity);
  assert.equal(asked, 0, "a small one asks nothing");
});

test("a deck and a whiteboard check a picture as a doc does, before it is sent", () => {
  const src = (n) => fs.readFileSync(new URL(`../viewer/${n}.js`, import.meta.url), "utf8");
  assert.match(src("slides"), /f = await \(await whenUsed\(MORE\(\)\)\)\.webPicture\(f, \{ most: await mostFor\(f\) \}\);\s+await fitsHere\(f\);/);
  assert.match(src("whiteboard"), /async upload\(file, ext = null\) \{\s+try \{ file = await webPicture\(file, \{ most: await mostFor\(file\) \}\); await fitsHere\(file\);/);
  assert.match(src("sheet-side"), /await fitsHere\(f\);/);
  assert.match(src("motion-media"), /file = await webPicture\(file, \{ most \}\); await fitsHere\(file\);/);
});

test("a dropped HEIC with no type is a picture; another file says so and doesn't open over the doc", async () => {
  assert.ok(isMedia({ name: "a.HEIC", type: "" }));
  assert.ok(!isMedia({ name: "a.pdf", type: "application/pdf" }));
  const d = openDoc("One\n");
  d.caret(0, 3);
  const e = fire(d.root, "drop", { dataTransfer: { files: [file("a.pdf", "application/pdf")] } });
  assert.ok(e.defaultPrevented);
  assert.match(d.said().join(), /Only pictures and videos/);
  fire(d.root, "drop", { dataTransfer: { files: [file("a.heic", "")] } });
  await tick(5);
  assert.match(d.md(), /!\[a\]\(assets\/a\.heic\)/);
});
