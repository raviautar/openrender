// OpenRender whiteboard geometry: item boxes, the sides connectors join, elbow routes, and the layouts an
// agent's add_items uses (row, column, grid, flow). Plain JavaScript, no DOM: the page (whiteboard.js) and the
// MCP tools (mcp/tools.mjs) share it.

import { STICKY_SIZE, TABLE_ROW, TABLE_COL } from "./board-ops.js";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const STUB = 28;            // how far a connector leaves a side before it turns
export const CORNER = 12;          // the radius of its corners

// The size a new item gets when none is given.
export function defaultSize(it) {
  switch (it.kind) {
    case "sticky": return { w: STICKY_SIZE, h: STICKY_SIZE };
    case "shape": return it.shape === "diamond" ? { w: 180, h: 120 } : it.shape === "ellipse" || it.shape === "cloud" ? { w: 180, h: 110 } : { w: 200, h: 100 };
    case "section": return { w: 640, h: 420 };
    case "text": return { w: Math.max(80, Math.min(480, textWidth(it.text || "", it.size || 16))), h: textHeight(it) };
    case "sticker": return { w: it.size || 64, h: it.size || 64 };
    case "image": return { w: 320, h: 240 };
    case "video": return { w: 480, h: 270 };
    case "pagecard": return { w: 240, h: 180 };
    case "table": {
      const rows = Array.isArray(it.rows) && it.rows.length ? it.rows : [[""]];
      return { w: Math.max(...rows.map((r) => (Array.isArray(r) ? r.length : 1))) * TABLE_COL, h: rows.length * TABLE_ROW };
    }
    default: return { w: 100, h: 100 };
  }
}

const textWidth = (text, size) => Math.max(...String(text).split("\n").map((l) => l.length)) * size * 0.56 + 8;

