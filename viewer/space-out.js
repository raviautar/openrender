// Spacing out: items [{k, b: {x, y, w, h}}] along the axis ("x" or "y"); the one reaching furthest back and the one
// reaching furthest on stay, the others keep their order (by their middles) and the gaps between neighbours become
// equal. Gives [{k, d}] for each one that moves by d.
export function distributeMoves(items, axis = "x") {
  const pos = axis === "x" ? "x" : "y", size = axis === "x" ? "w" : "h";
  if (items.length < 3) return [];
  const end = (x) => x.b[pos] + x.b[size], mid = (x) => x.b[pos] + x.b[size] / 2;
  const first = items.reduce((a, x) => (x.b[pos] < a.b[pos] || (x.b[pos] === a.b[pos] && end(x) < end(a)) ? x : a));
  const rest = items.filter((x) => x !== first);
  const last = rest.reduce((a, x) => (end(x) > end(a) || (end(x) === end(a) && x.b[pos] > a.b[pos]) ? x : a));
  // One reaching both furthest back and furthest on (a banner across the rest): nothing to space between.
  if (items.some((x) => x.b[pos] <= first.b[pos] && end(x) >= end(last))) return [];
  const middle = rest.filter((x) => x !== last).sort((a, b) => mid(a) - mid(b));
  const span = end(last) - first.b[pos];
  const total = items.reduce((t, x) => t + x.b[size], 0);
  const gap = (span - total) / (items.length - 1);
  const out = [];
  let at = end(first) + gap;
  for (const x of middle) {
    const d = Math.round(at - x.b[pos]);
    if (d) out.push({ k: x.k, d });
    at += x.b[size] + gap;
  }
  return out;
}
