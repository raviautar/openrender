// OpenRender sheets: which rows and columns of two states of a workbook are the same ones, by what is in them and never by
// their number, and which of those pairs are certain. For an Excel file come back (viewer/sheet-back.js), where a figure
// on another row than the one it was meant for is the one thing that must not happen: a pair that isn't certain says so.
// (The version history's compare, viewer/sheet-compare.js, only draws, so it may guess.)
//
//   matchBooks(a, b, {inPlace?}) -> {tabs: Map sid -> match, same(sid, ra, ca, x, rb, cb, y)}      a, b: {book, sheets}, tabs by id
//     match: {rows, cols, A, B, cells: [{ro, co, rn, cn, was, now}]}      cells: those of paired lines that differ
//     rows and cols, an axis: {a2b, b2a: Int32Array (-1: no pair), nA, nB, onlyA, onlyB: [i], blankA, blankB: Set (empty lines),
//       moved, sorted, groupA, groupB: Map i -> group, groups: [{a: [i], b: [i]}]}
//       A line in a group isn't certain: any of the group's lines of a may be any of its lines of b (two rows with the
//       same words, one of them changed). A line in no group is certain: paired, taken out (onlyA) or put in (onlyB).
//     inPlace: a row that reads as one taken out elsewhere, and stands where another much like it was, is that other one,
//     typed over (so with nothing else changed what they did gives their file, row for row); else it is the one it reads as.
//   comparer(a, b, tabs, ids?) -> same: two cells hold the same: a value by what it is, a formula by the cells it reads,
//     wherever those are now, and a note and a link.
//   formulaOf(text) -> {skel, refs}: its words with every reference left out, and the references; read once.
//   spans(to) -> f(lo, hi) -> {lo, hi, n} | null: between which lines a run of lines landed, and how many of them did.

import { parseAddr, tokenize, refRange, inBook, shortNames, readKey } from "./sheet-formula.js";

const read = new Map();
export function formulaOf(text) {
  const key = readKey(text);
  let f = read.get(key);
  if (f) return f;
  const refs = [];
  let skel = "";
  for (const t of tokenize(text)) {
    if (t.type === "ws") continue;
    if (t.type !== "ref") { skel += t.type === "str" ? t.text : t.text.toUpperCase(); continue; }
    const g = refRange(t);
    refs.push({ sheet: t.sheet, sheetTo: t.sheetTo ?? null, kind: t.kind, ...g });
    skel += `\u0002${t.kind[0]}${t.parts.map((p) => `${p.ac ? "$" : ""}${p.ar ? "$" : "."}`).join("")}`;
  }
  if (read.size > 60000) read.clear();
  read.set(key, f = { skel, refs });
  return f;
}

export function gridOf(sheet) {
  const rows = [];
  let nc = 0;
  for (const [k, cell] of Object.entries(sheet?.cells || {})) {
    const p = parseAddr(k);
    if (!p || blank(cell)) continue;
    (rows[p.r] ||= new Map()).set(p.c, cell);
    if (p.c + 1 > nc) nc = p.c + 1;
  }
  return { rows, nr: rows.length, nc };
}
const has = (v) => v != null && v !== "";
// a cell with nothing to read in it (a format alone)
export const blank = (cell) => !cell || (cell.f == null && !has(cell.v) && !has(cell.note) && !has(cell.link));
const wordOf = (cell) => (blank(cell) ? "" : cell.f != null ? `f${formulaOf(cell.f).skel}` : `${typeof cell.v}:${cell.v ?? ""}`);

