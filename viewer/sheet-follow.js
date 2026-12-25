// OpenRender sheets: an edit made on a sheet whose rows, columns or tab names someone else changed meanwhile goes to
// where its cells are now. Shared by the server (an edit that was on its way, or kept while the server was away) and the
// page (its undo steps, what it copied).
//
// The moves of a sheet are a list, oldest first (lib/sheets.mjs keeps it), each one as the sheet was right before it:
//   {seq, client, by?, sheet, axis, at, count}    rows or columns put in, or taken out (count < 0); at counts from 0
//   {seq, client, by?, sheet, axis, at, count, to, undo?}   rows or columns moved, in front of the one at to. undo: put back
//                 there by an Undo, next to the ones they were next to (carryRuns)
//   {seq, client, by?, sheet, from, to}           a tab given another name
//   {seq, client, by?, sheet, at, count, c1, c2, order}    rows sorted: the one now at at + i was at at + order[i]
//   {seq, client, by?, sheet, of}                a tab copied from another one, with the rows that one had then
//   {seq, client, by?, sheet, back: true}        a deleted tab put back as its page had it
//   {seq, restored}                               a version put back: nothing says where a cell from before it is now
//   batch: the id of the edit that moved them (save-queue.js)
//   mine: [...]   on a move whose own edit had to follow others: what it was to the page that made it. refused: that
//                 edit was turned down, so what the page did after it is about a sheet that never was
// by: the page that made an edit, where another one sent it (it was kept while its own page was closed).
//
// An edit says what it was made on: {seq, run, by: [pages], also?}: the sheet up to seq, and everything these pages did
// after. also: {batch id: [moves]}, edits of an earlier visit that its page took over, as they are on its sheet: a request
// for one that was still on its way can come in with the old page's name on it.

import { inBook, parseAddr, parseRange, addr, colName, colIndex, rangeText, shiftFormula, moveFormula, renameSheetIn, rewriteRefs, refTokenText, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { shiftIndex, shiftRangeText, shiftSteps, carryShift, carrySort, carryHeld, isOrder, widthOf, carryRuns, movedPieces, moveBack, shiftView, takeInRows, grewPast } from "./sheet-ops.js";
import { partsOf } from "./save-queue.js";

export class Lost extends Error {}      // the edit can't be placed; its message says why, for the person
const lost = (m) => { throw new Lost(m); };
const MEANWHILE = { rows: "rows", cols: "columns" };

const isShift = (m) => m.axis != null;
const isSort = (m) => m.order != null;
const isRename = (m) => m.axis == null && m.order == null && m.to != null;
const one = (m) => (m.back ? { sheet: m.sheet, back: true } : m.of != null ? { sheet: m.sheet, of: m.of } : isSort(m) ? { sheet: m.sheet, at: m.at, count: m.count, c1: m.c1, c2: m.c2, order: m.order, ...(m.follow ? { follow: true } : {}) } : m.axis != null ? { sheet: m.sheet, axis: m.axis, at: m.at, count: m.count, ...(m.to != null ? { to: m.to } : {}), ...(m.undo ? { undo: true } : {}), ...(m.grew ? { grew: m.grew } : {}) } : { sheet: m.sheet, from: m.from, to: m.to });

const inverse = (order) => { const to = []; order.forEach((from, i) => { to[from] = i; }); return to; };
// What takes these moves back.
const undone = (moves) => moves.filter((m) => isShift(m) || isSort(m)).reverse().map((m) => (isSort(m) ? { ...m, order: inverse(m.order) } : m.to != null ? { ...m, ...moveBack(m.at, m.count, m.to) } : { ...m, count: -m.count }));
const asUndo = (m) => ({ op: "undo.sort", sheet: m.sheet, at: m.at, c1: m.c1, c2: m.c2, order: inverse(m.order), ...(m.follow ? { follow: true } : {}) });
const asSort = (op) => ({ sheet: op.sheet, at: op.at, count: op.order.length, c1: op.c1, c2: op.c2, order: inverse(op.order), ...(op.follow ? { follow: true } : {}) });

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
  // It came back, or got its name, as the one who did it has it: what was moved in it before is not in it.
  if (m.sheet === o.sheet && (o.back || (isRename(m) && isRename(o)))) return { own: [o], moves: m.back ? [m] : [] };
  if (m.sheet === o.sheet && m.back) lost("its tab was deleted and put back meanwhile");
  if (o.of === m.sheet && (isShift(m) || isSort(m))) return { own: [o], moves: [m, { ...m, sheet: o.sheet }] };
  if (m.sheet === o.sheet && isSort(m) && isSort(o) && m.at < o.at + o.count && o.at < m.at + m.count && m.c1 <= o.c2 && o.c1 <= m.c2) lost("its rows were sorted another way meanwhile");
  if (m.sheet === o.sheet && isSort(m) && isShift(o)) { const r = carrySort(o, asUndo(m)); return { own: r.moves, moves: r.ops.map(asSort) }; }
  if (m.sheet === o.sheet && isShift(m) && isSort(o)) { const r = carrySort(m, asUndo(o)); return { own: r.ops.map(asSort), moves: r.moves }; }
  if (!isShift(m) || !isShift(o) || m.sheet !== o.sheet) return { own: [o], moves: [m] };
  if (m.axis !== o.axis) return { own: [grewPast(o, m)], moves: [grewPast(m, o)] };
  const r = m.to == null && o.to == null ? carryShift(m, o) : carryRuns(m, o.undo ? { ...o, op: "undo.move" } : o);          // (as followOps places the op itself)
  return { own: r.ops.map((x) => one({ ...o, to: null, ...x })), moves: r.moves };
}

