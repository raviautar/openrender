// OpenRender whiteboard geometry: item boxes, the sides connectors join, elbow routes, and the layouts an
// agent's add_items uses (row, column, grid, flow). Plain JavaScript, no DOM: the page (whiteboard.js) and the
// MCP tools (mcp/tools.mjs) share it.

import { STICKY_SIZE, TABLE_ROW, TABLE_COL, textWidth as wordsWide } from "./board-ops.js";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const STUB = 28;            // how far a connector leaves a side before it turns
export const CORNER = 12;          // the radius of its corners
export const APART = 16;           // how far apart two connectors that would run on top of each other go

// A section's title stands above its frame: how high that is, with the space under it.
export const TITLE_SIZE = 14;
export const titleRoom = (it) => (it?.kind === "section" ? Math.ceil((it.size || TITLE_SIZE) * 1.3) + 6 : 0);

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

// ---------- connectors that would lie on each other

const alongX = (p, q) => Math.abs(p.y - q.y) < 0.5, alongY = (p, q) => Math.abs(p.x - q.x) < 0.5;
// A run of a path, when it goes across or down: where it is (at) and how far it reaches (lo to hi).
function runOf(p, q) {
  if (alongX(p, q)) return { flat: true, at: p.y, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) };
  if (alongY(p, q)) return { flat: false, at: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) };
  return null;
}
const LABEL = { size: 13, pad: 7, h: 20 };
// A label is read with the words it stands between: four fifths of the smaller of its two ends', 13 px at least, 40 at most.
export function labelSize(it, itemOf) {
  const of = (e) => { const o = e?.item != null ? itemOf(e.item) : null; return o && ["shape", "sticky", "text"].includes(o.kind) ? Number(o.size || o.textSize) || 16 : null; };
  const ends = [of(it.from), of(it.to)].filter(Boolean);
  return ends.length ? Math.max(LABEL.size, Math.min(40, Math.round(Math.min(...ends) * 0.8))) : LABEL.size;
}
const labelBox = (text, size = LABEL.size) => { const ls = String(text).split("\n"), k = size / LABEL.size; return { w: Math.max(...ls.map((l) => wordsWide(l, size))) + 2 * LABEL.pad * k, h: LABEL.h * k + (ls.length - 1) * size * 1.35 }; };

