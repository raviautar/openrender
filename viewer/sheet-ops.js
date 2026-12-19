// OpenRender sheets: the workbook as files, and every change to it as an operation. Shared by the page and the
// server: both apply the same ops, the server to the latest files, in order, all or none.
//
//   project/sheet.json        {v: 1, sheets: [{id, name, hidden?, protected?}], locale, timeZone, names: {Name: "Sheet1!A1:B4"}}
//   project/sheets/<id>.json  {cells: {A1: cell}, cols: {A: {w?, hidden?, fit?: w is from cols.fit}}, rows: {"1": {h?, hidden?}}, frozen: {rows, cols},
//                              merges: ["A1:B2"], tables: [table], charts: [chart], cf: [rule], protectedRanges: ["A1:B3"]}
//   a cell                    {v} a typed value (number, text, true/false), or {f: "=SUM(B2:B3)"}; and fmt (a number format,
//                             e.g. "0.00%", "$#,##0.00", "yyyy-mm-dd", "@" for plain text), s (style: b, i, u, st, al, va,
//                             color, fill, size, wrap, bt, bb, bl, br), type ("checkbox", "dropdown", "date", "person"),
//                             options (a dropdown's [{label, color}]), protected
//   a table                   {id, range: "A1:C4", name?, header: true, filters?: {<column index>: {values?: [...], op?, value?, value2?}},
//                             query?: "text"}
//   a chart                   {id, type: bar | line | stacked | column | area | pie | scatter, range: "A1:C3", at: "E2", dx, dy,
//                             w, h, title?, legend?: true, stacked?, head?, labels?, byRows?}; range may be several
//                             blocks and name other sheets: "Data!A1:A9,Data!C1:C9" (viewer/sheet-chart-range.js).
//                             head and labels say whether the first row holds names and the first column labels, where
//                             the cells alone would read wrong; byRows: each row is a series, not each column (left
//                             out, rows one by one are series: "A3:M3,A7:M7,A18:M18"; false: never)
//   a conditional format      {id, range, rule: {kind: "scale", min?, max?} | {kind: "gt"|"lt"|"between"|"contains"|"eq",
//                             value, value2?, fill?, color?}}
//
// The ops (sheet is a sheet's id or name; leave it out for the first sheet):
//   cells.set {sheet, at, values: [[...]], raw?}   a block from at: "=..." is a formula, text is read as typed ("12%",
//                                                  "2026-12-10") unless raw, null clears, an object sets the cell's fields
//   cells.put {sheet, cells: {A1: cell | null}}    whole cells, as they are
//   cells.clear {sheet, range, what?: all | contents | formats}
//   cells.format {sheet, range, fmt?, style?: {b, i, ...: value | null}, type?, options?}
//   cells.borders {sheet, range, kind: all | outer | inner | top | bottom | left | right | none, color?, style?}
//   cells.fill {sheet, from, to, skip?: [row numbers]}   the fill handle: a series (numbers, dates, weekdays, months,
//                                                  "Item 1") or copies, formulas moving; the rows in skip (hidden by a
//                                                  filter) are passed over
//   cells.copy {sheet, from, to, fromSheet?, values?, cut?, skip?}   paste: formulas move with the block (without the
//                                                  rows in skip; values: what they show, without); after a cut, references
//                                                  to the cut cells, anywhere in the book, follow them
//   rows.insert | rows.delete {sheet, at: 1-based row, count?}; cols.insert | cols.delete {sheet, at: "C" or 1-based, count?}
//   rows.resize | cols.resize {sheet, at, count?, size | null}; rows.hide | cols.hide {sheet, at, count?, hidden}
//   cols.fit {sheet, ranges: ["A1:C9"]}            columns nobody sized, made as wide as the cells there need: a
//                                                  number that shows ###, text cut off by the next cell (sheet-fit.js)
//   sheet.add {name?, at?, id?}, sheet.rename {sheet, name}, sheet.move {sheet, to}, sheet.duplicate {sheet, name?, id?},
//   sheet.hide {sheet, hidden}, sheet.protect {sheet, on}, sheet.delete {sheet}
//   freeze {sheet, rows?, cols?}; merge | unmerge {sheet, range}
//   table.add {sheet, range, name?, id?}, table.update {sheet, table, range?, grow?, name?, header?}, table.remove {sheet, table}
//   sort {sheet, range | table, by: [{col: "B" | 1-based, desc?}], header?}   last rows that add up the rows above
//                                                  (a total) stay at the bottom. opts.headed: without header, a range
//                                                  whose first row names numbers under it keeps that row on top
//   filter.set {sheet, table, col, values? (the ones to show), test?: gt | lt | gte | lte | eq | ne | between | contains | empty |
//                                                  notEmpty, value?, value2?, query?}; filter.clear {sheet, table, col?}
//   chart.add {sheet, type, range, at?, dx?, dy?, w?, h?, title?, legend?, stacked?, head?, labels?, byRows?, id?},
//   chart.update {sheet, chart, ...}   a new range reads its names, labels and direction afresh
//   chart.remove {sheet, chart}; a chart's range may name another sheet
//   name.set {name, ref}, name.remove {name}; cf.add {sheet, range, rule, id?}, cf.remove {sheet, id}
//   protect.range {sheet, range, on}; book.update {locale?, timeZone?}
//   pivot.add {from: "Sheet1!A1:C9", rows: [field | {field, order?, heading?}], cols?: [field], values: [{field, by,
//                                                  sort?, heading?}], filters?: [{field, keep? | match?}], at?, after?,
//                                                  name?, id?}   a PIVOT formula (viewer/sheet-pivot.js) in A1 of a new
//                                                  sheet "Pivot table" after the data's (or at a cell); fields by header
//   pivot.update {sheet, at?, from?, rows?, cols?, values?, filters?}   rewrites that formula; what is left out stays
//
// applySheetOps(model, ops, opts) changes model ({book, sheets: {id: sheet}}) in place and returns {results, undo,
// changed: {cells: Map(sid -> Set(addr)), sheets: Set(sid), structure: Set(sid) (formulas must be read again), layout: Set(sid)
// (sizes, charts, tables and the like), book, shifts: [{sheet, axis, at, count}] (rows or columns put in or taken out),
// renames: [{sheet, from, to}], sorts: [{sheet, at, count, c1, c2, order}] (the rows and columns a sort moved cells in;
// the row now at at + i was at at + order[i]), moves: the shifts and the sorts in the order
// they were made, with {sheet, of} for a tab copied from another and {sheet, back: true} for a deleted one put back}}.
// A bad op throws SheetOpError and leaves the model as it was. undo is the list of ops that takes back what the batch
// changed and nothing else (sheet-undo.js); opts.undo === false leaves it out. opts.engine (sheet-engine.js, on the same
// model) gives the values a sort or a pivot's headers go by; without it they are the cells' own.

import { parseAddr, parseRange, addr, colName, colIndex, rangeText, moveFormula, shiftFormula, renameSheetIn, dropSheetIn, refsIn, rewriteRefs, refRange, refTokenText, MAX_ROWS, MAX_COLS, sheetRef } from "./sheet-formula.js";
import { parseInput, isDateFormat, dateKind, finer } from "./sheet-format.js";
import { compareValues } from "./sheet-funcs.js";
import { chartParts, partsText, partsProblem, madeByRows, shiftChart, renameInChart, dropFromChart, moveInChart } from "./sheet-chart-range.js";
import { fitColumns } from "./sheet-fit.js";
import { rangesWithout, shownCells, headed } from "./sheet-op-parts.js";
import { readPivot, pivotFormula, PIVOT_VALUE_KINDS } from "./sheet-pivot.js";
import { diffSheet, diffBook, undoSheet, undoBook, sheetSum } from "./sheet-undo.js";
import { own } from "./own.js";
import { CELL_TYPES, CHART_TYPES, fitCell, fitOptions, fitSizes, fitFrozen, fitTable, fitChart, fitRule } from "./sheet-shape.js";

export class SheetOpError extends Error {}
const fail = (m) => { throw new SheetOpError(m); };

export const DEFAULT_W = 92;
export const DEFAULT_H = 23;
export { CELL_TYPES, CHART_TYPES };
// What a rule makes a cell look like: {fill, color}, null for what it leaves as it is. One that names neither gets a fill:
// red for too low, else green.
export const RULE_FILL = { lt: "#fde2e1" }, RULE_FILL_ELSE = "#dcf3e4";
const NONE = /^(none|transparent)$/i;
export function ruleLook(rule) {
  const color = rule.color || null;
  return { fill: rule.fill ? (NONE.test(rule.fill) ? null : rule.fill) : color ? null : RULE_FILL[rule.kind] || RULE_FILL_ELSE, color };
}
// The words format_cells has for a style, and how a cell keeps it.
const STYLE_WORDS = { bold: "b", italic: "i", underline: "u", strike: "st", strikethrough: "st", align: "al", valign: "va" };
const STYLE_KEYS = ["b", "i", "u", "st", "al", "va", "color", "fill", "size", "wrap", "font", "bt", "bb", "bl", "br"];
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

// A sheet's id: a word that is not one every object has (constructor, __proto__).
export const isSheetId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(id) && !(id in {});
// A named range's name. What is kept under "__proto__" would be lost.
const isName = (n) => /^[A-Za-z_][A-Za-z0-9_.]{0,60}$/.test(n) && n !== "__proto__";

export function emptyBook(name = "Sheet1") { return { v: 1, sheets: [{ id: "s1", name }], locale: "en-US", timeZone: null, names: {} }; }
export function emptySheet() { return { cells: {}, cols: {}, rows: {}, frozen: { rows: 0, cols: 0 }, merges: [], tables: [], charts: [], cf: [], protectedRanges: [] }; }

export function normalizeBook(b) {
  const out = { v: 1, sheets: [], locale: typeof b?.locale === "string" ? b.locale : "en-US", timeZone: typeof b?.timeZone === "string" ? b.timeZone : null, names: {} };
  const seen = new Set();
  for (const s of Array.isArray(b?.sheets) ? b.sheets : []) {
    if (!s || !isSheetId(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    out.sheets.push({ id: s.id, name: String(typeof s.name === "object" ? s.id : s.name || s.id).slice(0, 100), ...(s.hidden ? { hidden: true } : {}), ...(s.protected ? { protected: true } : {}) });
  }
  if (!out.sheets.length) out.sheets.push({ id: "s1", name: "Sheet1" });
  if (out.sheets.every((s) => s.hidden)) delete out.sheets[0].hidden;      // a workbook keeps at least one sheet shown
  if (b?.names && typeof b.names === "object") for (const [k, v] of Object.entries(b.names)) if (typeof v === "string" && isName(k)) out.names[k] = v;
  return out;
}
export function normalizeSheet(s) {
  const out = emptySheet();
  if (!s || typeof s !== "object") return out;
  if (s.cells && typeof s.cells === "object") for (const [a, c] of Object.entries(s.cells)) { const p = parseAddr(a), fit = p && fitCell(c); if (fit) out.cells[addr(p.r, p.c)] = fit; }
  out.cols = fitSizes(s.cols, "cols");
  out.rows = fitSizes(s.rows, "rows");
  out.frozen = fitFrozen(s.frozen);
  // one whose range can't be read is nowhere on the sheet
  const place = { merges: (x) => typeof x === "string" && x, tables: (x) => x.range, cf: (x) => x.rule && typeof x.rule === "object" && x.range, protectedRanges: (x) => typeof x === "string" && x };
  for (const [k, at] of Object.entries(place)) if (Array.isArray(s[k])) out[k] = s[k].filter((x) => x && parseRange(at(x)));
  out.tables = out.tables.map(fitTable);
  out.cf = out.cf.map((x) => ({ ...x, rule: fitRule(x.rule) }));
  if (Array.isArray(s.charts)) out.charts = s.charts.filter((x) => x && typeof x === "object" && !Array.isArray(x)).map(fitChart);
  return out;
}
// What is wrong with a part of a sheet as undo.sheet names it (cols: {B: {w: 80}}, merges: {"A1:B2": true}), or null.
function wrongPart(kind, k, x) {
  const num = (v) => v == null || (typeof v === "number" && Number.isFinite(v)), text = (v) => v == null || typeof v === "string";
  const range = (v) => typeof v === "string" && !!parseRange(v);
  const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  switch (kind) {
    case "cols": case "rows":
      if (kind === "cols" ? !(colIndex(k) >= 0 && colIndex(k) < MAX_COLS) : !(/^\d{1,7}$/.test(k) && Number(k) >= 1 && Number(k) <= MAX_ROWS)) return `${JSON.stringify(k)} is not one of the ${kind}`;
      return obj(x) && num(x.w) && num(x.h) ? null : `${k}'s size is a number`;
    case "frozen": return (k === "rows" || k === "cols") && Number.isInteger(x) && x >= 0 && x < MAX_ROWS ? null : "frozen is {rows, cols}, whole numbers";
    case "merges": case "protectedRanges": return x === true && range(k) ? null : `${JSON.stringify(k)} is not a range like A1:C3`;
    case "cf": return obj(x) && range(x.range) && obj(x.rule) ? null : "a conditional format has a range like A1:C3 and a rule";
    case "tables":
      if (!obj(x) || !range(x.range)) return "a table has a range like A1:C3";
      if (!text(x.name) || !text(x.query)) return "a table's name and query are text";
      return x.filters == null || (obj(x.filters) && Object.values(x.filters).every((f) => obj(f) && (f.values == null || Array.isArray(f.values)))) ? null : "a table's filters are {<column>: {values: [...]}}";
    case "charts":
      if (!obj(x) || !CHART_TYPES.includes(x.type)) return `a chart's type is one of ${CHART_TYPES.join(", ")}`;
      for (const f of ["w", "h", "dx", "dy"]) if (!num(x[f])) return `a chart's ${f} is a number`;
      if (!text(x.title) || !text(x.range) || (x.at != null && !parseAddr(x.at))) return "a chart's title and range are text, and at is a cell like B4";
      return null;
    default: return null;
  }
}

// A sheet's file, one cell per line, so a person or an agent can read it and a diff shows what changed.
export function sheetText(s) {
  const lines = ["{", '  "cells": {'];
  const keys = Object.keys(s.cells || {}).sort((a, b) => { const x = parseAddr(a), y = parseAddr(b); return x.r - y.r || x.c - y.c; });
  keys.forEach((k, i) => lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(s.cells[k])}${i < keys.length - 1 ? "," : ""}`));
  lines.push("  },");
  const rest = ["cols", "rows", "frozen", "merges", "tables", "charts", "cf", "protectedRanges"];
  rest.forEach((k, i) => lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(s[k] ?? (k === "frozen" ? { rows: 0, cols: 0 } : k === "cols" || k === "rows" ? {} : []))}${i < rest.length - 1 ? "," : ""}`));
  lines.push("}");
  return lines.join("\n") + "\n";
}

