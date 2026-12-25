// Where a thing put in goes on a board or a design, so that it covers nothing: a file of its own, for a page that needs only
// this and not the rest of a board's geometry (viewer/board-geom.js, which hands both on).

const isNum = (n) => typeof n === "number" && Number.isFinite(n);

// The box round them all, or null.
export function union(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    if (!b || ![b.x, b.y, b.w, b.h].every(isNum)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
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