// The longest run of pairs in order: indexes into pairs [[a, b]], sorted by a.
function keptOrder(pairs) {
  const tails = [], prev = new Int32Array(pairs.length).fill(-1);
  pairs.forEach(([, b], i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pairs[tails[m]][1] < b) lo = m + 1; else hi = m; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}
// Lines that may be one another, gathered into groups.
function gatherer(nA, nB) {
  const up = new Map(), find = (i) => { let r = i; while (up.get(r) !== r) r = up.get(r); while (up.get(i) !== r) { const n = up.get(i); up.set(i, r); i = n; } return r; };
  const add = (i) => { if (!up.has(i)) up.set(i, i); return i; };
  return {
    join(xs, ys) { const all = [...xs, ...ys.map((y) => nA + y)]; all.forEach(add); for (let k = 1; k < all.length; k++) { const p = find(all[0]), q = find(all[k]); if (p !== q) up.set(q, p); } },
    done(axis) {
      const by = new Map();
      for (const i of up.keys()) { const r = find(i), g = by.get(r) || by.set(r, { a: [], b: [] }).get(r); (i < nA ? g.a : g.b).push(i < nA ? i : i - nA); }
      axis.groups = [...by.values()].map((g) => ({ a: g.a.sort((x, y) => x - y), b: g.b.sort((x, y) => x - y) }));
      for (const g of axis.groups) { for (const i of g.a) axis.groupA.set(i, g); for (const i of g.b) axis.groupB.set(i, g); }
    },
  };
}
const axisOf = (nA, nB) => ({ nA, nB, a2b: new Int32Array(nA).fill(-1), b2a: new Int32Array(nB).fill(-1), onlyA: [], onlyB: [], blankA: new Set(), blankB: new Set(), moved: 0, sorted: false, groupA: new Map(), groupB: new Map(), groups: [] });
const pair = (X, i, j) => { X.a2b[i] = j; X.b2a[j] = i; };
// which gap between the anchors [[a, b]] (in order on both sides) a line falls in
const gapIn = (anchors, side) => (x) => { let lo = 0, hi = anchors.length; while (lo < hi) { const m = (lo + hi) >> 1; if (anchors[m][side] < x) lo = m + 1; else hi = m; } return lo; };
const byGap = (list, gap) => { const m = new Map(); for (const i of list) { const g = gap(i); (m.get(g) || m.set(g, []).get(g)).push(i); } return m; };

// ---------- columns

// Each column by its head (its top cell, wherever the table starts) and by what is in it.
function matchCols(A, B) {
  const X = axisOf(A.nc, B.nc);
  const tally = (G) => {
    const cols = Array.from({ length: G.nc }, () => ({ head: "", all: new Map(), n: 0 }));
    G.rows.forEach((row) => { for (const [c, cell] of row) { const w = wordOf(cell), C = cols[c]; if (!w) continue; if (!C.n) C.head = w; C.n++; C.all.set(w, (C.all.get(w) || 0) + 1); } });
    return cols;
  };
  const a = tally(A), b = tally(B);
  const alike = (i, j) => { let [p, q] = [a[i], b[j]], n = 0; if (!p.n || !q.n) return 0; if (p.all.size > q.all.size) [p, q] = [q, p]; for (const [w, k] of p.all) n += Math.min(k, q.all.get(w) || 0); return (2 * n) / (p.n + q.n); };
  a.forEach((C, i) => { if (!C.n) X.blankA.add(i); }); b.forEach((C, j) => { if (!C.n) X.blankB.add(j); });
  const once = (cols) => { const m = new Map(); cols.forEach((C, i) => { if (C.head) m.set(C.head, m.has(C.head) ? -1 : i); }); return m; };
  const ha = once(a), hb = once(b), byHead = [], unsure = new Set();
  // the same head, once on each side, and most of what is under it the same
  for (const [h, i] of ha) { const j = hb.get(h); if (i < 0 || j == null || j < 0) continue; const s = alike(i, j); if (s >= 0.5 || (a[i].n < 3 && b[j].n < 3)) pair(X, i, j); else byHead.push([i, j, s]); }
  let ra = a.flatMap((C, i) => (C.n && X.a2b[i] < 0 ? [i] : [])), rb = b.flatMap((C, j) => (C.n && X.b2a[j] < 0 ? [j] : []));
  if (ra.length && rb.length && ra.length * rb.length <= 10000) {
    const S = ra.map((i) => rb.map((j) => alike(i, j)));
    const rivals = (p, q) => { let m = 0; for (let k = 0; k < rb.length; k++) if (k !== q) m = Math.max(m, S[p][k]); for (let k = 0; k < ra.length; k++) if (k !== p) m = Math.max(m, S[k][q]); return m; };
    ra.forEach((i, p) => rb.forEach((j, q) => { if (S[p][q] >= 0.5 && S[p][q] >= 1.3 * rivals(p, q)) pair(X, i, j); }));
    // less alike than that, but nothing else is near: likely, not certain
    ra.forEach((i, p) => rb.forEach((j, q) => { if (X.a2b[i] < 0 && X.b2a[j] < 0 && !byHead.some(([x, y]) => x === i || y === j) && S[p][q] >= 0.3 && S[p][q] >= 1.5 * rivals(p, q)) { pair(X, i, j); unsure.add(i); } }));
    // the same head over other figures (most of a column typed again): sure unless what was under it is somewhere else
    for (const [i, j] of byHead) if (X.a2b[i] < 0 && X.b2a[j] < 0) { pair(X, i, j); const r = rivals(ra.indexOf(i), rb.indexOf(j)); if (r >= 0.5) unsure.add(i); }
  } else for (const [i, j] of byHead) if (X.a2b[i] < 0 && X.b2a[j] < 0) pair(X, i, j);
  const inOrder = () => { const p = []; X.a2b.forEach((j, i) => { if (j >= 0) p.push([i, j]); }); const keep = keptOrder(p); return { anchors: p.filter((_, k) => keep.has(k)), moved: p.length - keep.size }; };
  // what is left, in the same gap: likely the same column when some of it is, never by its place alone
  let { anchors } = inOrder();
  ra = ra.filter((i) => X.a2b[i] < 0); rb = rb.filter((j) => X.b2a[j] < 0);
  const ga = byGap(ra, gapIn(anchors, 0)), gb = byGap(rb, gapIn(anchors, 1));
  for (const [g, xs] of ga) {
    const ys = gb.get(g) || [];
    if (xs.length === ys.length) { xs.forEach((i, k) => { const s = alike(i, ys[k]); if (s < 0.2 && a[i].head !== b[ys[k]].head) return; pair(X, i, ys[k]); if (xs.length > 1 || s < 0.3) unsure.add(i); }); continue; }
    for (const [s, i, j] of xs.flatMap((i) => ys.map((j) => [alike(i, j), i, j])).sort((p, q) => q[0] - p[0])) if (s >= 0.2 && X.a2b[i] < 0 && X.b2a[j] < 0) { pair(X, i, j); unsure.add(i); }
  }
  // empty columns between them: in order
  const fin = inOrder();
  anchors = fin.anchors; X.moved = fin.moved;
  const ea = byGap([...X.blankA], gapIn(anchors, 0)), eb = byGap([...X.blankB], gapIn(anchors, 1));
  for (const [g, xs] of ea) xs.forEach((i, k) => { const j = (eb.get(g) || [])[k]; if (j != null) pair(X, i, j); });
  const G = gatherer(A.nc, B.nc);
  for (const i of unsure) G.join([i], [X.a2b[i]]);
  G.done(X);
  X.a2b.forEach((j, i) => { if (j < 0) X.onlyA.push(i); }); X.b2a.forEach((i, j) => { if (i < 0) X.onlyB.push(j); });
  return X;
}

// ---------- rows

const mix = (k, id) => { let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return h ^ (h >>> 15); };

function matchRows(A, B, cols, inPlace) {
  const X = axisOf(A.nr, B.nr), shared = [];
  cols.a2b.forEach((j, i) => { if (j >= 0) shared.push([i, j]); });
  // each cell as a number per column: 0 empty, the same number the same words
  const K = shared.map(([ca, cb]) => {
    const ids = new Map(), info = [null];
    const line = (G, c, side) => { const out = new Int32Array(G.nr); for (let r = 0; r < G.nr; r++) { const w = wordOf(G.rows[r]?.get(c)); if (!w) continue; let id = ids.get(w); if (id == null) { id = info.length; ids.set(w, id); info.push({ f: w[0] === "f" && G.rows[r].get(c).f != null, text: w.startsWith("string:"), whole: /^number:\d+$/.test(w), n: [0, 0] }); } info[id].n[side]++; out[r] = id; } return out; };
    return { a: line(A, ca, 0), b: line(B, cb, 1), info };
  });
  const keyOf = (side, r) => { let s = ""; for (const k of K) s += `${k[side][r]},`; return s; };
  const none = "0,".repeat(K.length);
  const groups = new Map(), keys = [[], []];
  const lines = (n, side, at, empty) => { for (let r = 0; r < n; r++) { const key = keyOf(side, r); keys[at].push(key); if (key === none) { empty.push(r); continue; } (groups.get(key) || groups.set(key, [[], []]).get(key))[at].push(r); } };
  const ea = [], eb = [];
  lines(A.nr, "a", 0, ea); lines(B.nr, "b", 1, eb);
  // the same row, once on each side
  const single = [];
  for (const [xs, ys] of groups.values()) if (xs.length === 1 && ys.length === 1) single.push([xs[0], ys[0]]);
  single.sort((p, q) => p[0] - q[0]);
  for (const [i, j] of single) pair(X, i, j);
  const keep = keptOrder(single), off = single.length - keep.size;
  X.sorted = off >= 2 && off >= 0.25 * single.length;
  const anchors = X.sorted ? [] : single.filter((_, k) => keep.has(k)), gapA = gapIn(anchors, 0), gapB = gapIn(anchors, 1);
  const G = gatherer(A.nr, B.nr);
  // rows that are the same as one another: paired in order, and which is which isn't certain. (In rows still in their
  // order that is done with their neighbours, below; la and lb: those with no equal, or not as many of them there.)
  let la = [], lb = [];
  const twins = [];
  for (const [xs, ys] of groups.values()) {
    if (xs.length <= 1 && ys.length <= 1) { if (!xs.length || !ys.length) { la.push(...xs); lb.push(...ys); } continue; }
    if (xs.length && ys.length) twins.push([xs, ys]);
    if (!X.sorted) { if (xs.length !== ys.length) { la.push(...xs); lb.push(...ys); } if (xs.length) G.join(xs, ys); continue; }
    const inB = byGap(ys, gapB), left = [];
    for (const [g, list] of byGap(xs, gapA)) { const there = inB.get(g) || []; for (const i of list) { const j = there.shift(); if (j != null) pair(X, i, j); else left.push(i); } }
    const free = ys.filter((j) => X.b2a[j] < 0);
    for (const i of left) { const j = free.shift(); if (j != null) pair(X, i, j); else la.push(i); }
    lb.push(...free);
    if (xs.length) G.join(xs, ys);
  }
  la.sort((p, q) => p - q); lb.sort((p, q) => p - q);
  // a column that names its rows: words (or whole numbers in the first column), nearly every one there once
  const nA = A.nr - ea.length, nB = B.nr - eb.length;
  const names = !la.length || !lb.length ? [] : K.map((k, at) => ["a", "b"].every((side, s) => { let n = 0, one = 0, ok = 0; for (const x of k.info) if (x?.n[s]) { n += x.n[s]; if (x.n[s] === 1) one++; if (x.text || (at === 0 && x.whole)) ok += x.n[s]; } return n >= 3 && n >= 0.8 * (s ? nB : nA) && ok >= 0.9 * n && one >= 0.9 * n; }));
  let rest = null;
  if (la.length && lb.length) {
    const tells = (k, id) => { const x = K[k].info[id]; return !x || x.f ? 0 : (names[k] ? 3 : x.text ? 1 : 0.6) / Math.max(1, x.n[0], x.n[1]); };
    // how alike two rows are: the cells they share, the rarer the more it says
    const score = (i, j) => { let s = 0; for (let k = 0; k < K.length; k++) { const id = K[k].a[i]; if (id && id === K[k].b[j]) s += tells(k, id); } return s; };
    const byName = (i, j) => { let yes = false, no = false; for (let k = 0; k < K.length; k++) if (names[k]) { const p = K[k].a[i], q = K[k].b[j]; if (p && p === q) yes = true; else if (p && q) no = true; } return yes && !no ? 1 : no && !yes ? -1 : 0; };
    // a row with one cell left out, as one number: two rows that differ in one cell only have one of these the same
    const sums = (side, r) => { let p = 0, q = 0; for (let k = 0; k < K.length; k++) { const id = K[k][side][r]; p = (p + mix(k, id)) | 0; q = (q + mix(k + 101, id)) | 0; } return [p, q]; };
    const without = (side, r, [p, q], k) => { let some = false; for (let m = 0; m < K.length && !some; m++) some = m !== k && !!K[m][side][r] && !K[m].info[K[m][side][r]].f; const id = K[k][side][r]; return some ? ((p - mix(k, id)) >>> 0) * 2097152 + (((q - mix(k + 101, id)) ^ (k * 7919)) & 2097151) : null; };
    const butOne = new Map();
    const note = (list, side, at) => { for (const r of list) { const s = sums(side, r); for (let k = 0; k < K.length; k++) { const h = without(side, r, s, k); if (h != null) (butOne.get(h) || butOne.set(h, { a: [], b: [], n: [0, 0] }).get(h))[at].push(r); } } };
    note(la, "a", "a"); note(lb, "b", "b");
    for (const [h, x] of butOne) if (!x.a.length || !x.b.length) butOne.delete(h);
    if (butOne.size) for (const [n, side, s] of [[A.nr, "a", 0], [B.nr, "b", 1]]) for (let r = 0; r < n; r++) { const t = sums(side, r); for (let k = 0; k < K.length; k++) { const h = without(side, r, t, k); if (h != null) { const x = butOne.get(h); if (x) x.n[s]++; } } }
    // which could be which: rows that share something few rows have, or that differ in one cell
    const links = new Map(), one = new Set(), near = new Set(), link = (i, j) => { const m = links.get(i) || links.set(i, new Map()).get(i); if (!m.has(j)) m.set(j, score(i, j)); };
    for (let k = 0; k < K.length; k++) {
      const at = new Map();
      for (const j of lb) { const id = K[k].b[j]; if (id && !K[k].info[id].f && K[k].info[id].n[0] && Math.max(...K[k].info[id].n) <= 8) (at.get(id) || at.set(id, []).get(id)).push(j); }
      for (const i of la) for (const j of at.get(K[k].a[i]) || []) link(i, j);
    }
    for (const x of butOne.values()) {
      if (x.n[0] === 1 && x.n[1] === 1) one.add(`${x.a[0]},${x.b[0]}`);
      if (x.a.length * x.b.length <= 64) for (const i of x.a) for (const j of x.b) { link(i, j); near.add(`${i},${j}`); }
    }
    const top = () => ({ at: -1, s: 0, next: 0 }), bestA = new Map(), bestB = new Map();
    const see = (m, i, j, s) => { const t = m.get(i) || m.set(i, top()).get(i); if (s > t.s) { t.next = t.s; t.s = s; t.at = j; } else if (s > t.next) t.next = s; };
    for (const [i, m] of links) for (const [j, s] of m) { see(bestA, i, j, s); see(bestB, j, i, s); }
    // certain: each the other's best by far, and they share a name, or two cells nobody else has, or all but one cell, or most of the row
    const inGroup = new Set([...groups.values()].filter(([xs, ys]) => xs.length > 1 || (ys.length > 1 && xs.length)).flatMap(([xs, ys]) => [...xs.map((i) => `a${i}`), ...ys.map((j) => `b${j}`)]));
    // (as many rows of either side without a pair between the same two: nobody put one in there beside it)
    const size = (list, gap) => { const m = new Map(); for (const r of list) m.set(gap(r), (m.get(gap(r)) || 0) + 1); return m; }, sizeA = size(la, gapA), sizeB = size(lb, gapB);
    for (const [i, t] of bestA) {
      const j = t.at, u = bestB.get(j);
      if (j < 0 || u.at !== i || t.s < 0.5 || t.s < 2 * t.next || u.s < 2 * u.next || inGroup.has(`a${i}`) || inGroup.has(`b${j}`)) continue;
      const name = byName(i, j), here = !X.sorted && gapA(i) === gapB(j);
      let eq = 0, ne = 0, only = 0, more = 0;          // only: cells they share that no other row has; more: those beside the name
      for (let k = 0; k < K.length; k++) { const p = K[k].a[i], q = K[k].b[j]; if (!p && !q) continue; if (p === q) { eq++; const n = K[k].info[p]; if (!n.f && n.n[0] === 1 && n.n[1] === 1) only++; if (!n.f && !names[k]) more++; } else ne++; }
      // (nothing but the name, and it stands elsewhere or beside others: that one may have been taken out, and this one put in)
      if (name > 0 && !more && ne && !(here && sizeA.get(gapA(i)) === sizeB.get(gapB(j)))) continue;
      if (name > 0 || only >= 2 || (name === 0 || here) && (one.has(`${i},${j}`) || (eq >= ne && t.s >= 0.6))) pair(X, i, j);
    }
    la = la.filter((i) => X.a2b[i] < 0); lb = lb.filter((j) => X.b2a[j] < 0);
    const still = new Set(lb);
    // the rest aren't certain. In a sheet still in its order: any of those between the same two rows; anywhere: those alike
    const sure = []; X.a2b.forEach((j, i) => { if (j >= 0 && !inGroup.has(`a${i}`)) sure.push([i, j]); });
    const inOrder = keptOrder(sure), fixed = sure.filter((_, k) => inOrder.has(k));
    const inA = X.sorted ? new Map() : byGap(la, gapIn(fixed, 0)), inB = X.sorted ? new Map() : byGap(lb, gapIn(fixed, 1));
    for (const [g, xs] of inA) if (inB.has(g)) G.join(xs, inB.get(g));
    for (const i of la) for (const [j, s] of links.get(i) || []) if (still.has(j) && s >= 0.1) G.join([i], [j]);
    for (const x of butOne.values()) { const xs = x.a.filter((i) => X.a2b[i] < 0), ys = x.b.filter((j) => still.has(j)); if (xs.length && ys.length) G.join(xs, ys); }
    rest = () => {
      // the likeliest of them paired all the same: right whichever it is when nobody else touched them
      // (in rows still in their order, one that stands elsewhere only when it is much the same)
      const likely = la.flatMap((i) => [...(links.get(i) || [])].filter(([j]) => still.has(j)).map(([j, s]) => [near.has(`${i},${j}`) ? s + 1 : s, i, j])).sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2]);
      for (const [s, i, j] of likely) if (s >= (X.sorted ? 0.25 : 0.75) && X.a2b[i] < 0 && X.b2a[j] < 0) pair(X, i, j);
      if (X.sorted) return;
      // as many left between the same two rows on both sides: typed over
      const now = steady(), ga = byGap(la.filter((i) => X.a2b[i] < 0), gapIn(now, 0)), gb = byGap(lb.filter((j) => X.b2a[j] < 0), gapIn(now, 1));
      for (const [g, xs] of ga) { const ys = gb.get(g) || []; if (xs.length === ys.length) xs.forEach((i, k) => { if (K.length === 1 || xs.length === 1 || K.some((c) => c.a[i] && c.a[i] === c.b[ys[k]])) { pair(X, i, ys[k]); G.join([i], [ys[k]]); } }); }
    };
  }
  // how much of two rows is the same, 0 when it is less than a third or so
  const share = (i, j) => {
    let eq = 0, all = 0;
    for (let k = 0; k < K.length; k++) { const p = K[k].a[i], q = K[k].b[j]; if (!p && !q) continue; const w = K[k].info[p || q].f || K[k].info[q || p].f ? 0.05 : names[k] ? 2 : 1; all += w; if (p === q) eq += w; }
    return eq >= 0.3 * all && eq > 0.3 ? (0.9 * eq) / all : 0;
  };
  // rows with something in them and no pair yet
  const alone = (keys, to) => keys.flatMap((k, r) => (k !== none && to[r] < 0 ? [r] : []));
  // the pairs so far that are in the same order on both sides
  function steady() { const all = []; X.a2b.forEach((j, i) => { if (j >= 0) all.push([i, j]); }); const keep = keptOrder(all); return all.filter((_, k) => keep.has(k)); }
  // Rows still in their order: those left between two that are certain go together as they follow each other, the most
  // alike in all, so that with nothing else changed what comes out reads as the other side does, row for row.
  if (!X.sorted) {
    const together = (i, j) => { pair(X, i, j); if (keys[0][i] !== keys[1][j]) G.join([i], [j]); };
    let weighs = 2000000;
    const align = (xs, ys) => {
      let a = 0, b = 0;
      while (a < xs.length && a < ys.length && keys[0][xs[a]] === keys[1][ys[a]]) { together(xs[a], ys[a]); a++; }
      while (b < xs.length - a && b < ys.length - a && keys[0][xs[xs.length - 1 - b]] === keys[1][ys[ys.length - 1 - b]]) { together(xs[xs.length - 1 - b], ys[ys.length - 1 - b]); b++; }
      xs = xs.slice(a, xs.length - b); ys = ys.slice(a, ys.length - b);
      const n = xs.length, m = ys.length;
      if (!n || !m) return;
      if (n * m > weighs) {       // too many to weigh each against each: those that are the same, in their order
        const at = new Map(), same = [];
        for (const j of ys) (at.get(keys[1][j]) || at.set(keys[1][j], []).get(keys[1][j])).push(j);
        for (const i of xs) { const j = at.get(keys[0][i])?.shift(); if (j != null) same.push([i, j]); }
        const keep = keptOrder(same);
        same.forEach(([i, j], k) => { if (keep.has(k)) together(i, j); });
        return;
      }
      weighs -= n * m;
      const W = new Float64Array(n * m), D = new Float64Array((n + 1) * (m + 1)), at = (p, q) => p * (m + 1) + q;
      for (let p = n - 1; p >= 0; p--) for (let q = m - 1; q >= 0; q--) {
        const w = W[p * m + q] = keys[0][xs[p]] === keys[1][ys[q]] ? 1 : share(xs[p], ys[q]);
        D[at(p, q)] = Math.max(D[at(p + 1, q)], D[at(p, q + 1)], w ? w + D[at(p + 1, q + 1)] : 0);
      }
      for (let p = 0, q = 0; p < n && q < m;) {
        const w = W[p * m + q], d = D[at(p, q)];
        if (w && d === w + D[at(p + 1, q + 1)]) together(xs[p++], ys[q++]);
        else if (d === D[at(p + 1, q)]) p++; else q++;
      }
    };
    // A pair out of its order, and a row gone that stood where it stands now and is much like it: that one typed
    // over, as long as it goes with the rows around them; the pair only when it doesn't.
    const aside = [];
    let fixed = steady();
    if (inPlace) {
      const on = new Set(fixed.map(([i]) => i)), inA = gapIn(fixed, 0), inB = gapIn(fixed, 1), out = [], crossed = new Set();
      X.a2b.forEach((j, i) => { if (j < 0 || on.has(i)) return; out.push([i, j]); const p = inA(i), q = inB(j); if (Math.abs(p - q) === 1) crossed.add(Math.min(p, q)); });
      if (out.length) {
        const firm = fixed.filter((_, k) => !crossed.has(k)), gA = gapIn(firm, 0), gB = gapIn(firm, 1), free = byGap(alone(keys[0], X.a2b), gA);
        for (const [i, j] of [...out, ...[...crossed].map((k) => fixed[k])]) {
          const like = (free.get(gB(j)) || []).slice(0, 200).filter((x) => { const [xs, ys] = groups.get(keys[0][x]); return xs.length > ys.length && share(x, j) > (keys[0][i] === keys[1][j] ? 0.4 : 0); });
          if (!like.length) continue;
          X.a2b[i] = X.b2a[j] = -1; aside.push([i, j]); G.join([i, ...like], [j]);
        }
        if (aside.length) fixed = steady();
      }
    }
    const xs = byGap(alone(keys[0], X.a2b), gapIn(fixed, 0)), ys = byGap(alone(keys[1], X.b2a), gapIn(fixed, 1));
    for (const [g, list] of xs) if (ys.has(g)) align(list, ys.get(g));
    for (const [i, j] of aside) if (X.a2b[i] < 0 && X.b2a[j] < 0) pair(X, i, j);
    // one of several alike that stands elsewhere
    for (const [xs, ys] of twins) { const left = ys.filter((j) => X.b2a[j] < 0); for (const i of xs) if (X.a2b[i] < 0 && left.length) pair(X, i, left.shift()); }
  }
  rest?.();
  // Two that changed places, one of them typed over: as likely both were typed over where they stood.
  if (inPlace && !X.sorted) {
    const kept = steady(), on = new Set(kept.map(([i]) => i)), inA = gapIn(kept, 0), inB = gapIn(kept, 1), done = new Set();
    X.a2b.forEach((j, i) => {
      if (j < 0 || on.has(i)) return;
      const p = inA(i), q = inB(j), at = p < q ? q - 1 : q, [x, y] = p === q ? [] : kept[at];
      if (x == null || done.has(at) || (keys[0][i] === keys[1][j] && keys[0][x] === keys[1][y]) || !share(i, y) || !share(x, j)) return;
      done.add(at); pair(X, i, y); pair(X, x, j); G.join([i, x], [j, y]);
    });
  }
  // of rows that are the same, the first here is the first there
  for (const [xs, ys] of twins) { const of = new Set(ys), on = xs.filter((i) => of.has(X.a2b[i])); on.map((i) => X.a2b[i]).sort((p, q) => p - q).forEach((j, k) => pair(X, on[k], j)); }
  // A row that stands elsewhere word for word, while one much like it is missing where it stands now, or new where it
  // stood: that one may have been typed over to read the same, and this one taken out or changed. Not certain, then. Nor
  // is one that stands elsewhere and reads otherwise too, without a name of its own: it may be a new one.
  if (!X.sorted) {
    const kept = steady(), on = new Set(kept.map(([i]) => i)), far = [];
    X.a2b.forEach((j, i) => { if (j >= 0 && !on.has(i)) far.push([i, j]); });
    if (far.length) {
      const inA = gapIn(kept, 0), inB = gapIn(kept, 1), odd = (keys, to, other) => keys.flatMap((k, r) => (k !== none && (to[r] < 0 || other[to[r]] !== k) ? [r] : []));
      const oddA = byGap(odd(keys[0], X.a2b, keys[1]), inA), oddB = byGap(odd(keys[1], X.b2a, keys[0]), inB);
      const other = ([i, j]) => { if (keys[0][i] !== keys[1][j] && !K.some((c, k) => names[k] && c.a[i] && c.a[i] === c.b[j])) G.join([i], [j]); };
      for (const [i, j] of far) {
        other([i, j]);
        // (past one other row only: it may as well be that one that moved)
        const p = inA(i), q = inB(j);
        if (Math.abs(p - q) === 1) other(kept[Math.min(p, q)]);
        for (const x of (oddA.get(inB(j)) || []).slice(0, 200)) if (x !== i && share(x, j)) G.join([i, x], [j]);
        for (const y of (oddB.get(inA(i)) || []).slice(0, 200)) if (y !== j && share(i, y)) G.join([i], [j, y]);
      }
    }
  }
  X.onlyA = la = alone(keys[0], X.a2b); X.onlyB = lb = alone(keys[1], X.b2a);
  G.done(X);
  const all = [];
  X.a2b.forEach((j, i) => { if (j >= 0) all.push([i, j]); });
  const kept = keptOrder(all), moved = all.length - kept.size;
  X.sorted ||= moved >= 2 && moved >= 0.25 * all.length;
  X.moved = X.sorted ? 0 : moved;
  // empty rows: in order between the rows around them
  const round = all.filter((_, k) => kept.has(k)), pa = byGap(ea, gapIn(round, 0)), pb = byGap(eb, gapIn(round, 1));
  for (const [g, xs] of pa) xs.forEach((i, k) => { const j = (pb.get(g) || [])[k]; if (j != null) pair(X, i, j); });
  // (one with something only in a column the other side hasn't isn't an empty row)
  const nothing = (G) => (r) => !G.rows[r]?.size;
  X.blankA = new Set(ea.filter(nothing(A))); X.blankB = new Set(eb.filter(nothing(B)));
  X.onlyA = [...la, ...ea.filter((i) => X.a2b[i] < 0)].sort((p, q) => p - q);
  X.onlyB = [...lb, ...eb.filter((j) => X.b2a[j] < 0)].sort((p, q) => p - q);
  return X;
}

