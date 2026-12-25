// OpenRender: a sheet as pictures (lib/look.mjs): how big the window is, where it is scrolled to, and what to say about it.
//
//   gridOf(model, sid) -> grid          where each row and column begins, as far as anything stands: cells or charts
//   gridPart(grid, {around: [w, h], wide, part, side, tall}) -> {w, h, x, y, part, parts, cells, notes}
//
// A part is whole rows and columns: down first, then to the right, the frozen ones on each. notes: the rows below it and the
// columns to the right, and the texts on it that are cut off. around: what of the window isn't the grid; wide: a width
// asked for; side: the widest picture that isn't made smaller; tall: the tallest.

import { filteredRows, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { parseAddr, colName, rangeText } from "../viewer/sheet-formula.js";
import { cutTexts, letterRows } from "../viewer/sheet-fit.js";

const HEAD = { w: 46, h: 24 };      // the row numbers' width and the letters' height (viewer/sheet-grid.js)
const MARGIN = 24, MAX_ASKED = 2560, MAX_CHARTS = 2400;

export function gridOf(model, sid) {
  const engine = createEngine(model), S = model.sheets[sid], b = engine.bounds(sid), hidden = filteredRows(S, sid, engine.show);
  const charts = S.charts.map((c) => ({ p: parseAddr(c.at) || { r: 0, c: 0 }, c }));
  const high = (r) => (hidden.has(r) || S.rows[String(r + 1)]?.hidden ? 0 : S.rows[String(r + 1)]?.h || letters.get(r) || DEFAULT_H), letters = letterRows({ S, engine, sid });
  const wide = (c) => (S.cols[colName(c)]?.hidden ? 0 : S.cols[colName(c)]?.w || DEFAULT_W);
  // past the cells, and past each chart's far edge: more pixels from where row or column i begins
  const begins = (n, size, ends) => {
    const at = [0];
    for (let i = 0; i < n || ends.some((e) => i <= e.i || at[i] < at[e.i] + e.more); i++) at.push(at[i] + size(i));
    return at;
  };
  const Y = begins(b.rows, high, charts.map(({ p, c }) => ({ i: p.r, more: (c.dy || 0) + c.h }))), X = begins(b.cols, wide, charts.map(({ p, c }) => ({ i: p.c, more: (c.dx || 0) + c.w })));
  return { S, sid, engine, hidden, X, Y, used: b, fr: Math.min(S.frozen?.rows || 0, Y.length - 1), fc: Math.min(S.frozen?.cols || 0, X.length - 1), charts: charts.length > 0 };
}

// One axis in pages: [[first, last]] of the whole rows (or columns) that fit in room pixels after the frozen ones.
function pagesOf(at, frozen, room) {
  const n = at.length - 1, out = [];
  for (let i = frozen; i < n;) {
    let j = i;
    while (j + 1 < n && at[j + 2] - at[i] <= room) j++;
    out.push([i, j]);
    i = j + 1;
  }
  return out.length ? out : [[frozen, Math.max(frozen, n - 1)]];
}

const WHY = { next: "is cut off by the cell beside it", table: "runs over the edge of its table: widen the column or wrap it", cell: "is cut off by its own cell", number: "doesn't fit its column and shows as ###" };
const MAX_CUT = 8;

export function gridPart(g, { around: [cw, ch], wide = null, part = 1, side, tall }) {
  const all = [g.X.at(-1) + HEAD.w + cw + MARGIN, g.Y.at(-1) + HEAD.h + ch + MARGIN].map(Math.ceil);
  // wider than a picture shows at full size only for charts, which may stand far to the right, or when asked
  const w = wide || Math.min(g.charts ? MAX_CHARTS : side, Math.max(1280, all[0])), h = Math.min(tall, Math.max(900, all[1]));
  const rows = pagesOf(g.Y, g.fr, h - ch - HEAD.h - g.Y[g.fr]), cols = pagesOf(g.X, g.fc, w - cw - HEAD.w - g.X[g.fc]), parts = rows.length * cols.length;
  part = Math.min(parts, Math.max(1, part));
  const ri = (part - 1) % rows.length, ci = Math.floor((part - 1) / rows.length), [r1, r2] = rows[ri], [c1, c2] = cols[ci];
  const notes = [], last = { r: g.Y.length - 2, c: g.X.length - 2 };
  const are = (a, b, one, some) => (a === b ? `${one} ${a} is` : `${some} ${a} to ${b} are`);
  if (r2 < last.r) notes.push(`${are(r2 + 2, last.r + 1, "Row", "Rows")} below this picture: part ${part + 1} goes on there`);
  if (c2 < last.c) notes.push(`${are(colName(c2 + 1), colName(last.c), "Column", "Columns")} to the right of this picture: ${all[0] <= MAX_ASKED ? `width ${all[0]} takes them in, or ` : ""}part ${part + rows.length} goes on there`);
  const cut = [[0, g.fr - 1], [r1, Math.min(r2, g.used.rows - 1)]].flatMap(([a, b]) => [[0, g.fc - 1], [c1, Math.min(c2, g.used.cols - 1)]].flatMap(([x, y]) => (
    b < a || y < x ? [] : cutTexts({ S: g.S, g: { r1: a, r2: b, c1: x, c2: y }, engine: g.engine, sid: g.sid, hidden: g.hidden }))));
  for (const x of cut.slice(0, MAX_CUT)) { const t = x.text.replace(/\s+/g, " "); notes.push(`“${t.length > 60 ? t.slice(0, 59) + "…" : t}” in ${x.cell} ${WHY[x.why]}`); }
  if (cut.length > MAX_CUT) notes.push(`${cut.length - MAX_CUT} more texts are cut off`);
  const cells = g.Y.length > 1 && g.X.length > 1 ? rangeText({ r1: ri ? r1 : 0, r2, c1: ci ? c1 : 0, c2 }) : "";
  return { w, h, x: g.X[c1] - g.X[g.fc], y: g.Y[r1] - g.Y[g.fr], part, parts, cells, notes };
}
