// OpenRender sheets: an edit made on a sheet whose rows, columns or tab names someone else changed meanwhile goes to
// where its cells are now. Shared by the server (an edit that was on its way, or kept while the server was away) and the
// page (its undo steps, what it copied).
//
// The moves of a sheet are a list, oldest first (lib/sheets.mjs keeps it), each one as the sheet was right before it:
//   {seq, client, by?, sheet, axis, at, count}    rows or columns put in, or taken out (count < 0); at counts from 0
//   {seq, client, by?, sheet, from, to}           a tab given another name
//   {seq, restored}                               a version put back: nothing says where a cell from before it is now
//   batch: the id of the edit that moved them (save-queue.js)
//   mine: [...]   on a move whose own edit had to follow others: what it was to the page that made it. refused: that
//                 edit was turned down, so what the page did after it is about a sheet that never was
// by: the page that made an edit, where another one sent it (it was kept while its own page was closed).
//
// An edit says what it was made on: {seq, run, by: [pages]}: the sheet up to seq, and everything these pages did after.

import { parseAddr, parseRange, addr, colName, colIndex, rangeText, shiftFormula, renameSheetIn } from "./sheet-formula.js";
import { shiftIndex, shiftRangeText, shiftSteps, carryShift } from "./sheet-ops.js";

export class Lost extends Error {}      // the edit can't be placed; its message says why, for the person
const lost = (m) => { throw new Lost(m); };
const MEANWHILE = { rows: "rows", cols: "columns" };

const isShift = (m) => m.axis != null;
const one = (m) => (m.axis != null ? { sheet: m.sheet, axis: m.axis, at: m.at, count: m.count } : { sheet: m.sheet, from: m.from, to: m.to });

// Moves and the edits of someone else, both made on the same sheet -> the same two the other way round.
function cross(moves, own) {
  const out = [];
  for (const o of own) {
    let mine = [o];
    const after = [];
    for (const m of moves) {
      const next = [];
      let on = [m];
      for (const x of mine) {
        const r = on.length === 1 ? pair(on[0], x) : cross(on, [x]);
        next.push(...r.own);
        on = r.moves;
      }
      mine = next;
      after.push(...on);
    }
    out.push(...mine);
    moves = after;
  }
  return { own: out, moves };
}
function pair(m, o) {
  if (!isShift(m) || !isShift(o) || m.sheet !== o.sheet || m.axis !== o.axis) return { own: [o], moves: [m] };
  const r = carryShift(m, o);
  return { own: r.ops, moves: r.moves };
}

// What others moved after `seq`, as it is on top of what the pages in `by` did since: in this order it brings a page that
// read the sheet at seq, and went on by itself, to where everything is now. null: a version was put back in between.
export function othersSince(log, { seq, by }) {
  let others = [];
  for (const e of log) {
    if (e.seq <= seq) continue;
    if (e.restored) return null;
    const own = e.mine ? e.mine : e.sheet != null ? [one(e)] : [];
    if (by.includes(e.client) || by.includes(e.by)) {
      others = cross(others, own).moves;
      if (e.refused) others.push(...own.slice().reverse().filter(isShift).map((m) => ({ ...m, count: -m.count })));
    } else if (e.sheet != null) others.push(one(e));
  }
  return others;
}

// The moves in a run of ops, as they were asked for. idOf: a sheet's id from its id or name.
const shiftOf = (op, idOf) => {
  const m = /^(rows|cols)\.(insert|delete)$/.exec(op.op);
  if (m) { const n = op.count == null ? 1 : Number(op.count); return { sheet: idOf(op.sheet), axis: m[1], at: placeOf(m[1], op.at), count: m[2] === "insert" ? n : -n }; }
  return op.op === "undo.shift" ? { sheet: idOf(op.sheet), axis: op.axis, at: op.at, count: op.count } : null;
};
export const shiftsOf = (ops, book) => ops.map((op) => shiftOf(op, idsIn(book))).filter(Boolean);
const idsIn = (book) => (ref) => (ref == null ? book.sheets[0]?.id : book.sheets.find((s) => s.id === ref)?.id ?? book.sheets.find((s) => s.name.toLowerCase() === String(ref).toLowerCase())?.id ?? ref);

// A row number (from 1), a column's letter or number (from 1) -> from 0; and back, the way it was given.
const placeOf = (axis, v) => (axis === "cols" && typeof v === "string" && !/^\d+$/.test(v) ? colIndex(v.replace(/\$/g, "").toUpperCase()) : Number(v) - 1);
const placeAs = (axis, i, was) => (axis === "cols" && typeof was === "string" && !/^\d+$/.test(was) ? colName(i) : i + 1);

