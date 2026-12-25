// OpenRender sheets: what a sheet's colour rules make each cell look like, for the grid (sheet-grid.js) and for paper
// (lib/sheet-print.mjs), which draw it. No DOM, no Node.
//
//   prepareRules(S, {value, bounds}) -> rules      once for a drawing: what goes by a whole range (a scale's ends) worked out
//   lookOf(rules, r, c, {value, evalAt, text, mix}) -> null, or {fill, color, b, i, u, st: as ruleLook gives them,
//                                   bar: {from, to, color} (0 to 1 of the cell's width), icon: {shape, color, turn?, part?}, only: true when the
//                                   number itself isn't shown}
//   iconOf(set, k), ICON_SETS       the picture of the k-th of a set's steps
//
// A scale is {kind: "scale"} with
//   colors   two or three colours, lowest to highest; without them the page's own, white to blue (mix)
//   points   where each colour (or each icon) begins: "min", "max", a number, "p50" (the value half of them are under),
//            "50%" (half way from the lowest to the highest). min and max, numbers, are the older way to say the ends
//   show     "bars": a bar in the cell, as long as its number, in `color`; "icons": a picture for each step, of the set
//            `icons`, the other way round with reverse. bare: without the number. A page from before these draws the scale
// so one saved here is still a scale to an older page.
import { parseRange } from "./sheet-formula.js";
import { ruleLook, ruleHolds, totalsRow } from "./sheet-ops.js";
import { blockLeft } from "./sheet-totals.js";

const RED = "#e5484d", AMBER = "#f2b01e", GREEN = "#2f9e5b", GRAY = "#8a94a6", BLACK = "#3b4252", PINK = "#f3a6a8", BLUE = "#4472c4";
const many = (shape, colors) => colors.map((color) => ({ shape, color }));
const arrows = (turns, colors) => turns.map((turn, i) => ({ shape: "arrow", turn, color: colors[i] }));
const parts = (shape, n, color, from = 0) => Array.from({ length: n }, (_, i) => ({ shape, color, part: n > 1 ? (i + from) / (n - 1 + from) : 1 }));
// Excel's sets by its own names, each from the lowest step to the highest
export const ICON_SETS = {
  "3Arrows": arrows([90, 0, -90], [RED, AMBER, GREEN]), "3ArrowsGray": arrows([90, 0, -90], [GRAY, GRAY, GRAY]),
  "4Arrows": arrows([90, 45, -45, -90], [RED, AMBER, AMBER, GREEN]), "4ArrowsGray": arrows([90, 45, -45, -90], Array(4).fill(GRAY)),
  "5Arrows": arrows([90, 45, 0, -45, -90], [RED, AMBER, AMBER, AMBER, GREEN]), "5ArrowsGray": arrows([90, 45, 0, -45, -90], Array(5).fill(GRAY)),
  "3TrafficLights1": many("dot", [RED, AMBER, GREEN]), "3TrafficLights2": many("dot", [RED, AMBER, GREEN]), "4TrafficLights": many("dot", [BLACK, RED, AMBER, GREEN]), "4RedToBlack": many("dot", [BLACK, GRAY, PINK, RED]),
  "3Signs": [{ shape: "diamond", color: RED }, { shape: "triangle", color: AMBER }, { shape: "dot", color: GREEN }],
  "3Symbols": [{ shape: "cross", color: RED }, { shape: "mark", color: AMBER }, { shape: "tick", color: GREEN }], "3Symbols2": [{ shape: "cross", color: RED }, { shape: "mark", color: AMBER }, { shape: "tick", color: GREEN }],
  "3Flags": many("flag", [RED, AMBER, GREEN]), "3Triangles": [{ shape: "triangle", turn: 180, color: RED }, { shape: "dash", color: AMBER }, { shape: "triangle", color: GREEN }], "3Stars": parts("star", 3, AMBER),
  "4Rating": parts("steps", 4, BLUE, 1), "5Rating": parts("steps", 5, BLUE), "5Quarters": parts("pie", 5, BLACK), "5Boxes": parts("boxes", 5, BLUE),
};
export const iconOf = (set, k) => (ICON_SETS[set] || ICON_SETS["3Arrows"])[k] || null;
export const isIconSet = (s) => Object.hasOwn(ICON_SETS, s);

const rgb = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || "")); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
// a value a point stands for, among the range's numbers sorted low to high
function pointAt(p, sorted) {
  const lo = sorted[0], hi = sorted.at(-1);
  if (typeof p === "number") return p;
  if (p === "max") return hi;
  const m = /^p(\d+(?:\.\d+)?)$/.exec(p) || /^(\d+(?:\.\d+)?)%$/.exec(p), k = m ? Math.min(100, Number(m[1])) / 100 : 0;
  if (String(p).endsWith("%")) return lo + (hi - lo) * k;
  if (m) { const at = k * (sorted.length - 1), i = Math.floor(at); return sorted[i] + ((sorted[i + 1] ?? sorted[i]) - sorted[i]) * (at - i); }
  return lo;
}