// ---------- formulas, by the cells they read

// to[i]: where line i landed, -1 nowhere. Asked for a run of lines: the first and last place they landed, and how many did.
export function spans(to) {
  const n = to.length, count = new Int32Array(n + 1), next = new Int32Array(n + 1).fill(n), prev = new Int32Array(n + 1).fill(-1);
  let last = -1, rising = true;
  for (let i = 0; i < n; i++) { count[i + 1] = count[i] + (to[i] >= 0 ? 1 : 0); if (to[i] >= 0) { if (last >= 0 && to[i] < to[last]) rising = false; last = i; } prev[i] = last; }
  for (let i = n - 1; i >= 0; i--) next[i] = to[i] >= 0 ? i : next[i + 1];
  let lows = null, highs = null;
  const table = (f, none) => { const t = [Int32Array.from(to, (v) => (v < 0 ? none : v))]; for (let w = 1; 2 * w <= n; w *= 2) { const p = t.at(-1), q = new Int32Array(n - 2 * w + 1); for (let i = 0; i < q.length; i++) q[i] = f(p[i], p[i + w]); t.push(q); } return t; };
  const f = (lo, hi) => {
    lo = Math.max(0, lo); hi = Math.min(n - 1, hi);
    const k = hi < lo ? 0 : count[hi + 1] - count[lo];
    if (!k) return null;
    if (rising) return { lo: to[next[lo]], hi: to[prev[hi]], n: k };
    lows ||= table(Math.min, 0x7fffffff); highs ||= table(Math.max, -1);
    const e = 31 - Math.clz32(hi - lo + 1), w = 1 << e;
    return { lo: Math.min(lows[e][lo], lows[e][hi - w + 1]), hi: Math.max(highs[e][lo], highs[e][hi - w + 1]), n: k };
  };
  f.count = (lo, hi) => { lo = Math.max(0, lo); hi = Math.min(n - 1, hi); return hi < lo ? 0 : count[hi + 1] - count[lo]; };
  return f;
}

