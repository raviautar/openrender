// OpenRender: what a screenshot is made of, measured from its pixels: its flat colours by how much of it they fill, its
// boxes with their size and corners. An agent sees a picture made smaller and judges by eye; this is exact. For a PNG
// (other formats change colours, a photo has none of its own). No dependencies.
//
// readScreen(png) -> {w, h, colours: [{hex, share}], boxes: [{hex, w, h, corner, n}]} or null when it isn't a screen
// screenLines([[name, png]]) -> lines of it for an agent; [] when none is one

import { pixels } from "./png.mjs";

const MOST = 24e6;                  // pixels
const NEAR = 10;                    // two colours this close (all channels together) are one, drawn twice
const hexOf = (c) => `#${c.toString(16).padStart(6, "0")}`;
const apart = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255));

export function readScreen(png) {
  let p;
  try { p = pixels(png); } catch { return null; }
  const { w, h, px } = p, all = w * h;
  if (w < 200 || h < 120 || all > MOST) return null;
  const at = new Uint32Array(all);
  for (let i = 0, k = 0; i < all; i++, k += 4) at[i] = px[k + 3] < 250 ? 0xffffffff : (px[k] << 16) | (px[k + 1] << 8) | px[k + 2];

  // Flat: a pixel beside its like, across or down. The soft edges of letters and curves aren't.
  const count = new Map();
  let flat = 0;
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) {
    const c = at[i];
    if (c === 0xffffffff || !((x && at[i - 1] === c) || (y && at[i - w] === c))) continue;
    flat++;
    count.set(c, (count.get(c) || 0) + 1);
  }
  if (flat < all * 0.6 || count.size > all / 40) return null;      // a photo
  const colours = [];
  for (const [c, n] of [...count].sort((a, b) => b[1] - a[1])) {
    if (n < Math.max(24, all * 0.00004) || colours.length >= 16) break;
    // one that only lies between two bigger ones is a soft edge
    if (colours.some((o) => apart(o.c, c) <= NEAR) || (n < all * 0.002 && between(c, colours))) continue;
    colours.push({ c, n });
  }
  return { w, h, colours: colours.map(({ c, n }) => ({ hex: hexOf(c), share: n / all })), boxes: boxesOf(at, w, h, new Set(colours.map((x) => x.c))) };
}

// Whether a colour is a mix of two that are there: on the line from one to the other, within a little.
function between(c, list) {
  const v = (x) => [x >> 16, (x >> 8) & 255, x & 255], q = v(c);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (list[i].n < 200 || list[j].n < 200) continue;
    const a = v(list[i].c), b = v(list[j].c), d = b.map((x, k) => x - a[k]), len = d.reduce((s, x) => s + x * x, 0);
    if (len < 900) continue;
    const t = d.reduce((s, x, k) => s + x * (q[k] - a[k]), 0) / len;
    if (t > 0.04 && t < 0.96 && d.every((x, k) => Math.abs(a[k] + x * t - q[k]) <= 3)) return true;
  }
  return false;
}

