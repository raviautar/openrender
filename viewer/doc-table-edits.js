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
// table: {hint, blockText: the header's words, under}, to find the table again.

import { plainRuns, serializeDoc, ATOM } from "./doc-md.js";
import { lcs, alike } from "./doc-merge.js";
import { anchorTable, anchorCell, rowWords, cellText, locateArt, headingOver } from "./doc-art-edits.js";

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const width = (b) => Math.max(0, ...(b.rows || []).map((r) => r.length));
const same = (x, y) => JSON.stringify(x || []) === JSON.stringify(y || []);
const head = (b, c) => (b.header === false ? "" : norm(cellText(b, 0, c)));
const rowName = (b, r) => norm(cellText(b, r, 0));
export const ofTable = (p) => p?.kind === "row" || p?.kind === "col" || (p?.kind === "text" && p.art?.type === "table");

// Pairs from lcs, with what is left between two pairs paired in order (a cell renamed, a row whose words all changed).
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

// Where two words differ, as whole words: [start, length of the same end].
export function trimChange(a, b, isWordCh = (ch) => /[\p{L}\p{N}_]/u.test(ch || "")) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  if (pre < a.length || pre < b.length) while (pre > 0 && isWordCh(a[pre - 1]) && (isWordCh(a[pre]) || isWordCh(b[pre]))) pre--;
  if (a.length - suf > pre || b.length - suf > pre) while (suf > 0 && isWordCh(a[a.length - suf]) && (isWordCh(a[a.length - suf - 1]) || isWordCh(b[b.length - suf - 1]))) suf--;
  return [pre, suf];
}