// The lines a1 to a2 of one side and b1 to b2 of the other are the same ones: every line both sides have is in both or in
// neither. One put in between counts itself (Excel and the sheet widen the range), one put in at an end doesn't.
function sameLines(X, a1, a2, b1, b2) {
  if (X.straight) return a1 === b1 && a2 === b2;
  if (a1 === a2 && b1 === b2) return a1 < X.nA && b1 < X.nB ? X.b2a[b1] === a1 : a1 >= X.nA && b1 >= X.nB && (a1 === b1 || a1 - X.nA === b1 - X.nB);
  if (a2 >= X.nA !== b2 >= X.nB) return false;
  if (a1 >= X.nA || b1 >= X.nB) return a1 >= X.nA && b1 >= X.nB && (a1 === b1 || a1 - X.nA === b1 - X.nB);
  const put = (j) => j < X.nB && X.b2a[j] < 0 && !X.blankB.has(j);
  if (put(b1) || put(b2)) return false;
  X.toA ||= spans(X.b2a); X.toB ||= spans(X.a2b);
  const g = X.toA(b1, b2), n = X.toB.count(a1, a2);
  return g ? g.lo >= a1 && g.hi <= a2 && g.n === n : !n;
}
const offsets = (f, r, c) => f.refs.map((x) => `${x.kind[0] === "c" && x.kind !== "cell" ? "" : `${x.r1 - r}:${x.r2 - r}`}/${x.kind === "rows" ? "" : `${x.c1 - c}:${x.c2 - c}`}`).join(";");

