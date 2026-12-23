// OpenRender sheets: what changed between two states of a workbook, for the version history (lib/sheets.mjs) and for
// taking a person's change back (viewer/sheet-side.js). No dependencies but the cell addresses.
//
//   cellDiff(a, b) -> [{sid, name, at, was, now}]   every cell whose value, formula or format differs, tab by tab (a null:
//                                                   nothing before); tabs that are only in one of them are in added/removed
//   diffWords(a, b) -> "D11:D15 and G2 on “Stock”" | "tab “Q3” added" | ""   the change in a few words
//   spans(addrs) -> ["D11:D15", "G2"]               cells put together into blocks, column by column

import { addr, parseAddr, rangeText } from "./sheet-formula.js";

const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);

export function cellDiff(a, b) {
  const out = [];
  if (!b) return out;
  for (const s of b.book.sheets) {
    const was = a?.book.sheets.find((x) => x.id === s.id) ? a.sheets[s.id]?.cells || {} : null;
    if (!was) continue;
    const now = b.sheets[s.id]?.cells || {};
    for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) if (!same(was[k], now[k])) out.push({ sid: s.id, name: s.name, at: k, was: was[k] ?? null, now: now[k] ?? null });
  }
  return out;
}

// Cells into blocks: runs down each column, then runs of the same rows side by side. Sorted as read: by row, then column.
export function spans(addrs) {
  const cols = new Map();
  for (const a of addrs) { const p = parseAddr(a); if (p) (cols.get(p.c) || cols.set(p.c, []).get(p.c)).push(p.r); }
  const runs = [];
  for (const [c, rows] of cols) {
    rows.sort((x, y) => x - y);
    for (let i = 0; i < rows.length;) { let j = i; while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++; runs.push({ r1: rows[i], r2: rows[j], c1: c, c2: c }); i = j + 1; }
  }
  runs.sort((x, y) => x.r1 - y.r1 || x.r2 - y.r2 || x.c1 - y.c1);
  // the block a run joins is found by its rows and right edge, so scattered cells (every other one) stay quick
  const blocks = [], ends = new Map();
  for (const g of runs) {
    const left = ends.get(`${g.r1} ${g.r2} ${g.c1 - 1}`);
    if (left) { ends.delete(`${g.r1} ${g.r2} ${left.c2}`); left.c2 = g.c2; ends.set(`${g.r1} ${g.r2} ${g.c2}`, left); }
    else { const x = { ...g }; blocks.push(x); ends.set(`${g.r1} ${g.r2} ${g.c2}`, x); }
  }
  return blocks.sort((x, y) => x.r1 - y.r1 || x.c1 - y.c1).map((g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : rangeText(g)));
}

const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] || "");

export function diffWords(a, b) {
  if (!a || !b) return "";
  const parts = [];
  const before = new Map(a.book.sheets.map((s) => [s.id, s])), after = new Map(b.book.sheets.map((s) => [s.id, s]));
  const added = b.book.sheets.filter((s) => !before.has(s.id)), removed = a.book.sheets.filter((s) => !after.has(s.id));
  const renamed = b.book.sheets.filter((s) => before.has(s.id) && before.get(s.id).name !== s.name);
  const by = new Map();
  for (const d of cellDiff(a, b)) (by.get(d.sid) || by.set(d.sid, { name: d.name, at: [] }).get(d.sid)).at.push(d.at);
  for (const { name, at } of by.values()) {
    const blocks = spans(at), many = by.size > 1 ? 1 : 3;
    const said = blocks.length <= many ? and(blocks) : `${blocks.slice(0, many).join(", ")} and ${at.length - blocks.slice(0, many).reduce((n, t) => n + cellsIn(t), 0)} more cells`;
    parts.push(`${said} on “${name}”`);
  }
  for (const s of added) parts.push(`tab “${s.name}” added`);
  for (const s of removed) parts.push(`tab “${s.name}” deleted`);
  for (const s of renamed) parts.push(`tab “${before.get(s.id).name}” renamed “${s.name}”`);
  if (!parts.length) {
    const looks = b.book.sheets.some((s) => before.has(s.id) && !same({ ...a.sheets[s.id], cells: null }, { ...b.sheets[s.id], cells: null }));
    return looks ? "the look or layout" : "";
  }
  return parts.length > 3 ? `${parts.slice(0, 3).join("; ")}; and more` : parts.join("; ");
}
function cellsIn(t) {
  const [x, y] = t.split(":"), p = parseAddr(x), q = y ? parseAddr(y) : p;
  return (q.r - p.r + 1) * (q.c - p.c + 1);
}
