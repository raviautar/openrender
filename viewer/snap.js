// Snapping while something is dragged: to the edges and centres of what is near, with the lines that show it; on a design's
// canvas also to the same gap as its neighbours have. ⌘ (Ctrl) held, or Layout guides off, and nothing snaps
// (inspect-more.js for the elements inside an artboard, edit.js for artboards and notes).

// Snap a box to other boxes' edges and centres: the moves that do it, and the lines to show.
export function snapOf(box, others, tol) {
  const xs = [], ys = [];
  for (const o of others) {
    xs.push({ v: o.x, o }, { v: o.x + o.w / 2, o }, { v: o.x + o.w, o });
    ys.push({ v: o.y, o }, { v: o.y + o.h / 2, o }, { v: o.y + o.h, o });
  }
  let bx = null, by = null;
  for (const e of [box.x, box.x + box.w / 2, box.x + box.w]) for (const c of xs) { const d = c.v - e; if (Math.abs(d) <= tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v: c.v, o: c.o }; }
  for (const e of [box.y, box.y + box.h / 2, box.y + box.h]) for (const c of ys) { const d = c.v - e; if (Math.abs(d) <= tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v: c.v, o: c.o }; }
  const guides = [];
  if (bx) guides.push({ x: bx.v, y0: Math.min(box.y, bx.o.y), y1: Math.max(box.y + box.h, bx.o.y + bx.o.h) });
  if (by) guides.push({ y: by.v, x0: Math.min(box.x, by.o.x), x1: Math.max(box.x + box.w, by.o.x + by.o.w) });
  return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, guides };
}

// The same along a row (axis x) or a column (y) of boxes: as far from its neighbour as two others are from each other, or
// in the middle between its two. -> {d: the move, at: [[from, to], ...] the equal gaps after it} or null.
export function gapOf(box, others, tol, axis = "x") {
  const [p, s, q, t] = axis === "x" ? ["x", "w", "y", "h"] : ["y", "h", "x", "w"], end = (o) => o[p] + o[s];
  const row = others.filter((o) => Math.min(o[q] + o[t], box[q] + box[t]) - Math.max(o[q], box[q]) > Math.min(o[t], box[t]) / 2).sort((a, b) => a[p] - b[p]);
  const prev = row.filter((o) => end(o) <= box[p] + tol).sort((a, b) => end(a) - end(b)).at(-1), next = row.find((o) => o[p] >= box[p] + box[s] - tol);
  let best = null;
  const take = (v, at) => { const d = v - box[p]; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at }; };
  for (let i = 1; i < row.length; i++) {
    const a = end(row[i - 1]), b = row[i][p], g = b - a;
    // (its own two neighbours: between them is the middle, below)
    if (!(g > 0) || (row[i - 1] === prev && row[i] === next)) continue;
    if (prev) take(end(prev) + g, [[a, b], [end(prev), end(prev) + g]]);
    if (next) take(next[p] - g - box[s], [[a, b], [next[p] - g, next[p]]]);
  }
  const room = prev && next ? next[p] - end(prev) - box[s] : 0;
  if (room > 0) take(end(prev) + room / 2, [[end(prev), end(prev) + room / 2], [next[p] - room / 2, next[p]]]);
  return best;
}

let drag = null, lines = [];
export function snapOff() { for (const el of lines) el.remove(); lines = []; drag = null; }

// Artboards and notes dragged on the canvas. key: the drag; box: what is dragged, as it was at its start; around(): what it
// can snap to, read once a drag; view: {z, tx, ty, w, h}; dx, dy: how far the pointer went; free: which ways it can go.
// -> [dx, dy], with the lines drawn over the canvas (overlay).
export function snapMove(key, { box, around, view, overlay, dx, dy, free = { x: true, y: true } }) {
  if (drag?.key !== key) { snapOff(); drag = { key, all: around() }; }
  for (const el of lines) el.remove();
  lines = [];
  const { z, tx, ty } = view, tol = 6 / z, at = { ...box, x: box.x + dx, y: box.y + dy };
  // Only what is in view: a line to something off the screen says nothing.
  const near = drag.all.filter((o) => (o.x + o.w) * z + tx > 0 && o.x * z + tx < view.w && (o.y + o.h) * z + ty > 0 && o.y * z + ty < view.h);
  const s = snapOf(at, near, tol), boards = near.filter((o) => o.board);
  const go = { x: free.x ? s.dx : 0, y: free.y ? s.dy : 0 }, show = [];
  const edge = { x: s.guides.find((g) => g.x != null), y: s.guides.find((g) => g.y != null) }, gaps = {};
  for (const a of ["x", "y"]) {
    if (!free[a]) continue;
    const g = box.board ? gapOf(at, boards, tol, a) : null;
    if (g && (!edge[a] || Math.abs(g.d) < Math.abs(go[a]))) { go[a] = g.d; gaps[a] = g; } else if (edge[a]) show.push(edge[a]);
  }
  const px = (x, y) => [x * z + tx, y * z + ty];
  const line = (cls, [x, y], w, h) => {
    const el = document.createElement("div");
    el.className = cls;
    Object.assign(el.style, { position: "absolute", left: x + "px", top: y + "px", ...(w == null ? { height: h + "px" } : { width: w + "px" }) });
    overlay.append(el);
    lines.push(el);
  };
  for (const g of show) {
    if (g.x != null) line("in-snap v", px(g.x, g.y0 + Math.min(0, go.y)), null, (g.y1 - g.y0 + Math.abs(go.y)) * z);
    else line("in-snap h", px(g.x0 + Math.min(0, go.x), g.y), (g.x1 - g.x0 + Math.abs(go.x)) * z);
  }
  // Equal gaps: a line across each, at the middle of what is dragged.
  for (const [a, g] of Object.entries(gaps)) for (const [from, to] of g.at) {
    if (a === "x") line("in-snap h gap", px(from, at.y + go.y + box.h / 2), (to - from) * z);
    else line("in-snap v gap", px(at.x + go.x + box.w / 2, from), null, (to - from) * z);
  }
  return [dx + go.x, dy + go.y];
}
