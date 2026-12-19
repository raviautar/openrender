// OpenRender: the outlines of PowerPoint's shapes as SVG path data. No dependencies.
//
//   shapePaths(name, w, h, adj)        -> {paths: [{d, fill, stroke}], text: {l, t, r, b}}   a preset, null for a name that isn't one
//   customPaths(custGeom, w, h, unit)  -> the same from an a:custGeom node (lib/xml-read.mjs), null when it can't be read
//   SHAPE_NAMES                        the presets covered
//
// w, h and everything returned are pixels. adj holds the file's own numbers ({adj, adj1, ...}: 100000ths, or 60000ths of a
// degree), defaults when missing. fill is norm, none, lighten, lightenLess, darken or darkenLess; text is where words go.
// unit is how many of a custom shape's own units (EMU) one pixel is. The file is untrusted: every number is made finite
// and written by num(), and no name or formula is ever copied, so d holds only MLCQAZ, digits, spaces, dots and minus signs.

import { kid, kids } from "./xml-read.mjs";

const MOST = 1e9, MAX_GUIDES = 2000, MAX_PATHS = 200, MAX_COMMANDS = 50000;
const FILLS = new Set(["norm", "none", "lighten", "lightenLess", "darken", "darkenLess"]);
const { abs, min, max, sqrt, hypot } = Math;
const RAD = Math.PI / 180;
const fit = (v) => (Number.isFinite(v) ? max(-MOST, min(MOST, v)) : 0);
const num = (v) => String(Math.round(fit(v) * 1000) / 1000 || 0);
const pin = (lo, v, hi) => (v < lo ? lo : v > hi ? hi : v);
const div = (a, b) => (b ? a / b : 0);
const k = (x, a) => (x * a) / 1e5;                        // a share of x in 100000ths
const cos = (r, deg) => r * Math.cos(deg * RAD), sin = (r, deg) => r * Math.sin(deg * RAD);
const at2 = (x, y) => Math.atan2(y, x) / RAD;
const root = (v) => sqrt(max(0, v));
const turn = (from, to) => (((to - from) % 360) + 360) % 360 || 360; // clockwise from one angle to another, the same one is all the way round
const onEllipse = (rx, ry, deg) => { const t = Math.atan2(sin(rx, deg), cos(ry, deg)); return [rx * Math.cos(t), ry * Math.sin(t)]; };

class TooMuch extends Error {}

// Draws one path. (x, y) are in the shape's own box; map puts them on the page: stretched, then swapped (t) and flipped (x, y).
// Angles are degrees, clockwise from the right, as seen on the ellipse: the file format's, and not the ellipse's own parameter.
class Pen {
  constructor(map, left) { this.map = map; this.left = left; this.d = []; this.x = this.y = this.x0 = this.y0 = 0; this.open = false; this.drawn = false; }
  at(x, y) {
    const { t, x: fx, y: fy, w, h, sx, sy } = this.map;
    x *= sx; y *= sy;
    const X = t ? y : x, Y = t ? x : y;
    return `${num(fx ? w - X : X)} ${num(fy ? h - Y : Y)}`;
  }
  add(s) { if (--this.left.n < 0) throw new TooMuch(); this.d.push(s); }
  go(x, y) { this.x = fit(x); this.y = fit(y); }
  start() { if (!this.open) this.m(this.x, this.y); this.drawn = true; }
  m(x, y) { this.go(x, y); this.x0 = this.x; this.y0 = this.y; this.open = true; this.add(`M${this.at(x, y)}`); return this; }
  l(...p) { for (let i = 0; i + 1 < p.length; i += 2) { this.start(); this.add(`L${this.at(p[i], p[i + 1])}`); this.go(p[i], p[i + 1]); } return this; }
  q(a, b, x, y) { this.start(); this.add(`Q${this.at(a, b)} ${this.at(x, y)}`); this.go(x, y); return this; }
  c(a, b, e, f, x, y) { this.start(); this.add(`C${this.at(a, b)} ${this.at(e, f)} ${this.at(x, y)}`); this.go(x, y); return this; }
  z() { if (this.open) { this.add("Z"); this.x = this.x0; this.y = this.y0; this.open = false; } return this; }
  poly(x, y, ...p) { return this.m(x, y).l(...p).z(); }
  box(l, t, r, b) { return this.poly(l, t, r, t, r, b, l, b); }
  ell(cx, cy, rx, ry, way = 1) { return this.m(cx - rx, cy).a(rx, ry, 180, 360 * way).z(); }
  // An arc from where the pen is, in pieces of a quarter at most.
  a(rx, ry, st, sw) {
    this.start();
    rx = abs(fit(rx)); ry = abs(fit(ry)); st = fit(st) % 360; sw = pin(-360, fit(sw), 360);
    const par = (deg) => { const t = Math.atan2(sin(rx, deg), cos(ry, deg)) / RAD; return t + 360 * Math.round((deg - t) / 360); };
    const flat = !rx || !ry, t1 = flat ? st : par(st), t2 = flat ? st + sw : abs(sw) === 360 ? t1 + sw : par(st + sw);
    const cx = this.x - cos(rx, t1), cy = this.y - sin(ry, t1), n = max(1, Math.ceil(abs(t2 - t1) / 90 - 1e-6));
    const { t, x: fx, y: fy, sx, sy } = this.map, way = (sw > 0) !== (!!t !== (!!fx !== !!fy)) ? 1 : 0;
    const R = t ? `${num(ry * sy)} ${num(rx * sx)}` : `${num(rx * sx)} ${num(ry * sy)}`;
    for (let i = 1; i <= n; i++) {
      const at = t1 + ((t2 - t1) * i) / n, x = cx + cos(rx, at), y = cy + sin(ry, at);
      this.add(flat ? `L${this.at(x, y)}` : `A${R} 0 0 ${way} ${this.at(x, y)}`);
      this.go(x, y);
    }
    return this;
  }
}

// What a shape's function draws with: its box and P(fill, stroke, grid), a new path (on a grid of so many steps each way).
class Shape {
  constructor(w, h, adj, flip = "") {
    this.map = { t: flip.includes("t"), x: flip.includes("x"), y: flip.includes("y"), w, h, sx: 1, sy: 1 };
    this.adj = adj;
    this.w = this.map.t ? h : w; this.h = this.map.t ? w : h;
    this.ss = min(w, h); this.hc = this.w / 2; this.vc = this.h / 2;
    this.pens = []; this.left = { n: MAX_COMMANDS };
    this.T(0, 0, this.w, this.h);
  }
  A(name, or) { const v = this.adj?.[name]; return typeof v === "number" && Number.isFinite(v) ? pin(-MOST, v, MOST) : or; }
  P(fill = "norm", stroke = true, grid = 0) {
    const pen = new Pen(grid ? { ...this.map, sx: this.w / grid, sy: this.h / grid } : this.map, this.left);
    this.pens.push({ pen, fill, stroke });
    return pen;
  }
  T(l, t, r, b) { this.text = [l, t, r, b]; }
  // The box inside an ellipse.
  inner(rx = this.hc, ry = this.vc) { const x = cos(rx, 45), y = sin(ry, 45); this.T(this.hc - x, this.vc - y, this.hc + x, this.vc + y); }
  done() {
    const { t, x, y, w, h } = this.map, [l, tp, r, b] = this.text.map(fit);
    let [x1, y1, x2, y2] = t ? [tp, l, b, r] : [l, tp, r, b];
    if (x) [x1, x2] = [w - x2, w - x1];
    if (y) [y1, y2] = [h - y2, h - y1];
    const n = (v) => Number(num(v));
    const paths = this.pens.filter((p) => p.pen.drawn).map(({ pen, fill, stroke }) => ({ d: pen.d.join(""), fill, stroke }));
    return { paths, text: { l: n(min(x1, x2)), t: n(min(y1, y2)), r: n(max(x1, x2)), b: n(max(y1, y2)) } };
  }
}

const SHAPES = new Map();
const add = (names, adj, draw) => { for (const n of names.split(" ")) SHAPES.set(n, { adj, draw, flip: "" }); };
const turned = (name, of, flip) => SHAPES.set(name, { ...SHAPES.get(of), flip }); // t: on its side, x and y: mirrored

// ---- plain outlines

add("rect flowChartProcess actionButtonBlank", [], (g) => g.P().box(0, 0, g.w, g.h));

