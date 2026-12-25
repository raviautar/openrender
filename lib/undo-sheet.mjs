// OpenRender: an agent's change to a sheet, taken back on the sheet as it is now. The undo list is the one
// viewer/sheet-ops.js makes for every batch (undo.sheet, undo.shift...; viewer/sheet-undo.js): it goes back field by
// field and leaves what someone changed since. Here that is said out loud: where a later edit sits on the same cell,
// row, chart or sheet, `ask` (lib/take-back.mjs) decides.
//
//   movedBy(model, undo, move)         the undo list after someone put in or took out rows or columns ({sheet, axis, at, count}),
//                                      moved some ({..., to}) or renamed a sheet ({sheet, from, to})
//   sortedIn(undo, sort)               whether someone's sort since moved cells the change has something to undo in
//   sortedBy(undo, sort)               the undo list with its cells where the sort put their rows; null when it can't
//                                      follow (rows the change put in or moved, a formula, more than cells)
//   planUndo(model, undo, ask, notes)  -> the ops to apply now. model is left as it is
//   undoBetween(before, after)         the undo list of a change only known by how the book was and became (a restore)
//   sheetPlaces(model, undo)           what the change touched

import { applySheetOps, shiftSteps, carryHeld, shiftRangeText, shiftIndex, SheetOpError } from "../viewer/sheet-ops.js";
import { diffSheet, diffBook, sheetSum, same } from "../viewer/sheet-undo.js";
import { inBook, parseAddr, parseRange, addr, colName, colIndex, rangeText, renameSheetIn, sheetRef } from "../viewer/sheet-formula.js";
import { renameInChart } from "../viewer/sheet-chart-range.js";

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// The undo list after someone else's move, as viewer/sheet-ops.js carries a page's own steps along with one: the list runs
// backwards through the change, so each op is where it is once the ones before it are done.
export function movedBy(model, undo, move) {
  const step = { undo };
  shiftSteps(model, [step], move);
  return step.undo;
}
// The same for a list kept in parts, oldest first: each part is put in its place.
export function partsMovedBy(model, parts, move) {
  const steps = parts.map((undo) => ({ undo }));
  shiftSteps(model, steps, move);
  steps.forEach((s, i) => { parts[i] = s.undo; });
}

// ---------- names and ids that mean another sheet by now

// A sort moves cells one by one, which an undo list can't follow.
export function sortedIn(undo, { sheet, at, count, c1, c2 }) {
  let moved = false;
  return undo.some((op) => {
    if (op.sheet !== sheet) return false;
    if (op.op === "undo.shift") { moved = true; return op.axis === "rows" && op.at < at + count && op.at + Math.abs(op.count) > at; }
    if (op.op === "undo.move") { moved = true; return op.axis === "rows" && Math.min(op.at, op.to) < at + count && Math.max(op.at + op.count, op.to) > at; }
    if (op.op === "undo.sort") return true;
    return Object.keys({ ...op.was?.cells, ...op.now?.cells }).some((a) => { const p = parseAddr(a); return moved || (p.r >= at && p.r < at + count && p.c >= c1 && p.c <= c2); });
  });
}

// Cells written, values only, go where the sort put their rows: the one at at + i was at at + order[i]. A list with
// anything else on that sheet (rows put in or moved, a chart, a formula that would read other cells) can't follow: null.
export function sortedBy(undo, { sheet, at, order, c1, c2 }) {
  const to = (a) => { const p = parseAddr(a); if (!p || p.r < at || p.r >= at + order.length || p.c < c1 || p.c > c2) return a; return addr(at + order.indexOf(p.r - at), p.c); };
  const out = [];
  for (const op of undo) {
    if (op.sheet !== sheet) { out.push(op); continue; }
    if (op.op !== "undo.sheet" || [op.was, op.now].some((x) => x && Object.keys(x).some((k) => k !== "cells"))) return null;
    if ([op.was, op.now].some((x) => Object.values(x?.cells || {}).some((c) => c?.f != null))) return null;
    const move = (x) => x && { ...x, cells: Object.fromEntries(Object.entries(x.cells || {}).map(([k, v]) => [to(k), v])) };
    out.push({ ...op, was: move(op.was), now: move(op.now) });
  }
  return out;
}

