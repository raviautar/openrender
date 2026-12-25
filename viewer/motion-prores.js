// OpenRender motion: a picture with transparency as one frame of a video that editing programs read (ProRes 4444, laid
// out as SMPTE RDD 36 publishes it). Every frame stands on its own. Plain JavaScript, no imports: it runs in Node, on a
// page, and as a worker (it answers {n, w, h, bitmap | rgba} with {n, data}).
//
//   encodeFrame(rgba, w, h, {q}) -> the frame's bytes. rgba: 8 bits each, the colour not multiplied by the alpha, as
//   getImageData gives it. q: how coarse, 1 to 128; at 4 a colour is off by less than one step of the 256.
//
// The picture is cut in squares of 16 px, eight of them side by side a slice. A slice has its Y, Cb and Cr (full size
// each, 10 bits, BT.709) as cosine coefficients in blocks of 8 x 8, then its alpha as runs. Everything is coded with the
// two codes put together: Golomb-Rice for small numbers, exponential Golomb for big ones.

const SCAN = [0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
// Which code comes next, by the last number: [rice order, exponential order, zeros until it switches].
const code = (b) => [b >> 5, (b >> 2) & 7, (b & 3) + 1];
const FIRST = code(0xb8), DC = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70].map(code);
const RUN = [0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c].map(code);
const LEVEL = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c].map(code);
const WEIGHT = 4;                 // the matrix a decoder takes when none is sent: 4 everywhere
const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];
// Where a square's four blocks stand, in the order they are sent: across for Y, down for the colours.
const PLACE = [[0, 8, 128, 136], [0, 128, 8, 136]];

let out = new Uint8Array(1 << 20), at = 0, acc = 0, held = 0;
function room(n) { if (at + n > out.length) { const b = new Uint8Array(Math.max(out.length * 2, at + n)); b.set(out.subarray(0, at)); out = b; } }
function put(v, n) {
  if (n > 16) { put(v >>> 16, n - 16); v &= 0xffff; n = 16; }
  acc = (acc << n) | v; held += n;
  while (held >= 8) { held -= 8; out[at++] = (acc >>> held) & 255; }
  acc &= (1 << held) - 1;
}
function flush() { if (held) put(0, 8 - held); }
function number(v, [rice, exp, zeros]) {
  const from = zeros << rice;
  if (v < from) { const n = v >> rice; put(1, n + 1); if (rice) put(v & ((1 << rice) - 1), rice); return; }
  v -= from - (1 << exp);
  const e = 31 - Math.clz32(v);
  put(0, e - exp + zeros); put(v, e + 1);
}
const folded = (v) => (v < 0 ? -2 * v - 1 : 2 * v);

const D = new Float64Array(64);
function cosine() {
  for (let r = 0; r < 64; r += 8) step(r, 1);
  for (let c = 0; c < 8; c++) step(c, 8);
}
// Eight numbers, by Arai, Agui and Nakajima: what it leaves is each coefficient times a known factor, taken out with the
// quantiser.
function step(i, s) {
  const a0 = D[i], a1 = D[i + s], a2 = D[i + 2 * s], a3 = D[i + 3 * s], a4 = D[i + 4 * s], a5 = D[i + 5 * s], a6 = D[i + 6 * s], a7 = D[i + 7 * s];
  const b0 = a0 + a7, b7 = a0 - a7, b1 = a1 + a6, b6 = a1 - a6, b2 = a2 + a5, b5 = a2 - a5, b3 = a3 + a4, b4 = a3 - a4;
  const c0 = b0 + b3, c3 = b0 - b3, c1 = b1 + b2, c2 = b1 - b2, z1 = (c2 + c3) * 0.7071067811865476;
  D[i] = c0 + c1; D[i + 4 * s] = c0 - c1; D[i + 2 * s] = c3 + z1; D[i + 6 * s] = c3 - z1;
  const d0 = b4 + b5, d1 = b5 + b6, d2 = b6 + b7, z5 = (d0 - d2) * 0.3826834323650898, z2 = 0.541196100146197 * d0 + z5, z4 = 1.3065629648763766 * d2 + z5, z3 = d1 * 0.7071067811865476, e = b7 + z3, f = b7 - z3;
  D[i + 5 * s] = f + z2; D[i + 3 * s] = f - z2; D[i + s] = e + z4; D[i + 7 * s] = e - z4;
}

