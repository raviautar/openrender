// OpenRender sheets: two versions of a workbook side by side, for the version history's marks (sheet.js): which cells
// changed, which rows and columns were put in or taken out, and whether rows were sorted. Rows are lined up by what is
// in them (a row put in above doesn't make every row under it "changed"), formulas read relative to their own cell
// (=B5*2 in C5 is the same formula as =B6*2 in C6), and a sort says "sorted" instead of marking every row.
//
//   compareBooks(older, newer) -> { tabs: [tab], said }    each tab:
//     { sid, name, was?: older name, only: "older"|"newer"|null, sorted, moved,
//       rows: {o2n: Map, n2o: Map, onlyO: [r], onlyN: [r]}, cols: {o2n, n2o, onlyO: [c], onlyN: [c]},
//       cells: [{ro, co, rn, cn, was, now}] }
//   marksFor(tab, side) -> what to draw on one side's grid ("older" or "newer"):
//     { cells: Map addr -> {was, now}, rows: Map r -> "new"|"gone", cols: Map c -> "new"|"gone",
//       gapRows: Map r -> {kind, n}, gapCols: Map c -> {kind, n} }   gaps: lines only the other side has, before r or c
//   cellText(cell) -> what a cell holds, as he'd read it in a tip
//
// Each step is linear or n log n in the rows, so 12 tabs of 400 rows take a few milliseconds.

import { parseAddr, addr } from "./sheet-formula.js";
import { matchBooks } from "./sheet-match.js";