// A text's height without a page to measure it in: lines times the line height.
export function textHeight(it) {
  const size = it.size || 16, w = it.w || 240;
  const perLine = Math.max(1, Math.floor((w - 4) / (size * 0.55)));
  const lines = String(it.text || "").split("\n").reduce((s, l) => s + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return Math.round(lines * size * 1.35 + 4);
}

// An item's box. measured(id) may give the drawn size of a text (the page knows it exactly).
export function boxOf(it, id, measured) {
  if (!it) return null;
  switch (it.kind) {
    case "sticker": { const s = it.size || 64; return { x: it.x, y: it.y, w: s, h: s }; }
    case "text": {
      const m = measured?.(id);
      return { x: it.x, y: it.y, w: m?.w ?? it.w ?? defaultSize(it).w, h: m?.h ?? it.h ?? textHeight(it) };
    }
    case "connector": return null;
    default: return { x: it.x, y: it.y, w: it.w || 0, h: it.h || 0 };
  }
}

export const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const DIRS = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

export function sidePoint(b, side) {
  switch (side) {
    case "top": return { x: b.x + b.w / 2, y: b.y };
    case "bottom": return { x: b.x + b.w / 2, y: b.y + b.h };
    case "left": return { x: b.x, y: b.y + b.h / 2 };
    default: return { x: b.x + b.w, y: b.y + b.h / 2 };
  }
}

// The side of b that faces a point.
export function sideToward(b, p) {
  const c = center(b);
  const dx = (p.x - c.x) / Math.max(1, b.w), dy = (p.y - c.y) / Math.max(1, b.h);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

// The nearest side midpoint of b to a point (for snapping a dropped end).
export function nearestSide(b, p) {
  let best = "right", d = Infinity;
  for (const s of Object.keys(DIRS)) {
    const q = sidePoint(b, s);
    const dd = Math.hypot(q.x - p.x, q.y - p.y);
    if (dd < d) { d = dd; best = s; }
  }
  return best;
}

// Two boxes: the pair of sides a connector between them uses when none is set.
export function autoSides(a, b) {
  const gapX = b.x >= a.x + a.w ? b.x - (a.x + a.w) : a.x >= b.x + b.w ? a.x - (b.x + b.w) : -1;
  const gapY = b.y >= a.y + a.h ? b.y - (a.y + a.h) : a.y >= b.y + b.h ? a.y - (b.y + b.h) : -1;
  const ca = center(a), cb = center(b);
  if (gapX >= 0 && gapX >= gapY) return cb.x >= ca.x ? ["right", "left"] : ["left", "right"];
  if (gapY >= 0) return cb.y >= ca.y ? ["bottom", "top"] : ["top", "bottom"];
  // Overlapping boxes: by the centres.
  return Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y) ? (cb.x >= ca.x ? ["right", "left"] : ["left", "right"]) : (cb.y >= ca.y ? ["bottom", "top"] : ["top", "bottom"]);
}

// A connector's two ends as {x, y, dx, dy, box?}: dx, dy point away from the item it leaves (or arrives at).
// boxFor(id) gives an item's box.
export function ends(conn, boxFor) {
  const fb = conn.from?.item != null ? boxFor(conn.from.item) : null;
  const tb = conn.to?.item != null ? boxFor(conn.to.item) : null;
  const fp = fb ? null : { x: conn.from?.x ?? 0, y: conn.from?.y ?? 0 };
  const tp = tb ? null : { x: conn.to?.x ?? 0, y: conn.to?.y ?? 0 };
  let fs = fb ? conn.from.side : null, ts = tb ? conn.to.side : null;
  if (fb && tb && (!fs || !ts)) {
    const [a, b] = autoSides(fb, tb);
    fs = fs || a; ts = ts || b;
  }
  if (fb && !fs) fs = sideToward(fb, tp);
  if (tb && !ts) ts = sideToward(tb, fp ?? center(fb));
  const end = (box, side, pt, other) => {
    if (box) { const p = sidePoint(box, side); const [dx, dy] = DIRS[side]; return { ...p, dx, dy, box, side }; }
    // A free end: it leaves toward the other end, along the longer axis.
    const ox = other.x - pt.x, oy = other.y - pt.y;
    return Math.abs(ox) >= Math.abs(oy) ? { ...pt, dx: Math.sign(ox) || 1, dy: 0 } : { ...pt, dx: 0, dy: Math.sign(oy) || 1 };
  };
  const fpt = fb ? sidePoint(fb, fs) : fp, tpt = tb ? sidePoint(tb, ts) : tp;
  return { from: end(fb, fs, fp, tpt), to: end(tb, ts, tp, fpt) };
}

// The points a connector runs through: right-angle legs between the two sides (elbow), or one straight line.
// The array also says which sides it joins: pts.sides = [from side, to side] (null for a free end).
//
// obstacles, when given, are the other items' boxes on the page ([{id, x, y, w, h}]; the two ends' own items are
// skipped). Then a connector that leaves and enters on the same side (bottom to bottom, say) runs around the items
// between its ends, under or over the row; and one with automatic sides whose elbow would run through an item goes
// around under or over instead, if that runs through none.
export function route(conn, boxFor, obstacles = null) {
  const { from, to } = ends(conn, boxFor);
  const sides = (pts, f = from, t = to) => { pts.sides = [f.side || null, t.side || null]; return pts; };
  if (conn.route === "straight") return sides([{ x: from.x, y: from.y }, { x: to.x, y: to.y }]);
  if (!obstacles || !from.box || !to.box) return sides(elbow(from, to));
  const skip = new Set([conn.from?.item, conn.to?.item]);
  const others = obstacles.filter((o) => !skip.has(o.id));
  if (from.side === to.side) return sides(detour(from, to, from.side, others));
  const pts = elbow(from, to);
  const auto = !conn.from?.side && !conn.to?.side;
  if (!auto || !others.some((o) => pathCrosses(pts, o))) return sides(pts);
  // Through an item: try round the bottom and round the top, keep the shorter of those that cross nothing.
  let best = null, bestLen = Infinity;
  for (const s of ["bottom", "top"]) {
    const e = ends({ ...conn, from: { ...conn.from, side: s }, to: { ...conn.to, side: s } }, boxFor);
    const p = detour(e.from, e.to, s, others);
    if (others.some((o) => pathCrosses(p, o))) continue;
    const len = pathLength(p);
    if (len < bestLen) { bestLen = len; best = sides(p, e.from, e.to); }
  }
  return best || sides(pts);
}

// From a side of one box to the same side of another, clear of the boxes in between: down (or up, or out) to a
// channel past them, across, and back in.
export function detour(a, b, side, obstacles = []) {
  const vertical = side === "top" || side === "bottom";
  const sign = side === "bottom" || side === "right" ? 1 : -1;
  // Along the run: x for a run under or over, y for one beside.
  const lo = vertical ? Math.min(a.x, b.x) : Math.min(a.y, b.y), hi = vertical ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
  const far = (bx) => (vertical ? (sign > 0 ? bx.y + bx.h : bx.y) : (sign > 0 ? bx.x + bx.w : bx.x));
  const near = (bx) => (vertical ? (sign > 0 ? bx.y : bx.y + bx.h) : (sign > 0 ? bx.x : bx.x + bx.w));
  const span = (bx) => (vertical ? [bx.x, bx.x + bx.w] : [bx.y, bx.y + bx.h]);
  let level = sign > 0 ? Math.max(far(a.box), far(b.box)) + STUB : Math.min(far(a.box), far(b.box)) - STUB;
  const inRun = obstacles.filter((o) => { const [s0, s1] = span(o); return s1 > lo && s0 < hi; });
  // Push the channel past every box in the run that it would touch, until it is clear.
  for (let n = 0; n < inRun.length + 1; n++) {
    const hit = inRun.find((o) => (sign > 0 ? near(o) < level + STUB / 2 && far(o) > level - STUB / 2 : near(o) > level - STUB / 2 && far(o) < level + STUB / 2));
    if (!hit) break;
    level = far(hit) + sign * STUB;
  }
  const pts = vertical
    ? [{ x: a.x, y: a.y }, { x: a.x, y: level }, { x: b.x, y: level }, { x: b.x, y: b.y }]
    : [{ x: a.x, y: a.y }, { x: level, y: a.y }, { x: level, y: b.y }, { x: b.x, y: b.y }];
  return clean(pts);
}

function pathCrosses(pts, b) {
  for (let i = 1; i < pts.length; i++) if (crosses(pts[i - 1], pts[i], b)) return true;
  return false;
}
function pathLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
  return s;
}

