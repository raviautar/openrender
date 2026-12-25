// How wide and high a picture is drawn, from the start of its file: PNG, JPEG (turned as a phone's photo says), GIF, WebP,
// AVIF, BMP and SVG. Nothing is decoded and nothing in it runs. No dependencies.
//
// pictureKind(buf)   what it is by its bytes, whatever its name says: "png", "jpg", "gif", "webp", "avif", "bmp", "svg",
//                    "heic" (which only Safari shows) or null
// pictureCut(buf)    whether its end is missing: a download or a copy that stopped halfway

import fs from "./files.mjs";
import { imageSize } from "./pptx.mjs";
import { kindOf, HEAD as HEAD_KIND } from "./file-kind.mjs";

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const HEAD = 512 * 1024;       // a JPEG's size stands after its thumbnail and its colour profile

// {w, h}, or null when the bytes don't say.
export function pictureSize(buf) {
  if (!buf || buf.length < 8) return null;
  let s = null;
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") s = webp(buf);
  else if (buf[0] === 0xff && buf[1] === 0xd8) { s = imageSize(buf); if (s && onItsSide(buf)) s = { w: s.h, h: s.w }; }
  else s = imageSize(buf) || avif(buf) || bmp(buf) || svg(textOf(buf));
  return s && s.w > 0 && s.h > 0 ? { w: s.w, h: s.h } : null;
}

const textOf = (b) => (b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le", 0, 200000) : b.toString("utf8", 0, 200000));

const KINDS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/heic": "heic" };
export function pictureKind(buf) {
  if (!buf || buf.length < 12) return null;
  return KINDS[kindOf(buf.subarray(0, HEAD_KIND)).type] || (bmp(buf) ? "bmp" : /<(\w+:)?svg\b/i.test(textOf(buf)) ? "svg" : null);
}

export function pictureCut(buf) {
  const k = pictureKind(buf);
  if (k === "png") return buf.lastIndexOf("IEND") < 0;
  if (k === "webp") return buf.readUInt32LE(4) + 8 > buf.length + 1;
  if (k !== "jpg") return false;
  // past its first parts (a thumbnail in one has an end of its own) to where the picture starts, then its end
  let p = 2;
  while (p + 4 < buf.length && buf[p] === 0xff && buf[p + 1] !== 0xda) p += 2 + buf.readUInt16BE(p + 2);
  return p >= buf.length || (buf[p] === 0xff && buf.indexOf(Buffer.from([0xff, 0xd9]), p) < 0);
}

// The size of a picture's file, or null.
export function pictureSizeAt(file) {
  if (!PICTURE.test(file)) return null;
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(Math.min(HEAD, fs.fstatSync(fd).size));
    return pictureSize(buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)));
  } catch { return null; } finally { if (fd != null) fs.closeSync(fd); }
}

function webp(b) {
  const kind = b.toString("latin1", 12, 16);
  if (b.length < 30) return null;
  if (kind === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8L") { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 }; }
  return kind === "VP8 " ? { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null;
}

// An AVIF holds more than one picture (its see-through part, a small one): the biggest is it. irot: a quarter turned.
function avif(b) {
  if (kindOf(b.subarray(0, 128)).type !== "image/avif") return null;
  const head = b.subarray(0, 1 << 16), turned = head.indexOf("irot");
  let best = null;
  for (let i = head.indexOf("ispe"); i >= 0 && i + 16 <= head.length; i = head.indexOf("ispe", i + 4)) {
    const s = { w: head.readUInt32BE(i + 8), h: head.readUInt32BE(i + 12) };
    if (!best || s.w * s.h > best.w * best.h) best = s;
  }
  return best && turned > 0 && head[turned + 4] & 1 ? { w: best.h, h: best.w } : best;
}

function bmp(b) {
  if (b.length < 26 || b.toString("latin1", 0, 2) !== "BM" || b.readUInt32LE(6) !== 0) return null;
  return b.readUInt32LE(14) === 12 ? { w: b.readUInt16LE(18), h: b.readUInt16LE(20) } : { w: b.readInt32LE(18), h: Math.abs(b.readInt32LE(22)) };
}

const UNIT = { "": 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 9.6 / 2.54 };
function svg(t) {
  const tag = /<(?:\w+:)?svg\b[^>]*>/i.exec(t)?.[0];
  if (!tag) return null;
  const at = (k) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  const px = (v) => { const m = /^\s*([\d.]+(?:e[+-]?\d+)?)(px|pt|pc|in|cm|mm)?\s*$/i.exec(v || ""); return m ? parseFloat(m[1]) * UNIT[(m[2] || "").toLowerCase()] : 0; }, w = px(at("width")), h = px(at("height"));
  const [, , vw, vh] = (at("viewBox") || "").trim().split(/[\s,]+/).map(Number), ratio = vw > 0 && vh > 0 ? vw / vh : 0;
  if (w && h) return { w, h };
  if (!ratio) return null;
  return w ? { w, h: w / ratio } : h ? { w: h * ratio, h } : { w: vw, h: vh };
}

// A photo whose EXIF says it is shown a quarter turned (orientation 5 to 8).
function onItsSide(b) {
  for (let p = 2; p + 10 < b.length && b[p] === 0xff && b[p + 1] !== 0xda; p += 2 + b.readUInt16BE(p + 2)) {
    if (b[p + 1] !== 0xe1 || b.toString("latin1", p + 4, p + 8) !== "Exif") continue;
    const t = p + 10, le = b.toString("latin1", t, t + 2) === "II";
    const n16 = (i) => (i + 2 > b.length ? 0 : le ? b.readUInt16LE(i) : b.readUInt16BE(i)), n32 = (i) => (i + 4 > b.length ? 0 : le ? b.readUInt32LE(i) : b.readUInt32BE(i));
    const dir = t + n32(t + 4);
    for (let k = 0, n = Math.min(64, n16(dir)); k < n; k++) if (n16(dir + 2 + k * 12) === 0x0112) return n16(dir + 10 + k * 12) >= 5;
    return false;
  }
  return false;
}