const REF = /(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\d(A-Za-z_])/g;
const colIdx = (s) => { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
// A formula as offsets from its own cell, outside quoted text: the same formula moved with its row reads the same. Case
// doesn't count outside quoted text either (=sum(b2:b4) typed here is =SUM(B2:B4) once Excel or an export wrote it).
function relative(f, r, c) {
  return String(f).split('"').map((part, i) => (i % 2 ? part : part.toUpperCase().replace(REF, (m, dc, col, dr, row) => {
    const cc = colIdx(col), rr = Number(row) - 1;
    return `R${dr ? rr : `[${rr - r}]`}C${dc ? cc : `[${cc - c}]`}`;
  }))).join('"');
}
const valueKey = (cell, r, c) => (!cell ? "" : cell.f != null ? `f${relative(cell.f, r, c)}` : cell.v == null || cell.v === "" ? "" : `v${typeof cell.v}:${cell.v}`);
const fullKey = (cell, r, c) => (!cell ? "" : JSON.stringify({ ...cell, f: cell.f != null ? relative(cell.f, r, c) : undefined, v: cell.f != null ? undefined : cell.v }));

export function cellText(cell) {
  if (!cell) return "empty";
  if (cell.f != null) return String(cell.f);
  if (cell.v == null || cell.v === "") return cell.s ? "empty (formatted)" : "empty";
  return String(cell.v);
}

// rows[r] = Map c -> cell; and how far it reaches
function gridOf(sheet) {
  const rows = [];
  let nc = 0;
  for (const [k, cell] of Object.entries(sheet?.cells || {})) {
    const p = parseAddr(k);
    if (!p) continue;
    (rows[p.r] ||= new Map()).set(p.c, cell);
    if (p.c + 1 > nc) nc = p.c + 1;
  }
  return { rows, nr: rows.length, nc };
}

// Longest increasing run of b's, as a set of indexes into pairs (pairs sorted by a): the rows that kept their order.
function keptOrder(pairs) {
  const tails = [], prev = new Array(pairs.length).fill(-1), at = [];
  pairs.forEach(([, b], i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pairs[tails[m]][1] < b) lo = m + 1; else hi = m; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i; at[lo] = i;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}

// Lines of a and b paired: the same key first (in order), then what is left paired in place between the lines that
// kept their order. Returns {a2b, b2a, onlyA, onlyB, moved, sorted, changed: [[a, b]] (paired, not the same)}.
function lineUp(keysA, keysB, { sorts = true, labelsA = null, labelsB = null } = {}) {
  const queue = new Map();
  keysB.forEach((k, j) => { (queue.get(k) || queue.set(k, []).get(k)).push(j); });
  const pairs = [];
  keysA.forEach((k, i) => { const q = queue.get(k); if (q?.length) pairs.push([i, q.shift()]); });
  const keep = keptOrder(pairs);
  const moved = pairs.length - keep.size;
  // a sort: many rows out of their order (one or two moved are rows moved)
  const sorted = sorts && moved >= 2 && moved >= 0.25 * pairs.length;
  const anchors = sorted ? [] : pairs.filter((_, i) => keep.has(i));
  const a2b = new Map(), b2a = new Map();
  for (const [i, j] of pairs) { a2b.set(i, j); b2a.set(j, i); }
  // what is left, by the gap between anchors it falls in
  const gapOf = (x, side) => { let lo = 0, hi = anchors.length; while (lo < hi) { const m = (lo + hi) >> 1; if (anchors[m][side] < x) lo = m + 1; else hi = m; } return lo; };
  const leftA = new Map(), leftB = new Map();
  keysA.forEach((_, i) => { if (!a2b.has(i)) { const g = gapOf(i, 0); (leftA.get(g) || leftA.set(g, []).get(g)).push(i); } });
  keysB.forEach((_, j) => { if (!b2a.has(j)) { const g = gapOf(j, 1); (leftB.get(g) || leftB.set(g, []).get(g)).push(j); } });
  const onlyA = [], onlyB = [], changed = [];
  // (as many on each side: paired in place. More on one side: a row taken out next to one changed, or put in next to it;
  // each paired with the most alike in order, by the cells they have the same, so the changed row isn't paired with its
  // neighbour that went. Small gaps only: past 200 x 200, in place.)
  const alike = (x, y) => { const p = keysA[x].split("\u0001"), q = keysB[y].split("\u0001"); let n = 0; for (let k = 0; k < p.length; k++) if (p[k] && p[k] === q[k]) n++; return n; };
  for (const g of new Set([...leftA.keys(), ...leftB.keys()])) {
    const xs = leftA.get(g) || [], ys = leftB.get(g) || [];
    let got = null;
    if (xs.length !== ys.length && xs.length && ys.length && xs.length * ys.length <= 40000) {
      const best = Array.from({ length: xs.length + 1 }, () => new Float64Array(ys.length + 1));
      for (let i = xs.length - 1; i >= 0; i--) for (let j = ys.length - 1; j >= 0; j--) { const l = alike(xs[i], ys[j]); best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], l ? l + best[i + 1][j + 1] : 0); }
      got = [];
      for (let i = 0, j = 0; i < xs.length && j < ys.length;) {
        const l = alike(xs[i], ys[j]);
        if (l && best[i][j] === l + best[i + 1][j + 1]) { got.push([xs[i], ys[j]]); i++; j++; }
        else if (best[i][j] === best[i + 1][j]) i++;
        else j++;
      }
    }
    if (!got) { const n = Math.min(xs.length, ys.length); got = xs.slice(0, n).map((x, k) => [x, ys[k]]); }
    for (const [x, y] of got) { a2b.set(x, y); b2a.set(y, x); changed.push([x, y]); }
    onlyA.push(...xs.filter((x) => !a2b.has(x))); onlyB.push(...ys.filter((y) => !b2a.has(y)));
  }
  // Rows still left that start with the same label are the same row, changed (and moved, or in a sorted tab).
  let moved2 = 0;
  if (labelsA && onlyA.length && onlyB.length) {
    const byLabel = new Map();
    for (const j of onlyB) if (labelsB[j]) (byLabel.get(labelsB[j]) || byLabel.set(labelsB[j], []).get(labelsB[j])).push(j);
    for (let k = onlyA.length - 1; k >= 0; k--) {
      const i = onlyA[k], q = labelsA[i] && byLabel.get(labelsA[i]);
      if (!q?.length) continue;
      const j = q.shift();
      a2b.set(i, j); b2a.set(j, i); changed.push([i, j]); moved2++;
      onlyA.splice(k, 1); onlyB.splice(onlyB.indexOf(j), 1);
    }
  }
  const isSorted = sorted || (sorts && moved + moved2 >= 2 && moved + moved2 >= 0.25 * (pairs.length + moved2));
  return { a2b, b2a, onlyA: onlyA.sort((x, y) => x - y), onlyB: onlyB.sort((x, y) => x - y), moved: isSorted ? 0 : moved + moved2, sorted: isSorted, changed };
}

