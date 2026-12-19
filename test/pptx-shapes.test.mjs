import { test } from "node:test";
import assert from "node:assert/strict";
import { readXml } from "../lib/xml-read.mjs";
import { shapePaths, customPaths, SHAPE_NAMES } from "../lib/pptx-shapes.mjs";

const FILLS = new Set(["norm", "none", "lighten", "lightenLess", "darken", "darkenLess"]);
const COUNT = { M: 2, L: 2, Q: 4, C: 6, A: 7, Z: 0 };
// Finite, only the letters allowed, and every command with its numbers: what a browser will draw.
function clean(out, what) {
  assert.ok(out.paths.length, what);
  for (const { d, fill, stroke } of out.paths) {
    assert.match(d, /^M[MLCQAZ0-9 ,.-]*$/, what);
    assert.ok(FILLS.has(fill) && typeof stroke === "boolean", what);
    for (const [, c, rest] of d.matchAll(/([MLCQAZ])([^MLCQAZ]*)/g)) {
      const n = rest.trim() ? rest.trim().split(/[ ,]+/) : [];
      assert.equal(n.length, COUNT[c], `${what}: ${c}${rest}`);
      for (const v of n) assert.match(v, /^-?\d+(\.\d+)?$/, what);
    }
  }
  for (const k of ["l", "t", "r", "b"]) assert.ok(Number.isFinite(out.text[k]), what);
  assert.ok(out.text.l <= out.text.r && out.text.t <= out.text.b, what);
  return out;
}
// The points a path passes: where each command ends.
const points = (d) => [...d.matchAll(/([MLCQA])([^MLCQAZ]*)/g)].map((m) => m[2].trim().split(/[ ,]+/).slice(-2).map(Number));
const near = (got, want, by = 0.01) => { assert.equal(got.length, want.length, JSON.stringify(got)); got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= by, `${JSON.stringify(got)} is not ${JSON.stringify(want)}`)); };
const outline = (name, w, h, adj, i = 0) => points(shapePaths(name, w, h, adj).paths[i].d).flat();
const words = (name, w, h, adj) => Object.values(shapePaths(name, w, h, adj).text);

test("default outlines, against points worked out by hand", () => {
  near(outline("rect", 200, 100), [0, 0, 200, 0, 200, 100, 0, 100]);
  near(outline("triangle", 200, 100), [0, 100, 100, 0, 200, 100]);
  near(outline("rtTriangle", 200, 100), [0, 100, 0, 0, 200, 100]);
  near(outline("diamond", 200, 100), [0, 50, 100, 0, 200, 50, 100, 100]);
  near(outline("parallelogram", 200, 100), [0, 100, 25, 0, 200, 0, 175, 100]);
  near(outline("trapezoid", 200, 100), [0, 100, 25, 0, 175, 0, 200, 100]);
  near(outline("rightArrow", 200, 100), [0, 25, 150, 25, 150, 0, 200, 50, 150, 100, 150, 75, 0, 75]);
  near(outline("leftArrow", 200, 100), [200, 25, 50, 25, 50, 0, 0, 50, 50, 100, 50, 75, 200, 75]);
  near(outline("upArrow", 100, 200), [25, 200, 25, 50, 0, 50, 50, 0, 100, 50, 75, 50, 75, 200]);
  near(outline("chevron", 200, 100), [0, 0, 150, 0, 200, 50, 150, 100, 0, 100, 50, 50]);
  near(outline("homePlate", 200, 100), [0, 0, 150, 0, 200, 50, 150, 100, 0, 100]);
  near(outline("plus", 200, 100), [0, 25, 25, 25, 25, 0, 175, 0, 175, 25, 200, 25, 200, 75, 175, 75, 175, 100, 25, 100, 25, 75, 0, 75]);
  near(outline("roundRect", 200, 100, { adj: 10000 }), [0, 10, 10, 0, 190, 0, 200, 10, 200, 90, 190, 100, 10, 100, 0, 90]);
  near(outline("lineInv", 200, 100), [0, 100, 200, 0]);
  near(outline("bentConnector3", 200, 100), [0, 0, 100, 0, 100, 100, 200, 100]);
  near(outline("wedgeRectCallout", 240, 120), [0, 0, 240, 0, 240, 120, 100, 120, 70, 135, 40, 120, 0, 120]);
  // the standard stretches a pentagon and a five-pointed star so they fill the box
  near(outline("pentagon", 200, 200), [100, 0, 200, 76.39, 161.8, 200, 38.2, 200, 0, 76.39], 0.02);
  near(outline("star5", 200, 200).filter((_, i) => i % 4 < 2), [100, 0, 200, 76.39, 161.8, 200, 38.2, 200, 0, 76.39], 0.02);
});