// The list where the sheet id is called to and not from: every formula, chart and named range in it says so. It stops at
// the change's own rename of that sheet: before that the sheet had yet another name.
function renamed(undo, id, from, to) {
  const f = (text) => renameSheetIn(text, from, to);
  const each = (o, fn) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && fn(v)]));
  const cells = (o) => each(o, (c) => (c.f ? { ...c, f: f(c.f) } : c));
  const side = (p) => p && { ...p, ...(p.cells ? { cells: cells(p.cells) } : {}), ...(p.charts ? { charts: each(p.charts, (ch) => renameInChart(ch, from, to)) } : {}), ...(p.names ? { names: each(p.names, (ref) => f(`=${ref}`).slice(1)) } : {}) };
  const out = [];
  for (const [i, op] of undo.entries()) {
    if (op.op === "sheet.rename" && op.sheet === id) return [...out, op.was === from ? { ...op, was: to } : op, ...undo.slice(i + 1)];
    if (op.op === "undo.sheet" || op.op === "undo.book") out.push({ ...op, was: side(op.was), now: side(op.now) });
    else if ((op.op === "undo.deleted" || op.op === "undo.added") && op.data) {
      const data = { ...op.data, cells: cells(op.data.cells), charts: (op.data.charts || []).map((ch) => renameInChart(ch, from, to)) };
      out.push({ ...op, data, ...(op.sum != null ? { sum: sheetSum(data) } : {}) });
    }
    else if (op.held) { const move = [{ sheet: id, from, to }]; out.push({ ...op, held: carryHeld(op.held, move, move, op, new Map([[id, from]])) }); }
    else out.push(op);
  }
  return out;
}
// The list where the sheet from has the id to.
function withId(undo, from, to) {
  const keys = (o) => (o && from in o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k === from ? to : k, v])) : o);
  const held = (op) => (op.held ? { ...op, held: op.held.map((h) => (h.sheet === from ? { ...h, sheet: to } : h)) } : op);
  return undo.map(held).map((op) => (op.op === "undo.book" ? { ...op, was: { ...op.was, sheets: keys(op.was.sheets) }, now: { ...op.now, sheets: keys(op.now.sheets) } } : op.sheet === from ? { ...op, sheet: to } : op));
}

// ---------- applying it, with the overlaps asked about

const LISTS = { tables: "the table", charts: "the chart", cf: "the conditional formatting of", merges: "the merged cells", protectedRanges: "the protected cells", groups: "the group", views: "the view", sources: "what fills" };
// A cell as fields: what it holds (a value or a formula) is one of them.
const parts = (c) => { const { v, f, s, ...more } = c || {}; return { holds: v == null && f == null ? null : [v ?? null, f ?? null], ...more, s: s || {} }; };
function cellOf({ holds, s, ...more }) {
  const [v, f] = holds || [], cell = { ...(f != null ? { f } : v != null ? { v } : {}), ...more, ...(s && Object.keys(s).length ? { s } : {}) };
  return Object.keys(cell).length ? cell : null;
}