// ---------- finding things

export function sheetOf(model, ref) {
  const list = model.book.sheets;
  if (ref == null || ref === "") return list.find((s) => !s.hidden) || list[0];
  const s = list.find((x) => x.id === ref) || list.find((x) => x.name.toLowerCase() === String(ref).toLowerCase());
  if (!s) fail(`no sheet ${JSON.stringify(ref)}; the sheets are ${list.map((x) => `${x.id} (${x.name})`).join(", ")}`);
  return s;
}
function rangeOf(v, what = "range") {
  if (v && typeof v === "object" && Number.isInteger(v.r1)) return v;
  const g = parseRange(v);
  if (!g) fail(`${what} ${JSON.stringify(v)} is not a range like A1:C3, B:B or 2:5`);
  return g;
}
function addrOf(v, what = "at") {
  const p = parseAddr(v);
  if (!p) fail(`${what} ${JSON.stringify(v)} is not a cell like B4`);
  return p;
}
function colOf(v, what = "at") {
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_COLS) return v - 1;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v) - 1;
  const c = colIndex(String(v || ""));
  if (c < 0 || c >= MAX_COLS) fail(`${what} ${JSON.stringify(v)} is not a column like C or 3`);
  return c;
}
function rowOf(v, what = "at") {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ROWS) fail(`${what} ${JSON.stringify(v)} is not a row number`);
  return n - 1;
}
const posInt = (v, def = 1, what = "count") => { if (v == null) return def; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 100000) fail(`${what} must be a whole number from 1`); return n; };
export const usedOf = (sheet) => {
  let r = -1, c = -1;
  for (const a of Object.keys(sheet.cells)) { const p = parseAddr(a); if (p.r > r) r = p.r; if (p.c > c) c = p.c; }
  return { rows: r + 1, cols: c + 1 };
};
export const tableAt = (sheet, r, c) => (sheet.tables || []).find((t) => { const g = parseRange(t.range); return g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2; }) || null;
export const mergeAt = (sheet, r, c) => { for (const m of sheet.merges || []) { const g = parseRange(m); if (g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return g; } return null; };
const rid = (p) => p + Math.random().toString(36).slice(2, 9);
// The longest row of a block; there can be more rows than a call takes arguments.
export const widthOf = (rows) => rows.reduce((n, r) => Math.max(n, r.length), 0);
const isEmptyCell = (c) => !c || (c.v == null && !c.f && !c.fmt && !c.s && !c.type && !c.options && !c.protected);
const hasContent = (c) => !!c && (c.v != null && c.v !== "" || !!c.f);

// ---------- applying

// Ops that move cells or whole sheets: each has an op of its own that undoes it. The rest are undone by what they changed.
const MOVES = /^((rows|cols)\.(insert|delete)|sort|sheet\.(add|duplicate|delete|rename|move)|pivot\.add|undo\.(shift|sort|added|deleted))$/;
const restOf = ({ cells, ...rest }) => rest;

export function applySheetOps(model, ops, opts = {}) {
  if (!Array.isArray(ops)) fail("ops is a list of operations");
  const changed = { cells: new Map(), sheets: new Set(), structure: new Set(), layout: new Set(), book: false, shifts: [], renames: [], sorts: [], moves: [] };
  const results = [];
  const undo = [];
  const steps = [];
  let R = null, moving = false, ahead = false;
  // The values a sort or a pivot goes by are the ones the ops before it in the batch leave.
  const values = opts.engine && (() => {
    if (changed.book || changed.structure.size) { ahead = true; opts.engine.rebuild(); }
    else for (const [sid, set] of changed.cells) { ahead = true; opts.engine.touch(sid, [...set]); }
    return opts.engine.value;
  });
  // A deleted sheet that comes back while another one has its name by now gets a new one, and the rest of its undo means it.
  const meansIt = (op, i, to) => {
    let end = i + 1;
    while (String(ops[end]?.op).startsWith("undo.")) end++;
    ops = [...ops.slice(0, i + 1), ...carry([{ sheet: op.sheet, from: op.entry.name, to }], ops.slice(i + 1, end), namesIn(model)).ops, ...ops.slice(end)];
  };
  const close = () => { if (R && opts.undo !== false) undo.unshift(...undoOf(model, R)); R = null; };
  try {
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (!op || typeof op !== "object" || typeof op.op !== "string") fail("each op is an object with op, e.g. {op: \"cells.set\", at: \"A1\", values: [[1]]}");
      const fn = Object.hasOwn(OPS, op.op) ? OPS[op.op] : null;
      if (!fn) fail(`unknown op ${JSON.stringify(op.op)}; the ops are ${Object.keys(OPS).filter((k) => !k.startsWith("undo.")).join(", ")}`);
      const moves = MOVES.test(op.op);
      if (R && (moves || moving)) close();
      if (!R) { R = recorder(model, changed); steps.push(R); }
      moving = moves;
      const out = fn(model, op, R, { values: values || opts.values, engine: values && opts.engine, headed: opts.headed }) ?? null;
      results.push(out);
      if (op.op === "undo.deleted" && out.name !== op.entry.name) meansIt(op, i, out.name);
    }
    close();
  } catch (e) {
    // all or none: put back what the batch changed so far
    for (const step of steps.reverse()) step.putBack();
    if (ahead) opts.engine.rebuild();
    throw e;
  }
  return { results, undo, changed };
}

// What a run of ops changes: how the sheets and the book were before it, and the ops that undo the ones that move things.
function recorder(model, changed) {
  const cells = new Map();   // sid -> Map(addr -> old cell | null)
  const snaps = new Map();   // sid -> the sheet before: whole, or without its cells; null when it was not there
  const R = {
    cells, snaps, book0: null, back: [],
    book() { R.book0 ||= clone(model.book); changed.book = true; },
    sheet(sid) {
      const S = model.sheets[sid];
      if (!snaps.has(sid)) snaps.set(sid, S ? { ...clone(restOf(S)), cells: { ...S.cells } } : null);
      changed.sheets.add(sid); changed.structure.add(sid);
    },
    cell(sid, a) {
      changed.sheets.add(sid);
      let m = changed.cells.get(sid);
      if (!m) changed.cells.set(sid, (m = new Set()));
      m.add(a);
      if (snaps.has(sid) && (!snaps.get(sid) || snaps.get(sid).cells)) return;
      let u = cells.get(sid);
      if (!u) cells.set(sid, (u = new Map()));
      if (!u.has(a)) u.set(a, clone(model.sheets[sid].cells[a] ?? null));
    },
    // sizes, frozen panes, merges, tables, charts, formats by rule: the sheet changes, no formula does
    meta(sid) { if (!snaps.has(sid)) snaps.set(sid, clone(restOf(model.sheets[sid]))); changed.sheets.add(sid); changed.layout.add(sid); },
    shifted(s) { changed.shifts.push(s); changed.moves?.push(s); },
    renamed(s) { changed.renames.push(s); },
    sorted(s) { changed.sorts.push(s); changed.moves?.push(s); },
    moved(s) { changed.moves?.push(s); },
    // the op that undoes a move
    undoWith(op) { R.back.unshift(op); },
    putBack() {
      for (const [sid, S] of snaps) { if (!S) delete model.sheets[sid]; else if (S.cells) model.sheets[sid] = S; else Object.assign(model.sheets[sid], S); }
      for (const [sid, m] of cells) for (const [a, c] of m) { if (c == null) delete model.sheets[sid].cells[a]; else model.sheets[sid].cells[a] = c; }
      if (R.book0) model.book = R.book0;
    },
  };
  return R;
}

// The undo list of a run just applied: the moves back, then whatever they leave different from before (a formula that
// had lost its reference, the cells of a deleted row).
function undoOf(model, R) {
  for (const op of R.back) if (op.op === "undo.added") {
    const S = model.sheets[op.sheet];
    op.sum = sheetSum(S); op.entry = entryOf(model, op.sheet);
    // What it holds, when that can change by itself: formulas and charts follow the rows of the sheets they read.
    if (S.charts?.length || Object.values(S.cells).some((c) => c.f)) op.data = clone(S);
  }
  let now = model, R2 = null;
  if (R.back.some((op) => op.op !== "undo.added")) {
    now = { book: clone(model.book), sheets: {} };
    for (const [sid, S] of Object.entries(model.sheets)) now.sheets[sid] = { ...clone(restOf(S)), cells: { ...S.cells } };
    R2 = recorder(now, { cells: new Map(), sheets: new Set(), structure: new Set(), layout: new Set(), shifts: [], renames: [], sorts: [] });
    for (const op of R.back) OPS[op.op](now, op, R2, {});
  }
  const out = [...R.back];
  for (const sid of new Set([...R.snaps.keys(), ...R.cells.keys(), ...(R2 ? R2.cells.keys() : [])])) {
    const snap = R.snaps.get(sid), S = now.sheets[sid];
    if (snap === null || !S) continue;
    const u = R.cells.get(sid);
    const was = { ...(snap || {}), cells: snap?.cells || {} };
    const addrs = snap?.cells ? new Set([...Object.keys(snap.cells), ...Object.keys(S.cells)]) : new Set([...(u ? u.keys() : []), ...(R2?.cells.get(sid)?.keys() || [])]);
    if (!snap?.cells) for (const a of addrs) was.cells[a] = u?.has(a) ? u.get(a) : model.sheets[sid]?.cells[a] ?? null;
    const d = diffSheet(was, S, { cells: addrs, meta: !!snap });
    if (d) out.push({ op: "undo.sheet", sheet: sid, ...d });
  }
  if (R.book0) { const d = diffBook(R.book0, now.book); if (d) out.push({ op: "undo.book", ...d }); }
  return out;
}

const entryOf = (model, sid) => { const { id, ...entry } = model.book.sheets.find((s) => s.id === sid) || {}; return entry; };
function setCell(model, sid, a, cell, R) {
  if (cell) cell = fitCell(cell, (why) => fail(`${a}: ${why}`));
  R.cell(sid, a);
  const cells = model.sheets[sid].cells;
  if (cell == null || isEmptyCell(cell)) delete cells[a];
  else cells[a] = cell;
}

function forRange(g, fn, limit = 2000000) {
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > limit) fail("that range is too big");
  for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(r, c, addr(r, c));
}
// Whole rows or columns: only the cells there are.
function forUsed(sheet, g, fn) {
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 200000) return forRange(g, fn);
  for (const a of Object.keys(sheet.cells)) { const p = parseAddr(a); if (p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2) fn(p.r, p.c, a); }
}