test("where words go", () => {
  near(words("rect", 200, 100), [0, 0, 200, 100]);
  near(words("ellipse", 200, 100), [29.289, 14.645, 170.711, 85.355]);
  near(words("triangle", 200, 100), [50, 50, 150, 100]);
  near(words("diamond", 200, 100), [50, 25, 150, 75]);
  near(words("rightArrow", 200, 100), [0, 25, 175, 75]);
  near(words("leftArrow", 200, 100), [25, 25, 200, 75]);
  near(words("downArrow", 100, 200), [25, 0, 75, 175]);
  near(words("roundRect", 200, 100, { adj: 50000 }), [14.645, 14.645, 185.355, 85.355]);
  near(words("chevron", 200, 100), [50, 0, 150, 100]);
  near(words("hexagon", 200, 200), [33.333, 33.333, 166.667, 166.667]);
});

test("an adjustment stops at what the shape allows", () => {
  const same = (name, a, b) => assert.deepEqual(shapePaths(name, 200, 100, a), shapePaths(name, 200, 100, b), name);
  same("roundRect", { adj: 90000 }, { adj: 50000 });
  same("roundRect", { adj: -5 }, { adj: 0 });
  same("rightArrow", { adj2: 900000 }, { adj2: 200000 }); // 100000 * w / the short side
  same("trapezoid", { adj: 1e9 }, { adj: 100000 });
  same("bentArrow", { adj1: 90000, adj2: 10000 }, { adj1: 20000, adj2: 10000 });
  same("rect", { adj: 3 }, {});
  same("frame", { adj1: 20000 }, { adj: 20000 });
  same("roundRect", { adj: NaN }, {});
  same("roundRect", { adj: "20000" }, {});
  // a connector's and a callout's are free: they may leave the box
  near(outline("bentConnector3", 200, 100, { adj1: -50000 }), [0, 0, -100, 0, -100, 100, 200, 100]);
});

test("arcs end where they should", () => {
  for (const [w, h] of [[200, 100], [100, 100], [37, 411]]) {
    const { d } = shapePaths("ellipse", w, h).paths[0], p = points(d);
    near(p.at(-1), p[0]);
    assert.ok(d.endsWith("Z"));
    for (const [x, y] of p) assert.ok(Math.abs(((2 * x) / w - 1) ** 2 + ((2 * y) / h - 1) ** 2 - 1) < 1e-3);
  }
  // a pie from 0 to 270 degrees: three quarters, then the middle
  near(outline("pie", 200, 100), [200, 50, 100, 100, 0, 50, 100, 0, 100, 50]);
  // 45 degrees is what the eye sees, so on a wide ellipse x and y are the same from the middle
  const [x, y] = points(shapePaths("pie", 200, 100, { adj1: 0, adj2: 2700000 }).paths[0].d)[1];
  near([x - 100, y - 50], [44.721, 44.721]);
  // the same start and end is a whole one
  assert.equal(points(shapePaths("pie", 100, 100, { adj1: 0, adj2: 0 }).paths[0].d).length, 6);
  // the cloud's eleven arcs come back to where they began, to a third of a percent
  const cloud = points(shapePaths("cloud", 432, 432).paths[0].d);
  near(cloud.at(-1), cloud[0], 1.5);
  // an arrow round most of a circle goes the long way
  const long = points(shapePaths("circularArrow", 300, 300, { adj3: 16000000, adj4: 20000000 }).paths[0].d);
  assert.ok(Math.max(...long.map((p) => p[1])) > 260);
});

