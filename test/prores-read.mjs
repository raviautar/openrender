// A reader for the pictures viewer/motion-prores.js writes and the file viewer/motion-mov.js puts them in: written on its
// own from SMPTE RDD 36 and the QuickTime file format, so a test doesn't believe the writer.
//   readFrame(bytes) -> {w, h, rgba}      readMov(bytes) -> {w, h, seconds, frames: [bytes], sound: Int16Array | null, rate}

const SCAN = [0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const RUN = [0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c], LEVEL = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c], DC = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70];
const COS = Array.from({ length: 64 }, (_, i) => { const u = i >> 3, x = i & 7; return (u ? 1 : Math.SQRT1_2) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16); });

function bits(b, from, to) {
  let at = from * 8;
  const end = to * 8, one = () => (at < end ? (b[at >> 3] >> (7 - (at++ & 7))) & 1 : (at++, 0)), take = (n) => { let v = 0; while (n--) v = v * 2 + one(); return v; };
  const rest = () => { for (let i = at; i < end; i++) if ((b[i >> 3] >> (7 - (i & 7))) & 1) return true; return false; };
  const number = (code) => { const most = code & 3, exp = (code >> 2) & 7, rice = code >> 5; let z = 0; while (!one()) { if (++z > 40) throw new Error("not a number"); } if (z <= most) return z * 2 ** rice + take(rice); const n = z - most - 1 + exp; return 2 ** n + take(n) - 2 ** exp + (most + 1) * 2 ** rice; };
  return { one, take, rest, number, get over() { return at > end; } };
}
const unfold = (v) => (v & 1 ? -(v + 1) / 2 : v / 2);

export function readFrame(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (d.getUint32(0) !== b.length || Buffer.from(b.subarray(4, 8)).toString("latin1") !== "icpf") throw new Error("not a frame");
  const head = d.getUint16(8), w = d.getUint16(16), h = d.getUint16(18), kind = b[20] >> 6, deep = b[25] & 15;
  if (kind !== 3 || deep !== 1 || b[27] & 3) throw new Error("not 4:4:4 with 8 bits of alpha and the usual matrix");
  let at = 8 + head;
  const pic = at, slices = d.getUint16(at + 5), big = 1 << ((b[at + 7] >> 4) & 3);
  if (d.getUint32(at + 1) !== b.length - pic) throw new Error("the picture's size is wrong");
  at += b[at] >> 3;
  const sizes = Array.from({ length: slices }, (_, i) => d.getUint16(at + i * 2)), across = Math.ceil(w / 16), rgba = new Uint8ClampedArray(w * h * 4);
  at += slices * 2;
  let mx = 0, my = 0;
  for (const size of sizes) {
    let n = big;
    while (across - mx < n) n >>= 1;
    const hs = b[at] >> 3, q = b[at + 1], len = [d.getUint16(at + 2), d.getUint16(at + 4), d.getUint16(at + 6)];
    let p = at + hs;
    const planes = len.map((l, c) => { const r = plane(bits(b, p, p + l), n, q, c); p += l; return r; }), A = alpha(bits(b, p, at + size), n);
    for (let y = 0; y < 16 && my * 16 + y < h; y++) for (let x = 0; x < n * 16 && mx * 16 + x < w; x++) {
      const i = ((my * 16 + y) * w + mx * 16 + x) * 4, k = y * n * 16 + x, Y = (planes[0][k] - 64) / 876, B = ((planes[1][k] - 512) / 896) * 1.8556, R = ((planes[2][k] - 512) / 896) * 1.5748, r = Y + R, bl = Y + B;
      rgba[i] = r * 255; rgba[i + 1] = ((Y - 0.2126 * r - 0.0722 * bl) / 0.7152) * 255; rgba[i + 2] = bl * 255; rgba[i + 3] = A[k];
    }
    at += size; mx += n;
    if (mx >= across) { mx = 0; my++; }
  }
  if (at !== b.length) throw new Error("bytes are left over");
  return { w, h, rgba };
}
function plane(s, n, q, c) {
  const blocks = n * 4, F = Array.from({ length: blocks }, () => new Float64Array(64)), out = new Float64Array(blocks * 64);
  let dc = unfold(s.number(0xb8)), code = 5, sign = 1;
  F[0][0] = dc;
  for (let i = 1; i < blocks; i++) { code = s.number(DC[Math.min(code, 6)]); const v = unfold(code) * sign; dc += v; if (code) sign = v < 0 ? -1 : 1; else sign = 1; F[i][0] = dc; }
  for (let pos = blocks - 1, run = 4, level = 2; s.rest();) {
    run = s.number(RUN[Math.min(run, 15)]); pos += run + 1;
    if (pos >= blocks * 64) throw new Error("more numbers than a slice has");
    level = s.number(LEVEL[Math.min(level, 9)]) + 1;
    F[pos % blocks][SCAN[Math.floor(pos / blocks)]] = s.one() ? -level : level;
  }
  if (s.over) throw new Error("a part of a slice ends too soon");
  F.forEach((f, i) => {
    const m = i >> 2, k = i & 3, bx = m * 16 + (c ? (k >> 1) * 8 : (k & 1) * 8), by = c ? (k & 1) * 8 : (k >> 1) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let v = 0; for (let u = 0; u < 64; u++) if (f[u]) v += f[u] * 4 * q / 8 * COS[(u >> 3) * 8 + y] * COS[(u & 7) * 8 + x]; out[(by + y) * n * 16 + bx + x] = 2 * (v + 256); }
  });
  return out;
}
function alpha(s, n) {
  const out = new Uint8Array(n * 256);
  let v = 255, i = 0;
  while (i < out.length) {
    if (s.one()) v = (v + s.take(8)) & 255; else { const a = s.take(3) + 1; v = (v + (s.one() ? -a : a)) & 255; }
    out[i++] = v;
    if (i >= out.length && !s.rest()) break;
    let run = 0;
    if (!s.one()) { run = s.take(4); if (!run) run = s.take(11); }
    while (run--) out[i++] = v;
  }
  if (i !== out.length || s.over) throw new Error("the alpha doesn't fill its slice");
  return out;
}