// A value given for a cell -> the cell's new fields.
function cellFromValue(old, val, { raw, locale }) {
  const c = { ...(old || {}) };
  if (val === undefined) return old;
  if (val === null || val === "") { delete c.v; delete c.f; return c; }
  if (typeof val === "object" && !Array.isArray(val)) {
    for (const [k, v] of Object.entries(val)) {
      if (!["v", "f", "fmt", "s", "type", "options", "protected"].includes(k)) fail(`a cell has v, f, fmt, s, type, options or protected, not ${k}`);
      if (v === null) delete c[k]; else c[k] = clone(v);
    }
    if (c.f != null) { if (typeof c.f !== "string" || !c.f.startsWith("=")) fail("f is a formula that starts with ="); delete c.v; }
    if ("v" in val && val.v !== null) delete c.f;
    return c;
  }
  if (typeof val === "number") { if (!Number.isFinite(val)) fail("a number must be finite"); delete c.f; c.v = val; return c; }
  if (typeof val === "boolean") { delete c.f; c.v = val; return c; }
  if (typeof val !== "string") fail("a value is a number, text, true/false, null or a cell object");
  if (val.startsWith("=") && val.length > 1) { delete c.v; c.f = val; return c; }
  delete c.f;
  if (raw || c.fmt === "@") { c.v = val; return c; }
  if (c.type === "checkbox") { c.v = /^(true|1|yes|x|✓)$/i.test(val.trim()); return c; }
  if (c.type === "dropdown" || c.type === "person") { c.v = val; return c; }
  const p = parseInput(val, locale);
  if (p.f) { c.f = p.f; return c; }
  c.v = p.v;
  // the cell keeps its format, but $9.50 in $#,##0 has cents, and 25:30 in a cell for a clock's time is no 01:30
  if (p.fmt && (!c.fmt || c.fmt === "General" || finer(c.fmt, p.fmt) || (isDateFormat(p.fmt) && !isDateFormat(c.fmt)) || (p.fmt.startsWith("[h]") && dateKind(c.fmt) === "time" && !/\[/.test(c.fmt)))) c.fmt = p.fmt;
  return c;
}

// ---------- shifting everything that names rows or columns

export function shiftIndex(i, at, count) {
  if (count > 0) return i >= at ? i + count : i;
  const n = -count;
  if (i >= at + n) return i - n;
  if (i >= at) return null;
  return i;
}
export function shiftRangeText(text, axis, at, count) {
  const g = parseRange(text);
  if (!g) return text;
  const k1 = axis === "rows" ? "r1" : "c1", k2 = axis === "rows" ? "r2" : "c2";
  const whole = axis === "rows" ? (g.r1 === 0 && g.r2 === MAX_ROWS - 1) : (g.c1 === 0 && g.c2 === MAX_COLS - 1);
  if (whole) return text;
  let a = g[k1], b = g[k2];
  if (count > 0) {
    if (a >= at) a += count;
    if (b >= at) b = Math.min(b + count, (axis === "rows" ? MAX_ROWS : MAX_COLS) - 1);
    if (a > b) return null;
  }
  else {
    const n = -count, end = at + n;
    if (a >= at && b < end) return null;
    a = a >= end ? a - n : a >= at ? at : a;
    b = b >= end ? b - n : b >= at ? at - 1 : b;
  }
  return rangeText({ ...g, [k1]: a, [k2]: b });
}

function shiftTable(t, axis, at, count) {
  const nr = shiftRangeText(t.range, axis, at, count);
  if (!nr) return null;
  const out = { ...t, range: nr };
  if (axis === "cols" && t.filters) {
    const g0 = parseRange(t.range), g1 = parseRange(nr);
    const f = {};
    for (const [k, v] of Object.entries(t.filters)) { const abs = g0.c1 + Number(k); const j = shiftIndex(abs, at, count); if (j != null) f[j - g1.c1] = v; }
    out.filters = f;
  }
  return out;
}

function shiftSheet(model, sid, axis, at, count, R) {
  R.sheet(sid);
  R.shifted({ sheet: sid, axis, at, count });
  const S = model.sheets[sid];
  const name = model.book.sheets.find((s) => s.id === sid).name;
  const held = count < 0 ? rangeTexts(model, sid, axis, at, at - count) : [];
  const last = (axis === "rows" ? MAX_ROWS : MAX_COLS) - 1;
  if (count > 0) for (const [a, cell] of Object.entries(S.cells)) { const i = parseAddr(a)[axis === "rows" ? "r" : "c"]; if (i >= at && i + count > last && hasContent(cell)) fail(`that would push ${a} off the sheet`); }
  const cells = {};
  for (const [a, cell] of Object.entries(S.cells)) {
    const p = parseAddr(a);
    const r = axis === "rows" ? shiftIndex(p.r, at, count) : p.r;
    const c = axis === "cols" ? shiftIndex(p.c, at, count) : p.c;
    if (r == null || c == null || r >= MAX_ROWS || c >= MAX_COLS) continue;
    const nc = cell.f ? { ...cell, f: shiftFormula(cell.f, { sheet: name, axis, at, count, here: name }) } : cell;
    cells[addr(r, c)] = nc;
  }
  S.cells = cells;
  // sizes and hidden rows or columns
  const key = axis === "rows" ? "rows" : "cols";
  const sizes = {};
  for (const [k, v] of Object.entries(S[key] || {})) {
    const i = axis === "rows" ? Number(k) - 1 : colIndex(k);
    const j = shiftIndex(i, at, count);
    if (j == null || j < 0) continue;
    sizes[axis === "rows" ? String(j + 1) : colName(j)] = v;
  }
  S[key] = sizes;
  const fk = axis === "rows" ? "rows" : "cols";
  if (S.frozen?.[fk] > at) S.frozen[fk] = Math.max(at, S.frozen[fk] + count);
  S.merges = S.merges.map((m) => shiftRangeText(m, axis, at, count)).filter((m) => m && parseRange(m) && (parseRange(m).r1 !== parseRange(m).r2 || parseRange(m).c1 !== parseRange(m).c2));
  S.protectedRanges = (S.protectedRanges || []).map((m) => shiftRangeText(m, axis, at, count)).filter(Boolean);
  S.cf = (S.cf || []).map((f) => ({ ...f, range: shiftRangeText(f.range, axis, at, count) })).filter((f) => f.range);
  S.tables = (S.tables || []).map((t) => shiftTable(t, axis, at, count)).filter(Boolean);
  S.charts = (S.charts || []).map((ch) => {
    const out = { ...ch };
    const p = parseAddr(ch.at || "A1");
    if (p) { const r = axis === "rows" ? shiftIndex(p.r, at, count) ?? at : p.r; const c = axis === "cols" ? shiftIndex(p.c, at, count) ?? at : p.c; out.at = addr(Math.min(MAX_ROWS - 1, Math.max(0, r)), Math.min(MAX_COLS - 1, Math.max(0, c))); }
    return out;
  });
  // the cells each chart plots, on any sheet: a chart with none left says so ("#REF!") and stays
  eachChart(model, R, (ch, s) => shiftChart(ch, (x) => (x ?? s.name).toLowerCase() === name.toLowerCase(), axis, at, count, (t) => shiftRangeText(t, axis, at, count)));
  // formulas on other sheets that name this one
  for (const s of model.book.sheets) {
    if (s.id === sid || !model.sheets[s.id]) continue;
    for (const [a, cell] of Object.entries(model.sheets[s.id].cells)) {
      if (!cell.f || !cell.f.toLowerCase().includes(name.toLowerCase().replace(/'/g, "''"))) continue;
      const f = shiftFormula(cell.f, { sheet: name, axis, at, count, here: s.name });
      if (f !== cell.f) setCell(model, s.id, a, { ...cell, f }, R);
    }
  }
  // named ranges
  const names = {};
  for (const [n, ref] of Object.entries(model.book.names || {})) { const r = shiftName(ref, model, name, (t) => shiftRangeText(t, axis, at, count)); if (r) names[n] = r; }
  if (JSON.stringify(names) !== JSON.stringify(model.book.names || {})) { R.book(); model.book.names = names; }
  const kept = [];
  for (const h of held) {
    if (h.kind === "cells" && h.sheet === sid && (h.k = cellAfter(h.k, axis, at, count)) == null) continue;
    const now = h.kind === "cells" ? model.sheets[h.sheet].cells[h.k]?.f : h.kind === "names" ? model.book.names[h.k] : h.kind === "charts" ? model.sheets[h.sheet].charts.find((x) => x.id === h.k)?.range : shiftRangeText(h.was, axis, at, count);
    if (now != null && now !== h.was) kept.push({ ...h, now });
  }
  R.undoWith({ op: "undo.shift", sheet: sid, axis, at, count: -count, ...(kept.length ? { held: kept } : {}) });
}

// ---------- what reads into deleted rows or columns
//
// A delete's undo (undo.shift) holds the formulas, charts, names, tables, formats, merges and protected cells whose range
// lost some of its rows or columns: [{sheet, kind, k, was, now}], k the cell's address, the id or the name; now is the text the
// delete left and where it was then, was the text before. The undo gives back was to each that still says now: putting
// rows in at a range's edge doesn't tell whether they were in it.

const MERGED = new Set(["merges", "protectedRanges"]), LISTED = new Set(["tables", "charts", "cf"]);
const cellAfter = (a, axis, at, count) => { const p = parseAddr(a), k = axis === "rows" ? "r" : "c", i = shiftIndex(p[k], at, count); return i == null ? null : addr(...(k === "r" ? [i, p.c] : [p.r, i])); };
function rangeTexts(model, sid, axis, from, to) {
  const out = [], name = sheetOf(model, sid).name.toLowerCase(), k = axis === "rows" ? "r" : "c", most = axis === "rows" ? MAX_ROWS : MAX_COLS;
  const cut = (g) => g[k + 1] < to && g[k + 2] >= from && !(g[k + 1] >= from && g[k + 2] < to) && !(g[k + 1] === 0 && g[k + 2] === most - 1);
  const put = (sheet, kind, k, was, parts) => { if (parts.some((p) => (p.sheet ?? sheetOf(model, sheet).name).toLowerCase() === name && cut(p.g))) out.push({ sheet, kind, k, was }); };
  for (const { id } of model.book.sheets) {
    const S = model.sheets[id];
    for (const [a, c] of Object.entries(S?.cells || {})) if (c.f?.includes(":") && (id === sid || c.f.toLowerCase().includes(name.replace(/'/g, "''")))) put(id, "cells", a, c.f, refsIn(c.f).map((x) => ({ sheet: x.sheet, g: x.range })));
    for (const ch of S?.charts || []) put(id, "charts", ch.id, ch.range, chartParts(ch.range) || []);
  }
  const S = model.sheets[sid];
  for (const kind of ["tables", "cf"]) for (const x of S[kind] || []) put(sid, kind, x.id, x.range, [{ g: parseRange(x.range) }]);
  for (const kind of MERGED) for (const x of S[kind] || []) put(sid, kind, undefined, x, [{ g: parseRange(x) }]);
  const first = model.book.sheets[0].name;
  for (const [n, ref] of Object.entries(model.book.names || {})) put(sid, "names", n, ref, (chartParts(ref) || []).map((p) => ({ ...p, sheet: p.sheet ?? first })));
  return out;
}
// held, carried along with someone's moves: the ones before the undo, and what those are after it.
export function carryHeld(held, before, after, shift, names) {
  const first = names.values().next().value;
  const through = (text, h, k, moves) => {
    const here = names.get(h.sheet) ?? "";
    for (const m of moves) {
      const name = m.from ?? names.get(m.sheet), same = (x) => String(x).toLowerCase() === String(name).toLowerCase();
      if (text == null || name == null) return { text: null, k };
      if (m.order) {
        const p = h.kind === "cells" && h.sheet === m.sheet ? parseAddr(k) : null;
        if (!p || p.r < m.at || p.r >= m.at + m.order.length || p.c < m.c1 || p.c > m.c2) continue;
        const r = m.at + m.order.indexOf(p.r - m.at);
        text = moveFormula(text, r - p.r, 0); k = addr(r, p.c);
        continue;
      }
      const range = (t) => shiftRangeText(t, m.axis, m.at, m.count), shifts = m.axis != null;
      if (h.kind === "cells") {
        text = m.gone ? dropSheetIn(text, name) : shifts ? shiftFormula(text, { sheet: name, axis: m.axis, at: m.at, count: m.count, here }) : renameSheetIn(text, name, m.to);
        if (shifts && h.sheet === m.sheet) k = cellAfter(k, m.axis, m.at, m.count);
        if (k == null) return { text: null, k };
      } else if (h.kind === "charts") text = (m.gone ? dropFromChart({ range: text }, name) : shifts ? shiftChart({ range: text }, (x) => same(x ?? here), m.axis, m.at, m.count, range) : renameInChart({ range: text }, name, m.to)).range;
      else if (h.kind === "names") text = m.gone ? dropName(text, name) : shifts ? shiftName(text, { book: { sheets: [{ name: first }] } }, name, range) : renameInName(text, name, m.to);
      else if (shifts && h.sheet === m.sheet) text = range(text);
    }
    return { text, k };
  };
  return held.flatMap((h) => {
    const there = h.kind === "cells" && h.sheet === shift.sheet ? cellAfter(h.k, shift.axis, shift.at, shift.count) : h.k;
    const now = through(h.now, h, h.k, before), was = through(h.was, h, there, after);
    return now.text == null || was.text == null ? [] : [{ ...h, ...(h.k === undefined ? {} : { k: now.k }), now: now.text, was: was.text }];
  });
}
function checkHeld(held) {
  if (!Array.isArray(held) || !held.every((h) => h && typeof h === "object" && typeof h.was === "string" && typeof h.now === "string" && (h.k === undefined || typeof h.k === "string") && typeof h.sheet === "string"
    && (h.kind === "cells" ? parseAddr(h.k) && /^=./.test(h.was) : h.kind === "names" ? isName(h.k) && chartParts(h.was)?.length === 1 : h.kind === "charts" ? chartParts(h.was) : (MERGED.has(h.kind) || LISTED.has(h.kind)) && parseRange(h.was)))) fail("undo.shift's held is a list of ranges as they were");
}
// The ones in held that still say what the delete left, with their places in the sheet's lists.
function stillHeld(model, held) {
  const seen = new Set();
  return (held || []).flatMap((h) => {
    const S = model.sheets[h.sheet];
    if (h.kind === "names") return own(model.book.names, h.k) === h.now ? [h] : [];
    if (h.kind === "cells") return own(S?.cells, h.k)?.f === h.now ? [h] : [];
    const i = (S?.[h.kind] || []).findIndex((x, i) => !seen.has(`${h.sheet} ${h.kind} ${i}`) && (MERGED.has(h.kind) ? x === h.now : x.id === h.k && x.range === h.now));
    if (i < 0) return [];
    seen.add(`${h.sheet} ${h.kind} ${i}`);
    return [{ ...h, i }];
  });
}
// They say again what they said before the delete, once its rows or columns are back.
function giveBack(model, held, { sheet, axis, at, count }, R) {
  for (const h of held) {
    const S = model.sheets[h.sheet];
    if (h.kind === "names") { R.book(); model.book.names[h.k] = h.was; continue; }
    if (h.kind === "cells") { const a = h.sheet === sheet ? cellAfter(h.k, axis, at, count) : h.k; setCell(model, h.sheet, a, { ...S.cells[a], f: h.was }, R); continue; }
    R.meta(h.sheet);
    const x = S[h.kind][h.i], out = MERGED.has(h.kind) ? h.was : { ...x, range: h.was };
    if (h.kind === "tables" && x.filters) {      // a filter counts its column from the table's first
      const by = parseRange(x.range).c1 - parseRange(h.was).c1;
      out.filters = Object.fromEntries(Object.entries(x.filters).map(([k, f]) => [Number(k) + by, f]));
    }
    S[h.kind] = S[h.kind].map((y, i) => (i === h.i ? out : y));
  }
}
// A named range after rows or columns of the sheet called sheetName moved; null when all of it went.
function shiftName(ref, model, sheetName, shift) {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
  const sn = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : model.book.sheets[0].name;
  if (sn.toLowerCase() !== sheetName.toLowerCase()) return ref;
  const text = m ? m[3] : ref, was = text.replace(/\$/g, ""), r = shift(was);
  if (r === was) return ref;
  return r && `${sheetRef(sn)}!${text.includes("$") ? absolute(r) : r}`;
}
function renameInName(ref, from, to) {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
  const sn = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]);
  return sn && sn.toLowerCase() === from.toLowerCase() ? `${sheetRef(to)}!${m[3]}` : ref;
}
const dropName = (ref, name) => (ref.toLowerCase().startsWith(`${sheetRef(name)}!`.toLowerCase()) ? null : ref);
const absolute = (t) => t.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");

// fn(chart, its sheet) -> the chart as it is now, for every chart in the book; a sheet changes only when one did.
function eachChart(model, R, fn) {
  for (const s of model.book.sheets) {
    const S = model.sheets[s.id];
    if (!S?.charts?.length) continue;
    const next = S.charts.map((ch) => fn(ch, s));
    if (next.every((ch, i) => ch === S.charts[i])) continue;
    R.meta(s.id);
    model.sheets[s.id].charts = next;
  }
}
// The range given for a chart on the sheet own, written out: a block without a sheet's name is on the sheet of the one
// before it, and the chart's own sheet goes unnamed.
function chartRangeOf(model, own, text) {
  const parts = chartParts(text);
  if (!parts) fail(`range ${JSON.stringify(text)} is not a range like A1:C3, A1:A9,C1:C9 or Data!A1:C3`);
  let at = own;
  const out = parts.map((p) => { if (p.sheet != null) at = sheetOf(model, p.sheet); return { sheet: at === own ? null : at.name, g: p.g }; });
  const wrong = partsProblem(out);
  if (wrong) fail(`range: ${wrong}`);
  return out;
}
// The chart's yes-or-no fields an op gives. parts: the blocks of a new range, whose direction is settled here and kept.
function chartFlags(ch, op, parts = null) {
  if (parts && madeByRows(parts)) ch.byRows = true;
  for (const k of ["head", "labels"]) if (op[k] !== undefined) { if (typeof op[k] === "boolean") ch[k] = op[k]; else delete ch[k]; }
  if (op.byRows === null) delete ch.byRows; else if (op.byRows !== undefined) ch.byRows = !!op.byRows;
}

const lastColumn = (S) => { let c = 0; for (const a of Object.keys(S.cells)) { const p = parseAddr(a); if (p && p.c > c) c = p.c; } return c; };
function fitsSort(at, c1, c2, rows) { if (c2 >= MAX_COLS || at + rows > MAX_ROWS) fail("that range is too big to sort"); }
// Every row once: [2, 0, 1].
export const isOrder = (o) => Array.isArray(o) && o.length > 0 && !o.slice().sort((a, b) => a - b).some((x, i) => x !== i);
// The rows from at on, in the columns c1 to c2, in another order: the one at at + i is the one that was at at + order[i].
// back: an undo. A formula written since that would point off the sheet from its row's place keeps pointing where it did.
function orderRows(model, sid, at, c1, c2, order, R, back = false) {
  if (order.every((from, i) => from === i)) return;
  const S = model.sheets[sid], end = Math.min(c2, lastColumn(S));      // no cells after it
  const old = order.map((_, i) => { const row = []; for (let c = c1; c <= end; c++) row.push(S.cells[addr(at + i, c)] || null); return row; });
  order.forEach((from, i) => old[from].forEach((was, k) => {
    const a = addr(at + i, c1 + k), f = was?.f && moveFormula(was.f, i - from, 0), off = back && f && f.split("#REF!").length > was.f.split("#REF!").length;
    const cell = f && !off ? { ...was, f } : was;
    if (JSON.stringify(cell) !== JSON.stringify(S.cells[a] || null)) setCell(model, sid, a, clone(cell), R);
  }));
  R.undoWith({ op: "undo.sort", sheet: sid, at, c1, c2, order });
  R.sorted({ sheet: sid, at, count: order.length, c1, c2, order });
}

// Undo steps {undo: ops} waiting, the next one to undo last, while someone else puts in or takes out rows or columns
// (changed.shifts), gives a sheet another name ({sheet, from, to}) or deletes one ({sheet, gone: true}): their ops go to where everything is now, and what
// was in deleted rows or columns drops out. Each step is about the sheet as undoing the ones after it leaves it, so the
// move is seen from there: below rows I put in, it was higher up before they were.
// since: how many of the last steps were made after the move; those stay.
export function shiftSteps(model, steps, move, since = 0) {
  const names = namesIn(model);
  let moves = [move];
  steps.slice().reverse().forEach((s, i) => {
    const r = carry(i < since ? [] : moves, s.undo, names);
    if (i >= since) { s.undo = r.ops; moves = r.moves; }
  });
}
const namesIn = (model) => new Map(model.book.sheets.map((s) => [s.id, s.name]));

// Moves that came before ops, one after the other -> {ops, moves}: what comes to the same with the ops first. names: what the sheets are
// called before ops (id -> name); it ends as they are called after.
function carry(moves, ops, names) {
  const out = [];
  for (const op of ops) {
    let mine = [op], after = [];
    for (const m of moves) {
      const next = [];
      let on = [m];
      for (const o of mine) {
        const r = on.length === 1 ? carryOp(on[0], o, names) : carry(on, [o], new Map(names));
        next.push(...r.ops);
        on = r.moves;
      }
      mine = next;
      after.push(...on);
    }
    out.push(...mine);
    moves = after;
    if (op.op === "sheet.rename") calledNow(names, op.sheet, op.name);
    if (op.op === "undo.deleted") calledNow(names, op.sheet, op.entry?.name);
  }
  return { ops: out, moves };
}

// From here the sheet id has this name; another one made since that has it too is out of its reach.
function calledNow(names, id, name) {
  for (const [x, n] of names) if (x !== id && String(n).toLowerCase() === String(name).toLowerCase()) names.set(x, `\0${x}`);
  names.set(id, name);
}

function carryOp(move, op, names) {
  const { sheet, axis, at, count } = move, name = move.from ?? names.get(sheet);
  if (name == null) return { ops: [op], moves: [move] };
  const renamed = move.to != null, same = (x) => String(x).toLowerCase() === name.toLowerCase();
  const range = (t) => shiftRangeText(t, axis, at, count), index = (i) => shiftIndex(i, at, count), k = axis === "rows" ? "r" : "c";
  const formula = (cell, here) => {
    if (!cell?.f) return cell;
    const f = move.gone ? dropSheetIn(cell.f, name) : renamed ? renameSheetIn(cell.f, name, move.to) : shiftFormula(cell.f, { sheet: name, axis, at, count, here });
    return f === cell.f ? cell : { ...cell, f };
  };
  const chart = (ch, here) => (move.gone ? dropFromChart(ch, name) : renamed ? renameInChart(ch, name, move.to) : shiftChart(ch, (x) => same(x ?? here), axis, at, count, range));
  const each = (o, fn) => Object.fromEntries(Object.entries(o).map(([key, v]) => [key, v && fn(v)]));
  const rekey = (o, fn) => { const out = {}; for (const [key, v] of Object.entries(o)) { const j = fn(key); if (j != null) out[j] = v; } return out; };
  const cellAt = (a) => { const p = parseAddr(a), i = index(p[k]); return i == null ? null : addr(...(k === "r" ? [i, p.c] : [p.r, i])); };
  const merge = (m) => { const r = range(m), g = r && parseRange(r); return g && (g.r1 !== g.r2 || g.c1 !== g.c2) ? r : null; };

  if (op.op === "undo.sheet") {
    const here = names.get(op.sheet) ?? "", own = op.sheet === sheet && axis != null;
    const side = (part) => {
      if (!part) return part;
      const out = { ...part };
      if (part.cells) { out.cells = each(part.cells, (c) => formula(c, here)); if (own) out.cells = rekey(out.cells, cellAt); }
      if (part.charts) out.charts = each(part.charts, (ch) => chart(ch, here));
      if (!own) return out;
      if (part[axis]) out[axis] = rekey(part[axis], (x) => { const i = index(axis === "rows" ? Number(x) - 1 : colIndex(x)); return i == null ? null : axis === "rows" ? String(i + 1) : colName(i); });
      if (part.frozen?.[axis] > at) out.frozen = { ...part.frozen, [axis]: Math.max(at, part.frozen[axis] + count) };
      if (part.merges) out.merges = rekey(part.merges, merge);
      if (part.protectedRanges) out.protectedRanges = rekey(part.protectedRanges, range);
      if (part.tables) out.tables = each(part.tables, (t) => shiftTable(t, axis, at, count));
      if (part.cf) out.cf = each(part.cf, (x) => { const r = range(x.range); return r ? { ...x, range: r } : null; });
      if (out.charts) out.charts = each(out.charts, (ch) => { const p = parseAddr(ch.at || "A1"); p[k] = index(p[k]) ?? at; return { ...ch, at: addr(p.r, p.c) }; });
      return out;
    };
    const spots = own && op.at ? { at: { ...op.at, ...(op.at.merges ? { merges: rekey(op.at.merges, merge) } : {}), ...(op.at.protectedRanges ? { protectedRanges: rekey(op.at.protectedRanges, range) } : {}) } } : {};
    return { ops: [{ ...op, was: side(op.was), now: side(op.now), ...spots }], moves: [move] };
  }
  if (op.op === "undo.book" && (op.was.names || op.now.names)) {
    const moved = (list) => list && each(list, (ref) => (move.gone ? dropName(ref, name) : renamed ? renameInName(ref, name, move.to) : shiftName(ref, { book: { sheets: [{ name: names.values().next().value }] } }, name, range)));
    return { ops: [{ ...op, was: { ...op.was, names: moved(op.was.names) }, now: { ...op.now, names: moved(op.now.names) } }], moves: [move] };
  }
  // before the change deleted it, its id was another sheet's
  if (op.op === "undo.deleted" && op.sheet === sheet) return { ops: [op], moves: [] };
  if (op.op === "undo.deleted" && op.data) {
    const here = op.entry?.name ?? "";
    const data = { ...op.data, cells: each(op.data.cells || {}, (c) => formula(c, here)), charts: (op.data.charts || []).map((ch) => chart(ch, here)) };
    return { ops: [{ ...op, data }], moves: [move] };
  }
  // an added sheet is known by its formulas and charts, which follow the sheets they read
  if (op.op === "undo.added" && op.sheet !== sheet && op.data) {
    const here = op.entry?.name ?? names.get(op.sheet) ?? "";
    const data = { ...op.data, cells: each(op.data.cells || {}, (c) => formula(c, here)), charts: (op.data.charts || []).map((ch) => chart(ch, here)) };
    return { ops: [{ ...op, data, sum: sheetSum(data) }], moves: [move] };
  }
  if (op.op === "undo.sort" && op.sheet === sheet && axis != null) return carrySort(move, op);
  // the sheet goes, or had the name before: a move on it is nothing below, or is one from that name
  if (op.op === "undo.added" && op.sheet === sheet) return { ops: [op], moves: [] };
  if (op.op === "sheet.rename" && op.sheet === sheet && renamed) return { ops: [op], moves: [{ ...move, from: op.name }] };
  if (op.op === "undo.shift") {
    const r = op.sheet === sheet && op.axis === axis ? carryShift(move, op) : { ops: [op], moves: [move] };
    return op.held ? { ...r, ops: r.ops.map((o) => ({ ...o, held: carryHeld(op.held, [move], r.moves, op, names) })) } : r;
  }
  return { ops: [op], moves: [move] };
}

// Someone's rows (or columns) against the ones an undo.shift puts back or takes out.
export function carryShift(move, op) {
  const { at: q, count: c } = move, { at: p, count: n } = op;
  const to = (at, count) => ({ ...op, at, count }), then = (at, count) => ({ ...move, at, count });
  if (n > 0) {
    if (c > 0) return q <= p ? { ops: [to(p + c, n)], moves: [move] } : { ops: [op], moves: [then(q + n, c)] };
    const end = q - c;
    if (p <= q) return { ops: [op], moves: [then(q + n, c)] };
    if (p >= end) return { ops: [to(p + c, n)], moves: [move] };
    return { ops: [to(q, n)], moves: [then(p + n, p - end), then(q, q - p)] };    // taken out on both sides of it
  }
  const last = p - n;
  if (c > 0) {
    if (q <= p) return { ops: [to(p + c, n)], moves: [move] };
    if (q >= last) return { ops: [op], moves: [then(q + n, c)] };
    return { ops: [to(q + c, q - last), to(p, p - q)], moves: [then(p, c)] };      // put in among mine: those stay
  }
  const end = q - c, both = Math.max(0, Math.min(last, end) - Math.max(p, q));
  const mine = -n - both, theirs = -c - both;
  return {
    ops: mine ? [to(p <= q ? p : Math.max(q, p + c), -mine)] : [],
    moves: theirs ? [then(q <= p ? q : Math.max(p, q + n), -theirs)] : [],
  };
}
// Someone's rows or columns against a sort. Rows put in between the sorted ones stay where they are; rows taken out from
// among them were, before the sort, the ones it put there.
export function carrySort(move, op) {
  const { axis, at, count } = move, n = op.order.length, i = at - op.at;
  if (axis === "cols") {
    const g = parseRange(shiftRangeText(rangeText({ r1: 0, r2: 1, c1: op.c1, c2: op.c2 }), axis, at, count) || "");
    return { ops: g ? [{ ...op, c1: g.c1, c2: g.c2 }] : [], moves: [move] };
  }
  if (i >= n) return { ops: [op], moves: [move] };
  if (count > 0) {
    if (i <= 0) return { ops: [{ ...op, at: op.at + count }], moves: [move] };
    const there = op.order.map((to) => (to >= i ? to + count : to)), order = [...there.slice(0, i), ...Array.from({ length: count }, (_, k) => i + k), ...there.slice(i)];
    return { ops: [{ ...op, order }], moves: [move] };
  }
  if (i - count <= 0) return { ops: [{ ...op, at: op.at + count }], moves: [move] };
  const goes = (k) => k >= i && k < i - count, left = op.order.filter((_, k) => !goes(k)), places = left.slice().sort((a, b) => a - b);
  const rows = [];
  for (let k = i; k < i - count; k++) rows.push(op.at + (k >= 0 && k < n ? op.order[k] : k));
  const moves = [];
  for (const r of rows.sort((a, b) => b - a)) { const last = moves.at(-1); if (last && last.at === r + 1) { last.at = r; last.count--; } else moves.push({ ...move, at: r, count: -1 }); }
  return { ops: left.length ? [{ ...op, at: Math.min(op.at, at), order: left.map((to) => places.indexOf(to)) }] : [], moves };
}
// ---------- series for the fill handle

const WEEKDAYS = [["sun", "mon", "tue", "wed", "thu", "fri", "sat"], ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]];
const MONTHS = [["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]];
function caseLike(sample, word) {
  if (sample === sample.toUpperCase()) return word.toUpperCase();
  if (sample[0] === sample[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}
function cycleOf(s) {
  const t = s.trim().toLowerCase();
  for (const lists of [WEEKDAYS, MONTHS]) for (const list of lists) { const i = list.indexOf(t); if (i >= 0) return { list, i }; }
  return null;
}

// The values that continue src (raw cells in fill order) for n more cells. Each output: a cell, with its offset from
// the source cell it came from (for moving formulas).
export function seriesFrom(src, n) {
  const k = src.length;
  const vals = src.map((c) => c?.v);
  const out = [];
  const allNum = k >= 1 && src.every((c) => c && !c.f && typeof c.v === "number");
  const dates = allNum && src.every((c) => c.fmt && isDateFormat(c.fmt));
  if (allNum && (k >= 2 || dates)) {
    let step;
    if (k === 1) step = 1;
    else step = (vals[k - 1] - vals[0]) / (k - 1);
    for (let i = 0; i < n; i++) out.push({ cell: { ...src[(k + i) % k], v: Number((vals[k - 1] + step * (i + 1)).toPrecision(15)) }, from: (k + i) % k });
    return out;
  }
  if (k >= 1 && src.every((c) => c && !c.f && typeof c.v === "string" && cycleOf(c.v))) {
    const cy = cycleOf(src[k - 1].v);
    const step = k >= 2 ? ((cycleOf(src[k - 1].v).i - cycleOf(src[k - 2].v).i) + cy.list.length) % cy.list.length || 1 : 1;
    for (let i = 0; i < n; i++) out.push({ cell: { ...src[(k + i) % k], v: caseLike(src[k - 1].v, cy.list[(cy.i + step * (i + 1)) % cy.list.length]) }, from: (k + i) % k });
    return out;
  }
  if (k >= 1 && src.every((c) => c && !c.f && typeof c.v === "string" && /^(.*?)(\d+)$/.test(c.v))) {
    const m = /^(.*?)(\d+)$/.exec(src[k - 1].v);
    const first = /^(.*?)(\d+)$/.exec(src[0].v);
    const step = k >= 2 && first[1] === m[1] ? (Number(m[2]) - Number(first[2])) / (k - 1) || 1 : 1;
    for (let i = 0; i < n; i++) out.push({ cell: { ...src[(k + i) % k], v: m[1] + String(Number(m[2]) + Math.round(step * (i + 1))).padStart(m[2].length, "0") }, from: (k + i) % k });
    return out;
  }
  for (let i = 0; i < n; i++) out.push({ cell: src[i % k] ? { ...src[i % k] } : null, from: i % k, copy: true });
  return out;
}

// ---------- the ops

const OPS = {
  "cells.set"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const p = addrOf(op.at);
    if (!Array.isArray(op.values) || !op.values.every(Array.isArray)) fail("values is a list of rows, e.g. [[\"Day\", \"Run km\"], [\"Mon\", 5]]");
    if (op.values.length * widthOf(op.values) > 500000) fail("at most 500,000 cells at once");
    const S = model.sheets[s.id];
    op.values.forEach((row, i) => row.forEach((val, j) => {
      const r = p.r + i, c = p.c + j;
      if (r >= MAX_ROWS || c >= MAX_COLS) fail("the values run off the sheet");
      const a = addr(r, c);
      if (val === undefined) return;
      const nc = cellFromValue(S.cells[a], val, { raw: !!op.raw, locale: model.book.locale });
      if (nc !== S.cells[a]) setCell(model, s.id, a, nc, R);
    }));
    return { sheet: s.id, range: rangeText({ r1: p.r, c1: p.c, r2: p.r + op.values.length - 1, c2: p.c + Math.max(1, widthOf(op.values)) - 1 }) };
  },

  "cells.put"(model, op, R) {
    const s = Object.hasOwn(model.sheets, op.sheet) ? { id: op.sheet } : sheetOf(model, op.sheet);
    if (!op.cells || typeof op.cells !== "object") fail("cells is {A1: cell or null}");
    for (const [a, cell] of Object.entries(op.cells)) {
      const p = addrOf(a, "a cell");
      if (cell != null && (typeof cell !== "object" || Array.isArray(cell))) fail(`cells.${a} is a cell object or null`);
      if (cell?.f != null && (typeof cell.f !== "string" || !cell.f.startsWith("="))) fail(`cells.${a}.f is a formula that starts with =`);
      setCell(model, s.id, addr(p.r, p.c), clone(cell), R);
    }
  },

  "cells.clear"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const what = op.what || "contents";
    if (!["all", "contents", "formats"].includes(what)) fail("what is all, contents or formats");
    const S = model.sheets[s.id];
    forUsed(S, g, (r, c, a) => {
      const old = S.cells[a];
      if (!old) return;
      let nc;
      if (what === "all") nc = null;
      else if (what === "contents") { nc = { ...old }; delete nc.v; delete nc.f; if (nc.type === "checkbox") nc.v = false; }
      else { nc = {}; if (old.v != null) nc.v = old.v; if (old.f) nc.f = old.f; }
      setCell(model, s.id, a, nc, R);
    });
  },

  "cells.format"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    if (op.type !== undefined && op.type !== null && !CELL_TYPES.includes(op.type)) fail(`type is one of ${CELL_TYPES.join(", ")}, or null`);
    if (op.style != null && (typeof op.style !== "object" || Array.isArray(op.style))) fail("style is an object: {b: true, fill: \"#fde68a\", ...}");
    // in style or beside it, in either spelling
    const style = {};
    for (const [k, v] of Object.entries(op.style || {})) { const key = STYLE_WORDS[k] || k; if (!STYLE_KEYS.includes(key)) fail(`style has no ${k}; its keys are ${STYLE_KEYS.join(", ")}, or ${Object.keys(STYLE_WORDS).join(", ")}`); style[key] = v; }
    for (const k of [...Object.keys(STYLE_WORDS), ...STYLE_KEYS]) if (op[k] !== undefined) style[STYLE_WORDS[k] || k] ??= op[k];
    if (op.fmt !== undefined && op.fmt !== null && typeof op.fmt !== "string") fail("fmt is a number format like 0.00 or yyyy-mm-dd, or null");
    const each = (r, c, a) => {
      const old = S.cells[a];
      const nc = { ...(old || {}) };
      if (op.fmt !== undefined) { if (op.fmt === null || op.fmt === "General") delete nc.fmt; else nc.fmt = op.fmt; }
      if (Object.keys(style).length) {
        const st = { ...(nc.s || {}) };
        for (const [k, v] of Object.entries(style)) { if (v === null || v === false || v === "") delete st[k]; else st[k] = v; }
        if (Object.keys(st).length) nc.s = st; else delete nc.s;
      }
      if (op.type !== undefined) {
        if (op.type === null) { delete nc.type; delete nc.options; }
        else {
          nc.type = op.type;
          if (op.type === "checkbox") { nc.v = nc.v === true || nc.v === 1 || (typeof nc.v === "string" && /^(true|yes|x)$/i.test(nc.v)); delete nc.f; }
          if (op.type === "date" && !nc.fmt) nc.fmt = "mmm d, yyyy";
          if (op.type !== "dropdown") delete nc.options;
        }
      }
      if (op.options !== undefined) {
        if (op.options === null) delete nc.options;
        else {
          nc.options = fitOptions(op.options, fail);
        }
      }
      if (op.protected !== undefined) { if (op.protected) nc.protected = true; else delete nc.protected; }
      setCell(model, s.id, a, nc, R);
    };
    // A whole column or row formats the cells there are (the rest take it from the column when typed into).
    if (op.type !== undefined || (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 200000) forRange(g, each);
    else forUsed(S, g, each);
  },

  "cells.borders"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    const kind = op.kind || "all";
    if (!["all", "outer", "inner", "top", "bottom", "left", "right", "none", "horizontal", "vertical"].includes(kind)) fail("kind is all, outer, inner, top, bottom, left, right, horizontal, vertical or none");
    if (op.color != null && typeof op.color !== "string") fail("color is text");
    const line = `${["thin", "medium", "thick", "dashed", "dotted"].includes(op.style) ? op.style : "thin"} ${op.color || "#1f2937"}`;
    forRange(g, (r, c, a) => {
      const old = S.cells[a];
      const st = { ...(old?.s || {}) };
      const put = (k, on) => { if (on) st[k] = line; };
      if (kind === "none") { delete st.bt; delete st.bb; delete st.bl; delete st.br; }
      else {
        put("bt", kind === "all" || kind === "top" && r === g.r1 || kind === "outer" && r === g.r1 || (kind === "inner" || kind === "horizontal") && r > g.r1);
        put("bb", kind === "all" || kind === "bottom" && r === g.r2 || kind === "outer" && r === g.r2 || (kind === "inner" || kind === "horizontal") && r < g.r2);
        put("bl", kind === "all" || kind === "left" && c === g.c1 || kind === "outer" && c === g.c1 || (kind === "inner" || kind === "vertical") && c > g.c1);
        put("br", kind === "all" || kind === "right" && c === g.c2 || kind === "outer" && c === g.c2 || (kind === "inner" || kind === "vertical") && c < g.c2);
      }
      const nc = { ...(old || {}) };
      if (Object.keys(st).length) nc.s = st; else delete nc.s;
      setCell(model, s.id, a, nc, R);
    });
  },

  "cells.fill"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const f = rangeOf(op.from, "from"), t = rangeOf(op.to, "to");
    const S = model.sheets[s.id];
    let dir;
    if (t.c1 === f.c1 && t.c2 === f.c2 && t.r1 === f.r1 && t.r2 > f.r2) dir = "down";
    else if (t.c1 === f.c1 && t.c2 === f.c2 && t.r2 === f.r2 && t.r1 < f.r1) dir = "up";
    else if (t.r1 === f.r1 && t.r2 === f.r2 && t.c1 === f.c1 && t.c2 > f.c2) dir = "right";
    else if (t.r1 === f.r1 && t.r2 === f.r2 && t.c2 === f.c2 && t.c1 < f.c1) dir = "left";
    else fail("to is from made longer in one direction: down, up, right or left");
    const vertical = dir === "down" || dir === "up";
    const skip = new Set(Array.isArray(op.skip) ? op.skip.map((r) => Number(r) - 1) : []);
    const lines = vertical ? [f.c1, f.c2] : [f.r1, f.r2];
    for (let L = lines[0]; L <= lines[1]; L++) {
      const srcPos = [], rows = [];
      if (!vertical && skip.has(L)) continue;
      if (vertical) for (let r = f.r1; r <= f.r2; r++) { if (!skip.has(r) || f.r1 === f.r2) srcPos.push([r, L]); } else for (let c = f.c1; c <= f.c2; c++) srcPos.push([L, c]);
      if (dir === "up" || dir === "left") srcPos.reverse();
      const src = srcPos.map(([r, c]) => S.cells[addr(r, c)] || null);
      if (!src.length) continue;
      if (dir === "down") for (let r = f.r2 + 1; r <= t.r2; r++) { if (!skip.has(r)) rows.push(r); }
      if (dir === "up") for (let r = f.r1 - 1; r >= t.r1; r--) { if (!skip.has(r)) rows.push(r); }
      const n = vertical ? rows.length : (t.c2 - t.c1) - (f.c2 - f.c1);
      const seq = src.some((x) => x && (x.v != null || x.f)) ? seriesFrom(src, n) : Array.from({ length: n }, (_, i) => ({ cell: src[i % src.length] ? { ...src[i % src.length] } : null, from: i % src.length }));
      seq.forEach((o, i) => {
        const step = i + 1;
        const [r0, c0] = srcPos[srcPos.length - 1];
        const r = vertical ? rows[i] : r0;
        const c = dir === "right" ? c0 + step : dir === "left" ? c0 - step : c0;
        let cell = o.cell ? clone(o.cell) : null;
        if (cell?.f) { const [sr, sc] = srcPos[o.from]; cell.f = moveFormula(cell.f, r - sr, c - sc); }
        setCell(model, s.id, addr(r, c), cell, R);
      });
    }
    return { sheet: s.id, range: rangeText(t) };
  },

  "cells.copy"(model, op, R, opts) {
    const s = sheetOf(model, op.sheet);
    const from = sheetOf(model, op.fromSheet ?? op.sheet);
    const f = rangeOf(op.from, "from");
    // the rows of the block that go along: after a cut all of them, else without the ones in skip
    const skip = new Set(!op.cut && Array.isArray(op.skip) ? op.skip.map((r) => Number(r) - 1) : []);
    const rows = [];
    for (let r = f.r1; r <= f.r2; r++) if (!skip.has(r)) rows.push(r);
    if (!rows.length) return { sheet: s.id, range: null };
    const tg = typeof op.to === "string" && op.to.includes(":") ? rangeOf(op.to, "to") : (() => { const p = addrOf(op.to, "to"); return { r1: p.r, c1: p.c, r2: p.r + rows.length - 1, c2: p.c + f.c2 - f.c1 }; })();
    const H = rows.length, W = f.c2 - f.c1 + 1;
    const src = model.sheets[from.id];
    const block = [];
    for (let r = 0; r < H; r++) { const row = []; for (let c = 0; c < W; c++) row.push(clone(src.cells[addr(rows[r], f.c1 + c)] || null)); block.push(row); }
    const shown = op.values ? shownCells(src, from.id, rows, f.c1, f.c2, { value: opts.values?.(), engine: opts.engine }) : null;
    if (op.cut) forRange(f, (r, c, a) => setCell(model, from.id, a, null, R));
    // Cut and pasted, the cells take the references to them along (as a spreadsheet does): a reference that lies
    // wholly inside the cut block, from anywhere in the book, now points where the block went.
    const follow = (text, here, where) => rewriteRefs(text, (t) => {
      const target = t.sheet != null ? t.sheet : here;
      if (String(target).toLowerCase() !== from.name.toLowerCase() || t.kind === "rows" || t.kind === "cols") return undefined;
      const g = refRange(t);
      if (g.r1 < f.r1 || g.r2 > f.r2 || g.c1 < f.c1 || g.c2 > f.c2) return undefined;
      const dr = tg.r1 - f.r1, dc = tg.c1 - f.c1;
      const parts = t.parts.map((q) => ({ ...q, ...(q.r != null ? { r: q.r + dr } : {}), ...(q.c != null ? { c: q.c + dc } : {}) }));
      return refTokenText({ ...t, sheet: s.name.toLowerCase() === String(where).toLowerCase() ? null : s.name, parts });
    });
    if (op.cut) {
      for (const bs of model.book.sheets) {
        const S2 = model.sheets[bs.id];
        if (!S2) continue;
        for (const [a, cell] of Object.entries(S2.cells)) {
          if (!cell?.f) continue;
          const nf = follow(cell.f, bs.name, bs.name);
          if (nf !== cell.f) setCell(model, bs.id, a, { ...cell, f: nf }, R);
        }
      }
      for (const row of block) for (let i = 0; i < row.length; i++) if (row[i]?.f) row[i] = { ...row[i], f: follow(row[i].f, from.name, s.name) };
      eachChart(model, R, (ch, own) => moveInChart(ch, own.name, from.name, f, s.name, tg.r1 - f.r1, tg.c1 - f.c1));
    }
    const TH = Math.max(H, (tg.r2 - tg.r1 + 1) - ((tg.r2 - tg.r1 + 1) % H)), TW = Math.max(W, (tg.c2 - tg.c1 + 1) - ((tg.c2 - tg.c1 + 1) % W));
    for (let r = 0; r < TH; r++) for (let c = 0; c < TW; c++) {
      const tr = tg.r1 + r, tc = tg.c1 + c;
      if (tr >= MAX_ROWS || tc >= MAX_COLS) continue;
      let cell = block[r % H][c % W];
      cell = cell ? { ...cell } : null;
      if (cell?.f && !op.cut) cell.f = moveFormula(cell.f, tr - rows[r % H], tc - (f.c1 + c % W));
      if (shown) { const own = model.sheets[s.id].cells[addr(tr, tc)]?.fmt; cell = shown[r % H][c % W]; if (cell && own) cell = { ...cell, fmt: own }; }
      setCell(model, s.id, addr(tr, tc), cell, R);
    }
    return { sheet: s.id, range: rangeText({ r1: tg.r1, c1: tg.c1, r2: tg.r1 + TH - 1, c2: tg.c1 + TW - 1 }) };
  },

  "rows.insert"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "rows", rowOf(op.at), posInt(op.count), R); },
  "rows.delete"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "rows", rowOf(op.at), -posInt(op.count), R); },
  "cols.insert"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "cols", colOf(op.at), posInt(op.count), R); },
  "cols.delete"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "cols", colOf(op.at), -posInt(op.count), R); },

  "rows.resize"(model, op, R) { sizeOp(model, op, R, "rows", "h"); },
  "cols.resize"(model, op, R) { sizeOp(model, op, R, "cols", "w"); },
  // Widths for what an agent wrote: only columns nobody sized, only wider. fit marks them, so they can grow again.
  "cols.fit"(model, op, R, opts) {
    const s = model.book.sheets.find((x) => x.id === op.sheet || x.name.toLowerCase() === String(op.sheet ?? "").toLowerCase()) || (op.sheet == null ? sheetOf(model) : null);
    if (!s || !opts.engine) return;
    opts.values();
    const S = model.sheets[s.id];
    if (!Array.isArray(op.ranges)) fail("ranges is a list of ranges, e.g. [\"A1:C9\"]");
    for (const text of op.ranges) {
      const g = { ...rangeOf(text) };
      for (const spill of spillsOf(opts.engine, s.id, S, g)) { g.r2 = Math.max(g.r2, spill.r2); g.c2 = Math.max(g.c2, spill.c2); }
      const wide = fitColumns({ S, g, engine: opts.engine, sid: s.id });
      if (!wide.size) continue;
      R.meta(s.id);
      S.cols ||= {};
      for (const [c, w] of wide) S.cols[colName(c)] = { ...(S.cols[colName(c)] || {}), w, fit: true };
    }
  },
  "rows.hide"(model, op, R) { sizeOp(model, op, R, "rows", "hidden"); },
  "cols.hide"(model, op, R) { sizeOp(model, op, R, "cols", "hidden"); },

  "sheet.add"(model, op, R) {
    R.book();
    let id = op.id;
    if (id != null && (!isSheetId(id) || model.book.sheets.some((s) => s.id === id))) fail("id is new: letters, digits, dash, underscore");
    // An id of its own for good: one that was a deleted sheet's would pass for it in a change still to be undone.
    if (!id) { let n = model.book.sheets.length + 1; do id = `s${n++}${rid("")}`; while (model.book.sheets.some((s) => s.id === id) || model.sheets[id]); }
    const name = uniqueName(model, op.name ? cleanName(op.name) : `Sheet${model.book.sheets.length + 1}`);
    const at = op.at == null ? model.book.sheets.length : Math.max(0, Math.min(model.book.sheets.length, Number(op.at) || 0));
    R.sheet(id);
    model.sheets[id] = op.data ? normalizeSheet(op.data) : emptySheet();
    model.book.sheets.splice(at, 0, { id, name });
    R.undoWith({ op: "undo.added", sheet: id });
    return { id, name };
  },
  "sheet.rename"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.was != null && s.name !== op.was) fail("the sheet has another name by now");
    const name = cleanName(op.name);
    if (model.book.sheets.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase())) fail(`there is a sheet called ${name} already`);
    const from = s.name;
    R.book();
    R.undoWith({ op: "sheet.rename", sheet: s.id, name: from, was: name });
    R.renamed({ sheet: s.id, from, to: name });
    s.name = name;
    for (const x of model.book.sheets) for (const [a, cell] of Object.entries(model.sheets[x.id]?.cells || {})) {
      if (!cell.f) continue;
      const f = renameSheetIn(cell.f, from, name);
      if (f !== cell.f) setCell(model, x.id, a, { ...cell, f }, R);
    }
    eachChart(model, R, (ch) => renameInChart(ch, from, name));
    for (const [n, ref] of Object.entries(model.book.names)) model.book.names[n] = renameInName(ref, from, name);
    return { id: s.id, name };
  },
  "sheet.move"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.book();
    const at = model.book.sheets.indexOf(s);
    R.undoWith({ op: "sheet.move", sheet: s.id, to: at, after: model.book.sheets[at - 1]?.id ?? null });
    const list = model.book.sheets.filter((x) => x !== s);
    // after: the sheet it goes right after, while that is there
    const prev = op.after != null ? list.findIndex((x) => x.id === op.after) : -1;
    const to = prev >= 0 ? prev + 1 : Math.max(0, Math.min(list.length, Number(op.to) || 0));
    list.splice(to, 0, s);
    model.book.sheets = list;
  },
  "sheet.duplicate"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const data = clone(model.sheets[s.id]);
    // ids the page and the server both arrive at: the new sheet's id given (or the next free one), the rest from it
    const at = model.book.sheets.indexOf(s) + 1;
    let id = op.id;
    // An id of its own for good: one that was a deleted sheet's would pass for it in a change still to be undone.
    if (!id) { let n = model.book.sheets.length + 1; do id = `s${n++}${rid("")}`; while (model.book.sheets.some((x) => x.id === id) || model.sheets[id]); }
    for (const ch of data.charts || []) ch.id = `${ch.id}-${id}`.slice(0, 40);
    for (const t of data.tables || []) t.id = `${t.id}-${id}`.slice(0, 40);
    const made = OPS["sheet.add"](model, { name: op.name || `${s.name} copy`, at, data, id }, R);
    R.moved({ sheet: id, of: s.id });
    return made;
  },
  "sheet.hide"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.hidden !== false && model.book.sheets.filter((x) => !x.hidden && x !== s).length === 0) fail("a workbook keeps at least one sheet shown");
    R.book();
    if (op.hidden === false) delete s.hidden; else s.hidden = true;
  },
  "sheet.protect"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.book();
    if (op.on === false) delete s.protected; else s.protected = true;
  },
  "sheet.delete"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (model.book.sheets.length < 2) fail("a workbook keeps at least one sheet");
    if (!s.hidden && model.book.sheets.filter((x) => !x.hidden).length < 2) fail("a workbook keeps at least one sheet shown");
    R.book();
    R.sheet(s.id);
    const at = model.book.sheets.indexOf(s);
    R.undoWith({ op: "undo.deleted", sheet: s.id, entry: { ...s }, at, after: model.book.sheets[at - 1]?.id ?? null, data: model.sheets[s.id] });
    model.book.sheets = model.book.sheets.filter((x) => x !== s);
    delete model.sheets[s.id];
    for (const x of model.book.sheets) for (const [a, cell] of Object.entries(model.sheets[x.id]?.cells || {})) {
      if (!cell.f) continue;
      const f = dropSheetIn(cell.f, s.name);
      if (f !== cell.f) setCell(model, x.id, a, { ...cell, f }, R);
    }
    eachChart(model, R, (ch) => dropFromChart(ch, s.name));
    for (const [n, ref] of Object.entries(model.book.names)) if (!dropName(ref, s.name)) delete model.book.names[n];
  },

  freeze(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.meta(s.id);
    const S = model.sheets[s.id];
    const fr = { ...(S.frozen || { rows: 0, cols: 0 }) };
    if (op.rows != null) { const n = Number(op.rows); if (!Number.isInteger(n) || n < 0 || n > 100) fail("rows is 0 to 100"); fr.rows = n; }
    if (op.cols != null) { const n = Number(op.cols); if (!Number.isInteger(n) || n < 0 || n > 26) fail("cols is 0 to 26"); fr.cols = n; }
    S.frozen = fr;
  },
  merge(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    if (g.r1 === g.r2 && g.c1 === g.c2) fail("merge two or more cells");
    if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 10000) fail("that merge is too big");
    const S = model.sheets[s.id];
    R.meta(s.id);
    S.merges = S.merges.filter((m) => { const h = parseRange(m); return h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2; });
    S.merges.push(rangeText(g));
    // only the top left cell keeps its value
    forRange(g, (r, c, a) => { if ((r !== g.r1 || c !== g.c1) && hasContent(S.cells[a])) { const nc = { ...S.cells[a] }; delete nc.v; delete nc.f; setCell(model, s.id, a, nc, R); } });
  },
  unmerge(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    R.meta(s.id);
    S.merges = S.merges.filter((m) => { const h = parseRange(m); return h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2; });
  },

  "table.add"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    for (const t of S.tables) { const h = parseRange(t.range); if (!(h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2)) fail(`it overlaps table ${t.name || t.id} (${t.range})`); }
    if (g.r2 - g.r1 < 1) fail("a table has a header row and at least one row under it");
    R.meta(s.id);
    const id = op.id && /^[A-Za-z0-9_-]{1,40}$/.test(op.id) ? op.id : rid("t");
    const t = { id, range: rangeText(g), header: op.header !== false, ...(op.name ? { name: String(op.name).slice(0, 80) } : {}) };
    S.tables.push(t);
    return { id };
  },
  "table.update"(model, op, R) {
    const { S, t, s } = tableOp(model, op);
    R.meta(s.id);
    if (op.range != null) {
      const g = rangeOf(op.range), was = op.grow ? parseRange(t.range) : null;      // grow: two people typing under it, the longer one stays
      t.range = rangeText(was ? { r1: Math.min(g.r1, was.r1), c1: Math.min(g.c1, was.c1), r2: Math.max(g.r2, was.r2), c2: Math.max(g.c2, was.c2) } : g);
    }
    if (op.name !== undefined) { if (op.name) t.name = String(op.name).slice(0, 80); else delete t.name; }
    if (op.header !== undefined) t.header = !!op.header;
    return { id: t.id };
  },
  "table.remove"(model, op, R) {
    const { S, t, s } = tableOp(model, op);
    R.meta(s.id);
    S.tables = S.tables.filter((x) => x !== t);
  },

  sort(model, op, R, opts) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    // The order a page has sorted them in already: the same one here, also when a value in them is another by now.
    if (op.order != null) {
      const { at, c1, c2, order } = op;
      if (![at, c1, c2].every((x) => Number.isInteger(x) && x >= 0) || c2 < c1 || !isOrder(order)) fail("a sort with an order has at, c1 and c2 with it");
      fitsSort(at, c1, c2, order.length);
      orderRows(model, s.id, at, c1, c2, order, R);
      return { at, c1, c2, order };
    }
    let g, header, first = null;
    if (op.table) { const t = tableOp(model, op).t; g = parseRange(t.range); header = t.header !== false; }
    else { g = rangeOf(op.range); header = !!op.header; }
    const by = Array.isArray(op.by) ? op.by : op.col != null ? [{ col: op.col, desc: !!op.desc }] : null;
    if (!by || !by.length || !by.every((k) => k && typeof k === "object")) fail("by is a list of sort keys: [{col: \"B\", desc: false}]");
    const keys = by.map((k) => {
      const c = colOf(k.col, "col");
      if (c < g.c1 || c > g.c2) fail(`column ${colName(c)} is not in ${rangeText(g)}`);
      return { c, desc: !!k.desc };
    });
    const value = opts.values ? opts.values() : (sid, r, c) => model.sheets[sid].cells[addr(r, c)]?.v ?? null;
    if (opts.headed && !op.table && op.header == null) { first = headed({ ...g, r2: Math.min(g.r2, usedOf(S).rows - 1) }, (r, c) => value(s.id, r, c)); header = first === "yes"; }
    const r1 = g.r1 + (header ? 1 : 0);
    g = { ...g, r2: lastDataRow(S, g, r1) };
    if (r1 > g.r2) return;
    const rows = [];
    for (let r = r1; r <= g.r2; r++) rows.push({ r, keys: keys.map((k) => value(s.id, r, k.c)) });
    const sorted = rows.slice().sort((a, b) => {
      for (let i = 0; i < keys.length; i++) {
        const x = a.keys[i], y = b.keys[i];
        const ex = x == null || x === "", ey = y == null || y === "";
        if (ex !== ey) return ex ? 1 : -1;        // empty last, either way
        const k = compareValues(x, y);
        if (k) return keys[i].desc ? -k : k;
      }
      return a.r - b.r;
    });
    const order = sorted.map((row) => row.r - r1);
    orderRows(model, s.id, r1, g.c1, g.c2, order, R);
    return { at: r1, c1: g.c1, c2: g.c2, order, ...(first && first !== "no" ? { first, row: g.r1 + 1 } : {}) };
  },

  "filter.set"(model, op, R) {
    const { t, s, g } = tableOp(model, op, true);
    R.meta(s.id);
    if (op.query !== undefined) { if (op.query) t.query = String(op.query).slice(0, 200); else delete t.query; }
    if (op.col != null) {
      const c = colOf(op.col, "col");
      if (c < g.c1 || c > g.c2) fail(`column ${colName(c)} is not in the table`);
      const f = {};
      if (op.values != null) { if (!Array.isArray(op.values)) fail("values is the list of values to show"); f.values = op.values.map((v) => (v == null ? "" : String(v))); }
      if (op.test != null) {
        if (!["gt", "lt", "gte", "lte", "eq", "ne", "between", "contains", "empty", "notEmpty"].includes(op.test)) fail("test is gt, lt, gte, lte, eq, ne, between, contains, empty or notEmpty");
        f.op = op.test; if (op.value !== undefined) f.value = op.value; if (op.value2 !== undefined) f.value2 = op.value2;
      }
      t.filters = { ...(t.filters || {}) };
      if (!Object.keys(f).length) delete t.filters[c - g.c1]; else t.filters[c - g.c1] = f;
      if (!Object.keys(t.filters).length) delete t.filters;
    }
  },
  "filter.clear"(model, op, R) {
    const { t, s, g } = tableOp(model, op, true);
    R.meta(s.id);
    if (op.col != null) { const c = colOf(op.col, "col"); if (t.filters) { delete t.filters[c - g.c1]; if (!Object.keys(t.filters).length) delete t.filters; } }
    else { delete t.filters; delete t.query; }
  },

  "chart.add"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    const type = op.type || "bar";
    if (!CHART_TYPES.includes(type)) fail(`type is one of ${CHART_TYPES.join(", ")}`);
    const parts = chartRangeOf(model, s, op.range);
    // what it plots on its own sheet, else the cells there are: the chart goes beside them
    const here = parts.filter((p) => p.sheet == null).map((p) => p.g);
    const used = usedOf(S).cols;
    const g = here.length ? { r1: Math.min(...here.map((x) => x.r1)), c1: Math.min(...here.map((x) => x.c1)), r2: Math.max(...here.map((x) => x.r2)), c2: Math.max(...here.map((x) => x.c2)) }
      : { r1: 0, c1: 0, r2: 0, c2: used ? used - 1 : -2 };
    R.meta(s.id);
    const id = op.id && /^[A-Za-z0-9_-]{1,40}$/.test(op.id) && !S.charts.some((c) => c.id === op.id) ? op.id : rid("c");
    // left out, the chart sits one empty column right of the block of cells (and any table) its data is in
    let edge = g.c2;
    for (const t of S.tables || []) { const tg = parseRange(t.range); if (tg.r1 <= g.r2 && tg.r2 >= g.r1 && tg.c1 <= g.c2 && tg.c2 >= g.c1) edge = Math.max(edge, tg.c2); }
    const filled = (c) => { for (let r = g.r1; r <= g.r2; r++) { const v = S.cells[addr(r, c)]; if (v && (v.f || (v.v != null && v.v !== ""))) return true; } return false; };
    while (edge + 1 < MAX_COLS - 1 && filled(edge + 1)) edge++;
    const w = clamp(num(op.w, 400), 160, 2400), h = clamp(num(op.h, 240), 120, 1600);
    let at = op.at ? addr(addrOf(op.at).r, addrOf(op.at).c) : null;
    if (!at) {
      // ...and below any chart, table or words already there, so it covers nothing.
      const c0 = Math.min(MAX_COLS - 1, edge + 2);
      const span = (r, c, cw, chh, dx = 0, dy = 0) => ({ r1: r, c1: c, r2: r + Math.ceil((dy + chh) / DEFAULT_H), c2: c + Math.ceil((dx + cw) / DEFAULT_W) });
      const hit = (a, b) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;
      let r = g.r1;
      for (let n = 0; n < 400; n++) {
        const me = span(r, c0, w, h);
        const ch2 = S.charts.find((x) => { const p = addrOf(x.at); return hit(me, span(p.r, p.c, x.w, x.h, x.dx || 0, x.dy || 0)); });
        if (ch2) { const p = addrOf(ch2.at); r = span(p.r, p.c, ch2.w, ch2.h, ch2.dx || 0, ch2.dy || 0).r2 + 1; continue; }
        const tb = (S.tables || []).map((t) => parseRange(t.range)).find((tg) => tg && hit(me, tg));
        if (tb) { r = tb.r2 + 2; continue; }
        let word = -1;
        for (let rr = me.r1; rr <= me.r2 && word < 0; rr++) for (let cc = me.c1; cc <= me.c2; cc++) { const v = S.cells[addr(rr, cc)]; if (v && (v.f || (v.v != null && v.v !== ""))) { word = rr; break; } }
        if (word >= 0) { r = word + 1; continue; }
        break;
      }
      at = addr(Math.min(r, MAX_ROWS - 1), c0);
    }
    const ch = { id, type, range: partsText(parts), at, dx: num(op.dx, 0), dy: num(op.dy, 0), w, h };
    if (op.title != null) ch.title = String(op.title).slice(0, 200);
    if (op.legend === false) ch.legend = false;
    if (op.stacked) ch.stacked = true;
    chartFlags(ch, op, parts);
    S.charts.push(ch);
    return { id, sheet: s.id };
  },
  "chart.update"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    const ch = S.charts.find((c) => c.id === op.chart);
    if (!ch) fail(`no chart ${JSON.stringify(op.chart)}`);
    R.meta(s.id);
    if (op.type != null) { if (!CHART_TYPES.includes(op.type)) fail(`type is one of ${CHART_TYPES.join(", ")}`); ch.type = op.type; }
    const parts = op.range != null ? chartRangeOf(model, s, op.range) : null;
    if (parts) { ch.range = partsText(parts); delete ch.head; delete ch.labels; delete ch.byRows; }
    chartFlags(ch, op, parts);
    if (op.at != null) { const p = addrOf(op.at); ch.at = addr(p.r, p.c); }
    for (const k of ["dx", "dy"]) if (op[k] != null) ch[k] = num(op[k], 0);
    if (op.w != null) ch.w = clamp(num(op.w, 400), 160, 2400);
    if (op.h != null) ch.h = clamp(num(op.h, 240), 120, 1600);
    if (op.title !== undefined) { if (op.title === null || op.title === "") delete ch.title; else ch.title = String(op.title).slice(0, 200); }
    if (op.legend !== undefined) { if (op.legend === false) ch.legend = false; else delete ch.legend; }
    if (op.stacked !== undefined) { if (op.stacked) ch.stacked = true; else delete ch.stacked; }
  },
  "chart.remove"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    if (!S.charts.some((c) => c.id === op.chart)) fail(`no chart ${JSON.stringify(op.chart)}`);
    R.meta(s.id);
    S.charts = S.charts.filter((c) => c.id !== op.chart);
  },

  "name.set"(model, op, R) {
    const n = String(op.name || "");
    if (!isName(n) || parseAddr(n) || /^(TRUE|FALSE)$/i.test(n)) fail("a name starts with a letter, has letters, digits, _ and ., and is not a cell like B4");
    const ref = String(op.ref || "");
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
    const sn = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : sheetOf(model, op.sheet).name;
    const s = sheetOf(model, sn);
    const g = rangeOf(m ? m[3] : ref, "ref");
    R.book();
    for (const k of Object.keys(model.book.names)) if (k.toLowerCase() === n.toLowerCase()) delete model.book.names[k];
    model.book.names[n] = `${sheetRef(s.name)}!${absolute(rangeText(g))}`;
  },
  "name.remove"(model, op, R) {
    const k = Object.keys(model.book.names).find((x) => x.toLowerCase() === String(op.name || "").toLowerCase());
    if (!k) fail(`no named range ${JSON.stringify(op.name)}`);
    R.book();
    delete model.book.names[k];
  },

  "cf.add"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const rule = op.rule;
    if (!rule || typeof rule !== "object" || !["scale", "gt", "lt", "between", "contains", "eq"].includes(rule.kind)) fail("rule is {kind: scale | gt | lt | between | contains | eq, value?, value2?, fill?, color?}");
    if (rule.kind !== "scale" && rule.value == null) fail("the rule needs value");
    if (rule.kind === "between" && rule.value2 == null) fail("between needs value and value2");
    R.meta(s.id);
    const id = op.id && /^[A-Za-z0-9_-]{1,40}$/.test(op.id) ? op.id : rid("f");
    const clean = { kind: rule.kind };
    for (const k of ["value", "value2", "fill", "color", "min", "max", "mid"]) if (rule[k] != null && rule[k] !== false) clean[k] = rule[k];
    fitRule(clean, fail);
    // a number as typed: "10%", "$500", a date
    if (["gt", "lt", "between"].includes(rule.kind)) for (const k of rule.kind === "between" ? ["value", "value2"] : ["value"]) {
      const n = typeof rule[k] === "string" ? parseInput(rule[k], model.book.locale).v : rule[k];
      if (typeof n !== "number" || !Number.isFinite(n)) fail(`${rule.kind} compares with a number, not ${JSON.stringify(rule[k])}`);
      clean[k] = n;
    }
    let look = "white to blue, lowest to highest";
    if (rule.kind !== "scale") {
      if (rule.fill === null || rule.fill === false) clean.fill = "none";
      const { fill, color } = ruleLook(clean);
      if (!fill && !color) fail("the rule changes nothing: give a fill or a color");
      if (fill && !clean.fill) clean.fill = fill;
      else if (!fill) delete clean.fill;
      look = [fill && `fill ${fill}${rule.fill ? "" : " (none was given)"}`, color && `text ${color}`].filter(Boolean).join(", ");
    } else if (rule.fill || rule.color) look += " (a scale has no colours of its own)";
    model.sheets[s.id].cf.push({ id, range: rangeText(g), rule: clean });
    return { id, sheet: s.id, range: rangeText(g), look };
  },
  "cf.remove"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    if (!S.cf.some((f) => f.id === op.id)) fail(`no conditional format ${JSON.stringify(op.id)}`);
    R.meta(s.id);
    S.cf = S.cf.filter((f) => f.id !== op.id);
  },

  "protect.range"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    R.meta(s.id);
    if (op.on !== false) { const t = rangeText(g); S.protectedRanges = [...(S.protectedRanges || []).filter((x) => x !== t), t]; return; }
    if (s.protected) fail(`the whole tab “${s.name}” is protected, not some of its cells: unprotect the sheet (sheet.protect with on: false)`);
    S.protectedRanges = (S.protectedRanges || []).flatMap((x) => { const was = parseRange(x), left = was ? rangesWithout([was], g) : []; return left.length === 1 && left[0] === was ? [x] : left.map(rangeText); });
    for (const a of Object.keys(S.cells)) if (S.cells[a].protected) { const p = parseAddr(a); if (p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2) { const { protected: _, ...cell } = S.cells[a]; setCell(model, s.id, a, cell, R); } }
  },

  "book.update"(model, op, R) {
    R.book();
    if (op.locale != null) { if (typeof op.locale !== "string" || op.locale.length > 20) fail("locale is like en-US"); model.book.locale = op.locale; }
    if (op.timeZone !== undefined) { if (op.timeZone !== null && (typeof op.timeZone !== "string" || op.timeZone.length > 60)) fail("timeZone is like Europe/Amsterdam"); model.book.timeZone = op.timeZone; }
  },

  // ---------- pivot tables: one PIVOT formula, written from fields named by their headers
  "pivot.add"(model, op, R, opts) {
    const src = pivotFromText(model, op.from ?? op.range, op.sheet);
    const names = pivotNames(model, opts, src.s.id, src.g);
    const spec = pivotSpecFromFields(op, names, src, { values: [] });
    let sid, a;
    if (op.at) {
      const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(String(op.at));
      const s2 = m ? sheetOf(model, m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : src.s;
      const p = addrOf(m ? m[3] : op.at);
      sid = s2.id; a = addr(p.r, p.c);
    } else {
      const after = op.after != null ? sheetOf(model, op.after) : src.s;
      const out = OPS["sheet.add"](model, { name: op.name || "Pivot table", at: model.book.sheets.indexOf(after) + 1, id: op.id }, R);
      sid = out.id; a = "A1";
    }
    const f = pivotFormula(spec);
    const cell = { ...(model.sheets[sid].cells[a] || {}), f };
    delete cell.v;
    setCell(model, sid, a, cell, R);
    return { sheet: sid, name: model.book.sheets.find((x) => x.id === sid).name, at: a, formula: f };
  },
  "pivot.update"(model, op, R, opts) {
    const s = sheetOf(model, op.sheet);
    const p = addrOf(op.at || "A1");
    const a = addr(p.r, p.c);
    const cell = model.sheets[s.id].cells[a];
    const old = readPivot(cell?.f);
    if (!old) fail(`${a} on ${s.name} holds no pivot table; pivot.add makes one`);
    const was = pivotSource(model, old, s);
    const before = pivotFields(old, pivotNames(model, opts, was.s.id, was.g), was.g);
    const src = op.from != null || op.range != null ? pivotFromText(model, op.from ?? op.range, was.s.name) : was;
    const names = pivotNames(model, opts, src.s.id, src.g);
    const spec = pivotSpecFromFields(op, names, src, before);
    const f = pivotFormula(spec);
    if (f !== cell.f) setCell(model, s.id, a, { ...cell, f }, R);
    return { sheet: s.id, at: a, formula: f };
  },

  // ---------- undo's own (sheet-undo.js)
  "undo.sheet"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    for (const [kind, parts] of Object.entries(op.was || {})) for (const [k, x] of Object.entries(parts || {})) { const wrong = x != null && wrongPart(kind, k, x); if (wrong) fail(wrong); }
    const apart = (a, b) => !a || !b || a.r2 < b.r1 || a.r1 > b.r2 || a.c2 < b.c1 || a.c1 > b.c2;
    undoSheet(S, op, {
      setCell(a, cell) {
        const p = addrOf(a, "a cell");
        if (cell != null && (typeof cell !== "object" || Array.isArray(cell) || (cell.f != null && (typeof cell.f !== "string" || !cell.f.startsWith("="))))) fail(`${a} is a cell object or null`);
        setCell(model, s.id, addr(p.r, p.c), cell, R);
      },
      meta: () => R.meta(s.id),
      fits(kind, x) {
        if (kind === "merges") return S.merges.every((m) => apart(parseRange(m), parseRange(x)));
        if (kind === "tables") return S.tables.every((t) => apart(parseRange(t.range), parseRange(x.range)));
        return true;
      },
    });
  },
  "undo.book"(model, op, R) {
    const book = clone(model.book);
    for (const [id, s] of Object.entries(op.was?.sheets || {})) if (s?.name != null && s.name !== model.book.sheets.find((x) => x.id === id)?.name) cleanName(s.name);
    for (const [n, ref] of Object.entries(op.was?.names || {})) if (ref != null) {
      if (!isName(n)) fail(`${JSON.stringify(n)} can't be a name`);
      rangeOf(String(ref).replace(/^('([^']|'')+'|[^!]+)!/, ""), "ref");
    }
    if (typeof (op.was?.locale ?? "") !== "string" || typeof (op.was?.timeZone ?? "") !== "string") fail("locale and timeZone are text");
    if (!undoBook(book, op, (name, id) => typeof name === "string" && !model.book.sheets.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase()))) return;
    if (!book.sheets.some((s) => !s.hidden)) fail("a workbook keeps at least one sheet shown");
    R.book();
    model.book = normalizeBook(book);
  },
  "undo.shift"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const { axis, at, count } = op;
    if (!["rows", "cols"].includes(axis) || !Number.isInteger(at) || at < 0 || !Number.isInteger(count) || !count || Math.abs(count) > 100000) fail("undo.shift has axis, at and count");
    if (count < 0) {
      const k = axis === "rows" ? "r" : "c";
      for (const [a, cell] of Object.entries(model.sheets[s.id].cells)) {
        if (!hasContent(cell)) continue;
        const i = parseAddr(a)[k];
        if (i >= at && i < at - count) fail(`there is something in the added ${axis === "rows" ? "rows" : "columns"} now`);
      }
    }
    if (op.held) checkHeld(op.held);
    const held = count > 0 ? stillHeld(model, op.held) : [];
    shiftSheet(model, s.id, axis, at, count, R);
    giveBack(model, held, { sheet: s.id, axis, at, count }, R);
  },
  "undo.sort"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const { at, c1, c2, order } = op;
    if (![at, c1, c2].every((x) => Number.isInteger(x) && x >= 0) || c2 < c1 || !isOrder(order)) fail("undo.sort has at, c1, c2 and order");
    fitsSort(at, c1, c2, order.length);
    const from = [];
    order.forEach((to, i) => { from[to] = i; });
    orderRows(model, s.id, at, c1, c2, from, R, true);
  },
  "undo.added"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.entry && (op.entry.name !== s.name || !op.entry.hidden !== !s.hidden || !op.entry.protected !== !s.protected)) fail(`${s.name} was renamed, hidden or protected since`);
    if (op.sum !== sheetSum(model.sheets[s.id])) fail(`${s.name} was changed since`);
    for (const x of model.book.sheets) {
      if (x === s) continue;
      for (const cell of Object.values(model.sheets[x.id]?.cells || {})) if (cell.f && sheetsIn(cell.f).includes(s.name.toLowerCase())) fail(`${x.name} uses ${s.name} by now`);
      if ((model.sheets[x.id]?.charts || []).some((ch) => dropFromChart(ch, s.name) !== ch)) fail(`a chart on ${x.name} uses ${s.name} by now`);
    }
    OPS["sheet.delete"](model, { sheet: s.id }, R);
  },
  "undo.deleted"(model, op, R) {
    const { sheet: id, entry } = op;
    if (!isSheetId(id) || model.book.sheets.some((x) => x.id === id)) fail("that sheet is there already");
    R.book();
    R.sheet(id);
    const prev = model.book.sheets.findIndex((x) => x.id === op.after);
    const at = prev >= 0 ? prev + 1 : Math.max(0, Math.min(model.book.sheets.length, Number(op.at) || 0));
    model.sheets[id] = normalizeSheet(clone(op.data));
    model.book.sheets.splice(at, 0, { id, name: uniqueName(model, cleanName(entry?.name)), ...(entry?.hidden ? { hidden: true } : {}), ...(entry?.protected ? { protected: true } : {}) });
    R.moved({ sheet: id, back: true });
    R.undoWith({ op: "undo.added", sheet: id });
    return { id, name: model.book.sheets[at].name };
  },
};
const sheetsIn = (f) => { try { return refsIn(f).map((x) => x.sheet && String(x.sheet).toLowerCase()).filter(Boolean); } catch { return []; } };