// The routes of a page's connectors seen together. list: [{id, it, pts, size?}] in drawing order, pts from route(), size its label's; boxes: the
// items they run around. Where two that share no end run along the same line, the later one's run moves beside it. A
// label goes halfway, or as near to that as it has its own line to itself. Returns Map id -> points; points.label is
// where the label goes when that isn't halfway. A route with nothing on top of it comes back as it is.
export function layConnectors(list, boxes = []) {
  const placed = new Map(), out = new Map();        // the runs that are there, by direction and by 16 px of place
  const endsOf = ({ it, pts }) => [it.from, it.to].map((e, i) => (e?.item != null ? `${e.item}/${pts.sides?.[i]}` : null));
  const all = list.filter((c) => c.pts?.length > 1).map((c) => ({ ...c, pts: c.pts, ends: endsOf(c), moved: false }));
  const share = (c, d) => c === d || c.ends.some((e) => e && d.ends.includes(e));
  // Whether a run at `at` lies closer than `gap` to one that is there.
  const lane = (r, at) => `${r.flat}:${Math.floor(at / 16)}`;
  const taken = (c, r, at, gap) => {
    for (let a = at - 16; a <= at + 16; a += 16) if (placed.get(lane(r, a))?.some((s) => Math.abs(s.at - at) < gap && Math.min(s.hi, r.hi) - Math.max(s.lo, r.lo) > 8 && !share(c, s.c))) return true;
    return false;
  };
  const put = (c, p, q) => { const r = runOf(p, q); if (r) { const k = lane(r, r.at); if (placed.has(k)) placed.get(k).push({ ...r, c }); else placed.set(k, [{ ...r, c }]); } };
  // First and last runs stay on the middle of their side, so they are there before any other.
  const inner = (c) => c.it.route !== "straight" && c.pts.length > 3;
  for (const c of all) {
    const n = c.pts.length;
    if (!inner(c)) { for (let i = 1; i < n; i++) put(c, c.pts[i - 1], c.pts[i]); } else { put(c, c.pts[0], c.pts[1]); put(c, c.pts[n - 2], c.pts[n - 1]); }
  }
  for (const c of all) {
    if (!inner(c)) continue;
    for (let i = 1; i < c.pts.length - 2; i++) {
      const r = runOf(c.pts[i], c.pts[i + 1]);
      if (r && taken(c, r, r.at, 6)) {
        const k = r.flat ? "y" : "x", before = c.pts[i - 1][k], after = c.pts[i + 2][k];
        const away = Math.sign(r.at - before) || 1;      // away from where it comes from first
        const tries = [1, 2, 3, 4].flatMap((n) => [n * APART * away, -n * APART * away]).concat(APART / 2, -APART / 2);
        for (const d of tries) {
          const at = r.at + d, legs = [[before, i - 1 === 0], [after, i + 2 === c.pts.length - 1]];
          // Its legs keep their direction, with room for an arrow head, and it runs through nothing.
          if (legs.some(([v, end]) => Math.sign(at - v) !== Math.sign(r.at - v) || Math.abs(at - v) < (end ? 18 : 4))) continue;
          if (taken(c, r, at, Math.min(APART, Math.abs(d)) - 2)) continue;
          const pts = c.pts.map((p, j) => (j === i || j === i + 1 ? { ...p, [k]: at } : p));
          if (boxes.some((b) => [i, i + 1, i + 2].some((j) => crosses(pts[j - 1], pts[j], b)))) continue;
          pts.sides = c.pts.sides;
          c.pts = pts;
          break;
        }
      }
      put(c, c.pts[i], c.pts[i + 1]);
    }
  }
  const runs = all.some((c) => c.it.label) ? tiles() : null, labels = tiles();
  if (runs) for (const c of all) c.pts.slice(1).forEach((q, i) => { const p = c.pts[i]; runs.put({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }, { c, p, q }); });
  for (const c of all) {
    if (c.it.label) {
      const size = labelBox(c.it.label, c.size), mid = midpoint(c.pts);
      const boxAt = (p) => ({ x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h });
      const wide = (b) => ({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 });
      const clear = (p) => { const b = boxAt(p), w = wide(b); return !runs.some(w, (r) => r.c !== c && touches(r.p, r.q, w)) && !labels.some(b, (l) => over(l, b)); };
      let at = null;
      if (c.pts.length === 2 && runOf(...c.pts) && pathLength(c.pts) < (alongX(...c.pts) ? size.w : size.h) + 10) {
        // It would hide a line this short: it goes beside it.
        at = alongX(...c.pts) ? { x: mid.x, y: mid.y - size.h / 2 - 6 } : { x: mid.x + size.w / 2 + 6, y: mid.y };
      } else if (!clear(mid)) {
        const len = c.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - c.pts[i].x, q.y - c.pts[i].y), 0);
        for (let d = 8; d < len / 2 - 12 && !at; d += 8) at = [pointAt(c.pts, len / 2 + d), pointAt(c.pts, len / 2 - d)].find((p) => clear(p) && !boxes.some((b) => over(b, boxAt(p)))) || null;
      }
      labels.put(boxAt(at || mid), boxAt(at || mid));
      if (at) { const pts = c.pts.slice(); pts.sides = c.pts.sides; pts.label = { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 }; c.pts = pts; }
    }
    out.set(c.id, c.pts);
  }
  return out;
}
// Things found by where they are: what is near a box, without going through all of them.
function tiles(size = 256) {
  const all = new Map();
  const each = (b, fn) => { for (let x = Math.floor(b.x / size); x <= Math.floor((b.x + b.w) / size); x++) for (let y = Math.floor(b.y / size); y <= Math.floor((b.y + b.h) / size); y++) if (fn(`${x},${y}`)) return true; return false; };
  return {
    put(b, v) { if (Number.isFinite(b.x + b.y + b.w + b.h)) each(b, (k) => { if (all.has(k)) all.get(k).push(v); else all.set(k, [v]); }); },
    some: (b, test) => each(b, (k) => all.get(k)?.some(test)),
  };
}
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// Whether a straight line, at any angle, comes into a box.
function touches(p, q, b) {
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[p.x, q.x - p.x, b.x, b.x + b.w], [p.y, q.y - p.y, b.y, b.y + b.h]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return false; continue; }
    const a = (lo - o) / d, z = (hi - o) / d;
    t0 = Math.max(t0, Math.min(a, z)); t1 = Math.min(t1, Math.max(a, z));
  }
  return t0 <= t1;
}