test("every shape is clean at any size, with any adjustment", () => {
  assert.ok(SHAPE_NAMES.length >= 187);
  assert.equal(new Set(SHAPE_NAMES).size, SHAPE_NAMES.length);
  const all = (v) => Object.fromEntries(["adj", "hf", "vf", ...Array.from({ length: 8 }, (_, i) => `adj${i + 1}`)].map((k) => [k, v]));
  for (const name of SHAPE_NAMES) {
    for (const [w, h] of [[200, 100], [100, 200], [0, 0], [100, 0], [0, 100], [1e-9, 5], [1e308, 1e308]])
      for (const adj of [{}, null, all(0), all(-1e308), all(1e308), all(50000), all(21599999), all(NaN), all("M0 0<script>")]) clean(shapePaths(name, w, h, adj), `${name} ${w}x${h}`);
  }
  for (const no of ["", "nothing", "constructor", "__proto__", undefined, null, {}]) assert.equal(shapePaths(no, 10, 10), null);
  assert.equal(shapePaths("rect", NaN, 10), null);
  assert.equal(shapePaths("rect", 10, Infinity), null);
});

const geom = (inner) => readXml(`<a:custGeom xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${inner}</a:custGeom>`);
const gd = (...list) => `<a:gdLst>${list.map(([n, f]) => `<a:gd name="${n}" fmla="${f}"/>`).join("")}</a:gdLst>`;
const pt = (x, y) => `<a:pt x="${x}" y="${y}"/>`, move = (x, y) => `<a:moveTo>${pt(x, y)}</a:moveTo>`, line = (x, y) => `<a:lnTo>${pt(x, y)}</a:lnTo>`;
const paths = (inner, attrs = "") => `<a:pathLst><a:path ${attrs}>${inner}</a:path></a:pathLst>`;

test("a custom shape: its own grid, guides, curves, fills and words", () => {
  const out = clean(customPaths(geom(`<a:avLst><a:gd name="adj" fmla="val 25000"/></a:avLst>${gd(["x1", "*/ w adj 100000"], ["x2", "+- r 0 x1"])}<a:rect l="x1" t="t" r="x2" b="vc"/>`
    + `<a:pathLst><a:path>${move("x1", "t")}${line("x2", "b")}<a:close/></a:path><a:path w="10" h="10" fill="darkenLess" stroke="0">${move(0, 0)}<a:cubicBezTo>${pt(1, 0)}${pt(2, 5)}${pt(5, 5)}</a:cubicBezTo><a:quadBezTo>${pt(6, 6)}${pt(10, 10)}</a:quadBezTo></a:path></a:pathLst>`), 200, 100));
  assert.deepEqual(out, { paths: [{ d: "M50 0L150 100Z", fill: "norm", stroke: true }, { d: "M0 0C20 0 40 50 100 50Q120 60 200 100", fill: "darkenLess", stroke: false }], text: { l: 50, t: 0, r: 150, b: 50 } });
  // without its own grid a point is in EMU: 9525 to a pixel
  assert.equal(customPaths(geom(paths(move(0, 0) + line(952500, 95250))), 200, 100).paths[0].d, "M0 0L100 10");
});

test("every formula", () => {
  const value = (f, ...before) => points(customPaths(geom(gd(...before, ["v", f]) + paths(move(0, 0) + line("v", 0), 'w="1000" h="1000"')), 1000, 1000, 1).paths[0].d)[1][0];
  for (const [f, v] of [["val 7", 7], ["*/ 6 7 2", 21], ["+- 5 4 3", 6], ["+/ 5 4 3", 3], ["?: 1 8 9", 8], ["?: 0 8 9", 9], ["abs -4", 4], ["at2 1 1", 2700000], ["cat2 10 3 4", 6], ["sat2 10 3 4", 8], ["cos 10 3600000", 5], ["sin 10 5400000", 10],
    ["tan 10 2700000", 10], ["max 3 4", 4], ["min 3 4", 3], ["mod 2 3 6", 7], ["pin 1 9 5", 5], ["pin 1 0 5", 1], ["sqrt 81", 9], ["*/ w 1 4", 250], ["val wd2", 500], ["val hd4", 250], ["val ssd8", 125], ["val 3cd4", 16200000], ["val cd8", 2700000], ["val ls", 1000], ["val hc", 500]])
    near([value(f)], [v], 0.001);
  near([value("*/ a a 1", ["a", "val 12"])], [144]);
});