// ---------- pivot tables

// "Sheet1!A1:C9" (or a range on the sheet given) -> {s, g}
function pivotFromText(model, text, sheet) {
  if (text == null || text === "") fail("from is the data, like Sheet1!A1:C9, with its headers in the first row");
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(String(text).trim());
  const s = sheetOf(model, m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : sheet);
  const g = rangeOf(m ? m[3] : text, "from");
  if (g.r2 <= g.r1) fail("from has a header row and at least one row of data");
  const used = usedOf(model.sheets[s.id]);
  return { s, g: { ...g, r2: Math.min(g.r2, Math.max(g.r1 + 1, used.rows - 1)), c2: Math.min(g.c2, Math.max(g.c1, used.cols - 1)) } };
}
// The headers of the source's columns, as shown (a blank header goes by its column's letter).
export function pivotNames(model, opts, sid, g) {
  const value = opts?.values ? opts.values() : (id, r, c) => model.sheets[id].cells[addr(r, c)]?.v ?? null;
  const out = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const v = value(sid, g.r1, c);
    out.push(v == null || v === "" || typeof v === "object" ? colName(c) : String(v));
  }
  return out;
}
// The source a PIVOT formula reads: its rows, and the block of data around the columns it names.
export function pivotSource(model, spec, here) {
  const s = spec.sheet ? sheetOf(model, spec.sheet) : here;
  const cs = [spec.col, ...spec.rows, ...spec.values, ...spec.filters].filter(Boolean).map((f) => f.c);
  const S = model.sheets[s.id];
  let c1 = Math.min(...cs), c2 = Math.max(...cs);
  const r2 = spec.r2 >= MAX_ROWS - 1 ? Math.max(spec.r1 + 1, usedOf(S).rows - 1) : spec.r2;
  const reg = regionAround(S, spec.r1, c1);
  if (reg.r1 <= r2 && reg.r2 >= spec.r1) { c1 = Math.min(c1, reg.c1); c2 = Math.max(c2, reg.c2); }
  return { s, g: { r1: spec.r1, c1, r2, c2 } };
}
// A spec's fields by their headers, as pivot.add takes them and get_sheet shows them.
export function pivotFields(spec, names, g) {
  const nm = (c) => names[c - g.c1] ?? colName(c);
  const o = (f, keys) => { const x = { field: nm(f.c) }; for (const k of keys) if (f[k] != null) x[k] = f[k]; return x; };
  return {
    rows: spec.rows.map((f) => o(f, ["order", "heading"])),
    cols: spec.col ? [o(spec.col, ["order"])] : [],
    values: spec.values.map((f) => o(f, ["by", "sort", "heading"])),
    filters: spec.filters.map((f) => o(f, ["keep", "match"])),
  };
}
// The pivot tables on a sheet, for an agent and the panel: [{at, range, from, rows, cols, values, filters, formula, spec, error?}]
export function pivotsOn(model, engine, sid) {
  const out = [];
  const s = model.book.sheets.find((x) => x.id === sid);
  for (const [a, cell] of Object.entries(model.sheets[sid]?.cells || {})) {
    const spec = readPivot(cell.f);
    if (!spec) continue;
    const p = parseAddr(a);
    let src;
    try { src = pivotSource(model, spec, s); } catch { continue; }
    const names = pivotNames(model, { values: () => engine.value }, src.s.id, src.g);
    const area = engine.spillArea?.(sid, p.r, p.c);
    const v = engine.value(sid, p.r, p.c);
    out.push({ at: a, range: area ? rangeText(area) : a, from: `${sheetRef(src.s.name)}!${rangeText(src.g)}`, ...pivotFields(spec, names, src.g), formula: cell.f, spec, source: src, names, ...(v?.error ? { error: v.error } : {}) });
  }
  return out;
}
// pivot.add and pivot.update's fields -> a spec over the source; what the op leaves out comes from before.
function pivotSpecFromFields(op, names, src, before) {
  const g = src.g;
  const where = `${src.s.name}!${rangeText(g)}`;
  const colFor = (field, what) => {
    const f = typeof field === "object" && field ? field.field : field;
    if (f == null || f === "") fail(`${what} names a field: a header of ${where} (${names.join(", ")})`);
    const t = String(f).trim();
    const i = names.findIndex((n) => n.toLowerCase() === t.toLowerCase());
    if (i >= 0) return g.c1 + i;
    const c = colIndex(t);
    if (/^[A-Za-z]{1,3}$/.test(t) && c >= g.c1 && c <= g.c2) return c;
    fail(`no field ${JSON.stringify(f)} in ${where}; the fields are ${names.join(", ")}`);
  };
  const list = (v, what) => {
    if (v == null) return [];
    if (!Array.isArray(v)) v = [v];
    return v.map((x) => (typeof x === "string" ? { field: x } : x)).map((x) => { if (!x || typeof x !== "object") fail(`${what} is a list of fields`); return x; });
  };
  const desc = (v) => { if (v == null || v === "" || v === "asc") return false; if (v === "desc") return true; fail("order is asc or desc"); };
  const pick = (k) => (op[k] !== undefined ? op[k] : before[k]);
  const rows = list(pick("rows"), "rows").map((x) => ({ c: colFor(x, "each row"), ...(desc(x.order) ? { order: "desc" } : {}), ...(x.heading ? { heading: String(x.heading) } : {}) }));
  const colsIn = list(op.cols !== undefined ? op.cols : op.columns !== undefined ? op.columns : before.cols, "cols");
  if (colsIn.length > 1) fail("a pivot table has one field in cols");
  const col = colsIn.length ? { c: colFor(colsIn[0], "cols"), ...(desc(colsIn[0].order) ? { order: "desc" } : {}) } : null;
  const values = list(pick("values"), "values").map((x) => {
    const by = String(x.by || x.summarize || "sum").toLowerCase();
    if (!PIVOT_VALUE_KINDS.includes(by)) fail(`by is one of ${PIVOT_VALUE_KINDS.join(", ")}`);
    if (x.sort != null && !["asc", "desc", "none", ""].includes(x.sort)) fail("sort is asc, desc or none");
    return { c: colFor(x, "each value"), by, ...(x.sort === "asc" || x.sort === "desc" ? { sort: x.sort } : {}), ...(x.heading ? { heading: String(x.heading) } : {}) };
  });
  if (col && values.length > 1) fail("with a field in cols, a pivot table shows only one value");
  const filters = list(pick("filters"), "filters").map((x) => {
    const f = { c: colFor(x, "each filter") };
    if (x.keep != null) { if (!Array.isArray(x.keep)) fail("keep is a list of the values to keep"); f.keep = x.keep.map((v) => (v == null ? "" : typeof v === "object" ? String(v) : v)); }
    else if (x.match != null && x.match !== "") f.match = String(x.match);
    return f;
  });
  if (!rows.length && !values.length && !col) fail("a pivot table needs rows or values");
  return { sheet: src.s.name, r1: g.r1, r2: g.r2, col, rows, values, filters };
}

