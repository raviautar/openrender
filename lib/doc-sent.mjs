// OpenRender docs: the pictures of a doc's diagrams and charts that the page which asks for an export (or for slides) drew
// itself and sends along, for a server without a browser (the hosted site). No dependencies.
//
//   pictures: [{code, svg, w, h}]     a diagram: its code, and its drawing
//             [{text, png, w, h}]     a chart or a diagram for Word: the block's text, and a PNG as base64
//
//   sentPictures(pictures, blocks) -> {svgs: Map(code -> {svg, w, h}), pngs: Map(text -> {png, w, h})}
//       only those of diagrams and charts that are in these blocks, and only what is a picture. An SVG is shown as an
//       image (doc-art.js artHtml, a deck's asset), so nothing in it runs or loads.
//
// What is sent is the person's own drawing of their own doc, for a file or a deck that is theirs: it is never kept and
// never shown for another request.

import { isArt, readArt } from "../viewer/doc-art.js";

export const MAX_SENT = 60;
const MAX_SVG = 4 << 20, MAX_PNG = 8 << 20, MAX_SIDE = 20000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const side = (v) => (Number.isFinite(v) && v >= 1 && v <= MAX_SIDE ? v : null);

function pngOf(v) {
  if (typeof v !== "string" || v.length > MAX_PNG * 1.4) return null;
  const b = Buffer.from(v, "base64");
  if (b.length < 33 || b.length > MAX_PNG || !b.subarray(0, 8).equals(PNG) || b.toString("latin1", 12, 16) !== "IHDR") return null;
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  return side(w) && side(h) && b.toString("latin1", b.length - 8, b.length - 4) === "IEND" ? b : null;
}

export function sentPictures(pictures, blocks) {
  const svgs = new Map(), pngs = new Map();
  if (!Array.isArray(pictures) || !pictures.length) return { svgs, pngs };
  const arts = blocks.filter(isArt), codes = new Set(arts.filter((b) => b.type === "diagram").map((b) => readArt(b).code)), texts = new Set(arts.map((b) => b.text));
  for (const p of pictures.slice(0, MAX_SENT)) {
    const w = side(p?.w), h = side(p?.h);
    if (!w || !h) continue;
    if (typeof p.svg === "string" && codes.has(p.code) && p.svg.length <= MAX_SVG && /^\s*<svg[\s>]/.test(p.svg) && /<\/svg>\s*$/.test(p.svg)) svgs.set(p.code, { svg: p.svg, w, h });
    const png = p.png != null && texts.has(p.text) ? pngOf(p.png) : null;
    if (png) pngs.set(p.text, { png, w, h });
  }
  return { svgs, pngs };
}

// The diagrams that go out as their code because nobody drew them, as an export's header lists them (design-files.mjs):
// [{what, why}]. has(block): whether it has its picture.
export function undrawnDiagrams(blocks, has, nameOf) {
  return blocks.filter((b) => b.type === "diagram" && readArt(b).code.trim() && !has(b))
    .map((b) => ({ what: `The drawing of “${nameOf(b).slice(0, 80)}”`, why: "there was no browser to draw it, so its code is in the file instead" }));
}