// A rectangle with its corners cut, clockwise from the top left: more than 0 is rounded, less is snipped.
function corners(p, w, h, tl, tr, br, bl) {
  const cut = (v, st, x, y) => { if (v > 0) p.a(v, v, st, 90); else if (v < 0) p.l(x, y); };
  p.m(0, abs(tl)); cut(tl, 180, -tl, 0);
  p.l(w - abs(tr), 0); cut(tr, 270, w, -tr);
  p.l(w, h - abs(br)); cut(br, 0, w + br, h);
  p.l(abs(bl), h); cut(bl, 90, 0, h + bl);
  p.z();
}
const IN = 29289; // how far into a rounded corner words may go
const cornered = (g, tl, tr, br, bl, l, t, r, b) => { corners(g.P(), g.w, g.h, tl, tr, br, bl); g.T(l, t, g.w - r, g.h - b); };
const half = (g, a) => k(g.ss, pin(0, a, 50000));
add("roundRect", [16667], (g, a) => { const x = half(g, a), i = k(x, IN); cornered(g, x, x, x, x, i, i, i, i); });
add("flowChartAlternateProcess", [], (g) => { const x = g.ss / 6, i = k(x, IN); cornered(g, x, x, x, x, i, i, i, i); });
add("round1Rect", [16667], (g, a) => { const x = half(g, a); cornered(g, 0, x, 0, 0, 0, 0, k(x, IN), 0); });
add("round2SameRect", [16667, 0], (g, a, c) => { const x = half(g, a), y = half(g, c), i = k(max(x, y), IN); cornered(g, x, x, y, y, i, k(x, IN), i, k(y, IN)); });
add("round2DiagRect", [16667, 0], (g, a, c) => { const x = half(g, a), y = half(g, c), i = k(max(x, y), IN); cornered(g, x, y, x, y, i, i, i, i); });
add("snipRoundRect", [16667, 16667], (g, a, c) => { const x = half(g, a), y = half(g, c), i = k(x, IN); cornered(g, x, -y, 0, 0, i, i, y / 2, 0); });
add("snip1Rect", [16667], (g, a) => { const x = half(g, a); cornered(g, 0, -x, 0, 0, 0, x / 2, x / 2, 0); });
add("snip2SameRect", [16667, 0], (g, a, c) => { const x = half(g, a), y = half(g, c), i = max(x, y) / 2; cornered(g, -x, -x, -y, -y, i, x / 2, i, y / 2); });
add("snip2DiagRect", [0, 16667], (g, a, c) => { const x = half(g, a), y = half(g, c), i = max(x, y) / 2; cornered(g, -x, -y, -x, -y, i, i, i, i); });
add("octagon", [29289], (g, a) => { const x = half(g, a), i = x / 2; cornered(g, -x, -x, -x, -x, i, i, i, i); });
add("plaque", [16667], (g, a) => {
  const { w, h } = g, x = half(g, a), i = k(x, 70711);
  g.P().m(0, x).a(x, x, 90, -90).l(w - x, 0).a(x, x, 180, -90).l(w, h - x).a(x, x, 270, -90).l(x, h).a(x, x, 0, -90).z();
  g.T(i, i, w - i, h - i);
});
add("ellipse flowChartConnector", [], (g) => { g.P().ell(g.hc, g.vc, g.hc, g.vc); g.inner(); });
add("triangle", [50000], (g, a) => { const { w, h, vc } = g, x = k(w, pin(0, a, 1e5)); g.P().poly(0, h, x, 0, w, h); g.T(x / 2, vc, x / 2 + w / 2, h); });
add("flowChartExtract", [], (g) => { const { w, h, hc, vc } = g; g.P().poly(0, h, hc, 0, w, h); g.T(w / 4, vc, w * 0.75, h); });
add("flowChartMerge", [], (g) => { const { w, h, hc, vc } = g; g.P().poly(0, 0, w, 0, hc, h); g.T(w / 4, 0, w * 0.75, vc); });
add("rtTriangle", [], (g) => { const { w, h } = g; g.P().poly(0, h, 0, 0, w, h); g.T(w / 12, (h * 7) / 12, (w * 7) / 12, (h * 11) / 12); });
add("diamond flowChartDecision", [], (g) => { const { w, h, hc, vc } = g; g.P().poly(0, vc, hc, 0, w, vc, hc, h); g.T(w / 4, h / 4, w * 0.75, h * 0.75); });
add("parallelogram", [25000], (g, a) => {
  const { w, h, ss } = g, top = div(1e5 * w, ss), x = k(ss, a = pin(0, a, top)), q = (1 + div(5 * a, top)) / 12;
  g.P().poly(0, h, x, 0, w, 0, w - x, h); g.T(w * q, h * q, w * (1 - q), h * (1 - q));
});
const trapezoid = (g, a, c) => {
  const { w, h, ss } = g, top = div(50000 * w, ss);
  a = pin(0, a, top); c = pin(0, c, top);
  g.P().poly(0, h, k(ss, a), 0, w - k(ss, c), 0, w, h);
  g.T((w / 3) * div(a, top), (h / 3) * div(max(a, c), top), w - (w / 3) * div(c, top), h);
};
add("trapezoid", [25000], (g, a) => trapezoid(g, a, a));
add("nonIsoscelesTrapezoid", [25000, 25000], trapezoid);
add("hexagon", [25000], (g, a) => {
  const { w, h, ss, vc } = g, top = div(50000 * w, ss), x = k(ss, a = pin(0, a, top)), dy = sin(k(vc, g.A("vf", 115470)), 60);
  g.P().poly(0, vc, x, vc - dy, w - x, vc - dy, w, vc, w - x, vc + dy, x, vc + dy);
  const q1 = -top / 2, far = a + q1 > 0, i = ((far ? 4 : 2) - div(a + (far ? q1 : 0), q1) * (far ? 3 : 2)) / 24;
  g.T(w * i, h * i, w * (1 - i), h * (1 - i));
});
// A regular figure's points from the top, clockwise; with inside (0..1) a star's, its inner points between them.
function around(g, n, hf, vf, inside = 0, from = -90) {
  const rx = k(g.hc, hf), ry = k(g.vc, vf), cy = k(g.vc, vf), out = [];
  for (let i = 0; i < n; i++) {
    const at = from + (360 * i) / n;
    out.push(g.hc + cos(rx, at), cy + sin(ry, at));
    if (inside !== null) out.push(g.hc + cos(rx * inside, at + 180 / n), cy + sin(ry * inside, at + 180 / n));
  }
  return out;
}
add("pentagon", [], (g) => { const p = around(g, 5, g.A("hf", 105146), g.A("vf", 110557), null); g.P().poly(...p); g.T(p[6], div(p[3] * (p[4] - g.hc), p[2] - g.hc), p[4], p[5]); });
add("heptagon", [], (g) => { const p = around(g, 7, g.A("hf", 102572), g.A("vf", 105210), null); g.P().poly(...p); g.T(p[12], p[3], p[2], g.h - p[3]); });
add("decagon", [], (g) => {
  const { w, hc, vc } = g, ry = k(vc, g.A("vf", 105146)), x1 = cos(hc, 36), x2 = cos(hc, 72), y1 = sin(ry, 72), y2 = sin(ry, 36);
  g.P().poly(0, vc, hc - x1, vc - y2, hc - x2, vc - y1, hc + x2, vc - y1, hc + x1, vc - y2, w, vc, hc + x1, vc + y2, hc + x2, vc + y1, hc - x2, vc + y1, hc - x1, vc + y2);
  g.T(hc - x1, vc - y2, hc + x1, vc + y2);
});
add("dodecagon", [], (g) => {
  const a = 2894, b = 7906, c = 13694, d = 18706, e = 21600;
  g.P("norm", true, e).poly(0, b, a, a, b, 0, c, 0, d, a, e, b, e, c, d, d, c, e, b, e, a, d, 0, c);
  g.T((g.w * a) / e, (g.h * a) / e, (g.w * d) / e, (g.h * d) / e);
});
const star = (name, n, adj, hf, vf, words) => add(name, [adj], (g, a) => {
  const p = around(g, n, hf = g.A("hf", hf), vf = g.A("vf", vf), pin(0, a, 50000) / 50000);
  g.P().poly(...p);
  // words: the angle of the inner corner they reach, or the inner points that bound them (left, top, right, bottom)
  if (typeof words === "number") { const i = pin(0, a, 50000) / 50000, x = cos(g.hc * i, words), y = cos(g.vc * i, words); g.T(g.hc - x, g.vc - y, g.hc + x, g.vc + y); }
  else g.T(...words.map((i, side) => p[4 * i + 2 + (side % 2)]));
});
star("star4", 4, 12500, 1e5, 1e5, 45);
star("star5", 5, 19098, 105146, 110557, [3, 4, 1, 2]);
star("star6", 6, 28868, 115470, 1e5, [4, 0, 1, 2]);
star("star7", 7, 34601, 102572, 105210, [4, 6, 2, 2]);
star("star8", 8, 37500, 1e5, 1e5, 22.5);
star("star10", 10, 42533, 105146, 1e5, [8, 8, 1, 3]);
for (const n of [12, 16, 24, 32]) star(`star${n}`, n, 37500, 1e5, 1e5, 45);
add("teardrop", [100000], (g, a) => {
  const { w, hc, vc } = g, s = pin(0, a, 2e5) / 1e5, x = hc + hc * s, y = vc - vc * s;
  g.P().m(0, vc).a(hc, vc, 180, 90).q((hc + x) / 2, 0, x, y).q(w, (vc + y) / 2, w, vc).a(hc, vc, 0, 180).z();
  g.inner();
});
const angle = (a) => pin(0, a, 21599999) / 60000;
const slice = (g, p, st, sw) => { const [x, y] = onEllipse(g.hc, g.vc, st); return p.m(g.hc + x, g.vc + y).a(g.hc, g.vc, st, sw); };
add("pie", [0, 16200000], (g, a, c) => { slice(g, g.P(), angle(a), turn(angle(a), angle(c))).l(g.hc, g.vc).z(); g.inner(); });
add("chord", [2700000, 16200000], (g, a, c) => { slice(g, g.P(), angle(a), turn(angle(a), angle(c))).z(); g.inner(); });
add("pieWedge", [], (g) => { const { w, h } = g; g.P().m(0, h).a(w, h, 180, 90).l(w, h).z(); g.T(w - cos(w, 45), h - sin(h, 45), w, h); });
// The box round some points and the sides of the ellipse an arc passes.
function arcBox(g, st, sw, pts) {
  const past = (q) => sw - ((q - st + 360) % 360) > 0, x = pts.map((p) => g.hc + p[0]), y = pts.map((p) => g.vc + p[1]);
  g.T(past(180) ? 0 : min(...x), past(270) ? 0 : min(...y), past(0) ? g.w : max(...x), past(90) ? g.h : max(...y));
}
add("arc", [16200000, 0], (g, a, c) => {
  const st = angle(a), en = angle(c), sw = turn(st, en);
  slice(g, g.P("norm", false), st, sw).l(g.hc, g.vc).z();
  slice(g, g.P("none"), st, sw);
  arcBox(g, st, sw, [onEllipse(g.hc, g.vc, st), onEllipse(g.hc, g.vc, en)]);
});
add("blockArc", [10800000, 0, 25000], (g, a, c, e) => {
  const { hc, vc } = g, st = angle(a), en = angle(c), sw = turn(st, en), dr = half(g, e), p = onEllipse(hc - dr, vc - dr, en);
  slice(g, g.P(), st, sw).l(hc + p[0], vc + p[1]).a(hc - dr, vc - dr, en, -sw).z();
  arcBox(g, st, sw, [p, onEllipse(hc, vc, st), onEllipse(hc, vc, en), onEllipse(hc - dr, vc - dr, st)]);
});
add("donut", [25000], (g, a) => { const { hc, vc } = g, d = half(g, a); g.P().ell(hc, vc, hc, vc).ell(hc, vc, hc - d, vc - d, -1); g.inner(); });
add("noSmoking", [18750], (g, a) => {
  const { w, h, hc, vc } = g, d = half(g, a), rx = hc - d, ry = vc - d, mid = at2(w, h), far = hypot(...onEllipse(rx, ry, mid)), half2 = at2(far, d / 2);
  const st = mid - half2, [x, y] = onEllipse(rx, ry, st), sw = half2 * 2 - 180;
  g.P().ell(hc, vc, hc, vc).m(hc + x, vc + y).a(rx, ry, st, sw).z().m(hc - x, vc - y).a(rx, ry, st - 180, sw).z();
  g.inner();
});
add("frame", [12500], (g, a) => { const { w, h } = g, x = half(g, a); g.P().box(0, 0, w, h).poly(x, x, x, h - x, w - x, h - x, w - x, x); g.T(x, x, w - x, h - x); });
add("halfFrame", [33333, 33333], (g, a, c) => {
  const { w, h, ss } = g, x = k(ss, pin(0, c, div(1e5 * w, ss))), y = k(ss, pin(0, a, div(1e5 * (h - div(h * x, w)), ss)));
  g.P().poly(0, 0, w, 0, w - div(y * w, h), y, x, y, x, h - div(x * h, w), 0, h);
});
add("corner", [50000, 50000], (g, a, c) => {
  const { w, h, ss } = g, y = h - k(ss, pin(0, a, div(1e5 * h, ss))), x = k(ss, pin(0, c, div(1e5 * w, ss)));
  g.P().poly(0, 0, x, 0, x, y, w, y, w, h, 0, h);
  g.T(0, w > h ? y : 0, w > h ? w : x, h);
});
add("diagStripe", [50000], (g, a) => { const { w, h } = g, x = k(w, a = pin(0, a, 1e5)), y = k(h, a); g.P().poly(0, y, x, 0, w, 0, 0, h); g.T(0, 0, (x + w) / 2, (y + h) / 2); });
add("plus", [25000], (g, a) => {
  const { w, h } = g, x = half(g, a), X = w - x, Y = h - x;
  g.P().poly(0, x, x, x, x, 0, X, 0, X, x, w, x, w, Y, X, Y, X, h, x, h, x, Y, 0, Y);
  if (w > h) g.T(0, x, w, Y); else g.T(x, 0, X, h);
});