// The cells formulas in g spill into.
function spillsOf(engine, sid, S, g) {
  const out = [];
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 20000) forRange(g, (r, c, a) => { const x = S.cells[a]?.f && engine.isSpill(sid, r, c) ? engine.spillArea(sid, r, c) : null; if (x) out.push(x); });
  return out;
}

function sizeOp(model, op, R, axis, field) {
  const s = sheetOf(model, op.sheet);
  const S = model.sheets[s.id];
  const start = axis === "rows" ? rowOf(op.at) : colOf(op.at);
  const n = posInt(op.count);
  let val;
  if (field === "hidden") val = op.hidden !== false;
  else {
    val = op.size;
    if (val != null && (typeof val !== "number" || !Number.isFinite(val) || val < 4 || val > 2000)) fail("size is 4 to 2000 pixels, or null for the default");
    if (val != null) val = Math.round(val);
  }
  R.meta(s.id);
  const bag = S[axis] || (S[axis] = {});
  for (let i = start; i < start + n; i++) {
    const k = axis === "rows" ? String(i + 1) : colName(i);
    const o = { ...(bag[k] || {}) };
    const key = field === "hidden" ? "hidden" : field;
    if (val == null || val === false) delete o[key]; else o[key] = val;
    if (key === "w") delete o.fit;
    if (Object.keys(o).length) bag[k] = o; else delete bag[k];
  }
}

