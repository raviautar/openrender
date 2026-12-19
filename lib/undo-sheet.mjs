// OpenRender: an agent's change to a sheet, taken back on the sheet as it is now. The undo list is the one
// viewer/sheet-ops.js makes for every batch (undo.sheet, undo.shift...; viewer/sheet-undo.js): it goes back field by
// field and leaves what someone changed since. Here that is said out loud: where a later edit sits on the same cell,
// row, chart or sheet, `ask` (lib/take-back.mjs) decides.
//
//   shiftThrough(model, undo, shift)   the undo list after someone put in or took out rows or columns. The list runs
//                                      backwards through the change, so a shift is carried through the change's own
//   planUndo(model, undo, ask, notes)  -> the ops to apply now. model is left as it is
//   undoBetween(before, after)         the undo list of a change only known by how the book was and became (a restore)
//   sheetPlaces(model, undo)           what the change touched

import { applySheetOps, shiftUndo, SheetOpError } from "../viewer/sheet-ops.js";
import { diffSheet, diffBook, sheetSum, same } from "../viewer/sheet-undo.js";
import { parseAddr, addr, rangeText } from "../viewer/sheet-formula.js";

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// One undo.shift and the shift that came after it: each as it is once the other is done.
// Returns {ops: [the undo.shift, in one or two parts], shifts: [the shift, in none to two parts]}.
function cross(op, s) {
  const a = op.at, c = op.count, p = s.at, k = s.count;
  const O = (at, count) => ({ ...op, at, count }), S = (at, count) => ({ ...s, at, count });
  if (c < 0) {                                        // takes out the n rows the change put in at a
    const n = -c;
    if (k > 0) {
      if (p <= a) return { ops: [O(a + k, c)], shifts: [S(p, k)] };
      if (p >= a + n) return { ops: [O(a, c)], shifts: [S(p - n, k)] };
      return { ops: [O(p + k, -(a + n - p)), O(a, -(p - a))], shifts: [S(a, k)] };
    }
    const m = -k, cut = Math.max(0, Math.min(a + n, p + m) - Math.max(a, p));
    const at = p < a ? Math.max(p, a - m) : a;
    const left = n - cut, others = m - cut;
    return { ops: left ? [O(at, -left)] : [], shifts: others ? [S(p < a ? p : Math.max(a, p - n), -others)] : [] };
  }
  // puts back the c rows the change took out at a
  if (k > 0) return p < a ? { ops: [O(a + k, c)], shifts: [S(p, k)] } : { ops: [O(a, c)], shifts: [S(p + c, k)] };
  const m = -k;
  if (p + m <= a) return { ops: [O(a - m, c)], shifts: [S(p, k)] };
  if (p >= a) return { ops: [O(a, c)], shifts: [S(p + c, k)] };
  return { ops: [O(p, c)], shifts: [S(a + c, -(p + m - a)), S(p, -(a - p))] };
}

export function shiftThrough(model, undo, shift) {
  const out = [];
  const queue = undo.slice();
  let shifts = [shift];
  while (queue.length) {
    const op = queue.shift();
    if (op.op !== "undo.shift" || op.sheet !== shift.sheet || op.axis !== shift.axis) {
      let ops = [op];
      for (const s of shifts) ops = shiftUndo(model, ops, s);
      out.push(...ops);
      continue;
    }
    const r = past([op], shifts);
    out.push(...r.ops);
    shifts = r.shifts;
  }
  return out;
}
// Ops and shifts, all one after the other, brought past each other one pair at a time.
function past(ops, shifts) {
  if (!ops.length || !shifts.length) return { ops, shifts };
  if (ops.length === 1 && shifts.length === 1) return cross(ops[0], shifts[0]);
  if (shifts.length > 1) {
    const one = past(ops, [shifts[0]]), more = past(one.ops, shifts.slice(1));
    return { ops: more.ops, shifts: [...one.shifts, ...more.shifts] };
  }
  const one = past([ops[0]], shifts), more = past(ops.slice(1), one.shifts);
  return { ops: [...one.ops, ...more.ops], shifts: more.shifts };
}

// ---------- applying it, with the overlaps asked about

const LISTS = { tables: "the table", charts: "the chart", cf: "a format by rule on", merges: "the merged cells", protectedRanges: "the protected cells" };
const parts = (c) => { const { v, f, s, ...more } = c || {}; return { holds: v == null && f == null ? null : { v: v ?? null, f: f ?? null }, ...more, s: s || {} }; };
// Whether a later edit changed a field this change set too.
function clashes(cur, was, now) {
  if (same(was, now) || same(cur, now) || same(cur, was)) return false;
  if (!isObj(cur) || !isObj(was) || !isObj(now)) return true;
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].some((k) => clashes(cur[k], was[k], now[k]));
}
const cellClash = (cur, was, now) => {
  const [c, w, n] = [parts(cur), parts(was), parts(now)];
  return [...new Set([...Object.keys(w), ...Object.keys(n)])].some((k) => (k === "holds" ? !same(w[k], n[k]) && !same(c[k], n[k]) && !same(c[k], w[k]) : clashes(c[k], w[k], n[k])));
};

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

