// OpenRender motion: frames as an animated GIF (GIF89a). Plain JavaScript, no imports, runs in Node and browsers.
//
//   createGif({w, h, loop, colours, dither})   {frame(rgba, ms), finish()}; finish gives the file as parts for a Blob
//     loop     0 for ever, n to repeat n times, -1 to play once
//     colours  the most a frame may have, 2 to 256, with see-through counted as one
//     dither   mixes dots of near colours where a frame has more colours than fit
//
// The same frames give the same file. Frames are solid: alpha is not read. A frame's pixels are copied.

const SOLID = 0xff000000, MANY = 32768;
const SHORTEST = 2; // hundredths of a second; browsers slow a frame down that is shorter

// The 8 by 8 Bayer pattern, -0.5 to 0.5, three times over. A place in it is three digits, one for the pixel in its 2 by 2,
// its 4 by 4 and its 8 by 8; each turn starts with another digit, so the three say nothing about each other.
const DOTS = [[0, 1, 2], [1, 2, 0], [2, 0, 1]].map((turn) => Float32Array.from({ length: 64 }, (_, i) => { const y = i >> 3, q = (i & 7) ^ y; let v = 0; for (const b of turn) v = (v << 2) | (((q >> b) & 1) << 1) | ((y >> b) & 1); return (v + 0.5) / 64 - 0.5; }));
const [D1, D2, D3] = DOTS;

// Colours to numbers: an open hash table that grows. A colour is never 0, its alpha is 255.
class Colours {
  constructor() { this.make(12); }
  make(bits) { this.bits = bits; this.shift = 32 - bits; this.keys = new Uint32Array(1 << bits); this.vals = new Int32Array(1 << bits); this.n = 0; }
  clear() { this.keys.fill(0); this.vals.fill(0); this.n = 0; }
  // Where a colour is. A new one is added with 0.
  slot(c) {
    const keys = this.keys, mask = keys.length - 1;
    let s = Math.imul(c, 0x9e3779b1) >>> this.shift;
    while (keys[s] !== c) {
      if (keys[s] === 0) {
        if (this.n * 2 >= keys.length) { this.grow(); return this.slot(c); }
        keys[s] = c; this.n++;
        return s;
      }
      s = (s + 1) & mask;
    }
    return s;
  }
  grow() { const { keys, vals } = this; this.make(this.bits + 1); for (let i = 0; i < keys.length; i++) if (keys[i]) { const s = this.slot(keys[i]); this.vals[s] = vals[i]; } }
}