function tableOp(model, op, filters = false) {
  const s = sheetOf(model, op.sheet);
  const S = model.sheets[s.id];
  let t = S.tables.find((x) => x.id === op.table || (x.name && op.table && x.name.toLowerCase() === String(op.table).toLowerCase()));
  if (!t && op.table == null && op.at) { const p = addrOf(op.at); t = tableAt(S, p.r, p.c); }
  if (!t && op.table == null && S.tables.length === 1) t = S.tables[0];
  if (!t) fail(`no table ${JSON.stringify(op.table)}; the tables are ${S.tables.map((x) => `${x.id} (${x.range})`).join(", ") || "none"}${filters ? "; a filter works on a table: table.add makes one" : ""}`);
  return { s, S, t, g: parseRange(t.range) };
}

function cleanName(n) {
  const v = String(n ?? "").replace(/\s+/g, " ").trim();
  if (!v) fail("a sheet's name must not be empty");
  if (v.length > 100) fail("a sheet's name is at most 100 characters");
  if (/[\\/?*[\]:]/.test(v)) fail("a sheet's name has none of \\ / ? * [ ] :");
  return v;
}
function uniqueName(model, name) {
  let n = name, k = 2;
  while (model.book.sheets.some((s) => s.name.toLowerCase() === n.toLowerCase())) n = `${name} ${k++}`;
  return n;
}
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// The block of data around a cell: grown while a row or column next to it holds something.
// The last row of a block's data, leaving out rows at the bottom that sum up (or average, count...) the rows above:
// a row with a formula over a range of two or more of the rows above, in the block's columns. A running total
// (=C2+B3) is data, not a total. Sorting keeps total rows at the bottom; charts leave them out.
export function lastDataRow(sheet, g, r1 = g.r1) {
  let r2 = g.r2;
  while (r2 > r1) {
    let sums = false;
    for (let c = g.c1; c <= g.c2 && !sums; c++) {
      const f = sheet.cells?.[addr(r2, c)]?.f;
      if (!f) continue;
      try { sums = refsIn(f).some((x) => !x.sheet && x.range.r2 > x.range.r1 && x.range.r1 >= r1 && x.range.r2 <= r2 - 1 && x.range.c1 <= g.c2 && x.range.c2 >= g.c1); } catch {}
    }
    if (!sums) break;
    r2--;
  }
  return r2;
}