export function prepareRules(S, { value, bounds }) {
  const out = [];
  for (const f of S?.cf || []) {
    const g = parseRange(f.range || ""), rule = f.rule || {};
    if (!g) continue;
    const item = { g, rule };
    if (rule.kind === "scale") {
      const nums = [], r2 = Math.min(g.r2, bounds.rows - 1), c2 = Math.min(g.c2, bounds.cols - 1);
      // a row that adds up the others (Q1 subtotal, TOTAL: its word may stand left of the coloured column) neither sets
      // the scale nor gets a colour, or the total alone would be dark and every row of data the same pale
      item.sums = new Set();
      if (g.r2 - g.r1 >= 2) for (let r = g.r1, left = blockLeft(S, g); r <= r2; r++) if (totalsRow(S, r, left, g.c2, value)) item.sums.add(r);
      for (let r = g.r1; r <= r2; r++) if (!item.sums.has(r)) for (let c = g.c1; c <= c2; c++) { const v = value(r, c); if (typeof v === "number") nums.push(v); }
      let points = Array.isArray(rule.points) ? rule.points : [rule.min ?? "min", rule.max ?? "max"];
      const inOrder = points.some((p) => typeof p === "string" && p !== "min" && p !== "max" && !p.endsWith("%"));
      if (inOrder) nums.sort((a, b) => a - b);
      const ends = inOrder || !nums.length ? nums : [nums.reduce((a, b) => Math.min(a, b), Infinity), nums.reduce((a, b) => Math.max(a, b), -Infinity)];
      if (rule.show === "bars") points = [points[0] ?? "min", points.at(-1) ?? "max"];
      item.at = ends.length ? points.map((p) => pointAt(p, ends)) : null;
      // a bar begins at nothing, unless a number says where
      if (item.at && rule.show === "bars") { if (points[0] === "min") item.at[0] = Math.min(0, item.at[0]); if (points[1] === "max") item.at[1] = Math.max(0, item.at[1]); }
    }
    out.push(item);
  }
  return out;
}

function scaleOf(f, v, mix) {
  const { rule, at } = f;
  if (typeof v !== "number" || !at) return null;
  if (rule.show === "bars") {
    const [lo, hi] = at, part = (x) => Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
    if (!(hi > lo)) return null;
    const zero = part(0), end = part(v);
    return { bar: { from: Math.min(zero, end), to: Math.max(zero, end), color: v < 0 ? RED : rule.color || "#6f93ff" }, ...(rule.bare ? { only: true } : {}) };
  }
  if (rule.show === "icons") {
    let k = 0;
    for (let i = 1; i < at.length; i++) if (v >= at[i]) k = i;
    const icon = iconOf(rule.icons, rule.reverse ? at.length - 1 - k : k);
    return icon ? { icon, ...(rule.bare ? { only: true } : {}) } : null;
  }
  const cs = Array.isArray(rule.colors) ? rule.colors.map(rgb) : null;
  if (cs && cs.length === at.length && cs.every(Boolean)) {
    let i = 1; while (i < at.length - 1 && v > at[i]) i++;
    const lo = at[i - 1], hi = at[i], t = hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : v > lo ? 1 : 0;
    return { fill: `rgb(${cs[i - 1].map((x, j) => Math.round(x + (cs[i][j] - x) * t)).join(",")})`, own: true };
  }
  return { fill: mix(at.at(-1) > at[0] ? (v - at[0]) / (at.at(-1) - at[0]) : 0.5) };
}

// What the rules that hold for a cell make of it together, the last one over the ones before it; null when none does.
export function lookOf(rules, r, c, { value, evalAt, text, mix }) {
  let out = null;
  for (const f of rules) {
    if (r < f.g.r1 || r > f.g.r2 || c < f.g.c1 || c > f.g.c2) continue;
    const v = value(r, c);
    if (f.rule.kind === "scale") {
      const s = f.sums?.has(r) ? null : scaleOf(f, v, mix);
      if (s) out = { ...out, ...s };
      continue;
    }
    if (!ruleHolds(f.rule, v, r, c, { evalAt, text })) continue;
    const look = ruleLook(f.rule);
    if (f.rule.stop) out = null;         // Excel's “Stop if true”: nothing of the ones under it
    out = { ...out, ...Object.fromEntries(Object.entries(look).filter(([, x]) => x)) };
  }
  return out;
}
