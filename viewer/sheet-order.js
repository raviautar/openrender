// OpenRender sheets: the order one person sees the rows in who sorted a table for themselves. No cell moves: every place
// on the screen knows which row it shows, and every row where it shows. Rows are 0-based, as everywhere on the page.
//
//   a segment   {table, at, rows}   the places from at on show these rows (the same ones, in another order)
//   orderOf(segments) -> {on, row(place), place(row), places(r1, r2) -> [[p1, p2]], rows(p1, p2) -> [[r1, r2]]}
//                                   places and rows give runs, so a block on the screen is a few ranges of the sheet
//   asViewed(model, sid, view)      the workbook as someone sees it: the view's filters are the tables' own, so an engine on it
//                                   counts the rows they see
//   shiftSegments(segments, shift)  after rows went in or out, or moved
//   seenRows(sheet, sid, engine, n, view)   the first n rows as a view shows them: in its order, without the ones it hides.
//                                   view {tables} (null: what everyone sees)
//   keepSegments(segments, sheet, fresh)   with the rows each table sheet.mine sorts has now: ones that are new stand where they stand in the
//                                   sheet, beside the row below them. fresh: viewOrder() as it would be now, for a table
//                                   that had no segment yet

import { shiftIndex, parseRange } from "./sheet-formula.js";
import { sortedSpan, viewOrder, viewOf, filteredRows } from "./sheet-ops.js";

export function orderOf(segments = []) {
  const segs = segments.map((s) => { const back = new Map(); s.rows.forEach((r, i) => back.set(r, s.at + i)); return { ...s, end: s.at + s.rows.length, back }; }).sort((a, b) => a.at - b.at);
  const of = (i) => { for (const s of segs) if (i >= s.at && i < s.end) return s; return null; };
  const row = (p) => { const s = of(p); return s ? s.rows[p - s.at] : p; }, place = (r) => { const s = of(r); return s ? s.back.get(r) : r; };
  const runs = (a, b, go) => {
    const out = [], put = (x, y) => { const l = out.at(-1); if (l && x === l[1] + 1) l[1] = y; else out.push([x, y]); };
    let i = a;
    for (const s of segs) {
      if (s.end <= i || s.at > b) continue;
      if (s.at > i) put(i, s.at - 1);
      const from = Math.max(i, s.at), to = Math.min(b, s.end - 1);
      if (from === s.at && to === s.end - 1) put(from, to);
      else { const list = []; for (let k = from; k <= to; k++) list.push(go(k)); for (const k of list.sort((x, y) => x - y)) put(k, k); }
      i = to + 1;
    }
    if (i <= b) put(i, b);
    return out;
  };
  return { on: segs.length > 0, segments, row, place, places: (r1, r2) => (segs.length ? runs(r1, r2, place) : [[r1, r2]]), rows: (p1, p2) => (segs.length ? runs(p1, p2, row) : [[p1, p2]]) };
}

export function seenRows(sheet, sid, engine, n, view = null) {
  const hidden = filteredRows(sheet, sid, engine.show, view), o = orderOf(view ? viewOrder(sheet, (r, c) => engine.value(sid, r, c), view) : []), out = [];
  for (let p = 0; p < n; p++) { const r = o.row(p); if (!hidden.has(r)) out.push(r); }
  return out;
}

export function asViewed(model, sid, view) {
  const S = model.sheets[sid], tables = (S.tables || []).map((t) => {
    const x = view?.tables?.[t.id], g = x && parseRange(t.range);
    if (!g) return t;
    const { filters, query, ...rest } = t, v = viewOf(x, g);
    return { ...rest, ...(v.filters.length ? { filters: Object.fromEntries(v.filters.map(([c, f]) => [c - g.c1, f])) } : {}), ...(v.query ? { query: v.query } : {}) };
  });
  return { ...model, sheets: { ...model.sheets, [sid]: { ...S, tables, ...(view?.folds ? { groups: S.groups?.map((g) => ({ ...g, closed: view.folds[g.id] ?? g.closed })) } : {}) } } };
}

export function shiftSegments(segments, { axis, at, count, to = null }) {
  if (axis !== "rows") return segments;
  return segments.map((s) => ({ ...s, rows: s.rows.map((r) => shiftIndex(r, at, count, to)).filter((r) => r != null) }));
}

export function keepSegments(segments, sheet, fresh = []) {
  const had = new Map(segments.map((s) => [s.table, s])), out = [], taken = [];
  for (const t of sheet.tables || []) {
    const was = had.get(t.id) || fresh.find((s) => s.table === t.id), span = was && sortedSpan(sheet, t);
    if (!span || !sheet.mine?.tables?.[t.id]?.sort?.length || taken.some((x) => x[0] <= span[1] && x[1] >= span[0])) continue;
    const rows = was.rows.filter((r) => r >= span[0] && r <= span[1]), there = new Set(rows);
    for (let r = span[1]; r >= span[0]; r--) if (!there.has(r)) { const i = rows.indexOf(r + 1); rows.splice(i < 0 ? rows.length : i, 0, r); }
    taken.push(span);
    if (rows.some((r, i) => r !== span[0] + i)) out.push({ table: t.id, at: span[0], rows });
  }
  return out;
}