export function regionAround(sheet, r, c) {
  const has = (rr, cc) => hasContent(sheet.cells[addr(rr, cc)]);
  const g = { r1: r, c1: c, r2: r, c2: c };
  for (let guard = 0; guard < 4000; guard++) {
    let grew = false;
    const rowHas = (rr) => { if (rr < 0) return false; for (let cc = Math.max(0, g.c1 - 1); cc <= g.c2 + 1; cc++) if (has(rr, cc)) return true; return false; };
    const colHas = (cc) => { if (cc < 0) return false; for (let rr = Math.max(0, g.r1 - 1); rr <= g.r2 + 1; rr++) if (has(rr, cc)) return true; return false; };
    if (rowHas(g.r1 - 1)) { g.r1--; grew = true; }
    if (rowHas(g.r2 + 1)) { g.r2++; grew = true; }
    if (colHas(g.c1 - 1)) { g.c1--; grew = true; }
    if (colHas(g.c2 + 1)) { g.c2++; grew = true; }
    if (!grew) break;
  }
  return g;
}

// A block that reads as a table: two or more columns, a header of text over at least two rows of data.
export function looksLikeTable(sheet, g) {
  if (g.c2 - g.c1 < 1 || g.r2 - g.r1 < 2) return false;
  for (let c = g.c1; c <= g.c2; c++) { const h = sheet.cells[addr(g.r1, c)]; if (!h || h.f || typeof h.v !== "string" || !h.v.trim()) return false; }
  let rows = 0;
  for (let r = g.r1 + 1; r <= g.r2; r++) { let k = 0; for (let c = g.c1; c <= g.c2; c++) if (hasContent(sheet.cells[addr(r, c)])) k++; if (k >= 2) rows++; }
  return rows >= 2;
}