const px = [new Float64Array(2048), new Float64Array(2048), new Float64Array(2048)], alpha = new Uint8Array(2048), levels = new Int32Array(2048), share = new Float64Array(64);
let shareOf = 0;

// One component of a slice of n squares: how many bytes it took.
function component(P, n, places) {
  const from = at, blocks = n * 4;
  let some = false;
  levels.fill(0, 0, blocks * 64);
  for (let b = 0; b < blocks; b++) {
    const start = (b >> 2) * 256 + places[b & 3], first = P[start];
    let flat = true;
    for (let y = 0, k = 0; y < 8; y++) for (let x = 0, i = start + y * 16; x < 8; x++, k++) { const v = P[i + x]; D[k] = v; if (v !== first) flat = false; }
    // Seldom anything but flat in a picture with a clear background: then its first number says it all.
    if (flat) { levels[b] = Math.round(first * 64 * share[0]); continue; }
    cosine();
    for (let i = 0; i < 64; i++) { const v = D[SCAN[i]] * share[i], l = v < 0 ? -((0.5 - v) | 0) : (v + 0.5) | 0; if (l) { levels[i * blocks + b] = l; if (i) some = true; } }
  }
  room(blocks * 64 * 5 + 64);
  let last = levels[0], sign = 1, cb = DC[5];
  number(folded(last), FIRST);
  for (let b = 1; b < blocks; b++) {
    const d = levels[b] - last, c = folded(d * sign);
    number(c, cb);
    cb = DC[Math.min(c, 6)]; sign = d < 0 ? -1 : 1; last = levels[b];
  }
  if (some) {
    let run = 0, r = RUN[4], l = LEVEL[2];
    for (let i = blocks, end = blocks * 64; i < end; i++) {
      const v = levels[i];
      if (!v) { run++; continue; }
      const a = v < 0 ? -v : v;
      number(run, r); number(a - 1, l); put(v < 0 ? 1 : 0, 1);
      r = RUN[Math.min(run, 15)]; l = LEVEL[Math.min(a, 9)]; run = 0;
    }
  }
  flush();
  return at - from;
}
// The alpha row by row: how much each differs from the one before, and how often it stays.
function alphas(n) {
  const wide = n * 16;
  room(wide * 16 * 4 + 64);
  let last = 255, run = -1;
  const stay = () => { if (run > 0) { put(0, 1); put(run, run < 16 ? 4 : 15); } else if (run === 0) put(1, 1); };
  for (let y = 0; y < 16; y++) for (let x = 0; x < wide; x++) {
    const v = alpha[(x >> 4) * 256 + y * 16 + (x & 15)];
    if (v === last && run >= 0) { run++; continue; }
    stay();
    let d = (v - last) & 255;
    if (d >= 248) d -= 256;
    if (d < -8 || d > 8 || !d) { put(1, 1); put(d & 255, 8); } else { put(0, 1); put(Math.abs(d) - 1, 3); put(d < 0 ? 1 : 0, 1); }
    last = v; run = 0;
  }
  stay();
  flush();
}