// ---- things

add("can", [25000], (g, a) => {
  const { w, h, hc, ss } = g, y = k(ss, pin(0, a, div(50000 * h, ss))) / 2;
  g.P("norm", false).m(0, y).a(hc, y, 180, -180).l(w, h - y).a(hc, y, 0, 180).z();
  g.P("lighten", false).ell(hc, y, hc, y);
  g.P("none").m(w, y).a(hc, y, 0, 360).l(w, h - y).a(hc, y, 0, 180).l(0, y);
  g.T(0, y * 2, w, h - y);
});
add("cube", [25000], (g, a) => {
  const { w, h } = g, y = k(g.ss, pin(0, a, 1e5)), x = w - y;
  g.P("norm", false).box(0, y, x, h);
  g.P("darkenLess", false).poly(x, y, w, 0, w, h - y, x, h);
  g.P("lightenLess", false).poly(0, y, y, 0, w, 0, x, y);
  g.P("none").poly(0, y, y, 0, w, 0, w, h - y, x, h, 0, h).m(0, y).l(x, y, w, 0).m(x, y).l(x, h);
  g.T(0, y, x, h);
});
add("bevel", [12500], (g, a) => {
  const { w, h } = g, x = half(g, a), X = w - x, Y = h - x;
  g.P("norm", false).box(x, x, X, Y);
  g.P("lightenLess", false).poly(0, 0, w, 0, X, x, x, x);
  g.P("darkenLess", false).poly(0, h, x, Y, X, Y, w, h);
  g.P("lighten", false).poly(0, 0, x, x, x, Y, 0, h);
  g.P("darken", false).poly(w, 0, w, h, X, Y, X, x);
  g.P("none").box(0, 0, w, h).box(x, x, X, Y).m(0, 0).l(x, x).m(0, h).l(x, Y).m(w, 0).l(X, x).m(w, h).l(X, Y);
  g.T(x, x, X, Y);
});
add("foldedCorner", [16667], (g, a) => {
  const { w, h } = g, d = half(g, a), x = w - d, y = h - d, e = d / 5;
  g.P("norm", false).poly(0, 0, w, 0, w, y, x, h, 0, h);
  g.P("darkenLess", false).poly(x, h, x + e, y + e, w, y);
  g.P("none").m(x, h).l(x + e, y + e, w, y, x, h, 0, h, 0, 0, w, 0, w, y);
  g.T(0, 0, w, y);
});
add("smileyFace", [4653], (g, a) => {
  const { w, h, hc, vc } = g, X = (v) => (w * v) / 21600, Y = (v) => (h * v) / 21600, d = k(h, pin(-4653, a, 4653));
  g.P("norm", false).ell(hc, vc, hc, vc);
  g.P("darkenLess").ell(X(7340), Y(7570), X(1125), Y(1125)).ell(X(14260), Y(7570), X(1125), Y(1125));
  g.P("none").m(X(4969), Y(16515) - d).q(hc, Y(16515) + 3 * d, X(16640), Y(16515) - d);
  g.P("none").ell(hc, vc, hc, vc);
  g.inner();
});
add("heart", [], (g) => {
  const { w, h, hc } = g, a = (w * 49) / 48, c = (w * 10) / 48;
  g.P().m(hc, h / 4).c(hc + c, -h / 3, hc + a, h / 4, hc, h).c(hc - a, h / 4, hc - c, -h / 3, hc, h / 4).z();
  g.T(w / 6, h / 4, (w * 5) / 6, (h * 2) / 3);
});
const drawing = (name, box, points) => add(name, [], (g) => { g.P("norm", true, 21600).poly(...points); g.T(...box.map((v, i) => ((i % 2 ? g.h : g.w) * v) / 21600)); });
drawing("lightningBolt", [8757, 7437, 13917, 14277], [8472, 0, 12860, 6080, 11050, 6797, 16577, 12007, 14767, 12877, 21600, 21600, 10012, 14915, 12222, 13987, 5022, 9705, 7602, 8382, 0, 3890]);
drawing("irregularSeal1", [4627, 6320, 16702, 13937], [10800, 5800, 14522, 0, 14155, 5325, 18380, 4457, 16702, 7315, 21097, 8137, 17607, 10475, 21600, 13290, 16837, 12942, 18145, 18095, 14020, 14457, 13247, 19737, 10532, 14935, 8485, 21600, 7715, 15627, 4762, 17617, 5667, 13937, 135, 14587, 3722, 11775, 0, 8615, 4627, 7617, 370, 2295, 7312, 6320, 8352, 2295]);
drawing("irregularSeal2", [5372, 6382, 14640, 15935], [11462, 4342, 14790, 0, 14525, 5777, 18007, 3172, 16380, 6532, 21600, 6645, 16985, 9402, 18270, 11290, 16380, 12310, 18877, 15632, 14640, 14350, 14942, 17370, 12180, 15935, 11612, 18842, 9872, 17370, 8700, 19712, 7527, 18125, 4917, 21600, 4805, 18240, 1285, 17825, 3330, 15370, 0, 12877, 3935, 11592, 1172, 8270, 5372, 7817, 4502, 3625, 8550, 6382, 9722, 1887]);
add("sun", [25000], (g, a) => {
  const { w, h, hc, vc } = g, r = 50000 - pin(12500, a, 46875), p = g.P("norm", true, 1e5);
  const c = (r * 12540) / 32768, e = (r * 30274) / 32768, in1 = (50000 - e) * 0.75, in2 = (50000 - c) * 0.75, n = 1e5, o = (n * 3163) / 21600;
  const u = in1 + 3662, v = in2 + 3662, m = in2 + 12500; // each ray's foot, then its tip, the same eight times round
  p.poly(n, n / 2, n - in1, n - m, n - in1, m).poly(n - o, o, n - u, v, n - v, u).poly(n / 2, 0, n - m, in1, m, in1).poly(o, o, v, u, u, v);
  p.poly(0, n / 2, in1, m, in1, n - m).poly(o, n - o, u, n - v, v, n - u).poly(n / 2, n, m, n - in1, n - m, n - in1).poly(n - o, n - o, n - v, n - u, n - u, n - v);
  p.ell(n / 2, n / 2, r, r);
  const i = (r * 23170) / 32768 / 1e5;
  g.T(hc - w * i, vc - h * i, hc + w * i, vc + h * i);
});
add("moon", [50000], (g, a) => {
  const { w, h, vc } = g, x = (a = pin(0, a, 87500) / 1e5), q = (1 + (1 - x) ** 2) / (2 * (1 - x)); // in shares of w and of half the height
  const rx = w * q, ry = vc * q, cx = w * x + rx, end = at2(w - cx, vc), i = (x * 9598) / 32768, dy = vc * root(1 - (1 - i) ** 2);
  g.P().m(w, h).a(w, vc, 90, 180).a(rx, ry, 360 - end, 2 * end - 360).z();
  g.T(w * i, vc - dy, w * x, vc + dy);
});
// The cloud: eleven arcs on a grid of 43200, each [wide, high, start, turn], then the strokes inside it.
const PUFFS = [[6753, 9190, -11429249, 7426832], [5333, 7267, -8646143, 5396714], [4365, 5945, -8748475, 5983381], [4857, 6595, -7859164, 7034504], [5333, 7273, -4722533, 6541615], [6775, 9220, -2776035, 7816140],
  [5785, 7867, 37501, 6842000], [6752, 9215, 1347096, 6910353], [7720, 10543, 3974558, 4542661], [4360, 5918, -16496525, 8804134], [4345, 5945, -14809710, 9151131]];
const FOLDS = [[4693, 26177, 4345, 5945, 5204520, 1585770], [6928, 34899, 4360, 5918, 4416628, 686848], [16478, 39090, 6752, 9215, 8257449, 844866], [28827, 34751, 6752, 9215, 387196, 959901], [34129, 22954, 5785, 7867, -4217541, 4255042],
  [41798, 15354, 5333, 7273, 1819082, 1665090], [38324, 5426, 4857, 6595, -824660, 891534], [29078, 3952, 4857, 6595, -8950887, 1091722], [22141, 4720, 4365, 5945, -9809656, 1061181], [14000, 5192, 6753, 9190, -4002417, 739161], [4127, 15789, 6753, 9190, 9459261, 711490]];
const cloud = (g, more) => {
  const p = g.P("norm", true, 43200).m(3900, 14370);
  for (const [rx, ry, st, sw] of PUFFS) p.a(rx, ry, st / 60000, sw / 60000);
  p.z();
  more?.();
  const q = g.P("none", true, 43200);
  for (const [x, y, rx, ry, st, sw] of FOLDS) q.m(x, y).a(rx, ry, st / 60000, sw / 60000);
  g.T((g.w * 2977) / 21600, (g.h * 3262) / 21600, (g.w * 17087) / 21600, (g.h * 17337) / 21600);
};
add("cloud", [], (g) => cloud(g));
add("cloudCallout", [-20833, 62500], (g, a, c) => cloud(g, () => {
  const { ss, hc, vc } = g, dx = k(g.w, a), dy = k(g.h, c), x = hc + dx, y = vc + dy;
  const t = Math.atan2(hc * dy, vc * dx), ex = hc * Math.cos(t) - dx, ey = vc * Math.sin(t) - dy, len = hypot(ex, ey), step = (len - (ss * 6600) / 21600) / 3, u = ss / 21600;
  for (const [far, r] of [[2 * step + 4800 * u, 1800 * u], [step + 1800 * u, 1200 * u], [0, 600 * u]]) g.P().ell(x + div(ex * far, len), y + div(ey * far, len), r, r);
}));
const gear = (name, n, a1, a2, top2, from) => add(name, [a1, a2], (g, a, c) => {
  const { ss, hc, vc } = g, th = k(ss, pin(0, a, 20000)), slope = k(ss, pin(0, c, top2)), rx = hc - th, ry = vc - th, wide = at2(min(rx, ry), (th + slope) / 2), p = g.P();
  const seen = (t) => at2(cos(rx, t), sin(ry, t)), on = (t) => [hc + cos(rx, t), vc + sin(ry, t)];
  for (let i = 0; i < n; i++) {
    const at = from + (360 * i) / n, [x1, y1] = on(at - wide), [x2, y2] = on(at + wide), len = hypot(x2 - x1, y2 - y1), ux = div(x2 - x1, len), uy = div(y2 - y1, len);
    if (i) p.l(x1, y1); else p.m(x1, y1);
    p.l(x1 + ux * slope + uy * th, y1 + uy * slope - ux * th, x2 - ux * slope + uy * th, y2 - uy * slope - ux * th, x2, y2);
    p.a(rx, ry, seen(at + wide), turn(seen(at + wide), seen(at + 360 / n - wide)) % 360);
  }
  p.z();
  g.inner(rx, ry);
});
gear("gear6", 6, 15000, 3526, 5358, -30);
gear("gear9", 9, 10000, 1763, 2679, -50);
add("funnel", [], (g) => {
  const { w, h, hc, ss } = g, d = ss / 20, da = at2(cos(hc, 8), sin(h / 4, 8)), [x1, y1] = onEllipse(hc, h / 4, 180 - da), [x3, y3] = onEllipse(w / 8, h / 16, da);
  g.P().m(hc + x1, h / 4 + y1).a(hc, h / 4, 180 - da, 180 + 2 * da).l(hc + x3, h - h / 16 + y3).a(w / 8, h / 16, da, 180 - 2 * da).z().ell(hc, h / 4, hc - d, h / 4 - d, -1);
});