export function readMov(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), boxes = (from, to) => { const out = {}; for (let at = from; at < to;) { let size = d.getUint32(at), skip = 8; const type = Buffer.from(b.subarray(at + 4, at + 8)).toString("latin1"); if (size === 1) { size = Number(d.getBigUint64(at + 8)); skip = 16; } if (size < 8 || at + size > to) throw new Error(`${type} doesn't fit`); (out[type] ||= []).push([at + skip, at + size]); at += size; } return out; };
  const top = boxes(0, b.length), inside = ([f, t]) => boxes(f, t);
  if (Buffer.from(b.subarray(8, 12)).toString() !== "qt  ") throw new Error("not a QuickTime file");
  const out = { frames: [], sound: null, seconds: 0 };
  for (const trak of inside(top.moov[0]).trak) {
    const mdia = inside(inside(trak).mdia[0]), stbl = inside(inside(mdia.minf[0]).stbl[0]), at = (k) => stbl[k][0][0], scale = d.getUint32(mdia.mdhd[0][0] + 12), long = d.getUint32(mdia.mdhd[0][0] + 16);
    const one = d.getUint32(at("stsz") + 4), count = d.getUint32(at("stsz") + 8), size = (i) => one || d.getUint32(at("stsz") + 12 + i * 4), sets = Array.from({ length: d.getUint32(at("stsc") + 4) }, (_, i) => [0, 4].map((o) => d.getUint32(at("stsc") + 8 + i * 12 + o))), chunks = d.getUint32(at("stco") + 4), parts = [];
    let s = 0;
    for (let c = 1; c <= chunks; c++) { let p = d.getUint32(at("stco") + 4 + c * 4); const n = sets.filter(([f]) => f <= c).pop()[1]; if (one) { parts.push(b.subarray(p, p + n * one)); s += n; } else for (let k = 0; k < n; k++) { parts.push(b.subarray(p, p + size(s))); p += size(s++); } }
    if (s !== count) throw new Error("the chunks don't hold what the sizes say");
    const type = Buffer.from(b.subarray(at("stsd") + 12, at("stsd") + 16)).toString();
    if (type === "ap4h") { Object.assign(out, { frames: parts, w: d.getUint16(at("stsd") + 40), h: d.getUint16(at("stsd") + 42), seconds: long / scale }); }
    if (type === "sowt") { const all = Buffer.concat(parts); out.sound = new Int16Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length)); out.rate = scale; }
  }
  return out;
}