// Edits an earlier visit left that are still to be sent (save-queue.js's batches), as they are on the sheet just read
// ({seq, run, moves, book}): from here on they are this page's own, made on that. One that can't be told a place stays as
// it is, for the server to say no to.
export function rebase(batches, now, page) {
  const log = [...(now.moves || [])];
  for (const b of batches) {
    const on = b.on || { seq: now.seq, run: now.run, by: [page] }, asked = shiftsOf(b.ops, now.book);
    // It went through after all, and its answer was lost: the sheet just read has it.
    if (log.some((e) => e.batch === b.id && !e.refused)) { b.ops = []; b.parts &&= b.parts.map((p) => ({ ...p, n: 0 })); continue; }
    const moves = on.run === now.run ? othersSince(log, on) : null;
    const note = (list) => {
      const own = { client: page, by: on.by?.[0] };
      const entries = (list.length ? list : [{}]).map((m, i) => ({ seq: Infinity, ...own, ...m, mine: i ? [] : asked }));
      if (asked.length) log.push(...entries);
    };
    try {
      if (!moves) throw new Lost("");
      const parts = b.parts || [{ id: b.id, n: b.ops.length }], out = [];
      let at = 0, then = moves;
      for (const p of parts) {
        const r = followOps(b.ops.slice(at, (at += p.n)), then, now.book);
        then = r.moves;
        out.push({ id: p.id, ops: r.ops });
      }
      b.ops = out.flatMap((p) => p.ops);
      if (b.parts) b.parts = out.map((p) => ({ id: p.id, n: p.ops.length }));
      b.on = { seq: now.seq, run: now.run, by: [page] };
      note(shiftsOf(b.ops, now.book));
    } catch (e) { if (!(e instanceof Lost)) throw e; note([]); }
  }
}

// Edits given up, and the ones made after them, still to be sent: those are made as if the first had never been.
export function never(gone, batches, book) {
  let moves = gone.flatMap((b) => shiftsOf(b.ops, book)).reverse().map((m) => ({ ...m, count: -m.count }));
  for (const b of moves.length ? batches : []) {
    if (b.parts || b.unit?.sent) continue;
    try { const r = followOps(b.ops, moves, book); b.ops = r.ops; moves = r.moves; } catch (e) { if (!(e instanceof Lost)) throw e; }
  }
}

// ops, made before `moves` (othersSince), as they are after them -> {ops, gone: [the cells whose words have no place any
// more], moves: the moves as they are after the ops}. book: the workbook as it is now. Throws Lost when an edit can't be told a place.
export function followOps(ops, moves, book) {
  if (!moves.length) return { ops, gone: [], moves };
  // what the tabs were called before the moves
  const names = new Map(book.sheets.map((s) => [s.id, s.name]));
  for (const m of moves.slice().reverse()) if (m.to != null) names.set(m.sheet, m.from);
  const idOf = idsIn({ sheets: [...names].map(([id, name]) => ({ id, name })) });
  const out = [], gone = [];
  for (const op of ops) {
    const called = new Map(names);
    let mine = [op.sheet != null && typeof op.sheet === "string" ? { ...op, sheet: idOf(op.sheet) } : op];
    for (const m of moves) {
      const ctx = { m, names: called, idOf: (ref) => idsIn({ sheets: [...called].map(([id, name]) => ({ id, name })) })(ref), gone };
      mine = mine.flatMap((o) => followOp(o, ctx));
      if (m.to != null) called.set(m.sheet, m.to);
    }
    out.push(...mine);
    const own = shiftOf(op, idOf);
    if (own) moves = cross(moves, [own]).moves;
    if (op.op === "sheet.rename") names.set(idOf(op.sheet), String(op.name));
  }
  return { ops: out, gone, moves };
}