export function createGif({ w, h, loop = 0, colours = 256, dither = true }) {
  const most = Math.max(2, Math.min(256, Math.round(colours) || 256)), parts = [], seen = new Colours(), near = new Colours();
  const indexes = new Uint8Array(w * h), lzw = createLzw();
  // under is what the file shows so far, shown is on screen from hundredth `from` on and not written yet, and waiting
  // came too soon after it: it goes on screen when shown has had its shortest time, unless a later frame takes its place.
  let time = 0, from = 0, under = null, shown = null, waiting = null;

  return {
    frame(rgba, ms) {
      if (rgba.length !== w * h * 4) throw new Error(`A frame of this GIF is ${w} by ${h} pixels, and this one isn't.`);
      const pic = copy(rgba), start = Math.round(time / 10);
      time += Math.max(0, Number(ms) || 0);
      if (!shown) { shown = pic; return; }
      if (same(pic, waiting || shown)) return;
      if (waiting && start > from + SHORTEST) { put(waiting, from + SHORTEST); waiting = null; }
      if (start - from >= SHORTEST && !waiting) put(pic, start);
      else waiting = pic;
    },
    finish() {
      if (!shown) throw new Error("There is no GIF to save: not one frame was made.");
      const end = Math.max(Math.round(time / 10), SHORTEST);
      if (waiting) {
        // With no time left for both, the last frame is the one to see.
        if (end - from >= SHORTEST * 2) put(waiting, from + SHORTEST); else shown = waiting;
        waiting = null;
      }
      // What the last frame needs beyond the end comes off the nearest frame before it that has it to spare.
      let short = SHORTEST - (end - from);
      write(shown, Math.max(SHORTEST, end - from));
      for (let i = parts.length - 2; short > 0 && i >= 0; i--) { const p = parts[i], had = p[4] | (p[5] << 8), less = Math.min(short, had - SHORTEST); p[4] = (had - less) & 255; p[5] = (had - less) >> 8; short -= less; }
      shown = null;
      const head = [71, 73, 70, 56, 57, 97, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0];
      if (loop >= 0) head.push(33, 255, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, loop & 255, (loop >> 8) & 255, 0);
      return [Uint8Array.from(head), ...parts, Uint8Array.of(0x3b)];
    },
  };

  function copy(rgba) {
    const out = new Uint32Array(w * h);
    if (rgba.byteOffset % 4) new Uint8Array(out.buffer).set(rgba); else out.set(new Uint32Array(rgba.buffer, rgba.byteOffset, w * h));
    for (let i = 0; i < out.length; i++) out[i] |= SOLID;
    return out;
  }
  function same(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function put(pic, at) { if (same(pic, shown)) return; write(shown, at - from); shown = pic; from = at; }

  // A frame is the rectangle that changed. A wait too long for one frame goes on in frames that change nothing.
  function write(pic, wait) {
    for (let left = wait; left > 0;) { const now = left > 65535 ? 65000 : left; parts.push(picture(pic, now)); under = pic; left -= now; }
  }

  function picture(pic, wait) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1, changed = 0;
    if (!under) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; changed = w * h; }
    else for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (pic[i] !== under[i]) { changed++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (!changed) x0 = y0 = x1 = y1 = 0;
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1, clear = changed < fw * fh, pal = paint(pic, x0, y0, x1, y1, changed, most - (clear ? 1 : 0)), n = pal.length / 3;
    let bits = 1;
    while (1 << bits < n + (clear ? 1 : 0)) bits++;
    const data = lzw(indexes, fw * fh, Math.max(2, bits)), out = new Uint8Array(18 + (3 << bits) + data.length);
    out.set([33, 0xf9, 4, 4 | (clear ? 1 : 0), wait & 255, wait >> 8, clear ? n : 0, 0, 44, x0 & 255, x0 >> 8, y0 & 255, y0 >> 8, fw & 255, fw >> 8, fh & 255, fh >> 8, 0x80 | (bits - 1)]);
    out.set(pal, 18);
    out.set(data, 18 + (3 << bits));
    return out;
  }

  // The rectangle as palette indexes, and the palette. What didn't change is the index after the palette's last.
  function paint(pic, x0, y0, x1, y1, changed, limit) {
    seen.clear();
    let last = 0, s = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
      const c = pic[i];
      if (under && c === under[i]) continue;
      if (c !== last) { s = seen.slot(c); last = c; }
      seen.vals[s]++;
    }
    const exact = seen.n <= limit, { pal, spread } = exact ? list(seen) : reduce(seen, changed, limit), clear = pal.length / 3;
    const vals = seen.vals, find = exact ? null : nearest(pal), fine = exact ? null : cells(spread);
    near.clear();
    last = 0;
    let o = 0, b = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
      const c = pic[i];
      if (under && c === under[i]) { indexes[o++] = clear; continue; }
      if (c !== last) { s = seen.slot(c); b = vals[s]; last = c; }
      if (exact || fine[b] < 0) { indexes[o++] = b; continue; }
      // A dot moves the colour along each of the box's three directions. The place in the pattern is the pixel's on the
      // whole picture, so dots stay where they are from frame to frame.
      let r = c & 255, g = (c >> 8) & 255, u = (c >> 16) & 255;
      if (dither) {
        const d = ((y & 7) << 3) | (x & 7), k = b * 9, d1 = D1[d], d2 = D2[d], d3 = D3[d];
        r = byte(r + spread[k] * d1 + spread[k + 3] * d2 + spread[k + 6] * d3);
        g = byte(g + spread[k + 1] * d1 + spread[k + 4] * d2 + spread[k + 7] * d3);
        u = byte(u + spread[k + 2] * d1 + spread[k + 5] * d2 + spread[k + 8] * d3);
      }
      const low = fine[b], mid = (low + 1) >> 1;
      r = (r & ~low) | mid; g = (g & ~low) | mid; u = (u & ~low) | mid;
      const t = near.slot((SOLID | (u << 16) | (g << 8) | r) >>> 0);
      if (!near.vals[t]) near.vals[t] = find(r, g, u) + 1;
      indexes[o++] = near.vals[t] - 1;
    }
    return pal;
  }
}

const byte = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);

// How exactly a box's colours are looked up, as the low bits that don't count: a wide box can do with less, and that
// saves most of the searching. -1 is a box of one colour, which needs no looking up.
function cells(spread) {
  return Int32Array.from({ length: spread.length / 9 }, (_, b) => { const wide = Math.hypot(spread[b * 9], spread[b * 9 + 1], spread[b * 9 + 2]); return wide >= 24 ? 7 : wide >= 8 ? 3 : wide >= 4 ? 1 : wide > 0 ? 0 : -1; });
}