// Where a later edit sits on a field this change set too: null when nowhere, else {keep, undo}. keep goes in the place of
// was and leaves the edit alone; undo goes in the place of now and takes the edit of those fields back too, of no others.
// theirs: the fields someone put back to what an earlier step of the change had left there. They read like the change's
// own at that step, and are not.
function meet(cur, was, now, at, theirs) {
  if (same(was, now)) return null;
  if (isObj(cur) && isObj(was) && isObj(now)) {
    const keep = { ...was }, undo = { ...now };
    let hit = false;
    const put = (o, k, v) => { if (v == null) delete o[k]; else o[k] = v; };
    for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const m = meet(cur[k], was[k], now[k], `${at}|${k}`, theirs);
      if (m) { hit = true; put(keep, k, m.keep); put(undo, k, m.undo); }
    }
    return hit ? { keep, undo } : null;
  }
  if (same(cur, was)) { theirs.add(at); return null; }
  if (same(cur, now) && !(theirs.size && [...theirs].some((t) => t === at || t.startsWith(`${at}|`)))) return null;
  return { keep: clone(now) ?? null, undo: clone(cur) ?? null };
}
function meetCell(cur, was, now, at, theirs) {
  const m = same(was, now) ? null : meet(parts(cur), parts(was), parts(now), at, theirs);
  return m && { keep: cellOf(m.keep), undo: cellOf(m.undo) };
}
const placeOf = (sheet, kind, k) => `${sheet}|${kind}|${k}`;
// theirs, after the rows or columns of an undo.shift went or came, or of an undo.move went back.
function shiftTheirs(theirs, { sheet, axis, at, count, to = null }) {
  for (const t of [...theirs]) {
    const [, sid, kind, k, rest] = /^([^|]*)\|([^|]*)\|([^|]*)(.*)$/s.exec(t);
    if (sid !== sheet || (kind !== "cells" && kind !== axis)) continue;
    const p = kind === "cells" ? parseAddr(k) : axis === "rows" ? { r: Number(k) - 1 } : { c: colIndex(k) }, key = axis === "rows" ? "r" : "c";
    p[key] = shiftIndex(p[key], at, count, to);
    theirs.delete(t);
    if (p[key] != null) theirs.add(placeOf(sid, kind, kind === "cells" ? addr(p.r, p.c) : axis === "rows" ? p.r + 1 : colName(p.c)) + rest);
  }
}

// Addresses as few ranges: A1:B3, D5.
export function rangesOf(addrs) {
  const rows = new Map();
  for (const a of addrs) { const p = parseAddr(a); if (p) (rows.get(p.r) || rows.set(p.r, []).get(p.r)).push(p.c); }
  let open = [];
  const out = [];
  for (const r of [...rows.keys()].sort((x, y) => x - y)) {
    const cs = rows.get(r).sort((x, y) => x - y), runs = [];
    for (const c of cs) { const l = runs.at(-1); if (l && l[1] === c - 1) l[1] = c; else runs.push([c, c]); }
    const next = [];
    for (const [c1, c2] of runs) {
      const o = open.find((x) => x.r2 === r - 1 && x.c1 === c1 && x.c2 === c2);
      if (o) { o.r2 = r; next.push(o); } else { const g = { r1: r, c1, r2: r, c2 }; out.push(g); next.push(g); }
    }
    open = next;
  }
  return out.map(rangeText);
}
const holds = (c) => (c == null ? "" : c.f ?? (c.v == null ? "" : String(c.v)));
const listed = (rs) => (rs.length > 4 ? `${rs.slice(0, 4).join(", ")} and ${rs.length - 4} more` : rs.join(", "));
const cellsText = (cells, addrs) => addrs.slice(0, 30).map((a) => `${a}: ${holds(cells[a]) || "(empty)"}`).join("\n") + (addrs.length > 30 ? `\nand ${addrs.length - 30} more` : "");

// Words the change only moved, whose old place went with rows or columns somebody took out since: the list no longer knows
// that they were there before, so undoing it would take them away for good. before, after: the list before and after
// that; -> what those cells hold, as keys.
const held = (c) => (c?.v == null && c?.f == null ? null : JSON.stringify([c.v ?? null, c.f ?? null]));
export function homelessIn(before, after) {
  const all = (undo, side) => new Set(undo.filter((o) => o.op === "undo.sheet").flatMap((o) => Object.values(o[side]?.cells || {}).map(held)).filter(Boolean));
  const left = all(after, "was"), now = all(after, "now");
  return [...all(before, "was")].filter((k) => !left.has(k) && now.has(k));
}