// Columns: by what is in them (a set of their values), each column of a to the most alike of b in order; a column
// put in or taken out leaves the others paired. Few columns, so the n*m table is small; past 60 a side, by place.
function columnsOf(A, B) {
  const sets = (G) => Array.from({ length: G.nc }, (_, c) => { const s = new Set(); for (let r = 0; r < G.nr; r++) { const k = valueKey(G.rows[r]?.get(c), r, 0); if (k && !k.startsWith("f")) s.add(k); } return s; });
  // a column's head: its top cell, wherever the table starts (a title or a blank row over the header is common)
  const heads = (G) => Array.from({ length: G.nc }, (_, c) => { for (let r = 0; r < G.nr; r++) { const k = valueKey(G.rows[r]?.get(c), r, c); if (k) return k; } return ""; });
  if (A.nc > 60 || B.nc > 60 || (A.nc === B.nc && heads(A).join("\u0001") === heads(B).join("\u0001"))) {
    const n = Math.min(A.nc, B.nc), a2b = new Map(), b2a = new Map();
    for (let c = 0; c < n; c++) { a2b.set(c, c); b2a.set(c, c); }
    return { a2b, b2a, onlyA: range(n, A.nc), onlyB: range(n, B.nc) };
  }
  const sa = sets(A), sb = sets(B), ha = heads(A), hb = heads(B);
  const like = (i, j) => {
    if (ha[i] && ha[i] === hb[j]) return 1;
    const x = sa[i], y = sb[j];
    if (!x.size && !y.size) return 0.5;
    let both = 0; for (const k of x) if (y.has(k)) both++;
    const j2 = both / (x.size + y.size - both || 1);
    return j2 >= 0.4 ? j2 : 0;
  };
  const n = A.nc, m = B.nc, best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) { const l = like(i, j); best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], l ? l + best[i + 1][j + 1] : 0); }
  const a2b = new Map(), b2a = new Map();
  for (let i = 0, j = 0; i < n && j < m;) {
    const l = like(i, j);
    if (l && best[i][j] === l + best[i + 1][j + 1]) { a2b.set(i, j); b2a.set(j, i); i++; j++; }
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return { a2b, b2a, onlyA: range(0, n).filter((c) => !a2b.has(c)), onlyB: range(0, m).filter((c) => !b2a.has(c)) };
}
const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);

function compareTab(so, sn) {
  const A = gridOf(so), B = gridOf(sn);
  const cols = columnsOf(A, B);
  const shared = [...cols.a2b.entries()];
  const key = (G, r, side) => { const row = G.rows[r]; if (!row) return ""; let s = ""; for (const [ca, cb] of shared) s += valueKey(row.get(side ? cb : ca), r, side ? cb : ca) + "\u0001"; return s; };
  const ka = range(0, A.nr).map((r) => key(A, r, 0)), kb = range(0, B.nr).map((r) => key(B, r, 1));
  // (the header row stays the header: a sort doesn't count it)
  const label = (G, r, c) => valueKey(G.rows[r]?.get(c), r, c);
  const first = shared[0];
  const rows = lineUp(ka, kb, first ? { labelsA: range(0, A.nr).map((r) => label(A, r, first[0])), labelsB: range(0, B.nr).map((r) => label(B, r, first[1])) } : {});
  const cells = [];
  for (const [ro, rn] of rows.a2b) {
    const ra = A.rows[ro], rb = B.rows[rn];
    if (!ra && !rb) continue;
    for (const [co, cn] of shared) {
      const x = ra?.get(co), y = rb?.get(cn);
      if (!x && !y) continue;
      if (fullKey(x, ro, co) !== fullKey(y, rn, cn)) cells.push({ ro, co, rn, cn, was: x || null, now: y || null });
    }
  }
  return { sorted: rows.sorted, moved: rows.moved, rows: { o2n: rows.a2b, n2o: rows.b2a, onlyO: rows.onlyA, onlyN: rows.onlyB }, cols: { o2n: cols.a2b, n2o: cols.b2a, onlyO: cols.onlyA, onlyN: cols.onlyB }, cells };
}

const many = (n, one, more) => (n === 1 ? `a ${one}` : `${n.toLocaleString("en-US")} ${more}`);
function tabWords(t) {
  if (t.only === "newer") return `tab “${t.name}” put in`;
  if (t.only === "older") return `tab “${t.name}” taken out`;
  const p = [];
  if (t.cells.length) p.push(`${many(t.cells.length, "cell", "cells")} changed`);
  if (t.rows.onlyN.length) p.push(`${many(t.rows.onlyN.length, "row", "rows")} put in`);
  if (t.rows.onlyO.length) p.push(`${many(t.rows.onlyO.length, "row", "rows")} taken out`);
  if (t.cols.onlyN.length) p.push(`${many(t.cols.onlyN.length, "column", "columns")} put in`);
  if (t.cols.onlyO.length) p.push(`${many(t.cols.onlyO.length, "column", "columns")} taken out`);
  if (t.sorted) p.push("rows sorted");
  else if (t.moved) p.push(`${many(t.moved, "row", "rows")} moved`);
  if (t.was && t.was !== t.name) p.push(`renamed from “${t.was}”`);
  return p.length ? `${p.join(", ")} on “${t.name}”` : "";
}