// What a page says it moved, as far as it can be so.
const within = (n, max) => Number.isInteger(n) && n >= 0 && n < max;
const fits = (m) => (m.back === true || typeof m.of === "string" || typeof m.to === "string" || (within(m.at, MAX_ROWS) && (isSort(m)
  ? isOrder(m.order) && m.order.length === m.count && within(m.c2, MAX_COLS) && within(m.c1, m.c2 + 1)
  : /^(rows|cols)$/.test(m.axis) && Number.isInteger(m.count) && m.count && Math.abs(m.count) <= MAX_ROWS && (m.to == null || (m.count > 0 && within(m.to, MAX_ROWS + 1))))));
const fit = (moves) => (Array.isArray(moves) ? moves : []).filter((m) => m && typeof m.sheet === "string" && fits(m));

// What others moved after `seq`, as it is on top of what the pages in `by` did since: in this order it brings a page that
// read the sheet at seq, and went on by itself, to where everything is now. null: a version was put back in between.
// Throws Lost when both sorted the same rows.
export function othersSince(log, { seq, by, also }) {
  let others = [];
  const took = new Set();
  for (const e of log) {
    if (e.seq <= seq) continue;
    if (e.restored) return null;
    const mine = also && typeof e.batch === "string" && Object.hasOwn(also, e.batch) ? (took.has(e.batch) ? [] : fit(also[e.batch])) : null;
    if (mine) took.add(e.batch);
    const own = mine || (e.mine ? e.mine : e.sheet != null ? [one(e)] : []);
    if (mine || by.includes(e.by ?? e.client)) {
      if (e.refused) others = [...undone(own), ...others];
      else others = cross(others, own).moves;
    } else if (e.sheet != null) others.push(one(e));
  }
  return others;
}

// The moves in a run of ops, as they were asked for. idOf: a sheet's id from its id or name.
const shiftOf = (op, idOf) => {
  const m = /^(rows|cols)\.(insert|delete)$/.exec(op.op);
  if (m) { const n = op.count == null ? 1 : Number(op.count), at = placeOf(m[1], op.at); return !(Number.isInteger(at) && at >= 0 && Number.isInteger(n) && n > 0 && n <= 100000) ? null : { sheet: idOf(op.sheet), axis: m[1], at, count: m[2] === "insert" ? n : -n }; }
  const v = /^(rows|cols)\.move$/.exec(op.op);
  if (v || op.op === "undo.move") {
    const axis = v ? v[1] : op.axis, at = v ? placeOf(axis, op.at) : op.at, count = v && op.count == null ? 1 : Number(op.count), to = v ? placeOf(axis, op.to) : op.to;
    return /^(rows|cols)$/.test(axis) && [at, count, to].every((x) => Number.isInteger(x) && x >= 0) && count && count <= 100000 && (to < at || to > at + count) ? { sheet: idOf(op.sheet), axis, at, count, to, ...(v ? {} : { undo: true }) } : null;
  }
  if ((op.op === "sort" || op.op === "undo.sort") && isOrder(op.order)) { if (![op.at, op.c1, op.c2].every((x) => Number.isInteger(x) && x >= 0)) return null; const s = { ...op, sheet: idOf(op.sheet) }; return op.op === "sort" ? one({ ...s, count: s.order.length }) : asSort(s); }
  if (op.op === "sheet.rename") return { sheet: idOf(op.sheet), to: String(op.name) };
  if (op.op === "sheet.duplicate") return typeof op.id === "string" ? { sheet: op.id, of: idOf(op.sheet) } : null;
  if (op.op === "undo.deleted") return { sheet: op.sheet, back: true };
  return op.op === "undo.shift" && /^(rows|cols)$/.test(op.axis) && Number.isInteger(op.at) && Number.isInteger(op.count) && op.count ? { sheet: idOf(op.sheet), axis: op.axis, at: op.at, count: op.count } : null;
};
export const shiftsOf = (ops, book) => ops.map((op) => shiftOf(op, idsIn(book))).filter(Boolean);
const idsIn = (book) => (ref) => (ref == null ? book.sheets[0]?.id : book.sheets.find((s) => s.id === ref)?.id ?? book.sheets.find((s) => s.name.toLowerCase() === String(ref).toLowerCase())?.id ?? ref);

// A row number (from 1), a column's letter or number (from 1) -> from 0; and back, the way it was given.
const placeOf = (axis, v) => (axis === "cols" && typeof v === "string" && !/^\d+$/.test(v) ? colIndex(v.replace(/\$/g, "").toUpperCase()) : Number(v) - 1);
const placeAs = (axis, i, was) => (axis === "cols" && typeof was === "string" && !/^\d+$/.test(was) ? colName(i) : i + 1);