// ---- brackets and braces: filled without a line, then the line alone

const twice = (g, draw) => { draw(g.P("norm", false)).z(); draw(g.P("none")); };
add("leftBracket", [8333], (g, a) => {
  const { w, h, ss } = g, y = k(ss, pin(0, a, div(50000 * h, ss))), it = y - sin(y, 45);
  twice(g, (p) => p.m(w, h).a(w, y, 90, 90).l(0, y).a(w, y, 180, 90));
  g.T(w - cos(w, 45), it, w, h - it);
});
add("leftBrace", [8333, 50000], (g, a, c) => {
  const { w, h, ss, hc } = g, y3 = k(h, c = pin(0, c, 1e5)), y = k(ss, pin(0, a, div((min(1e5 - c, c) / 2) * h, ss))), it = y - sin(y, 45);
  twice(g, (p) => p.m(w, h).a(hc, y, 90, 90).l(hc, y3 + y).a(hc, y, 0, -90).a(hc, y, 90, -90).l(hc, y).a(hc, y, 180, 90));
  g.T(w - cos(hc, 45), it, w, h - it);
});
turned("rightBracket", "leftBracket", "x");
turned("rightBrace", "leftBrace", "x");
add("bracketPair", [16667], (g, a) => {
  const { w, h } = g, x = half(g, a), i = k(x, IN);
  corners(g.P("norm", false), w, h, x, x, x, x);
  g.P("none").m(x, h).a(x, x, 90, 90).l(0, x).a(x, x, 180, 90).m(w - x, 0).a(x, x, 270, 90).l(w, h - x).a(x, x, 0, 90);
  g.T(i, i, w - i, h - i);
});
add("bracePair", [8333], (g, a) => {
  const { w, h, vc } = g, x = k(g.ss, pin(0, a, 25000)), i = k(x, IN), X = w - x;
  const left = (p) => p.m(2 * x, h).a(x, x, 90, 90).l(x, vc + x).a(x, x, 0, -90).a(x, x, 90, -90).l(x, x).a(x, x, 180, 90);
  const right = (p) => p.a(x, x, 270, 90).l(X, vc - x).a(x, x, 180, -90).a(x, x, 270, -90).l(X, h - x).a(x, x, 0, 90);
  right(left(g.P("norm", false)).l(w - 2 * x, 0)).z();
  right(left(g.P("none")).m(w - 2 * x, 0));
  g.T(x + i, i, X - i, h - i);
});

// ---- block arrows, each drawn pointing right