// Two states compared by what their cells hold (a value or a formula), not by how they look, with rows and columns paired by
// what is in them and never by a guess that isn't said (viewer/sheet-match.js): an Excel file come back, whose looks differ
// from the sheet's only by how Excel keeps them (lib/xlsx-back.mjs). The same tabs as compareBooks', and match: the pairs,
// with which of them are certain, for takeOps (viewer/sheet-back.js).
export function compareValues(older, newer) {
  const match = matchBooks(older, newer, { inPlace: true }), was = new Map(older.book.sheets.map((s) => [s.id, s.name])), tabs = [];
  const axis = (X) => { const o2n = new Map(), n2o = new Map(); X.a2b.forEach((j, i) => { if (j >= 0) { o2n.set(i, j); n2o.set(j, i); } }); return { o2n, n2o, onlyO: X.onlyA, onlyN: X.onlyB }; };
  for (const s of newer.book.sheets) {
    const M = match.tabs.get(s.id);
    if (!M) tabs.push({ sid: s.id, name: s.name, only: "newer", cells: [], rows: null, cols: null });
    else tabs.push({ sid: s.id, name: s.name, was: was.get(s.id), only: null, sorted: M.rows.sorted, moved: M.rows.moved, rows: axis(M.rows), cols: axis(M.cols), cells: M.cells });
  }
  for (const s of older.book.sheets) if (!newer.book.sheets.some((x) => x.id === s.id)) tabs.push({ sid: s.id, name: s.name, only: "older", cells: [], rows: null, cols: null });
  const words = tabs.map(tabWords).filter(Boolean);
  return { tabs, match, said: words.length ? words.join("; ") : "nothing changed in the cells" };
}
// Whether a tab of compareValues has a change in it.
export const tabChanged = (t) => t.only === "newer" || (!t.only && !!(t.cells.length || t.rows.onlyN.length || t.rows.onlyO.length || t.cols.onlyN.length || t.cols.onlyO.length));

export function compareBooks(older, newer) {
  const tabs = [];
  const o = new Map((older?.book.sheets || []).map((s) => [s.id, s]));
  for (const s of newer?.book.sheets || []) {
    if (!o.has(s.id)) { tabs.push({ sid: s.id, name: s.name, only: "newer", cells: [], rows: null, cols: null }); continue; }
    tabs.push({ sid: s.id, name: s.name, was: o.get(s.id).name, only: null, ...compareTab(older.sheets[s.id], newer.sheets[s.id]) });
  }
  const n = new Set((newer?.book.sheets || []).map((s) => s.id));
  for (const s of older?.book.sheets || []) if (!n.has(s.id)) tabs.push({ sid: s.id, name: s.name, only: "older", cells: [], rows: null, cols: null });
  const words = tabs.map(tabWords).filter(Boolean);
  return { tabs, said: words.length ? words.join("; ") : "nothing changed in the cells" };
}

// Where the lines only the other side has would be on this side: before which of this side's lines (its count there).
function gaps(only, other2this, kind) {
  const out = new Map();
  if (!only.length) return out;
  const known = [...other2this.entries()].sort((x, y) => x[0] - y[0]);
  // past the last line both have: after this side's last one (worked out once; a spread of 125,000 lines throws)
  let end = 0;
  for (const k of known) if (k[1] + 1 > end) end = k[1] + 1;
  for (const x of only) {
    // the next line of the other side that is on this side too
    let lo = 0, hi = known.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (known[m][0] < x) lo = m + 1; else hi = m; }
    const at = lo < known.length ? known[lo][1] : end;
    const g = out.get(at) || out.set(at, { kind, n: 0 }).get(at);
    g.n++;
  }
  return out;
}

export function marksFor(tab, side) {
  const m = { cells: new Map(), rows: new Map(), cols: new Map(), gapRows: new Map(), gapCols: new Map() };
  if (!tab?.rows) return m;
  const newer = side === "newer";
  for (const d of tab.cells) m.cells.set(newer ? addr(d.rn, d.cn) : addr(d.ro, d.co), { was: d.was, now: d.now });
  for (const r of newer ? tab.rows.onlyN : tab.rows.onlyO) m.rows.set(r, newer ? "new" : "gone");
  for (const c of newer ? tab.cols.onlyN : tab.cols.onlyO) m.cols.set(c, newer ? "new" : "gone");
  m.gapRows = newer ? gaps(tab.rows.onlyO, tab.rows.o2n, "gone") : gaps(tab.rows.onlyN, tab.rows.n2o, "new");
  m.gapCols = newer ? gaps(tab.cols.onlyO, tab.cols.o2n, "gone") : gaps(tab.cols.onlyN, tab.cols.n2o, "new");
  return m;
}