const like = (x, y) => (x ?? null) === (y ?? null) || JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
// same(sid, ra, ca, x, rb, cb, y): a cell x of a at ra, ca and one y of b at rb, cb hold the same, with the lines paired as
// tabs says (Map sid -> {rows, cols}). ids: a's id of a tab -> b's, where they differ.
export function comparer(a, b, tabs, ids = new Map()) {
  const names = (m, to = (x) => x) => new Map(m.book.sheets.map((s) => [s.name.toLowerCase(), to(s.id)])), na = names(a, (id) => ids.get(id) ?? id), nb = names(b);
  const sidOf = (map, name, here) => (name == null ? here : map.get(name.toLowerCase()) ?? `?${name.toLowerCase()}`);
  // (each read with the names of its own book)
  const inA = shortNames(a.book), inB = shortNames(b.book);
  function sameFormula(sid, ra, ca, x, rb, cb, y) {
    const p = inBook(inA, () => formulaOf(x)), q = inBook(inB, () => formulaOf(y));
    if (p.skel !== q.skel) return false;
    const M = tabs.get(sid);
    const all = p.refs.every((u, k) => {
      const v = q.refs[k], s = sidOf(na, u.sheet, sid);
      if (s !== sidOf(nb, v.sheet, sid)) return false;
      if (u.sheetTo != null && sidOf(na, u.sheetTo, sid) !== sidOf(nb, v.sheetTo, sid)) return false;
      const T = u.sheetTo == null ? tabs.get(s) : null;
      if (!T) return u.r1 === v.r1 && u.r2 === v.r2 && u.c1 === v.c1 && u.c2 === v.c2;
      return (u.kind === "cols" || sameLines(T.rows, u.r1, u.r2, v.r1, v.r2)) && (u.kind === "rows" || sameLines(T.cols, u.c1, u.c2, v.c1, v.c2));
    });
    // in rows sorted, or moved, a running total still reads the row over it, which is another row now
    return all || (!!M && (M.rows.sorted || M.rows.moved > 0) && offsets(p, ra, ca) === offsets(q, rb, cb));
  }
  return (sid, ra, ca, x, rb, cb, y) => {
    if (blank(x) || blank(y)) return blank(x) && blank(y);
    if (!like(x.note, y.note) || !like(x.link, y.link) || (x.f != null) !== (y.f != null)) return false;
    return x.f != null ? sameFormula(sid, ra, ca, x.f, rb, cb, y.f) : (has(x.v) ? x.v : null) === (has(y.v) ? y.v : null);
  };
}

