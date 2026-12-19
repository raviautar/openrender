// OpenRender: pieces cut out of a PNG (a browser's screenshot), for the pictures in a PowerPoint (lib/slides-export.mjs).
// 8-bit, not interlaced, as browsers write them. No dependencies.

import zlib from "node:zlib";
import { readPng, unfilter } from "./pdf-images.mjs";

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
// Rows of pixels (4 bytes each: red, green, blue, alpha) as a PNG.
export function writePng(px, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h), stride = w * 4;
  for (let y = 0; y < h; y++) {
    // Each row as what changed from the one above: flat areas pack well.
    const at = y * (stride + 1), row = y * stride;
    raw[at] = y ? 2 : 0;
    for (let i = 0; i < stride; i++) raw[at + 1 + i] = y ? px[row + i] - px[row - stride + i] : px[row + i];
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// {w, h, px} of a PNG: 4 bytes a pixel.
export function pixels(buf) {
  const p = readPng(buf), ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[p.colorType];
  const px = unfilter(zlib.inflateSync(p.idat), p.w, p.h, ch);
  if (ch === 4) return { w: p.w, h: p.h, px };
  const out = Buffer.alloc(p.w * p.h * 4);
  for (let i = 0, j = 0; j < out.length; i += ch, j += 4) {
    out[j] = px[i]; out[j + 1] = ch > 2 ? px[i + 1] : px[i]; out[j + 2] = ch > 2 ? px[i + 2] : px[i];
    out[j + 3] = ch === 2 ? px[i + 1] : 255;
  }
  return { w: p.w, h: p.h, px: out };
}

// The part x, y, w, h of it as a PNG, with its see-through edges cut off: {png, x, y, w, h}, or null when there is
// nothing in it.
export function cutOut(img, x, y, w, h) {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(img.w, Math.round(x + w)), y1 = Math.min(img.h, Math.round(y + h));
  let l = x1, t = y1, r = x0 - 1, b = y0 - 1;
  for (let j = y0; j < y1; j++) for (let i = x0, k = (j * img.w + x0) * 4 + 3; i < x1; i++, k += 4) if (img.px[k]) { if (i < l) l = i; if (i > r) r = i; if (j < t) t = j; if (j > b) b = j; }
  if (r < l || b < t) return null;
  const cw = r - l + 1, chh = b - t + 1, px = Buffer.alloc(cw * chh * 4);
  for (let j = 0; j < chh; j++) img.px.copy(px, j * cw * 4, ((t + j) * img.w + l) * 4, ((t + j) * img.w + l + cw) * 4);
  return { png: writePng(px, cw, chh), x: l, y: t, w: cw, h: chh };
}

// Chrome never takes its picture of a window lower than about 120 pixels: it waits for good. So a small thing is taken in a
// bigger window, {w, h}, and cut out of the picture's corner: crop(png, w, h, the picture's pixels to one of the page).
const LEAST = 200;
export const roomFor = (w, h) => ({ w: Math.max(w, LEAST), h: Math.max(h, LEAST) });
export function crop(buf, w, h, scale = 1) {
  const img = pixels(buf), cw = Math.min(img.w, Math.round(w * scale)), ch = Math.min(img.h, Math.round(h * scale));
  if (cw === img.w && ch === img.h) return buf;
  const px = Buffer.alloc(cw * ch * 4);
  for (let j = 0; j < ch; j++) img.px.copy(px, j * cw * 4, j * img.w * 4, (j * img.w + cw) * 4);
  return writePng(px, cw, ch);
}