// Connectors that join the same two items with automatic sides would lie on one line. The first keeps its
// sides; each later one gets a pair not used yet between those two: bottom to bottom, then top to top.
// conns: [[id, connector]] in drawing order. Returns a Map id -> {from side, to side} for the ones to change.
export function spreadSides(conns) {
  const pairs = new Map(), out = new Map();
  for (const [id, c] of conns) {
    const f = c.from?.item, t = c.to?.item;
    if (f == null || t == null || c.route === "straight") continue;
    const key = f < t ? `${f}\0${t}` : `${t}\0${f}`;
    const list = pairs.get(key) || [];
    pairs.set(key, list);
    const auto = !c.from.side && !c.to.side;
    if (!auto) { list.push(`${c.from.side || "?"}/${c.to.side || "?"}`); continue; }
    if (!list.includes("auto")) { list.push("auto"); continue; }
    const free = ["bottom", "top", "right", "left"].find((s) => !list.includes(`${s}/${s}`));
    if (!free) continue;
    list.push(`${free}/${free}`);
    out.set(id, free);
  }
  return out;
}

// Try a few right-angle paths and keep the shortest with the fewest turns that runs through neither box and
// never doubles back on itself.
export function elbow(a, b) {
  const m = STUB;
  const a1 = { x: a.x + a.dx * m, y: a.y + a.dy * m }, b1 = { x: b.x + b.dx * m, y: b.y + b.dy * m };
  const boxes = [a.box, b.box].filter(Boolean);
  // Candidates in order of preference: on a tie the first wins, so the middle between the boxes comes first.
  const xs = new Set(), ys = new Set();
  if (a.box && b.box) {
    const [l, r] = a.box.x < b.box.x ? [a.box, b.box] : [b.box, a.box];
    if (r.x > l.x + l.w) xs.add((l.x + l.w + r.x) / 2);
    const [t, u] = a.box.y < b.box.y ? [a.box, b.box] : [b.box, a.box];
    if (u.y > t.y + t.h) ys.add((t.y + t.h + u.y) / 2);
  }
  for (const v of [(a.x + b.x) / 2, a1.x, b1.x]) xs.add(v);
  for (const v of [(a.y + b.y) / 2, a1.y, b1.y]) ys.add(v);
  for (const bx of boxes) { xs.add(bx.x - m); xs.add(bx.x + bx.w + m); ys.add(bx.y - m); ys.add(bx.y + bx.h + m); }
  let best = null, bestScore = Infinity;
  const tryPath = (mid) => {
    const pts = clean([{ x: a.x, y: a.y }, a1, ...mid, b1, { x: b.x, y: b.y }]);
    const s = score(pts, boxes);
    if (s < bestScore) { bestScore = s; best = pts; }
  };
  for (const x of xs) tryPath([{ x, y: a1.y }, { x, y: b1.y }]);
  for (const y of ys) tryPath([{ x: a1.x, y }, { x: b1.x, y }]);
  return best;
}