// The names of these books that a range may end in (A1:End), for what reads the formulas of all of them.
export const namesOf = (...books) => ({ names: Object.assign({}, ...books.map((m) => shortNames(m?.book).names)) });

export function matchBooks(a, b, opts = {}) { return inBook(namesOf(a, b), () => match(a, b, opts)); }
function match(a, b, { inPlace = false }) {
  const tabs = new Map();
  for (const s of b.book.sheets) {
    if (!a.sheets[s.id] || !b.sheets[s.id]) continue;
    const A = gridOf(a.sheets[s.id]), B = gridOf(b.sheets[s.id]), cols = matchCols(A, B), rows = matchRows(A, B, cols, inPlace);
    for (const X of [rows, cols]) X.straight = X.nA === X.nB && X.b2a.every((i, j) => i === j || (i < 0 && X.a2b[j] < 0));
    tabs.set(s.id, { A, B, rows, cols, cells: [] });
  }
  const same = comparer(a, b, tabs);
  for (const [sid, M] of tabs) M.rows.a2b.forEach((rn, ro) => {
    if (rn < 0) return;
    const p = M.A.rows[ro], q = M.B.rows[rn];
    if (!p && !q) return;
    for (const co of new Set([...(p?.keys() || []), ...[...(q?.keys() || [])].map((c) => M.cols.b2a[c])])) {
      const cn = co >= 0 ? M.cols.a2b[co] : -1;
      if (cn < 0) continue;
      const x = p?.get(co), y = q?.get(cn);
      if (!same(sid, ro, co, x, rn, cn, y)) M.cells.push({ ro, co, rn, cn, was: x || null, now: y || null });
    }
  });
  return { tabs, same, a, b };
}