add("rightArrow", [50000, 50000], (g, a, c) => {
  const { w, h, ss, vc } = g, d = (h * pin(0, a, 1e5)) / 2e5, dx = k(ss, pin(0, c, div(1e5 * w, ss))), x = w - dx;
  g.P().poly(0, vc - d, x, vc - d, x, 0, w, vc, x, h, x, vc + d, 0, vc + d);
  g.T(0, vc - d, x + div((vc - d) * dx, vc), vc + d);
});
turned("leftArrow", "rightArrow", "x"); turned("downArrow", "rightArrow", "t"); turned("upArrow", "rightArrow", "ty");
add("leftRightArrow", [50000, 50000], (g, a, c) => {
  const { w, h, ss, vc } = g, d = (h * pin(0, a, 1e5)) / 2e5, x = k(ss, pin(0, c, div(50000 * w, ss))), X = w - x, i = x - div((vc - d) * x, vc);
  g.P().poly(0, vc, x, 0, x, vc - d, X, vc - d, X, 0, w, vc, X, h, X, vc + d, x, vc + d, x, h);
  g.T(i, vc - d, w - i, vc + d);
});
turned("upDownArrow", "leftRightArrow", "t");
add("stripedRightArrow", [50000, 50000], (g, a, c) => {
  const { w, h, ss, vc } = g, d = (h * pin(0, a, 1e5)) / 2e5, dx = k(ss, pin(0, c, div(84375 * w, ss))), x = w - dx, t = vc - d, b = vc + d, s = (ss * 5) / 32;
  g.P().box(0, t, ss / 32, b).box(ss / 16, t, ss / 8, b).poly(s, t, x, t, x, 0, w, vc, x, h, x, b, s, b);
  g.T(s, t, w - div(d * dx, vc), b);
});
add("notchedRightArrow", [50000, 50000], (g, a, c) => {
  const { w, h, ss, vc } = g, d = (h * pin(0, a, 1e5)) / 2e5, dx = k(ss, pin(0, c, div(1e5 * w, ss))), x = w - dx, n = div(d * dx, vc);
  g.P().poly(0, vc - d, x, vc - d, x, 0, w, vc, x, h, x, vc + d, 0, vc + d, n, vc);
  g.T(n, vc - d, w - n, vc + d);
});
add("homePlate", [50000], (g, a) => { const { w, h, ss, vc } = g, d = k(ss, pin(0, a, div(1e5 * w, ss))); g.P().poly(0, 0, w - d, 0, w, vc, w - d, h, 0, h); g.T(0, 0, w - d / 2, h); });
add("chevron", [50000], (g, a) => {
  const { w, h, ss, vc } = g, x = k(ss, pin(0, a, div(1e5 * w, ss))), X = w - x;
  g.P().poly(0, 0, X, 0, w, vc, X, h, 0, h, x, vc);
  g.T(X > x ? x : 0, 0, X > x ? X : w, h);
});
add("bentUpArrow", [25000, 25000, 25000], (g, a, c, e) => {
  const { w, h } = g, t = half(g, a), d = half(g, c), y = half(g, e), x = w - d;
  g.P().poly(0, h - t, x - t / 2, h - t, x - t / 2, y, w - 2 * d, y, x, 0, w, y, x + t / 2, y, x + t / 2, h, 0, h);
  g.T(0, h - t, x + t / 2, h);
});
add("leftUpArrow", [25000, 25000, 25000], (g, a, c, e) => {
  const { w, h, ss } = g, d = k(ss, c = pin(0, c, 50000)), t = k(ss, pin(0, a, 2 * c)) / 2, x = k(ss, pin(0, e, 1e5 - 2 * c)), cx = w - d, cy = h - d;
  g.P().poly(0, cy, x, h - 2 * d, x, cy - t, cx - t, cy - t, cx - t, x, w - 2 * d, x, cx, 0, w, x, cx + t, x, cx + t, cy + t, x, cy + t, x, h);
  g.T(div(t * x, d), cy - t, cx + t, cy + t);
});
add("leftRightUpArrow", [25000, 25000, 25000], (g, a, c, e) => {
  const { w, h, ss, hc } = g, d = k(ss, c = pin(0, c, 50000)), t = k(ss, pin(0, a, 2 * c)) / 2, x = k(ss, pin(0, e, (1e5 - 2 * c) / 2)), cy = h - d, i = div(t * x, d), X = w - x;
  g.P().poly(0, cy, x, h - 2 * d, x, cy - t, hc - t, cy - t, hc - t, x, hc - d, x, hc, 0, hc + d, x, hc + t, x, hc + t, cy - t, X, cy - t, X, h - 2 * d, w, cy, X, h, X, cy + t, x, cy + t, x, h);
  g.T(i, cy - t, w - i, cy + t);
});
add("quadArrow", [22500, 22500, 22500], (g, a, c, e) => {
  const { w, h, ss, hc, vc } = g, d = k(ss, c = pin(0, c, 50000)), t = k(ss, pin(0, a, 2 * c)) / 2, x = k(ss, pin(0, e, (1e5 - 2 * c) / 2)), i = div(t * x, d), X = w - x, Y = h - x;
  g.P().poly(0, vc, x, vc - d, x, vc - t, hc - t, vc - t, hc - t, x, hc - d, x, hc, 0, hc + d, x, hc + t, x, hc + t, vc - t, X, vc - t, X, vc - d,
    w, vc, X, vc + d, X, vc + t, hc + t, vc + t, hc + t, Y, hc + d, Y, hc, h, hc - d, Y, hc - t, Y, hc - t, vc + t, x, vc + t, x, vc + d);
  g.T(i, vc - t, w - i, vc + t);
});
add("rightArrowCallout", [25000, 25000, 25000, 64977], (g, a, c, e, f) => {
  const { w, h, ss, vc } = g, d = k(ss, c = pin(0, c, div(50000 * h, ss))), t = k(ss, pin(0, a, 2 * c)) / 2, n = k(ss, e = pin(0, e, div(1e5 * w, ss))), X = w - n;
  const x = k(w, pin(0, f, 1e5 - div(e * ss, w)));
  g.P().poly(0, 0, x, 0, x, vc - t, X, vc - t, X, vc - d, w, vc, X, vc + d, X, vc + t, x, vc + t, x, h, 0, h);
  g.T(0, 0, x, h);
});
turned("leftArrowCallout", "rightArrowCallout", "x"); turned("downArrowCallout", "rightArrowCallout", "t"); turned("upArrowCallout", "rightArrowCallout", "ty");
add("leftRightArrowCallout", [25000, 25000, 25000, 48123], (g, a, c, e, f) => {
  const { w, h, ss, hc, vc } = g, d = k(ss, c = pin(0, c, div(50000 * h, ss))), t = k(ss, pin(0, a, 2 * c)) / 2, n = k(ss, e = pin(0, e, div(50000 * w, ss))), N = w - n;
  const s = k(w, pin(0, f, 1e5 - div(e * ss, hc))) / 2, x = hc - s, X = hc + s;
  g.P().poly(0, vc, n, vc - d, n, vc - t, x, vc - t, x, 0, X, 0, X, vc - t, N, vc - t, N, vc - d, w, vc, N, vc + d, N, vc + t, X, vc + t, X, h, x, h, x, vc + t, n, vc + t, n, vc + d);
  g.T(x, 0, X, h);
});
turned("upDownArrowCallout", "leftRightArrowCallout", "t");
add("quadArrowCallout", [18515, 18515, 18515, 48123], (g, a, c, e, f) => {
  const { w, h, ss, hc, vc } = g, d = k(ss, c = pin(0, c, 50000)), t = k(ss, a = pin(0, a, 2 * c)) / 2, n = k(ss, e = pin(0, e, 50000 - c));
  f = pin(a, f, 1e5 - 2 * e);
  const sx = k(w, f) / 2, sy = k(h, f) / 2, x = hc - sx, X = hc + sx, y = vc - sy, Y = vc + sy, N = w - n, M = h - n;
  g.P().poly(0, vc, n, vc - d, n, vc - t, x, vc - t, x, y, hc - t, y, hc - t, n, hc - d, n, hc, 0, hc + d, n, hc + t, n, hc + t, y, X, y, X, vc - t, N, vc - t, N, vc - d,
    w, vc, N, vc + d, N, vc + t, X, vc + t, X, Y, hc + t, Y, hc + t, M, hc + d, M, hc, h, hc - d, M, hc - t, M, hc - t, Y, x, Y, x, vc + t, n, vc + t, n, vc + d);
  g.T(x, y, X, Y);
});
add("bentArrow", [25000, 25000, 25000, 43750], (g, a, c, e, f) => {
  const { w, h, ss } = g, d = k(ss, c = pin(0, c, 50000)), t = k(ss, pin(0, a, 2 * c)), y = d - t / 2, x = w - half(g, e);
  const R = k(ss, pin(0, f, div(1e5 * min(x, h - y), ss))), r = max(R - t, 0);
  g.P().m(0, h).l(0, y + R).a(R, R, 180, 90).l(x, y, x, 0, w, d, x, 2 * d, x, y + t, t + r, y + t).a(r, r, 270, -90).l(t, h).z();
});
add("uturnArrow", [25000, 25000, 25000, 43750, 75000], (g, a, c, e, f, i) => {
  const { w, h, ss } = g, d = k(ss, c = pin(0, c, 25000)), t = k(ss, a = pin(0, a, 2 * c)), gap = d - t / 2;
  e = pin(0, e, div((1e5 - div(a * ss, h)) * h, ss));
  const tip = k(h, pin(div((e + a) * ss, h), i, 1e5)), y = tip - k(ss, e), x = w - gap, R = k(ss, pin(0, f, div(min(x / 2, y) * 1e5, ss))), r = max(R - t, 0);
  g.P().m(0, h).l(0, R).a(R, R, 180, 90).l(x - R, 0).a(R, R, 270, 90).l(x, y, w, y, w - d, tip, w - 2 * d, y, x - t, y, x - t, t + r).a(r, r, 0, -90).l(t + r, t).a(r, r, 270, -90).l(t, h).z();
});
// A band bent round: over is whether the part with the head lies over the other, or under it.
const curved = (over, alone) => (g, a, c, e) => {
  const { w, h, ss } = g;
  c = pin(0, c, div(50000 * h, ss)); a = pin(0, a, alone ? 1e5 : c);
  const t = k(ss, a), d = k(ss, c), R = h / 2 - (t + d) / 4, ix = w * root(1 - div(t, 2 * R) ** 2), n = k(ss, pin(0, e, div(1e5 * ix, ss))), x = w - n;
  const dy = R * root(1 - div(n, w) ** 2), y = R + dy, s = at2(n, dy), cross = at2(ix, t / 2), head = [x, y - (d - t) / 2, w, h - d / 2, x, y + t + (d - t) / 2];
  if (over) {
    const front = (p) => p.m(0, R).a(w, R, 180, -s).l(...head, x, y + t).a(w, R, 180 - s, s);
    front(g.P("norm", false)).z();
    g.P("darkenLess", false).m(w, t).a(w, R, 270, cross - 90).a(w, R, 180 - cross, 90 + cross).z();
    front(g.P("none")).l(0, R).a(w, R, 180, 90).l(w, t).a(w, R, 270, cross - 90);
    return;
  }
  g.P("norm", false).m(w, h - d / 2).l(head[0], head[1], x, y).a(w, R, 180 - s, s - cross).a(w, R, 180 + cross, -s - cross).l(head[4], head[5]).z();
  g.P("darkenLess", false).m(0, R + t).a(w, R, 180, 90).l(w, 0).a(w, R, 270, -90).z();
  g.P("none").m(0, R + t).a(w, R, 180, 90).l(w, 0).a(w, R, 270, -90).l(0, R + t).a(w, R, 180, -s).l(head[4], head[5], head[2], head[3], head[0], head[1], x, y).a(w, R, 180 - s, s - cross);
};
add("curvedRightArrow", [25000, 50000, 25000], curved(true, false));
add("curvedLeftArrow", [25000, 50000, 25000], curved(false, false)); turned("curvedLeftArrow", "curvedLeftArrow", "x");
add("curvedDownArrow", [25000, 50000, 25000], curved(true, true)); turned("curvedDownArrow", "curvedDownArrow", "t");
add("curvedUpArrow", [25000, 50000, 25000], curved(false, true)); turned("curvedUpArrow", "curvedUpArrow", "ty");
add("swooshArrow", [25000, 16667], (g, a, c) => {
  const { w, h, ss } = g, d = k(h, pin(1, a, 75000)), x = w - k(ss, pin(0, c, div(70000 * w, ss))), y = ss / 8, tan = Math.tan((90 / 14) * RAD), fx = x + d * tan, fy = y + d;
  g.P().m(0, h).q(w / 6, h / 3, x, y).l(x - y * tan, 0, w, (fy + y) / 2 - h / 20, fx + y * tan, fy + y, fx, fy).q(w / 4, fy + h / 12, 0, h).z();
});
// Arrows round a circle. way: 1 clockwise, -1 the other way, 0 a head at both ends.
const circular = (way) => (g, a, c, e, f, i) => {
  const { ss, hc, vc } = g;
  i = pin(0, i, 25000); a = pin(0, a, 2 * i);
  const en = pin(1, e, 21599999) / 60000, st = angle(f), t = k(ss, a), hw = k(ss, i), X = hc + t / 2 - hw, Y = vc + t / 2 - hw, x = X - t, y = Y - t, mx = x + t / 2, my = y + t / 2;
  // Where the line through p and q meets an ellipse, on q's side.
  const meet = (rx, ry, [px, py], [qx, qy]) => {
    const A = div(px, rx), B = div(py, ry), C = div(qx, rx) - A, D = div(qy, ry) - B, m = C * C + D * D, n = A * C + B * D, u = div(-n + root(n * n - m * (A * A + B * B - 1)), m);
    return [px + u * (qx - px), py + u * (qy - py)];
  };
  const head = (at, d) => {
    const mid = onEllipse(mx, my, at), most = Math.asin(min(1, div(min(x, y), hypot(...mid)))) / RAD || 0, to = at + d * pin(0, (way < 0 ? -c : c) / 60000, most);
    const out = [mid[0] + cos(hw, to), mid[1] + sin(hw, to)], inn = [mid[0] - cos(hw, to), mid[1] - sin(hw, to)], outer = meet(X, Y, inn, out), q = meet(x, y, out, inn);
    const inside = meet(x, y, inn, out), near = hypot(q[0] - inn[0], q[1] - inn[1]) < hypot(inside[0] - inn[0], inside[1] - inn[1]) ? q : inside;
    return { tip: onEllipse(mx, my, to), out, inn, outer, inner: near };
  };
  const at = ([u, v]) => [hc + u, vc + v], seen = (p) => at2(p[0], p[1]), p = g.P(), E = head(en, way || 1);
  if (way) {
    const sweep = way > 0 ? turn(st, seen(E.outer)) % 360 : -(turn(seen(E.outer), st) % 360), back = way > 0 ? -(turn(st, seen(E.inner)) % 360) : turn(seen(E.inner), st) % 360;
    p.m(...at(onEllipse(X, Y, st))).a(X, Y, st, sweep).l(...at(E.out), ...at(E.tip), ...at(E.inn), ...at(E.inner)).a(x, y, seen(E.inner), back).z();
  } else {
    const S = head(st, -1);
    p.m(...at(S.tip)).l(...at(S.out), ...at(S.outer)).a(X, Y, seen(S.outer), turn(seen(S.outer), seen(E.outer)) % 360);
    p.l(...at(E.out), ...at(E.tip), ...at(E.inn), ...at(E.inner)).a(x, y, seen(E.inner), -(turn(seen(S.inner), seen(E.inner)) % 360)).l(...at(S.inn)).z();
  }
  g.inner(X, Y);
};
add("circularArrow", [12500, 1142319, 20457681, 10800000, 12500], circular(1));
add("leftCircularArrow", [12500, -1142319, 1142319, 10800000, 12500], circular(-1));
add("leftRightCircularArrow", [12500, 1142319, 20457681, 11942319, 12500], circular(0));

// ---- ribbons, scrolls and waves

