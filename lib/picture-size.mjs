// How wide and high a picture is drawn, from the start of its file: PNG, JPEG (turned as a phone's photo says), GIF, WebP
// and SVG. Nothing is decoded and nothing in it runs. No dependencies.

import fs from "./files.mjs";
import { imageSize } from "./pptx.mjs";

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const HEAD = 512 * 1024;       // a JPEG's size stands after its thumbnail and its colour profile

// {w, h}, or null when the bytes don't say.
export function pictureSize(buf) {
  if (!buf || buf.length < 8) return null;
  let s = null;
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") s = webp(buf);
  else if (buf[0] === 0xff && buf[1] === 0xd8) { s = imageSize(buf); if (s && onItsSide(buf)) s = { w: s.h, h: s.w }; }
  else s = imageSize(buf) || svg(buf.toString("utf8", 0, 20000));
  return s && s.w > 0 && s.h > 0 ? { w: s.w, h: s.h } : null;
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

function svg(t) {
  const tag = /<svg\b[^>]*>/i.exec(t)?.[0];
  if (!tag) return null;
  const at = (k) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  const px = (v) => (/^\s*[\d.]+(px)?\s*$/.test(v || "") ? parseFloat(v) : 0), w = px(at("width")), h = px(at("height"));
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