export function planUndo(model, undo, ask, notes = []) {
  const M = clone(model);
  const out = [];
  const name = (sid) => M.book.sheets.find((s) => s.id === sid)?.name ?? sid;
  const run = (op) => { applySheetOps(M, [clone(op)], { undo: false }); out.push(op); };
  let queue = clone(undo);
  while (queue.length) {
    let op = queue.shift();
    const S = M.sheets[op.sheet];
    if (op.sheet != null && !S && op.op !== "undo.deleted") {
      const said = "A sheet this change was on was deleted since, so it stays deleted";
      if (op.op !== "undo.added" && !notes.includes(said)) notes.push(said);
      continue;
    }
    try {
      if (op.op === "undo.sheet") { run(askSheet(S, op, ask, name(op.sheet))); continue; }
      if (op.op === "undo.shift" && op.count < 0) {
        const k = op.axis === "rows" ? "r" : "c", n = -op.count;
        const there = Object.keys(S.cells).filter((a) => { const i = parseAddr(a)[k]; return i >= op.at && i < op.at + n && holds(S.cells[a]) !== ""; });
        if (there.length) {
          const range = op.axis === "rows" ? `${op.at + 1}:${op.at + n}` : `${addr(0, op.at).replace(/\d+$/, "")}:${addr(0, op.at + n - 1).replace(/\d+$/, "")}`;
          const what = op.axis === "rows" ? (n === 1 ? "the added row" : "the added rows") : n === 1 ? "the added column" : "the added columns";
          if (ask({ where: `shift:${op.sheet}:${op.axis}:${op.at}`, sheet: op.sheet, label: `${what} ${range} on ${name(op.sheet)}`, was: null, now: `${what}, empty`, cur: cellsText(S.cells, there), held: there.map((a) => [a, S.cells[a]]) }) !== "undo") {
            // They stay, so the steps from before they were put in have to step over them.
            queue = shiftThrough(M, queue, { sheet: op.sheet, axis: op.axis, at: op.at, count: n });
            continue;
          }
          run({ op: "undo.sheet", sheet: op.sheet, was: { cells: Object.fromEntries(there.map((a) => [a, null])) }, now: { cells: Object.fromEntries(there.map((a) => [a, clone(S.cells[a])])) } });
        }
      }
      if (op.op === "undo.added") {
        let why = op.sum === sheetSum(S) ? null : "changed";
        if (!why) try { const T = clone(M); applySheetOps(T, [op], { undo: false }); } catch (e) { if (!(e instanceof SheetOpError)) throw e; why = e.message; }
        if (why) {
          const filled = Object.keys(S.cells).filter((a) => holds(S.cells[a]) !== "");
          const label = `the sheet “${name(op.sheet)}”`;
          if (M.book.sheets.filter((s) => !s.hidden).length < 2) { notes.push(`${label[0].toUpperCase() + label.slice(1)} stays: it is the only one`); continue; }
          if (ask({ where: `sheet:${op.sheet}`, sheet: op.sheet, label, was: null, now: why === "changed" ? "a new sheet" : why, cur: cellsText(S.cells, filled), sum: sheetSum(S) }) !== "undo") continue;
          op = { op: "sheet.delete", sheet: op.sheet };
        }
      }
      if (op.op === "undo.deleted" && M.book.sheets.some((s) => s.id === op.sheet)) continue;
      if (op.op === "undo.book") op = askBook(M, op, ask);
      run(op);
    } catch (e) {
      if (!(e instanceof SheetOpError)) throw e;
      notes.push(`Part of it stays as it is: ${e.message}`);
    }
  }
  return out;
}