// Try a few right-angle paths and keep the shortest with the fewest turns that runs through neither box and
// never doubles back on itself.
export function elbow(a, b) {
  const m = STUB;
  // Two ends that face each other closer than two stubs meet halfway: whole stubs would pass each other and loop.
  const facing = a.dx === -b.dx && a.dy === -b.dy ? (b.x - a.x) * a.dx + (b.y - a.y) * a.dy : 0;
  const st = facing > 0 && facing < 2 * m ? facing / 2 : m;
  const a1 = { x: a.x + a.dx * st, y: a.y + a.dy * st }, b1 = { x: b.x + b.dx * st, y: b.y + b.dy * st };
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
  return pointAt(pts, total / 2);
}
// The point this far along the path.
function pointAt(pts, left) {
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

// Where a w × h thing put in by a button or a drop goes: the clear spot nearest `near` (its middle there), with `gap`
// round it, on nothing in `boxes`. A box in `holders` (a section) may hold it whole, not be half covered. In `view`
// when there is room there; else the nearest clear spot beside what is there (out: true, for the view to follow).
// -> {x, y, out} (its top left).
export function clearSpot(boxes, w, h, near, { view = null, holders = [], gap = 24 } = {}) {
  const hits = (x, y) => boxes.some((o) => x < o.x + o.w + gap && o.x < x + w + gap && y < o.y + o.h + gap && o.y < y + h + gap)
    || holders.some((o) => x < o.x + o.w && o.x < x + w && y < o.y + o.h && o.y < y + h && !(x >= o.x + gap / 2 && y >= o.y + gap / 2 && x + w <= o.x + o.w - gap / 2 && y + h <= o.y + o.h - gap / 2));
  const x0 = near.x - w / 2, y0 = near.y - h / 2;
  if (!hits(x0, y0)) return { x: Math.round(x0), y: Math.round(y0), out: false };
  // Spots to try: where it was meant to go, and beside every box (its sides, lined up with its edges), nearest first.
  const all = boxes.concat(holders);
  const near80 = all.slice().sort((a, b) => Math.hypot(a.x + a.w / 2 - near.x, a.y + a.h / 2 - near.y) - Math.hypot(b.x + b.w / 2 - near.x, b.y + b.h / 2 - near.y)).slice(0, 80);
  const xs = new Set([x0]), ys = new Set([y0]);
  for (const o of near80) {
    for (const x of [o.x + o.w + gap, o.x - w - gap, o.x, o.x + o.w - w]) xs.add(x);
    for (const y of [o.y + o.h + gap, o.y - h - gap, o.y, o.y + o.h - h]) ys.add(y);
  }
  for (const o of holders) { xs.add(o.x + gap / 2); xs.add(o.x + o.w - w - gap / 2); ys.add(o.y + gap / 2); ys.add(o.y + o.h - h - gap / 2); }
  if (view) { xs.add(view.x + gap); xs.add(view.x + view.w - w - gap); ys.add(view.y + gap); ys.add(view.y + view.h - h - gap); }
  const u = union(all);
  if (u) { xs.add(u.x + u.w + gap); ys.add(u.y + u.h + gap); }
  const inView = (x, y) => !view || (x >= view.x && y >= view.y && x + w <= view.x + view.w && y + h <= view.y + view.h);
  const spots = [];
  for (const x of xs) for (const y of ys) spots.push({ x, y, d: Math.hypot(x - x0, y - y0) });
  spots.sort((a, b) => a.d - b.d);
  let first = null;
  for (const q of spots) {
    if (hits(q.x, q.y)) continue;
    if (inView(q.x, q.y)) return { x: Math.round(q.x), y: Math.round(q.y), out: false };
    first ||= q;
    if (!view) break;
  }
  const q = first || { x: (u ? u.x + u.w : x0) + gap, y: y0 };
  return { x: Math.round(q.x), y: Math.round(q.y), out: !!view };
}

// Place boxes ({w, h}) relative to (0, 0): in a row, a column or a grid (cols wide, about square when left out).
// Returns [{x, y}].
export function arrange(sizes, layout = "row", gap = GAP, cols = Math.max(1, Math.ceil(Math.sqrt(sizes.length)))) {
  const out = [];
  if (layout === "column") {
    let y = 0;
    for (const s of sizes) { out.push({ x: 0, y }); y += s.h + gap; }
    return out;
  }
  if (layout === "grid") {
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

// ---------- how far a drawing reaches

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
// An SVG path as [[letter, ...numbers]], or null when it can't be read.
function readPath(d) {
  const out = [], s = String(d), skip = /[\s,]*/y, num = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy, flag = /[01]/y;
  let i = 0, cmd = null;
  const eat = (re) => { skip.lastIndex = i; skip.exec(s); re.lastIndex = skip.lastIndex; const m = re.exec(s); if (m) i = re.lastIndex; return m?.[0]; };
  for (;;) {
    const c = eat(/[a-z]/iy);
    if (c) cmd = c; else { skip.lastIndex = i; skip.exec(s); if (skip.lastIndex >= s.length) return out.length ? out : null; if (cmd == null || /z/i.test(cmd)) return null; if (/m/i.test(cmd)) cmd = cmd === "M" ? "L" : "l"; }
    const n = ARGS[cmd.toUpperCase()];
    if (n === undefined || (!out.length && !/m/i.test(cmd))) return null;
    const seg = [cmd];
    for (let k = 0; k < n; k++) { const v = eat(n === 7 && (k === 3 || k === 4) ? flag : num); if (v == null) return null; seg.push(Number(v)); }
    out.push(seg);
  }
}

// The box of a stroke's line, and the path from that box's top left corner, the way the page keeps one: {x, y, w, h, d}.
// Null when the path can't be read.
export function strokeBox(d) {
  const segs = readPath(d);
  if (!segs) return null;
  const pts = [];
  let x = 0, y = 0, sx = 0, sy = 0, last = null;      // last: the control point a smooth curve goes on from
  const bend = (...c) => { for (let k = 0; k <= 16; k++) { const t = k / 16, u = 1 - t; let list = [[x, y], ...c]; while (list.length > 1) list = list.slice(1).map((q, j) => [u * list[j][0] + t * q[0], u * list[j][1] + t * q[1]]); pts.push(list[0]); } };
  for (const [c, ...n] of segs) {
    const C = c.toUpperCase(), o = c === C ? [0, 0] : [x, y], at = (k) => [n[k] + o[0], n[k + 1] + o[1]];
    let to = [x, y], next = null;
    if (C === "Z") to = [sx, sy];
    else if (C === "H") to = [n[0] + o[0], y];
    else if (C === "V") to = [x, n[0] + o[1]];
    else if (C === "C") { to = at(4); next = ["C", at(2)]; bend(at(0), at(2), to); }
    else if (C === "S") { to = at(2); next = ["C", at(0)]; bend(last?.[0] === "C" ? [2 * x - last[1][0], 2 * y - last[1][1]] : [x, y], at(0), to); }
    else if (C === "Q") { to = at(2); next = ["Q", at(0)]; bend(at(0), to); }
    else if (C === "T") { to = at(0); next = ["Q", last?.[0] === "Q" ? [2 * x - last[1][0], 2 * y - last[1][1]] : [x, y]]; bend(next[1], to); }
    else if (C === "A") { to = at(5); arc(pts, [x, y], to, n); }
    else to = at(0);
    if (C === "M") [sx, sy] = to;
    [x, y] = to; last = next;
    pts.push(to);
  }
  const r = (v) => Math.round(v * 100) / 100, all = boundsOfPoints(pts.map((p) => ({ x: r(p[0]), y: r(p[1]) }))), ox = Math.floor(all.x), oy = Math.floor(all.y);
  const w = Math.max(1, Math.ceil(r(all.x + all.w - ox))), h = Math.max(1, Math.ceil(r(all.y + all.h - oy)));
  if (![w, h].every(isNum)) return null;
  const moved = (c, n, first) => {
    const C = c.toUpperCase();
    if (c !== C && !first) return n;
    return C === "H" ? [n[0] - ox] : C === "V" ? [n[0] - oy] : C === "A" ? [...n.slice(0, 5), n[5] - ox, n[6] - oy] : n.map((v, k) => v - (k % 2 ? oy : ox));
  };
  return { x: ox, y: oy, w, h, d: ox || oy ? segs.map(([c, ...n], k) => c + moved(c, n, !k).map(r).join(" ")).join(" ") : String(d) };
}
// Points along an arc, for how far it reaches (its ends to its centre, as the SVG standard has it).
function arc(pts, p, q, [rx, ry, deg, large, sweep]) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (p[0] === q[0] && p[1] === q[1])) return;
  const f = (deg * Math.PI) / 180, cos = Math.cos(f), sin = Math.sin(f), mx = (p[0] - q[0]) / 2, my = (p[1] - q[1]) / 2;
  const a = cos * mx + sin * my, b = cos * my - sin * mx, big = (a / rx) ** 2 + (b / ry) ** 2;
  if (big > 1) { rx *= Math.sqrt(big); ry *= Math.sqrt(big); }
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * b) ** 2 + (ry * a) ** 2) - 1)), cx = (k * rx * b) / ry, cy = (-k * ry * a) / rx;
  const from = Math.atan2((b - cy) / ry, (a - cx) / rx);
  let turn = Math.atan2((-b - cy) / ry, (-a - cx) / rx) - from;
  if (sweep && turn < 0) turn += 2 * Math.PI; else if (!sweep && turn > 0) turn -= 2 * Math.PI;
  for (let i = 0; i <= 24; i++) { const t = from + (turn * i) / 24, u = rx * Math.cos(t) + cx, v = ry * Math.sin(t) + cy; pts.push([cos * u - sin * v + (p[0] + q[0]) / 2, sin * u + cos * v + (p[1] + q[1]) / 2]); }
}