// Edits an earlier visit left that are still to be sent (save-queue.js's batches), as they are on the sheet just read
// ({seq, run, moves, book}): from here on they are this page's own, made on that. One that can't be told a place is {op:
// "lost", why, ops}: the server says no to it, and the ones after it are as if it had never been.
// -> also, for what this page does next (above), or null. Cells whose words have no place any more are added to gone: the
// server never hears of those, so the page has to say so.
export function rebase(batches, now, page, gone = []) {
  const log = [...(now.moves || [])], also = {};
  // A page's edits go in one after the other: with a later one in the list of moves, the ones before it are in as well (or
  // were refused, as the server then says).
  const answered = new Set(log.map((e) => e.batch)), done = new Map(), key = (b) => b.on?.by?.[0];
  let i = 0;
  for (const b of batches) for (const id of [...(b.parts || []).map((p) => p.id), b.id]) { i++; if (answered.has(id)) done.set(key(b), i); }
  i = 0;
  for (const b of batches) {
    const on = b.on || { seq: now.seq, run: now.run, by: [page] }, own = { seq: Infinity, client: page, by: on.by?.[0] };
    // It went through after all: the sheet just read has it.
    if (log.some((e) => e.batch === b.id && !e.refused)) { i += (b.parts?.length || 0) + 1; b.ops = []; b.parts &&= b.parts.map((p) => ({ ...p, n: 0 })); continue; }
    const out = [];
    let at = 0;
    for (const p of b.parts || [{ id: b.id, n: b.ops.length }]) {
      let ops = b.ops.slice(at, (at += p.n));
      const n = b.parts ? ++i : i + 1;
      const there = log.find((e) => e.batch === p.id);      // the server's answer about it was lost
      if (there) { out.push({ id: p.id, ops: there.refused ? [{ op: "lost", why: "there is no telling where its cells are now", ops }] : [] }); continue; }
      if (n < (done.get(key(b)) || 0)) { out.push({ id: p.id, ops: [] }); continue; }
      const asked = shiftsOf(ops, now.book);
      try {
        const moves = on.run === now.run && on.seq >= (now.from || 0) ? othersSince(log, on) : null;
        if (!moves) lost("too much was changed in this sheet since, so there is no telling where it belongs now");
        const r = followOps(ops, moves, now.book), list = shiftsOf(ops = r.ops, now.book);
        gone.push(...r.gone);
        if (list.length) { also[p.id] = list; if (p.id !== b.id) also[b.id] = [...(also[b.id] || []), ...list]; }
        if (asked.length) log.push(...(list.length ? list : [{}]).map((m, i) => ({ ...own, ...m, mine: i ? [] : asked })));
      } catch (e) {
        if (!(e instanceof Lost)) throw e;
        ops = [{ op: "lost", why: e.message, ops }];
        if (asked.length) log.push({ ...own, mine: asked, refused: true });
      }
      out.push({ id: p.id, ops });
    }
    b.ops = out.flatMap((p) => p.ops);
    if (b.parts) b.parts = out.map((p) => ({ id: p.id, n: p.ops.length }));
    i++;
    b.on = { seq: now.seq, run: now.run, by: [page], ...(Object.keys(also).length ? { also: { ...also } } : {}) };
  }
  return Object.keys(also).length ? also : null;
}

// Their ops, edit by edit, to show on the sheet: not the ones that are lost.
export const stillToSend = (batches) => batches.flatMap((b) => partsOf(b.parts ? b : { ...b, parts: [{ id: b.id, n: b.ops.length }] }).map((p) => p.ops)).filter((ops) => ops.length && ops[0].op !== "lost");

// Edits given up, and the ones made after them, still to be sent: those are made as if the first had never been.
// -> the cells whose words have no place then.
export function never(refused, batches, book) {
  let moves = undone(refused.flatMap((b) => shiftsOf(b.ops, book)));
  const gone = [];
  for (const b of moves.length ? batches : []) {
    if (b.unit?.sent) continue;
    const parts = [];
    let at = 0;
    for (const p of b.parts || [{ id: b.id, n: b.ops.length }]) {
      let ops = b.ops.slice(at, (at += p.n));
      try { const r = followOps(ops, moves, book); ops = r.ops; moves = r.moves; for (const a of r.gone) gone.push(a); } catch (e) {
        if (!(e instanceof Lost)) throw e;
        ops = [{ op: "lost", why: e.message, ops }];
      }
      parts.push({ id: p.id, ops });
    }
    b.ops = parts.flatMap((p) => p.ops);
    if (b.parts) b.parts = parts.map((p) => ({ id: p.id, n: p.ops.length }));
  }
  return gone;
}

// ops, made before `moves` (othersSince), as they are after them -> {ops, gone: [the cells whose words have no place any
// more], moves: the moves as they are after the ops}. book: the workbook as it is now. Throws Lost when an edit can't be told a place.
export function followOps(ops, moves, book) {
  return moves.length ? inBook(book, () => followAll(ops, moves, book)) : { ops, gone: [], moves };
}
function followAll(ops, moves, book) {
  // what the tabs were called before the moves
  const names = new Map(book.sheets.map((s) => [s.id, s.name]));
  for (const m of moves.slice().reverse()) if (isRename(m)) names.set(m.sheet, m.from);
  const idOf = idsIn({ sheets: [...names].map(([id, name]) => ({ id, name })) });
  const out = [], gone = [];
  for (const op of ops) {
    const called = new Map(names);
    let mine = [op.sheet != null && typeof op.sheet === "string" ? { ...op, sheet: idOf(op.sheet) } : op];
    for (const m of moves) {
      const ctx = { m, names: called, idOf: (ref) => idsIn({ sheets: [...called].map(([id, name]) => ({ id, name })) })(ref), gone };
      mine = past(mine, [m], ctx);
      if (isRename(m)) called.set(m.sheet, m.to);
    }
    out.push(...mine);
    const own = shiftOf(op, idOf);
    if (own) moves = cross(moves, [own]).moves;
    if (op.op === "sheet.rename") names.set(idOf(op.sheet), String(op.name));
    if (own?.of) names.set(op.id, String(op.name || `${names.get(own.of)} copy`));
  }
  return { ops: out, gone, moves };
}