add("ribbon", [16667, 50000], (g, a, c) => {
  const { w, h, hc } = g, e = w / 8, s = w / 32, half2 = k(w, pin(25000, c, 75000)) / 2, d = k(h, pin(0, a, 33333)), y = d / 2, r = d / 4, Y = h - d, x2 = hc - half2, x9 = hc + half2, x3 = x2 + s, x8 = x9 - s, x5 = x2 + e, x6 = x9 - e;
  const whole = (p) => p.m(0, 0).l(x5 - s, 0).a(s, r, 270, 180).l(x3, y).a(s, r, 270, -180).l(x8, d).a(s, r, 90, -180).l(x6 + s, y).a(s, r, 90, 180).l(w, 0, w - e, Y / 2, w, Y, x9, Y, x9, h - r).a(s, r, 0, 90).l(x3, h).a(s, r, 90, 90).l(x2, Y, 0, Y, e, Y / 2).z();
  whole(g.P("norm", false));
  g.P("darkenLess", false).m(x5, r).a(s, r, 0, 90).l(x3, y).a(s, r, 270, -180).l(x5, d).z().m(x6, r).a(s, r, 180, -90).l(x8, y).a(s, r, 270, 180).l(x6, d).z();
  whole(g.P("none")).m(x5, r).l(x5, d).m(x6, d).l(x6, r).m(x2, Y).l(x2, d - r).m(x9, d - r).l(x9, Y);
  g.T(x2, d, x9, h);
});
turned("ribbon2", "ribbon", "y");
add("ellipseRibbon", [25000, 50000, 12500], (g, a, c, e) => {
  const { w, h, hc } = g, d = k(h, a = pin(0, a, 1e5)), x2 = hc - k(w, pin(25000, c, 75000)) / 2, x3 = x2 + w / 8, x4 = w - x3, x5 = w - x2, dy = k(h, pin(max(0, a - (1e5 - a) / 2), e, a));
  const f = div(4 * dy, w), bow = (x) => f * (x - div(x * x, w)), drop = d - dy, H = h - d, y1 = bow(x3), y3 = bow(x2) + drop, cy3 = 2 * d - y3, y5 = bow(x2) + H, y6 = y3 + H, y7 = y1 + drop, y2 = ((dy * 14) / 16 + H) / 2;
  const whole = (p) => p.m(0, 0).q(x3 / 2, (f * x3) / 2, x3, y1).l(x2, y3).q(hc, cy3, x5, y3).l(x4, y1).q(w - x3 / 2, (f * x3) / 2, w, 0).l((w * 7) / 8, y2, w, H).q(w - x2 / 2, (f * x2) / 2 + H, x5, y5).l(x5, y6).q(hc, cy3 + H, x2, y6).l(x2, y5).q(x2 / 2, (f * x2) / 2 + H, 0, H).l(w / 8, y2).z();
  whole(g.P("norm", false));
  g.P("darkenLess", false).m(x3, y7).l(x3, y1, x2, y3).q(hc, cy3, x5, y3).l(x4, y1, x4, y7).q(hc, 2 * d - y7, x3, y7).z();
  whole(g.P("none")).m(x2, y5).l(x2, y3).m(x5, y3).l(x5, y5).m(x3, y1).l(x3, y7).m(x4, y7).l(x4, y1);
  g.T(x2, d, x5, y6);
});
turned("ellipseRibbon2", "ellipseRibbon", "y");
add("leftRightRibbon", [50000, 50000, 16667], (g, a, c, e) => {
  const { w, h, ss, hc, vc } = g, s = w / 32;
  e = pin(0, e, 33333);
  const x = k(ss, pin(0, c, div(1e5 * (hc - s), ss))), X = w - x, d = k(h, pin(0, a, 1e5 - e)) / 2, y1 = vc - k(h, e) / 2 - d, y2 = y1 + d, y4 = 2 * y2, y3 = y4 - y1, r = k(ss, e) / 4;
  const whole = (p) => p.m(0, y2).l(x, 0, x, y1, hc, y1).a(s, r, 270, 180).a(s, r, 270, -180).l(X, h - y3, X, h - y4, w, h - y2, X, h, X, h - y1, hc, h - y1).a(s, r, 90, 90).l(hc - s, y3, x, y3, x, y4).z();
  whole(g.P("norm", false));
  g.P("darkenLess", false).m(hc + s, y1 + r).a(s, r, 0, 90).a(s, r, 270, -180).l(hc + s, h - y3).z();
  whole(g.P("none")).m(hc + s, y1 + r).l(hc + s, h - y3).m(hc - s, h - y3 - r).l(hc - s, y3);
  g.T(x, y1, X, h - y1);
});
add("verticalScroll", [12500], (g, a) => {
  const { w, h } = g, c = k(g.ss, pin(0, a, 25000)), c2 = c / 2, c4 = c / 4, x3 = c + c2, X = w - c, Y = h - c2;
  g.P("norm", false).m(c2, h).a(c2, c2, 90, -90).l(c2, Y).a(c4, c4, 90, -180).l(c, h - c, c, c2).a(c2, c2, 180, 90).l(w - c2, 0).a(c2, c2, 270, 180).l(X, c, X, Y).a(c2, c2, 0, 90).z();
  g.P("darkenLess", false).m(2 * c, c2).a(c2, c2, 0, 90).a(c4, c4, 90, 180).z().m(c, Y).a(c2, c2, 0, 270).a(c4, c4, 270, 180).z();
  g.P("none").m(c, h - c).l(c, c2).a(c2, c2, 180, 90).l(w - c2, 0).a(c2, c2, 270, 180).l(X, c, X, Y).a(c2, c2, 0, 90).l(c2, h).a(c2, c2, 90, 180).z()
    .m(x3, 0).a(c2, c2, 270, 180).a(c4, c4, 90, 180).l(2 * c, c2).m(X, c).l(x3, c).m(c2, h - c).a(c4, c4, 270, 180).l(c, Y).m(c2, h).a(c2, c2, 90, -90).l(c, h - c);
  g.T(c, c, X, Y);
});
turned("horizontalScroll", "verticalScroll", "t");
const wave = (name, adj, most, humps) => add(name, [adj, 0], (g, a, c) => {
  const { w, h } = g, y = k(h, pin(0, a, most)), d = (y * 10) / 3, off = k(w, pin(-10000, c, 10000)) * 2, x2 = max(0, -off), x5 = w - max(0, off), x6 = max(0, off), step = (x5 - x2) / (3 * humps), p = g.P().m(x2, y);
  for (let i = 0; i < humps; i++) { const x = x2 + 3 * i * step; p.c(x + step, y - d, x + 2 * step, y + d, x + 3 * step, y); }
  for (let i = humps; i-- > 0;) { const x = x6 + 3 * i * step; if (i === humps - 1) p.l(x + 3 * step, h - y); p.c(x + 2 * step, h - y + d, x + step, h - y - d, x, h - y); }
  p.z();
  g.T(max(x2, x6), 2 * y, min(x5, x6 + x5 - x2), h - 2 * y);
});
wave("wave", 12500, 20000, 1);
wave("doubleWave", 6250, 12500, 2);

// ---- callouts

const wedge = (g, a, c, u) => {
  const { w, h, hc, vc } = g, dx = k(w, a), dy = k(h, c), x = hc + dx, y = vc + dy, upright = abs(dy) > abs(div(dx * h, w)), i = k(u, IN);
  const x1 = (w * (dx > 0 ? 7 : 2)) / 12, x2 = (w * (dx > 0 ? 10 : 5)) / 12, y1 = (h * (dy > 0 ? 7 : 2)) / 12, y2 = (h * (dy > 0 ? 10 : 5)) / 12, p = g.P().m(0, u);
  const corner = (st) => { if (u) p.a(u, u, st, 90); };
  corner(180); if (upright && dy <= 0) p.l(x1, 0, x, y, x2, 0);
  p.l(w - u, 0); corner(270); if (!upright && dx > 0) p.l(w, y1, x, y, w, y2);
  p.l(w, h - u); corner(0); if (upright && dy > 0) p.l(x2, h, x, y, x1, h);
  p.l(u, h); corner(90); if (!upright && dx <= 0) p.l(0, y2, x, y, 0, y1);
  p.z();
  g.T(i, i, w - i, h - i);
};
add("wedgeRectCallout", [-20833, 62500], (g, a, c) => wedge(g, a, c, 0));
add("wedgeRoundRectCallout", [-20833, 62500, 16667], (g, a, c, e) => wedge(g, a, c, half(g, e)));
add("wedgeEllipseCallout", [-20833, 62500], (g, a, c) => {
  const { w, h, hc, vc } = g, dx = k(w, a), dy = k(h, c), to = at2(dx * h, dy * w), p = [cos(hc, to + 11), sin(vc, to + 11)], q = [cos(hc, to - 11), sin(vc, to - 11)], st = at2(...p);
  g.P().m(hc + dx, vc + dy).l(hc + p[0], vc + p[1]).a(hc, vc, st, turn(st, at2(...q))).z();
  g.inner();
});
// Boxes with a line to them: y, x of each of its points. accent is a bar beside the box, border a line round it.
for (const [n, adj] of [[1, [18750, -8333, 112500, -38333]], [2, [18750, -8333, 18750, -16667, 112500, -46667]], [3, [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333]]]) {
  for (const [name, accent, border] of [["callout", 0, 0], ["accentCallout", 1, 0], ["borderCallout", 0, 1], ["accentBorderCallout", 1, 1]]) {
    add(name + n, adj, (g, ...v) => {
      const at = (i) => [k(g.w, v[i + 1]), k(g.h, v[i])], p = [];
      g.P("norm", !!border).box(0, 0, g.w, g.h);
      if (accent) g.P("none").m(at(0)[0], 0).l(at(0)[0], g.h);
      for (let i = 2; i < v.length; i += 2) p.push(...at(i));
      g.P("none").m(...at(0)).l(...p);
    });
  }
}

// ---- lines

add("line straightConnector1", [], (g) => g.P("none").m(0, 0).l(g.w, g.h));
turned("lineInv", "line", "y");
add("bentConnector2", [], (g) => g.P("none").m(0, 0).l(g.w, 0, g.w, g.h));
add("bentConnector3", [50000], (g, a) => { const { w, h } = g, x = k(w, a); g.P("none").m(0, 0).l(x, 0, x, h, w, h); });
add("bentConnector4", [50000, 50000], (g, a, c) => { const { w, h } = g, x = k(w, a), y = k(h, c); g.P("none").m(0, 0).l(x, 0, x, y, w, y, w, h); });
add("bentConnector5", [50000, 50000, 50000], (g, a, c, e) => { const { w, h } = g, x = k(w, a), y = k(h, c), X = k(w, e); g.P("none").m(0, 0).l(x, 0, x, y, X, y, X, h, w, h); });
add("curvedConnector2", [], (g) => { const { w, h, hc, vc } = g; g.P("none").m(0, 0).c(hc, 0, w, vc, w, h); });
add("curvedConnector3", [50000], (g, a) => { const { w, h, vc } = g, x = k(w, a); g.P("none").m(0, 0).c(x / 2, 0, x, h / 4, x, vc).c(x, h * 0.75, (w + x) / 2, h, w, h); });
add("curvedConnector4", [50000, 50000], (g, a, c) => {
  const { w, h } = g, x = k(w, a), y = k(h, c), m = (x + w) / 2;
  g.P("none").m(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, y * 0.75, (x + m) / 2, y, m, y).c((m + w) / 2, y, w, (y + h) / 2, w, h);
});
add("curvedConnector5", [50000, 50000, 50000], (g, a, c, e) => {
  const { w, h } = g, x = k(w, a), y = k(h, c), X = k(w, e), m = (x + X) / 2, n = (y + h) / 2;
  g.P("none").m(0, 0).c(x / 2, 0, x, y / 4, x, y / 2).c(x, y * 0.75, (x + m) / 2, y, m, y).c((m + X) / 2, y, X, (y + n) / 2, X, n).c(X, (n + h) / 2, (X + w) / 2, h, w, h);
});

// ---- flow charts, on small grids