// Drop repeated points and points in the middle of a straight run. A run that turns back on itself is kept, so
// score() can see it.
function clean(pts) {
  const out = [];
  for (const p of pts) {
    const q = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - q.x) < 0.5 && Math.abs(last.y - q.y) < 0.5) continue;
    out.push(q);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const [p, q, r] = [out[i - 1], out[i], out[i + 1]];
    const straight = (Math.abs(p.x - q.x) < 0.5 && Math.abs(q.x - r.x) < 0.5) || (Math.abs(p.y - q.y) < 0.5 && Math.abs(q.y - r.y) < 0.5);
    const back = (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y) < 0;
    if (straight && !back) out.splice(i, 1);
  }
  return out;
}

function score(pts, boxes) {
  let len = 0, bad = 0;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]];
    len += Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    for (const b of boxes) if (crosses(p, q, b)) bad++;
    if (i >= 2) {
      const o = pts[i - 2];
      if ((p.x - o.x) * (q.x - p.x) + (p.y - o.y) * (q.y - p.y) < 0) bad++;
    }
  }
  return len + (pts.length - 2) * 24 + bad * 100000;
}

// Whether an axis-aligned segment runs through the inside of a box.
function crosses(p, q, b) {
  const e = 0.5;
  const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
  return x1 > b.x + e && x0 < b.x + b.w - e && y1 > b.y + e && y0 < b.y + b.h - e;
}

// An SVG path through the points, its corners rounded.
export function roundedPath(pts, r = CORNER) {
  if (!pts.length) return "";
  const f = (v) => Math.round(v * 10) / 10;
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q, s] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(q.x - p.x, q.y - p.y), l2 = Math.hypot(s.x - q.x, s.y - q.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5) { d += ` L${f(q.x)} ${f(q.y)}`; continue; }
    const u1 = { x: (q.x - p.x) / l1, y: (q.y - p.y) / l1 }, u2 = { x: (s.x - q.x) / l2, y: (s.y - q.y) / l2 };
    d += ` L${f(q.x - u1.x * rr)} ${f(q.y - u1.y * rr)} Q${f(q.x)} ${f(q.y)} ${f(q.x + u2.x * rr)} ${f(q.y + u2.y * rr)}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${f(last.x)} ${f(last.y)}`;
}

// The point halfway along the path, and the direction there.
export function midpoint(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (left <= l || i === pts.length - 1) {
      const t = l ? Math.min(1, left / l) : 0;
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, seg: i - 1 };
    }
    left -= l;
  }
  return { x: pts[0]?.x ?? 0, y: pts[0]?.y ?? 0, seg: 0 };
}