// Every colour its own place. seen then holds the places.
function list(seen) {
  const { keys, vals } = seen, pal = new Uint8Array(seen.n * 3);
  let n = 0;
  for (let s = 0; s < keys.length; s++) if (keys[s]) { pal[n * 3] = keys[s]; pal[n * 3 + 1] = keys[s] >> 8; pal[n * 3 + 2] = keys[s] >> 16; vals[s] = n++; }
  return { pal, spread: null };
}

// A palette of at most `limit` for more colours than that. A colour with a hundredth of the pixels or more keeps its own
// place (up to half of the palette), the rest are split into boxes: always the one that is furthest off, at its mean,
// along its widest channel. seen then holds each colour's box, and spread the three directions a box lies in, each as long
// as the box is, which is how far dithering has to reach; 0 for a box of one colour.
function reduce(seen, total, limit) {
  const { keys, vals } = seen, pal = new Uint8Array(limit * 3), spread = new Float32Array(limit * 9), own = [];
  for (let s = 0; s < keys.length; s++) if (keys[s] && vals[s] * 100 >= total) own.push(s);
  own.sort((a, b) => vals[b] - vals[a] || a - b);
  own.length = Math.min(own.length, limit >> 1);
  // Points to split: the colours, or with very many of them the colours 8 by 8 by 8, at their means.
  const binned = seen.n > MANY, size = binned ? MANY : seen.n, pts = new Float64Array(size * 3), count = new Float64Array(size), point = new Int32Array(keys.length).fill(-1), taken = new Uint8Array(keys.length);
  own.forEach((s, i) => { taken[s] = 1; pal[i * 3] = keys[s]; pal[i * 3 + 1] = keys[s] >> 8; pal[i * 3 + 2] = keys[s] >> 16; });
  for (let s = 0, n = 0; s < keys.length; s++) {
    if (!keys[s] || taken[s]) continue;
    const r = keys[s] & 255, g = (keys[s] >> 8) & 255, b = (keys[s] >> 16) & 255, p = binned ? ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3) : n++, c = vals[s];
    point[s] = p; count[p] += c; pts[p * 3] += r * c; pts[p * 3 + 1] += g * c; pts[p * 3 + 2] += b * c;
  }
  const order = new Int32Array(size), boxOf = new Int32Array(size);
  let used = 0;
  for (let p = 0; p < size; p++) if (count[p]) { for (let k = 0; k < 3; k++) pts[p * 3 + k] /= count[p]; order[used++] = p; }

  const boxes = [measure(0, used)];
  while (boxes.length < limit - own.length) {
    let worst = 0;
    for (let i = 1; i < boxes.length; i++) if (boxes[i].off > boxes[worst].off) worst = i;
    const { a, b, axis, mean, off } = boxes[worst];
    if (off <= 0) break;
    let i = a, j = b - 1;
    while (i <= j) { if (pts[order[i] * 3 + axis] <= mean[axis]) i++; else { const t = order[i]; order[i] = order[j]; order[j--] = t; } }
    if (i === a || i === b) { boxes[worst].off = 0; continue; }
    boxes[worst] = measure(a, i);
    boxes.push(measure(i, b));
  }
  boxes.forEach(({ a, b, mean, off, varies }, i) => {
    const at = own.length + i;
    for (let j = a; j < b; j++) boxOf[order[j]] = at;
    for (let k = 0; k < 3; k++) pal[at * 3 + k] = byte(mean[k]);
    if (off > 0) spread.set(directions(varies), at * 9);
  });
  own.forEach((s, i) => { vals[s] = i; });
  for (let s = 0; s < keys.length; s++) if (point[s] >= 0) vals[s] = boxOf[point[s]];
  return { pal: pal.subarray(0, (own.length + boxes.length) * 3), spread };

  function measure(a, b) {
    let n = 0, r = 0, g = 0, u = 0, rr = 0, gg = 0, uu = 0, rg = 0, ru = 0, gu = 0;
    for (let j = a; j < b; j++) { const p = order[j], c = count[p]; n += c; r += c * pts[p * 3]; g += c * pts[p * 3 + 1]; u += c * pts[p * 3 + 2]; }
    const mean = [r / n, g / n, u / n];
    for (let j = a; j < b; j++) { const p = order[j], c = count[p], dr = pts[p * 3] - mean[0], dg = pts[p * 3 + 1] - mean[1], du = pts[p * 3 + 2] - mean[2]; rr += c * dr * dr; gg += c * dg * dg; uu += c * du * du; rg += c * dr * dg; ru += c * dr * du; gu += c * dg * du; }
    const axis = gg >= rr && gg >= uu ? 1 : rr >= uu ? 0 : 2;
    return { a, b, axis, mean, varies: [rr, rg, ru, rg, gg, gu, ru, gu, uu].map((v) => v / n), off: b - a < 2 ? 0 : rr + gg + uu };
  }
}

