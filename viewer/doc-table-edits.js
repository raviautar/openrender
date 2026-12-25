// OpenRender docs: a suggestion on a table changes one cell's words, or puts a row or a column in or takes one out,
// not the whole table: several on one table (an agent's three edits, a Word file's tracked changes) stand side by side,
// and each is kept or left on its own. No DOM. (doc-edits.js calls these.)
//
//   cell words  {kind: "text", quote, text, before, after, art: {type: "table", row, col}, blockText: the row's words}
//   a row       {kind: "row", del: true, quote: its words, art: {type: "table", row}}, or
//               {kind: "row", rows: [[cell runs]], after: the row they come after (an anchor like the one above) | null,
//               heads: the columns' names, table}
//   a column    {kind: "col", del: true, col, quote: its name, table}, or
//               {kind: "col", cols: [{head: runs, cells: [[row name, runs]]}], after: {col, quote} | null, table}
//   a row for another {kind: "group", parts: [the row out, the row in]}: one card, neither goes without the other
// table: {hint, blockText: the header's words, under}, to find the table again.
// was: how its place read when it was made (stamp). It has a place only while that is beyond doubt; else it waits.
import { plainRuns, serializeDoc, readText, hashText, ATOM } from "./doc-md.js";
import { lcs, alike } from "./doc-merge.js";
import { anchorTable, anchorCell, rowWords, cellText, headingOver } from "./doc-art-edits.js";

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 200);
const width = (b) => Math.max(0, ...(b.rows || []).map((r) => r.length));
const same = (x, y) => JSON.stringify(x || []) === JSON.stringify(y || []);
const head = (b, c) => (b.header === false ? "" : norm(cellText(b, 0, c)));
export const ofTable = (p) => p?.kind === "row" || p?.kind === "col" || (p?.kind === "text" && p.art?.type === "table") || (p?.kind === "group" && !!p.parts?.length && p.parts.every(ofTable));

// Pairs from lcs, with what is left between two pairs paired in order (a column renamed).
function fill(pairs, la, lb) {
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [la, lb]]) {
    for (let k = 0; k < Math.min(pi - i, pj - j); k++) out.push([i + k, j + k]);
    if (pi < la) out.push([pi, pj]);
    i = pi + 1; j = pj + 1;
  }
  return out;
}
const PAIR_ROWS = 40000;
// The same for rows, but the rows between two pairs go with the one they read most like (a row taken out above a changed
// one doesn't push it onto its neighbour), and not at all where no cell is the same: like(a, b) is 0 then.
function fillRows(pairs, la, lb, like) {
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [la, lb]]) {
    const P = pi - i, Q = pj - j;
    if (P * Q > PAIR_ROWS) { for (let k = 0; k < Math.min(P, Q); k++) if (like(i + k, j + k)) out.push([i + k, j + k]); } else if (P && Q) {
      const w = Array.from({ length: P }, (_, x) => Array.from({ length: Q }, (_, y) => like(i + x, j + y))), dp = Array.from({ length: P + 1 }, () => new Float64Array(Q + 1));
      for (let x = P - 1; x >= 0; x--) for (let y = Q - 1; y >= 0; y--) dp[x][y] = Math.max(w[x][y] ? w[x][y] + dp[x + 1][y + 1] : 0, dp[x + 1][y], dp[x][y + 1]);
      for (let x = 0, y = 0; x < P && y < Q;) {
        if (w[x][y] && Math.abs(dp[x][y] - w[x][y] - dp[x + 1][y + 1]) < 1e-9) out.push([i + x++, j + y++]);
        else if (dp[x + 1][y] >= dp[x][y + 1]) x++; else y++;
      }
    }
    if (pi < la) out.push([pi, pj]);
    i = pi + 1; j = pj + 1;
  }
  return out;
}