export function boundsOfPoints(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function union(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    if (!b || ![b.x, b.y, b.w, b.h].every(isNum)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

// The smallest section on the page whose box holds this box whole, other than skip.
export function sectionAt(board, pageId, box, skip = new Set()) {
  let best = null, area = Infinity;
  for (const [id, it] of Object.entries(board.items)) {
    if (it.kind !== "section" || skip.has(id) || (it.page ?? board.pages[0]?.id) !== pageId) continue;
    if (!contains(it, box)) continue;
    const a = it.w * it.h;
    if (a < area) { area = a; best = id; }
  }
  return best;
}

// ---------- layouts for items an agent adds without a place

const GAP = 48;

// Where a group w × h goes on a page: right of what is there, or under it when the page is already wide.
export function freeSpot(board, pageId, w, h, gap = 120) {
  const boxes = [];
  for (const [id, it] of Object.entries(board.items)) {
    if ((it.page ?? board.pages[0]?.id) !== pageId) continue;
    if (it.kind === "connector") continue;
    boxes.push(boxOf(it, id));
  }
  const u = union(boxes);
  if (!u) return { x: 0, y: 0 };
  if (u.w <= Math.max(1600, u.h * 2.2)) return { x: Math.round(u.x + u.w + gap), y: Math.round(u.y) };
  return { x: Math.round(u.x), y: Math.round(u.y + u.h + gap) };
}

// Place boxes ({w, h}) relative to (0, 0): in a row, a column or a grid. Returns [{x, y}].
export function arrange(sizes, layout = "row", gap = GAP) {
  const out = [];
  if (layout === "column") {
    let y = 0;
    for (const s of sizes) { out.push({ x: 0, y }); y += s.h + gap; }
    return out;
  }
  if (layout === "grid") {
    const cols = Math.max(1, Math.ceil(Math.sqrt(sizes.length)));
    const cw = Math.max(...sizes.map((s) => s.w)), ch = Math.max(...sizes.map((s) => s.h));
    sizes.forEach((_, i) => out.push({ x: (i % cols) * (cw + gap), y: Math.floor(i / cols) * (ch + gap) }));
    return out;
  }
  let x = 0;
  for (const s of sizes) { out.push({ x, y: 0 }); x += s.w + gap; }
  return out;
}

// A layered layout, left to right: each node goes one layer right of the furthest node that points to it, and
// the nodes of a layer stand in a column, in the order of the nodes they come from. nodes: [{key, w, h}],
// edges: [[fromKey, toKey]]. Returns {key: {x, y}}.
export function flow(nodes, edges, { gapX = 96, gapY = 56 } = {}) {
  const keys = nodes.map((n) => n.key);
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const out = new Map(keys.map((k) => [k, []]));
  const inc = new Map(keys.map((k) => [k, []]));
  for (const [a, b] of edges) {
    if (!byKey.has(a) || !byKey.has(b) || a === b) continue;
    out.get(a).push(b);
    inc.get(b).push(a);
  }
  // Break cycles: keep only edges that go forward in a depth-first order from the sources.
  const state = new Map(), forward = new Map(keys.map((k) => [k, []]));
  const visit = (k) => {
    state.set(k, 1);
    for (const n of out.get(k)) {
      if (state.get(n) === 1) continue;          // a back edge: skip it
      forward.get(k).push(n);
      if (!state.get(n)) visit(n);
    }
    state.set(k, 2);
  };
  const sources = keys.filter((k) => !inc.get(k).length);
  for (const k of sources.concat(keys)) if (!state.get(k)) visit(k);
  // Longest path layers.
  const layer = new Map(keys.map((k) => [k, 0]));
  const indeg = new Map(keys.map((k) => [k, 0]));
  for (const k of keys) for (const n of forward.get(k)) indeg.set(n, indeg.get(n) + 1);
  const queue = keys.filter((k) => !indeg.get(k));
  const topo = [];
  while (queue.length) {
    const k = queue.shift();
    topo.push(k);
    for (const n of forward.get(k)) {
      layer.set(n, Math.max(layer.get(n), layer.get(k) + 1));
      indeg.set(n, indeg.get(n) - 1);
      if (!indeg.get(n)) queue.push(n);
    }
  }
  const layers = [];
  for (const k of topo) (layers[layer.get(k)] ||= []).push(k);
  // Order each layer by where its parents sit (one barycentre pass).
  const pos = new Map();
  layers.forEach((ks, li) => {
    if (li > 0) {
      const bary = (k) => {
        const ps = inc.get(k).filter((p) => pos.has(p));
        return ps.length ? ps.reduce((s, p) => s + pos.get(p), 0) / ps.length : Infinity;
      };
      ks.sort((a, b) => bary(a) - bary(b));
    }
    ks.forEach((k, i) => pos.set(k, i));
  });
  // Columns: each layer as wide as its widest node; nodes centred on one middle line.
  const result = {};
  let x = 0;
  const heights = layers.map((ks) => ks.reduce((s, k) => s + byKey.get(k).h, 0) + gapY * (ks.length - 1));
  const tallest = Math.max(0, ...heights);
  layers.forEach((ks, li) => {
    const colW = Math.max(...ks.map((k) => byKey.get(k).w));
    let y = (tallest - heights[li]) / 2;
    for (const k of ks) {
      const n = byKey.get(k);
      result[k] = { x: Math.round(x + (colW - n.w) / 2), y: Math.round(y) };
      y += n.h + gapY;
    }
    x += colW + gapX;
  });
  return result;
}