// The areas of one colour that fill most of a rectangle: cards, buttons, panels, fields. corner: from how much of each
// corner's square is missing (a quarter circle leaves out 0.2146 of it), the middle of the four.
function boxesOf(at, w, h, wanted) {
  const mine = new Int32Array(w * h), stack = new Int32Array(w * h), found = [];
  let id = 0;
  for (let start = 0; start < at.length; start++) {
    if (mine[start] || !wanted.has(at[start])) continue;
    const c = at[start];
    let top = 0, n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = start; mine[start] = ++id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && !mine[i - 1] && at[i - 1] === c) { mine[i - 1] = id; stack[top++] = i - 1; }
      if (x + 1 < w && !mine[i + 1] && at[i + 1] === c) { mine[i + 1] = id; stack[top++] = i + 1; }
      if (y && !mine[i - w] && at[i - w] === c) { mine[i - w] = id; stack[top++] = i - w; }
      if (y + 1 < h && !mine[i + w] && at[i + w] === c) { mine[i + w] = id; stack[top++] = i + w; }
    }
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    if (W < 24 || H < 14 || (W < 64 && W < H * 1.2) || n < W * H * 0.7 || (W > w * 0.97 && H > h * 0.5)) continue;
    const line = lineOf(at, w, h, c, x0, y0, W, H), r = corner(at, (i) => mine[i] === id, w, c, x0, y0, W, H, line);
    if (r != null) found.push({ c, w: W + 2 * (line?.px || 0), h: H + 2 * (line?.px || 0), corner: r, ...(line ? { line } : {}) });
  }
  const out = [];
  for (const b of found.sort((a, z) => z.w * z.h - a.w * a.h)) {
    const like = out.find((o) => o.c === b.c && o.line?.c === b.line?.c && Math.abs(o.corner - b.corner) <= 1 && Math.abs(o.h - b.h) <= 2 && Math.abs(o.w - b.w) <= 2);
    if (like) like.n++; else out.push({ ...b, n: 1 });
  }
  return out.slice(0, 14).map(({ c, line, ...b }) => ({ hex: hexOf(c), ...b, ...(line ? { line: { px: line.px, hex: hexOf(line.c) } } : {}) }));
}
// The line round a box: the same colour just outside the middle of all four sides, at most 6 px of it. {c, px} or null.
function lineOf(at, w, h, c, x0, y0, W, H) {
  const mx = x0 + (W >> 1), my = y0 + (H >> 1), of = [];
  for (const [x, y, dx, dy] of [[x0 - 1, my, -1, 0], [x0 + W, my, 1, 0], [mx, y0 - 1, 0, -1], [mx, y0 + H, 0, 1]]) {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const l = at[y * w + x];
    let n = 1;
    while (n < 8 && x + dx * n >= 0 && y + dy * n >= 0 && x + dx * n < w && y + dy * n < h && at[(y + dy * n) * w + x + dx * n] === l) n++;
    of.push({ l, n });
  }
  const { l, n } = of[0];
  return n <= 6 && l !== 0xffffffff && of.every((x) => x.l === l && x.n === n) ? { c: l, px: n } : null;
}
function corner(at, inside, w, c, x0, y0, W, H, line) {
  const most = Math.floor(Math.min(W, H) / 2), of = [];
  for (const [ox, oy, sx, sy] of [[x0, y0, 1, 1], [x0 + W - 1, y0, -1, 1], [x0, y0 + H - 1, 1, -1], [x0 + W - 1, y0 + H - 1, -1, -1]]) {
    // what of each row is missing before the box's own area begins, from the corner in, until a row begins at once. On a
    // plain ground a soft pixel is missing by how much of the ground shows in it; a line's soft pixels say nothing, so
    // the last one is taken as half.
    const ground = at[oy * w + ox], ch = [16, 8, 0].sort((a, b) => Math.abs(((c >> b) & 255) - ((ground >> b) & 255)) - Math.abs(((c >> a) & 255) - ((ground >> a) & 255)))[0];
    const G = (ground >> ch) & 255, full = ((c >> ch) & 255) - G;
    let gone = 0, y = 0;
    for (; y < most; y++) {
      let x = 0, row = 0;
      for (; x < most; x++) {
        const i = (oy + sy * y) * w + ox + sx * x;
        if (inside(i)) break;
        row += full && !line ? 1 - Math.max(0, Math.min(1, (((at[i] >> ch) & 255) - G) / full)) : 1;
      }
      if (!x) break;
      gone += line ? x - 0.5 : row;
    }
    of.push(y >= most && gone > most * most * 0.3 ? null : Math.sqrt(gone / 0.2146));
  }
  const r = of.filter((x) => x != null).sort((a, b) => a - b);
  if (r.length < 3) return null;
  // the outside of the line: its width more, less the 1 that taking half of its soft pixels gives too much
  const mid = r[Math.floor((r.length - 1) / 2)];
  return mid >= most * 0.9 ? most + (line?.px || 0) : mid < 1 ? 0 : Math.round(mid + (line ? line.px - 1 : 0));
}

const pct = (s) => (s >= 0.095 ? `${Math.round(s * 100)}%` : s >= 0.001 ? `${(s * 100).toFixed(1)}%` : "a little");
const SCREENS = 12;
export function screenLines(list) {
  const out = [];
  for (const [name, png] of list.slice(0, SCREENS)) { const r = readScreen(png); if (r) out.push(`- ${name}: ${lineOfScreen(r)}`); }
  return out.length ? ["Measured in the picture, exact; take these over what you see (halve the lengths of one taken on a double-density screen: a phone's 780 is 390):", ...out] : [];
}
function lineOfScreen(r) {
  const pill = (b) => (b.corner >= Math.floor(Math.min(b.w, b.h) / 2) ? "fully round" : b.corner ? `corners ${b.corner}` : "square corners");
  return `${r.w} × ${r.h} px. Colours: ${r.colours.map((c) => `${c.hex} ${pct(c.share)}`).join(", ")}.${r.boxes.length ? ` Boxes: ${r.boxes.map((b) => `${b.n > 1 ? `${b.n} of ` : ""}${b.w} × ${b.h} ${b.hex} ${pill(b)}${b.line ? `, a ${b.line.px} px line ${b.line.hex}` : ""}`).join("; ")}.` : ""}`;
}