// The three directions points lie in, longest first, from how their channels vary together. An even row of points is the
// square root of 12 times as long as it varies.
function directions(m) {
  const out = [];
  for (let turn = 0; turn < 3; turn++) {
    const k = m[0] >= m[4] && m[0] >= m[8] ? 0 : m[4] >= m[8] ? 1 : 2;
    let v = [m[k], m[k + 3], m[k + 6]], long = 0;
    for (let i = 0; i < 12; i++) {
      const size = Math.hypot(...v);
      if (size < 1e-6) { v = [0, 0, 0]; long = 0; break; }
      const [x, y, z] = v.map((n) => n / size);
      v = [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
      long = Math.hypot(...v);
    }
    if (long < 1e-6) { out.push(0, 0, 0); continue; }
    v = v.map((n) => n / long);
    m = m.map((n, i) => n - long * v[Math.floor(i / 3)] * v[i % 3]);
    out.push(...v.map((n) => n * Math.sqrt(12 * long)));
  }
  return out;
}

// The closest palette entry: from the same green outwards both ways, until green alone is further off than the best.
function nearest(pal) {
  const n = pal.length / 3, ids = Array.from({ length: n }, (_, i) => i).sort((a, b) => pal[a * 3 + 1] - pal[b * 3 + 1] || a - b);
  const R = new Int32Array(n), G = new Int32Array(n), B = new Int32Array(n), start = new Int32Array(256);
  ids.forEach((id, i) => { R[i] = pal[id * 3]; G[i] = pal[id * 3 + 1]; B[i] = pal[id * 3 + 2]; });
  for (let g = 0, i = 0; g < 256; g++) { while (i < n && G[i] < g) i++; start[g] = i; }
  return (r, g, b) => {
    let best = Infinity, at = 0, up = start[g], down = up - 1;
    while (up < n || down >= 0) {
      if (up < n) { const dg = G[up] - g; if (dg * dg >= best) up = n; else { const dr = R[up] - r, db = B[up] - b, d = dg * dg + dr * dr + db * db; if (d < best) { best = d; at = up; } up++; } }
      if (down >= 0) { const dg = G[down] - g; if (dg * dg >= best) down = -1; else { const dr = R[down] - r, db = B[down] - b, d = dg * dg + dr * dr + db * db; if (d < best) { best = d; at = down; } down--; } }
    }
    return ids[at];
  };
}

// LZW as GIF has it: codes grow from bits + 1 to 12 wide, and when all 4096 are given out a clear code starts over.
// Gives the code size, the codes in blocks of up to 255 bytes, and the block of 0 that ends them.
function createLzw() {
  const HASH = 1 << 14, keys = new Int32Array(HASH), codes = new Uint16Array(HASH);
  let raw = new Uint8Array(0);
  return (px, n, bits) => {
    const room = Math.ceil((n + n / 2048 + 8) * 1.5) + 8, clear = 1 << bits;
    if (raw.length < room) raw = new Uint8Array(room);
    let at = 0, hold = 0, held = 0, size = bits + 1, next = clear + 2, cur = px[0];
    const emit = (c) => { hold |= c << held; held += size; while (held >= 8) { raw[at++] = hold; hold >>>= 8; held -= 8; } };
    keys.fill(0);
    emit(clear);
    for (let i = 1; i < n; i++) {
      const k = px[i], key = ((cur << 8) | k) + 1;
      let s = Math.imul(key, 0x9e3779b1) >>> 18;
      while (keys[s] !== 0 && keys[s] !== key) s = (s + 1) & (HASH - 1);
      if (keys[s] === key) { cur = codes[s]; continue; }
      emit(cur);
      cur = k;
      if (next === 4096) { emit(clear); keys.fill(0); size = bits + 1; next = clear + 2; continue; }
      // The reader is one code behind, so the width grows when the code before this one filled it.
      if (next === 1 << size) size++;
      keys[s] = key;
      codes[s] = next++;
    }
    emit(cur);
    if (next === 1 << size && size < 12) size++;
    emit(clear + 1);
    if (held) raw[at++] = hold;
    const out = new Uint8Array(at + Math.ceil(at / 255) + 2);
    let o = 0;
    out[o++] = bits;
    for (let i = 0; i < at; i += 255) { const m = Math.min(255, at - i); out[o++] = m; out.set(raw.subarray(i, i + m), o); o += m; }
    return out;
  };
}