const flow = (name, grid, words, draw) => add(`flowChart${name}`, [], (g) => { draw((fill, stroke) => g.P(fill, stroke, grid), g); g.T(...words.map((v, i) => v * (i % 2 ? g.h : g.w))); });
flow("InputOutput", 5, [0.2, 0, 0.8, 1], (P) => P().poly(0, 5, 1, 0, 5, 0, 4, 5));
flow("PredefinedProcess", 8, [1 / 8, 0, 7 / 8, 1], (P) => { P("norm", false).box(0, 0, 8, 8); P("none").m(1, 0).l(1, 8).m(7, 0).l(7, 8); P("none").box(0, 0, 8, 8); });
flow("InternalStorage", 8, [1 / 8, 1 / 8, 1, 1], (P) => { P("norm", false).box(0, 0, 8, 8); P("none").m(1, 0).l(1, 8).m(0, 1).l(8, 1); P("none").box(0, 0, 8, 8); });
flow("Document", 21600, [0, 0, 1, 17322 / 21600], (P) => P().m(0, 0).l(21600, 0, 21600, 17322).c(10800, 17322, 10800, 23922, 0, 20172).z());
flow("Multidocument", 21600, [0, 3675 / 21600, 18595 / 21600, 18022 / 21600], (P) => {
  const front = (p) => p.m(0, 20782).c(9298, 23542, 9298, 18022, 18595, 18022).l(18595, 3675, 0, 3675).z();
  const middle = (p) => p.m(1532, 3675).l(1532, 1815, 20000, 1815, 20000, 16252).c(19298, 16252, 18595, 16352, 18595, 16352);
  const back = (p) => p.m(2972, 1815).l(2972, 0, 21600, 0, 21600, 14392).c(20800, 14392, 20000, 14467, 20000, 14467);
  back(middle(front(P("norm", false))).l(18595, 3675).z()).l(20000, 1815).z();
  back(middle(front(P("none"))));
});
flow("Terminator", 21600, [1018 / 21600, 3163 / 21600, 20582 / 21600, 18437 / 21600], (P) => P().m(3475, 0).l(18125, 0).a(3475, 10800, 270, 180).l(3475, 21600).a(3475, 10800, 90, 180).z());
flow("Preparation", 10, [0.2, 0, 0.8, 1], (P) => P().poly(0, 5, 2, 0, 8, 0, 10, 5, 8, 10, 2, 10));
flow("ManualInput", 5, [0, 0.2, 1, 1], (P) => P().poly(0, 1, 5, 0, 5, 5, 0, 5));
flow("ManualOperation", 5, [0.2, 0, 0.8, 1], (P) => P().poly(0, 0, 5, 0, 4, 5, 1, 5));
flow("PunchedCard", 5, [0, 0.2, 1, 1], (P) => P().poly(0, 1, 1, 0, 5, 0, 5, 5, 0, 5));
flow("PunchedTape", 20, [0, 0.2, 1, 0.8], (P) => P().m(0, 2).a(5, 2, 180, -180).a(5, 2, 180, 180).l(20, 18).a(5, 2, 0, -180).a(5, 2, 0, 180).z());
const IN1 = 0.5 - Math.SQRT1_2 / 2, IN2 = 1 - IN1;
flow("SummingJunction", 1, [IN1, IN1, IN2, IN2], (P) => { P("norm", false).ell(0.5, 0.5, 0.5, 0.5); P("none").m(IN1, IN1).l(IN2, IN2).m(IN2, IN1).l(IN1, IN2); P("none").ell(0.5, 0.5, 0.5, 0.5); });
flow("Or", 1, [IN1, IN1, IN2, IN2], (P) => { P("norm", false).ell(0.5, 0.5, 0.5, 0.5); P("none").m(0.5, 0).l(0.5, 1).m(0, 0.5).l(1, 0.5); P("none").ell(0.5, 0.5, 0.5, 0.5); });
flow("Collate", 2, [0.25, 0.25, 0.75, 0.75], (P) => P().poly(0, 0, 2, 0, 1, 1, 2, 2, 0, 2, 1, 1));
flow("Sort", 2, [0.25, 0.25, 0.75, 0.75], (P) => { P("norm", false).poly(0, 1, 1, 0, 2, 1, 1, 2); P("none").m(0, 1).l(2, 1); P("none").poly(0, 1, 1, 0, 2, 1, 1, 2); });
flow("OfflineStorage", 10, [0.25, 0, 0.75, 0.5], (P) => { P("norm", false).poly(0, 0, 10, 0, 5, 10); P("none").m(4, 8).l(6, 8); P("none").poly(0, 0, 10, 0, 5, 10); });
flow("OnlineStorage", 6, [1 / 6, 0, 5 / 6, 1], (P) => P().m(1, 0).l(6, 0).a(1, 3, 270, -180).l(1, 6).a(1, 3, 90, 180).z());
flow("MagneticTape", 1, [IN1, IN1, IN2, IN2], (P) => P().m(0.5, 1).a(0.5, 0.5, 90, 315).l(1, IN2, 1, 1).z());
flow("MagneticDisk", 6, [0, 1 / 3, 1, 5 / 6], (P) => {
  const whole = (p) => p.m(0, 1).a(3, 1, 180, 180).l(6, 5).a(3, 1, 0, 180).z();
  whole(P("norm", false)); P("none").m(6, 1).a(3, 1, 0, 180); whole(P("none"));
});
flow("MagneticDrum", 6, [1 / 6, 0, 2 / 3, 1], (P) => {
  const whole = (p) => p.m(1, 0).l(5, 0).a(1, 3, 270, 180).l(1, 6).a(1, 3, 90, 180).z();
  whole(P("norm", false)); P("none").m(5, 6).a(1, 3, 90, 180); whole(P("none"));
});
flow("Display", 6, [1 / 6, 0, 5 / 6, 1], (P) => P().m(0, 3).l(1, 0, 5, 0).a(1, 3, 270, 180).l(1, 6).z());
flow("Delay", 2, [0, IN1, IN2, IN2], (P) => P().m(0, 0).l(1, 0).a(1, 1, 270, 180).l(0, 2).z());
flow("OffpageConnector", 10, [0, 0, 1, 0.8], (P) => P().poly(0, 0, 10, 0, 10, 8, 5, 10, 0, 8));

// ---- maths and charts

const WIDE = 73490; // how much of the box a sign takes
add("mathPlus", [23520], (g, a) => {
  const { w, h, hc, vc } = g, dx = k(w, WIDE) / 2, dy = k(h, WIDE) / 2, t = k(g.ss, pin(0, a, WIDE)) / 2;
  g.P().poly(hc - dx, vc - t, hc - t, vc - t, hc - t, vc - dy, hc + t, vc - dy, hc + t, vc - t, hc + dx, vc - t, hc + dx, vc + t, hc + t, vc + t, hc + t, vc + dy, hc - t, vc + dy, hc - t, vc + t, hc - dx, vc + t);
  g.T(hc - dx, vc - t, hc + dx, vc + t);
});
add("mathMinus", [23520], (g, a) => { const { w, h, hc, vc } = g, dx = k(w, WIDE) / 2, t = k(h, pin(0, a, 1e5)) / 2; g.P().box(hc - dx, vc - t, hc + dx, vc + t); g.T(hc - dx, vc - t, hc + dx, vc + t); });
add("mathMultiply", [23520], (g, a) => {
  const { w, h, hc, vc, ss } = g, t = k(ss, pin(0, a, 51965)), far = hypot(w, h), c = div(w, far), s = div(h, far), m = (far * (1 - 0.51965)) / 2, xa = c * m - (s * t) / 2, ya = s * m + (c * t) / 2, xb = c * m + (s * t) / 2, yb = s * m - (c * t) / 2;
  const yc = yb + div((hc - xb) * s, c), xl = xa + div((vc - ya) * c, s);
  g.P().poly(xa, ya, xb, yb, hc, yc, w - xb, yb, w - xa, ya, w - xl, vc, w - xa, h - ya, w - xb, h - yb, hc, h - yc, xb, h - yb, xa, h - ya, xl, vc);
  g.T(xa, yb, w - xa, h - yb);
});
add("mathDivide", [23520, 5880, 11760], (g, a, c, e) => {
  const { w, h, hc, vc } = g;
  a = pin(1000, a, 36745); e = pin(1000, e, min((WIDE - a) / 4, div(36745 * w, h))); c = pin(0, c, WIDE - 4 * e - a);
  const t = k(h, a) / 2, r = k(h, e), y = vc - t - k(h, c) - r, dx = k(w, WIDE) / 2;
  g.P().ell(hc, y, r, r).ell(hc, h - y, r, r).box(hc - dx, vc - t, hc + dx, vc + t);
  g.T(hc - dx, vc - t, hc + dx, vc + t);
});
add("mathEqual", [23520, 11760], (g, a, c) => {
  const { w, h, hc, vc } = g, t = k(h, a = pin(0, a, 36745)), d = k(h, pin(0, c, 1e5 - 2 * a)) / 2, dx = k(w, WIDE) / 2;
  g.P().box(hc - dx, vc - d - t, hc + dx, vc - d).box(hc - dx, vc + d, hc + dx, vc + d + t);
  g.T(hc - dx, vc - d - t, hc + dx, vc + d + t);
});
add("mathNotEqual", [23520, 6600000, 11760], (g, a, c, e) => {
  const { w, h, hc, vc } = g, t = k(h, a = pin(0, a, 50000)), d = k(h, pin(0, e, 1e5 - 2 * a)) / 2, dx = k(w, WIDE) / 2, lean = pin(4200000, c, 6600000) / 60000 - 90;
  const run = vc * Math.tan(lean * RAD), len = hypot(run, vc), bw = div(len * t, vc), y1 = vc - d - t, y2 = vc - d, y3 = vc + d, y4 = vc + d + t, x7 = hc + run - bw / 2, at = (y) => x7 - div(run * y, vc), L = hc - dx, R = hc + dx;
  const cut = div(t * vc, len), up = div(t * run, len), [lx, ly, rx, ry] = lean > 0 ? [x7, 0, x7 + cut, up] : [x7 + bw - cut, -up, x7 + bw, 0];
  g.P().poly(L, y1, at(y1), y1, lx, ly, rx, ry, at(y1) + bw, y1, R, y1, R, y2, at(y2) + bw, y2, at(y3) + bw, y3, R, y3, R, y4, at(y4) + bw, y4, w - lx, h - ly, w - rx, h - ry, at(y4), y4, L, y4, L, y3, at(y3), y3, at(y2), y2, L, y2);
  g.T(L, y1, R, y4);
});
for (const [name, lines] of [["chartX", [[0, 0, 10, 10], [0, 10, 10, 0]]], ["chartPlus", [[5, 0, 5, 10], [0, 5, 10, 5]]], ["chartStar", [[0, 0, 10, 10], [0, 10, 10, 0], [5, 0, 5, 10]]]]) {
  add(name, [], (g) => { g.P("norm", false).box(0, 0, g.w, g.h); const p = g.P("none", true, 10); for (const [a, b, c, d] of lines) p.m(a, b).l(c, d); });
}
const tabs = (name, draw) => add(name, [], (g) => { const { w, h } = g, d = hypot(w, h) / 20; draw(g.P(), w, h, d); g.T(d, d, w - d, h - d); });
tabs("cornerTabs", (p, w, h, d) => p.poly(0, 0, d, 0, 0, d).poly(0, h - d, d, h, 0, h).poly(w - d, 0, w, 0, w, d).poly(w, h - d, w, h, w - d, h));
tabs("squareTabs", (p, w, h, d) => p.box(0, 0, d, d).box(0, h - d, d, h).box(w - d, 0, w, d).box(w - d, h - d, w, h));
tabs("plaqueTabs", (p, w, h, d) => p.m(0, 0).l(d, 0).a(d, d, 0, 90).z().m(0, h - d).a(d, d, 270, 90).l(0, h).z().m(w, 0).l(w, d).a(d, d, 90, 90).z().m(w - d, h).a(d, d, 180, 90).l(w, h).z());