// homeless: keys of homelessIn; they are asked about before they go.
export function planUndo(model, ...how) { return inBook(model.book, () => plan(model, ...how)); }
function plan(model, undo, ask, notes = [], homeless = []) {
  const M = clone(model);
  const out = [];
  const name = (sid) => M.book.sheets.find((s) => s.id === sid)?.name ?? sid;
  const theirs = new Set();
  const run = (op) => { applySheetOps(M, [clone(op)], { undo: false }); out.push(op); if (op.op === "undo.shift" || op.op === "undo.move") shiftTheirs(theirs, op); };
  let queue = clone(undo);
  while (queue.length) {
    let op = queue.shift();
    const S = M.sheets[op.sheet];
    if (op.sheet != null && !S && op.op !== "undo.deleted") {
      const said = "A tab this change was on was deleted since, so it stays deleted";
      if (op.op !== "undo.added" && !notes.includes(said)) notes.push(said);
      continue;
    }
    try {
      if (op.op === "undo.sheet") {
        for (const [a, c] of Object.entries(homeless.length ? op.now.cells || {} : {})) {
          const k = held(c), cur = S.cells[a];
          if (!homeless.includes(k) || held(cur) !== k || held(op.was.cells?.[a]) === k) continue;
          if (ask({ where: `cells:${op.sheet}:${a}`, sheet: op.sheet, ranges: [a], label: `${a} on ${name(op.sheet)}, moved here from a place that was deleted since`, was: holds(op.was.cells?.[a]), now: holds(c), cur: holds(cur) }) === "undo") continue;
          op = { ...op, was: { ...op.was, cells: { ...op.was.cells } }, now: { ...op.now, cells: { ...op.now.cells } } };
          delete op.was.cells[a]; delete op.now.cells[a];
        }
        op = askSheet(S, op, ask, name(op.sheet), theirs);
        run(op);
        for (const [kind, noun] of [["tables", "The table"], ["merges", "The merge"]]) for (const [k, w] of Object.entries(op.was[kind] || {})) {
          if (w && !op.now[kind]?.[k] && !M.sheets[op.sheet][kind].some((x) => x === k || x.id === k)) notes.push(`${noun} ${w.name || w.range || k} on ${name(op.sheet)} doesn't come back: another one is in its place`);
        }
        continue;
      }
      if (op.op === "undo.shift" && op.count < 0) {
        const n = -op.count, { cells: there, more } = goesWith(M, op);
        if (there.length || more.length) {
          const range = op.axis === "rows" ? `${op.at + 1}:${op.at + n}` : `${addr(0, op.at).replace(/\d+$/, "")}:${addr(0, op.at + n - 1).replace(/\d+$/, "")}`;
          const what = op.axis === "rows" ? (n === 1 ? "the added row" : "the added rows") : n === 1 ? "the added column" : "the added columns";
          if (ask({ where: `shift:${op.sheet}:${op.axis}:${op.at}`, sheet: op.sheet, label: `${what} ${range} on ${name(op.sheet)}`, was: null, now: `${what}, empty`, cur: [cellsText(S.cells, there), ...more].filter(Boolean).join("\n"), held: there.map((a) => [a, S.cells[a]]) }) !== "undo") {
            // They stay, so the steps from before they were put in have to step over them.
            queue = movedBy(M, queue, { sheet: op.sheet, axis: op.axis, at: op.at, count: n });
            continue;
          }
          run({ op: "undo.sheet", sheet: op.sheet, was: { cells: Object.fromEntries(there.map((a) => [a, null])) }, now: { cells: Object.fromEntries(there.map((a) => [a, clone(S.cells[a])])) } });
        }
      }
      if (op.op === "undo.added") {
        let why = op.sum === sheetSum(S) ? null : "changed";
        const at = `${sheetRef(name(op.sheet))}!`.toLowerCase(), uses = Object.keys(M.book.names || {}).find((k) => M.book.names[k].toLowerCase().startsWith(at));
        if (!why && uses) why = `the name ${uses} uses it by now`;
        if (!why) try { const T = clone(M); applySheetOps(T, [op], { undo: false }); } catch (e) { if (!(e instanceof SheetOpError)) throw e; why = e.message; }
        if (why) {
          const filled = Object.keys(S.cells).filter((a) => holds(S.cells[a]) !== "");
          const label = `the tab “${name(op.sheet)}”`;
          if (!M.book.sheets.some((s) => s.id !== op.sheet && !s.hidden)) { notes.push(`${label[0].toUpperCase() + label.slice(1)} stays: it is the only one`); continue; }
          if (ask({ where: `sheet:${op.sheet}`, sheet: op.sheet, label, was: null, now: why === "changed" ? "a new tab" : why, cur: cellsText(S.cells, filled), sum: sheetSum(S) }) !== "undo") continue;
          op = { op: "sheet.delete", sheet: op.sheet };
        }
      }
      if (op.op === "undo.deleted") {
        // A sheet made since can have its id or its name: this one comes back under others, and the rest of the list means it.
        if (S) {
          const id = op.sheet.slice(0, 36);
          let k = 2;
          while (M.sheets[`${id}-${k}`]) k++;
          [op, ...queue] = withId([op, ...queue], op.sheet, `${id}-${k}`);
        }
        const was = op.entry.name, taken = (x) => M.book.sheets.some((s) => s.name.toLowerCase() === x.toLowerCase());
        let free = was, k = 2;
        while (taken(free)) free = `${was.slice(0, 96)} ${k++}`;
        if (free !== was) { [op, ...queue] = renamed([op, ...queue], op.sheet, was, free); op = { ...op, entry: { ...op.entry, name: free } }; }
      }
      if (op.op === "undo.book") op = askBook(M, op, ask, theirs);
      run(op);
    } catch (e) {
      if (!(e instanceof SheetOpError)) throw e;
      notes.push(`Part of it stays as it is: ${e.message}`);
      // The rows stay where the change put them, so the steps from before that mean them there.
      if (op.op === "undo.move") queue = movedBy(M, queue, { sheet: op.sheet, axis: op.axis, ...(op.to <= op.at ? { at: op.to, count: op.count, to: op.at + op.count } : { at: op.to - op.count, count: op.count, to: op.at }) });
    }
    // A name that can't go back: the rest of the list means the sheet by the name it has.
    if (op.op === "sheet.rename" && name(op.sheet) !== op.name) queue = renamed(queue, op.sheet, op.name, name(op.sheet));
  }
  return out;
}