// Ops, one after the other, past moves: one that moves rows itself changes what the moves are to the next (an op that came
// apart into two of them, say).
function past(ops, moves, ctx) {
  const out = [];
  for (const op of ops) {
    let mine = [op];
    for (const m of moves) mine = mine.length === 1 ? followOp(mine[0], { ...ctx, m }) : past(mine, [m], ctx);
    out.push(...mine);
    const own = ops.length > 1 && shiftOf(op, ctx.idOf);
    if (own) moves = cross(moves, [own]).moves;
  }
  return out;
}
function followOp(op, { m, names, idOf, gone }) {
  if (m.of) return [op];
  if (m.back) { if (op.op !== "undo.deleted" && [op.sheet, op.fromSheet].some((s) => s != null && idOf(s) === m.sheet)) lost("its tab was deleted and put back meanwhile"); return [op]; }
  const name = m.from ?? names.get(m.sheet);
  if (name == null) return [op];
  if (isSort(m)) return followSort(op, m, idOf, names);
  if (op.op.startsWith("undo.")) {
    const step = { undo: [op] };
    shiftSteps({ book: { sheets: [...names].map(([id, n]) => ({ id, name: n })) } }, [step], m);
    return step.undo;
  }
  const sid = op.sheet != null ? idOf(op.sheet) : [...names.keys()][0], here = names.get(sid) ?? "";
  // (rows put in over a total that counted them, or columns before one: a range that ends right there takes them in, takeInRows)
  const formula = (f, at = here) => (isRename(m) ? renameSheetIn(f, name, m.to) : m.grew && isShift(m) && m.count > 0 && m.to == null ? takeInRows(shiftFormula(f, { sheet: name, axis: m.axis, at: m.at, count: m.count, here: at }), name, at, m.at, m.count, false, m.grew) : shiftFormula(f, { sheet: name, axis: m.axis, at: m.at, count: m.count, to: m.to, here: at }));
  // Cells named in an op, as in "A1:B4" or "Data!A1:A9,Data!C1:C9": what a formula with them would become.
  const refs = (t, at = here) => { const r = formula(`=${t}`, at).slice(1); if (r.includes("#REF!") && !String(t).includes("#REF!")) lost(`the cells it was about were deleted meanwhile`); return r; };
  const value = (v) => (typeof v === "string" && v.startsWith("=") && v.length > 1 ? formula(v) : v && typeof v === "object" && typeof v.f === "string" ? { ...v, f: formula(v.f) } : v);

  // ---------- what names cells by what is written in the op, on any sheet
  if (op.op === "cells.set" && Array.isArray(op.values)) op = { ...op, values: op.values.map((row) => (Array.isArray(row) ? row.map(value) : row)) };
  if (op.op === "cells.put" && op.cells) op = { ...op, cells: Object.fromEntries(Object.entries(op.cells).map(([a, c]) => [a, value(c)])) };
  if (op.op === "sheet.add" && op.data?.cells) op = { ...op, data: { ...op.data, cells: Object.fromEntries(Object.entries(op.data.cells).map(([a, c]) => [a, value(c)])) } };
  if (/^chart\./.test(op.op) && op.range != null) op = { ...op, range: refs(op.range) };
  if (op.op === "name.set" && op.ref != null) op = { ...op, ref: String(op.ref).startsWith("=") ? formula(op.ref) : refs(op.ref) };
  if (/^pivot\./.test(op.op)) for (const k of ["from", "range"]) if (op[k] != null) op = { ...op, [k]: refs(op[k]) };
  if (!isShift(m)) return [op];

  // ---------- what is at a place on the sheet that moved
  const { axis, at, count, to: goal = null } = m, rows = axis === "rows", k = rows ? "r" : "c", k1 = `${k}1`, k2 = `${k}2`;
  const index = (i) => shiftIndex(i, at, count, goal), what = MEANWHILE[axis];
  // The rows a list names (from 1), where they are now.
  const listed = (list) => list.map((r) => { const i = rows ? index(Number(r) - 1) : Number(r) - 1; if (i == null) lost("rows it was about were deleted meanwhile"); return i + 1; });
  // The lines lo to hi where they are now, in stretches that stay together: [{i: how far from lo, to, n}].
  const stretches = (lo, hi) => {
    const cuts = [...new Set([lo, at, at + Math.abs(count), goal].filter((i) => i != null && i >= lo && i <= hi))].sort((a, b) => a - b), out = [];
    cuts.forEach((a, j) => {
      const to = index(a), n = (cuts[j + 1] ?? hi + 1) - a, last = out.at(-1);
      if (to == null) return;
      if (last && last.to + last.n === to && last.i + last.n === a - lo) last.n += n; else out.push({ i: a - lo, to, n });
    });
    return out;
  };
  const spot = (a) => { const p = parseAddr(String(a)); if (!p) return a; const i = index(p[k]); return i == null ? null : addr(rows ? i : p.r, rows ? p.c : i); };
  // A block that has to stay whole: moved, or lost when something went in or out in the middle of it.
  const whole = (text, why) => {
    const g = parseRange(String(text));
    if (!g) return text;
    const [x, more] = stretches(g[k1], g[k2]);
    if (!x || more || x.n !== g[k2] - g[k1] + 1) lost(`${why} changed meanwhile: ${what} were ${goal != null ? "moved" : count > 0 ? "added" : "deleted"} in it`);
    return rangeText({ ...g, [k1]: x.to, [k2]: x.to + x.n - 1 });
  };
  // a block pasted with its cells (op.cells) needs nothing from where it came from
  if (op.op === "cells.copy" && !op.cells && idOf(op.fromSheet ?? op.sheet) === m.sheet) {
    const n = { ...op, from: rows && op.fromRows ? op.from : whole(op.from, "the block that was copied"), ...(Array.isArray(op.fromRows) ? { fromRows: listed(op.fromRows) } : {}) };
    if (rows && Array.isArray(op.skip)) n.skip = op.skip.map((r) => index(Number(r) - 1)).filter((i) => i != null).map((i) => i + 1);
    if (sid !== m.sheet) return [n];
    return [{ ...n, ...target(op) }];
  }
  if (sid !== m.sheet) return [op];
  // Where a pasted block goes: all of it has to be there still. With toRows each row has its own place.
  function target(was) { return !Array.isArray(was.toRows) ? { to: placed(was) } : { to: rows ? was.to : placed({ ...was, fromRows: [1] }), toRows: listed(was.toRows) }; }
  function placed(was) {
    const f = parseRange(String(was.from)), to = String(was.to), p = parseRange(to) || null;
    if (!f || !p) return was.to;
    const h = Array.isArray(was.fromRows) && !was.cut ? was.fromRows.length : f.r2 - f.r1 + 1 - (Array.isArray(was.skip) && !was.cut ? was.skip.filter((r) => r - 1 >= f.r1 && r - 1 <= f.r2).length : 0);
    const g = to.includes(":") ? p : { r1: p.r1, c1: p.c1, r2: p.r1 + Math.max(1, h) - 1, c2: p.c1 + f.c2 - f.c1 };
    const now = whole(rangeText(g), "the place it was pasted in");
    return to.includes(":") ? now : now.split(":")[0];
  }
  // A block in the pieces it is in now: what others put in the middle of it isn't part of it.
  const pieces = (text) => {
    const g = parseRange(String(text));
    if (!g) return [text];
    if (goal != null) return movedPieces(rangeText(g), axis, at, count, goal);
    const r = shiftRangeText(rangeText(g), axis, at, count);
    if (r == null) return [];
    if (count > 0 && at > g[k1] && at <= g[k2] && r !== rangeText(g)) return [rangeText({ ...g, [k2]: at - 1 }), rangeText({ ...g, [k1]: at + count, [k2]: g[k2] + count })];
    return [r];
  };

  switch (op.op) {
    case "cells.set": {
      const p = parseAddr(String(op.at));
      if (!p || !Array.isArray(op.values)) return [op];
      const size = rows ? op.values.length : widthOf(op.values);
      const lose = (i) => { for (const [r, c, v] of rows ? op.values[i].map((x, c) => [i, c, x]) : op.values.map((row, r) => [r, i, row[i]])) if (v != null && v !== "") gone.push(addr(op.rows ? op.rows[r] - 1 : p.r + r, p.c + c)); };
      if (rows && Array.isArray(op.rows)) {
        const left = op.rows.map((r, i) => [index(Number(r) - 1), i]).filter(([to, i]) => to != null || lose(i));
        return left.length ? [{ ...op, rows: left.map(([to]) => to + 1), values: left.map(([, i]) => op.values[i]) }] : [];
      }
      const parts = size ? stretches(p[k], p[k] + size - 1) : [];
      for (let i = 0, j = 0; i < size; i++) { while (parts[j] && i >= parts[j].i + parts[j].n) j++; if (!parts[j] || i < parts[j].i) lose(i); }
      if (parts.length === 1 && parts[0].n === size) return [{ ...op, at: addr(rows ? parts[0].to : p.r, rows ? p.c : parts[0].to) }];
      return parts.map((g) => ({ ...op, at: addr(rows ? g.to : p.r, rows ? p.c : g.to), values: rows ? op.values.slice(g.i, g.i + g.n) : op.values.map((r) => r.slice(g.i, g.i + g.n)) }));
    }
    // rows (0-based) and the columns each had something in go where they are now; a row gone, nothing grows for it
    case "ranges.grow": {
      if (!Array.isArray(op.rows)) return [op];
      if (!rows) return [{ ...op, rows: op.rows.map(([r, cs]) => [r, Array.isArray(cs) ? cs.map((c) => index(c)).filter((c) => c != null) : cs]) }];
      const left = op.rows.map(([r, cs]) => [index(r), cs]).filter(([r]) => r != null);
      return left.length ? [{ ...op, rows: left, ...(Array.isArray(op.written) ? { written: op.written.map((r) => index(r)).filter((r) => r != null) } : {}) }] : [];
    }
    case "cells.put": {
      const cells = {};
      for (const [a, c] of Object.entries(op.cells || {})) { const to = spot(a); if (to != null) cells[to] = c; else if (c && (c.f || (c.v != null && c.v !== ""))) gone.push(a); }
      return Object.keys(cells).length ? [{ ...op, cells }] : [];
    }
    case "cols.fit": { const ranges = Array.isArray(op.ranges) ? op.ranges.flatMap(pieces) : []; return ranges.length ? [{ ...op, ranges }] : []; }
    case "cells.clear": case "cells.format": return pieces(op.range).map((range) => ({ ...op, range }));
    case "cells.borders": case "merge": case "unmerge": case "cf.add": case "protect.range": {
      const r = shiftRangeText(String(op.range), axis, at, count, goal);
      return r == null ? [] : [{ ...op, range: op.op === "cf.add" && m.grew && count > 0 && goal == null ? takeInRows(r, name, name, at, count, true, m.grew) : r }];
    }
    case "cells.fill": {
      // With its rows named one by one, the rows in from and to only say which way it goes.
      if (Array.isArray(op.fromRows) || Array.isArray(op.toRows)) return [{ ...op, ...(rows ? {} : { from: whole(op.from, "the cells it was filled from"), to: whole(op.to, "the cells it filled") }), ...(op.fromRows ? { fromRows: listed(op.fromRows) } : {}), ...(op.toRows ? { toRows: listed(op.toRows) } : {}) }];
      if (goal != null) return [{ ...op, from: whole(op.from, "the cells it was filled from"), to: whole(op.to, "the cells it filled"), ...(Array.isArray(op.skip) && rows ? { skip: listed(op.skip) } : {}) }];
      const from = whole(op.from, "the cells it was filled from"), to = shiftRangeText(String(op.to), axis, at, count);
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
    case "cells.copy": return [{ ...op, ...target(op) }];
    case "rows.insert": case "rows.delete": case "cols.insert": case "cols.delete": case "rows.move": case "cols.move": {
      const own = shiftOf(op, idOf);
      if (!own || own.axis !== axis) return [op];
      return pair(m, own).own.map((o, i, all) => {
        const { to: was, id, ...rest } = op;
        return { ...rest, ...(id && all.length === 1 && Math.abs(o.count) === Math.abs(own.count) ? { id } : {}), op: `${axis}.${o.to != null ? "move" : o.count > 0 ? "insert" : "delete"}`, at: placeAs(axis, o.at, op.at), count: Math.abs(o.count), ...(o.to != null ? { to: placeAs(axis, o.to, was) } : {}) };
      });
    }
    case "rows.group": case "cols.group": case "rows.ungroup": case "cols.ungroup":
    case "rows.resize": case "cols.resize": case "rows.hide": case "cols.hide": {
      if (!op.op.startsWith(axis)) return [op];
      const a = placeOf(axis, op.at), n = op.count == null ? 1 : Number(op.count);
      const text = rangeText(rows ? { r1: a, r2: a + n - 1, c1: 0, c2: 0 } : { c1: a, c2: a + n - 1, r1: 0, r2: 0 });
      return pieces(text).map((r, i) => { const g = parseRange(r), { id, ...rest } = op; return { ...rest, ...(id && !i ? { id } : {}), at: placeAs(axis, g[k1], op.at), count: g[k2] - g[k1] + 1 }; });
    }
    case "rows.fold": case "cols.fold": {
      if (!op.op.startsWith(axis) || op.at == null) return [op];
      const i = index(placeOf(axis, op.at));
      return i == null ? [] : [{ ...op, at: placeAs(axis, i, op.at) }];
    }
    case "cells.replace": {
      if (op.range == null && op.skip == null) return [op];
      const n = { ...op };
      if (op.range != null) { n.range = [op.range].flat().flatMap(pieces); if (!n.range.length) return []; if (n.range.length === 1 && !Array.isArray(op.range)) n.range = n.range[0]; }
      if (rows && Array.isArray(op.skip)) n.skip = op.skip.map((r) => index(Number(r) - 1)).filter((i) => i != null).map((i) => i + 1);
      return [n];
    }
    case "source.add": return [{ ...op, at: spot(op.at) ?? lost("the place it was to fill was deleted meanwhile") }];
    case "view.add": case "view.update": {
      if (rows) return [op];
      const at2 = (list) => list.flatMap((x) => { const i = index(placeOf("cols", x?.col)); return i == null ? [] : [{ ...x, col: placeAs("cols", i, x.col) }]; });
      return [{ ...op, ...(Array.isArray(op.filters) ? { filters: at2(op.filters) } : {}), ...(Array.isArray(op.sort) ? { sort: at2(op.sort) } : {}), ...(op.tables && typeof op.tables === "object" ? { tables: shiftView({ tables: op.tables }, m).tables } : {}) }];
    }
    case "table.add": case "table.update": return op.range == null ? [op] : [{ ...op, range: refs(op.range) }];
    case "sort": {
      if (isOrder(op.order)) return pair(m, shiftOf(op, idOf)).own.map((o) => ({ ...op, at: o.at, c1: o.c1, c2: o.c2, order: o.order }));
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
    case "freeze": return [op[axis] > at ? { ...op, [axis]: Math.min(rows ? 100 : 26, Math.max(at, op[axis] + count)) } : op];      // as frozen rows go along in shiftSheet
    default: return [op];
  }
}

// The same after someone sorted rows: what was about a row goes with it, also its own formulas, as they do in a sort.
// What is about an area (a chart's cells, a filter, a table) stays with the area.
function followSort(op, m, idOf, names) {
  const { at, count, c1, c2 } = m, to = inverse(m.order);
  const on = (ref) => idOf(ref ?? names.keys().next().value) === m.sheet;
  const carried = (o, after) => (o.held ? { ...o, held: carryHeld(o.held, [m], after, op, names) } : o);
  const inRows = (r) => r >= at && r < at + count, inside = (r, c) => inRows(r) && c >= c1 && c <= c2;
  const goes = (r) => (inRows(r) ? at + to[r - at] : r);
  // A tab put back by an undo: a cell of the sorted rows that its formulas read alone is read where that row went (it
  // wasn't there to stop the sort, as a formula reading it would have); a range keeps its cells.
  if (op.op === "undo.deleted" && op.data?.cells && names.get(m.sheet) != null) {
    const name = String(names.get(m.sheet)).toLowerCase();
    const follow = (f) => rewriteRefs(f, (t) => {
      if (t.kind !== "cell" || t.sheetTo != null || String(t.sheet ?? "").toLowerCase() !== name || !inside(t.parts[0].r, t.parts[0].c) || goes(t.parts[0].r) === t.parts[0].r) return undefined;
      return refTokenText({ ...t, parts: [{ ...t.parts[0], r: goes(t.parts[0].r) }] });
    });
    const cells = Object.fromEntries(Object.entries(op.data.cells).map(([a, c]) => [a, typeof c?.f === "string" ? { ...c, f: follow(c.f) } : c]));
    return [{ ...op, data: { ...op.data, cells } }];
  }
  // A sort whose formulas elsewhere followed their rows (follow): a formula written meanwhile, before this edit heard of
  // it, reading one cell or one row of the sorted rows, follows that row too, as the ones already there did.
  if (m.follow && names.get(m.sheet) != null && (op.op === "cells.set" || op.op === "cells.put")) {
    const low = String(names.get(m.sheet)).toLowerCase(), opSheet = idOf(op.sheet ?? names.keys().next().value), own = String(names.get(opSheet) ?? "").toLowerCase();
    const follow = (f) => rewriteRefs(f, (t) => {
      if (t.sheetTo != null || String(t.sheet ?? own).toLowerCase() !== low) return undefined;
      const ps = t.parts, r = ps[0]?.r;
      if (r == null || !inRows(r) || !ps.every((q) => q.r === r && q.c != null && q.c >= c1 && q.c <= c2) || goes(r) === r) return undefined;
      return refTokenText({ ...t, parts: ps.map((q) => ({ ...q, r: goes(r) })) });
    });
    // (a cell of the sorted rows themselves goes with its row below, its formula moved with it)
    const fv = (v, r, c) => (opSheet === m.sheet && inside(r, c) ? v : typeof v === "string" && v.startsWith("=") && v.length > 1 ? follow(v) : v && typeof v === "object" && typeof v.f === "string" ? { ...v, f: follow(v.f) } : v);
    const p0 = op.op === "cells.set" ? parseAddr(String(op.at)) : null;
    if (op.op === "cells.set" && p0 && Array.isArray(op.values) && !Array.isArray(op.rows)) op = { ...op, values: op.values.map((row, i) => (Array.isArray(row) ? row.map((v, j) => fv(v, p0.r + i, p0.c + j)) : row)) };
    if (op.op === "cells.put" && op.cells) op = { ...op, cells: Object.fromEntries(Object.entries(op.cells).map(([a, v]) => { const q = parseAddr(a); return [a, q ? fv(v, q.r, q.c) : v]; })) };
  }
  if (op.op !== "cells.copy" && !on(op.sheet)) return [carried(op, [m])];
  const moved = (v, d) => (!d ? v : typeof v === "string" && v.startsWith("=") && v.length > 1 ? moveFormula(v, d, 0) : v && typeof v === "object" && typeof v.f === "string" ? { ...v, f: moveFormula(v.f, d, 0) } : v);
  const placed = (cells) => Object.fromEntries(Object.entries(cells).map(([a, v]) => { const p = parseAddr(a); return p && inside(p.r, p.c) ? [addr(goes(p.r), p.c), moved(v, goes(p.r) - p.r)] : [a, v]; }));
  // Some of the sorted rows are in the range, and some are not.
  const part = (g) => g.r1 < at + count && g.r2 >= at && g.c1 <= c2 && g.c2 >= c1 && !(g.r1 <= at && g.r2 >= at + count - 1);
  const block = (text) => {
    const g = parseRange(String(text));
    if (!g || !part(g)) return text;
    if (g.r1 !== g.r2 || g.c1 < c1 || g.c2 > c2) lost("the rows were sorted meanwhile");
    return rangeText({ ...g, r1: goes(g.r1), r2: goes(g.r1) });
  };
  // The rows a list names (from 1), for something in the columns a to b.
  const listed = (list, a, b) => {
    if (!Array.isArray(list) || b < c1 || a > c2 || !list.some((r) => inRows(Number(r) - 1))) return list;
    if (a < c1 || b > c2) lost("the rows were sorted meanwhile");
    return list.map((r) => goes(Number(r) - 1) + 1);
  };
  // The rows a filter hid go on being left out.
  const hidden = (o) => (Array.isArray(o.skip) ? { ...o, skip: o.skip.map((r) => goes(Number(r) - 1) + 1).sort((x, y) => x - y) } : { ...o });
  switch (op.op) {
    // rows sorted meanwhile: a sort keeps every row where it is in the sheet, it only changes what is in them, so the row
    // under the data is still that row; what grows is worked out again where it is applied (growUnder: only a range
    // that still ends right above it, for a row that is data now), so a sort elsewhere on the tab never costs the growth
    case "ranges.grow": return [op];
    case "cells.set": {
      const p = parseAddr(String(op.at));
      if (!p || !Array.isArray(op.values)) return [op];
      if (Array.isArray(op.rows)) {
        const now = listed(op.rows, p.c, p.c + op.values.reduce((n, r) => Math.max(n, r.length), 1) - 1);
        return [{ ...op, rows: now, values: op.values.map((row, i) => row.map((v) => moved(v, now[i] - op.rows[i]))) }];
      }
      const runs = [];
      op.values.forEach((row, i) => {
        const r = p.r + i, d = goes(r) - r;
        if (!Array.isArray(row)) return;
        const a = inRows(r) ? Math.max(0, Math.min(row.length, c1 - p.c)) : row.length, b = inRows(r) ? Math.max(a, Math.min(row.length, c2 + 1 - p.c)) : row.length;
        for (const [from, end, by] of [[0, a, 0], [a, b, d], [b, row.length, 0]]) if (end > from) runs.push({ r: r + by, c: p.c + from, values: [row.slice(from, end).map((v) => moved(v, by))] });
      });
      runs.sort((x, y) => x.c - y.c || x.r - y.r);
      const out = [];
      for (const x of runs) { const l = out.at(-1); if (l && l.c === x.c && l.r + l.values.length === x.r) l.values.push(...x.values); else out.push(x); }
      return out.map((x) => ({ ...op, at: addr(x.r, x.c), values: x.values }));
    }
    case "cells.put": return [{ ...op, cells: placed(op.cells || {}) }];
    case "undo.sheet": { const side = (p) => (p?.cells ? { ...p, cells: placed(p.cells) } : p); return [{ ...op, was: side(op.was), now: side(op.now) }]; }
    case "cells.clear": case "cells.format": {
      const g = parseRange(String(op.range));
      if (!g || !part(g)) return [op];
      const out = [], r1 = Math.max(g.r1, at), r2 = Math.min(g.r2, at + count - 1), a = Math.max(g.c1, c1), b = Math.min(g.c2, c2);
      if (g.r1 < r1) out.push({ ...g, r2: r1 - 1 });
      if (g.r2 > r2) out.push({ ...g, r1: r2 + 1 });
      if (g.c1 < a) out.push({ r1, r2, c1: g.c1, c2: a - 1 });
      if (g.c2 > b) out.push({ r1, r2, c1: b + 1, c2: g.c2 });
      const rows = Array.from({ length: r2 - r1 + 1 }, (_, i) => goes(r1 + i)).sort((x, y) => x - y);
      let last = null;
      for (const r of rows) if (last && last.r2 === r - 1) last.r2 = r; else out.push((last = { r1: r, r2: r, c1: a, c2: b }));
      return out.map((x) => ({ ...op, range: rangeText(x) }));
    }
    case "cells.borders": case "merge": case "unmerge": return [{ ...op, range: block(op.range) }];
    case "cells.fill": if (op.fromRows || op.toRows) {
      const f = parseRange(String(op.from)), t = parseRange(String(op.to));
      if (!f || !t) return [op];
      return [{ ...op, ...(op.fromRows ? { fromRows: listed(op.fromRows, f.c1, f.c2) } : {}), ...(op.toRows ? { toRows: listed(op.toRows, t.c1, t.c2) } : {}) }];
    }
    for (const t of [op.from, op.to]) { const g = parseRange(String(t)); if (g && part(g)) lost("the rows were sorted meanwhile"); } return [hidden(op)];
    case "cells.copy": {
      const n = !op.cells && on(op.fromSheet ?? op.sheet) ? hidden(op) : { ...op }, f = parseRange(String(op.from)), p = parseRange(String(op.to));
      if (!f || !p) return [op];
      const here = !op.cells && on(op.fromSheet ?? op.sheet);
      if (here && op.fromRows) n.fromRows = listed(op.fromRows, f.c1, f.c2);
      if (on(op.sheet) && op.toRows) n.toRows = listed(op.toRows, p.c1, p.c1 + f.c2 - f.c1);
      else if (on(op.sheet)) n.to = String(op.to).includes(":") ? block(op.to) : block(rangeText({ r1: p.r1, c1: p.c1, r2: p.r1 + (op.fromRows ? op.fromRows.length - 1 : f.r2 - f.r1), c2: p.c1 + f.c2 - f.c1 })).split(":")[0];
      if (here && !op.fromRows) n.from = block(op.from);
      return [n];
    }
    case "cells.replace": {
      if (op.range == null) return [hidden(op)];
      const list = [op.range].flat();
      if (list.some((t) => { const g = parseRange(String(t)); return g && part(g) && (g.r1 !== g.r2 || g.c1 < c1 || g.c2 > c2); })) lost("the rows were sorted meanwhile");
      const out = list.map(block);
      return [{ ...hidden(op), range: Array.isArray(op.range) ? out : out[0] }];
    }
    case "rows.move": case "undo.move": return [op];       // whole rows, from one place to another
    case "rows.insert": case "rows.delete": case "undo.shift": case "undo.sort": case "sort": {
      const own = shiftOf(op, idOf);
      if (!own) return [op];
      const r = pair(m, own);
      return r.own.map((o) => (op.op === "sort" ? { ...op, at: o.at, c1: o.c1, c2: o.c2, order: o.order } : op.op === "undo.sort" ? { ...op, ...asUndo(o) } : op.op === "undo.shift" ? carried({ ...op, at: o.at, count: o.count }, r.moves) : { ...op, at: placeAs("rows", o.at, op.at), count: Math.abs(o.count) }));
    }
    default: return [op];
  }
}

// Undo steps {undo: ops}, the next one to undo last, after someone sorted: a step that can't be told a place goes, and the
// ones before it.
export function sortSteps(steps, m, book) {
  let moves = [m];
  for (let i = steps.length - 1; i >= 0 && moves.length; i--) {
    try { const r = followOps(steps[i].undo, moves, book); steps[i].undo = r.ops; moves = r.moves; } catch (e) {
      if (!(e instanceof Lost)) throw e;
      for (const s of steps.splice(0, i + 1)) s.toast?.remove();
    }
  }
}
// Where a row is after it.
export const rowAfter = (m, r) => (r >= m.at && r < m.at + m.count ? m.at + m.order.indexOf(r - m.at) : r);