test("arcTo: a quarter, a whole circle, and one squeezed by its grid", () => {
  const arc = (r, R, st, sw) => `<a:arcTo wR="${r}" hR="${R}" stAng="${st}" swAng="${sw}"/>`;
  assert.equal(customPaths(geom(paths(move(0, 50) + arc(50, 50, 10800000, 5400000), 'w="100" h="100"')), 200, 100).paths[0].d, "M0 50A100 50 0 0 1 100 0");
  assert.equal(customPaths(geom(paths(move(0, 50) + arc(50, 50, 10800000, -5400000), 'w="100" h="100"')), 100, 100).paths[0].d, "M0 50A50 50 0 0 0 50 100");
  const whole = points(customPaths(geom(paths(move(0, 50) + arc(50, 50, "cd2", 21600000), 'w="100" h="100"')), 100, 100).paths[0].d);
  near(whole.flat(), [0, 50, 50, 0, 100, 50, 50, 100, 0, 50]);
});

test("a hostile custom shape is clean or null", () => {
  const at = (x, y, guides = "") => customPaths(geom(guides + paths(move(0, 0) + line(x, y) + `<a:arcTo wR="${x}" hR="${y}" stAng="${x}" swAng="${y}"/>`, 'w="100" h="100"')), 100, 100);
  for (const v of ["NaN", "1e308", "Infinity", "-", "", "9".repeat(400), "0x10", "M0 0", "&quot;/&gt;&lt;script&gt;", "constructor", "__proto__", "toString"]) clean(at(v, v), v);
  for (const f of ["*/ 1 1 0", "+/ 1 1 0", "v v v", "val v", "*/ v v v", "sqrt -4", "mod 0 0 0", "at2 0 0", "constructor 1 2", "__proto__", "", "url(x) 1", "val &lt;b&gt;"]) clean(at("v", "v", gd(["v", f], ["v", f])), f);
  // squared a thousand times over
  clean(at("v", "v", gd(["v", "val 999999"], ...Array.from({ length: 1000 }, () => ["v", "*/ v v 1"]))));
  // built-in names stay what they are
  near(points(at("w", "h", gd(["w", "val 5"])).paths[0].d)[1], [952500, 952500]);
  // unknown commands, points that are missing, a fill that isn't one
  const odd = clean(customPaths(geom(paths(`<a:evil x="M"/>${line(5, 5)}<a:close/>${line(6, 6)}<a:cubicBezTo>${pt(1, 1)}</a:cubicBezTo><a:lnTo/>`, 'fill="url(#x)" stroke="evil" w="10" h="10"')), 10, 10));
  assert.deepEqual(odd.paths, [{ d: "M0 0L5 5ZM0 0L6 6", fill: "norm", stroke: true }]);
  // nothing to draw
  for (const none of ["", "<a:pathLst/>", paths(""), paths(move(1, 1)), paths("<a:close/>")]) assert.equal(customPaths(geom(none), 10, 10), null);
  for (const none of [null, undefined, {}, "x"]) assert.equal(customPaths(none, 10, 10), null);
  assert.equal(customPaths(geom(paths(line(1, 1))), NaN, 10), null);
});

test("too many guides, paths or commands is null", () => {
  const many = (n, s) => s.repeat(n), step = line(1, 1);
  const guides = (n) => customPaths(geom(gd(...Array.from({ length: n }, (_, i) => [`g${i}`, "val 1"])) + paths(step)), 10, 10);
  clean(guides(2000)); assert.equal(guides(2001), null);
  const list = (n) => customPaths(geom(`<a:pathLst>${many(n, `<a:path>${step}</a:path>`)}</a:pathLst>`), 10, 10);
  clean(list(200)); assert.equal(list(201), null);
  clean(customPaths(geom(paths(move(0, 0) + many(49999, step))), 10, 10));
  assert.equal(customPaths(geom(paths(move(0, 0) + many(50000, step))), 10, 10), null);
  assert.equal(customPaths(geom(paths(move(0, 0) + many(20000, '<a:arcTo wR="5" hR="5" stAng="0" swAng="21600000"/>'))), 10, 10), null);
});