function followOp(op, { m, names, idOf, gone }) {
  const name = m.from ?? names.get(m.sheet);
  if (name == null) return [op];
  if (op.op.startsWith("undo.")) {
    const step = { undo: [op] };
    shiftSteps({ book: { sheets: [...names].map(([id, n]) => ({ id, name: n })) } }, [step], m);
    return step.undo;
  }
  const sid = op.sheet != null ? idOf(op.sheet) : [...names.keys()][0], here = names.get(sid) ?? "";
  const formula = (f, at = here) => (m.to != null ? renameSheetIn(f, name, m.to) : shiftFormula(f, { sheet: name, axis: m.axis, at: m.at, count: m.count, here: at }));
  // Cells named in an op, as in "A1:B4" or "Data!A1:A9,Data!C1:C9": what a formula with them would become.
  const refs = (t, at = here) => { const r = formula(`=${t}`, at).slice(1); if (r.includes("#REF!") && !String(t).includes("#REF!")) lost(`the cells it was about were deleted meanwhile`); return r; };
  const value = (v) => (typeof v === "string" && v.startsWith("=") && v.length > 1 ? formula(v) : v && typeof v === "object" && typeof v.f === "string" ? { ...v, f: formula(v.f) } : v);

  // ---------- what names cells by what is written in the op, on any sheet
  if (op.op === "cells.set" && Array.isArray(op.values)) op = { ...op, values: op.values.map((row) => (Array.isArray(row) ? row.map(value) : row)) };
  if (op.op === "cells.put" && op.cells) op = { ...op, cells: Object.fromEntries(Object.entries(op.cells).map(([a, c]) => [a, value(c)])) };
  if (op.op === "sheet.add" && op.data?.cells) op = { ...op, data: { ...op.data, cells: Object.fromEntries(Object.entries(op.data.cells).map(([a, c]) => [a, value(c)])) } };
  if (/^chart\./.test(op.op) && op.range != null) op = { ...op, range: refs(op.range) };
  if (op.op === "name.set" && op.ref != null) op = { ...op, ref: refs(op.ref) };
  if (/^pivot\./.test(op.op)) for (const k of ["from", "range"]) if (op[k] != null) op = { ...op, [k]: refs(op[k]) };
  if (!isShift(m)) return [op];

  // ---------- what is at a place on the sheet that moved
  const { axis, at, count } = m, rows = axis === "rows", k = rows ? "r" : "c", k1 = `${k}1`, k2 = `${k}2`;
  const index = (i) => shiftIndex(i, at, count), what = MEANWHILE[axis];
  const spot = (a) => { const p = parseAddr(String(a)); if (!p) return a; const i = index(p[k]); return i == null ? null : addr(rows ? i : p.r, rows ? p.c : i); };
  // A block that has to stay whole: moved, or lost when something went in or out in the middle of it.
  const whole = (text, why) => {
    const g = parseRange(String(text));
    if (!g) return text;
    const a = index(g[k1]), b = index(g[k2]);
    if (a == null || b == null || b - a !== g[k2] - g[k1]) lost(`${why} changed meanwhile: ${what} were ${count > 0 ? "added" : "deleted"} in it`);
    return rangeText({ ...g, [k1]: a, [k2]: b });
  };
  if (op.op === "cells.copy" && idOf(op.fromSheet ?? op.sheet) === m.sheet) {
    const n = { ...op, from: whole(op.from, "the block that was copied") };
    if (rows && Array.isArray(op.skip)) n.skip = op.skip.map((r) => index(Number(r) - 1)).filter((i) => i != null).map((i) => i + 1);
    if (sid !== m.sheet) return [n];
    return [{ ...n, to: placed(n, op) }];
  }
  if (sid !== m.sheet) return [op];
  // Where a pasted block goes: all of it has to be there still.
  function placed(n, was) {
    const f = parseRange(String(was.from)), to = String(was.to), p = parseRange(to) || null;
    if (!f || !p) return was.to;
    const h = f.r2 - f.r1 + 1 - (Array.isArray(was.skip) && !was.cut ? was.skip.filter((r) => r - 1 >= f.r1 && r - 1 <= f.r2).length : 0);
    const g = to.includes(":") ? p : { r1: p.r1, c1: p.c1, r2: p.r1 + Math.max(1, h) - 1, c2: p.c1 + f.c2 - f.c1 };
    const now = whole(rangeText(g), "the place it was pasted in");
    return to.includes(":") ? now : now.split(":")[0];
  }
  // A block in the pieces it is in now: what others put in the middle of it isn't part of it.
  const pieces = (text) => {
    const g = parseRange(String(text));
    if (!g) return [text];
    const r = shiftRangeText(rangeText(g), axis, at, count);
    if (r == null) return [];
    if (count > 0 && at > g[k1] && at <= g[k2] && r !== rangeText(g)) return [rangeText({ ...g, [k2]: at - 1 }), rangeText({ ...g, [k1]: at + count, [k2]: g[k2] + count })];
    return [r];
  };

  switch (op.op) {
    case "cells.set": {
      const p = parseAddr(String(op.at));
      if (!p || !Array.isArray(op.values)) return [op];
      const size = rows ? op.values.length : Math.max(0, ...op.values.map((r) => r.length));
      const groups = [];
      for (let i = 0; i < size; i++) {
        const to = index(p[k] + i);
        if (to == null) { for (const [r, c, v] of rows ? op.values[i].map((x, c) => [i, c, x]) : op.values.map((row, r) => [r, i, row[i]])) if (v != null && v !== "") gone.push(addr(p.r + r, p.c + c)); continue; }
        const last = groups.at(-1);
        if (last && last.to + last.n === to) last.n++; else groups.push({ to, i, n: 1 });
      }
      if (groups.length === 1 && groups[0].n === size) return [{ ...op, at: addr(rows ? groups[0].to : p.r, rows ? p.c : groups[0].to) }];
      return groups.map((g) => ({ ...op, at: addr(rows ? g.to : p.r, rows ? p.c : g.to), values: rows ? op.values.slice(g.i, g.i + g.n) : op.values.map((r) => r.slice(g.i, g.i + g.n)) }));
    }
    case "cells.put": {
      const cells = {};
      for (const [a, c] of Object.entries(op.cells || {})) { const to = spot(a); if (to != null) cells[to] = c; else if (c && (c.f || (c.v != null && c.v !== ""))) gone.push(a); }
      return Object.keys(cells).length ? [{ ...op, cells }] : [];
    }
    case "cells.clear": case "cells.format": return pieces(op.range).map((range) => ({ ...op, range }));
    case "cells.borders": case "merge": case "unmerge": case "cf.add": case "protect.range": {
      const r = shiftRangeText(String(op.range), axis, at, count);
      return r == null ? [] : [{ ...op, range: r }];
    }
    case "cells.fill": {
      const from = shiftRangeText(String(op.from), axis, at, count), to = shiftRangeText(String(op.to), axis, at, count);
      const f = from && parseRange(from), t = to && parseRange(to);
      if (!f) lost("the cells it was filled from were deleted meanwhile");
      const skip = (Array.isArray(op.skip) ? op.skip : []).map((r) => (rows ? index(Number(r) - 1) : Number(r) - 1)).filter((i) => i != null).map((i) => i + 1);
      const was = parseRange(String(op.to));
      if (count > 0 && at > was[k1] && at <= was[k2]) {
        if (!rows) lost("columns were added meanwhile in the cells it filled");
        for (let i = 0; i < count; i++) skip.push(at + i + 1);
      }
      if (rangeText(f) === rangeText(t)) return [];
      return [{ ...op, from, to, ...(skip.length ? { skip } : {}) }];
    }
    case "cells.copy": return [{ ...op, to: placed(op, op) }];
    case "rows.insert": case "rows.delete": case "cols.insert": case "cols.delete": {
      const own = shiftOf(op, idOf);
      if (own.axis !== axis) return [op];
      return carryShift(m, own).ops.map((o) => ({ ...op, at: placeAs(axis, o.at, op.at), count: Math.abs(o.count) }));
    }
    case "rows.resize": case "cols.resize": case "rows.hide": case "cols.hide": {
      if (!op.op.startsWith(axis)) return [op];
      const a = placeOf(axis, op.at), n = op.count == null ? 1 : Number(op.count);
      const text = rangeText(rows ? { r1: a, r2: a + n - 1, c1: 0, c2: 0 } : { c1: a, c2: a + n - 1, r1: 0, r2: 0 });
      return pieces(text).map((r) => { const g = parseRange(r); return { ...op, at: placeAs(axis, g[k1], op.at), count: g[k2] - g[k1] + 1 }; });
    }
    case "table.add": case "table.update": return op.range == null ? [op] : [{ ...op, range: refs(op.range) }];
    case "sort": {
      const key = (c) => { const i = index(placeOf("cols", c)); if (i == null) lost("the column it was sorted by was deleted meanwhile"); return placeAs("cols", i, c); };
      const n = op.range != null ? { ...op, range: refs(op.range) } : { ...op };
      if (rows) return [n];
      if (Array.isArray(op.by)) n.by = op.by.map((b) => ({ ...b, col: key(b.col) }));
      if (op.col != null) n.col = key(op.col);
      return [n];
    }
    case "filter.set": case "filter.clear": case "pivot.add": case "pivot.update": case "chart.add": case "chart.update": {
      const n = { ...op };
      if (op.at != null) { const p = parseAddr(String(op.at)); if (p) n.at = spot(op.at) ?? (op.op.startsWith("chart.") ? addr(rows ? at : p.r, rows ? p.c : at) : lost("the cells it was about were deleted meanwhile")); }
      if (!rows && op.col != null && op.op.startsWith("filter.")) { const i = index(placeOf("cols", op.col)); if (i == null) return []; n.col = placeAs("cols", i, op.col); }
      return [n];
    }
    default: return [op];
  }
}
