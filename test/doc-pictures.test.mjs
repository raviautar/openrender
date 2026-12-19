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

test("every picture a doc uploads is checked first", () => {
  const js = fs.readFileSync(new URL("../viewer/doc.js", import.meta.url), "utf8");
  assert.match(js, /async function upload\(file\) \{\s+file = await webPicture\(file\);/);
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
