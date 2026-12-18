// The whole-design PDF (lib/pdf-images.mjs): PNG captures become one PDF page each, at their own size.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { pdfOfPngs } from "../lib/pdf-images.mjs";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
// A w×h PNG, RGB (colorType 2) or RGBA (6), one solid colour.
function png(w, h, rgba) {
  const ch = rgba.length, ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ch === 4 ? 6 : 2;
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0; i < ch; i++) raw[y * (w * ch + 1) + 1 + x * ch + i] = rgba[i];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("one PDF page per capture, sized at 96 dpi", () => {
  const pdf = pdfOfPngs([{ png: png(400, 200, [255, 0, 0]) }, { png: png(80, 120, [0, 0, 255, 128]) }], { title: "My design" });
  const s = pdf.toString("latin1");
  assert.ok(s.startsWith("%PDF-1."));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  assert.equal((s.match(/\/Type \/Page\b(?!s)/g) || []).length, 2);
  assert.match(s, /\/MediaBox \[0 0 300 150\]/);
  assert.match(s, /\/MediaBox \[0 0 60 90\]/);
  assert.match(s, /\/SMask/, "the see-through capture keeps its alpha");
  assert.match(s, /My design/);
});