// What goes when the rows or columns an undo.shift takes out go: {cells: the addresses with anything on them, more: [what
// else, in words]}. The change's own part of it is undone by then, so all of it is someone else's.
function goesWith(M, op) {
  const { axis, at, count } = op, S = M.sheets[op.sheet], rows = axis === "rows";
  const inside = (i) => i >= at && i < at - count, cells = [], more = [];
  const gone = (t) => { const r = shiftRangeText(t, axis, at, count), g = r && parseRange(r); return !g || (g.r1 === g.r2 && g.c1 === g.c2 && r !== t); };
  for (const k of Object.keys(S[axis] || {})) if (inside(rows ? Number(k) - 1 : colIndex(k)) && Object.keys(S[axis][k] || {}).length) more.push(`the size of ${rows ? "row" : "column"} ${k}`);
  for (const m of S.merges) if (gone(m)) more.push(`the merged cells ${m}`);
  for (const [kind, noun] of [["tables", "the table"], ["cf", "the conditional formatting of"], ["protectedRanges", "the protected cells"], ["groups", "the group"], ["sources", "what fills"]]) for (const x of S[kind] || []) { const t = typeof x === "string" ? x : x.range; if (!shiftRangeText(t, axis, at, count)) more.push(`${x.rule?.kind === "check" ? "the data validation of" : noun} ${x.name || t}`); }
  // Formulas, charts and names that point there and would lose it, wherever they are.
  const list = M.book.sheets.map(({ id }) => {
    const f = {};
    for (const [a, c] of Object.entries(M.sheets[id]?.cells || {})) {
      if (id === op.sheet && inside(parseAddr(a)[rows ? "r" : "c"])) cells.push(a); else if (c.f) f[a] = c;
    }
    return { op: "undo.sheet", sheet: id, was: { cells: f, charts: Object.fromEntries((M.sheets[id]?.charts || []).map((ch) => [ch.id, ch])) }, now: {} };
  });
  const names = M.book.names || {}, after = movedBy(M, [...list, { op: "undo.book", was: { names }, now: {} }], op);
  const lost = (t) => String(t).split("#REF!").length, blocks = (t) => String(t).split(",").length;
  list.forEach(({ sheet, was }, i) => {
    const on = ` on ${M.book.sheets[i].name}`, then = Object.values(after[i].was.cells);
    Object.entries(was.cells).forEach(([a, c], j) => { if (lost(then[j].f) > lost(c.f)) more.push(`${a}${on} uses it: ${c.f}`); });
    for (const [k, ch] of Object.entries(was.charts)) { const r = after[i].was.charts[k].range; if (lost(r) > lost(ch.range) || blocks(r) < blocks(ch.range)) more.push(`the chart ${ch.title || ch.range}${on} plots it`); }
  });
  for (const k of Object.keys(names)) if (!after.at(-1).was.names[k]) more.push(`the name ${k}`);
  return { cells, more };
}

