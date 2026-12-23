// A skipped slide goes out to PowerPoint as a hidden slide (show="0"), as PowerPoint keeps one, and comes back skipped:
// out and in again, a deck with a hidden slide is the same deck (WALKS.md 40). Before, the export left it out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pptx } from "../lib/pptx.mjs";
import { unzip } from "../lib/zip.mjs";
import { readPptx } from "../lib/pptx-read.mjs";

const text = (t) => ({ kind: "text", x: 100, y: 100, w: 800, h: 100, paras: [{ runs: [{ text: t, size: 40, color: "#152038", font: "Arial" }] }] });

test("a skipped slide is written hidden and read back skipped, in its place", () => {
  const body = pptx({ w: 1920, h: 1080, slides: [{ items: [text("One")] }, { items: [text("Two, hidden")], skip: true }, { items: [text("Three")] }] });
  const parts = unzip(body);
  assert.match(parts["ppt/slides/slide2.xml"].toString(), /<p:sld [^>]*show="0"/);
  assert.doesNotMatch(parts["ppt/slides/slide1.xml"].toString(), /show="0"/);
  const back = readPptx(body);
  assert.deepEqual(back.slides.map((s) => !!s.skip), [false, true, false]);
  assert.match(back.slides[1].html, /Two, hidden/);
});
