// OpenRender sheets: taking what someone changed in an Excel file of this sheet (lib/sheets.mjs cameBack) into the sheet
// as it is now: the cells they changed, the rows and columns they put in (put in here too, where they are in the file),
// the rows and columns they took out, the tabs they added. No dependencies but the cell addresses.
//
//   takeOps(cmp, file, live, pick?, base?) -> {ops, cells, lines, tabs, clash: [addr on a tab name], placed: [{sid, tab, at, cell}]}
//     cmp: compareValues(sent, file) (viewer/sheet-compare.js), file and live: {book, sheets}; pick(sid, r, c) on the
//     file's cells: which to take (all when not given). clash: cells changed here too since it went out, which theirs
//     would write over. base: the sheet as it went out; with it, rows and columns put in, taken out or moved here since
//     are followed (the sent sheet lined up with the sheet now, as versions are), so their cells land on the rows they
//     were on, not on whatever row now has that number. A line taken out here since takes none of theirs.

import { addr } from "./sheet-formula.js";
import { compareValues } from "./sheet-compare.js";

// One axis of a tab: where each of the file's lines is in the sheet now, once the lines they put in that are taken are
// put in here too (after the line before them), in the order they go in.
function lineUp(n2o, total, take, used, here = null) {
  const at = new Map(), inserts = [];
  let prev = -1, shift = 0;
  for (let i = 0; i < total; i++) {
    if (n2o.has(i)) {
      const o = here ? here.get(n2o.get(i)) : n2o.get(i);
      if (o == null) continue;              // a line he took out since it went out
      prev = o + shift; at.set(i, prev); continue;
    }
    if (!take.has(i)) continue;
    prev += 1;
    at.set(i, prev);
    // past everything the sheet has on that side: nothing to make room for
    if (prev <= used + shift) { inserts.push(prev); shift++; }
  }
  return { at, inserts };
}
const usedOf = (S) => { let r = -1, c = -1; for (const a of Object.keys(S?.cells || {})) { const m = /^([A-Z]+)(\d+)$/.exec(a); if (!m) continue; let k = 0; for (const ch of m[1]) k = k * 26 + ch.charCodeAt(0) - 64; r = Math.max(r, Number(m[2]) - 1); c = Math.max(c, k - 1); } return { r, c }; };
const parse = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); if (!m) return null; let k = 0; for (const ch of m[1]) k = k * 26 + ch.charCodeAt(0) - 64; return { r: Number(m[2]) - 1, c: k - 1 }; };
const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);

export function takeOps(cmp, file, live, pick = () => true, base = null) {
  const ops = [], clash = [], placed = [];
  let cells = 0, lines = 0, tabs = 0;
  // where each line of the sheet as it went out is now: {rows, cols} of Map(sent -> now), per tab
  const nowTabs = base && base !== live ? new Map(compareValues(base, live).tabs.filter((t) => t.rows).map((t) => {
    const inv = (n2o) => new Map([...n2o].map(([n, o]) => [o, n]));
    return [t.sid, { rows: inv(t.rows.n2o), cols: inv(t.cols.n2o) }];
  })) : null;
  for (const t of cmp.tabs) {
    if (t.only === "older") continue;
    const F = file.sheets[t.sid];
    if (t.only === "newer") {
      if (!F || !Object.keys(F.cells).some((a) => { const p = parse(a); return p && pick(t.sid, p.r, p.c); })) continue;
      ops.push({ op: "sheet.add", name: t.name, data: F });
      tabs++;
      continue;
    }
    const L = live.sheets[t.sid];
    if (!F || !L) continue;
    // the file's cells taken: those they changed, and those in lines they put in
    const newRows = new Set(t.rows.onlyN), newCols = new Set(t.cols.onlyN);
    const takeCells = [];
    for (const d of t.cells) if (pick(t.sid, d.rn, d.cn)) takeCells.push([d.rn, d.cn, d.now]);
    for (const a of Object.keys(F.cells)) { const p = parse(a); if (p && (newRows.has(p.r) || newCols.has(p.c)) && pick(t.sid, p.r, p.c)) takeCells.push([p.r, p.c, F.cells[a]]); }
    // the lines they took out, of those picked
    const goneRows = t.rows.onlyO.filter((r) => pick(t.sid, null, null, { row: r })), goneCols = t.cols.onlyO.filter((c) => pick(t.sid, null, null, { col: c }));
    if (!takeCells.length && !goneRows.length && !goneCols.length) continue;
    const used = usedOf(L);
    const here = nowTabs?.get(t.sid) || null;
    const rows = lineUp(t.rows.n2o, Math.max(0, ...[...t.rows.n2o.keys(), ...t.rows.onlyN].map((x) => x + 1)), new Set(takeCells.map(([r]) => r).filter((r) => newRows.has(r))), used.r, here?.rows);
    const cols = lineUp(t.cols.n2o, Math.max(0, ...[...t.cols.n2o.keys(), ...t.cols.onlyN].map((x) => x + 1)), new Set(takeCells.map(([, c]) => c).filter((c) => newCols.has(c))), used.c, here?.cols);
    const nowR = (o) => (here ? here.rows.get(o) : o), nowC = (o) => (here ? here.cols.get(o) : o);
    for (const r of rows.inserts) { ops.push({ op: "rows.insert", sheet: t.sid, at: r + 1, count: 1 }); lines++; }
    for (const c of cols.inserts) { ops.push({ op: "cols.insert", sheet: t.sid, at: c + 1, count: 1 }); lines++; }
    const put = {};
    for (const [r, c, cell] of takeCells) {
      const lr = rows.at.get(r), lc = cols.at.get(c);
      if (lr == null || lc == null) continue;
      const a = addr(lr, lc);
      // here, at the place it had when it went out: changed since too? (only where nothing was put in before it)
      const ro = nowR(t.rows.n2o.get(r)), co = nowC(t.cols.n2o.get(c));
      if (ro != null && co != null && !newRows.has(r) && !newCols.has(c)) {
        const sentCell = t.cells.find((d) => d.rn === r && d.cn === c)?.was ?? null, now = L.cells[addr(ro, co)] ?? null;
        // (one that holds theirs already, taken a moment ago with Take these cells, isn't his over theirs)
        const theirs = same(cell?.v ?? null, now?.v ?? null) && same(cell?.f ?? null, now?.f ?? null);
        if (!theirs && (!same(sentCell?.v ?? null, now?.v ?? null) || !same(sentCell?.f ?? null, now?.f ?? null))) clash.push(`${addr(ro, co)} on “${t.name}”`);
      }
      put[a] = cell ? JSON.parse(JSON.stringify(cell)) : null;
      placed.push({ sid: t.sid, tab: t.name, at: a, cell: put[a] });
      cells++;
    }
    if (Object.keys(put).length) ops.push({ op: "cells.put", sheet: t.sid, cells: put });
    // what they took out goes last, bottom up, where it is once the rest went in
    const shiftOf = (list, i) => list.filter((x) => x <= i).length;
    for (const r of goneRows.map(nowR).filter((x) => x != null).sort((a, b) => b - a)) { ops.push({ op: "rows.delete", sheet: t.sid, at: r + shiftOf(rows.inserts, r + shiftOf(rows.inserts, r)) + 1, count: 1 }); lines++; }
    for (const c of goneCols.map(nowC).filter((x) => x != null).sort((a, b) => b - a)) { ops.push({ op: "cols.delete", sheet: t.sid, at: c + shiftOf(cols.inserts, c + shiftOf(cols.inserts, c)) + 1, count: 1 }); lines++; }
  }
  return { ops, cells, lines, tabs, clash, placed };
}