// undo.sheet with every overlap asked about, and the answers worked into the op.
function askSheet(S, op, ask, sheetName, theirs) {
  const out = { ...clone(op), was: clone(op.was) || {}, now: clone(op.now) || {} };
  const was = op.was || {}, now = op.now || {};
  const keys = (kind) => [...new Set([...Object.keys(was[kind] || {}), ...Object.keys(now[kind] || {})])];
  const settle = (kind, k, m, answer) => { if (answer === "undo") (out.now[kind] ||= {})[k] = m.undo; else (out.was[kind] ||= {})[k] = m.keep; };
  const met = keys("cells").map((a) => [a, meetCell(S.cells[a], was.cells?.[a], now.cells?.[a], placeOf(op.sheet, "cells", a), theirs)]).filter(([, m]) => m);
  if (met.length) {
    const hit = met.map(([a]) => a), rs = rangesOf(hit);
    const answer = ask({ where: `cells:${op.sheet}`, sheet: op.sheet, ranges: rs, label: `${listed(rs)} on ${sheetName}`, was: cellsText(was.cells || {}, hit), now: cellsText(now.cells || {}, hit), cur: cellsText(S.cells, hit), all: hit.map((a) => [a, S.cells[a] ?? null]) });
    for (const [a, m] of met) settle("cells", a, m, answer);
  }
  for (const kind of ["cols", "rows", "frozen"]) for (const k of keys(kind)) {
    const none = kind === "frozen" ? 0 : {}, c = S[kind]?.[k] ?? none, w = was[kind]?.[k] ?? none, n = now[kind]?.[k] ?? none;
    const m = meet(c, w, n, placeOf(op.sheet, kind, k), theirs);
    if (m) settle(kind, k, m, ask({ where: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, label: kind === "frozen" ? `the frozen ${k} on ${sheetName}` : `the size of ${kind === "cols" ? "column" : "row"} ${k} on ${sheetName}`, was: w, now: n, cur: c }));
  }
  for (const [kind, noun] of Object.entries(LISTS)) for (const k of keys(kind)) {
    const c = kind === "merges" || (kind === "protectedRanges" && typeof S[kind]?.[0] === "string") ? (S[kind]?.includes(k) ? true : null) : (S[kind] || []).find((x) => String(x?.id ?? JSON.stringify(x)) === k) ?? null;
    const w = was[kind]?.[k] ?? null, n = now[kind]?.[k] ?? null;
    const m = meet(c, w, n, placeOf(op.sheet, kind, k), theirs);
    if (!m) continue;
    const x = c || w || n;
    settle(kind, k, m, ask({ where: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, label: `${noun} ${isObj(x) ? x.title || x.name || x.range || k : k} on ${sheetName}`, was: w, now: n, cur: c, ...(c == null ? { gone: true } : {}) }));
  }
  return out;
}