// undo.sheet with every overlap asked about; where the answer is to undo it, the op takes the cell as it is now for
// what the change left, so it goes back all the same.
function askSheet(S, op, ask, sheetName) {
  const out = clone(op);
  const was = op.was || {}, now = op.now || {};
  const keys = (kind) => [...new Set([...Object.keys(was[kind] || {}), ...Object.keys(now[kind] || {})])];
  const hit = keys("cells").filter((a) => cellClash(S.cells[a], was.cells?.[a], now.cells?.[a]));
  if (hit.length) {
    const rs = rangesOf(hit);
    if (ask({ where: `cells:${op.sheet}`, sheet: op.sheet, ranges: rs, label: `${listed(rs)} on ${sheetName}`, was: cellsText(was.cells || {}, hit), now: cellsText(now.cells || {}, hit), cur: cellsText(S.cells, hit), all: hit.map((a) => [a, S.cells[a] ?? null]) }) === "undo") {
      for (const a of hit) { (out.now.cells ||= {})[a] = clone(S.cells[a]) ?? null; (out.was.cells ||= {})[a] ??= null; }
    }
  }
  for (const kind of ["cols", "rows", "frozen"]) for (const k of keys(kind)) {
    const c = S[kind]?.[k], w = was[kind]?.[k], n = now[kind]?.[k];
    if (clashes(c ?? null, w ?? null, n ?? null) && ask({ where: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, label: kind === "frozen" ? `the frozen ${k} on ${sheetName}` : `the size of ${kind === "cols" ? "column" : "row"} ${k} on ${sheetName}`, was: w ?? null, now: n ?? null, cur: c ?? null }) === "undo") out.now[kind][k] = clone(c) ?? null;
  }
  for (const [kind, noun] of Object.entries(LISTS)) for (const k of keys(kind)) {
    const c = kind === "merges" || (kind === "protectedRanges" && typeof S[kind]?.[0] === "string") ? (S[kind]?.includes(k) ? true : null) : (S[kind] || []).find((x) => String(x?.id ?? JSON.stringify(x)) === k) ?? null;
    const w = was[kind]?.[k] ?? null, n = now[kind]?.[k] ?? null;
    if (!clashes(c, w, n)) continue;
    const x = c || w || n;
    if (ask({ where: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, label: `${noun} ${isObj(x) ? x.title || x.name || x.range || k : k} on ${sheetName}`, was: w, now: n, cur: c, ...(c == null ? { gone: true } : {}) }) === "undo") (out.now[kind] ||= {})[k] = clone(c);
  }
  return out;
}

function askBook(M, op, ask) {
  const out = clone(op);
  const one = (kind, k, c, w, n, label) => { if (clashes(c ?? null, w ?? null, n ?? null) && ask({ where: `book:${kind}:${k}`, label, was: w ?? null, now: n ?? null, cur: c ?? null }) === "undo") out.now[kind][k] = clone(c) ?? null; };
  for (const id of Object.keys({ ...op.was.sheets, ...op.now.sheets })) {
    const s = M.book.sheets.find((x) => x.id === id);
    if (!s) continue;
    const { id: _, ...c } = s;
    one("sheets", id, c, op.was.sheets?.[id], op.now.sheets?.[id], `the sheet “${s.name}”`);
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
  before.book.sheets.forEach((s, i) => { if (!has(after, s.id)) { const { id, ...entry } = s; out.push({ op: "undo.deleted", sheet: id, entry: { ...entry }, at: i, after: before.book.sheets[i - 1]?.id ?? null, data: clone(before.sheets[id]) }); } });
  for (const s of after.book.sheets) if (!has(before, s.id)) out.push({ op: "undo.added", sheet: s.id, sum: sheetSum(after.sheets[s.id]) });
  const d = diffBook(before.book, after.book);
  if (d) out.push({ op: "undo.book", ...d });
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
      for (const [kind, noun] of Object.entries({ tables: "table", charts: "chart", cf: "format by rule", merges: "merge", protectedRanges: "protected range" })) for (const k of Object.keys({ ...was[kind], ...now[kind] })) {
        const w = was[kind]?.[k] ?? null, n = now[kind]?.[k] ?? null, x = n || w;
        out.push({ key: `${kind}:${op.sheet}:${k}`, sheet: op.sheet, what: w == null ? "added" : n == null ? "removed" : "changed", noun, label: isObj(x) ? x.title || x.name || x.range || k : k, ...(isObj(x) && x.range ? { ranges: String(x.range).includes("!") ? [] : String(x.range).split(",") } : {}), before: null, after: null });
      }
      if (Object.keys({ ...was.cols, ...now.cols, ...was.rows, ...now.rows, ...was.frozen, ...now.frozen }).length) out.push({ key: `size:${op.sheet}`, sheet: op.sheet, what: "changed", noun: "size", label: `Sizes on ${name(op.sheet)}`, before: null, after: null });
    } else if (op.op === "undo.shift") {
      const n = Math.abs(op.count), rows = op.axis === "rows";
      out.push({ key: `shift:${op.sheet}:${op.axis}:${op.at}`, sheet: op.sheet, what: op.count < 0 ? "added" : "removed", noun: rows ? "row" : "column", count: n, label: rows ? (n === 1 ? `Row ${op.at + 1}` : `Rows ${op.at + 1} to ${op.at + n}`) : `Column ${addr(0, op.at).replace(/\d+$/, "")}${n > 1 ? ` and ${n - 1} more` : ""}`, before: null, after: null });
    } else if (op.op === "undo.added") out.push({ key: `sheet:${op.sheet}`, sheet: op.sheet, what: "added", noun: "sheet", label: name(op.sheet), before: null, after: null });
    else if (op.op === "undo.deleted") out.push({ key: `sheet:${op.sheet}`, what: "removed", noun: "sheet", label: op.entry?.name || op.sheet, before: null, after: null });
    else if (op.op === "undo.book") for (const [id, s] of Object.entries(op.now.sheets || {})) out.push({ key: `book:${id}`, sheet: id, what: "changed", noun: "sheet", label: s?.name || name(id), before: op.was.sheets?.[id]?.name ?? null, after: s?.name ?? null });
  }
  return out;
}
