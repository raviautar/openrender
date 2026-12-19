// OpenRender motion: outlines as points, so a line can be drawn part of the way: SVG paths, rectangles, ellipses and
// polygons. Plain JavaScript, no imports, runs in Node and browsers.
//
//   flatten(d)                 an SVG path's data as [{pts: [[x, y]], closed}]
//   outline(shape, w, h, o)    a shape's, its top left at 0, 0; o: {radius, sides, d, box}
//   cut(lines, a, b)           what is between a and b (0 to 1) of the whole length

const STEPS = 24;

export function flatten(d) {
  if (!/^\s*m/i.test(d)) return [];
  const t = String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [], out = [];
  let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, line = null, last = "";
  const n = () => { const v = Number(t[i++]); return Number.isFinite(v) ? v : 0; };
  // An arc's flags may be written into the next number ("a1 1 0 011 1").
  const flag = () => { const v = t[i]; if (v && v.length > 1 && /^[01]/.test(v)) { t[i] = v.slice(1); return v[0] === "1"; } i++; return v === "1"; };
  const start = () => { if (!line) { line = { pts: [[x, y]], closed: false }; out.push(line); } };
  const to = (a, b) => { start(); line.pts.push([a, b]); x = a; y = b; };
  const cubic = (x1, y1, x2, y2, x3, y3) => { const x0 = x, y0 = y; for (let k = 1; k <= STEPS; k++) { const s = k / STEPS, r = 1 - s; to(r * r * r * x0 + 3 * r * r * s * x1 + 3 * r * s * s * x2 + s * s * s * x3, r * r * r * y0 + 3 * r * r * s * y1 + 3 * r * s * s * y2 + s * s * s * y3); } px = x2; py = y2; };
  const quad = (x1, y1, x2, y2) => { cubic(x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y), x2 + (2 / 3) * (x1 - x2), y2 + (2 / 3) * (y1 - y2), x2, y2); px = x1; py = y1; };
  for (let guard = 0; i < t.length && guard < 60000; guard++) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === "Z") { if (line) { line.closed = true; line.pts.push([sx, sy]); } x = sx; y = sy; line = null; cmd = ""; }
    else if (C === "M") { x = n() + ox; y = n() + oy; sx = x; sy = y; line = null; cmd = rel ? "l" : "L"; }
    else if (C === "L") to(n() + ox, n() + oy);
    else if (C === "H") to(n() + ox, y);
    else if (C === "V") to(x, n() + oy);
    else if (C === "C") cubic(n() + ox, n() + oy, n() + ox, n() + oy, n() + ox, n() + oy);
    else if (C === "S") { const a = /[CS]/.test(last) ? 2 * x - px : x, b = /[CS]/.test(last) ? 2 * y - py : y; cubic(a, b, n() + ox, n() + oy, n() + ox, n() + oy); }
    else if (C === "Q") quad(n() + ox, n() + oy, n() + ox, n() + oy);
    else if (C === "T") { const a = /[QT]/.test(last) ? 2 * x - px : x, b = /[QT]/.test(last) ? 2 * y - py : y; quad(a, b, n() + ox, n() + oy); }
    else if (C === "A") arc(n(), n(), n(), flag(), flag(), n() + ox, n() + oy);
    else cmd = "";
    last = C;
  }
  return out.filter((l) => l.pts.length > 1);

  function arc(rx, ry, turn, large, sweep, x2, y2) {
    const x1 = x, y1 = y;
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) { to(x2, y2); return; }
    const f = (turn * Math.PI) / 180, c = Math.cos(f), s = Math.sin(f), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, u = c * dx + s * dy, v = c * dy - s * dx;
    const big = (u * u) / (rx * rx) + (v * v) / (ry * ry);
    if (big > 1) { rx *= Math.sqrt(big); ry *= Math.sqrt(big); }
    const q = Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u)), k = (large === sweep ? -1 : 1) * Math.sqrt(q);
    const a = (k * rx * v) / ry, b = (-k * ry * u) / rx, cx = c * a - s * b + (x1 + x2) / 2, cy = s * a + c * b + (y1 + y2) / 2;
    const from = Math.atan2((v - b) / ry, (u - a) / rx);
    let by = Math.atan2((-v - b) / ry, (-u - a) / rx) - from;
    if (sweep && by < 0) by += 2 * Math.PI;
    if (!sweep && by > 0) by -= 2 * Math.PI;
    for (let j = 1; j <= STEPS * 2; j++) { const w = from + (by * j) / (STEPS * 2), p = rx * Math.cos(w), r = ry * Math.sin(w); to(c * p - s * r + cx, s * p + c * r + cy); }
    x = x2; y = y2;
  }
}

export function outline(shape, w, h, { radius = 0, sides = 6, d = "", box = null } = {}) {
  if (shape === "line") return [{ pts: [[0, h / 2], [w, h / 2]], closed: false }];
  if (shape === "path") { const [bw, bh] = box || [w || 1, h || 1], kx = (w || bw) / (bw || 1), ky = (h || bh) / (bh || 1); return flatten(d).map((l) => ({ ...l, pts: l.pts.map(([x, y]) => [x * kx, y * ky]) })); }
  const pts = [];
  if (shape === "ellipse") for (let i = 0; i <= 96; i++) { const a = (i / 96) * 2 * Math.PI - Math.PI / 2; pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]); }
  else if (shape === "polygon") for (let i = 0; i <= sides; i++) { const a = ((i % sides) / sides) * 2 * Math.PI - Math.PI / 2; pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]); }
  else {
    const r = Math.min(radius, w / 2, h / 2);
    if (!(r > 0)) pts.push([0, 0], [w, 0], [w, h], [0, h], [0, 0]);
    else for (const [cx, cy, a0] of [[w - r, r, -90], [w - r, h - r, 0], [r, h - r, 90], [r, r, 180], [w - r, r, -90]]) { for (let i = 0; i <= 12; i++) { const a = ((a0 + (i / 12) * 90) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); if (pts.length > 52) break; } if (pts.length > 52) break; }
  }
  return [{ pts, closed: true }];
}

const far = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lengthOf = (lines) => lines.reduce((n, l) => n + l.pts.reduce((m, p, i) => m + (i ? far(l.pts[i - 1], p) : 0), 0), 0);
export function cut(lines, a, b) {
  if (a <= 0 && b >= 1) return lines;
  const all = lengthOf(lines), from = Math.min(a, b) * all, to = Math.max(a, b) * all, out = [];
  let at = 0;
  for (const l of lines) {
    let cur = null;
    for (let i = 1; i < l.pts.length; i++) {
      const p = l.pts[i - 1], q = l.pts[i], len = far(p, q), s = at, e = at + len;
      at = e;
      if (!len || e <= from || s >= to) { cur = null; continue; }
      const on = (v) => [p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v];
      if (!cur) { cur = { pts: [on(Math.max(0, (from - s) / len))], closed: false }; out.push(cur); }
      cur.pts.push(on(Math.min(1, (to - s) / len)));
    }
  }
  return out;
}