function askBook(M, op, ask, theirs) {
  const out = clone(op);
  const one = (kind, k, c = null, w = null, n = null, label) => {
    const m = meet(c, w, n, placeOf("", kind, k), theirs);
    if (!m) return;
    if (ask({ where: `book:${kind}:${k}`, label, was: w, now: n, cur: c }) === "undo") out.now[kind][k] = m.undo; else out.was[kind][k] = m.keep;
  };
  for (const id of Object.keys({ ...op.was.sheets, ...op.now.sheets })) {
    const s = M.book.sheets.find((x) => x.id === id);
    if (!s) continue;
    const { id: _, ...c } = s;
    one("sheets", id, c, op.was.sheets?.[id], op.now.sheets?.[id], `the tab “${s.name}”`);
  }
  for (const k of Object.keys({ ...op.was.names, ...op.now.names })) one("names", k, M.book.names?.[k], op.was.names?.[k], op.now.names?.[k], `the name ${k}`);
  return out;
}

// ---------- a change known only by its two ends

export function undoBetween(before, after) {
  const out = [];
  const has = (m, id) => m.book.sheets.some((s) => s.id === id);
  for (const s of before.book.sheets) {
    if (!has(after, s.id)) continue;
    const B = before.sheets[s.id], A = after.sheets[s.id];
    const d = diffSheet(B, A, { cells: new Set([...Object.keys(B.cells), ...Object.keys(A.cells)]) });
    if (d) out.push({ op: "undo.sheet", sheet: s.id, ...d });
  }
  // Names let go of a sheet before it goes, and a sheet goes before another takes its name, while one is left to show.
  const d = diffBook(before.book, after.book);
  if (d) out.push({ op: "undo.book", ...d });
  const gone = before.book.sheets.map(({ id, ...entry }, i) => (has(after, id) ? null : { op: "undo.deleted", sheet: id, entry, at: i, after: before.book.sheets[i - 1]?.id ?? null, data: clone(before.sheets[id]) })).filter(Boolean);
  const added = after.book.sheets.filter((s) => !has(before, s.id)).map((s) => ({ op: "undo.added", sheet: s.id, sum: sheetSum(after.sheets[s.id]) }));
  out.push(...(before.book.sheets.some((s) => !s.hidden && has(after, s.id)) ? [...added, ...gone] : [...gone, ...added]));
  const order = (a, b) => a.book.sheets.filter((s) => has(b, s.id)).map((s) => s.id).join();
  if (order(before, after) !== order(after, before)) before.book.sheets.forEach(({ id }, i) => out.push({ op: "sheet.move", sheet: id, to: i, after: before.book.sheets[i - 1]?.id ?? null }));
  return out;
}

// ---------- what it touched