// ---- action buttons: the button, its picture on a square grid in the middle, the lines of both

const button = (name, grid, draw, share = 0.75) => add(`actionButton${name}`, [], (g) => {
  const s = (g.ss * share) / grid, P = (fill, stroke) => {
    const pen = g.P(fill, stroke), X = (x) => g.hc + (x - grid / 2) * s, Y = (y) => g.vc + (y - grid / 2) * s, to = (p) => p.map((v, i) => (i % 2 ? Y(v) : X(v)));
    const own = { m: (...p) => (pen.m(...to(p)), own), l: (...p) => (pen.l(...to(p)), own), a: (rx, ry, st, sw) => (pen.a(rx * s, ry * s, st, sw), own), z: () => (pen.z(), own), poly: (...p) => (pen.poly(...to(p)), own), ell: (x, y, r) => (pen.ell(X(x), Y(y), r * s, r * s), own) };
    return own;
  };
  g.P("norm", false).box(0, 0, g.w, g.h);
  draw(P);
  g.P("none").box(0, 0, g.w, g.h);
});
const both = (P, draw) => { draw(P("darken", false)); draw(P("none")); };
button("ForwardNext", 2, (P) => both(P, (p) => p.poly(2, 1, 0, 0, 0, 2)));
turned("actionButtonBackPrevious", "actionButtonForwardNext", "x");
button("End", 8, (P) => both(P, (p) => p.poly(6, 4, 0, 0, 0, 8).poly(7, 0, 8, 0, 8, 8, 7, 8)));
turned("actionButtonBeginning", "actionButtonEnd", "x");
button("Home", 16, (P) => {
  P("darkenLess", false).poly(11, 3, 11, 1, 13, 1, 13, 5).poly(2, 8, 2, 16, 7, 16, 7, 12, 9, 12, 9, 16, 14, 16, 14, 8);
  P("darken", false).poly(8, 0, 0, 8, 16, 8).poly(7, 12, 9, 12, 9, 16, 7, 16);
  P("none").poly(8, 0, 11, 3, 11, 1, 13, 1, 13, 5, 16, 8, 14, 8, 14, 16, 2, 16, 2, 8, 0, 8).m(11, 3).l(13, 5).m(14, 8).l(2, 8).m(7, 16).l(7, 12, 9, 12, 9, 16);
});
button("Help", 28, (P) => both(P, (p) => p.m(6, 8).a(8, 8, 180, 180).a(4, 6, 0, 90).a(2, 3, 270, -90).l(16, 21, 12, 21, 12, 17).a(4, 6, 180, 90).a(2, 3, 90, -90).a(4, 4, 0, -180).z().ell(14, 25, 3)));
button("Information", 32, (P) => {
  const sign = (p) => p.ell(16, 4, 3).poly(10, 10, 10, 12, 13, 12, 13, 26, 10, 26, 10, 28, 22, 28, 22, 26, 19, 26, 19, 10);
  P("darken", false).ell(16, 16, 16); sign(P("lighten", false)); sign(P("none").ell(16, 16, 16));
});
button("Return", 8, (P) => both(P, (p) => p.m(8, 2).l(6, 0, 4, 2, 5, 2, 5, 5).a(1, 1, 0, 90).l(3, 6).a(1, 1, 90, 90).l(2, 2, 0, 2, 0, 5).a(3, 3, 180, -90).l(4, 8).a(3, 3, 90, -90).l(7, 2).z()));
button("Document", 8, (P) => {
  P("darkenLess", false).poly(1, 0, 5, 0, 5, 2, 7, 2, 7, 8, 1, 8); P("darken", false).poly(5, 0, 5, 2, 7, 2);
  P("none").poly(1, 0, 5, 0, 7, 2, 7, 8, 1, 8).m(7, 2).l(5, 2, 5, 0);
});
button("Sound", 16, (P) => {
  P("darken", false).poly(0, 5, 5, 5, 10, 0, 10, 16, 5, 11, 0, 11);
  P("none").poly(0, 5, 5, 5, 10, 0, 10, 16, 5, 11, 0, 11).m(12, 5).l(16, 2).m(12, 8).l(16, 8).m(12, 11).l(16, 14);
});
button("Movie", 21600, (P) => both(P, (p) => p.poly(0, 5280, 0, 9555, 1455, 9555, 1905, 9067, 2325, 9067, 2325, 15592, 17010, 15592, 17010, 13342, 19335, 13342, 20595, 14580, 21600, 14580, 21600, 6630, 20595, 6630, 19725, 7492, 17010, 7492, 17010, 6630, 16155, 5730, 1905, 5730, 1455, 5280)));

export const SHAPE_NAMES = [...SHAPES.keys()];

const size = (v) => (typeof v === "number" && Number.isFinite(v) ? min(MOST, abs(v)) : null);

export function shapePaths(name, w, h, adj = {}) {
  const it = SHAPES.get(name);
  if (!it || (w = size(w)) === null || (h = size(h)) === null) return null;
  const g = new Shape(w, h, adj, it.flip);
  it.draw(g, ...it.adj.map((or, i) => g.A(`adj${i + 1}`, i ? or : g.A("adj", or))));
  return g.done();
}

// ---- shapes a file draws itself

const EMU = 9525; // of PowerPoint's units in a pixel
const PARTS = [2, 3, 4, 5, 6, 8, 10, 12, 16, 32];
function known(w, h) {
  const ss = min(w, h), v = new Map(Object.entries({ w, h, l: 0, t: 0, r: w, b: h, hc: w / 2, vc: h / 2, ss, ls: max(w, h), cd2: 108e5, cd3: 72e5, cd4: 54e5, cd8: 27e5, "3cd4": 162e5, "3cd8": 81e5, "5cd8": 135e5, "7cd8": 189e5 }));
  for (const n of PARTS) { v.set(`wd${n}`, w / n); v.set(`hd${n}`, h / n); v.set(`ssd${n}`, ss / n); }
  return v;
}
const deg = (a) => a / 60000;
const FORMULAS = {
  val: (x) => x, "*/": (x, y, z) => div(x * y, z), "+-": (x, y, z) => x + y - z, "+/": (x, y, z) => div(x + y, z), "?:": (x, y, z) => (x > 0 ? y : z),
  abs: (x) => abs(x), sqrt: (x) => root(x), max: (x, y) => max(x, y), min: (x, y) => min(x, y), mod: (x, y, z) => hypot(x, y, z), pin: (x, y, z) => pin(x, y, z),
  at2: (x, y) => at2(x, y) * 60000, cos: (x, y) => cos(x, deg(y)), sin: (x, y) => sin(x, deg(y)), tan: (x, y) => x * Math.tan(deg(y) * RAD),
  cat2: (x, y, z) => x * Math.cos(Math.atan2(z, y)), sat2: (x, y, z) => x * Math.sin(Math.atan2(z, y)),
};
const BIG = 1e15, sane = (v) => (Number.isFinite(v) ? pin(-BIG, v, BIG) : 0);

export function customPaths(geom, w, h, unit = EMU) {
  if (!geom?.c || (w = size(w)) === null || (h = size(h)) === null) return null;
  if (!(size(unit) > 0)) unit = EMU;
  const guides = [...kids(kid(geom, "a:avLst"), "a:gd"), ...kids(kid(geom, "a:gdLst"), "a:gd")], list = kids(kid(geom, "a:pathLst"), "a:path");
  if (guides.length > MAX_GUIDES || list.length > MAX_PATHS) return null;
  // A number, or the name of a guide worked out before; anything else is 0.
  const own = known(w * unit, h * unit), vals = new Map(own);
  const read = (s) => { s = String(s ?? "").slice(0, 200).trim(); return vals.has(s) ? vals.get(s) : /^[+-]?\d+(\.\d+)?$/.test(s) ? sane(Number(s)) : 0; };
  for (const { a } of guides) {
    if (!a.name || own.has(a.name)) continue;
    const [op, ...of] = String(a.fmla ?? "").slice(0, 1000).trim().split(/\s+/);
    vals.set(a.name, Object.hasOwn(FORMULAS, op) ? sane(FORMULAS[op](read(of[0]), read(of[1]), read(of[2]))) : 0);
  }
  const g = new Shape(w, h, {});
  try {
    for (const path of list) {
      const pw = read(path.a.w), ph = read(path.a.h), fill = FILLS.has(path.a.fill) ? path.a.fill : "norm";
      const p = g.P(fill, !["0", "false"].includes(path.a.stroke));
      p.map = { ...p.map, sx: pw > 0 ? w / pw : 1 / unit, sy: ph > 0 ? h / ph : 1 / unit };
      p.go = (x, y) => { p.x = sane(x); p.y = sane(y); };
      for (const step of path.c) {
        if (step.n === "a:close") { p.z(); continue; }
        if (step.n === "a:arcTo") { const { wR, hR, stAng, swAng } = step.a; p.a(read(wR), read(hR), deg(read(stAng)), deg(read(swAng))); continue; }
        const at = kids(step, "a:pt").slice(0, MAX_COMMANDS).flatMap((pt) => [read(pt.a.x), read(pt.a.y)]);
        if (step.n === "a:moveTo" && at.length) p.m(at[0], at[1]);
        else if (step.n === "a:lnTo") p.l(...at.slice(0, 2));
        else if (step.n === "a:quadBezTo") for (let i = 0; i + 3 < at.length; i += 4) p.q(...at.slice(i, i + 4));
        else if (step.n === "a:cubicBezTo") for (let i = 0; i + 5 < at.length; i += 6) p.c(...at.slice(i, i + 6));
      }
    }
  } catch (e) { if (e instanceof TooMuch) return null; throw e; }
  const box = kid(geom, "a:rect")?.a;
  if (box) g.T(...["l", "t", "r", "b"].map((s) => (box[s] === undefined ? { l: 0, t: 0, r: w, b: h }[s] : read(box[s]) / unit)));
  const out = g.done();
  return out.paths.length ? out : null;
}