// A slice of one colour all over is the same bytes each time.
let same = new Map();
function slice(rgba, w, h, mx, my, n, q) {
  const from = at, seen = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h), x0 = mx * 16, y0 = my * 16, one = seen[y0 * w + x0];
  let flat = true;
  for (let y = y0, end = Math.min(h, y0 + 16); flat && y < end; y++) for (let i = y * w + x0, stop = y * w + Math.min(w, x0 + n * 16); i < stop; i++) if (seen[i] !== one) { flat = false; break; }
  const key = flat ? one * 16 + n : 0;
  if (flat && same.has(key)) { const b = same.get(key); room(b.length); out.set(b, at); at += b.length; return b.length; }
  const [Y, B, R] = px;
  for (let s = 0; s < n; s++) {
    let sr = 0, sg = 0, sb = 0, k = 0, none = false;
    const o = s * 256;
    for (let y = 0; y < 16; y++) {
      const row = Math.min(h - 1, y0 + y) * w;
      for (let x = 0; x < 16; x++) {
        const i = (row + Math.min(w - 1, x0 + s * 16 + x)) * 4, a = rgba[i + 3];
        alpha[o + y * 16 + x] = a;
        if (a) { sr += rgba[i] * a; sg += rgba[i + 1] * a; sb += rgba[i + 2] * a; k += a; } else none = true;
      }
    }
    // What isn't seen at all has the colour of what is seen beside it, so no dark edge comes in when it is laid over something.
    const mr = k ? sr / k : 0, mg = k ? sg / k : 0, mb = k ? sb / k : 0;
    for (let y = 0; y < 16; y++) {
      const row = Math.min(h - 1, y0 + y) * w;
      for (let x = 0; x < 16; x++) {
        const i = (row + Math.min(w - 1, x0 + s * 16 + x)) * 4, p = o + y * 16 + x, hid = none && !rgba[i + 3], r = hid ? mr : rgba[i], g = hid ? mg : rgba[i + 1], b = hid ? mb : rgba[i + 2];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        Y[p] = l * (876 / 255) - 448; B[p] = (b - l) * (896 / 255 / 1.8556); R[p] = (r - l) * (896 / 255 / 1.5748);
      }
    }
  }
  room(8);
  const head = at;
  at += 8;
  const a = component(Y, n, PLACE[0]), b = component(B, n, PLACE[1]), c = component(R, n, PLACE[1]);
  alphas(n);
  out.set([8 << 3, q, a >> 8, a & 255, b >> 8, b & 255, c >> 8, c & 255], head);
  if (flat) { if (same.size > 400) same = new Map(); same.set(key, out.slice(from, at)); }
  return at - from;
}

export function encodeFrame(rgba, w, h, { q = 4 } = {}) {
  if (shareOf !== q) { shareOf = q; same = new Map(); for (let i = 0; i < 64; i++) { const s = SCAN[i]; share[i] = 4 / (8 * AAN[s >> 3] * AAN[s & 7] * WEIGHT * q); } }
  const across = Math.ceil(w / 16), down = Math.ceil(h / 16), rows = [];
  for (let x = 0, n = 8; x < across; x += n) { while (across - x < n) n >>= 1; rows.push([x, n]); }
  const count = rows.length * down, u16 = (v) => { out[at++] = v >> 8; out[at++] = v & 255; }, u32 = (v) => { u16(v >>> 16); u16(v & 0xffff); };
  at = 0; acc = 0; held = 0;
  room(64 + count * 2);
  u32(0); for (const c of "icpf") out[at++] = c.charCodeAt(0);
  // the frame's header: 20 bytes, version 1, who made it, the size, 4:4:4 and whole frames, BT.709 three times, 8 bits of alpha
  u16(20); u16(1); for (const c of "OpRn") out[at++] = c.charCodeAt(0);
  u16(w); u16(h); out.set([3 << 6, 0, 1, 1, 1, 1, 0, 0], at); at += 8;
  // the picture's: 8 bytes, its size, how many slices, eight squares to a slice
  const pic = at;
  out[at++] = 8 << 3; u32(0); u16(count); out[at++] = 3 << 4;
  let table = at;
  at += count * 2;
  for (let y = 0; y < down; y++) for (const [x, n] of rows) { const size = slice(rgba, w, h, x, y, n, q); out[table++] = size >> 8; out[table++] = size & 255; }
  const end = at;
  at = pic + 1; u32(end - pic);
  at = 0; u32(end);
  at = 0;
  return out.slice(0, end);
}

// As a worker. A bitmap is drawn here, so the page has nothing to wait for.
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  let c = null, g = null;
  addEventListener("message", (e) => {
    const { n, w, h, bitmap, rgba, q } = e.data;
    try {
      let px4 = rgba;
      if (bitmap) {
        if (!c || c.width !== w || c.height !== h) { c = new OffscreenCanvas(w, h); g = c.getContext("2d", { willReadFrequently: true }); }
        g.clearRect(0, 0, w, h); g.drawImage(bitmap, 0, 0, w, h); bitmap.close();
        px4 = g.getImageData(0, 0, w, h).data;
      }
      const data = encodeFrame(px4, w, h, { q });
      postMessage({ n, data }, [data.buffer]);
    } catch (err) { postMessage({ n, error: String(err?.message || err) }); }
  });
}
