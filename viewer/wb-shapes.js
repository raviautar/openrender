// The outlines of a whiteboard's shapes, as SVG paths. Plain JavaScript: the board (wb-draw.js) and the server's own
// drawing of a board (lib/board-svg.mjs) share it.

// A shape's outline in a w × h box, and where its text sits (insets as fractions of w and h).
export function shapePath(shape, w, h) {
  const f = (v) => Math.round(v * 10) / 10;
  switch (shape) {
    case "ellipse": return { d: `M0 ${f(h / 2)} A${f(w / 2)} ${f(h / 2)} 0 1 0 ${f(w)} ${f(h / 2)} A${f(w / 2)} ${f(h / 2)} 0 1 0 0 ${f(h / 2)}Z`, inset: [0.15, 0.15] };
    case "pill": { const r = Math.min(h, w) / 2; return { d: rr(w, h, r), inset: [0.1, 0.08] }; }
    case "diamond": return { d: `M${f(w / 2)} 0L${f(w)} ${f(h / 2)}L${f(w / 2)} ${f(h)}L0 ${f(h / 2)}Z`, inset: [0.25, 0.25] };
    case "hexagon": { const i = Math.min(w * 0.25, h * 0.5); return { d: `M${f(i)} 0H${f(w - i)}L${f(w)} ${f(h / 2)}L${f(w - i)} ${f(h)}H${f(i)}L0 ${f(h / 2)}Z`, inset: [Math.min(0.25, i / w), 0.08] }; }
    case "parallelogram": { const s = Math.min(w * 0.22, h * 0.6); return { d: `M${f(s)} 0H${f(w)}L${f(w - s)} ${f(h)}H0Z`, inset: [Math.min(0.22, s / w), 0.08] }; }
    case "cylinder": {
      const ry = Math.min(h * 0.16, 18);
      return {
        d: `M0 ${f(ry)}A${f(w / 2)} ${f(ry)} 0 0 1 ${f(w)} ${f(ry)}V${f(h - ry)}A${f(w / 2)} ${f(ry)} 0 0 1 0 ${f(h - ry)}Z`,
        extra: `M0 ${f(ry)}A${f(w / 2)} ${f(ry)} 0 0 0 ${f(w)} ${f(ry)}`, inset: [0.06, (2 * ry) / h + 0.04],
      };
    }
    case "document": {
      const c = Math.min(w, h) * 0.22;
      return { d: `M0 0H${f(w - c)}L${f(w)} ${f(c)}V${f(h)}H0Z`, extra: `M${f(w - c)} 0V${f(c)}H${f(w)}`, inset: [0.08, 0.12] };
    }
    // A queue: a cylinder on its side, its open end to the right.
    case "queue": {
      const rx = Math.min(w * 0.16, 18);
      return {
        d: `M${f(rx)} 0H${f(w - rx)}A${f(rx)} ${f(h / 2)} 0 0 1 ${f(w - rx)} ${f(h)}H${f(rx)}A${f(rx)} ${f(h / 2)} 0 0 1 ${f(rx)} 0Z`,
        extra: `M${f(w - rx)} 0A${f(rx)} ${f(h / 2)} 0 0 0 ${f(w - rx)} ${f(h)}`, inset: [(2 * rx) / w + 0.04, 0.1],
      };
    }
    // A person: a head on shoulders; the words go under the head.
    case "person": {
      const r = Math.min(w * 0.22, h * 0.2), cx = w / 2, hy = r + 1;
      const top = hy + r + Math.max(2, h * 0.04), sr = Math.min(w * 0.45, (h - top) * 0.9);
      return {
        d: `M${f(cx - r)} ${f(hy)}A${f(r)} ${f(r)} 0 1 1 ${f(cx + r)} ${f(hy)}A${f(r)} ${f(r)} 0 1 1 ${f(cx - r)} ${f(hy)}Z` +
          `M${f(cx - sr)} ${f(h)}V${f(top + sr * 0.6)}A${f(sr)} ${f(sr * 0.6)} 0 0 1 ${f(cx + sr)} ${f(top + sr * 0.6)}V${f(h)}Z`,
        inset: [0.1, Math.min(0.7, (top + 4) / h)],
      };
    }
    case "cloud": {
      const P = [[0.25, 0.9], [0.06, 0.9, 0.0, 0.62, 0.15, 0.54], [0.08, 0.3, 0.3, 0.16, 0.43, 0.27], [0.52, 0.04, 0.85, 0.08, 0.83, 0.36],
        [0.99, 0.4, 1.02, 0.72, 0.86, 0.8], [0.84, 0.94, 0.72, 0.94, 0.66, 0.9]];
      let d = `M${f(P[0][0] * w)} ${f(P[0][1] * h)}`;
      for (const c of P.slice(1)) d += `C${f(c[0] * w)} ${f(c[1] * h)} ${f(c[2] * w)} ${f(c[3] * h)} ${f(c[4] * w)} ${f(c[5] * h)}`;
      return { d: d + "Z", inset: [0.18, 0.28] };
    }
    default: return { d: rr(w, h, Math.min(8, w / 4, h / 4)), inset: [0.06, 0.08] };
  }
}

function rr(w, h, r) {
  const f = (v) => Math.round(v * 10) / 10;
  return `M${f(r)} 0H${f(w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)}V${f(h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)}H${f(r)}A${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)}V${f(r)}A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0Z`;
}