// ---------- filters: which rows of a table are hidden, from its criteria and the shown values

export function filterTest(f) {
  const tests = [];
  if (f.values) { const set = new Set(f.values.map((v) => String(v).toLowerCase())); tests.push((v, text) => set.has(String(text ?? "").toLowerCase())); }
  if (f.op) {
    const n = (x) => (typeof x === "number" ? x : Number(x));
    tests.push((v, text) => {
      const empty = v == null || v === "";
      switch (f.op) {
        case "empty": return empty;
        case "notEmpty": return !empty;
        case "contains": return String(text ?? "").toLowerCase().includes(String(f.value ?? "").toLowerCase());
        case "eq": return typeof v === "number" ? v === n(f.value) : String(text ?? "").toLowerCase() === String(f.value ?? "").toLowerCase();
        case "ne": return typeof v === "number" ? v !== n(f.value) : String(text ?? "").toLowerCase() !== String(f.value ?? "").toLowerCase();
        case "gt": return typeof v === "number" && v > n(f.value);
        case "lt": return typeof v === "number" && v < n(f.value);
        case "gte": return typeof v === "number" && v >= n(f.value);
        case "lte": return typeof v === "number" && v <= n(f.value);
        case "between": return typeof v === "number" && v >= Math.min(n(f.value), n(f.value2)) && v <= Math.max(n(f.value), n(f.value2));
      }
      return true;
    });
  }
  return (v, text) => tests.every((t) => t(v, text));
}

// show(sid, r, c) -> {value, text}. Returns the Set of 0-based rows a sheet's filters hide: rows at the bottom of a table
// that add up the ones above stay.
export function filteredRows(sheet, sid, show) {
  const hidden = new Set();
  for (const t of sheet.tables || []) {
    if (!t.filters && !t.query) continue;
    const g = parseRange(t.range);
    if (!g) continue;
    const r0 = g.r1 + (t.header !== false ? 1 : 0);
    const tests = Object.entries(t.filters || {}).map(([k, f]) => [g.c1 + Number(k), filterTest(f)]);
    const q = t.query ? String(t.query).toLowerCase() : null;
    const last = lastDataRow(sheet, g, r0);
    for (let r = r0; r <= last; r++) {
      let ok = true;
      for (const [c, test] of tests) { const s = show(sid, r, c); if (!test(s.value, s.text)) { ok = false; break; } }
      if (ok && q) { ok = false; for (let c = g.c1; c <= g.c2; c++) if (String(show(sid, r, c).text || "").toLowerCase().includes(q)) { ok = true; break; } }
      if (!ok) hidden.add(r);
    }
  }
  return hidden;
}