export function sheetPlaces(model, undo) {
  const out = [];
  const name = (sid) => model.book.sheets.find((s) => s.id === sid)?.name ?? sid;
  const many = model.book.sheets.length > 1;
  for (const op of undo) {
    if (op.op === "undo.sheet") {
      const was = op.was || {}, now = op.now || {};
      const cells = Object.keys({ ...was.cells, ...now.cells });
      if (cells.length) {
        const empty = (o) => cells.every((a) => holds(o?.[a]) === "");
        const rs = rangesOf(cells);
        out.push({ key: `c:${op.sheet}:${rs.join(",")}`, sheet: op.sheet, ranges: rs.slice(0, 40), what: empty(was.cells) ? "added" : empty(now.cells) ? "removed" : "changed", noun: "cell", count: cells.length, label: `${listed(rs)}${many ? ` on ${name(op.sheet)}` : ""}`, before: cellsText(was.cells || {}, cells), after: cellsText(now.cells || {}, cells) });
      }
      for (const [kind, noun] of Object.entries({ tables: "table", charts: "chart", cf: "conditional format", merges: "merge", protectedRanges: "protected range", groups: "group", views: "view", sources: "source" })) for (const k of Object.keys({ ...was[kind], ...now[kind] })) {
        const w = was[kind]?.[k] ?? null, n = now[kind]?.[k] ?? null, x = n || w;
        out.push({ key: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, what: w == null ? "added" : n == null ? "removed" : "changed", noun: x?.rule?.kind === "check" ? "data validation" : noun, label: isObj(x) ? x.title || x.name || x.range || k : k, ...(isObj(x) && x.range ? { ranges: String(x.range).includes("!") ? [] : String(x.range).split(",") } : {}), before: null, after: null });
      }
      if (Object.keys({ ...was.cols, ...now.cols, ...was.rows, ...now.rows, ...was.frozen, ...now.frozen }).length) out.push({ key: `size:${op.sheet}`, sheet: op.sheet, what: "changed", noun: "size", label: `Sizes on ${name(op.sheet)}`, before: null, after: null });
    } else if (op.op === "undo.shift") {
      const n = Math.abs(op.count), rows = op.axis === "rows";
      out.push({ key: `shift:${op.sheet}:${op.axis}:${op.at}`, sheet: op.sheet, what: op.count < 0 ? "added" : "removed", noun: rows ? "row" : "column", count: n, label: rows ? (n === 1 ? `Row ${op.at + 1}` : `Rows ${op.at + 1} to ${op.at + n}`) : `Column ${addr(0, op.at).replace(/\d+$/, "")}${n > 1 ? ` and ${n - 1} more` : ""}`, before: null, after: null });
    } else if (op.op === "undo.move") {
      const n = op.count, rows = op.axis === "rows", col = (i) => colName(i);
      out.push({ key: `move:${op.sheet}:${op.axis}:${op.at}:${op.to}`, sheet: op.sheet, what: "moved", noun: rows ? "row" : "column", count: n, label: (rows ? (n === 1 ? `Row ${op.at + 1}` : `Rows ${op.at + 1} to ${op.at + n}`) : n === 1 ? `Column ${col(op.at)}` : `Columns ${col(op.at)} to ${col(op.at + n - 1)}`) + (many ? ` on ${name(op.sheet)}` : ""), before: null, after: null });
    } else if (op.op === "undo.sort") {
      const at = op.rows ? Math.min(...op.rows) : op.at, r2 = op.rows ? Math.max(...op.rows) : op.at + op.order.length - 1, c1 = op.cols ? Math.min(...op.cols) : op.c1, c2 = op.cols ? Math.max(...op.cols) : op.c2;
      out.push({ key: `sort:${op.sheet}:${at}:${c1}`, sheet: op.sheet, ranges: [rangeText({ r1: at, c1, r2, c2 })], what: "sorted", noun: "row", count: op.order.length, label: `Rows ${at + 1} to ${r2 + 1}${many ? ` on ${name(op.sheet)}` : ""}`, before: null, after: null });
    } else if (op.op === "undo.added") out.push({ key: `sheet:${op.sheet}`, sheet: op.sheet, what: "added", noun: "sheet", label: name(op.sheet), before: null, after: null });
    else if (op.op === "undo.deleted") out.push({ key: `sheet:${op.sheet}`, what: "removed", noun: "sheet", label: op.entry?.name || op.sheet, before: null, after: null });
    else if (op.op === "undo.book") for (const [id, s] of Object.entries(op.now.sheets || {})) out.push({ key: `book:${id}`, sheet: id, what: "changed", noun: "sheet", label: s?.name || name(id), before: op.was.sheets?.[id]?.name ?? null, after: s?.name ?? null });
  }
  return out;
}