// Table o (at oi in blocks) becoming table n: what changed in it, each part a suggestion of its own. Null when it is one
// change, taken out and put in whole: the two can't be told apart cell by cell (cellsApart), it would be more than `most`
// cards, or the parts, taken one after another in more orders than one, don't come out as table n to the last cell and its
// look (a new row's figure in a new column is in neither; a row two of whose cells changed isn't found once one is taken).
// splice: spliceRuns of doc-edits.js.
export function tableParts(blocks, oi, o, n, splice, most = 30) {
  const parts = cellsApart(blocks, oi, o, n);
  if (!parts || parts.length > most) return null;
  // (as the server keeps them, and in the order Accept all takes them: viewer/doc-side.js decideAllNow)
  const kept = parts.map((s) => (s.kind === "text" ? s : shapeTablePart(s, (v, max) => String(v ?? "").slice(0, max))));
  const rank = (s) => (s.kind !== "text" ? 2 : !s.quote ? 0 : s.text ? 1 : 2), want = asText(n);
  const orders = [[...kept].sort((x, y) => rank(x) - rank(y)), [...kept].reverse(), kept, [...kept.filter((_, k) => k % 2), ...kept.filter((_, k) => !(k % 2))]];
  for (const order of orders.slice(0, parts.length < 2 ? 1 : parts.length > 30 ? 2 : 4)) {      // (each one looks through every row: two seconds for 300 in 1,000 rows)
    const now = blocks.map((b) => (b.type === "table" ? { ...b, ...(b.aligns ? { aligns: [...b.aligns] } : {}) } : b));
    try { for (const s of order) acceptTable(now, s, splice, (m) => new Error(m)); } catch { return null; }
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
  const cols = fill(o.header === false ? [] : lcs(Array.from({ length: wo }, (_, c) => head(o, c)), Array.from({ length: wn }, (_, c) => head(n, c))), wo, wn);
  if (!cols.length) return null;
  if (cols.some(([a, b]) => (o.aligns?.[a] || "") !== (n.aligns?.[b] || ""))) return null;
  const key = (b, r, side) => cols.map((p) => norm(cellText(b, r, p[side]))).join("\u0001");
  const h = o.header === false ? 0 : 1;
  const ro = o.rows.length, rn = n.rows.length;
  const body = lcs(Array.from({ length: ro - h }, (_, r) => key(o, r + h, 0)), Array.from({ length: rn - h }, (_, r) => key(n, r + h, 1))).map(([a, b]) => [a + h, b + h]);
  // (a row with nothing left of its own is another row: that one out, this one in)
  const other = (a, b) => cols.length > 1 && cols.every(([ca, cb]) => cellText(o, a, ca) !== cellText(n, b, cb));
  const rows = [...(h && ro && rn ? [[0, 0]] : []), ...fill(body.map(([a, b]) => [a - h, b - h]), ro - h, rn - h).map(([a, b]) => [a + h, b + h]).filter(([a, b]) => !other(a, b))];
  const table = { hint: oi, blockText: rowWords(o, 0).slice(0, 200), under: headingOver(blocks, oi) };
  const heads = Array.from({ length: wo }, (_, c) => head(o, c));
  const out = [];
  // Cells whose words changed.
  for (const [a, b] of rows) for (const [ca, cb] of cols) {
    const x = cellText(o, a, ca), y = cellText(n, b, cb);
    if (x === y) { if (!same(o.rows[a]?.[ca], n.rows[b]?.[cb])) return null; continue; }
    if (x.includes(ATOM) || y.includes(ATOM)) return null;
    const [pre, suf] = trimChange(x, y);
    out.push({ kind: "text", ...anchorCell(blocks, oi, a, ca, pre, x.length - suf), text: y.slice(pre, y.length - suf), ...(o.header !== false && a > 0 ? { head: cellText(o, 0, ca).slice(0, 200) } : {}) });
  }
  // Rows taken out, and rows put in (those put in together, one suggestion).
  const pairedO = new Set(rows.map((p) => p[0])), pairedN = new Map(rows.map((p) => [p[1], p[0]]));
  for (let r = 0; r < ro; r++) if (!pairedO.has(r)) out.push({ kind: "row", del: true, ...anchorTable(blocks, oi, r), table });
  for (let r = 0; r < rn; r++) {
    if (pairedN.has(r)) continue;
    const start = r;
    while (r + 1 < rn && !pairedN.has(r + 1)) r++;
    let prev = -1;
    for (let k = start - 1; k >= 0; k--) if (pairedN.has(k)) { prev = pairedN.get(k); break; }
    const newRows = [];
    for (let k = start; k <= r; k++) newRows.push(Array.from({ length: wo }, (_, c) => { const p = cols.find((x) => x[0] === c); return p ? n.rows[k][p[1]] || [] : []; }));
    out.push({ kind: "row", rows: newRows, after: prev >= 0 ? anchorTable(blocks, oi, prev) : null, heads, table, hint: oi });
  }
  // Columns taken out, and columns put in.
  const colO = new Set(cols.map((p) => p[0])), colN = new Map(cols.map((p) => [p[1], p[0]]));
  for (let c = 0; c < wo; c++) if (!colO.has(c)) out.push({ kind: "col", del: true, col: c, quote: cellText(o, 0, c).slice(0, 200), table, hint: oi });
  for (let c = 0; c < wn; c++) {
    if (colN.has(c)) continue;
    const start = c;
    while (c + 1 < wn && !colN.has(c + 1)) c++;
    let prev = -1;
    for (let k = start - 1; k >= 0; k--) if (colN.has(k)) { prev = colN.get(k); break; }
    const list = [];
    for (let k = start; k <= c; k++) list.push({ head: n.header === false ? [] : n.rows[0]?.[k] || [], cells: rows.filter(([a]) => a >= h).map(([a, b]) => [rowName(o, a), n.rows[b]?.[k] || []]) });
    out.push({ kind: "col", cols: list, after: prev >= 0 ? { col: prev, quote: cellText(o, 0, prev).slice(0, 200) } : null, table, hint: oi });
  }
  return out.length ? out : null;
}

// ---------- where one is now

// The table a row or a column suggestion is on: the one with the same header, of two the one under the same heading,
// then the nearest.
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

// Words in a cell: {bi, cell: [r, c], start, end}, or null.
function cellPlace(blocks, s) {
  if (s.quote) {
    const at = locateArt(blocks, s);
    return at ? { bi: at.bi, cell: at.cell, start: at.cs, end: at.ce } : null;
  }
  // Words only put in: the row, then the place in its cell between the same words.
  const { row, col } = s.art;
  let best = null;
  blocks.forEach((b, bi) => {
    if (b.type !== "table") return;
    (b.rows || []).forEach((_, r) => {
      if (col >= (b.rows[r] || []).length) return;
      const w = rowWords(b, r), like = w === s.blockText ? 1 : alike(w, s.blockText || "");
      if (like < 0.6) return;
      const t = cellText(b, r, col), both = (s.before || "") + (s.after || "");
      const k = both ? t.indexOf(both) : t ? -1 : 0;
      if (k < 0 && !(t.endsWith(s.before || "") && !s.after) && !(t.startsWith(s.after || "") && !s.before)) return;
      const off = k >= 0 ? k + (s.before || "").length : s.after ? 0 : t.length;
      let score = 3 * like + (Number.isInteger(s.hint) ? 1 / (1 + Math.abs(bi - s.hint)) : 0) + 0.5 / (1 + Math.abs(r - row));
      if (s.under != null && headingOver(blocks, bi) === s.under) score += 1;
      if (!best || score > best.score) best = { bi, cell: [r, col], start: off, end: off, score };
    });
  });
  return best && { bi: best.bi, cell: best.cell, start: best.start, end: best.end };
}

// Where a table's suggestion shows: words {bi, cell, start, end}; a row {bi, row} or {bi, afterRow} (-1: before the
// first); a column {bi, col} or {bi, afterCol}. Null when what it is on is gone.
export function tablePlace(blocks, s) {
  if (s.kind === "text") return cellPlace(blocks, s);
  if (s.kind === "row") {
    if (s.del) { const at = locateArt(blocks, s); return at ? { bi: at.bi, row: at.row } : null; }
    const at = s.after && locateArt(blocks, s.after);
    if (at) return { bi: at.bi, afterRow: at.row };
    const bi = tableAt(blocks, s.table);
    if (bi < 0) return null;
    // Its row changed since: where that row was; else before the first row.
    return { bi, afterRow: s.after ? Math.min(s.after.art?.row ?? 0, blocks[bi].rows.length - 1) : -1 };
  }
  if (s.kind === "col") {
    const bi = tableAt(blocks, s.table);
    if (bi < 0) return null;
    if (s.del) { const c = colAt(blocks[bi], s.quote, s.col); return c < 0 ? null : { bi, col: c }; }
    if (!s.after) return { bi, afterCol: -1 };
    const c = colAt(blocks[bi], s.after.quote, s.after.col);
    return { bi, afterCol: c < 0 ? width(blocks[bi]) - 1 : c };
  }
  return null;
}

// A column put in, cell by cell for the table as it is: [head runs, then each row's runs] (a row by its name; one without
// a name by where it is; a row put in since, empty).
export function colCells(b, one) {
  const h = b.header === false ? 0 : 1, names = new Map();
  one.cells.forEach(([name, runs], k) => { if (name && !names.has(name)) names.set(name, runs); names.set("#" + k, runs); });
  return b.rows.map((_, r) => (r < h ? one.head || [] : (rowName(b, r) ? names.get(rowName(b, r)) : names.get("#" + (r - h))) || []));
}
// A row put in, its cells in the table's columns as they are (by their names, else where they were).
export function rowCells(b, cells, heads = []) {
  const w = width(b);
  return Array.from({ length: w }, (_, c) => {
    const k = b.header !== false && heads.length ? heads.indexOf(head(b, c)) : -1;
    return (k >= 0 ? cells[k] : heads.length && b.header !== false && head(b, c) ? null : cells[c]) || [];
  });
}

// Apply one to the blocks (changed in place). Throws with what's gone; spliceRuns from doc-edits.js.
export function acceptTable(blocks, s, spliceRuns, fail) {
  const at = tablePlace(blocks, s);
  if (!at) throw fail(s.kind === "text" ? "the words this suggestion changes are no longer there" : s.kind === "row" ? (s.del ? "the row this suggestion takes out is no longer there" : "the table this suggestion adds a row to is no longer there") : "the column this suggestion changes is no longer there");
  const b = blocks[at.bi];
  const rows = b.rows.map((r) => r.slice());
  if (s.kind === "text") rows[at.cell[0]][at.cell[1]] = spliceRuns(rows[at.cell[0]][at.cell[1]] || [], at.start, at.end, s.text || "");
  else if (s.kind === "row" && s.del) rows.splice(at.row, 1);
  else if (s.kind === "row") rows.splice(at.afterRow + 1, 0, ...s.rows.map((cells) => rowCells(b, cells, s.heads)));
  else if (s.del) { for (const r of rows) r.splice(at.col, 1); if (b.aligns) b.aligns = b.aligns.filter((_, c) => c !== at.col); }
  else {
    const put = s.cols.map((one) => colCells(b, one));
    rows.forEach((r, ri) => { while (r.length < at.afterCol + 1) r.push([]); r.splice(at.afterCol + 1, 0, ...put.map((p) => p[ri] || [])); });
    if (b.aligns) b.aligns.splice(at.afterCol + 1, 0, ...put.map(() => ""));
  }
  if (!rows.length || !width({ rows })) throw fail("accepting it would leave the table empty: delete the table instead");
  b.rows = rows; b.raw = null; b.dirty = true;
  return blocks;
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
  if (s.kind === "text") return [...(s.quote ? [["Delete", s.quote]] : []), ...(s.text ? [["Add", s.text]] : [])];
  if (s.kind === "row") return s.del ? [["Delete the row", s.quote || ""]] : [[s.rows.length > 1 ? "Add rows" : "Add a row", s.rows.map(rowSaid).join("\n")]];
  if (s.del) return [["Delete the column", s.quote || `column ${s.col + 1}`]];
  return s.cols.map((c) => ["Add a column", [plainRuns(c.head || []).trim(), ...c.cells.map(([, r]) => plainRuns(r || []).trim())].filter(Boolean).join(" · ")]);
}
// For the agent.
export function describeTable(s) {
  if (s.kind === "text") {
    const w = where(s), what = s.quote && s.text ? `replace “${s.quote}” with “${s.text}”` : s.quote ? `delete “${s.quote}”` : `add “${s.text}”`;
    return `in the table${w ? `, ${w}` : ""}: ${what}`;
  }
  if (s.kind === "row") return s.del ? `delete the table's row “${cut(s.quote, 120)}”` : `add ${s.rows.length > 1 ? `${s.rows.length} rows` : "a row"} to the table${s.after ? ` after “${cut(s.after.quote, 60)}”` : " at the top"}: ${s.rows.map((r) => `“${cut(rowSaid(r), 120)}”`).join(", ")}`;
  if (s.del) return `delete the table's column “${cut(s.quote, 60) || s.col + 1}”`;
  return `add ${s.cols.length > 1 ? `${s.cols.length} columns` : "a column"} to the table${s.after ? ` after “${cut(s.after.quote, 40)}”` : " at the left"}: ${s.cols.map((c) => `“${cut(plainRuns(c.head || []), 40) || "(no name)"}”`).join(", ")}`;
}

// What the server keeps of one sent to it (a Word file's tracked changes come this way): only these fields, clipped.
export function shapeTablePart(body, clip) {
  const runs = (rs) => (Array.isArray(rs) ? rs.slice(0, 200).filter((r) => r && typeof r === "object").map((r) => ({ ...r, text: clip(r.text, 20000) })) : []);
  const tbl = (t) => (t && typeof t === "object" ? { hint: Number.isInteger(t.hint) ? t.hint : null, blockText: clip(t.blockText, 200), under: clip(t.under, 200) } : null);
  const rowAn = (a) => (a && typeof a === "object" && a.art ? { quote: clip(a.quote, 200), before: "", after: "", hint: Number.isInteger(a.hint) ? a.hint : null, blockText: clip(a.blockText, 200), art: { type: "table", row: Number.isInteger(a.art.row) ? a.art.row : 0 }, under: clip(a.under, 200) } : null);
  if (body.kind === "row") {
    if (body.del) return { kind: "row", del: true, ...rowAn(body), table: tbl(body.table) };
    if (!Array.isArray(body.rows) || !body.rows.length) return null;
    return { kind: "row", rows: body.rows.slice(0, 500).map((r) => (Array.isArray(r) ? r.slice(0, 100).map(runs) : [])), after: rowAn(body.after), heads: Array.isArray(body.heads) ? body.heads.slice(0, 100).map((h) => clip(h, 200)) : [], table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null };
  }
  if (body.kind === "col") {
    if (body.del) return { kind: "col", del: true, col: Number.isInteger(body.col) ? body.col : 0, quote: clip(body.quote, 200), table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null };
    if (!Array.isArray(body.cols) || !body.cols.length) return null;
    return { kind: "col", cols: body.cols.slice(0, 50).map((c) => ({ head: runs(c?.head), cells: Array.isArray(c?.cells) ? c.cells.slice(0, 500).map((x) => [clip(x?.[0], 200), runs(x?.[1])]) : [] })), after: body.after ? { col: Number.isInteger(body.after.col) ? body.after.col : 0, quote: clip(body.after.quote, 200) } : null, table: tbl(body.table), hint: Number.isInteger(body.hint) ? body.hint : null };
  }
  return null;
}