// Where two words differ, as whole words: [start, length of the same end]. A figure is one word with its sign, points,
// commas, currency and percent sign: 4,200 to 4,250, not 200 to 250.
const FIGURE = /(?:(?<![\p{L}\p{N}])[-−+])?[€$£¥]?[-−+]?[\p{L}_]*\p{N}[\p{L}\p{N}_]*(?:[.,:'’]\p{N}[\p{L}\p{N}_]*)*[%‰°€$£¥]*/gu;
const figures = (t) => (/\p{N}/u.test(t) ? [...t.matchAll(FIGURE)].map((m) => [m.index, m.index + m[0].length]) : []);
export function trimChange(a, b, isWordCh = (ch) => /[\p{L}\p{N}_]/u.test(ch || "")) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  if (pre < a.length || pre < b.length) while (pre > 0 && isWordCh(a[pre - 1]) && (isWordCh(a[pre]) || isWordCh(b[pre]))) pre--;
  if (a.length - suf > pre || b.length - suf > pre) while (suf > 0 && isWordCh(a[a.length - suf]) && (isWordCh(a[a.length - suf - 1]) || isWordCh(b[b.length - suf - 1]))) suf--;
  const F = [[a, figures(a)], [b, figures(b)]];
  for (let more = a !== b; more;) {
    more = false;
    for (const [t, list] of F) for (const [x, y] of list) {
      if (x < pre && pre < y) { pre = x; more = true; }
      if (x < t.length - suf && t.length - suf < y) { suf = t.length - y; more = true; }
    }
  }
  return [pre, suf];
}

// Table o (at oi in blocks) becoming table n: what changed in it, each part a suggestion of its own. Null when it is one
// change, taken out and put in whole: the two can't be told apart cell by cell (cellsApart), it would be more than `most`
// cards, or the parts, taken one after another in more orders than one, don't come out as table n to the last cell and its
// look (a new row's figure in a new column is in neither).
// splice: spliceRuns of doc-edits.js.
export function tableParts(blocks, oi, o, n, splice, most = 30) {
  const parts = cellsApart(blocks, oi, o, n);
  if (!parts || parts.length > most) return null;
  // (as the server keeps them, and in the order Accept all takes them: viewer/doc-side.js decideAllNow)
  const shape = (s) => (s.kind === "text" ? s : s.kind === "group" ? { ...s, parts: s.parts.map(shape) } : shapeTablePart(s, (v, max) => String(v ?? "").slice(0, max))), kept = parts.map(shape);
  const rank = (s) => (s.kind !== "text" ? 2 : !s.quote ? 0 : s.text ? 1 : 2), want = asText(n);
  const orders = [[...kept].sort((x, y) => rank(x) - rank(y)), [...kept].reverse(), kept, [...kept.filter((_, k) => k % 2), ...kept.filter((_, k) => !(k % 2))]];
  for (const order of orders.slice(0, parts.length < 2 || parts.length > 60 ? 1 : 4)) {
    const now = blocks.map((b) => (b.type === "table" ? { ...b, ...(b.aligns ? { aligns: [...b.aligns] } : {}) } : b)), list = structuredClone(order), cache = new Map();
    try { while (list.length) acceptTable(now, list.shift(), splice, (m) => new Error(m), list, cache); } catch { return null; }
    if (asText(now[oi]) !== want || now.some((b, k) => k !== oi && b.rows !== blocks[k].rows)) return null;
  }
  return parts;
}
const asText = (b) => serializeDoc([{ ...b, raw: null }]);

// What changed from table o to table n, cell by cell, row by row, column by column. Null when that can't be told (the
// header, the borders or the width changed, a cell's look without its words, a date or a footnote in a changed cell, no
// column in common).
export function cellsApart(blocks, oi, o, n) {
  if (o?.type !== "table" || n?.type !== "table") return null;
  if ((o.header !== false) !== (n.header !== false) || (o.borders || "") !== (n.borders || "") || (o.width || "") !== (n.width || "") || !!o.total !== !!n.total) return null;
  const wo = width(o), wn = width(n);
  const ho = Array.from({ length: wo }, (_, c) => head(o, c)), hn = Array.from({ length: wn }, (_, c) => head(n, c)), names = [ho, hn].every((l) => l.every((v) => once(l, v) >= 0));
  // (a column in or out where names don't tell the columns apart: each is the one it has the most cells in common with. By
  // place, every figure to the right of it would be a change of its own, and some of those without the others nonsense.)
  const cols = wo === wn || names ? fill(o.header === false ? [] : lcs(ho, hn), wo, wn) : fillRows([], wo, wn, (a, b) => o.rows.reduce((k, _, r) => { const x = cellText(o, r, a); return k + (x.trim() && r < n.rows.length && x === cellText(n, r, b) ? 1 : 0); }, 0));
  if (!cols.length || (wo !== wn && !names && cols.length < Math.min(wo, wn))) return null;
  if (cols.some(([a, b]) => (o.aligns?.[a] || "") !== (n.aligns?.[b] || ""))) return null;
  const key = (b, r, side) => cols.map((p) => norm(cellText(b, r, p[side]))).join("\u0001");
  const h = o.header === false ? 0 : 1;
  const ro = o.rows.length, rn = n.rows.length;
  // (a long table's same rows first, which is quick; of two rows that read the same, a short one's go to the likelier)
  const long = (ro - h) * (rn - h) > PAIR_ROWS, body = long ? lcs(Array.from({ length: ro - h }, (_, r) => key(o, r + h, 0)), Array.from({ length: rn - h }, (_, r) => key(n, r + h, 1))) : [];
  const words = (b, side) => b.rows.slice(h).map((_, r) => cols.map((p) => cellText(b, r + h, p[side]))), wO = words(o, 0), wN = words(n, 1);
  // (a row with nothing left of its own is another row: that one out, this one in. Its name counts for most.)
  const like = (a, b) => {
    let k = 0, all = true;
    cols.forEach(([ca], i) => { const x = wO[a][i]; if (x !== wN[b][i]) all = false; else k += !x.trim() ? 0.01 : ca === 0 ? 3 : 1; });
    // (two rows as like: the one whose name begins the same)
    const x = wO[a][0], y = wN[b][0];
    let i = 0;
    while (i < x.length && x[i] === y[i]) i++;
    return all ? k + cols.length : k ? k + (i / Math.max(x.length, y.length, 1)) / 2 : cols.length > 1 ? 0 : 0.01;
  };
  const rows = [...(h && ro && rn ? [[0, 0]] : []), ...fillRows(body, ro - h, rn - h, like).map(([a, b]) => [a + h, b + h])];
  const cache = new Map(), heads = Array.from({ length: wo }, (_, c) => head(o, c));
  const out = [], add = (s, at) => { const x = stamp(blocks, oi, s, at, cache); out.push(x); return x; };
  // Cells whose words changed.
  for (const [a, b] of rows) for (const [ca, cb] of cols) {
    const x = cellText(o, a, ca), y = cellText(n, b, cb);
    if (x === y) { if (!same(o.rows[a]?.[ca], n.rows[b]?.[cb])) return null; continue; }
    if (x.includes(ATOM) || y.includes(ATOM)) return null;
    const [pre, suf] = trimChange(x, y);
    add({ kind: "text", text: y.slice(pre, y.length - suf) }, { cell: [a, ca], start: pre, end: x.length - suf });
  }
  // Rows taken out, and rows put in (those put in together, one suggestion). Both between the same two rows: the new ones
  // are for the old ones, one suggestion.
  for (const [k, [a, b]] of [[-1, -1], ...rows].entries()) {
    const [a1, b1] = rows[k] || [ro, rn], from = out.length;
    for (let r = a + 1; r < a1; r++) add({ kind: "row", del: true }, { row: r });
    if (b + 1 < b1) add({ kind: "row", heads, rows: Array.from({ length: b1 - b - 1 }, (_, x) => Array.from({ length: wo }, (_, c) => { const p = cols.find((q) => q[0] === c); return p ? n.rows[b + 1 + x][p[1]] || [] : []; })) }, { afterRow: a1 - 1 });
    const pair = out.length - from > 1 && b + 1 < b1 ? out.splice(from) : null;
    if (pair?.length > 20) return null;
    if (pair) out.push({ kind: "group", hint: oi, parts: pair });
  }
  // Columns taken out, and columns put in.
  const colO = new Set(cols.map((p) => p[0])), colN = new Map(cols.map((p) => [p[1], p[0]])), rowO = new Map(rows);
  for (let c = 0; c < wo; c++) if (!colO.has(c)) add({ kind: "col", del: true }, { col: c });
  for (let c = 0; c < wn; c++) {
    if (colN.has(c)) continue;
    const start = c;
    while (c + 1 < wn && !colN.has(c + 1)) c++;
    let prev = -1;
    for (let k = start - 1; k >= 0; k--) if (colN.has(k)) { prev = colN.get(k); break; }
    const list = [];
    for (let k = start; k <= c; k++) list.push({ head: n.header === false ? [] : n.rows[0]?.[k] || [], ...(n.aligns?.[k] ? { align: n.aligns[k] } : {}), cells: Array.from({ length: ro - h }, (_, r) => [rowName(o, r + h), (rowO.has(r + h) && n.rows[rowO.get(r + h)]?.[k]) || []]) });
    add({ kind: "col", cols: list }, { afterCol: prev });
  }
  return out.length ? out : null;
}
const rowName = (b, r) => norm(cellText(b, r, 0));
const tableSaid = (blocks, bi) => ({ hint: bi, blockText: rowWords(blocks[bi], 0).slice(0, 200), under: headingOver(blocks, bi) });

// ---------- where one is now
//
// Beyond doubt or nowhere: a figure put into another row or month reads as well as the right one, so nobody would see it.
// Its row is the one row with its name, as it was the only one then; rows without a name, or of one name, only while all
// of them read as they did. Its column is the one with its name, else the one of its number while the header is as it was.
// Its table is the one that has both; of several (the same table for each year) the one under its heading.
// A cell, a row or a column that reads other than then is marked moved: accepted only when the person who saw what is
// there now says so (overWords in doc-edits.js), and then there and nowhere else.
// loose: a row or a column put in whose neighbour is gone: at about its place.

// A table's words once for all the suggestions of a batch (cache: a Map, for as long as the table isn't changed).
function look(b, cache) {
  let d = cache?.get(b);
  if (d) return d;
  const w = width(b), h = b.header === false ? 0 : 1, names = new Map();
  const rows = b.rows.map((r) => Array.from({ length: w }, (_, c) => readText(r[c] || []).replace(/\s+/g, " ").trim()));
  const list = rows.slice(h).map((r) => norm(r[0])), heads = Array.from({ length: w }, (_, c) => (h ? norm(rows[0]?.[c]) : ""));
  list.forEach((n, i) => { if (!names.has(n)) names.set(n, []); names.get(n).push(i + h); });
  d = { b, w, h, rows, names, list, heads, headsKey: hashText(JSON.stringify([h, heads])), kin: new Map() };
  cache?.set(b, d);
  return d;
}
const keyOf = (v) => hashText(JSON.stringify(v));
const kinOf = (d, name) => { if (!d.kin.has(name)) d.kin.set(name, keyOf((d.names.get(name) || []).map((r) => d.rows[r]))); return d.kin.get(name); };
const tableKey = (d) => (d.key ||= keyOf(d.rows));
const once = (list, v) => { const i = list.indexOf(v); return v && i >= 0 && list.lastIndexOf(v) === i ? i : -1; };

function rowWas(d, r) {
  if (r < d.h) return { header: true };
  const name = d.list[r - d.h], l = d.names.get(name);
  if (name && l.length === 1) return { name };
  // (two that read the same to the last cell: he may have moved either)
  const twin = l.some((x) => x !== r && same(d.rows[x], d.rows[r]));
  return { name, nth: l.indexOf(r), kin: kinOf(d, name), ...(twin ? { twin: tableKey(d) } : {}) };
}
function rowNow(d, w) {
  if (!w) return -1;
  if (w.header) return d.h ? 0 : -1;
  const l = d.names.get(w.name) || [];
  if (w.kin == null) return l.length === 1 ? l[0] : -1;
  return kinOf(d, w.name) === w.kin && (!w.twin || tableKey(d) === w.twin) ? l[w.nth] ?? -1 : -1;
}
const colWas = (d, c) => ({ col: c, heads: d.headsKey, ...(once(d.heads, d.heads[c]) >= 0 ? { name: d.heads[c] } : {}) });
const colNow = (d, w) => { if (!w) return -1; const c = w.name ? once(d.heads, w.name) : -1; return c >= 0 ? c : d.headsKey === w.heads && w.col < d.w ? w.col : -1; };
// Where each of one list is in another: by place when they are the same, else by a name that stands once in both. Null
// when one that is needed has no such place.
function match(was, now, needed) {
  if (same(was, now)) return was.map((_, i) => i);
  const to = was.map((v) => (once(was, v) >= 0 ? once(now, v) : -1));
  return to.some((t, i) => t < 0 && needed(i)) ? null : to;
}
const filled = (runs) => !!plainRuns(runs || []).trim();
// Of the rows, or the columns, that a new one's figures stand in: those whose name another has too (or that have none), as
// they read; "" when there are none. He may have moved one of them, and the list of names doesn't show it.
const kinRows = (d, need) => { const l = [...new Set(d.list.filter((v, k) => need(k) && d.names.get(v).length > 1))]; return l.length ? keyOf(l.map((v) => kinOf(d, v))) : ""; };
const kinCols = (d, need) => { const l = d.heads.flatMap((v, c) => (need(c) && d.heads.some((x, k) => k !== c && x === v) ? [c] : [])); return l.length ? keyOf(l.map((c) => d.rows.slice(d.h, d.h + 2).map((r) => r[c]))) : ""; };
const rowNeeds = (s) => (c) => s.rows.some((r) => filled(r[c])), colNeeds = (s) => (k) => s.cols.some((one) => filled(one.cells[k]?.[1]));
const rowKey = (d, r) => keyOf(d.rows[r]), colKey = (d, c) => keyOf(d.rows.map((r) => r[c]));

// Its place in one table, by its row and column alone: {cell} | {row} | {afterRow} | {col} | {afterCol}, or null.
function spot(d, s, w) {
  if (s.kind === "text") {
    const r = rowNow(d, w.row), c = colNow(d, w.col);
    // (its name is what it changes: then at least half of the row's other cells say it is that row)
    const now = (x) => { const k = x.name ? once(d.heads, x.name) : d.headsKey === w.col.heads ? x.col : -1; return k >= 0 && d.rows[r][k].slice(0, 60) === x.words; };
    return r < 0 || c < 0 || (w.rest?.length && w.rest.filter(now).length * 2 < w.rest.length) ? null : { cell: [r, c] };
  }
  if (s.kind === "row") {
    if (s.del) { const row = rowNow(d, w.row); return row < 0 ? null : { row }; }
    if (s.heads?.length && !match(s.heads, d.heads, rowNeeds(s))) return null;
    if (w.kin && same(s.heads, d.heads) && kinCols(d, rowNeeds(s)) !== w.kin) return null;
    if (!s.heads?.length && !s.rows.every((r) => r.length <= d.w)) return null;
    const r = w.after ? rowNow(d, w.after) : -1;
    return r >= 0 || !w.after ? { afterRow: r } : { afterRow: Math.min(s.after?.art?.row ?? 0, d.rows.length - 1), loose: true };
  }
  if (s.del) { const col = colNow(d, w.col); return col < 0 ? null : { col }; }
  const names = s.cols[0].cells.map((x) => x[0]);
  if (!match(names, d.list, colNeeds(s)) || (w.kin && same(names, d.list) && kinRows(d, colNeeds(s)) !== w.kin)) return null;
  const c = w.after ? colNow(d, w.after) : -1;
  return c >= 0 || !w.after ? { afterCol: c } : { afterCol: d.w - 1, loose: true };
}
const tablesOf = (blocks, cache) => { let l = cache?.get("tables"); if (!l) { l = blocks.flatMap((b, i) => (b.type === "table" ? [i] : [])); cache?.set("tables", l); } return l; };

// The suggestion s at a place of table bi as it is now, with what finds it again.
function stamp(blocks, bi, s, at, cache) {
  const b = blocks[bi], d = look(b, cache), said = tableSaid(blocks, bi);
  let x, w;
  if (s.kind === "text") {
    const [r, c] = at.cell;
    x = { kind: "text", ...anchorCell(blocks, bi, r, c, at.start, at.end), text: s.text, ...(d.h && r > 0 ? { head: cellText(b, 0, c).slice(0, 200) } : {}) };
    w = { cell: cellText(b, r, c).slice(0, 20000), from: at.start, row: rowWas(d, r), col: colWas(d, c), ...(c === 0 && r >= d.h ? { rest: d.rows[r].flatMap((t, k) => (k && t ? [{ col: k, name: once(d.heads, d.heads[k]) >= 0 ? d.heads[k] : "", words: t.slice(0, 60) }] : [])).slice(0, 30) } : {}) };
  } else if (s.kind === "row" && s.del) { x = { kind: "row", del: true, ...anchorTable(blocks, bi, at.row), table: said }; w = { row: rowWas(d, at.row), key: rowKey(d, at.row) }; }
  else if (s.kind === "row") { x = { kind: "row", rows: s.rows, after: at.afterRow >= 0 ? anchorTable(blocks, bi, at.afterRow) : null, heads: d.heads, table: said, hint: bi }; w = { after: at.afterRow >= 0 ? rowWas(d, at.afterRow) : null, kin: kinCols(d, rowNeeds(x)) }; }
  else if (s.del) { x = { kind: "col", del: true, col: at.col, quote: cellText(b, 0, at.col).slice(0, 200), table: said, hint: bi }; w = { col: colWas(d, at.col), key: colKey(d, at.col) }; }
  else { x = { kind: "col", cols: s.cols, after: at.afterCol >= 0 ? { col: at.afterCol, quote: cellText(b, 0, at.afterCol).slice(0, 200) } : null, table: said, hint: bi }; w = { after: at.afterCol >= 0 ? colWas(d, at.afterCol) : null, kin: kinRows(d, colNeeds(x)) }; }
  // Whether another table had such a place too, and one under the same heading.
  const l = tablesOf(blocks, cache), rivals = l.filter((i) => i !== bi && spot(look(blocks[i], cache), x, w));
  return { ...x, was: { ...w, table: { n: l.length, nth: l.indexOf(bi), ...(rivals.length ? { rivals: rivals.some((i) => headingOver(blocks, i) === said.under) ? 2 : 1, key: tableKey(d) } : {}) } } };
}
// One made without that (sent by another program, or kept from before): where its row still reads word for word as it did.
function stamped(blocks, s, cache) {
  const words = s.kind === "text" || (s.kind === "row" && s.del) ? s.blockText : s.kind === "row" ? s.after?.blockText : null, art = (s.kind === "row" && !s.del ? s.after : s)?.art, under = s.under ?? s.after?.under ?? s.table?.under;
  if (words != null) {
    let l = tablesOf(blocks, cache).flatMap((bi) => blocks[bi].rows.flatMap((_, r) => (rowWords(blocks[bi], r).slice(0, 200) === words ? [[bi, r]] : [])));
    if (l.length > 1) l = l.filter(([bi]) => headingOver(blocks, bi) === under);
    if (l.length > 1) l = l.filter(([, r]) => r === art?.row);
    if (l.length !== 1) return null;
    const [bi, r] = l[0];
    if (s.kind === "row") return stamp(blocks, bi, s, s.del ? { row: r } : { afterRow: r }, cache);
    const b = s.before || "", k = cellText(blocks[bi], r, art.col).indexOf(b + (s.quote || "") + (s.after || ""));
    return k < 0 || art.col >= width(blocks[bi]) ? null : stamp(blocks, bi, s, { cell: [r, art.col], start: k + b.length, end: k + b.length + (s.quote || "").length }, cache);
  }
  const bi = tableAt(blocks, s.table);
  if (bi < 0) return null;
  if (s.kind === "row") return stamp(blocks, bi, s, { afterRow: -1 }, cache);
  const c = s.del ? colAt(blocks[bi], s.quote, s.col) : s.after ? colAt(blocks[bi], s.after.quote, s.after.col) : -1;
  return s.del && c < 0 ? null : stamp(blocks, bi, s, s.del ? { col: c } : { afterCol: c }, cache);
}
export const withPlace = (blocks, s) => (!ofTable(s) || s.was || s.kind === "group" ? s : stamped(blocks, s) || s);

// The table with the same header, of two the one under the same heading, then the nearest.
function tableAt(blocks, t) {
  let best = null;
  blocks.forEach((b, bi) => {
    if (b.type !== "table") return;
    const w = rowWords(b, 0), like = w === t?.blockText ? 1 : alike(w, t?.blockText || "");
    const near = Number.isInteger(t?.hint) ? 1 / (1 + Math.abs(bi - t.hint)) : 0;
    const sameUnder = t?.under != null && headingOver(blocks, bi) === t.under;
    if (like < 0.5 && !(sameUnder && near >= 0.25)) return;
    const score = 3 * like + (sameUnder ? 1 : 0) + near;
    if (!best || score > best.score) best = { bi, score };
  });
  return best ? best.bi : -1;
}
// A column by its name (a header), else where it was.
function colAt(b, quote, col) {
  const w = width(b);
  if (b.header !== false && quote != null) {
    const want = norm(quote), hits = [];
    for (let c = 0; c < w; c++) if (head(b, c) === want) hits.push(c);
    if (hits.length) return hits.sort((x, y) => Math.abs(x - col) - Math.abs(y - col))[0];
    if (want) return -1;
  }
  return Number.isInteger(col) && col < w ? col : -1;
}

// Where a table's suggestion shows: words {bi, cell, start, end}; a row {bi, row} or {bi, afterRow} (-1: before the
// first); a column {bi, col} or {bi, afterCol}; with moved or loose as above. Null when that can't be told.
export function tablePlace(blocks, s, cache = new Map()) {
  if (s.kind === "group") { const l = s.parts.map((p) => tablePlace(blocks, p, cache)); return l.every(Boolean) ? l.find((x) => x.moved) || l[0] : null; }
  if (!s.was) { s = stamped(blocks, s, cache); if (!s) return null; }
  const w = s.was, t = w.table || {}, l = tablesOf(blocks, cache), under = s.under ?? s.table?.under;
  const found = l.flatMap((bi) => { const at = spot(look(blocks[bi], cache), s, w); return at ? [{ bi, ...at }] : []; }), here = found.filter((x) => headingOver(blocks, x.bi) === under);
  let at = null;
  if (!t.rivals && found.length === 1) at = l.length === t.n || here.length ? found[0] : null;
  else if (here.length === 1 && t.rivals !== 2) at = here[0];
  else if (t.key && l.length === t.n && tableKey(look(blocks[l[t.nth]], cache)) === t.key) at = here.find((x) => x.bi === l[t.nth]) || null;
  if (!at) return null;
  const d = look(blocks[at.bi], cache);
  if (s.kind === "text") {
    const now = cellText(d.b, ...at.cell), q = s.quote || "";
    return now.slice(0, 20000) === w.cell ? { ...at, start: w.from, end: w.from + q.length } : { ...at, ...overCell(now, s, w), moved: true };
  }
  return s.del && (s.kind === "row" ? rowKey(d, at.row) : colKey(d, at.col)) !== w.key ? { ...at, moved: true } : at;
}
// Its words put into its own cell over what stands there now: over the very word or figure where it still stands once, over
// what stands between the same words as then, else over the whole cell.
function overCell(now, s, w) {
  const q = s.quote || "", pre = w.cell.slice(0, w.from), post = w.cell.slice(w.from + q.length), cuts = figures(now), part = (i) => cuts.some(([x, y]) => x < i && i < y) || (/[\p{L}\p{N}]/u.test(now[i - 1] || "") && /[\p{L}\p{N}]/u.test(now[i] || ""));
  const at = q.trim() ? now.indexOf(q) : -1;
  if (at >= 0 && now.lastIndexOf(q) === at && !part(at) && !part(at + q.length)) return { start: at, end: at + q.length, text: s.text || "" };
  const end = now.length - post.length;
  if (end > pre.length && now.startsWith(pre) && now.endsWith(post) && !part(pre.length) && !part(end)) return { start: pre.length, end, text: s.text || "" };
  return { start: 0, end: now.length, text: pre + (s.text || "") + post };
}
// What stands at a moved one's place now, in words: the cell, the row, the column.
export function wordsAt(blocks, at) {
  const d = look(blocks[at.bi]);
  return at.cell ? cellText(d.b, ...at.cell).trim() : at.row != null ? d.rows[at.row].filter(Boolean).join(" · ") : at.col != null ? d.rows.map((r) => r[at.col]).filter(Boolean).join(" · ") : "";
}

// A column put in, cell by cell for the table as it is: [head runs, then each row's runs] (a row by its name; the same rows
// as then, by where they are; a row put in since, empty).
export function colCells(b, one) {
  const h = b.header === false ? 0 : 1, now = b.rows.slice(h).map((_, r) => rowName(b, r + h)), names = one.cells.map((x) => x[0]), all = same(names, now);
  return b.rows.map((_, r) => (r < h ? one.head : one.cells[all ? r - h : now[r - h] ? names.indexOf(now[r - h]) : -1]?.[1]) || []);
}
// A row put in, its cells in the table's columns as they are (by their names, else where they were).
export function rowCells(b, cells, heads = []) {
  const now = Array.from({ length: width(b) }, (_, c) => head(b, c)), all = !heads.length || same(heads, now);
  return now.map((n, c) => cells[all ? c : n ? heads.indexOf(n) : -1] || []);
}

// Apply one to the blocks (changed in place, or not at all: it throws with what's gone; spliceRuns from doc-edits.js).
// others: the ones that stay. What it changes in a table is no doubt to them: they are told how their places read now.
export function acceptTable(blocks, s, spliceRuns, fail, others = [], cache = new Map()) {
  const parts = s.kind === "group" ? structuredClone(s.parts) : [s], leaves = others.flatMap((o) => (ofTable(o) ? (o.kind === "group" ? o.parts : [o]) : []));
  const save = blocks.map((b) => (b.type === "table" ? { rows: b.rows, aligns: b.aligns, raw: b.raw, dirty: b.dirty } : null));
  try {
    if (parts.length > 1 && parts.some((p) => !tablePlace(blocks, p, cache))) throw fail("some of the words this suggestion changes are no longer there");
    parts.forEach((p, k) => takeOne(blocks, p, spliceRuns, fail, [...parts.slice(k + 1), ...leaves], cache));
  } catch (e) { blocks.forEach((b, k) => { if (save[k]) Object.assign(b, save[k]); }); cache.clear(); throw e; }
  return blocks;
}
function takeOne(blocks, s, spliceRuns, fail, others, cache) {
  const at = tablePlace(blocks, s, cache);
  if (!at) throw fail(s.kind === "text" ? "the words this suggestion changes are no longer there" : s.kind === "row" ? (s.del ? "the row this suggestion takes out is no longer there" : "the table this suggestion adds a row to is no longer there, or its columns changed") : s.del ? "the column this suggestion takes out is no longer there" : "the table this suggestion adds a column to is no longer there, or its rows changed");
  const b = blocks[at.bi], h = b.header === false ? 0 : 1, rows = b.rows.map((r) => r.slice());
  const stay = others.flatMap((o) => {
    const p = tablePlace(blocks, o, cache);
    if (!p || p.bi !== at.bi || p.moved || p.loose) return [];
    return [{ o, p, ...(o.kind === "row" && !o.del ? { rows: o.rows.map((cells) => rowCells(b, cells, o.heads)) } : o.kind === "col" && !o.del ? { cols: o.cols.map((one) => ({ ...one, cells: colCells(b, one) })) } : {}) }];
  });
  let rowTo = (r) => r, colTo = (c) => c;
  if (s.kind === "text") { const [r, c] = at.cell; while (rows[r].length <= c) rows[r].push([]); rows[r][c] = spliceRuns(rows[r][c] || [], at.start, at.end, at.text ?? s.text ?? ""); }
  else if (s.kind === "row" && s.del) { rows.splice(at.row, 1); rowTo = (r) => (r === at.row ? -1 : r > at.row ? r - 1 : r); }
  else if (s.kind === "row") { rows.splice(at.afterRow + 1, 0, ...s.rows.map((cells) => rowCells(b, cells, s.heads))); rowTo = (r) => (r > at.afterRow ? r + s.rows.length : r); }
  else if (s.del) { for (const r of rows) r.splice(at.col, 1); colTo = (c) => (c === at.col ? -1 : c > at.col ? c - 1 : c); if (b.aligns) b.aligns = b.aligns.filter((_, c) => c !== at.col); }
  else {
    const put = s.cols.map((one) => colCells(b, one)), w = width(b);
    rows.forEach((r, ri) => { while (r.length < at.afterCol + 1) r.push([]); r.splice(at.afterCol + 1, 0, ...put.map((p) => p[ri] || [])); });
    if (b.aligns || s.cols.some((one) => one.align)) b.aligns = Array.from({ length: w }, (_, c) => b.aligns?.[c] || "").toSpliced(at.afterCol + 1, 0, ...s.cols.map((one) => one.align || ""));
    colTo = (c) => (c > at.afterCol ? c + s.cols.length : c);
  }
  if (!rows.length || !width({ rows })) throw fail("accepting it would leave the table empty: delete the table instead");
  const wide = width(b), long = b.rows.length;
  b.rows = rows; b.raw = null; b.dirty = true;
  cache.delete(b);
  // The nearest one before it that is still there, for a row or a column put in after one that went.
  const before = (to, k) => { while (k >= 0 && to(k) < 0) k--; return k < 0 ? -1 : to(k); };
  const back = (to, n, len) => { const m = Array(len).fill(-1); for (let k = 0; k < n; k++) if (to(k) >= 0) m[to(k)] = k; return m; };
  for (const { o, p, rows: ins, cols } of stay) {
    let x = o, place = null;
    if (o.kind === "text") {
      const r = rowTo(p.cell[0]), c = colTo(p.cell[1]), mine = s.kind === "text" && p.cell[0] === at.cell[0] && p.cell[1] === at.cell[1];
      const d = mine && p.start >= at.end ? (at.text ?? s.text ?? "").length - (at.end - at.start) : 0;
      if (r < 0 || c < 0 || (mine && p.start < at.end && p.end > at.start) || (mine && p.start === at.start && p.end === at.end)) continue;
      place = { cell: [r, c], start: p.start + d, end: p.end + d };
    } else if (o.kind === "row" && o.del) place = { row: rowTo(p.row) };
    else if (o.kind === "row") { const m = back(colTo, wide, width(b)); x = { ...o, rows: ins.map((cells) => m.map((k) => cells[k] || [])) }; place = { afterRow: before(rowTo, p.afterRow) }; }
    else if (o.del) place = { col: colTo(p.col) };
    else { const m = back(rowTo, long, b.rows.length).slice(h); x = { ...o, cols: cols.map((one) => ({ ...one, cells: m.map((k, i) => [rowName(b, i + h), one.cells[k] || []]) })) }; place = { afterCol: before(colTo, p.afterCol) }; }
    if (place.row === -1 || place.col === -1) continue;
    Object.assign(o, stamp(blocks, at.bi, x, place, cache));
  }
}

// ---------- in words

const cut = (v, n = 80) => { const s = String(v || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const rowSaid = (cells) => cells.map((c) => plainRuns(c || []).trim()).filter(Boolean).join(" · ");
const where = (s) => {
  const row = (s.blockText || "").split(" · ")[0];
  const col = s.head ? `“${cut(s.head, 40)}”` : Number.isInteger(s.art?.col) && s.art.col > 0 ? String(s.art.col + 1) : "";
  return [row && `row “${cut(row, 40)}”`, col && `column ${col}`].filter(Boolean).join(", ");
};
// For the card: [label, words] pairs.
export function tableCard(s) {
  if (s.kind === "group") return s.parts.flatMap(tableCard);
  if (s.kind === "text") return [...(s.quote ? [["Delete", s.quote]] : []), ...(s.text ? [["Add", s.text]] : [])];
  if (s.kind === "row") return s.del ? [["Delete the row", s.quote || ""]] : [[s.rows.length > 1 ? "Add rows" : "Add a row", s.rows.map(rowSaid).join("\n")]];
  if (s.del) return [["Delete the column", s.quote || `column ${s.col + 1}`]];
  return s.cols.map((c) => ["Add a column", [plainRuns(c.head || []).trim(), ...c.cells.map(([, r]) => plainRuns(r || []).trim())].filter(Boolean).join(" · ")]);
}
// For the agent.
export function describeTable(s) {
  if (s.kind === "group") return s.parts.map(describeTable).join("; ");
  if (s.kind === "text") {
    const w = where(s), what = s.quote && s.text ? `replace “${s.quote}” with “${s.text}”` : s.quote ? `delete “${s.quote}”` : `add “${s.text}”`;
    return `in the table${w ? `, ${w}` : ""}: ${what}`;
  }
  if (s.kind === "row") return s.del ? `delete the table's row “${cut(s.quote, 120)}”` : `add ${s.rows.length > 1 ? `${s.rows.length} rows` : "a row"} to the table${s.after ? ` after “${cut(s.after.quote, 60)}”` : " at the top"}: ${s.rows.map((r) => `“${cut(rowSaid(r), 120)}”`).join(", ")}`;
  if (s.del) return `delete the table's column “${cut(s.quote, 60) || s.col + 1}”`;
  return `add ${s.cols.length > 1 ? `${s.cols.length} columns` : "a column"} to the table${s.after ? ` after “${cut(s.after.quote, 40)}”` : " at the left"}: ${s.cols.map((c) => `“${cut(plainRuns(c.head || []), 40) || "(no name)"}”`).join(", ")}`;
}

// How its place read (stamp), as the server keeps it.
export function shapeWas(w, clip) {
  const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0), key = (v) => clip(v, 40);
  const row = (r) => (r && typeof r === "object" ? (r.header ? { header: true } : { name: clip(r.name, 200), ...(r.kin != null ? { nth: int(r.nth), kin: key(r.kin), ...(r.twin ? { twin: key(r.twin) } : {}) } : {}) }) : null);
  const col = (c) => (c && typeof c === "object" ? { col: int(c.col), heads: key(c.heads), ...(c.name ? { name: clip(c.name, 200) } : {}) } : null);
  const t = w.table || {}, after = w.after && ("heads" in w.after ? col(w.after) : row(w.after));
  return { ...(typeof w.cell === "string" ? { cell: clip(w.cell, 20000), from: int(w.from) } : {}), ...(w.row ? { row: row(w.row) } : {}), ...(w.col ? { col: col(w.col) } : {}), ...(Array.isArray(w.rest) ? { rest: w.rest.slice(0, 30).map((x) => ({ col: int(x?.col), name: clip(x?.name, 200), words: clip(x?.words, 60) })) } : {}), ...("after" in w ? { after: after || null } : {}), ...(w.key ? { key: key(w.key) } : {}), ...(w.kin ? { kin: key(w.kin) } : {}), table: { n: int(t.n), nth: int(t.nth), ...(t.rivals ? { rivals: int(t.rivals), key: key(t.key) } : {}) } };
}

// What the server keeps of one sent to it (a Word file's tracked changes come this way): only these fields, clipped.
export function shapeTablePart(body, clip) {
  const runs = (rs) => (Array.isArray(rs) ? rs.slice(0, 200).filter((r) => r && typeof r === "object").map((r) => ({ ...r, text: clip(r.text, 20000) })) : []);
  const tbl = (t) => (t && typeof t === "object" ? { hint: Number.isInteger(t.hint) ? t.hint : null, blockText: clip(t.blockText, 200), under: clip(t.under, 200) } : null);
  const rowAn = (a) => (a && typeof a === "object" && a.art ? { quote: clip(a.quote, 200), before: "", after: "", hint: Number.isInteger(a.hint) ? a.hint : null, blockText: clip(a.blockText, 200), art: { type: "table", row: Number.isInteger(a.art.row) ? a.art.row : 0 }, under: clip(a.under, 200) } : null);
  const was = body.was ? { was: shapeWas(body.was, clip) } : {};
  if (body.kind === "row") {
    if (body.del) return { kind: "row", del: true, ...rowAn(body), table: tbl(body.table), ...was };
    if (!Array.isArray(body.rows) || !body.rows.length) return null;
    return { kind: "row", rows: body.rows.slice(0, 500).map((r) => (Array.isArray(r) ? r.slice(0, 100).map(runs) : [])), after: rowAn(body.after), heads: Array.isArray(body.heads) ? body.heads.slice(0, 100).map((h) => clip(h, 200)) : [], table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null, ...was };
  }
  if (body.kind === "col") {
    if (body.del) return { kind: "col", del: true, col: Number.isInteger(body.col) ? body.col : 0, quote: clip(body.quote, 200), table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null, ...was };
    if (!Array.isArray(body.cols) || !body.cols.length) return null;
    return { kind: "col", cols: body.cols.slice(0, 50).map((c) => ({ head: runs(c?.head), ...(/^(left|center|right)$/.test(c?.align) ? { align: c.align } : {}), cells: Array.isArray(c?.cells) ? c.cells.slice(0, 500).map((x) => [clip(x?.[0], 200), runs(x?.[1])]) : [] })), after: body.after ? { col: Number.isInteger(body.after.col) ? body.after.col : 0, quote: clip(body.after.quote, 200) } : null, table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null, ...was };
  }
  return null;
}
