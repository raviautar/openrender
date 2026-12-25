// OpenRender sheets: the workbook as files, and every change to it as an operation. Shared by the page and the
// server: both apply the same ops, the server to the latest files, in order, all or none.
//
//   project/sheet.json        {v: 1, sheets: [{id, name, hidden?, protected?}], locale, timeZone, names: {Name: "Sheet1!A1:B4" | "=a formula"}, words?}
//                             words: the locale whose names of days and months TEXT gives, set with the locale. A sheet that
//                             got its locale before there was one keeps TEXT's English names, which its formulas may compare.
//   project/sheets/<id>.json  {cells: {A1: cell}, cols: {A: {w?, hidden?, fit?: w is from cols.fit, look?: {fmt?, s?}}}, rows: {"1": {h?, hidden?: true | "filter"}}, frozen: {rows, cols},
//                              merges: ["A1:B2"], tables: [table], charts: [chart], cf: [rule], protectedRanges: ["A1:B3"],
//                              groups: [group], views: [view], sources: [source]}
//   a cell                    {v} a typed value (number, text, true/false), or {f: "=SUM(B2:B3)"}; and fmt (a number format,
//                             e.g. "0.00%", "$#,##0.00", "yyyy-mm-dd", "@" for plain text), s (style: b, i, u, st, al, va,
//                             color, fill, size, wrap, bt, bb, bl, br), type ("checkbox", "dropdown", "date", "person"),
//                             options (a dropdown's [{label, color}]), protected
//   a table                   {id, range: "A1:C4", name?, header: true, filters?: {<column index>: {values?: [...], op?, value?, value2?}},
//                             query?: "text"}
//   a chart                   {id, type: bar | line | stacked | column | area | pie | scatter, range: "A1:C3", at: "E2", dx, dy,
//                             w, h, title?, legend?: true, values?: true (each value written on it), stacked?: true | "percent", head?, labels?, byRows?, hidden?: true (hidden rows and columns too)}; range may be several
//                             blocks and name other sheets: "Data!A1:A9,Data!C1:C9" (viewer/sheet-chart-range.js).
//                             head and labels say whether the first row holds names and the first column labels, where
//                             the cells alone would read wrong; byRows: each row is a series, not each column (left
//                             out, rows one by one are series: "A3:M3,A7:M7,A18:M18"; false: never)
//   a group                   {id, range: "3:7" | "B:D", closed?: true}   rows or columns that fold; one inside another is a level deeper
//   a view                    {id, name, tables: {<table id>: {filters?: {B: as a table's}, query?, sort?: [{col: "B", desc?}]}}}
//                             a saved way to look at the sheet's tables; who opens it sees it alone
//   a source                  {id, range, kind: "url" | "file", url? | name?, format?, at: when it was last read, rows, cols}   the range
//                             fills from a web address or a file, its first row the columns' names; read again on asking
//                             (lib/sheets.mjs pull()), never by itself
//   a conditional format      {id, range, rule: {kind: "scale", min?, max?} | {kind: "gt"|"lt"|"between"|"contains"|"eq",
//                             value, value2?, fill?, color?} | {kind: "formula", value: "=$G2=\"No\"", at, fill?, color?}}
//                             (formula: a cell is coloured where its formula, written for the cell at, is true there)
//
// The ops (sheet is a sheet's id or name; leave it out for the first sheet):
//   cells.set {sheet, at, values: [[...]], raw?, rows?: the row of each}   a block from at: "=..." is a formula, text is read as typed ("12%",
//                                                  "2026-12-10") unless raw, null clears, an object sets the cell's fields and
//                                                  leaves the ones it doesn't name ({fmt, s}: only the look); rows written right
//                                                  under the data grow the ranges over all of it (grow: false: says what
//                                                  could grow, for a ranges.grow of its own; cells.fill down and
//                                                  cells.copy too)
//   ranges.grow {sheet, rows: [[row, [columns] | null]], written?: [rows]}   0-based: those ranges take in those rows
//   cells.put {sheet, cells: {A1: cell | null}}    whole cells, as they are
//   cells.clear {sheet, range, what?: all | contents | formats}
//   cells.format {sheet, range, fmt?, style?: {b, i, ...: value | null}, type?, options?}
//   cells.borders {sheet, range, kind: all | outer | inner | top | bottom | left | right | none, color?, style?}
//   cells.fill {sheet, from, to, skip?: [row numbers], fromRows?, toRows?}   the fill handle: a series (numbers, dates, weekdays, months,
//                                                  "Item 1") or copies, formulas moving; the rows in skip (hidden by a
//                                                  filter) are passed over; fromRows and toRows name
//                                                  the rows one by one, as someone who sorted for
//                                                  themselves sees them
//   cells.copy {sheet, from, to, fromSheet?, values?, cut?, skip?, fromRows?, toRows?, cells?}   paste: formulas move with the block (without the
//                                                  rows in skip; values: what they show, without); after a cut, references
//                                                  to the cut cells, anywhere in the book, follow them. cells: [[cell | null]],
//                                                  the block as it was copied (an older version, a tab that changed since,
//                                                  another sheet or window), one row for each of from's rows (or fromRows)
//   cells.replace {sheet | all: true, find, replace, range?, matchCase?, whole?, in?: values | formulas | both, skip?}   find and
//                                                  replace in what cells hold: typed values (as their editor shows them),
//                                                  formulas, or both; whole: only cells that are all of find. What comes out
//                                                  is read as typed. A formula that would not parse stays -> {count, cells, kept}
//   rows.insert | rows.delete {sheet, at: 1-based row, count?, widen?: a total right under or a names row right over the new rows counts them}; cols.insert | cols.delete {sheet, at: "C" or 1-based, count?, widen?: right before each row's total, it counts them}
//   rows.move {sheet, at, count?, to: the row they go in front of, widen?: as rows.insert's} | cols.move {sheet, at: "C", count?, to: "F"}
//                                                  every formula, merge, chart, table, rule, size and frozen line goes along
//   rows.resize | cols.resize {sheet, at, count?, size | null}; rows.hide | cols.hide {sheet, at, count?, hidden}
//   cols.fit {sheet, ranges: ["A1:C9"]}            columns nobody sized, made as wide as the cells there need: a
//                                                  number that shows ###, text cut off by the next cell (sheet-fit.js);
//                                                  edge: text stops at the ranges' edge too (a file brought in)
//   rows.group | cols.group {sheet, at, count?, id?}   a group to fold, a level deeper where there is one already;
//   rows.ungroup | cols.ungroup {sheet, at, count?}   a level less; rows.fold | cols.fold {sheet, group? | at?, count?, closed}
//                                                  close or open that group, the innermost at that line, the ones those
//                                                  lines touch, or with neither every one
//   sheet.add {name?, at?, id?}, sheet.rename {sheet, name}, sheet.move {sheet, to}, sheet.duplicate {sheet, name?, id?},
//   sheet.hide {sheet, hidden}, sheet.protect {sheet, on}, sheet.delete {sheet}
//   sheet.color {sheet, color: "#e5484d" | null}   the colour of its tab
//   sheet.print {sheet, landscape?: true | false | null, fit?: "page" | "width" | null}   how its PDF and print go (null: as
//                                       fits best): on its side or upright, on one page or as wide as the page; kept as
//                                       the sheet's entry's print: {side?, fit?}, and in Excel's page setup
//                                       area?: "A1:F26" | null, the only cells that print
//   sheet.gridlines {sheet, on}         the thin lines between the cells, on the screen and in a PDF (bare: true without)
//   freeze {sheet, rows?, cols?}; merge | unmerge {sheet, range}
//   table.add {sheet, range, name?, id?, auto?: made by the sheet itself, own?: a person asked for it}, table.update {sheet, table, range?, grow?, name?, header?, look?: null, without the colours it has from Excel}, table.remove {sheet, table}
//   sort {sheet, range | table, by: [{col: "B" | 1-based, desc?}], header?}   last rows that add up the rows above
//                                                  (a total) stay at the bottom. opts.headed: without header, a range
//                                                  whose first row names numbers under it keeps that row on top
//   filter.set {sheet, table, col, values? (the ones to show), test?: gt | lt | gte | lte | eq | ne | between | contains | empty | either (tests: [{test, value}, …]: one of them) |
//                                                  notEmpty, value?, value2?, query?}; filter.clear {sheet, table, col?}
//                                                  these and sort are for everyone; a view is for who opens it
//   view.add {sheet, name, table?, filters?: [{col, values? | test?, value?, value2?}], query?, sort?: [{col, desc?}], id?}
//                                                  or tables: {<table id>: ...} as a view holds them;
//   view.update {sheet, view, ...}, view.remove {sheet, view}; view.apply {sheet, view, sort?: false}   shows it to everyone: its filters
//                                                  become the tables' and its sort moves the rows
//   chart.add {sheet, type, range, at?, dx?, dy?, w?, h?, title?, legend?, values?, stacked?, head?, labels?, byRows?, hidden?, group?, top?, id?},
//   chart.update {sheet, chart, ...}   a new range reads its names, labels and direction afresh
//   chart.remove {sheet, chart}; a chart's range may name another sheet
//   source.add {sheet, at, kind, url | name, format?, values: [[...]], raw?, time?, over?, id?}   fills the cells from at on, and
//                                                  remembers where they came from; source.fill {sheet, source, values, raw?,
//                                                  time?, over?, url?, name?, format?} puts in what it says now. Text is read as
//                                                  typed unless raw, but is never a formula; the cells' formats stay. Cells
//                                                  outside its range that hold something are refused, unless over: true; rows
//                                                  it no longer has are emptied, a table on just its range goes along.
//                                                  source.update {sheet, source, url?}, source.remove {sheet, source}: the cells stay
//   name.set {name, ref} (cells, or a formula: "=LAMBDA(x,x*1.21)" is then =Name(5)), name.remove {name}; cf.add {sheet, range, rule, id?}, cf.remove {sheet, id}
//   protect.range {sheet, range, on}; book.update {locale?, timeZone?}
//   pivot.add {from: "Sheet1!A1:C9", rows: [field | {field, order?, heading?, group?: week | month | quarter | year}], cols?:
//                                                  [field | {field, order?, group?}], values: [{field, by,
//                                                  sort?, heading?}], filters?: [{field, keep? | match?}], at?, after?,
//                                                  name?, id?, sheet?}   a PIVOT formula (viewer/sheet-pivot.js) in A1 of a new
//                                                  sheet "Pivot table" after the data's (or at a cell, or in A1 of sheet
//                                                  when that is an empty tab other than the data's); fields by header
//   pivot.update {sheet, at?, from?, rows?, cols?, values?, filters?}   rewrites that formula; what is left out stays
//
// applySheetOps(model, ops, opts) changes model ({book, sheets: {id: sheet}}) in place and returns {results, undo,
// changed: {cells: Map(sid -> Set(addr)), sheets: Set(sid), structure: Set(sid) (formulas must be read again), layout: Set(sid)
// (sizes, charts, tables and the like), book, shifts: [{sheet, axis, at, count, to?, id?}] (rows or columns put in, taken out
// or moved), renames: [{sheet, from, to}], sorts: [{sheet, at, count, c1, c2, order}] (the rows and columns a sort moved cells in;
// the row now at at + i was at at + order[i]), moves: the shifts and the sorts in the order
// they were made, with {sheet, of} for a tab copied from another and {sheet, back: true} for a deleted one put back}}.
// A bad op throws SheetOpError and leaves the model as it was. undo is the list of ops that takes back what the batch
// changed and nothing else (sheet-undo.js); opts.undo === false leaves it out. opts.engine (sheet-engine.js, on the same
// model) gives the values a sort or a pivot's headers go by; without it they are the cells' own. opts.agent: the ops are an agent's.
// opts.plain: an edit by a page that doesn't know that a plus sum takes in a line put in, nor that a column put in is
// counted (one open since before it did): done as that page shows it, so its Undo fits. A page that does says so: on.sums.

import { inBook, bracketNames, ownForm, tableRefs, parseAddr, parseRange, inRange, shiftIndex, moveSpan, addr, colName, colIndex, rangeText, parse, tokenize, moveFormula, shiftFormula, shiftFormulaRun, runIndex, renameSheetIn, dropSheetIn, refsIn, rewriteRefs, refRange, refTokenText, MAX_ROWS, MAX_COLS, sheetRef, sameNumber } from "./sheet-formula.js";
import { parseInput, isDateFormat, isPercentFormat, dateKind, finer, editText, loc, fromSerial, dayAndMonthNames } from "./sheet-format.js";
import { readColumns } from "./sheet-read.js";
import { compareValues, addMonths, FUNCS } from "./sheet-funcs.js";
import { chartParts, partsText, partsProblem, madeByRows, shiftChart, renameInChart, dropFromChart, moveInChart } from "./sheet-chart-range.js";
import { fitColumns, quietTable } from "./sheet-fit.js";
import { rangesWithout, shownCells, headed, emptyBox } from "./sheet-op-parts.js";
import { hexOf } from "./sheet-ink.js";
import { totalRow } from "./sheet-totals.js";
import { readPivot, pivotFormula, PIVOT_VALUE_KINDS, PIVOT_GROUPS } from "./sheet-pivot.js";
import { diffSheet, diffBook, undoSheet, undoBook, sheetSum } from "./sheet-undo.js";
import { own } from "./own.js";
import { cleanCheck, isCheck, optionValue } from "./sheet-check.js";
import { runsOf, keepRuns, runsWithout } from "./sheet-looks.js";
import { CELL_TYPES, CHART_TYPES, chartSaved, fitCell, fitOptions, fitSizes, fitFrozen, fitTable, fitChart, fitRule, fitLink, MAX_NOTE, MAX_INDENT, isTurn } from "./sheet-shape.js";

export class SheetOpError extends Error {}
const fail = (m) => { throw new SheetOpError(m); };
// The ops nearest to a name there isn't: chart.create -> there are chart.add, chart.update, chart.remove.
const INNER = /^(undo\.|cells\.put$|ranges\.grow$|cols\.fit$|source\.(add|fill)$)/;      // the page's and the server's own
export const opNames = () => Object.keys(OPS).filter((k) => !INNER.test(k));
function opsLike(name) {
  const all = opNames(), [head, tail = ""] = String(name).toLowerCase().split(/[._]/), one = (x) => x.replace(/s$/, "");
  const group = all.filter((k) => one(k.split(".")[0]) === one(head)), list = group.length ? group : all.filter((k) => tail && k.endsWith(`.${tail}`));
  return list.length ? `there ${list.length > 1 ? "are" : "is"} ${list.join(", ")}` : `there are ${[...new Set(all.map((k) => (k.includes(".") ? `${k.split(".")[0]}.*` : k)))].join(", ")}`;
}

export const DEFAULT_W = 92;
export const DEFAULT_H = 23;
export { CELL_TYPES, CHART_TYPES };
// What a rule makes a cell look like: {fill, color}, null for what it leaves as it is. One that names neither gets a fill:
// red for too low, else green.
export const RULE_FILL = { lt: "#fde2e1" }, RULE_FILL_ELSE = "#dcf3e4";
const NONE = /^(none|transparent)$/i;
// A table the sheet made by itself from headers typed or pasted, that nobody has filtered or sorted: it works (totals,
// growing, an agent's reading) but shows nothing, no outline, no filter marks, no button, until somebody asks for it.
export { quietTable };
export const RULE_FLAGS = ["b", "i", "u", "st"];       // bold, italic, underline, strikethrough, as a cell's style has them
export function ruleLook(rule) {
  const color = rule.color || null, flags = Object.fromEntries(RULE_FLAGS.filter((k) => rule[k]).map((k) => [k, true]));
  return { fill: rule.fill ? (NONE.test(rule.fill) ? null : rule.fill) : color || Object.keys(flags).length ? null : RULE_FILL[rule.kind] || RULE_FILL_ELSE, color, ...flags };
}
// A rule may compare with a formula instead of a number: "=B3", written for its cell at (its range's first when it was
// made), so each cell compares with its own row's B, as in Excel ("Spent is more than Budget").
const BOUNDS = ["value", "value2"];
const isFormula = (x) => typeof x === "string" && x.startsWith("=");
export const ruleFormula = (rule) => !!rule?.at && BOUNDS.some((k) => isFormula(rule[k]));
// What cell r, c compares with: the rule's value, or what its formula gives there. evalAt(text, r, c) works one out.
export function ruleBound(rule, k, r, c, evalAt) {
  const x = rule[k], a = isFormula(x) && rule.at && parseAddr(rule.at);
  return a ? evalAt(moveFormula(x, r - a.r, c - a.c), r, c) : x;
}
// how many steps Excel's icon sets have: the first figure of their name (viewer/sheet-cf.js draws them)
const ICON_NAMES = "3Arrows, 3ArrowsGray, 3TrafficLights1, 3Signs, 3Symbols, 3Flags, 3Triangles, 3Stars, 4Arrows, 4ArrowsGray, 4TrafficLights, 4RedToBlack, 4Rating, 5Arrows, 5ArrowsGray, 5Rating, 5Quarters, 5Boxes";
const ICON_STEPS = (s) => (typeof s === "string" && (`${ICON_NAMES}, 3TrafficLights2, 3Symbols2`).split(", ").includes(s) ? Number(s[0]) : 0);
// More and less as a formula has them, to the 15 digits a spreadsheet counts: eight hours worked over midnight, a hair
// over 8:00 in the machine, are not over 8:00.
const over = (v, x) => typeof v === "number" && v > x && !sameNumber(v, x), under = (v, x) => typeof v === "number" && v < x && !sameNumber(v, x);
// Whether a rule (not a scale) holds for v, the value of cell r, c. text(): what the cell shows (contains).
export function ruleHolds(rule, v, r, c, { evalAt, text }) {
  const n = (k) => { const x = ruleBound(rule, k, r, c, evalAt); return typeof x === "number" ? x : x == null || x === "" || typeof x === "object" ? NaN : Number(x); };
  if (rule.kind === "gt") return over(v, n("value"));
  if (rule.kind === "lt") return under(v, n("value"));
  if (rule.kind === "between") { const a = n("value"), b = n("value2"); return typeof v === "number" && !Number.isNaN(a + b) && !under(v, Math.min(a, b)) && !over(v, Math.max(a, b)); }
  if (rule.kind === "eq") { const x = ruleBound(rule, "value", r, c, evalAt); return typeof v === "number" ? sameNumber(v, n("value")) : String(v ?? "").toLowerCase() === String(typeof x === "object" ? "" : x ?? "").toLowerCase(); }
  if (rule.kind === "contains") return v != null && String(text()).toLowerCase().includes(String(rule.value ?? "").toLowerCase());
  // a formula of one's own, as in Sheets and Excel: true (or a number not 0) where it colours; =$G2="No" a whole row
  if (rule.kind === "formula") { const x = ruleBound(rule, "value", r, c, evalAt); return x === true || (typeof x === "number" && x !== 0); }
  return false;
}
// A rule with a formula after rows or columns of its sheet (name) were put in, taken out or moved: the formula and its
// cell go along; when its cell goes, it is written for the first of the range's cells that stay.
function shiftRule(f, name, axis, at, count, to) {
  if (!ruleFormula(f.rule)) return f;
  const key = axis === "rows" ? "r" : "c", g = parseRange(f.range);
  let a = parseAddr(f.rule.at);
  const rule = { ...f.rule };
  if (!a || !g) return f;
  if (to == null && count < 0 && a[key] >= at && a[key] < at - count) {
    const lo = at - count, hi = key === "r" ? g.r2 : g.c2;
    if (lo > hi) return f;
    for (const k of BOUNDS) if (isFormula(rule[k])) rule[k] = moveFormula(rule[k], key === "r" ? lo - a.r : 0, key === "c" ? lo - a.c : 0);
    a = { ...a, [key]: lo };
  }
  const i = shiftIndex(a[key], at, count, to);
  if (i == null) return f;
  for (const k of BOUNDS) if (isFormula(rule[k])) rule[k] = shiftFormula(rule[k], { sheet: name, axis, at, count, to, here: name });
  rule.at = addr(key === "r" ? i : a.r, key === "c" ? i : a.c);
  return { ...f, rule };
}
// The words format_cells has for a style, and how a cell keeps it.
const STYLE_WORDS = { bold: "b", italic: "i", underline: "u", strike: "st", strikethrough: "st", align: "al", valign: "va", indent: "in", rotate: "ro", across: "ac", script: "vs" };
const STYLE_KEYS = ["b", "i", "u", "st", "al", "va", "color", "fill", "size", "wrap", "font", "in", "ro", "bt", "bb", "bl", "br", "ac", "uk", "vs", "jy", "dd", "du", "pat"];
const LINE_STYLES = ["thin", "medium", "thick", "double", "dashed", "dotted"];
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
// A cell the same way, most of them a value and a format: 480,000 through JSON took a second of every sort.
const cloneCell = (c) => { if (c == null) return c; const out = { ...c }; for (const k in out) if (typeof out[k] === "object" && out[k]) out[k] = clone(out[k]); else if (out[k] === undefined) delete out[k]; return out; };

// A sheet's id: a word that is not one every object has (constructor, __proto__).
export const isSheetId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(id) && !(id in {});
// A named range's name. What is kept under "__proto__" would be lost.
const isName = (n) => /^[A-Za-z_][A-Za-z0-9_.]{0,60}$/.test(n) && n !== "__proto__";

export function emptyBook(name = "Sheet1") { return { v: 1, sheets: [{ id: "s1", name }], locale: "en-US", timeZone: null, names: {} }; }
export function emptySheet() { return { cells: {}, cols: {}, rows: {}, frozen: { rows: 0, cols: 0 }, merges: [], tables: [], charts: [], cf: [], protectedRanges: [], groups: [], views: [], sources: [] }; }

// A tab's print settings, or null: {side?: landscape | portrait, fit?: page | width, area?: "A1:F26", the only cells that
// print (more with a comma between: as Excel had them)}, and what only its Excel file uses: rows? and cols? on every page
// ("1:1", "A:A"; the rows on a PDF's too), pages? and across? where a new page begins, set by hand ("13:13,41:41", "F:F"; the
// rows in a PDF too), paper?, margins?, center?, head? and foot?.
const areaOf = (t) => { const l = typeof t === "string" ? t.split(",").map((x) => parseRange(x.trim())) : []; return l.length && l.length < 50 && l.every(Boolean) ? l.map(rangeText).join() : null; };
export function printOf(p) {
  if (!p || typeof p !== "object") return null;
  const out = { ...(["landscape", "portrait"].includes(p.side) ? { side: p.side } : {}), ...(["page", "width"].includes(p.fit) ? { fit: p.fit } : {}) };
  const area = areaOf(p.area); if (area) out.area = area;
  for (const k of ["rows", "cols"]) if (typeof p[k] === "string" && (k === "rows" ? /^\d{1,7}:\d{1,7}$/ : /^[A-Z]{1,3}:[A-Z]{1,3}$/).test(p[k])) out[k] = p[k];
  for (const [k, re] of [["pages", /^\d{1,7}:\d{1,7}(,\d{1,7}:\d{1,7}){0,999}$/], ["across", /^[A-Z]{1,3}:[A-Z]{1,3}(,[A-Z]{1,3}:[A-Z]{1,3}){0,999}$/]]) if (typeof p[k] === "string" && re.test(p[k])) out[k] = p[k];
  if (Number.isInteger(p.paper) && p.paper > 0 && p.paper < 200) out.paper = p.paper;
  if (Array.isArray(p.margins) && p.margins.length === 6 && p.margins.every((n) => typeof n === "number" && n >= 0 && n < 50)) out.margins = p.margins;
  if (["h", "v", "hv"].includes(p.center)) out.center = p.center;
  for (const k of ["head", "foot"]) if (typeof p[k] === "string" && p[k].trim()) out[k] = p[k].slice(0, 255);
  return Object.keys(out).length ? out : null;
}
// A colour as it is kept, for Excel and the PDF as well as the screen: #rrggbb, also for one said by its name.
// (kept: a cell that is copied has the colour it had, also one of these an older version took as it was)
// (never url(...): the toolbar shows a cell's colour as a style, and that would fetch the address)
const ELSE = /^(?![^]*url\()((var|oklch|oklab|lch|lab|hwb|color|color-mix)\([^;{}"<>\\]*\)|currentcolor)$/i;
const colourIn = (v, what, kept = false) => (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : hexOf(v) || (kept && ELSE.test(v.trim()) ? v : null) || fail(`${what} is a colour like "#fde68a", or a name like yellow, not ${JSON.stringify(v)}`));
// ... in a cell's style, where none takes it off; a border is "thin #1f2937"
function stylesIn(s, kept) {
  for (const k of ["color", "fill"]) if (typeof s[k] === "string" && s[k]) s[k] = NONE.test(s[k].trim()) ? null : colourIn(s[k], k, kept);
  for (const k of ["bt", "bb", "bl", "br", "dd", "du"]) { const m = typeof s[k] === "string" && /^(\S+)\s+(.+)$/.exec(s[k].trim()); if (m) s[k] = `${m[1]} ${colourIn(m[2], "a border's", kept)}`; }
  return s;
}
const tabColour = (v) => (typeof v === "string" ? hexOf(v) : null);
export function normalizeBook(b) {
  // font: the typeface its Excel file is in, for the way back; a cell in another one says so itself (s.font)
  const out = { v: 1, sheets: [], ...(typeof b?.font === "string" && b.font ? { font: b.font.slice(0, 60) } : {}), locale: typeof b?.locale === "string" ? b.locale : "en-US", timeZone: typeof b?.timeZone === "string" ? b.timeZone : null, names: {}, ...(typeof b?.words === "string" ? { words: b.words.slice(0, 20) } : {}) };
  const seen = new Set();
  for (const s of Array.isArray(b?.sheets) ? b.sheets : []) {
    if (!s || !isSheetId(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    const pr = printOf(s.print), color = tabColour(s.color);
    out.sheets.push({ id: s.id, name: String(typeof s.name === "object" ? s.id : s.name || s.id).slice(0, 100), ...(s.hidden ? { hidden: true } : {}), ...(s.protected ? { protected: true } : {}), ...(pr ? { print: pr } : {}), ...(color ? { color } : {}), ...(s.bare === true ? { bare: true } : {}) });
  }
  if (!out.sheets.length) out.sheets.push({ id: "s1", name: "Sheet1" });
  if (out.sheets.every((s) => s.hidden)) delete out.sheets[0].hidden;      // a workbook keeps at least one sheet shown
  if (b?.names && typeof b.names === "object") for (const [k, v] of Object.entries(b.names)) if (typeof v === "string" && isName(k)) out.names[k] = v;
  return out;
}
// own: s is nobody else's (just read from its file), so its cells are taken as they are when none of them needs fitting:
// putting 480,000 of them in an object once more took longer than reading the file.
const NAMED = /^[A-Z]{1,2}[1-9]\d{0,5}$/;       // (a name further out goes the long way)
function fine(cells) {
  for (const a in cells) {
    const c = cells[a];
    if (!NAMED.test(a) || !c || typeof c !== "object" || Array.isArray(c)) return false;
    for (const k in c) {
      const v = c[k], t = typeof v;
      if (k === "v" ? !(t === "string" || t === "boolean" || (t === "number" && Number.isFinite(v))) : k === "fmt" ? t !== "string" : k === "f" ? t !== "string" || v.length < 2 || v[0] !== "=" : fitCell(c) !== c) return false;
    }
  }
  return true;
}
export function normalizeSheet(s, { own = false } = {}) {
  const out = emptySheet();
  if (!s || typeof s !== "object") return out;
  if (own && s.cells && typeof s.cells === "object" && !Array.isArray(s.cells) && fine(s.cells)) out.cells = s.cells;
  else if (s.cells && typeof s.cells === "object") for (const [a, c] of Object.entries(s.cells)) { const p = parseAddr(a), fit = p && fitCell(c); if (fit) out.cells[addr(p.r, p.c)] = fit; }
  out.cols = fitSizes(s.cols, "cols");
  out.rows = fitSizes(s.rows, "rows");
  out.frozen = fitFrozen(s.frozen);
  // one whose range can't be read is nowhere on the sheet
  const place = { merges: (x) => typeof x === "string" && x, tables: (x) => x.range, cf: (x) => x.rule && typeof x.rule === "object" && x.range, protectedRanges: (x) => typeof x === "string" && x };
  for (const [k, at] of Object.entries(place)) if (Array.isArray(s[k])) out[k] = s[k].filter((x) => x && parseRange(at(x)));
  for (const k of ["groups", "views", "sources"]) if (Array.isArray(s[k])) out[k] = s[k].filter((x) => typeof x?.id === "string" && !wrongPart(k, x.id, x));
  out.tables = out.tables.map(fitTable);
  out.cf = out.cf.map((x) => ({ ...x, rule: fitRule(x.rule) }));
  if (Array.isArray(s.charts)) out.charts = s.charts.filter((x) => x && typeof x === "object" && !Array.isArray(x)).map(fitChart);
  return out;
}
const isCol = (k) => typeof k === "string" && /^[A-Z]{1,3}$/.test(k) && colIndex(k) < MAX_COLS;
// A group's range is whole rows (3:7) or whole columns (B:D).
export const axisOf = (range) => { const g = typeof range === "string" ? parseRange(range) : null; return !g ? null : /^\d+:\d+$/.test(range) ? "rows" : /^[A-Z]+:[A-Z]+$/.test(range) ? "cols" : null; };
// What is wrong with a part of a sheet as undo.sheet names it (cols: {B: {w: 80}}, merges: {"A1:B2": true}), or null.
function wrongPart(kind, k, x) {
  const num = (v) => v == null || (typeof v === "number" && Number.isFinite(v)), text = (v) => v == null || typeof v === "string";
  const range = (v) => typeof v === "string" && !!parseRange(v);
  const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  switch (kind) {
    case "cols": case "rows":
      if (kind === "cols" ? !(colIndex(k) >= 0 && colIndex(k) < MAX_COLS) : !(/^\d{1,7}$/.test(k) && Number(k) >= 1 && Number(k) <= MAX_ROWS)) return `${JSON.stringify(k)} is not one of the ${kind}`;
      return obj(x) && num(x.w) && num(x.h) ? null : `${k}'s size is a number`;
    case "frozen": return k === "colsSet" ? (x === true ? null : "colsSet is true or left out") : (k === "rows" || k === "cols") && Number.isInteger(x) && x >= 0 && x < MAX_ROWS ? null : "frozen is {rows, cols}, whole numbers";
    case "merges": case "protectedRanges": return x === true && range(k) ? null : `${JSON.stringify(k)} is not a range like A1:C3`;
    case "cf": return obj(x) && range(x.range) && obj(x.rule) ? null : "a conditional format has a range like A1:C3 and a rule";
    case "tables":
      if (!obj(x) || !range(x.range)) return "a table has a range like A1:C3";
      if (!text(x.name) || !text(x.query)) return "a table's name and query are text";
      return x.filters == null || (obj(x.filters) && Object.values(x.filters).every((f) => obj(f) && (f.values == null || Array.isArray(f.values)))) ? null : "a table's filters are {<column>: {values: [...]}}";
    case "groups": return obj(x) && axisOf(x.range) ? null : "a group has a range like 3:7 or B:D";
    case "sources": return obj(x) && range(x.range) && ((x.kind === "url" && typeof x.url === "string") || (x.kind === "file" && typeof x.name === "string")) && text(x.format) && text(x.at) && num(x.rows) && num(x.cols) ? null : "a source has a range, and a kind: url with its url, or file with its name";
    case "views":
      if (!obj(x) || typeof x.name !== "string" || !obj(x.tables)) return "a view has a name and tables: {<table>: {filters?, query?, sort?}}";
      return Object.values(x.tables).every((t) => obj(t) && text(t.query) && (t.filters == null || (obj(t.filters) && Object.entries(t.filters).every(([c, f]) => isCol(c) && obj(f) && (f.values == null || Array.isArray(f.values)))))
        && (t.sort == null || (Array.isArray(t.sort) && t.sort.every((y) => obj(y) && isCol(y.col))))) ? null : "a view's filters are {B: {values: [...]}} and its sort [{col: \"B\"}]";
    case "charts":
      if (!obj(x) || !CHART_TYPES.includes(x.type)) return `a chart's type is one of ${CHART_TYPES.join(", ")}`;
      for (const f of ["w", "h", "dx", "dy"]) if (!num(x[f])) return `a chart's ${f} is a number`;
      if (!text(x.title) || !text(x.range) || (x.at != null && !parseAddr(x.at))) return "a chart's title and range are text, and at is a cell like B4";
      return null;
    default: return null;
  }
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
  if (!g) fail(v == null || v === "" ? `${what} is needed: a range like A1:C3, B:B or 2:5` : `${what} ${JSON.stringify(v)} is not a range like A1:C3, B:B or 2:5${/!/.test(v) ? "; the tab goes in sheet" : ""}`);
  return g;
}
function addrOf(v, what = "at") {
  const p = parseAddr(v);
  if (!p) fail(v == null || v === "" ? `${what} is needed: a cell like B4` : `${what} ${JSON.stringify(v)} is not a cell like B4${/!/.test(v) ? "; the tab goes in sheet" : ""}`);
  return p;
}
function colOf(v, what = "at") {
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_COLS) return v - 1;
  const c = typeof v === "string" && /^\d+$/.test(v) ? Number(v) - 1 : colIndex(String(v ?? ""));
  if (c < 0 || c >= MAX_COLS) fail(v == null || v === "" ? `${what} is needed: a column like C or 3` : `${what} is one column, like C or 3${what === "at" ? " (more: add count)" : ""}, not ${JSON.stringify(v)}`);
  return c;
}
// A column of g (a table's or a range's) by its letter or number, else by its header in g's first row, as a person says
// it: {col: "Arrives"}. A header that is also a column's letters (Day) goes by the header when that column isn't in g.
function colIn(model, sid, g, v, what = "col", where = rangeText(g)) {
  const t = typeof v === "string" && !/^\s*\d+\s*$/.test(v) ? v.trim().toLowerCase() : null, at = t && /^[a-z]{1,3}$/.test(t) ? colIndex(t.toUpperCase()) : -1;
  if (t && !(at >= g.c1 && at <= g.c2)) {
    const heads = [];
    for (let c = g.c1; c <= g.c2; c++) {
      const h = model.sheets[sid].cells[addr(g.r1, c)]?.v;
      if (h != null && String(h).trim().toLowerCase() === t) return c;
      if (h != null && h !== "") heads.push(String(h));
    }
    if (at < 0) fail(`${what} ${JSON.stringify(v)} is not a column of ${where} (a letter like C, a number like 3${heads.length ? `, or a header: ${heads.slice(0, 12).join(", ")}` : ""})`);
  }
  const c = colOf(v, what);
  if (c < g.c1 || c > g.c2) fail(`column ${colName(c)} is not in ${where}`);
  return c;
}
function rowOf(v, what = "at") {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ROWS) fail(v == null ? `${what} is needed: a row number like 5` : `${what} is one row number, like 5${what === "at" ? " (more rows: add count)" : ""}, not ${JSON.stringify(v)}`);
  return n - 1;
}
// rows named one by one (1-based) -> indexes, or null when none are
function rowList(v, what) {
  if (v == null) return null;
  if (!Array.isArray(v) || !v.length || v.length > 100000) fail(`${what} is a list of row numbers`);
  const out = v.map((r) => rowOf(r, what));
  if (new Set(out).size !== out.length) fail(`${what} names a row twice`);
  return out;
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
// The id an op gives for something new, else one made here.
const idOr = (id, p) => (isSheetId(id) ? id : rid(p));
const isEmptyCell = (c) => !c || (c.v == null && !c.f && !c.fmt && !c.s && !c.type && !c.options && !c.protected && !c.note && !c.link);
const hasContent = (c) => !!c && (c.v != null && c.v !== "" || !!c.f);
const holds = (c) => hasContent(c) && !emptyBox(c);

// ---------- applying

// Ops that move cells or whole sheets: each has an op of its own that undoes it. The rest are undone by what they changed.
const MOVES = /^((rows|cols)\.(insert|delete|move)|sort|sheet\.(add|duplicate|delete|rename|move)|pivot\.add|view\.apply|undo\.(shift|move|sort|added|deleted))$/;
const restOf = ({ cells, ...rest }) => rest;

// (the names as each op finds them: one before it may have given one, or put the book back)
export function applySheetOps(model, ops, opts = {}) { return inBook({ get names() { return model.book?.names; } }, () => applyAll(model, ops, opts)); }
function applyAll(model, ops, opts) {
  if (!Array.isArray(ops)) fail("ops is a list of operations");
  const changed = { cells: new Map(), sheets: new Set(), structure: new Set(), layout: new Set(), book: false, shifts: [], renames: [], sorts: [], moves: [] };
  const results = [];
  const undo = [];
  const steps = [];
  let R = null, moving = false, ahead = false;
  // The values a sort or a pivot goes by are the ones the ops before it in the batch leave.
  const values = opts.engine && (() => {
    if (changed.book || changed.structure.size || changed.cells.size) ahead = true;
    if (opts.engine.follow) opts.engine.follow(changed);
    else if (changed.book || changed.structure.size) opts.engine.rebuild();
    else for (const [sid, set] of changed.cells) opts.engine.touch(sid, [...set]);
    return opts.engine.value;
  });
  // A deleted sheet that comes back while another one has its name by now gets a new one, and the rest of its undo means it.
  const meansIt = (op, i, to) => {
    let end = i + 1;
    while (String(ops[end]?.op).startsWith("undo.")) end++;
    ops = [...ops.slice(0, i + 1), ...carry([{ sheet: op.sheet, from: op.entry.name, to }], ops.slice(i + 1, end), namesIn(model)).ops, ...ops.slice(end)];
  };
  const close = () => { if (R && opts.undo !== false) undo.unshift(...undoOf(model, R, opts.whole)); R = null; };
  let i = 0;
  try {
    for (; i < ops.length; i++) {
      const op = ops[i];
      if (!op || typeof op !== "object" || typeof op.op !== "string") fail("each op is an object with op, e.g. {op: \"cells.set\", at: \"A1\", values: [[1]]}");
      const run = runOf(ops, i);
      if (run > 1) {
        close();
        R = recorder(model, changed, opts.plain); steps.push(R); moving = true;
        runAt(model, ops, i, run, R);
        for (let x = 0; x < run; x++) results.push(null);
        i += run - 1;
        continue;
      }
      const fn = Object.hasOwn(OPS, op.op) ? OPS[op.op] : null;
      if (!fn) fail(`unknown op ${JSON.stringify(op.op)}; ${opsLike(op.op)}`);
      const moves = MOVES.test(op.op);
      if (R && (moves || moving)) close();
      if (!R) { R = recorder(model, changed, opts.plain); steps.push(R); }
      moving = moves;
      const out = fn(model, op, R, { values: values || opts.values, engine: values && opts.engine, headed: opts.headed, agent: opts.agent }) ?? null;
      results.push(out);
      if (op.op === "undo.deleted" && out.name !== op.entry.name) meansIt(op, i, out.name);
    }
    close();
  } catch (e) {
    // all or none: put back what the batch changed so far
    for (const step of steps.reverse()) step.putBack();
    if (ahead) opts.engine.rebuild();
    if (e instanceof SheetOpError) e.at = i;      // which of the ops it was
    throw e;
  }
  return { results, undo, changed };
}

// What a run of ops changes: how the sheets and the book were before it, and the ops that undo the ones that move things.
function recorder(model, changed, plain = false) {
  const cells = new Map();   // sid -> Map(addr -> old cell | null)
  const snaps = new Map();   // sid -> the sheet before: whole, or without its cells; null when it was not there
  const R = {
    cells, snaps, book0: null, back: [], plain,
    // sheets whose cells only moved along with their rows or columns (moveCells): sid -> {lost: the cells that went, as
    // addresses before; wrote: the ones written since, as addresses after}
    slid: new Map(),
    book() { R.book0 ||= clone(model.book); changed.book = true; },
    sheet(sid) {
      const S = model.sheets[sid];
      if (!snaps.has(sid)) snaps.set(sid, S ? { ...clone(restOf(S)), cells: { ...S.cells } } : null); else R.slid.delete(sid);
      changed.sheets.add(sid); changed.structure.add(sid);
    },
    // the same for a step that gives the sheet new cells and leaves the old ones as they are
    slides(sid) {
      const S = model.sheets[sid];
      if (snaps.has(sid)) { R.sheet(sid); return; }
      snaps.set(sid, { ...clone(restOf(S)), cells: S.cells });
      R.slid.set(sid, { lost: new Set(), wrote: new Set() });
      changed.sheets.add(sid); changed.structure.add(sid);
    },
    cell(sid, a) {
      changed.sheets.add(sid);
      let m = changed.cells.get(sid);
      if (!m) changed.cells.set(sid, (m = new Set()));
      m.add(a);
      R.slid.get(sid)?.wrote.add(a);
      if (snaps.has(sid) && (!snaps.get(sid) || snaps.get(sid).cells)) return;
      let u = cells.get(sid);
      if (!u) cells.set(sid, (u = new Map()));
      if (!u.has(a)) u.set(a, cloneCell(model.sheets[sid].cells[a] ?? null));
    },
    // sizes, frozen panes, merges, tables, charts, formats by rule: the sheet changes, no formula does
    meta(sid) { if (!snaps.has(sid)) snaps.set(sid, clone(restOf(model.sheets[sid]))); changed.sheets.add(sid); changed.layout.add(sid); },
    shifted(s) { changed.shifts.push(s); changed.moves?.push(s); },
    lastShift() { return changed.shifts.at(-1); },
    renamed(s) { changed.renames.push(s); },
    sorted(s) { changed.sorts.push(s); changed.moves?.push(s); },
    moved(s) { changed.moves?.push(s); },
    // the op that undoes a move
    undoWith(op) { R.back.unshift(op); },
    putBack() {
      for (const [sid, S] of snaps) { if (!S) delete model.sheets[sid]; else if (S.cells) model.sheets[sid] = S; else Object.assign(model.sheets[sid], S); }
      for (const [sid, m] of cells) for (const [a, c] of m) putCell(model.sheets[sid].cells, a, c);
      if (R.book0) model.book = R.book0;
    },
  };
  return R;
}

// The undo list of a run just applied: the moves back, then whatever they leave different from before (a formula that
// had lost its reference, the cells of a deleted row).
// Rows put into a sheet of 40,000 and out again leave each cell the very one it was, so only the cells that could differ
// are tried: the formulas, the ones that went, the ones written since. whole: all of them (a test holds the two alike).
function undoOf(model, R, whole = false) {
  if (R.exact && R.back.length === 1 && R.back[0].op === "undo.sort" && !R.snaps.size && !R.book0) return [...R.back];
  const added = R.back.filter((op) => op.op === "undo.added" && !op.sum);
  if (added.length) { const used = usedBy(model, added.map((op) => op.sheet)); for (const op of added) { if (added.length > 1) op.with = added.map((x) => x.sheet); if (used.has(op.sheet)) op.used = used.get(op.sheet); } }
  for (const op of added) {
    const S = model.sheets[op.sheet];
    op.sum = sheetSum(S); op.entry = entryOf(model, op.sheet);
    // What it holds, when that can change by itself: formulas and charts follow the rows of the sheets they read.
    if (S.charts?.length || Object.values(S.cells).some((c) => c.f)) op.data = clone(S);
  }
  let now = model, R2 = null, light = false;
  if (R.back.some((op) => op.op !== "undo.added")) {
    now = { book: clone(model.book), sheets: {} };
    const slid = !whole && R.back.every((op) => op.op === "undo.shift" || op.op === "undo.move") && [...R.snaps].every(([sid, S]) => S && (!S.cells || (R.slid.has(sid) && [...R.slid.get(sid).wrote].every((a) => model.sheets[sid].cells[a]))));
    for (const [sid, S] of Object.entries(model.sheets)) {
      const cells = {};
      if (slid) for (const a of [...knownOf(S.cells).formulas, ...(R.slid.get(sid)?.wrote || []), ...(R.cells.get(sid)?.keys() || [])]) { if (S.cells[a]) cells[a] = S.cells[a]; }
      now.sheets[sid] = { ...clone(restOf(S)), cells: slid ? cells : { ...S.cells } };
    }
    light = slid;
    R2 = recorder(now, { cells: new Map(), sheets: new Set(), structure: new Set(), layout: new Set(), shifts: [], renames: [], sorts: [] }, R.plain);
    for (let i = 0; i < R.back.length; i++) {
      const n = runOf(R.back, i);
      if (n > 1) { runAt(now, R.back, i, n, R2); i += n - 1; } else OPS[R.back[i].op](now, R.back[i], R2, {});
    }
  }
  const out = [...R.back];
  for (const sid of new Set([...R.snaps.keys(), ...R.cells.keys(), ...(R2 ? R2.cells.keys() : [])])) {
    const snap = R.snaps.get(sid), S = now.sheets[sid];
    if (snap === null || !S) continue;
    const u = R.cells.get(sid);
    const was = { ...(snap || {}), cells: snap?.cells || {} };
    const addrs = snap?.cells ? new Set([...(light ? [...knownOf(snap.cells).formulas, ...R.slid.get(sid).lost] : Object.keys(snap.cells)), ...Object.keys(S.cells)]) : new Set([...(u ? u.keys() : []), ...(R2?.cells.get(sid)?.keys() || [])]);
    if (!snap?.cells) for (const a of addrs) was.cells[a] = u?.has(a) ? u.get(a) : model.sheets[sid]?.cells[a] ?? null;
    const d = diffSheet(was, S, { cells: addrs, meta: !!snap });
    if (d) out.push({ op: "undo.sheet", sheet: sid, ...d });
  }
  if (R.book0) { const d = diffBook(R.book0, now.book); if (d) out.push({ op: "undo.book", ...d }); }
  return out;
}

const entryOf = (model, sid) => { const { id, ...entry } = model.book.sheets.find((s) => s.id === sid) || {}; return entry; };
function setCell(model, sid, a, cell, R) {
  // words in pieces of their own look: other words keep the look of what stayed (sheet-looks.js)
  if (cell?.rt && (cell.f || !runsOf(cell))) { const { rt, ...rest } = cell, now = cell.f || !runsOf({ rt }, Array.isArray(rt) ? rt.map((x) => x?.t).join("") : "") ? null : keepRuns(rt, cell.v); cell = now ? { ...rest, rt: now } : rest; }
  if (cell) cell = fitCell(cell, (why) => fail(`${a}: ${why}`));
  R.cell(sid, a);
  putCell(model.sheets[sid].cells, a, cell == null || isEmptyCell(cell) ? null : cell);
}

// What is looked up for every cell written, kept beside a sheet's cells so that a cell typed in a sheet of 40,000 rows
// doesn't walk them all: a column none is right of, and the cells with a formula. Made at the first look, and kept
// right by putCell, which every write to a sheet that is in use goes through (a new cells object starts anew).
const KNOWN = new WeakMap();
// A short name new to the book that something in it reads as a column so far (=SUM(A2:B) goes down to the end of column B;
// with a name B it is A2 up to where B is): what reads it, in words, or null. A letter is always a column; two or three
// are one as far as that sheet is filled, so =SUM(A1:End) can be there before the name End is.
function readsColumn(model, n) {
  if (!/^[a-z]{1,3}$/i.test(n) || Object.keys(model.book.names || {}).some((k) => k.toLowerCase() === n.toLowerCase())) return null;
  const c = colIndex(n), word = new RegExp(`:\\s*\\$?${n}(?![\\w.$(!])`, "i");
  const filled = (sheet, here) => { const s = sheet == null ? here : model.book.sheets.find((x) => x.name.toLowerCase() === sheet.toLowerCase())?.id, S = model.sheets[s]; return !!S && (n.length === 1 || c <= knownOf(S.cells).wide); };
  const reads = (f, here) => {
    if (typeof f !== "string" || f[0] !== "=" || !word.test(f)) return false;
    try { return tokenize(f).some((t) => t.type === "ref" && t.kind === "open" && !t.trim && t.parts[1].r == null && t.parts[1].c === c && filled(t.sheet, here)); } catch { return false; }
  };
  const short = (f) => (f.length > 60 ? `${f.slice(0, 59)}…` : f);
  for (const { id, name } of model.book.sheets) {
    const S = model.sheets[id], on = model.book.sheets.length > 1 ? ` on “${name}”` : "";
    for (const a of S ? knownOf(S.cells).formulas : []) if (reads(S.cells[a]?.f, id)) return `${short(S.cells[a].f)} in ${a}${on}`;
    for (const x of S?.cf || []) for (const f of [x.rule?.value, x.rule?.value2]) if (reads(f, id)) return `the rule ${short(f)} on ${x.range}${on}`;
  }
  for (const [k, f] of Object.entries(model.book.names || {})) if (reads(f, model.book.sheets[0]?.id)) return `the name ${k} (${short(f)})`;
  return null;
}
const knownOf = (cells) => {
  let k = KNOWN.get(cells);
  if (!k) { k = { wide: -1, formulas: new Set() }; for (const a in cells) { const p = parseAddr(a); if (p && p.c > k.wide) k.wide = p.c; if (cells[a]?.f) k.formulas.add(a); } KNOWN.set(cells, k); }
  return k;
};
export function putCell(cells, a, cell) {
  if (cell == null) delete cells[a]; else cells[a] = cell;
  const k = KNOWN.get(cells);
  if (!k) return;
  if (cell?.f) k.formulas.add(a); else k.formulas.delete(a);
  if (cell) { const p = parseAddr(a); if (p.c > k.wide) k.wide = p.c; }
}
// the columns of each of these rows that have something in them, into out (row -> Set, or null for none yet)
function filledIn(S, out, none = () => new Set()) {
  if (out.size > 2000) { for (const a in S.cells) { const p = parseAddr(a); if (out.has(p.r) && holds(S.cells[a])) (out.get(p.r) || out.set(p.r, none()).get(p.r)).add(p.c); } return out; }
  const { wide } = knownOf(S.cells);
  for (const r of out.keys()) for (let c = 0; c <= wide; c++) if (holds(S.cells[addr(r, c)])) (out.get(r) || out.set(r, none()).get(r)).add(c);
  return out;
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

// A number format is a pattern: a word would be read letter by letter ("currency" for every figure, "date" as 18ate).
const FMT_WORDS = { currency: "$#,##0.00", money: "$#,##0.00", accounting: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', usd: "$#,##0.00", eur: "€#,##0.00", euro: "€#,##0.00", gbp: "£#,##0.00", percent: "0%", percentage: "0%", number: "#,##0.00", decimal: "0.00", integer: "0", date: "yyyy-mm-dd", time: "hh:mm", datetime: "yyyy-mm-dd hh:mm", text: "@", string: "@" };
function fmtWord(v) {
  const w = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (Object.hasOwn(FMT_WORDS, w)) fail(`fmt is a pattern, not a word: for ${v} give ${JSON.stringify(FMT_WORDS[w])}`);
}
// A dropdown's option that is a number goes in as one, but 0.17 and older kept it as text: in a column that holds such texts
// the next one is text as well, or its sum would count some of them and its formulas (=IF(B2="3",…)) see the others. Once
// one of them is a number the rest go in as numbers too. -> (r, c) => (cell) => is it text there; the column read once.
function optionTexts(S) {
  const cols = new Map(), lists = new Map(), isNumber = (t) => typeof optionValue(t).v === "number";
  // the options that are numbers, one Set for every cell with the same ones
  const nums = (o) => { const k = Array.isArray(o) ? o.map((x) => x?.label).join("\n") : ""; if (!lists.has(k)) lists.set(k, new Set(k.split("\n").filter(isNumber))); return lists.get(k); };
  const read = (c) => {
    const rows = new Map(), by = new Map();       // row -> its cell; a list -> how many hold a text, how many a number
    forUsed(S, { r1: 0, r2: MAX_ROWS - 1, c1: c, c2: c }, (r, _, a) => { const x = S.cells[a]; if (x?.type !== "dropdown" || x.f || !isNumber(x.v)) return; const list = nums(x.options), text = typeof x.v === "string", n = by.get(list) || { text: 0, number: 0 }; n[text ? "text" : "number"]++; by.set(list, n); rows.set(r, { list, text }); });
    return { rows, by };
  };
  return (r, c) => (cell) => {
    if (!cols.has(c)) cols.set(c, read(c));
    const { rows, by } = cols.get(c), mine = nums(cell.options), own = rows.get(r);
    let text = 0, number = 0;
    for (const [list, n] of by) if (list === mine || [...mine].some((l) => list.has(l))) { text += n.text - (own?.list === list && own.text ? 1 : 0); number += n.number - (own?.list === list && !own.text ? 1 : 0); }
    return text > 0 && number === 0;
  };
}
// A value given for a cell -> the cell's new fields.
function cellFromValue(old, val, { raw, locale, held }) {
  const c = { ...(old || {}) };
  if (val === undefined) return old;
  if (val === null || val === "") { delete c.v; delete c.f; return c; }
  if (typeof val === "object" && !Array.isArray(val)) {
    for (const [k, v] of Object.entries(val)) {
      if (!["v", "f", "fmt", "s", "type", "options", "protected", "note", "link", "rt"].includes(k)) fail(`a value is 3.5, "Tea" or "=A1*2"; a cell object is {v or f, fmt, s: {b, i, color, fill}, type, options, note, link}, not ${k}`);
      if (k === "fmt") fmtWord(v);
      if (v === null) delete c[k]; else c[k] = clone(v);
      if (k === "s" && v && typeof v === "object" && !Array.isArray(v)) for (const [x, y] of Object.entries(stylesIn(c.s, true))) if (y === null) delete c.s[x];
    }
    if (c.f != null) { if (typeof c.f !== "string" || !c.f.startsWith("=")) fail("f is a formula that starts with ="); c.f = ownForm(c.f, loc(locale).dec); delete c.v; }
    if ("v" in val && val.v !== null) delete c.f;
    return c;
  }
  if (typeof val === "number") { if (!Number.isFinite(val)) fail("a number must be finite"); delete c.f; c.v = val; return c; }
  if (typeof val === "boolean") { delete c.f; c.v = val; return c; }
  if (typeof val !== "string") fail("a value is a number, text, true/false, null or a cell object");
  if (val.startsWith("=") && val.length > 1) { delete c.v; c.f = ownForm(val, loc(locale).dec); return c; }
  delete c.f;
  if (raw || c.fmt === "@") { c.v = val; return c; }
  if (c.type === "checkbox") { c.v = /^(true|1|yes|x|✓)$/i.test(val.trim()); return c; }
  // an option typed in other letters ("yes" for Yes) is that option, so its colour, filters and counts know it
  if (c.type === "dropdown") { const t = val.trim().toLowerCase(), o = (c.options || []).find((x) => String(x.label).toLowerCase() === t), text = o ? o.label : val, { v, fmt } = optionValue(text); if (typeof v === "number" && held?.(c)) { c.v = text; return c; } c.v = v; if (fmt && !c.fmt) c.fmt = fmt; return c; }
  if (c.type === "person") { c.v = val; return c; }
  const p = parseInput(val, locale);
  if (p.f) { c.f = p.f; return c; }
  return withRead(c, p);
}
// What a text was read as, in a cell that is there.
function withRead(c, p) {
  c.v = p.v;
  // the cell keeps its format, but $9.50 in $#,##0 has cents, and 25:30 in a cell for a clock's time is no 01:30
  if (p.fmt && (!c.fmt || c.fmt === "General" || finer(c.fmt, p.fmt) || (isDateFormat(p.fmt) && !isDateFormat(c.fmt)) || (p.fmt.startsWith("[h]") && dateKind(c.fmt) === "time" && !/\[/.test(c.fmt)))) c.fmt = p.fmt;
  return c;
}

// A whole column's format ({fmt, s}, set by cells.format on the whole column), or null; a new cell there takes it, its own
// format and style first.
export const colLook = (S, c) => S.cols?.[colName(c)]?.look || null;
function withLook(nc, lk) {
  if (!lk) return nc;
  const out = { ...nc };
  if (lk.fmt && !out.fmt) out.fmt = lk.fmt;
  if (lk.s) out.s = { ...lk.s, ...(out.s || {}) };
  return out;
}

// The format a plain number typed into an empty cell takes from the column above, as in any spreadsheet: the last three
// cells above all numbers in one format (€, %, two decimals), not a date. A cell with its own format keeps it.
export function formatAbove(S, r, c) {
  if (r < 3) return null;
  const up = [1, 2, 3].map((k) => S.cells[addr(r - k, c)]);
  const fmt = up[0]?.fmt;
  if (!fmt || fmt === "General" || fmt === "@" || isDateFormat(fmt)) return null;
  return up.every((x) => x && x.fmt === fmt && (typeof x.v === "number" || !!x.f)) ? fmt : null;
}

// 7 typed by hand where the cell shows percentages is 7%, not 700%, as in Excel and Google Sheets: the cell to put, or
// null. Less than one is as it stands there: 0.07 is 7% too. Only for the page: an agent's or a file's 7 is 7.
export function percentTyped(text, S, r, c, locale) {
  const cell = S.cells[addr(r, c)], fmt = cell ? cell.fmt : colLook(S, c)?.fmt || formatAbove(S, r, c);
  if (cell?.type || !fmt || !isPercentFormat(fmt)) return null;
  const p = parseInput(text, locale);
  return typeof p.v === "number" && !p.fmt && Math.abs(p.v) >= 1 ? { v: parseInput(`${text.trim()}%`, locale).v, fmt } : null;
}

// Table1[Amount] and [@Amount] in a formula typed at (r, c) of the sheet s, as the cells they are now.
function tableNames(model, s, r, c, f) {
  const all = [];
  for (const { id, name } of model.book.sheets) for (const t of model.sheets[id]?.tables || []) {
    const S = model.sheets[id], g = parseRange(t.range), header = t.header === false ? 0 : 1;
    all.push({ id, sheet: name, name: String(t.name || "").toLowerCase(), g, header, totals: g.r2 > g.r1 + header && totalsRow(S, g.r2, g.c1, g.c2) ? 1 : 0, cols: Array.from({ length: Math.min(g.c2 - g.c1 + 1, 1000) }, (_, i) => String(S.cells[addr(g.r1, g.c1 + i)]?.v ?? "").trim()) });
  }
  return tableRefs(f, (name) => all.find((t) => t.name === name && t.id === s.id) || all.find((t) => t.name === name), { sheet: s.name, r }, all.find((t) => t.id === s.id && inRange(t.g, r, c)));
}

// ---------- a row written right under the data

// What names a whole block of rows, from its top (or the row under its names) down to its last row, names a row
// written right under it too, whoever writes it (typed, pasted, an agent, an import): a formula (a sum, a pivot), a
// chart, a colour rule, a table, a named range. Not a row of totals (a formula in it, or a word for a total), and not
// what names only some of the rows (SUM(C3:C5) under a filled C2).
// under(S, cells): before a write of cells ([[r, c]]), the rows it may add: {r: columns that had something}, or null.
function underData(S, cells, more = null) {
  const has = (r, c) => hasContent(S.cells[addr(r, c)]);
  const rows = new Map();
  // (right over a row of totals is under the data too: a row typed in over the Total line, or put in there by an agent)
  const totals = new Map(), overTotals = (r) => (totals.has(r) ? totals.get(r) : totals.set(r, totalRow(S, r, 0, 200, { typing: true })).get(r));
  for (const [r, c] of cells) if (r >= 1 && has(r - 1, c) && (!has(r + 1, c) || overTotals(r + 1))) rows.set(r, null);
  if (more != null) rows.set(more, null);
  if (!rows.size) return null;
  return filledIn(S, rows);
}
// A list emptied (its names may stand) and written anew with more rows than it had: the row after the one its table ends
// at, or else the last that a sum, a pivot, a chart or a rule from its top reads; null when there is none. An agent's (not
// said) counts only where the emptied cells kept their look: a sum of three rows it writes before the data is of three.
function pastEmptied(model, sid, cells, said) {
  const S = model.sheets[sid], r1 = cells[0]?.[0], r2 = cells.at(-1)?.[0];
  if (!(r2 - r1 > 1) || cells.some(([r, c]) => r > r1 && hasContent(S.cells[addr(r, c)]))) return null;
  const cols = new Set(cells.map((x) => x[1])), name = model.book.sheets.find((x) => x.id === sid)?.name.toLowerCase();
  let end = -1;
  const reads = (g) => { if (g && Math.abs(g.r1 - r1) < 2 && g.r2 > g.r1 && g.r2 > r1 && g.r2 < r2 && [...cols].some((c) => c >= g.c1 && c <= g.c2)) end = Math.max(end, g.r2); };
  for (const t of S.tables || []) reads(parseRange(t.range));
  if (end < 0) {
    const top = new RegExp(`[a-z]\\$?(?:${r1}|${r1 + 1}|${r1 + 2}):`, "i");
    for (const f of S.cf || []) reads(parseRange(f.range));
    for (const x of model.book.sheets) {
      const T = model.sheets[x.id], here = (p) => { if ((p.sheet ?? x.name).toLowerCase() === name) reads(p.g || p.range); };
      for (const a of knownOf(T?.cells || {}).formulas) if (top.test(T.cells[a]?.f)) try { refsIn(T.cells[a].f).forEach(here); } catch { /* not a formula that reads anything */ }
      for (const ch of T?.charts || []) chartParts(ch.range)?.forEach(here);
    }
  }
  return end < 0 || !(said || [...cols].some((c) => S.cells[addr(end, c)])) ? null : end + 1;
}
// ---------- a column's formula in a new row
// The formula of column c that rows r1 to r2 (new ones) take, as a spreadsheet fills a table's column: the one most of
// the nearest rows of the block above them (and under them, for rows put in the middle) have, moved there; a row with
// its own number or another formula doesn't stop it. lo, hi: the block's rows. plain (a block that is no table): only
// when the formula runs through to the rows next to the new ones, and the block ends at an empty cell.
function columnFormula(S, c, r1, r2, lo, hi, plain, R) {
  const forms = new Map();
  let n = 0;
  const look = (k) => {
    const x = S.cells[addr(k, c)];
    if (!hasContent(x)) return !plain;
    n++;
    if (x.f) { const f = moveFormula(x.f, r1 - k, 0); if (!f.includes("#REF!")) { const o = forms.get(f) || forms.set(f, { n: 0, from: k }).get(f); o.n++; } }
    return true;
  };
  for (let k = r1 - 1, i = 0; k >= lo && i < 10; k--, i++) if (!look(k)) break;
  for (let k = r2 + 1, i = 0; k <= hi && i < 10; k++, i++) if (!look(k)) break;
  let best = null;
  for (const [f, o] of forms) if (!best || o.n > best.n) best = { f, ...o };
  if (!best || best.n * 2 <= n) return null;
  if (plain) {
    const next = (k) => k < lo || k > hi || !hasContent(S.cells[addr(k, c)]) || moveFormula(S.cells[addr(k, c)].f || "", r1 - k, 0) === best.f;
    // (right under the names: as the two rows below have it)
    const up = S.cells[addr(r1 - 1, c)], top = !R.plain && nameAt(S, r1 - 1, c) && [1, 2].every((i) => S.cells[addr(r2 + i, c)]?.f && next(r2 + i));
    if (r1 - 1 < lo || !(top || (up?.f && next(r1 - 1))) || !next(r2 + 1)) return null;
  }
  return best;
}
// The empty cells of rows (new ones) in the columns c1 to c2 take the formula of their column (columnFormula), with
// its format: never over what is in a cell. The cells filled, as A1 addresses.
function fillRows(model, sid, rows, c1, c2, lo, hi, plain, R) {
  const S = model.sheets[sid], out = [];
  if (!S || !rows.length || rows.length > 5000) return out;
  const sorted = [...new Set(rows)].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    const a = sorted[i], b = sorted[j];
    for (let c = c1; c <= Math.min(c2, c1 + 200); c++) {
      if (sorted.slice(i, j + 1).every((r) => hasContent(S.cells[addr(r, c)]))) continue;
      const got = columnFormula(S, c, a, b, lo, hi, plain, R);
      if (!got) continue;
      const src = S.cells[addr(got.from, c)];
      for (let r = a; r <= b; r++) {
        const at = addr(r, c), old = S.cells[at];
        if (hasContent(old)) continue;
        const cell = { ...(old || {}), f: moveFormula(got.f, r - a, 0) };
        delete cell.v;
        if (src.fmt && !cell.fmt) cell.fmt = src.fmt;
        if (src.s && !cell.s) cell.s = src.s;
        setCell(model, sid, at, cell, R);
        out.push(at);
      }
    }
    i = j + 1;
  }
  return out;
}
// For each of these rows, the columns that have something: asked before a write of the rows it writes.
function rowsBefore(S, rows) {
  const out = new Map(rows.map((r) => [r, new Set()]));
  return out.size ? filledIn(S, out) : out;
}
// The cell over a range is a name of its column, not one more figure: a word, a day or month (as a formula too, =EDATE(B1,1)),
// a year, or one of a run of numbers (day 1, 2, 3).
export function nameAt(S, r, c) {
  const x = S.cells[addr(r, c)], v = x?.v;
  return (typeof v === "string" && !x.f) || (hasContent(x) && isDateFormat(x.fmt)) || (Number.isInteger(v) && ((v >= 1900 && v <= 2100) || [c - 1, c + 1].some((k) => Math.abs(S.cells[addr(r, k)]?.v - v) === 1)));
}
// Column b + 1 has nothing in it yet and row k's total after it counts it (a month put in, still empty): one block.
const overGap = (S, k, b, R) => !R.plain && refsIn(S.cells[addr(k, b + 2)]?.f || "").some(({ sheet, range: g }) => sheet == null && g?.r1 === k && g.r2 === k && g.c1 <= b && g.c2 > b);
// After a write: a row inside a table that had nothing in it, or a row put in the middle of a block, gets the formula
// of its columns (a row right under the data gets them with the growing: growUnder).
function fillWritten(model, sid, before, R) {
  const S = model.sheets[sid], out = [];
  if (!S || !before.size || before.size > 5000) return out;
  const has = (r, c) => hasContent(S.cells[addr(r, c)]);
  const done = new Set();
  for (const t of S.tables || []) {
    const g = parseRange(t.range);
    if (!g) continue;
    const lo = g.r1 + (t.header === false ? 0 : 1);
    const rows = [...before].filter(([r, cols]) => r >= lo && r <= g.r2 && ![...cols].some((c) => c >= g.c1 && c <= g.c2)).map(([r]) => r)
      .filter((r) => Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i).some((c) => has(r, c)));
    rows.forEach((r) => done.add(r));
    out.push(...fillRows(model, sid, rows, g.c1, g.c2, lo, g.r2, false, R));
  }
  // a plain block: a row that was empty, between two rows of it. What those rows hold now is read off the sheet once:
  // each of 5,000 rows written going through all of its cells took 40 s.
  const empty = [...before].filter(([r, cols]) => !done.has(r) && !cols.size && r >= 1).map(([r]) => r);
  const held = rowsBefore(S, empty);
  for (const r of empty) {
    const mine = [...held.get(r)];
    if (!mine.length || !mine.some((c) => has(r - 1, c) && has(r + 1, c))) continue;
    // (words under a name and over numbers: a second line of names, "in €")
    if (mine.some((c) => [r - 1, r, r + 1].map((k) => typeof S.cells[addr(k, c)]?.v).join() === "string,string,number")) continue;
    const both = (c) => has(r - 1, c) && has(r + 1, c);
    let a = Math.min(...mine), b = Math.max(...mine);
    while (a > 0 && both(a - 1)) a--;
    while (b < a + 200 && (both(b + 1) || (both(b + 2) && (overGap(S, r - 1, b, R) || overGap(S, r + 1, b, R))))) b++;
    out.push(...fillRows(model, sid, [r], a, b, 0, MAX_ROWS - 1, true, R));
  }
  return out;
}

// What grew: [{kind: "formula" | "pivot", sheet, at, empty?: the rows taken in have nothing in what it reads} |
// {kind: "chart", title} | {kind: "table", name} | {kind: "colours", range} | {kind: "name", name}], rows: the rows taken
// in, and filled: the cells of those rows that took the formula of their column.
function growUnder(model, sid, rows, R, written = new Set(), reach = null, bare = false) {
  const S = model.sheets[sid], name = model.book.sheets.find((x) => x.id === sid)?.name, grew = [], taken = new Set(), filled = [];
  if (!S || !name) return { grew, rows: [], filled };
  const has = (r, c) => hasContent(S.cells[addr(r, c)]);
  const cols = (c1, c2) => Array.from({ length: Math.min(c2, c1 + 200) - c1 + 1 }, (_, i) => c1 + i);
  const above = (r, c, n = 20) => Array.from({ length: Math.min(n, r) }, (_, i) => S.cells[addr(r - 1 - i, c)]?.v).filter((x) => x != null && x !== "");
  // a column of numbers above (dates are names of rows, not numbers)
  const numeric = (r, c) => {
    const up = Array.from({ length: Math.min(20, r) }, (_, i) => S.cells[addr(r - 1 - i, c)]).filter((x) => hasContent(x) && x.v != null && x.v !== "");
    return up.length > 0 && up.filter((x) => typeof x.v === "number" && !isDateFormat(x.fmt)).length * 2 >= up.length;
  };
  // a column of names or dates above: what says which row a number belongs to
  const naming = (r, c) => {
    const up = Array.from({ length: Math.min(20, r) }, (_, i) => S.cells[addr(r - 1 - i, c)]).filter((x) => hasContent(x) && x.v != null && x.v !== "");
    return up.length > 0 && up.filter((x) => typeof x.v === "string" || (typeof x.v === "number" && isDateFormat(x.fmt))).length * 2 > up.length;
  };
  // a formula that sums up rows above it, and reads nothing of its own row: a total (=SUM(B2:B5)); =B6*C6 and
  // =B6/SUM($B$2:$B$5) are the row's own
  const totalFormula = (f, r) => {
    let up = false, own = false;
    rewriteRefs(f, (t) => {
      if (t.sheet != null && String(t.sheet).toLowerCase() !== name.toLowerCase()) return undefined;
      const g = refRange(t);
      if (!g) return undefined;
      if (g.r1 <= r && g.r2 >= r) own = true;
      else if (g.r2 < r && g.r2 > g.r1) up = true;
      return undefined;
    });
    return up && !own;
  };
  // a row of totals (or an average, a count...) under the data, in the columns a to b: a formula that sums up the rows
  // above, a word for one alone ("Total", "Average:"), or a word for a total with a number that is the column's sum
  const summary = (r, a, b) => cols(a, b).some((c) => { const f = S.cells[addr(r, c)]?.f; return !!f && totalFormula(f, r); }) || totalRow(S, r, a, b, { typing: true });
  // data, not a note under it or the names row of a block under it: one cell that is like the ones above it, or more,
  // and not only words where there are numbers above
  const dataRow = (r, a, b, only = null) => {
    const filled = cols(a, b).filter((c) => has(r, c) && (!only || only.has(c)));
    if (!filled.length) return false;
    const val = (c) => S.cells[addr(r, c)];
    if (filled.length > 1) return !(filled.every((c) => typeof val(c).v === "string" && !val(c).f) && filled.some((c) => numeric(r, c)));
    const c = filled[0], v = val(c).v, up = above(r, c);
    if (val(c).f) return true;
    if (!up.length) return false;
    if (typeof v === "number") return up.filter((x) => typeof x === "number").length * 2 >= up.length;
    const texts = up.filter((x) => typeof x === "string");
    return texts.length * 2 >= up.length && String(v).length <= Math.max(12, 2 * Math.max(...texts.map((x) => x.length)));
  };
  for (const [r, before] of [...rows].sort((a, b) => a[0] - b[0])) {
    const had = grew.length;
    const top = (lo, c1, c2) => lo === 0 || !cols(c1, c2).some((c) => has(lo - 1, c));
    // from the top of its block, or under its names: one line, or two when the lower one isn't words (weeks over days)
    const begins = (g) => { const t = (k) => top(k, g.c1, g.c2), word = (k) => typeof S.cells[addr(k, g.c1)]?.v === "string"; return t(g.r1) || (nameAt(S, g.r1 - 1, g.c1) && (t(g.r1 - 1) || (!word(g.r1 - 1) && !word(g.r1 - 2) && t(g.r1 - 2)))); };
    // the columns of the block a range is in: the run of filled cells on its last row around it
    const run = (g) => { const at = Math.min(g.r2, r - 1); let a = g.c1, b = g.c2; while (a > 0 && has(at, a - 1)) a--; while (b < g.c2 + 200 && (has(at, b + 1) || overGap(S, at, b, R))) b++; return [a, b]; };
    // the rows written under it with it, down to a row of totals (a file filled again: all it filled)
    const endOf = (a, b) => { if (reach != null) return reach; let end = r; while (written.has(end + 1) && !summary(end + 1, a, b)) end++; return end; };
    // a range that ends on the row above (a file filled again: anywhere in what it filled), from the top of its block or
    // the row under its names: the new row is data in that block, had nothing in it before, and isn't a row of totals
    const grows = (g) => {
      if (!g || g.r1 >= g.r2 || g.c2 - g.c1 >= 200 || !(g.r2 === r - 1 || (reach != null && g.r2 >= r - 1 && g.r2 < reach))) return false;
      const [a, b] = run(g);
      if (bare) return g.r2 === r - 1 && begins(g);
      // in a block with columns of numbers the row counts once one of them has something and, when the block has a
      // column of names or dates, that has something too: a name typed first waits for its number, a number typed alone
      // for its name or date (a hand-typed total under the data is no row), and a names row of a block under it shows
      // itself by the word in a number column. It grows when the row becomes one, not again after.
      const nums = cols(a, b).filter((c) => numeric(r, c)), names = cols(a, b).filter((c) => !nums.includes(c) && naming(r, c));
      const whole = (is) => (nums.length ? nums.some(is) && (!names.length || names.some(is)) : cols(a, b).some(is));
      // (not again after: when what it had before was a row already; a date typed first under formulas wasn't one yet)
      return whole((c) => has(r, c)) && !(whole((c) => !!before?.has(c)) && dataRow(r, a, b, before)) && !summary(r, a, b) && dataRow(r, a, b)
        && begins(g);
    };
    const to = (g) => endOf(...run(g));
    // the new rows take the formula of each column: of the table they come in, or of the block above when it runs
    // through to its last row
    const span = (g) => Array.from({ length: to(g) - r + 1 }, (_, i) => r + i);
    const table = (S.tables || []).map((t) => ({ t, g: parseRange(t.range) })).find(({ g }) => grows(g));
    // (rows put in, still empty, take their column's formulas when something is written in them, fillWritten)
    if (bare) { /* nothing written yet */ }
    else if (table) filled.push(...fillRows(model, sid, span(table.g), table.g.c1, table.g.c2, table.g.r1 + (table.t.header === false ? 0 : 1), r - 1, false, R));
    else {
      const c0 = cols(0, 200).find((c) => has(r, c) && has(r - 1, c));
      if (c0 != null) {
        let a = c0, b = c0, lo = r - 1;
        while (a > 0 && has(r - 1, a - 1)) a--;
        while (b < c0 + 200 && (has(r - 1, b + 1) || overGap(S, r - 1, b, R))) b++;
        while (lo > 0 && cols(a, b).some((c) => has(lo - 1, c))) lo--;
        const g = { r1: lo, c1: a, r2: r - 1, c2: b };
        const names = cols(a, b).every((c) => !has(lo, c) || (typeof S.cells[addr(lo, c)].v === "string" && !S.cells[addr(lo, c)].f));
        if (grows(g)) filled.push(...fillRows(model, sid, span(g), a, b, names ? lo + 1 : lo, r - 1, true, R));
      }
    }
    const text = (t) => { const g = parseRange(t); return grows(g) ? rangeText({ ...g, r2: to(g) }) : t; };
    // own: the formula's cell on this sheet; a running total on the last row (=SUM($B$2:B5) in C5) stays
    let read = false;
    // something there: typed, or a formula whose cells on its own row have something (=D8*F8 with D8 empty has none yet)
    const valueIn = (k, c) => {
      const x = S.cells[addr(k, c)];
      if (!hasContent(x)) return false;
      if (!x.f) return true;
      let mine = 0, some = false;
      rewriteRefs(x.f, (t) => { const q = t.sheet == null ? refRange(t) : null; if (q && q.r1 === k && q.r2 === k) { mine++; for (let cc = q.c1; cc <= Math.min(q.c2, q.c1 + 50); cc++) if (cc !== c && has(k, cc)) some = true; } return undefined; });
      return !mine || some;
    };
    const formula = (f, here, own = null) => rewriteRefs(f, (t) => {
      if (t.kind !== "range" || String(t.sheet ?? here).toLowerCase() !== name.toLowerCase()) return undefined;
      const g = refRange(t);
      if (!grows(g)) return undefined;
      if (own && own.r === g.r2) { const [a, b] = run(g); if (own.c >= a && own.c <= b) return undefined; }
      const till = to(g);
      for (let k = r; k <= till && !read; k++) for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 200) && !read; c++) read = valueIn(k, c);
      const parts = t.parts.map((x) => ({ ...x })), low = parts[0].r <= parts[1].r ? parts[1] : parts[0];
      low.r = till;
      return refTokenText({ ...t, parts });
    });
    const mark = reach != null ? null : String(r);
    for (const x of model.book.sheets) {
      const T = model.sheets[x.id];
      if (!T) continue;
      for (const a of [...knownOf(T.cells).formulas]) {
        const cell = T.cells[a];
        if (!cell?.f || (mark && !cell.f.includes(mark))) continue;
        const p = x.id === sid ? parseAddr(a) : null;
        if (p && p.r >= r && p.r <= (reach ?? r)) continue;
        read = false;
        const f = formula(cell.f, x.name, p);
        if (f !== cell.f) { setCell(model, x.id, a, { ...cell, f }, R); grew.push({ kind: /^=\s*PIVOT\(/i.test(f) ? "pivot" : "formula", sheet: x.name, at: a, ...(read ? {} : { empty: true }) }); }
      }
    }
    const tables = (S.tables || []).map((t) => { const g = parseRange(t.range); return grows(g) ? { ...t, range: rangeText({ ...g, r2: to(g) }) } : t; });
    const cf = (S.cf || []).map((f) => { const t = text(f.range); return t === f.range ? f : { ...f, range: t }; });
    if (tables.some((t, i) => t !== S.tables[i]) || cf.some((f, i) => f !== S.cf[i])) {
      R.meta(sid);
      tables.forEach((t, i) => t !== S.tables[i] && grew.push({ kind: "table", name: t.name || "" }));
      cf.forEach((f, i) => f !== S.cf[i] && grew.push({ kind: "colours", range: f.range }));
      S.tables = tables; S.cf = cf;
    }
    eachChart(model, R, (ch, x) => { const n = shiftChart(ch, (k) => (k ?? x.name).toLowerCase() === name.toLowerCase(), "rows", r, 1, text); if (n !== ch) grew.push({ kind: "chart", title: ch.title || "" }); return n; });
    const names = {};
    for (const [n, ref] of Object.entries(model.book.names || {})) { names[n] = shiftName(ref, model, name, text, (f) => formula(f, model.book.sheets[0].name)) || ref; if (names[n] !== ref) grew.push({ kind: "name", name: n }); }
    if (JSON.stringify(names) !== JSON.stringify(model.book.names || {})) { R.book(); model.book.names = names; }
    if (grew.length > had) { const till = reach ?? endOf(0, 200); for (let k = r; k <= till; k++) taken.add(k); }
  }
  return { grew, rows: [...taken].sort((a, b) => a - b), filled };
}
// A row of totals at r in the columns c1 to c2 (sheet-totals.js). value(r, c): what a cell gives, where it is known.
export const totalsRow = (S, r, c1, c2, value = null) => totalRow(S, r, c1, c2, { value });
// After a write of cells under data: the ranges grow, or (grow: false, from a page that makes the growing a step of its
// own) what could grow is said, for ranges.grow. rows: under(); written: the rows written.
function growOrSay(model, sid, op, rows, written, R) {
  if (!rows) return {};
  kindsUnder(model, sid, rows, written, R);
  if (op.grow === false) return { grow: { rows: [...rows].map(([r, cols]) => [r, cols ? [...cols] : null]), written: [...written] } };
  const g = growUnder(model, sid, rows, R, written);
  return g.grew.length ? g : g.filled.length ? { filled: g.filled } : {};
}

// ---------- shifting everything that names rows or columns

// After rows put in at at over a total that counts them (a move with grew): the ranges on sheet name of two rows or more
// that end right over them take them in, as the ones on the sheet did then (rows.insert with widen). f: a formula, or a
// range as text (bare). over: columns put in before the totals of these rows ([first, last], cols.insert with widen), the
// same for what reads no other rows.
export function takeInRows(f, name, here, at, count, bare = false, over = null) {
  const k = Array.isArray(over) ? "c" : "r";
  if (typeof f !== "string" || !name) return f;
  const text = bare ? `=${f}` : f;
  if (!text.startsWith("=")) return f;
  const out = rewriteRefs(text, (t) => {
    if (t.kind !== "range" || t.parts?.length !== 2 || String(t.sheet ?? here).toLowerCase() !== String(name).toLowerCase()) return undefined;
    const [x, y] = t.parts;
    if (x.r == null || y.r == null || x[k] == null || y[k] == null) return undefined;
    const lo = x[k] <= y[k] ? x : y, hi = lo === x ? y : x;
    if (hi[k] !== at - 1 || hi[k] - lo[k] < 1 || (k === "c" && (Math.min(x.r, y.r) < over[0] || Math.max(x.r, y.r) > over[1]))) return undefined;
    return refTokenText({ ...t, parts: t.parts.map((z) => (z === hi ? { ...z, [k]: at + count - 1 } : z)) });
  });
  return bare ? out.slice(1) : out;
}

export { shiftIndex };
// The range after a shift (sheet-formula.js); null when all of it was taken out.
export function shiftRangeText(text, axis, at, count, to = null) {
  const g = parseRange(text);
  if (!g) return text;
  const k1 = axis === "rows" ? "r1" : "c1", k2 = axis === "rows" ? "r2" : "c2";
  const whole = axis === "rows" ? (g.r1 === 0 && g.r2 === MAX_ROWS - 1) : (g.c1 === 0 && g.c2 === MAX_COLS - 1);
  if (whole) return text;
  let a = g[k1], b = g[k2];
  if (to != null) [a, b] = moveSpan(a, b, at, count, to);
  else if (count > 0) {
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

// Every place a range's rows (or columns) go in a move, as ranges: a rule or a lock goes with its cells, in pieces if need be.
export function movedPieces(text, axis, at, count, to) {
  const g = parseRange(text), [k1, k2, last] = axis === "rows" ? ["r1", "r2", MAX_ROWS - 1] : ["c1", "c2", MAX_COLS - 1];
  if (!g || (g[k1] === 0 && g[k2] === last)) return [text];
  const cuts = [...new Set([g[k1], at, at + count, to].filter((i) => i >= g[k1] && i <= g[k2]))].sort((a, b) => a - b);
  const runs = cuts.map((a, i) => [shiftIndex(a, at, count, to), (cuts[i + 1] ?? g[k2] + 1) - a]).sort((a, b) => a[0] - b[0]), out = [];
  for (const [a, n] of runs) { const l = out.at(-1); if (l && l[0] + l[1] === a) l[1] += n; else out.push([a, n]); }
  return out.map(([a, n]) => rangeText({ ...g, [k1]: a, [k2]: a + n - 1 }));
}

function shiftTable(t, axis, at, count, to = null) {
  let nr = shiftRangeText(t.range, axis, at, count, to);
  const g = parseRange(t.range);
  // rows that go above its header leave the table: the header stays its first row
  if (to != null && axis === "rows" && t.header !== false && to === g.r1 && at > g.r1 && at + count - 1 <= g.r2) nr = rangeText({ ...g, r1: g.r1 + count });
  if (!nr) return null;
  const out = { ...t, range: nr };
  if (axis === "cols" && t.filters) {
    const g0 = parseRange(t.range), g1 = parseRange(nr), f = {};
    for (const [k, v] of Object.entries(t.filters)) { const j = shiftIndex(g0.c1 + Number(k), at, count, to); if (j != null && j >= g1.c1 && j <= g1.c2) f[j - g1.c1] = v; }
    out.filters = f;
  }
  return out;
}
// A source after a shift, or null when all of its range went. rows and cols say how many of the lines in the range are
// the ones it filled: one taken out, or moved out of the range, is no longer, so the range is larger than they say as long
// as someone else's lines are in it (sourceGrew).
export function shiftSource(x, { axis, at, count, to = null }) {
  const range = shiftRangeText(x.range, axis, at, count, to);
  if (!range || range === x.range && to == null) return range ? x : null;
  const [k1, k2, n] = axis === "rows" ? ["r1", "r2", "rows"] : ["c1", "c2", "cols"], g = parseRange(x.range), h = parseRange(range);
  let out = 0;
  if (typeof x[n] !== "number") return { ...x, range };
  if (to == null) out = Math.max(0, (g[k2] - g[k1]) - (h[k2] - h[k1]));
  else for (let i = Math.max(g[k1], at); i <= Math.min(g[k2], at + count - 1); i++) { const j = shiftIndex(i, at, count, to); if (j < h[k1] || j > h[k2]) out++; }
  return { ...x, range, ...(out ? { [n]: Math.max(0, x[n] - out) } : {}) };
}
// A view ({tables: {<id>: {filters: {B: ...}, query, sort: [{col: "B"}]}}}) after a shift: it names its columns.
export function shiftView(v, { axis, at, count, to = null }) {
  if (axis !== "cols") return v;
  const go = (k) => { const j = shiftIndex(colIndex(k), at, count, to); return j == null ? null : colName(j); };
  const tables = Object.fromEntries(Object.entries(v.tables || {}).map(([id, x]) => {
    const out = { ...x };
    if (x.filters) { out.filters = {}; for (const [k, f] of Object.entries(x.filters)) { const j = go(k); if (j) out.filters[j] = f; } }
    if (x.sort) out.sort = x.sort.map((k) => ({ ...k, col: go(k.col) })).filter((k) => k.col);
    return [id, out];
  }));
  return { ...v, tables };
}

// The cells of a sheet with each row (or column) i at index(i), or gone (null), in a new object; the formulas through
// formula(f). Only the figures (or the letters) of an address change, so it isn't read and written whole.
function moveCells(S, sid, axis, index, formula, keep, R) {
  const rows = axis === "rows", last = (rows ? MAX_ROWS : MAX_COLS) - 1, was = S.cells, cells = {}, lost = R.slid.get(sid)?.lost, to = [], names = new Map();
  const known = { wide: -1, formulas: new Set() };
  for (const a in was) {
    const cell = was[a];
    let k = 0, col = 0, n = 0;
    for (let ch; (ch = a.charCodeAt(k)) > 64; k++) col = col * 26 + ch - 64;
    col--;
    if (rows) { for (let j = k, ch; j < a.length; j++) { ch = a.charCodeAt(j); n = n * 10 + ch - 48; } n--; } else n = col;
    let i = to[n];
    if (i === undefined) i = to[n] = index(n) ?? -1;
    if (keep && i > last && hasContent(cell)) fail(`that would push ${a} off the sheet`);
    if (i < 0 || i > last) { lost?.add(a); continue; }
    let b = a;
    if (i !== n) { let name = names.get(i); if (name === undefined) names.set(i, (name = rows ? String(i + 1) : colName(i))); b = rows ? a.slice(0, k) + name : name + a.slice(k); }
    if (cell.f) { cells[b] = { ...cell, f: formula(cell.f) }; known.formulas.add(b); } else cells[b] = cell;
    const c = rows ? col : i;
    if (c > known.wide) known.wide = c;
  }
  S.cells = cells;
  KNOWN.set(cells, known);
}

// A total written with plus signs loses the lines taken out, as a SUM does, where =B2+B3+B4 would read =B2+#REF!+B3: one
// of three cells or more next to each other (widenPlus counts a line put in there), or any when what goes is empty (an
// Undo of lines put in, by somebody whose page may not know that they were counted). was: its text, now: that shifted.
const PLUS_SUM = /^=\s*[a-z]+\d+(\s*\+\s*[a-z]+\d+)+\s*$/i, plusCells = (f) => f.slice(1).toUpperCase().split("+").map((x) => parseAddr(x.trim()));
// Whether a formula at p is such a total of cells in its own column ("c") or row ("r").
const plusLine = (f, p) => { const l = PLUS_SUM.test(f) ? plusCells(f) : [null]; return ["c", "r"].find((o) => l.every((q) => q?.[o] === p[o])); };
function plusWithout(was, now, empty, R) {
  if (R.plain || now === was || !now.includes("#REF!") || !PLUS_SUM.test(was)) return now;
  const l = plusCells(was), run = (k, o) => l.length > 2 && l.every((q) => q && l[0] && q[o] === l[0][o]) && l.map((q) => q[k]).sort((a, b) => a - b).every((x, i, all) => x === all[0] + i), stay = now.slice(1).split("+").filter((x) => x.trim() !== "#REF!");
  return stay.length && (empty || run("r", "c") || run("c", "r")) ? `=${stay.join("+")}` : now;
}

// Rows or columns put in, taken out or (to) moved, and all that names them.
// id: a shift that takes lines out has one, which its undo has too: what was on those lines elsewhere (a comment) finds
// its way back by it.
function shiftSheet(model, sid, axis, at, count, R, { to = null, back = false, id = null, empty = false } = {}) {
  const S = model.sheets[sid];
  if (to != null) canMove(S, axis, at, count, to, back);
  R.slides(sid);
  if (to == null && count < 0 && typeof id !== "string") id = rid("d");
  const mine = to == null && typeof id === "string" ? { id: id.slice(0, 40) } : {};
  R.shifted({ sheet: sid, axis, at, count, ...(to != null ? { to } : {}), ...mine });
  const name = model.book.sheets.find((s) => s.id === sid).name;
  const held = count < 0 ? rangeTexts(model, sid, axis, at, at - count) : [];
  moveCells(S, sid, axis, (i) => shiftIndex(i, at, count, to), (f) => plusWithout(f, shiftFormula(f, { sheet: name, axis, at, count, to, here: name }), empty, R), count > 0 && to == null, R);
  // sizes and hidden rows or columns
  const key = axis === "rows" ? "rows" : "cols";
  const sizes = {};
  for (const [k, v] of Object.entries(S[key] || {})) {
    const i = axis === "rows" ? Number(k) - 1 : colIndex(k);
    const j = shiftIndex(i, at, count, to);
    if (j == null || j < 0) continue;
    sizes[axis === "rows" ? String(j + 1) : colName(j)] = v;
  }
  S[key] = sizes;
  shiftRest(model, sid, axis, at, count, to, R);
  // formulas on other sheets that name this one
  for (const s of model.book.sheets) {
    if (s.id === sid || !model.sheets[s.id]) continue;
    for (const a of [...knownOf(model.sheets[s.id].cells).formulas]) {
      const cell = model.sheets[s.id].cells[a];
      if (!cell?.f || !cell.f.toLowerCase().includes(name.toLowerCase().replace(/'/g, "''"))) continue;
      const f = shiftFormula(cell.f, { sheet: name, axis, at, count, to, here: s.name });
      if (f !== cell.f) setCell(model, s.id, a, { ...cell, f }, R);
    }
  }
  const kept = [];
  for (const h of held) {
    if (h.kind === "cells" && h.sheet === sid && (h.k = cellAfter(h.k, axis, at, count)) == null) continue;
    const now = h.kind === "cells" ? model.sheets[h.sheet].cells[h.k]?.f : h.kind === "names" ? model.book.names[h.k] : h.kind === "charts" ? model.sheets[h.sheet].charts.find((x) => x.id === h.k)?.range : shiftRangeText(h.was, axis, at, count);
    if (now != null && now !== h.was) kept.push({ ...h, now });
  }
  R.undoWith(to != null ? { op: "undo.move", sheet: sid, axis, ...moveBack(at, count, to) } : { op: "undo.shift", sheet: sid, axis, at, count: -count, ...mine, ...(kept.length ? { held: kept } : {}) });
}

// What else names rows or columns of the sheet, after one shift: frozen panes, merges, formats by rule, tables, views,
// sources, groups, charts (their place, and what they plot on any sheet) and named ranges.
function shiftRest(model, sid, axis, at, count, to, R) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid).name;
  const fk = axis === "rows" ? "rows" : "cols";
  if (S.frozen) S.frozen[fk] = shiftFrozen(S.frozen[fk] || 0, at, count, to);
  S.merges = S.merges.map((m) => shiftRangeText(m, axis, at, count, to)).filter((m) => m && parseRange(m) && (parseRange(m).r1 !== parseRange(m).r2 || parseRange(m).c1 !== parseRange(m).c2));
  S.cf = (S.cf || []).map((f) => shiftRule(f, name, axis, at, count, to));
  if (to != null) {
    S.protectedRanges = [...new Set((S.protectedRanges || []).flatMap((m) => movedPieces(m, axis, at, count, to)))];
    const own = (S.cf || []).slice();
    S.cf = own.slice().flatMap((f) => movedPieces(f.range, axis, at, count, to).map((range, i) => { const x = { ...f, range, id: i ? freeId(own, `${f.id}-${i + 1}`) : f.id }; if (i) own.push(x); return x; }));
  } else {
    S.protectedRanges = (S.protectedRanges || []).map((m) => shiftRangeText(m, axis, at, count)).filter(Boolean);
    S.cf = (S.cf || []).map((f) => ({ ...f, range: shiftRangeText(f.range, axis, at, count) })).filter((f) => f.range);
  }
  // what others see of the tables, and what only this page shows (mine), by their columns
  if (S.views) S.views = S.views.map((v) => shiftView(v, { axis, at, count, to }));
  if (S.mine) S.mine = shiftView(S.mine, { axis, at, count, to });
  S.tables = (S.tables || []).map((t) => shiftTable(t, axis, at, count, to)).filter(Boolean);
  if (S.sources) S.sources = S.sources.map((x) => shiftSource(x, { axis, at, count, to })).filter(Boolean);
  if (S.groups) S.groups = S.groups.map((g) => ({ ...g, range: axisOf(g.range) === axis ? shiftRangeText(g.range, axis, at, count, to) : g.range })).filter((g) => g.range);
  S.charts = (S.charts || []).map((ch) => {
    const out = { ...ch };
    const p = parseAddr(ch.at || "A1");
    if (p) { const r = axis === "rows" ? shiftIndex(p.r, at, count, to) ?? at : p.r; const c = axis === "cols" ? shiftIndex(p.c, at, count, to) ?? at : p.c; out.at = addr(Math.min(MAX_ROWS - 1, Math.max(0, r)), Math.min(MAX_COLS - 1, Math.max(0, c))); }
    return out;
  });
  // the cells each chart plots, on any sheet: a chart with none left says so ("#REF!") and stays
  eachChart(model, R, (ch, s) => shiftChart(ch, (x) => (x ?? s.name).toLowerCase() === name.toLowerCase(), axis, at, count, (t) => shiftRangeText(t, axis, at, count, to), to));
  // what the rules of the other sheets read here
  eachRule(model, R, (f, s) => (s.id === sid ? f : inRule(f, (t) => shiftFormula(t, { sheet: name, axis, at, count, to, here: s.name }))));
  // the cells that print, and the rows and columns on every page
  const tab = model.book.sheets.find((s) => s.id === sid), pr = tab.print && { ...tab.print };
  if (pr) for (const k of ["area", "rows", "cols", "pages", "across"]) if (pr[k]) { const x = pr[k].split(",").map((t) => shiftRangeText(t, axis, at, count, to)).filter(Boolean).join(); if (x) pr[k] = x; else delete pr[k]; }
  if (pr && JSON.stringify(pr) !== JSON.stringify(tab.print)) { R.book(); if (Object.keys(pr).length) tab.print = pr; else delete tab.print; }
  // named ranges
  const names = {};
  for (const [n, ref] of Object.entries(model.book.names || {})) { const r = shiftName(ref, model, name, (t) => shiftRangeText(t, axis, at, count, to), (f) => shiftFormula(f, { sheet: name, axis, at, count, to, here: "" })); if (r) names[n] = r; }
  if (JSON.stringify(names) !== JSON.stringify(model.book.names || {})) { R.book(); const gone = Object.keys(model.book.names).filter((n) => !Object.hasOwn(names, n)); model.book.names = names; leaveNames(model, gone, R); }
}
// Names that are gone: the ranges that ended in one say so (viewer/sheet-formula.js bracketNames).
function leaveNames(model, gone, R) {
  if (!gone.some((n) => n.length < 4)) return;
  inBook({ names: Object.fromEntries(gone.map((n) => [n, null])) }, () => {
    for (const s of model.book.sheets) for (const a of [...knownOf(model.sheets[s.id]?.cells || {}).formulas]) {
      const cell = model.sheets[s.id].cells[a], f = cell?.f?.includes(":") ? bracketNames(cell.f) : null;
      if (f && f !== cell.f) setCell(model, s.id, a, { ...cell, f }, R);
    }
  });
}

// A run of shifts of one kind on one sheet, taken out bottom first or put in top first (the ops a Remove duplicates makes
// and their undo), in one pass over the cells instead of one per block. The same as one at a time, but its undo holds
// no ranges as they were (undoOf's diff gives them back) and the batch is one step. steps: [{at, count, id?}].
export function runOf(ops, i) {
  const a = ops[i], shift = a?.op === "undo.shift" && a.axis === "rows" && Number.isInteger(a.at) && Number.isInteger(a.count) && a.count && !a.held;
  if (!a || !(a.op === "rows.delete" || shift)) return 0;
  const put = shift && a.count > 0, at0 = shift ? a.at : rowOfSafe(a.at);
  if (at0 == null) return 0;
  let j = i + 1, edge = put ? at0 + a.count : at0;      // put in: the next one at or below edge; taken out: ending at or above it
  for (; j < ops.length; j++) {
    const b = ops[j];
    if (b?.op !== a.op || b.sheet !== a.sheet) break;
    if (shift) {
      if (b.axis !== "rows" || !Number.isInteger(b.at) || !Number.isInteger(b.count) || b.held || (b.count > 0) !== put || !b.count) break;
      if (put ? b.at < edge : b.at - b.count > edge) break;
      edge = put ? b.at + b.count : b.at;
    } else { const at = rowOfSafe(b.at), n = Number(b.count ?? 1); if (at == null || !Number.isInteger(n) || n < 1 || at + n > edge) break; edge = at; }
  }
  return j - i;
}
const rowOfSafe = (at) => { try { return rowOf(at); } catch { return null; } };
function runAt(model, ops, i, n, R) {
  const list = ops.slice(i, i + n), shift = list[0].op === "undo.shift", sid = sheetOf(model, list[0].sheet).id;
  if (shift && list.some((o) => o.at < 0 || Math.abs(o.count) > 100000)) fail("undo.shift has axis, at and count");
  const steps = list.map((o) => (shift ? { at: o.at, count: o.count, id: o.id } : { at: rowOf(o.at), count: -posInt(o.count), id: o.id }));
  if (shift && steps[0].count < 0) {
    const out = new Set(steps.flatMap((st) => Array.from({ length: -st.count }, (_, x) => st.at + x)));
    for (const [a, cell] of Object.entries(model.sheets[sid].cells)) if (holds(cell) && out.has(parseAddr(a).r)) fail("there is something in the added rows now");
  }
  shiftRun(model, sid, "rows", steps, R, shift);
}
function shiftRun(model, sid, axis, steps, R, empty = false) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid).name;
  const put = steps[0].count > 0, marks = [];
  for (const st of steps) for (let x = 0; x < Math.abs(st.count); x++) marks.push(st.at + x);
  marks.sort((a, b) => a - b);
  const index = runIndex(marks, put);
  R.slides(sid);
  for (const st of steps) { if (!put && typeof st.id !== "string") st.id = rid("d"); R.shifted({ sheet: sid, axis, at: st.at, count: st.count, ...(typeof st.id === "string" ? { id: st.id.slice(0, 40) } : {}) }); }
  moveCells(S, sid, axis, index, (f) => plusWithout(f, shiftFormulaRun(f, { sheet: name, axis, here: name, marks, put, index }), empty, R), put, R);
  const key = axis === "rows" ? "rows" : "cols", sizes = {};
  for (const [x, v] of Object.entries(S[key] || {})) { const i = index(axis === "rows" ? Number(x) - 1 : colIndex(x)); if (i != null && i >= 0) sizes[axis === "rows" ? String(i + 1) : colName(i)] = v; }
  S[key] = sizes;
  for (const st of steps) shiftRest(model, sid, axis, st.at, st.count, null, R);
  for (const s of model.book.sheets) {
    if (s.id === sid || !model.sheets[s.id]) continue;
    for (const a of [...knownOf(model.sheets[s.id].cells).formulas]) {
      const cell = model.sheets[s.id].cells[a];
      if (!cell?.f || !cell.f.toLowerCase().includes(name.toLowerCase().replace(/'/g, "''"))) continue;
      const f = shiftFormulaRun(cell.f, { sheet: name, axis, here: s.name, marks, put, index });
      if (f !== cell.f) setCell(model, s.id, a, { ...cell, f }, R);
    }
  }
  for (const st of steps) R.undoWith({ op: "undo.shift", sheet: sid, axis, at: st.at, count: -st.count, ...(typeof st.id === "string" ? { id: st.id.slice(0, 40) } : {}) });
}

// ---------- what reads into deleted rows or columns
//
// A delete's undo (undo.shift) holds the formulas, charts, names, tables, formats, merges and protected cells whose range
// lost some of its rows or columns: [{sheet, kind, k, was, now}], k the cell's address, the id or the name; now is the text the
// delete left and where it was then, was the text before. The undo gives back was to each that still says now: putting
// rows in at a range's edge doesn't tell whether they were in it.

const MERGED = new Set(["merges", "protectedRanges"]), LISTED = new Set(["tables", "charts", "cf"]);
const cellAfter = (a, axis, at, count, to = null) => { const p = parseAddr(a), k = axis === "rows" ? "r" : "c", i = shiftIndex(p[k], at, count, to); return i == null ? null : addr(...(k === "r" ? [i, p.c] : [p.r, i])); };
function rangeTexts(model, sid, axis, from, to) {
  const out = [], name = sheetOf(model, sid).name.toLowerCase(), k = axis === "rows" ? "r" : "c", most = axis === "rows" ? MAX_ROWS : MAX_COLS;
  const cut = (g) => g[k + 1] < to && g[k + 2] >= from && !(g[k + 1] >= from && g[k + 2] < to) && !(g[k + 1] === 0 && g[k + 2] === most - 1);
  const put = (sheet, kind, k, was, parts) => { if (parts.some((p) => (p.sheet ?? sheetOf(model, sheet).name).toLowerCase() === name && cut(p.g))) out.push({ sheet, kind, k, was }); };
  for (const { id } of model.book.sheets) {
    const S = model.sheets[id];
    for (const a of S ? knownOf(S.cells).formulas : []) { const c = S.cells[a]; if (c?.f?.includes(":") && (id === sid || c.f.toLowerCase().includes(name.replace(/'/g, "''")))) put(id, "cells", a, c.f, refsIn(c.f).map((x) => ({ sheet: x.sheet, g: x.range }))); }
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
      const shifts = m.axis != null, to = shifts ? m.to ?? null : null, range = (t) => shiftRangeText(t, m.axis, m.at, m.count, to);      // a rename's to is a name
      if (h.kind === "cells") {
        text = m.gone ? dropSheetIn(text, name) : shifts ? shiftFormula(text, { sheet: name, axis: m.axis, at: m.at, count: m.count, to, here }) : renameSheetIn(text, name, m.to);
        if (shifts && h.sheet === m.sheet) k = cellAfter(k, m.axis, m.at, m.count, to);
        if (k == null) return { text: null, k };
      } else if (h.kind === "charts") text = (m.gone ? dropFromChart({ range: text }, name) : shifts ? shiftChart({ range: text }, (x) => same(x ?? here), m.axis, m.at, m.count, range, to) : renameInChart({ range: text }, name, m.to)).range;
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
// The move that takes a move back.
export const moveBack = (at, count, to) => (to <= at ? { at: to, count, to: at + count } : { at: to - count, count, to: at });
// How many rows (or columns) stay put after a shift. A moved one is frozen when it lands among the frozen ones.
function shiftFrozen(n, at, count, to = null) {
  if (to == null) return n > at ? Math.max(at, n + count) : n;
  const inside = Math.max(0, Math.min(n, at + count) - at);
  return to < n || (to === n && inside) ? n - inside + count : n - inside;
}
const freeId = (list, id) => { let out = id.slice(0, 36), k = 2; while (list.some((x) => x.id === out)) out = `${id.slice(0, 32)}-${k++}`; return out; };
// A move that would tear a merged cell apart, or (unless it is an undo) a table from its header, is refused.
function canMove(S, axis, at, count, to, back) {
  const [k1, k2] = axis === "rows" ? ["r1", "r2"] : ["c1", "c2"], end = at + count - 1;
  for (const m of S.merges || []) {
    const g = parseRange(m), lo = g[k1], hi = g[k2];
    const all = at <= lo && end >= hi, none = at > hi || end < lo;
    if ((!all && !none) || (to > lo && to <= hi && !all)) fail(`that would split the merged cells ${m}; unmerge them first`);
  }
  if (axis === "rows" && !back) for (const t of S.tables || []) {
    const g = parseRange(t.range);
    if (t.header !== false && at <= g.r1 && end >= g.r1 && end < g.r2) fail(`that would take the table ${t.name || t.range} from its header; move all of its rows`);
  }
}
// A named range after rows or columns of the sheet called sheetName moved; null when all of it went.
function shiftName(ref, model, sheetName, shift, formula) {
  if (ref.startsWith("=")) return formula(ref);
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
  const sn = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : model.book.sheets[0].name;
  if (sn.toLowerCase() !== sheetName.toLowerCase()) return ref;
  const text = m ? m[3] : ref, was = text.replace(/\$/g, ""), r = shift(was);
  if (r === was) return ref;
  return r && `${sheetRef(sn)}!${text.includes("$") ? absolute(r) : r}`;
}
// What names the tab called from in these tabs' formulas, links, charts and rules names the one called to. as(text): a
// formula put otherwise first.
function renameEverywhere(model, R, from, to, as = (f) => f) {
  const put = (f) => renameSheetIn(as(f), from, to);
  for (const x of model.book.sheets) for (const [a, cell] of Object.entries(model.sheets[x.id]?.cells || {})) {
    if (!cell.f && !cell.link?.startsWith("#")) continue;
    const f = cell.f && put(cell.f), link = cell.link?.startsWith("#") ? `#${renameSheetIn(`=${cell.link.slice(1)}`, from, to).slice(1)}` : cell.link;
    if (f !== cell.f || link !== cell.link) setCell(model, x.id, a, { ...cell, ...(f ? { f } : {}), ...(link ? { link } : {}) }, R);
  }
  eachChart(model, R, (ch) => renameInChart(ch, from, to));
  eachRule(model, R, (f) => inRule(f, put));
}
// A formula with the names for cells of the tab called from as those cells: a copy of that tab has them on its own.
function nameless(f, names, from) {
  let out = "", last = 0;
  for (const t of tokenize(f)) {
    const ref = t.type === "name" && names.get(t.name.toLowerCase()), own = ref && dropName(ref, from) !== ref;
    if (!own || /^=\s*LAMBDA\(/i.test(ref) || (/\b(LET|LAMBDA)\(/i.test(f) && new RegExp(`[(,]\\s*${t.name.replace(/[.\\?]/g, "\\$&")}\\s*,`, "i").test(f))) continue;
    out += f.slice(last, t.start) + (ref.startsWith("=") ? `(${ref.slice(1)})` : ref.slice(ref.lastIndexOf("!") + 1));
    last = t.end;
  }
  return out + f.slice(last);
}
function renameInName(ref, from, to) {
  if (ref.startsWith("=")) return renameSheetIn(ref, from, to);
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
  const sn = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]);
  return sn && sn.toLowerCase() === from.toLowerCase() ? `${sheetRef(to)}!${m[3]}` : ref;
}
const dropName = (ref, name) => (ref.startsWith("=") ? dropSheetIn(ref, name) : ref.toLowerCase().startsWith(`${sheetRef(name)}!`.toLowerCase()) ? null : ref);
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
// The same for the rules of its sheets, colours and checks alike: fn(rule as kept, its sheet) -> the rule as it is now.
function eachRule(model, R, fn) {
  for (const s of model.book.sheets) {
    const S = model.sheets[s.id];
    if (!S?.cf?.length) continue;
    const next = S.cf.map((f) => fn(f, s));
    if (next.every((f, i) => f === S.cf[i])) continue;
    R.meta(s.id);
    model.sheets[s.id].cf = next;
  }
}
// A rule with each of its formulas as fn(text) has it.
function inRule(f, fn) {
  if (!ruleFormula(f.rule)) return f;
  const out = {};
  for (const k of BOUNDS) if (isFormula(f.rule[k])) { const t = fn(f.rule[k]); if (t !== f.rule[k]) out[k] = t; }
  return Object.keys(out).length ? { ...f, rule: { ...f.rule, ...out } } : f;
}
// The dropdowns of these cells are their own from now on, or gone: the lists that stood over them end there.
// labels: the options they get instead, which a list that has its own takes over, still refusing what it did.
function leaveLists(model, sid, g, R, labels = null) {
  const S = model.sheets[sid], meets = (f) => { const x = f.rule?.kind === "list" && parseRange(f.range); return x && x.r1 <= g.r2 && x.r2 >= g.r1 && x.c1 <= g.c2 && x.c2 >= g.c1 ? x : null; };
  const same = (f) => labels && JSON.stringify(f.rule.options) === JSON.stringify(labels);
  if (!(S.cf || []).some((f) => meets(f) && !same(f))) return;
  R.meta(sid);
  const all = S.cf.slice();
  model.sheets[sid].cf = S.cf.flatMap((f) => {
    const x = meets(f);
    if (!x || same(f)) return [f];
    const parts = rangesWithout([x], g).map((p) => ({ ...f, range: rangeText(p) }));
    if (labels && f.rule.options) parts.push({ ...f, range: rangeText({ r1: Math.max(x.r1, g.r1), c1: Math.max(x.c1, g.c1), r2: Math.min(x.r2, g.r2), c2: Math.min(x.c2, g.c2) }), rule: { ...f.rule, options: labels } });
    return parts.map((p, i) => { const n = i ? { ...p, id: freeId(all, `${f.id}-${i + 1}`) } : p; if (i) all.push(n); return n; });
  });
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
  if (op.hidden !== undefined) { if (op.hidden) ch.hidden = true; else delete ch.hidden; }
  // whole: over all of a pivot table, so it goes with it; false: over a part of one, as picked (viewer/sheet-chart.js wholeOf)
  if (op.whole !== undefined) { if (op.whole === false || /^[rR]c?$/.test(op.whole)) ch.whole = op.whole; else delete ch.whole; }
  for (const k of ["head", "labels"]) if (op[k] !== undefined) { if (typeof op[k] === "boolean") ch[k] = op[k]; else delete ch[k]; }
  if (op.byRows === null) delete ch.byRows; else if (op.byRows !== undefined) ch.byRows = !!op.byRows;
  // group: thousands of rows drawn as their sums, one per label ("label": a region) or per month ("month")
  if (op.group !== undefined) { if (op.group === "label" || op.group === "month") ch.group = op.group; else if (op.group === null || op.group === false) delete ch.group; else fail('group is "label", "month" or null'); }
  // top: the largest ones only (10), or the smallest (-10)
  if (op.top !== undefined) { if (op.top === null || op.top === false || op.top === 0) delete ch.top; else if (Number.isInteger(op.top) && Math.abs(op.top) <= 1000) ch.top = op.top; else fail("top is a whole number: 10 for the ten largest, -10 for the ten smallest, null for all"); }
  // auto: the title follows the data ("Amount by Region"); a title someone types ends that
  if (op.auto !== undefined) { if (op.auto) ch.auto = true; else delete ch.auto; }
}

const lastColumn = (S) => { let c = 0; for (const a in S.cells) { let n = 0; for (let i = 0; i < a.length; i++) { const x = a.charCodeAt(i); if (x < 65 || x > 90) break; n = n * 26 + x - 64; } if (n - 1 > c) c = n - 1; } return c; };
function fitsSort(at, c1, c2, rows) { if (c2 >= MAX_COLS || at + rows > MAX_ROWS) fail("that range is too big to sort"); }
// Every row once: [2, 0, 1].
export const isOrder = (o) => Array.isArray(o) && o.length > 0 && !o.slice().sort((a, b) => a - b).some((x, i) => x !== i);
// The rows from at on, in the columns c1 to c2, in another order: the one at at + i is the one that was at at + order[i].
// back: an undo. A formula written since that would point off the sheet from its row's place keeps pointing where it did.
// follow: the sort took formulas elsewhere with their rows (followSorted), so its undo and redo take them along too.
function orderRows(model, sid, at, c1, c2, order, R, back = false, follow = false) {
  if (order.every((from, i) => from === i)) return;
  const S = model.sheets[sid], end = Math.min(c2, lastColumn(S));      // no cells after it
  const old = order.map((_, i) => { const row = []; for (let c = c1; c <= end; c++) row.push(S.cells[addr(at + i, c)] || null); return row; });
  let formulas = false;
  order.forEach((from, i) => {
    if (from === i) return;
    old[from].forEach((was, k) => {
      const a = addr(at + i, c1 + k), f = was?.f && moveFormula(was.f, i - from, 0), off = back && f && f.split("#REF!").length > was.f.split("#REF!").length;
      if (f) formulas = true;
      const cell = f && !off ? { ...was, f } : was, here = old[i][k];
      if (cell !== here && JSON.stringify(cell) !== JSON.stringify(here)) setCell(model, sid, a, cloneCell(cell), R);
    });
  });
  if (formulas) R.exact = false; else R.exact ??= true;      // rows of typed cells only: the undo puts back all there was
  R.undoWith({ op: "undo.sort", sheet: sid, at, c1, c2, order, ...(follow ? { follow: true } : {}) });
  R.sorted({ sheet: sid, at, count: order.length, c1, c2, order, ...(follow ? { follow: true } : {}) });
}

// follow: a formula outside the sorted rows that reads a cell of one of them (=Other!A4, or a row of its cells) goes with
// that row to where it went, as when a row is dragged, so what it shows stays. A range over several rows stays as it is.
function followSorted(model, sid, at, c1, c2, order, R) {
  const low = String(model.book.sheets.find((x) => x.id === sid)?.name).toLowerCase(), n = order.length, to = [];
  order.forEach((from, i) => { to[from] = i; });
  for (const s of model.book.sheets) for (const a in model.sheets[s.id]?.cells) {
    const cell = model.sheets[s.id].cells[a];
    if (!cell?.f) continue;
    if (s.id !== sid && !cell.f.toLowerCase().includes(low)) continue;
    const p = parseAddr(a);
    if (s.id === sid && p.r >= at && p.r < at + n && p.c >= c1 && p.c <= c2) continue;      // in the rows: moved with its own
    const f = rewriteRefs(cell.f, (t) => {
      if (t.sheetTo != null || String(t.sheet ?? s.name).toLowerCase() !== low) return undefined;
      const ps = t.parts, r = ps[0]?.r;
      if (r == null || r < at || r >= at + n || !ps.every((q) => q.r === r && q.c != null && q.c >= c1 && q.c <= c2)) return undefined;
      const nr = at + to[r - at];
      return nr === r ? undefined : refTokenText({ ...t, parts: ps.map((q) => ({ ...q, r: nr })) });
    });
    if (f !== cell.f) { setCell(model, s.id, a, { ...cell, f }, R); R.exact = false; }
  }
}

// Undo steps {undo: ops} waiting, the next one to undo last, while someone else puts in or takes out rows or columns
// (changed.shifts), gives a sheet another name ({sheet, from, to}) or deletes one ({sheet, gone: true}): their ops go to where everything is now, and what
// was in deleted rows or columns drops out. Each step is about the sheet as undoing the ones after it leaves it, so the
// move is seen from there: below rows I put in, it was higher up before they were.
// since: how many of the last steps were made after the move; those stay.
export function shiftSteps(model, steps, move, since = 0) {
  const names = namesIn(model);
  let moves = [move];
  inBook(model.book, () => steps.slice().reverse().forEach((s, i) => {
    const r = carry(i < since ? [] : moves, s.undo, names);
    if (i >= since) { s.undo = r.ops; moves = r.moves; }
  }));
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
  const { sheet, axis, at, count } = move, to = axis ? move.to ?? null : null, name = move.from ?? names.get(sheet);
  if (name == null) return { ops: [op], moves: [move] };
  const renamed = !axis, same = (x) => String(x).toLowerCase() === name.toLowerCase();
  // rows put in over a total that counts them, or columns before one: what ends right there takes them in (takeInRows)
  const grew = move.grew && axis && count > 0 && to == null;
  const range = (t) => { const r = shiftRangeText(t, axis, at, count, to); return grew && r ? takeInRows(r, name, name, at, count, true, move.grew) : r; }, index = (i) => shiftIndex(i, at, count, to), k = axis === "rows" ? "r" : "c";
  const formula = (cell, here) => {
    if (!cell?.f) return cell;
    let f = move.gone ? dropSheetIn(cell.f, name) : renamed ? renameSheetIn(cell.f, name, move.to) : shiftFormula(cell.f, { sheet: name, axis, at, count, to, here });
    if (grew) f = takeInRows(f, name, here, at, count, false, move.grew);
    return f === cell.f ? cell : { ...cell, f };
  };
  const chart = (ch, here) => (move.gone ? dropFromChart(ch, name) : renamed ? renameInChart(ch, name, move.to) : shiftChart(ch, (x) => same(x ?? here), axis, at, count, range, to));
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
      if (part.frozen?.[axis] != null) out.frozen = { ...part.frozen, [axis]: shiftFrozen(part.frozen[axis], at, count, to) };
      if (part.merges) out.merges = rekey(part.merges, merge);
      if (part.protectedRanges) out.protectedRanges = rekey(part.protectedRanges, range);
      if (part.tables) out.tables = each(part.tables, (t) => { const n = shiftTable(t, axis, at, count, to); return grew && n ? { ...n, range: takeInRows(n.range, name, name, at, count, true, move.grew) } : n; });
      if (part.views) out.views = each(part.views, (v) => shiftView(v, move));
      if (part.sources) out.sources = each(part.sources, (x) => shiftSource(x, move));
      if (part.groups) out.groups = each(part.groups, (g) => { const r = axisOf(g.range) === axis ? range(g.range) : g.range; return r ? { ...g, range: r } : null; });
      if (part.cf) out.cf = each(part.cf, (x) => { const r = range(x.range); return r ? { ...x, range: r } : null; });
      if (out.charts) out.charts = each(out.charts, (ch) => { const p = parseAddr(ch.at || "A1"); p[k] = index(p[k]) ?? at; return { ...ch, at: addr(p.r, p.c) }; });
      return out;
    };
    const spots = own && op.at ? { at: { ...op.at, ...(op.at.merges ? { merges: rekey(op.at.merges, merge) } : {}), ...(op.at.protectedRanges ? { protectedRanges: rekey(op.at.protectedRanges, range) } : {}) } } : {};
    return { ops: [{ ...op, was: side(op.was), now: side(op.now), ...spots }], moves: [move] };
  }
  if (op.op === "undo.book" && (op.was.names || op.now.names)) {
    const moved = (list) => list && each(list, (ref) => (move.gone ? dropName(ref, name) : renamed ? renameInName(ref, name, move.to) : shiftName(ref, { book: { sheets: [{ name: names.values().next().value }] } }, name, range, (f) => formula({ f }, "").f)));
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
  if (op.op === "undo.shift" || op.op === "undo.move") {
    const here = op.sheet === sheet && op.axis === axis;
    const r = !here ? { ops: [op], moves: [op.sheet === sheet ? grewPast(move, op) : move] } : to == null && op.op === "undo.shift" ? carryShift(move, op) : carryRuns(move, op);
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
    return { ops: [to(q + c, q - last), to(p, p - q)].map(({ id, ...o }) => o), moves: [then(p, c)] };      // put in among mine: those stay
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
  const { axis, at, count, to } = move, n = op.order.length, i = at - op.at;
  if (to != null) {
    if (axis === "cols") return { ops: movedPieces(rangeText({ r1: 0, r2: 1, c1: op.c1, c2: op.c2 }), axis, at, count, to).map((x) => { const g = parseRange(x); return { ...op, c1: g.c1, c2: g.c2 }; }), moves: [move] };
    // its rows may lie apart now: the ones in between stay where they are
    const rows = op.order.map((_, k) => shiftIndex(op.at + k, at, count, to)), lo = rows.reduce((a, b) => Math.min(a, b)), hi = rows.reduce((a, b) => Math.max(a, b));
    const order = Array.from({ length: hi - lo + 1 }, (_, k) => k);
    op.order.forEach((from, k) => { order[rows[k] - lo] = rows[from] - lo; });
    return { ops: [{ ...op, at: lo, order }], moves: [move] };
  }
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
const upTo = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// Columns that grew over some rows, once these rows are put in, taken out or moved.
export const grewPast = (m, { axis, at, count, to = null }) => (Array.isArray(m.grew) && axis === "rows" ? { ...m, grew: [shiftIndex(m.grew[0], at, count, to) ?? at, shiftIndex(m.grew[1], at, count, to) ?? at - 1] } : m);

// ---------- a move against the rows (or columns) an undo puts back, takes out or moves back
//
// The sheet's rows as runs of the ones there were before either: {k: "o" a row that was there, "m" one the move put in,
// "x" one the undo puts in; at, n}. m then o' comes to the same rows as o then m'.

const EVERY = 2 ** 40;
function cutAt(seq, i) { let p = 0; for (let j = 0; j < seq.length; j++) { if (p === i) return j; const r = seq[j]; if (p + r.n > i) { seq.splice(j, 1, { ...r, n: i - p }, { ...r, at: r.at + i - p, n: p + r.n - i }); return j + 1; } p += r.n; } return seq.length; }
function shiftRuns(seq, { at, count, to = null }, k) {
  const out = seq.map((r) => ({ ...r }));
  if (to == null && count > 0) { out.splice(cutAt(out, at), 0, { k, at: 0, n: count }); return out; }
  const a = cutAt(out, at), b = cutAt(out, at + Math.abs(count)), got = out.splice(a, b - a);
  if (to != null) out.splice(cutAt(out, to <= at ? to : to - count), 0, ...got);
  return out;
}
// seq without the rows named in the runs of ids; and those rows, in seq's order
function without(seq, ids) {
  const left = [], got = [];
  for (const r of seq) {
    let parts = [r];
    for (const x of ids) if (x.k === r.k) parts = parts.flatMap((p) => {
      if (p.got) return [p];
      const a = Math.max(p.at, x.at), b = Math.min(p.at + p.n, x.at + x.n);
      return a >= b ? [p] : [{ ...p, n: a - p.at }, { ...p, at: a, n: b - a, got: true }, { ...p, at: b, n: p.at + p.n - b }].filter((q) => q.n > 0);
    });
    for (const p of parts) { const { got: g, ...q } = p; (g ? got : left).push(q); }
  }
  return { left: joined(left), got: joined(got) };
}
function joined(seq) { const out = []; for (const r of seq) { const l = out.at(-1); if (l && l.k === r.k && l.at + l.n === r.at) l.n += r.n; else out.push({ ...r }); } return out; }
// rows put into seq behind the last of the rows before gap (one not in shy while there is one), else in front of the first after it
// rows put in right in front of the row that was at gap; null when that row is no more
function putBefore(seq, gap, rows) {
  const out = seq.map((r) => ({ ...r }));
  let p = 0;
  for (const r of out) { if (r.k === "o" && gap >= r.at && gap < r.at + r.n) { out.splice(cutAt(out, p + gap - r.at), 0, ...rows); return joined(out); } p += r.n; }
  return null;
}
function putBehind(seq, gap, rows, shy = []) {
  const find = (list) => { let best = null; for (const r of list) if (r.k === "o" && r.at < gap) { const id = Math.min(r.at + r.n, gap) - 1; if (best == null || id > best) best = id; } return best; };
  let id = find(without(seq, shy).left);
  if (id == null) id = find(seq);
  const out = seq.map((r) => ({ ...r }));
  let p = 0;
  if (id != null) { for (const r of out) { if (r.k === "o" && id >= r.at && id < r.at + r.n) { p += id - r.at + 1; break; } p += r.n; } }
  else { let first = null; for (const r of out) if (r.k === "o" && r.at >= gap && (first == null || r.at < first)) first = r.at; for (const r of out) { if (r.k === "o" && r.at === first) break; p += r.n; } }
  out.splice(cutAt(out, p), 0, ...rows);
  return joined(out);
}
// The shifts that make one order of rows from another; those in own move, where that will do it.
function stepsTo(from, to, own) {
  const steps = [];
  let cur = joined(from);
  const gone = without(cur, to).left;
  for (;;) {
    let p = 0, hit = null;
    for (const r of cur) { for (const x of gone) if (x.k === r.k) { const a = Math.max(x.at, r.at), b = Math.min(x.at + x.n, r.at + r.n); if (a < b) hit = { at: p + a - r.at, count: a - b }; } p += r.n; }
    if (!hit) break;
    steps.push(hit);
    cur = joined(shiftRuns(cur, hit));
  }
  const fresh = without(to, from).left, kept = without(to, fresh).left;
  const place = (r) => { let p = 0; for (const x of cur) { if (x.k === r.k && r.at >= x.at && r.at < x.at + x.n) return { p: p + r.at - x.at, n: Math.min(r.n, x.at + x.n - r.at) }; p += x.n; } return null; };
  const settle = (only) => {
    for (let guard = 0; guard < 10000; guard++) {
      let step = null, behind = 0;
      // each row stands behind the one before it in the new order
      for (const r of kept) {
        for (let d = 0; d < r.n && !step;) {
          const x = place({ ...r, at: r.at + d, n: r.n - d });
          const mine = only ? without([{ ...r, at: r.at + d, n: x.n }], only).got[0] : { at: r.at + d, n: x.n };
          if (x.p !== behind && mine && mine.at === r.at + d) step = { at: x.p, count: Math.min(x.n, mine.n), to: behind };
          behind = x.p + x.n;
          d += x.n;
        }
        if (step) break;
      }
      if (!step || (step.to >= step.at && step.to <= step.at + step.count)) return;
      steps.push(step);
      cur = joined(shiftRuns(cur, step));
    }
  };
  if (own) settle(own);
  settle(null);
  let p = 0;
  for (const r of to) {
    if (without([r], fresh).got.length) steps.push({ at: p, count: r.n });
    p += r.n;
  }
  return steps;
}
export function carryRuns(move, op) {
  const all = [{ k: "o", at: 0, n: EVERY }], block = (s) => (s.to != null ? [{ k: "o", at: s.at, n: s.count }] : []);
  const s1 = joined(shiftRuns(all, move, "m")), s2 = joined(shiftRuns(all, op, "x"));
  let s3;
  if (move.to != null) {
    // what the undo puts in among the moved rows goes along with them
    const { got } = without(s2, block(move));
    const first = s2.findIndex((r) => without([r], got).got.length), last = s2.findLastIndex((r) => without([r], got).got.length);
    const along = first >= 0 && s2.slice(first + 1, last).every((r) => r.k === "x" || without([r], got).got.length) ? s2.slice(first, last + 1).filter((r) => r.k === "x") : [];
    const parts = without(s2, [...got, ...along]);
    s3 = parts.got.length ? putBehind(parts.left, move.to, parts.got, block(op)) : s2;
  } else if (move.count > 0) {
    const inBlock = op.to != null && move.at > op.at && move.at < op.at + op.count;
    // an Undo that puts rows back right where others put rows in meanwhile puts them back in front of those, next to the
    // rows they were next to (the others' went in after them, or with them away, where they leave room for them again)
    const back = op.op === "undo.move" && op.to === move.at && !inBlock && putBefore(s2, move.at, [{ k: "m", at: 0, n: move.count }]);
    s3 = back || putBehind(s2, move.at, [{ k: "m", at: 0, n: move.count }], inBlock ? [] : block(op));
  } else s3 = without(s2, [{ k: "o", at: move.at, n: -move.count }]).left;
  s3 = joined(s3);
  return {
    ops: stepsTo(s1, s3, block(op)).map((s) => ({ op: s.to != null ? "undo.move" : "undo.shift", sheet: op.sheet, axis: op.axis, ...s, ...(op.id && s.to == null && s.count === op.count ? { id: op.id } : {}) })),
    moves: stepsTo(s2, s3, block(move)).map((s) => ({ ...move, to: undefined, ...s })).map(({ to, ...m }) => (to === undefined ? m : { ...m, to })),
  };
}

// ---------- series for the fill handle

function caseLike(sample, word) {
  if (sample === sample.toUpperCase()) return word.toUpperCase();
  if (sample[0] === sample[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}
// the days or months, in the workbook's language or in English, that all of these are
function cycleOf(src, locale) {
  const words = src.map((c) => (c && !c.f && typeof c.v === "string" ? c.v.trim().toLowerCase() : null));
  const list = words.length && !words.includes(null) ? dayAndMonthNames(locale).find((l) => words.every((w) => l.includes(w))) : null;
  return list && { list, at: words.map((w) => list.indexOf(w)) };
}

// Days that are the same one of their months, or the last one, as far apart in months each time -> the day k steps on:
// after 1 January and 1 February comes 1 March, not the 4th, which is 31 days on.
function byMonths(days) {
  if (days.length < 2 || !days.every(Number.isInteger)) return null;
  const at = days.map(fromSerial), nth = at.map((t) => t.y * 12 + t.m), step = nth[1] - nth[0];
  if (!step || nth.some((m, i) => i && m - nth[i - 1] !== step)) return null;
  const last = days[days.length - 1], same = at.every((t) => t.d === at[0].d), ends = days.every((v) => fromSerial(v + 1).d === 1);
  return same ? (k) => addMonths(last, step * k) : ends ? (k) => addMonths(last + 1, step * k) - 1 : null;
}
// The values that continue src (raw cells in fill order) for n more cells. Each output: a cell, with its offset from
// the source cell it came from (for moving formulas).
export function seriesFrom(src, n, locale = "en-US") {
  const k = src.length;
  const vals = src.map((c) => c?.v);
  const out = [];
  const allNum = k >= 1 && src.every((c) => c && !c.f && typeof c.v === "number");
  const dates = allNum && src.every((c) => c.fmt && isDateFormat(c.fmt));
  if (allNum && (k >= 2 || dates)) {
    const step = k === 1 ? 1 : (vals[k - 1] - vals[0]) / (k - 1), on = (dates && byMonths(vals)) || ((i) => Number((vals[k - 1] + step * i).toPrecision(15)));
    for (let i = 0; i < n; i++) out.push({ cell: { ...src[(k + i) % k], v: on(i + 1) }, from: (k + i) % k });
    return out;
  }
  const names = cycleOf(src, locale);
  if (names) {
    const { list, at } = names, step = k >= 2 ? (at[k - 1] - at[k - 2] + list.length) % list.length || 1 : 1;
    for (let i = 0; i < n; i++) out.push({ cell: { ...src[(k + i) % k], v: caseLike(src[k - 1].v, list[(at[k - 1] + step * (i + 1)) % list.length]) }, from: (k + i) % k });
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
    // file: a file's rows brought in: as the file has them, nothing taken from the cells around them (a 7 under 12%, 5% and
    // 3% is 7, not 700%; a cell the file leaves empty stays so)
    const S = model.sheets[s.id], rows = rowList(op.rows, "rows"), file = op.file === true, held = optionTexts(S);
    if (rows && rows.length !== op.values.length) fail("rows names one row for each row of values");
    // (cells of this write whose words say their own format: 12%. One under them that says none is as it stands: a pasted
    // 7 under 12%, 5% and 3% is 7, not 700%)
    const said = new Set();
    // (a cell given only a look, or nothing at all, is not written under the data)
    const puts = (v) => v != null && v !== "" && (typeof v !== "object" || v.v != null || v.f != null);
    const cells = !file && op.values.length <= 5000 ? op.values.flatMap((row, i) => row.map((v, j) => (puts(v) ? [rows ? rows[i] : p.r + i, p.c + j] : null)).filter(Boolean)) : null;
    const under = cells && underData(S, cells, pastEmptied(model, s.id, cells, op.grow != null));
    const before = op.values.length <= 5000 && !op.raw && !file ? rowsBefore(S, op.values.flatMap((row, i) => (row.some(puts) ? [rows ? rows[i] : p.r + i] : []))) : new Map();
    op.values.forEach((row, i) => row.forEach((val, j) => {
      const r = rows ? rows[i] : p.r + i, c = p.c + j;
      if (r >= MAX_ROWS || c >= MAX_COLS) fail("the values run off the sheet");
      const a = addr(r, c);
      if (val === undefined) return;
      let nc = cellFromValue(S.cells[a], val, { raw: !!op.raw, locale: model.book.locale, held: held(r, c) });
      const words = typeof val === "string";
      if (words && !S.cells[a] && nc?.fmt) said.add(`${i} ${j}`);
      if (nc?.f?.includes("[") && nc.f !== S.cells[a]?.f) nc = { ...nc, f: tableNames(model, s, r, c, nc.f) };
      if (!op.raw && !S.cells[a] && nc && (nc.v != null || nc.f)) nc = withLook(nc, colLook(S, c));
      if (!op.raw && !file && !(words && said.has(`${i - 1} ${j}`)) && !S.cells[a] && typeof nc?.v === "number" && !nc.fmt && !nc.f) { const fmt = formatAbove(S, r, c); if (fmt) nc = { ...nc, fmt }; }
      if (nc !== S.cells[a]) setCell(model, s.id, a, nc, R);
    }));
    const filled = [...fillWritten(model, s.id, before, R), ...fillAcross(model, s.id, before.size && cells || [], before, R)];
    const more = growOrSay(model, s.id, op, under, new Set(op.values.flatMap((row, i) => (row.some(puts) ? [rows ? rows[i] : p.r + i] : []))), R);
    if (filled.length) more.filled = [...filled, ...(more.filled || [])];
    return { sheet: s.id, range: rangeText({ r1: p.r, c1: p.c, r2: p.r + op.values.length - 1, c2: p.c + Math.max(1, widthOf(op.values)) - 1 }), ...more };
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
    if (what === "all") leaveLists(model, s.id, g, R);
    const S = model.sheets[s.id];
    forUsed(S, g, (r, c, a) => {
      const old = S.cells[a];
      if (!old) return;
      let nc;
      if (what === "all") nc = null;
      // a link goes with the words it is on, a note stays with the cell
      else if (what === "contents") { nc = { ...old }; delete nc.v; delete nc.f; delete nc.link; if (nc.type === "checkbox") nc.v = false; }
      else { nc = {}; for (const k of ["v", "f", "note", "link"]) if (old[k] != null) nc[k] = old[k]; }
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
    for (const [k, v] of Object.entries(op.style || {})) { const key = STYLE_WORDS[k] || k; if (!STYLE_KEYS.includes(key)) fail(`cells.format has no style ${k}: bold, italic, underline, strike, color, fill, size, align, valign, wrap, indent or rotate`); style[key] = v; }
    for (const k of [...Object.keys(STYLE_WORDS), ...STYLE_KEYS]) if (op[k] !== undefined) style[STYLE_WORDS[k] || k] ??= op[k];
    if (op.fmt !== undefined && op.fmt !== null && typeof op.fmt !== "string") fail("fmt is a number format like 0.00 or yyyy-mm-dd, or null");
    fmtWord(op.fmt);
    stylesIn(style);
    // meant, though said otherwise; a word that would do nothing is refused
    if (style.wrap === true) style.wrap = "wrap";
    if (style.al === "middle") style.al = "center";
    if (style.va === "center") style.va = "middle";
    for (const [k, word, all] of [["al", "align", ["left", "center", "right"]], ["va", "valign", ["top", "middle", "bottom"]], ["wrap", "wrap", ["wrap", "overflow", "clip", "shrink"]], ["vs", "script", ["super", "sub"]], ["uk", "uk", ["double", "acc", "acc2"]], ["jy", "jy", ["justify", "distributed", "fill"]]])
      if (style[k] && !all.includes(style[k])) fail(`${word} is ${all.slice(0, -1).join(", ")} or ${all.at(-1)}, not ${JSON.stringify(style[k])}`);
    if (style.ac) style.al ??= "center";
    // what goes with a look goes when that look is given anew
    for (const [k, l] of [["al", ["jy", "ac"]], ["fill", ["pat"]], ["u", ["uk"]], ["wrap", ["jy"]]]) if (k in style) for (const x of l) if (!(x in style)) style[x] = null;
    const each1 = Object.keys(style).filter((k) => ["b", "i", "u", "st", "color", "size", "font", "vs"].includes(k));
    if (style.in != null && style.in !== false && !(Number.isInteger(style.in) && style.in >= 0 && style.in <= MAX_INDENT)) fail(`indent is 0 to ${MAX_INDENT} steps, not ${JSON.stringify(style.in)}`);
    if (style.ro != null && style.ro !== false && !isTurn(style.ro)) fail(`rotate is -90 to 90 degrees (90 reads upwards), not ${JSON.stringify(style.ro)}`);
    for (const k of ["in", "ro"]) if (style[k] === 0) style[k] = null;
    if (op.note != null && typeof op.note !== "string") fail("note is text, or null");
    const note = op.note ? op.note.trim().slice(0, MAX_NOTE) : null, link = op.link ? fitLink(op.link, fail) : null;
    const each = (r, c, a) => {
      const old = S.cells[a];
      const nc = { ...(old || {}) };
      if (op.link !== undefined) { if (link) nc.link = link; else delete nc.link; }
      if (op.fmt !== undefined) { if (op.fmt === null || op.fmt === "General") delete nc.fmt; else nc.fmt = op.fmt; }
      if (Object.keys(style).length) {
        const st = { ...(nc.s || {}) };
        for (const [k, v] of Object.entries(style)) { if (v === null || v === false || v === "") delete st[k]; else st[k] = v; }
        if (Object.keys(st).length) nc.s = st; else delete nc.s;
        if (nc.rt && each1.length && runsOf(nc)) { const rt = runsWithout(nc.rt, each1); if (rt) nc.rt = rt; else delete nc.rt; }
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
    // its options given, or another type: a list from cells that stood over them ends there
    if (op.options !== undefined || (op.type !== undefined && op.type !== "dropdown")) leaveLists(model, s.id, g, R, Array.isArray(op.options) && (op.type ?? "dropdown") === "dropdown" ? fitOptions(op.options, fail).map((o) => o.label) : null);
    // A whole column or row formats the cells there are; a whole column keeps it as its look too, which a cell written
    // there later takes, however far down (colLook)
    if (op.type !== undefined || (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 200000) forRange(g, each);
    else forUsed(S, g, each);
    // a note stands on one cell, the range's first; taken off, it goes from each
    const annotate = (a, text) => { const nc = { ...(S.cells[a] || {}) }; if (text) nc.note = text; else delete nc.note; setCell(model, s.id, a, nc, R); };
    if (note) annotate(addr(g.r1, g.c1), note);
    else if (op.note !== undefined) forUsed(S, g, (r, c, a) => { if (S.cells[a]?.note) annotate(a, null); });
    if (g.r1 === 0 && g.r2 >= MAX_ROWS - 1 && (op.fmt !== undefined || Object.keys(style).length)) {
      R.meta(s.id);
      S.cols ||= {};
      for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 199); c++) {
        const k = colName(c), col = { ...(S.cols[k] || {}) }, lk = { ...(col.look || {}) };
        if (op.fmt !== undefined) { if (op.fmt === null || op.fmt === "General") delete lk.fmt; else lk.fmt = op.fmt; }
        if (Object.keys(style).length) {
          const st = { ...(lk.s || {}) };
          for (const [x, v] of Object.entries(style)) { if (v === null || v === false || v === "") delete st[x]; else st[x] = v; }
          if (Object.keys(st).length) lk.s = st; else delete lk.s;
        }
        if (Object.keys(lk).length) col.look = lk; else delete col.look;
        if (Object.keys(col).length) S.cols[k] = col; else delete S.cols[k];
      }
    }
  },

  "cells.borders"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    const S = model.sheets[s.id];
    const kind = op.kind || "all";
    if (!["all", "outer", "inner", "top", "bottom", "left", "right", "none", "horizontal", "vertical"].includes(kind)) fail("kind is all, outer, inner, top, bottom, left, right, horizontal, vertical or none");
    if (op.color != null && typeof op.color !== "string") fail("color is text");
    const line = `${LINE_STYLES.includes(op.style) ? op.style : "thin"} ${op.color ? colourIn(op.color, "color") : "#1f2937"}`;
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
    const fromRows = rowList(op.fromRows, "fromRows"), toRows = rowList(op.toRows, "toRows");
    const lines = vertical ? [f.c1, f.c2] : [f.r1, f.r2];
    // filled down under the data: as if typed there
    const downTo = dir === "down" ? (toRows || Array.from({ length: t.r2 - f.r2 }, (_, i) => f.r2 + 1 + i)).filter((r) => !skip.has(r)) : [];
    const under = downTo.length && downTo.length <= 5000 ? underData(S, downTo.flatMap((r) => Array.from({ length: f.c2 - f.c1 + 1 }, (_, i) => [r, f.c1 + i]))) : null;
    for (let L = lines[0]; L <= lines[1]; L++) {
      const srcPos = [], rows = [];
      if (!vertical && skip.has(L)) continue;
      if (vertical && fromRows) for (const r of fromRows) srcPos.push([r, L]);
      else if (vertical) for (let r = f.r1; r <= f.r2; r++) { if (!skip.has(r) || f.r1 === f.r2) srcPos.push([r, L]); } else for (let c = f.c1; c <= f.c2; c++) srcPos.push([L, c]);
      if (dir === "up" || dir === "left") srcPos.reverse();
      const src = srcPos.map(([r, c]) => S.cells[addr(r, c)] || null);
      if (!src.length) continue;
      if (vertical && toRows) rows.push(...toRows);
      else if (dir === "down") for (let r = f.r2 + 1; r <= t.r2; r++) { if (!skip.has(r)) rows.push(r); }
      else if (dir === "up") for (let r = f.r1 - 1; r >= t.r1; r--) { if (!skip.has(r)) rows.push(r); }
      const n = vertical ? rows.length : (t.c2 - t.c1) - (f.c2 - f.c1);
      const seq = src.some((x) => x && (x.v != null || x.f)) ? seriesFrom(src, n, model.book?.locale) : Array.from({ length: n }, (_, i) => ({ cell: src[i % src.length] ? { ...src[i % src.length] } : null, from: i % src.length }));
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
    return { sheet: s.id, range: rangeText(t), ...growOrSay(model, s.id, op, under, new Set(downTo), R) };
  },

  // The ranges over the data above these rows take them in (what cells.set with grow: false said could grow): rows
  // [[row, [columns that had something before] | null]], written: the rows written with them. A step of its own.
  "ranges.grow"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const ok = (n) => Number.isInteger(n) && n >= 0 && n < MAX_ROWS;
    if (!Array.isArray(op.rows) || op.rows.length > 5000 || !op.rows.every((x) => Array.isArray(x) && ok(x[0]) && (x[1] == null || (Array.isArray(x[1]) && x[1].every((c) => Number.isInteger(c) && c >= 0 && c < MAX_COLS))))) fail("rows is a list of [row, [columns] | null], 0-based");
    const written = Array.isArray(op.written) ? op.written.filter(ok).slice(0, 5000) : [];
    return { sheet: s.id, ...growUnder(model, s.id, new Map(op.rows.map(([r, cols]) => [r, cols ? new Set(cols) : null])), R, new Set(written)) };
  },

  "cells.copy"(model, op, R, opts) {
    const s = sheetOf(model, op.sheet);
    const from = sheetOf(model, op.fromSheet ?? op.sheet);
    const f = rangeOf(op.from, "from");
    // the rows of the block that go along: after a cut all of them, else without the ones in skip
    const skip = new Set(!op.cut && Array.isArray(op.skip) ? op.skip.map((r) => Number(r) - 1) : []);
    const rows = [];
    const fromRows = op.cut ? null : rowList(op.fromRows, "fromRows"), toRows = op.cut ? null : rowList(op.toRows, "toRows");
    if (fromRows) rows.push(...fromRows); else for (let r = f.r1; r <= f.r2; r++) if (!skip.has(r)) rows.push(r);
    if (!rows.length) return { sheet: s.id, range: null };
    const tg = typeof op.to === "string" && op.to.includes(":") ? rangeOf(op.to, "to") : (() => { const p = addrOf(op.to, "to"); return { r1: p.r, c1: p.c, r2: p.r + rows.length - 1, c2: p.c + f.c2 - f.c1 }; })();
    const H = rows.length, W = f.c2 - f.c1 + 1;
    const src = model.sheets[from.id];
    const block = [];
    if (op.cells != null) {
      // the cells as they were copied, not as the sheet has them now
      if (op.cut || op.values) fail("cells goes with a copy, not with cut or values");
      if (!Array.isArray(op.cells) || op.cells.length !== H || !op.cells.every((row) => Array.isArray(row) && row.length === W)) fail(`cells is ${H} rows of ${W} cells, as from is`);
      for (const row of op.cells) block.push(row.map((x) => {
        if (x == null) return null;
        if (typeof x !== "object" || Array.isArray(x)) fail("each of cells is a cell object or null");
        if (x.f != null && (typeof x.f !== "string" || !x.f.startsWith("="))) fail("a cell's f is a formula that starts with =");
        return clone(x);
      }));
    } else for (let r = 0; r < H; r++) { const row = []; for (let c = 0; c < W; c++) row.push(clone(src.cells[addr(rows[r], f.c1 + c)] || null)); block.push(row); }
    const shown = op.values ? shownCells(src, from.id, rows, f.c1, f.c2, { value: opts.values?.(), engine: opts.engine }) : null;
    if (op.cut) forRange(f, (r, c, a) => setCell(model, from.id, a, null, R));
    // Cut and pasted, the cells take the references to them along (as a spreadsheet does): a reference that lies
    // wholly inside the cut block, from anywhere in the book, now points where the block went.
    const follow = (text, here, where, set = false) => rewriteRefs(text, (t) => {
      if (set && !t.parts.every((q) => q.ar && q.ac)) return undefined;
      const target = t.sheet != null ? t.sheet : here;
      if (String(target).toLowerCase() !== from.name.toLowerCase() || t.kind === "rows" || t.kind === "cols") return undefined;
      const g = refRange(t);
      if (g.r1 < f.r1 || g.r2 > f.r2 || g.c1 < f.c1 || g.c2 > f.c2) return undefined;
      const dr = tg.r1 - f.r1, dc = tg.c1 - f.c1;
      const parts = t.parts.map((q) => ({ ...q, ...(q.r != null ? { r: q.r + dr } : {}), ...(q.c != null ? { c: q.c + dc } : {}) }));
      return refTokenText({ ...t, sheet: s.name.toLowerCase() === String(where).toLowerCase() ? null : s.name, parts });
    });
    if (op.cut) {
      // (a total with plus signs lets go of a cell that is put where such a total counts already, as a SUM does)
      const taken = new Set(), inCut = (q) => q.r >= f.r1 && q.r <= f.r2 && q.c >= f.c1 && q.c <= f.c2;
      if (!R.plain) for (const a of knownOf(model.sheets[s.id].cells).formulas) { const x = model.sheets[s.id].cells[a].f, o = plusLine(x, parseAddr(a)); if (o) for (const q of plusCells(x)) if (from.id !== s.id || !inCut(q)) taken.add(o + addr(q.r, q.c)); }
      const kept = (x, a) => { const o = taken.size && plusLine(x, parseAddr(a)), l = o ? plusCells(x) : [], stay = l.filter((q) => !inCut(q) || !taken.has(o + addr(q.r + tg.r1 - f.r1, q.c + tg.c1 - f.c1))); return stay.length && stay.length < l.length ? `=${stay.map((q) => addr(q.r, q.c)).join("+")}` : x; };
      for (const bs of model.book.sheets) {
        const S2 = model.sheets[bs.id];
        if (!S2) continue;
        for (const [a, cell] of Object.entries(S2.cells)) {
          if (!cell?.f) continue;
          const nf = follow(bs.id === from.id ? kept(cell.f, a) : cell.f, bs.name, bs.name);
          if (nf !== cell.f) setCell(model, bs.id, a, { ...cell, f: nf }, R);
        }
      }
      for (const row of block) for (let i = 0; i < row.length; i++) if (row[i]?.f) row[i] = { ...row[i], f: follow(row[i].f, from.name, s.name) };
      eachChart(model, R, (ch, own) => moveInChart(ch, own.name, from.name, f, s.name, tg.r1 - f.r1, tg.c1 - f.c1));
      // (a rule is written for many cells at once: only what it names with $ is one place)
      eachRule(model, R, (x, own) => inRule(x, (t) => follow(t, own.name, own.name, true)));
    }
    const TH = Math.max(H, (tg.r2 - tg.r1 + 1) - ((tg.r2 - tg.r1 + 1) % H)), TW = Math.max(W, (tg.c2 - tg.c1 + 1) - ((tg.c2 - tg.c1 + 1) % W));
    // copied (not cut) under the data: as if typed there
    const toList = op.cut ? [] : toRows || Array.from({ length: TH }, (_, i) => tg.r1 + i);
    const cells = toList.length && toList.length * TW <= 50000 ? toList.flatMap((r) => Array.from({ length: TW }, (_, i) => [r, tg.c1 + i])) : null;
    const under = cells && underData(model.sheets[s.id], cells, pastEmptied(model, s.id, cells, op.grow === false));
    const before = toList.length <= 5000 ? rowsBefore(model.sheets[s.id], toList) : new Map();
    for (let r = 0; r < (toRows ? toRows.length : TH); r++) for (let c = 0; c < TW; c++) {
      const tr = toRows ? toRows[r] : tg.r1 + r, tc = tg.c1 + c;
      if (tr >= MAX_ROWS || tc >= MAX_COLS) continue;
      let cell = block[r % H][c % W];
      cell = cell ? { ...cell } : null;
      if (cell?.f && !op.cut) cell.f = moveFormula(cell.f, tr - rows[r % H], tc - (f.c1 + c % W));
      if (shown) { const own = model.sheets[s.id].cells[addr(tr, tc)]?.fmt; cell = shown[r % H][c % W]; if (cell && own) cell = { ...cell, fmt: own }; }
      setCell(model, s.id, addr(tr, tc), cell, R);
    }
    const filled = [...fillWritten(model, s.id, before, R), ...fillAcross(model, s.id, before.size && cells || [], before, R)];
    const more = growOrSay(model, s.id, op, under, new Set(toList), R);
    if (filled.length) more.filled = [...filled, ...(more.filled || [])];
    if (toRows) return { sheet: s.id, range: rangeText({ r1: Math.min(...toRows), c1: tg.c1, r2: Math.max(...toRows), c2: tg.c1 + TW - 1 }), ...more };
    return { sheet: s.id, range: rangeText({ r1: tg.r1, c1: tg.c1, r2: tg.r1 + TH - 1, c2: tg.c1 + TW - 1 }), ...more };
  },

  "cells.replace"(model, op, R) {
    const { list, kept } = replacements(model, op);
    let count = 0;
    const held = {};
    for (const x of list) {
      const old = model.sheets[x.sid].cells[x.a], p = parseAddr(x.a);
      const nc = x.f != null ? { ...old, f: x.f } : cellFromValue(old, x.text, { raw: x.raw, locale: model.book.locale, held: (held[x.sid] ||= optionTexts(model.sheets[x.sid]))(p.r, p.c) });
      count += x.n;
      setCell(model, x.sid, x.a, nc, R);
    }
    return { count, cells: list.length, ...(kept.length ? { kept } : {}) };
  },

  "rows.insert"(model, op, R) {
    const s = sheetOf(model, op.sheet), at = rowOf(op.at), count = posInt(op.count);
    shiftSheet(model, s.id, "rows", at, count, R);
    if (!op.widen) return;
    const total = widenTotals(model, s, at, count, R);
    formatsAbove(model, s, at, count, R);
    // put in right over a total that now counts them: the table, the charts, the names, the colours and the other sums
    // over the rows above take them in too, in this same step (one Undo takes all of it back), and the table's columns
    // their formulas; said in grew, as for rows written under the data
    if (!total.length || at < 1) return;
    // (the move says so: a range someone wrote without having seen these rows, ending right over them, takes them in too)
    const moved = R.lastShift?.();
    if (moved && moved.axis === "rows" && moved.at === at && moved.count === count) moved.grew = true;
    const g = growUnder(model, s.id, new Map([[at, null]]), R, new Set(), at + count - 1, true);
    return { sheet: s.id, rows: Array.from({ length: count }, (_, i) => at + i), grew: [...total.map((a) => ({ kind: "formula", sheet: s.name, at: a })), ...g.grew], filled: g.filled };
  },
  "rows.delete"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "rows", rowOf(op.at), -posInt(op.count), R, { id: op.id }); },
  "cols.insert"(model, op, R) {
    const s = sheetOf(model, op.sheet), at = colOf(op.at), count = posInt(op.count);
    shiftSheet(model, s.id, "cols", at, count, R);
    if (op.widen && at > 1 && !R.plain) return widenAcross(model, s, at, count, R);
  },
  "cols.delete"(model, op, R) { const s = sheetOf(model, op.sheet); shiftSheet(model, s.id, "cols", colOf(op.at), -posInt(op.count), R, { id: op.id }); },

  "rows.move"(model, op, R) { return moveOp(model, op, R, "rows"); },
  "cols.move"(model, op, R) { return moveOp(model, op, R, "cols"); },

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
      const wide = fitColumns({ S, g, engine: opts.engine, sid: s.id, box: op.edge === true ? g : null });
      if (!wide.size) continue;
      R.meta(s.id);
      S.cols ||= {};
      for (const [c, w] of wide) S.cols[colName(c)] = { ...(S.cols[colName(c)] || {}), w, fit: true };
    }
  },
  "rows.hide"(model, op, R) { sizeOp(model, op, R, "rows", "hidden"); },
  "cols.hide"(model, op, R) { sizeOp(model, op, R, "cols", "hidden"); },
  "rows.group"(model, op, R) { return groupOp(model, op, R, "rows", 1); },
  "cols.group"(model, op, R) { return groupOp(model, op, R, "cols", 1); },
  "rows.ungroup"(model, op, R) { return groupOp(model, op, R, "rows", -1); },
  "cols.ungroup"(model, op, R) { return groupOp(model, op, R, "cols", -1); },
  "rows.fold"(model, op, R) { return foldOp(model, op, R, "rows"); },
  "cols.fold"(model, op, R) { return foldOp(model, op, R, "cols"); },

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
    model.book.sheets.splice(at, 0, { id, name, ...(printOf(op.print) ? { print: printOf(op.print) } : {}), ...(tabColour(op.color) ? { color: tabColour(op.color) } : {}), ...(op.bare === true ? { bare: true } : {}) });
    R.undoWith({ op: "undo.added", sheet: id });
    return { id, name };
  },
  "sheet.rename"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.was != null && s.name !== op.was) fail("the sheet has another name by now");
    const name = cleanName(op.name);
    if (model.book.sheets.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase())) fail(`There's a tab called “${name}” already. Pick another name.`);
    const from = s.name;
    R.book();
    R.undoWith({ op: "sheet.rename", sheet: s.id, name: from, was: name });
    R.renamed({ sheet: s.id, from, to: name });
    s.name = name;
    renameEverywhere(model, R, from, name);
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
    delete data.mine;
    const own = (x) => `${x}-${id}`.slice(0, 40);
    for (const v of data.views || []) v.tables = Object.fromEntries(Object.entries(v.tables).map(([t, x]) => [own(t), x]));
    for (const t of [...(data.tables || []), ...(data.sources || [])]) t.id = own(t.id);
    const made = OPS["sheet.add"](model, { name: op.name || `${s.name} copy`, at, data, id, print: s.print, color: s.color, bare: s.bare }, R);
    // the copy counts and draws its own cells, a pivot table and a named range too, and not still the ones it was copied from
    const names = new Map(Object.entries(model.book.names).map(([n, ref]) => [n.toLowerCase(), ref]));
    renameEverywhere({ book: { sheets: [made] }, sheets: model.sheets }, R, s.name, made.name, (f) => nameless(f, names, s.name));
    R.moved({ sheet: id, of: s.id });
    return made;
  },
  "sheet.hide"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.hidden !== false && model.book.sheets.filter((x) => !x.hidden && x !== s).length === 0) fail("a workbook keeps at least one sheet shown");
    R.book();
    if (op.hidden === false) delete s.hidden; else s.hidden = true;
  },
  "sheet.print"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    if (op.landscape != null && typeof op.landscape !== "boolean") fail("landscape is true (on its side), false (upright) or null (as fits best)");
    if (op.fit != null && !["page", "width"].includes(op.fit)) fail("fit is page (all on one page), width (as wide as the page, over more pages) or null (as fits best)");
    const area = op.area ? areaOf(op.area) : null;
    if (op.area && !area) fail("area is the cells that print, like A1:F26, or null for all of them");
    R.book();
    const pr = { ...(s.print || {}) };
    if (op.area !== undefined) { if (area) pr.area = area; else delete pr.area; }
    if (op.landscape !== undefined) { if (op.landscape == null) delete pr.side; else pr.side = op.landscape ? "landscape" : "portrait"; }
    if (op.fit !== undefined) { if (op.fit == null) delete pr.fit; else pr.fit = op.fit; }
    if (Object.keys(pr).length) s.print = pr; else delete s.print;
    return { sheet: s.id, print: s.print || null };
  },
  "sheet.gridlines"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.book();
    if (op.on === false) s.bare = true; else delete s.bare;
  },
  "sheet.color"(model, op, R) {
    const s = sheetOf(model, op.sheet), color = tabColour(op.color);
    if (op.color != null && !color) fail('color is like "#e5484d", or a name like red, or null for none');
    R.book();
    if (color) s.color = color; else delete s.color;
  },
  "sheet.protect"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.book();
    if (op.on === false) delete s.protected; else s.protected = true;
  },
  "sheet.delete"(model, op, R) { deleteSheet(model, sheetOf(model, op.sheet), R); },

  freeze(model, op, R) {
    const s = sheetOf(model, op.sheet);
    R.meta(s.id);
    const S = model.sheets[s.id];
    const fr = { ...(S.frozen || { rows: 0, cols: 0 }) };
    if (op.rows != null) { const n = Number(op.rows); if (!Number.isInteger(n) || n < 0 || n > 100) fail("rows is 0 to 100"); fr.rows = n; }
    // colsSet: somebody said how its columns freeze, none too (else a wide tab keeps its column of names in view)
    if (op.cols != null) { const n = Number(op.cols); if (!Number.isInteger(n) || n < 0 || n > 26) fail("cols is 0 to 26"); fr.cols = n; fr.colsSet = true; }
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
    const id = idOr(op.id, "t");
    if (S.tables.some((x) => x.id === id)) fail(`there is a table ${id} already`);
    R.meta(s.id);
    // auto: the sheet made it by itself from what was typed or pasted; own: a person asked for it (Make table). A table
    // with neither was made before 23 Dec, either way.
    const t = { id, range: rangeText(g), header: op.header !== false, ...(op.name ? { name: String(op.name).slice(0, 80) } : {}), ...(op.auto ? { auto: true } : op.own ? { own: true } : {}) };
    S.tables.push(t);
    return { id };
  },
  "table.update"(model, op, R) {
    const { S, t, s } = tableOp(model, op);
    R.meta(s.id);
    if (op.range != null) {
      const g = rangeOf(op.range), was = op.grow ? parseRange(t.range) : null;      // grow: two people typing under it, the longer one stays
      const old = parseRange(t.range);
      t.range = rangeText(was ? { r1: Math.min(g.r1, was.r1), c1: Math.min(g.c1, was.c1), r2: Math.max(g.r2, was.r2), c2: Math.max(g.c2, was.c2) } : g);
      // rows typed under it come in with the formula of each of its columns
      const now = parseRange(t.range);
      if (old && now.r2 > old.r2 && now.r1 === old.r1 && now.r2 - old.r2 <= 5000) {
        const rows = Array.from({ length: now.r2 - old.r2 }, (_, i) => old.r2 + 1 + i).filter((r) => Array.from({ length: now.c2 - now.c1 + 1 }, (_, i) => now.c1 + i).some((c) => hasContent(S.cells[addr(r, c)])));
        const filled = fillRows(model, s.id, rows, now.c1, now.c2, now.r1 + (t.header === false ? 0 : 1), old.r2, false, R);
        if (filled.length) return { id: t.id, filled };
      }
      // the next month's name typed beside the last one's: the charts, the colours and the totals under it go on with it
      if (was && old && now.c2 === old.c2 + 1 && now.r1 === old.r1 && t.header !== false && goesOn(S, now.r1, now.c2, model.book.locale)) return { id: t.id, ...widenAcross(model, s, now.c2, 1, R, [now.r1 + 1, now.r2]) };
    }
    if (op.name !== undefined) { if (op.name) t.name = String(op.name).slice(0, 80); else delete t.name; }
    if (op.name || op.header !== undefined) { if (t.auto) { delete t.auto; t.own = true; } }
    if (op.header !== undefined) t.header = !!op.header;
    if (op.look === null) delete t.look;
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
      orderRows(model, s.id, at, c1, c2, order, R, false, !!op.follow);
      if (op.follow) followSorted(model, s.id, at, c1, c2, order, R);
      return { at, c1, c2, order, ...(op.follow ? { follow: true } : {}) };
    }
    let g, header, first = null;
    if (op.table) { const t = tableOp(model, op).t; g = parseRange(t.range); header = t.header !== false; }
    else { g = rangeOf(op.range); header = !!op.header; }
    const by = Array.isArray(op.by) ? op.by : op.col != null ? [{ col: op.col, desc: !!op.desc }] : null;
    if (!by || !by.length || !by.every((k) => k && typeof k === "object")) fail("by is a list of sort keys: [{col: \"B\", desc: false}]");
    const keys = by.map((k) => {
      const c = colIn(model, s.id, g, k.col);
      return { c, desc: !!k.desc };
    });
    const value = opts.values ? opts.values() : (sid, r, c) => model.sheets[sid].cells[addr(r, c)]?.v ?? null;
    if (opts.headed && !op.table && op.header == null) { first = headed({ ...g, r2: Math.min(g.r2, usedOf(S).rows - 1) }, (r, c) => value(s.id, r, c), S); header = first === "yes"; }
    const r1 = g.r1 + (header ? 1 : 0);
    g = { ...g, r2: lastDataRow(S, g, r1) };
    if (r1 > g.r2) return;
    const order = sortedRows(upTo(r1, g.r2), keys, (r, c) => value(s.id, r, c)).map((r) => r - r1);
    orderRows(model, s.id, r1, g.c1, g.c2, order, R, false, !!op.follow);
    if (op.follow) followSorted(model, s.id, r1, g.c1, g.c2, order, R);
    return { at: r1, c1: g.c1, c2: g.c2, order, ...(op.follow ? { follow: true } : {}), ...(first && first !== "no" ? { first, row: g.r1 + 1 } : {}) };
  },

  "source.add"(model, op, R) {
    const s = sheetOf(model, op.sheet), p = addrOf(op.at), id = idOr(op.id, "i"), list = model.sheets[s.id].sources || [];
    if (list.some((x) => x.id === id)) fail(`there is a source ${id} already`);
    if (list.length >= 50) fail("a sheet has at most 50 ranges that fill from somewhere");
    const said = fillOp(model, s, op, { id, range: addr(p.r, p.c), ...originOf(op, {}) }, R);
    return { sheet: s.id, id, range: model.sheets[s.id].sources.at(-1).range, ...(said.length ? { said } : {}) };
  },
  "source.fill"(model, op, R) {
    const { s, x } = sourceOp(model, op);
    const said = fillOp(model, s, op, sourceNow(op, x), R, x);
    return { sheet: s.id, id: x.id, range: model.sheets[s.id].sources.find((y) => y.id === x.id).range, ...(said.length ? { said } : {}) };
  },
  "source.update"(model, op, R, opts) {
    const { s, S, x } = sourceOp(model, op), next = sourceNow(op, x);
    // read again by itself every so many minutes while the sheet is open somewhere (sheet-source.js); 0: only when asked
    if (op.every != null) {
      const m = Number(op.every);
      if (!Number.isInteger(m) || m < 0 || m > 1440) fail("every is the minutes between readings, 1 to 1440, or 0 for only when asked");
      // (a file is only ever read again by the browser it was picked in: an agent's isn't, by anyone)
      if (m && opts.agent && next.kind === "file") fail(`every is for a web address: the file ${next.name} is on a computer and isn't read again by itself. Fill it again with fill_from_source (source and path) when it changed, or give the range a url`);
      if (m) next.every = m; else delete next.every;
    }
    R.meta(s.id);
    S.sources = S.sources.map((y) => (y === x ? next : y));
    return { id: x.id };
  },
  "source.remove"(model, op, R) {
    const { s, S, x } = sourceOp(model, op);
    R.meta(s.id);
    S.sources = S.sources.filter((y) => y !== x);
  },

  "view.add"(model, op, R) {
    const s = sheetOf(model, op.sheet), S = model.sheets[s.id];
    if ((S.views || []).length >= 100) fail("a sheet has at most 100 views");
    const name = viewName(S, op.name);
    const view = { id: idOr(op.id, "v"), name, tables: viewTables(model, op, {}) };
    if ((S.views || []).some((v) => v.id === view.id)) fail(`there is a view ${view.id} already`);
    R.meta(s.id);
    S.views = [...(S.views || []), view];
    return { id: view.id };
  },
  "view.update"(model, op, R) {
    const { s, S, v } = viewOp(model, op);
    const next = { ...v, ...(op.name != null ? { name: viewName(S, op.name, v) } : {}), tables: viewTables(model, op, v.tables) };
    R.meta(s.id);
    S.views = S.views.map((x) => (x === v ? next : x));
    return { id: v.id };
  },
  "view.remove"(model, op, R) {
    const { s, S, v } = viewOp(model, op);
    R.meta(s.id);
    S.views = S.views.filter((x) => x !== v);
  },
  "view.apply"(model, op, R, opts) {
    const { s, S, v } = viewOp(model, op), sorts = [];
    R.meta(s.id);
    for (const t of S.tables) {
      const x = v.tables[t.id], g = parseRange(t.range);
      if (!x) continue;
      const { filters, query, sort } = viewOf(x, g);
      if (filters.length) t.filters = Object.fromEntries(filters.map(([c, f]) => [c - g.c1, clone(f)])); else delete t.filters;
      if (query) t.query = query; else delete t.query;
      if (sort.length && op.sort !== false) sorts.push(OPS.sort(model, { sheet: s.id, table: t.id, by: sort.map((k) => ({ col: colName(k.c), desc: k.desc })) }, R, opts));
    }
    return { id: v.id, ...(sorts.length ? { sorts } : {}) };
  },

  "filter.set"(model, op, R) {
    const { t, s, g } = tableOp(model, op, true);
    R.meta(s.id);
    if (op.query !== undefined) { if (op.query) t.query = String(op.query).slice(0, 200); else delete t.query; }
    if (op.col != null) {
      const c = colIn(model, s.id, g, op.col, "col", "the table");
      const f = filterFrom(op);
      t.filters = { ...(t.filters || {}) };
      if (!Object.keys(f).length) delete t.filters[c - g.c1]; else t.filters[c - g.c1] = f;
      if (!Object.keys(t.filters).length) delete t.filters;
    }
  },
  "filter.clear"(model, op, R) {
    const { t, s, g } = tableOp(model, op, true);
    R.meta(s.id);
    if (op.col != null) { const c = colIn(model, s.id, g, op.col, "col", "the table"); if (t.filters) { delete t.filters[c - g.c1]; if (!Object.keys(t.filters).length) delete t.filters; } }
    else { delete t.filters; delete t.query; }
    for (let r = g.r1; r <= g.r2; r++) if (model.sheets[s.id].rows?.[r + 1]?.hidden === "filter") { const { hidden, ...o } = model.sheets[s.id].rows[r + 1]; if (Object.keys(o).length) model.sheets[s.id].rows[r + 1] = o; else delete model.sheets[s.id].rows[r + 1]; }
  },

  "chart.add"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    const type = op.type || "bar";
    if (!CHART_TYPES.includes(type)) fail(`type is column, bar across, stacked, line, area, pie, donut, combo, waterfall, histogram, radar or scatter, not ${JSON.stringify(op.type)}`);
    const parts = chartRangeOf(model, s, op.range);
    // what it plots on its own sheet, else the cells there are: the chart goes beside them
    const here = parts.filter((p) => p.sheet == null).map((p) => p.g);
    const used = usedOf(S).cols;
    const g = here.length ? { r1: Math.min(...here.map((x) => x.r1)), c1: Math.min(...here.map((x) => x.c1)), r2: Math.max(...here.map((x) => x.r2)), c2: Math.max(...here.map((x) => x.c2)) }
      : { r1: 0, c1: 0, r2: 0, c2: used ? used - 1 : -2 };
    R.meta(s.id);
    const id = S.charts.some((c) => c.id === op.id) ? rid("c") : idOr(op.id, "c");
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
    if (op.values) ch.values = true;
    if (op.stacked) ch.stacked = op.stacked === "percent" ? "percent" : true;
    chartFlags(ch, op, parts);
    S.charts.push(ch);
    return { id, sheet: s.id };
  },
  "chart.update"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    const ch = S.charts.find((c) => c.id === op.chart);
    if (!ch) fail(notHere(model, s, "chart", "charts", op.chart, chartsOf(S)));
    R.meta(s.id);
    if (op.type != null) { if (!CHART_TYPES.includes(op.type)) fail(`type is column, bar across, stacked, line, area, pie, donut, combo, waterfall, histogram, radar or scatter, not ${JSON.stringify(op.type)}`); ch.type = op.type; }
    const parts = op.range != null ? chartRangeOf(model, s, op.range) : null;
    if (parts) { ch.range = partsText(parts); delete ch.head; delete ch.labels; delete ch.byRows; delete ch.whole; }
    chartFlags(ch, op, parts);
    if (op.at != null) { const p = addrOf(op.at); ch.at = addr(p.r, p.c); }
    for (const k of ["dx", "dy"]) if (op[k] != null) ch[k] = num(op[k], 0);
    if (op.w != null) ch.w = clamp(num(op.w, 400), 160, 2400);
    if (op.h != null) ch.h = clamp(num(op.h, 240), 120, 1600);
    if (op.title !== undefined) { if (op.title === null || op.title === "") delete ch.title; else ch.title = String(op.title).slice(0, 200); if (op.auto === undefined) delete ch.auto; }
    if (op.legend !== undefined) { if (op.legend === false) ch.legend = false; else delete ch.legend; }
    if (op.values !== undefined) { if (op.values) ch.values = true; else delete ch.values; }
    if (op.stacked !== undefined) { if (op.stacked) ch.stacked = op.stacked === "percent" ? "percent" : true; else delete ch.stacked; }
  },
  "chart.remove"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    if (!S.charts.some((c) => c.id === op.chart)) fail(notHere(model, s, "chart", "charts", op.chart, chartsOf(S)));
    R.meta(s.id);
    S.charts = S.charts.filter((c) => c.id !== op.chart);
  },

  "name.set"(model, op, R) {
    const n = String(op.name || "");
    if (!isName(n) || parseAddr(n) || /^(TRUE|FALSE)$/i.test(n)) fail(parseAddr(n) ? `${n} can't be a name, it is a cell: ${n}_total would do` : `${JSON.stringify(n)} can't be a name: letters, digits, _ and . only, and a letter first`);
    const ref = ownForm(String(op.ref || "").trim(), loc(model.book.locale).dec);
    const low = n.toLowerCase();
    const column = readsColumn(model, n);
    if (column) fail(`${n} can't be a name: ${column} reads column ${n.toUpperCase()}, and would go to the name instead: ${n}_total would do`);
    const put = (text) => { R.book(); for (const k in model.book.names) if (k.length === n.length && k.toLowerCase() === low) delete model.book.names[k]; model.book.names[n] = text; };
    if (ref.startsWith("=")) {
      if (Object.hasOwn(FUNCS, n.toUpperCase())) fail(`${n} is a function already`);
      const here = sheetOf(model, op.sheet).name;
      try { parse(ref); } catch (e) { fail(`the formula can't be read: ${e.message}`); }
      // it may be used from any sheet, so its cells say which one they are on
      return put(rewriteRefs(ref, (t) => (t.sheet == null ? refTokenText({ ...t, sheet: here }) : undefined)));
    }
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref);
    const sn = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : sheetOf(model, op.sheet).name;
    const s = sheetOf(model, sn);
    const g = rangeOf(m ? m[3] : ref, "ref");
    put(`${sheetRef(s.name)}!${absolute(rangeText(g))}`);
  },
  "name.remove"(model, op, R) {
    const k = Object.keys(model.book.names).find((x) => x.toLowerCase() === String(op.name || "").toLowerCase());
    if (!k) fail(`no named range ${JSON.stringify(op.name)}`);
    R.book();
    delete model.book.names[k];
    leaveNames(model, [k], R);
  },

  "cf.add"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const g = rangeOf(op.range);
    let rule = op.rule;
    // said short: {kind: "bars", color} and {kind: "icons", icons: "3Arrows"} are scales that show so
    if (rule && typeof rule === "object" && (rule.kind === "bars" || rule.kind === "icons")) rule = { ...rule, kind: "scale", show: rule.kind };
    // what the cells may hold, no colour (sheet-check.js)
    if (isCheck(rule)) {
      const id = idOr(op.id, "f"), first = addr(g.r1, g.c1);
      if (model.sheets[s.id].cf.some((x) => x.id === id)) fail(`there is a rule ${id} already`);
      const clean = cleanCheck(rule, { at: first, fail, number: (t) => parseInput(t, model.book.locale).v,
        formula: (t) => { const f = ownForm(t, loc(model.book.locale).dec); try { parse(f); } catch (e) { fail(`the check's formula ${t} can't be read: ${e.message}`); } return f; } });
      fitRule(clean, fail);
      R.meta(s.id);
      // a list over cells makes the filled ones dropdowns; an empty one becomes one when it is filled in
      if (clean.kind === "list") {
        leaveLists(model, s.id, g, R);
        const S = model.sheets[s.id];
        forUsed(S, g, (r, c, a) => { const cell = S.cells[a]; if (cell && (cell.v != null || cell.f) && cell.type !== "dropdown") { const { options, ...rest } = cell; setCell(model, s.id, a, { ...rest, type: "dropdown" }, R); } });
      }
      model.sheets[s.id].cf.push({ id, range: rangeText(g), rule: clean });
      return { id, sheet: s.id, range: rangeText(g) };
    }
    if (!rule || typeof rule !== "object" || !["scale", "gt", "lt", "between", "contains", "eq", "formula"].includes(rule.kind)) fail("rule is {kind: scale | bars | icons | gt | lt | between | contains | eq | formula, value?, value2?, fill?, color?, bold?}; value may be a formula written for the range's first cell, as =B3");
    if (rule.kind !== "scale" && rule.value == null) fail(`a ${rule.kind} rule needs value: {kind: "${rule.kind}", value: 100, fill: "#fde68a"}`);
    if (rule.kind === "formula" && !isFormula(rule.value)) fail(`formula colours where its value, a formula written for ${addr(g.r1, g.c1)}, is true: =$G${g.r1 + 1}="No" for each row whose G says No`);
    if (rule.kind === "between" && rule.value2 == null) fail("between needs value and value2");
    const id = idOr(op.id, "f");
    if (model.sheets[s.id].cf.some((x) => x.id === id)) fail(`there is a rule ${id} already`);
    R.meta(s.id);
    const clean = { kind: rule.kind };
    for (const k of ["value", "value2", "fill", "color", "min", "max", "mid", "name", "colors", "points", "show", "icons", "reverse", "bare", "stop", ...RULE_FLAGS]) if (rule[k] != null && rule[k] !== false) clean[k] = rule[k];
    for (const [k, w] of [["b", "bold"], ["i", "italic"], ["u", "underline"], ["st", "strike"]]) if (rule[w]) clean[k] = true;
    for (const k of ["fill", "color"]) if (typeof clean[k] === "string" && clean[k] && !NONE.test(clean[k])) clean[k] = colourIn(clean[k], `the rule's ${k}`);
    if (Array.isArray(clean.colors)) clean.colors = clean.colors.map((c) => (typeof c === "string" && hexOf(c)) || c);
    if (rule.kind === "scale") {
      if (clean.show === "icons") { clean.icons ||= "3Arrows"; const n = ICON_STEPS(clean.icons); if (!n) fail(`icons is one of ${ICON_NAMES}`); clean.points ||= Array.from({ length: n }, (_, i) => (i ? `${Math.round((100 * i) / n)}%` : "min")); if (clean.points.length !== n) fail(`${clean.icons} has ${n} steps, so points has ${n}`); }
      if (clean.colors && clean.colors.length === 3) clean.points ||= [clean.min ?? "min", clean.mid ?? "p50", clean.max ?? "max"];
      if (clean.colors && clean.points && clean.points.length !== clean.colors.length) fail("a scale has a point for each colour");
    }
    fitRule(clean, fail);
    // a formula, written for the range's first cell: each cell compares with what it gives for that cell ("=B3")
    if (rule.kind !== "contains" && rule.kind !== "scale") for (const k of BOUNDS) if (isFormula(rule[k])) {
      clean[k] = ownForm(rule[k], loc(model.book.locale).dec);
      try { parse(clean[k]); } catch (e) { fail(`the rule's ${k} ${rule[k]} can't be read: ${e.message}`); }
      clean.at = addr(g.r1, g.c1);
    }
    // a number as typed: "10%", "$500", a date
    if (["gt", "lt", "between"].includes(rule.kind)) for (const k of rule.kind === "between" ? ["value", "value2"] : ["value"]) {
      if (isFormula(rule[k])) continue;
      const n = typeof rule[k] === "string" ? parseInput(rule[k], model.book.locale).v : rule[k];
      if (typeof n !== "number" || !Number.isFinite(n)) fail(`${rule.kind} compares with a number, not ${JSON.stringify(rule[k])}`);
      clean[k] = n;
    }
    let look = "white to blue, lowest to highest";
    if (rule.kind !== "scale") {
      if (rule.fill === null || rule.fill === false) clean.fill = "none";
      const { fill, color, ...flags } = ruleLook(clean), said = Object.keys(flags).map((k) => ({ b: "bold", i: "italic", u: "underlined", st: "struck through" })[k]);
      if (!fill && !color && !said.length) fail("the rule changes nothing: give a fill or a color");
      if (fill && !clean.fill) clean.fill = fill;
      else if (!fill) delete clean.fill;
      look = [fill && `fill ${fill}${rule.fill ? "" : " (none was given)"}`, color && `text ${color}`, ...said].filter(Boolean).join(", ");
    } else if (clean.show === "bars") look = `bars as long as the number${clean.color ? `, ${clean.color}` : ""}`;
    else if (clean.show === "icons") look = `icons ${clean.icons}, a third of the way up each, unless points says where`;
    else if (clean.colors) look = `${clean.colors.join(" to ")}, lowest to highest`;
    else if (rule.fill || rule.color) look += " (its colours go in colors: two or three, lowest to highest)";
    model.sheets[s.id].cf.push({ id, range: rangeText(g), rule: clean });
    return { id, sheet: s.id, range: rangeText(g), look };
  },
  "cf.remove"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const S = model.sheets[s.id];
    if (!S.cf.some((f) => f.id === op.id)) fail(notHere(model, s, "conditional format", "cf", op.id, S.cf.map((f) => `${f.id} (${f.range})`)));
    R.meta(s.id);
    // a list taken off: the cells under it are plain again
    const gone = S.cf.find((f) => f.id === op.id), g = gone.rule?.kind === "list" && parseRange(gone.range);
    if (g) forUsed(S, g, (r, c, a) => { if (S.cells[a]?.type === "dropdown") { const { type, options, ...cell } = S.cells[a]; setCell(model, s.id, a, cell, R); } });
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
    if (op.locale != null) { if (typeof op.locale !== "string" || op.locale.length > 20) fail("locale is like en-US"); if (op.locale !== model.book.locale) model.book.words = op.locale; model.book.locale = op.locale; }
    if (op.timeZone !== undefined) { if (op.timeZone !== null && (typeof op.timeZone !== "string" || op.timeZone.length > 60)) fail("timeZone is like Europe/Amsterdam"); model.book.timeZone = op.timeZone; }
  },

  // ---------- pivot tables: one PIVOT formula, written from fields named by their headers
  "pivot.add"(model, op, R, opts) {
    // sheet: the data's tab when from names none; but an empty tab that isn't the data's is where it goes (an agent's "a
    // tab Per room with the cost per room"), the data then on from's tab or the first.
    const named = op.sheet != null && op.sheet !== "" && !op.at ? sheetOf(model, op.sheet) : null;
    const onto = named && !Object.keys(model.sheets[named.id].cells || {}).length ? named : null;
    const src = pivotFromText(model, op.from ?? op.range, onto ? null : op.sheet);
    const names = pivotNames(model, opts, src.s.id, src.g);
    const spec = pivotSpecFromFields(op, names, src, { values: [] });
    let sid, a;
    if (onto && onto.id !== src.s.id) { sid = onto.id; a = "A1"; }
    else if (op.at) {
      const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(String(op.at));
      const s2 = m ? sheetOf(model, m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : src.s;
      const p = addrOf(m ? m[3] : op.at);
      sid = s2.id; a = addr(p.r, p.c);
    } else {
      const after = op.after != null ? sheetOf(model, op.after) : src.s;
      const out = OPS["sheet.add"](model, { name: op.name || "Pivot table", at: model.book.sheets.indexOf(after) + 1, id: op.id }, R);
      sid = out.id; a = "A1";
    }
    const f = pivotFormula(spec), there = model.sheets[sid].cells[a], name = () => model.book.sheets.find((x) => x.id === sid).name;
    // (at with no tab is a cell of the data's own tab: it wrote over a column's name there)
    if (op.at && (there?.f || (there?.v ?? "") !== "")) fail(`${a} on “${name()}” holds ${readPivot(there.f) ? "a pivot table already: change it with pivot.update" : `${JSON.stringify(String(there.f ?? there.v).slice(0, 40))}, and a pivot table there would write over it. Give an empty cell as at, with its tab (Overview!D1), or no at for a tab of its own`}`);
    const cell = { ...(there || {}), f };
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
    if (!old) fail(`${a} on “${s.name}” holds no pivot table; get_sheet lists each with its tab and first cell: give those as sheet and at, or make one with pivot.add`);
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
      if (!String(ref).startsWith("=")) rangeOf(String(ref).replace(/^('([^']|'')+'|[^!]+)!/, ""), "ref");
    }
    if (["locale", "timeZone", "words"].some((k) => typeof (op.was?.[k] ?? "") !== "string")) fail("locale and timeZone are text");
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
        if (!holds(cell)) continue;
        const i = parseAddr(a)[k];
        if (i >= at && i < at - count) fail(`there is something in the added ${axis === "rows" ? "rows" : "columns"} now`);
      }
    }
    if (op.held) checkHeld(op.held);
    const held = count > 0 ? stillHeld(model, op.held) : [];
    shiftSheet(model, s.id, axis, at, count, R, { id: op.id, empty: count < 0 });
    giveBack(model, held, { sheet: s.id, axis, at, count }, R);
  },
  "undo.sort"(model, op, R) {
    const s = sheetOf(model, op.sheet);
    const { at, c1, c2, order } = op;
    if (![at, c1, c2].every((x) => Number.isInteger(x) && x >= 0) || c2 < c1 || !isOrder(order)) fail("undo.sort has at, c1, c2 and order");
    fitsSort(at, c1, c2, order.length);
    const from = [];
    order.forEach((to, i) => { from[to] = i; });
    orderRows(model, s.id, at, c1, c2, from, R, true, !!op.follow);
    // a formula elsewhere that followed its row in the sort follows it back, also one written or changed since
    if (op.follow) followSorted(model, s.id, at, c1, c2, from, R);
  },
  "undo.move"(model, op, R) {
    const s = sheetOf(model, op.sheet), { axis, at, count, to } = op;
    if (!["rows", "cols"].includes(axis) || ![at, count, to].every((x) => Number.isInteger(x) && x >= 0) || !count || count > 100000) fail("undo.move has axis, at, count and to");
    if (to < at || to > at + count) shiftSheet(model, s.id, axis, at, count, R, { to, back: true });
  },
  "undo.added"(model, op, R) {
    const s = sheetOf(model, op.sheet), along = new Set(Array.isArray(op.with) ? op.with : []);
    if (op.entry && (op.entry.name !== s.name || !op.entry.hidden !== !s.hidden || !op.entry.protected !== !s.protected)) fail(`${s.name} was renamed, hidden or protected since`);
    if (op.sum !== sheetSum(model.sheets[s.id])) fail(`${s.name} was changed since`);
    // (a formula that asked for a tab of this name before there was one asks for it again, and the tabs that came with
    // this one go right after it: both keep their words)
    let n = 0;
    for (const x of model.book.sheets) {
      if (x === s || along.has(x.id)) continue;
      const low = s.name.toLowerCase();
      for (const a of knownOf(model.sheets[x.id]?.cells || {}).formulas) if (namesSheet(model.sheets[x.id].cells[a]?.f, low) && ++n > (op.used || 0)) fail(`${x.name} uses ${s.name} by now`);
      if ((model.sheets[x.id]?.charts || []).some((ch) => dropFromChart(ch, s.name) !== ch)) fail(`a chart on ${x.name} uses ${s.name} by now`);
    }
    deleteSheet(model, s, R, n ? null : along);
  },
  "undo.deleted"(model, op, R) {
    const { sheet: id, entry } = op;
    if (!isSheetId(id) || model.book.sheets.some((x) => x.id === id)) fail("that sheet is there already");
    R.book();
    R.sheet(id);
    const prev = model.book.sheets.findIndex((x) => x.id === op.after);
    const at = prev >= 0 ? prev + 1 : Math.max(0, Math.min(model.book.sheets.length, Number(op.at) || 0));
    model.sheets[id] = normalizeSheet(clone(op.data));
    model.book.sheets.splice(at, 0, { id, name: uniqueName(model, cleanName(entry?.name)), ...(entry?.hidden ? { hidden: true } : {}), ...(entry?.protected ? { protected: true } : {}), ...(printOf(entry?.print) ? { print: printOf(entry.print) } : {}), ...(tabColour(entry?.color) ? { color: tabColour(entry.color) } : {}), ...(entry?.bare === true ? { bare: true } : {}) });
    R.moved({ sheet: id, back: true });
    R.undoWith({ op: "undo.added", sheet: id });
    return { id, name: model.book.sheets[at].name };
  },
};
// keep: tabs whose formulas and charts keep the name of the one that goes (undo.added), all of them for null.
function deleteSheet(model, s, R, keep = new Set()) {
  if (model.book.sheets.length < 2) fail("a workbook keeps at least one sheet");
  if (!s.hidden && model.book.sheets.filter((x) => !x.hidden).length < 2) fail("a workbook keeps at least one sheet shown");
  R.book();
  R.sheet(s.id);
  const at = model.book.sheets.indexOf(s);
  R.undoWith({ op: "undo.deleted", sheet: s.id, entry: { ...s }, at, after: model.book.sheets[at - 1]?.id ?? null, data: model.sheets[s.id] });
  model.book.sheets = model.book.sheets.filter((x) => x !== s);
  delete model.sheets[s.id];
  if (keep) for (const x of model.book.sheets) if (!keep.has(x.id)) for (const [a, cell] of Object.entries(model.sheets[x.id]?.cells || {})) {
    if (!cell.f) continue;
    const f = dropSheetIn(cell.f, s.name);
    if (f !== cell.f) setCell(model, x.id, a, { ...cell, f }, R);
  }
  if (keep) eachChart(model, R, (ch, x) => (keep.has(x.id) ? ch : dropFromChart(ch, s.name)));
  if (keep) eachRule(model, R, (f, x) => (keep.has(x.id) ? f : inRule(f, (t) => dropSheetIn(t, s.name))));
  const gone = [];
  for (const [n, ref] of Object.entries(model.book.names)) { const r = dropName(ref, s.name); if (r) model.book.names[n] = r; else { delete model.book.names[n]; gone.push(n); } }
  leaveNames(model, gone, R);
}
// How many formulas on the other tabs name each of these.
export function usedBy(model, ids) {
  const out = new Map(), names = ids.map((id) => [id, String(model.book.sheets.find((x) => x.id === id)?.name).toLowerCase()]);
  for (const x of model.book.sheets) if (!ids.includes(x.id)) for (const a of knownOf(model.sheets[x.id]?.cells || {}).formulas) for (const [id, low] of names) if (namesSheet(model.sheets[x.id].cells[a].f, low)) out.set(id, (out.get(id) || 0) + 1);
  return out;
}
const namesSheet = (f, low) => typeof f === "string" && f.toLowerCase().includes(low.replaceAll("'", "''")) && sheetsIn(f).includes(low);
// Find and replace: what a cells.replace would change, before it does -> {list: [{sid, a, n: how many times, f | text}],
// kept: the cells whose formula would no longer be one}. Also what the page counts and asks about.
export function replacements(model, op) {
  const find = String(op.find ?? ""), to = op.replace == null ? "" : String(op.replace), where = op.in || "values";
  if (!find) fail("find is the text to look for");
  if (!["values", "formulas", "both"].includes(where)) fail("in is values, formulas or both");
  const re = new RegExp(op.whole ? `^${find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$` : find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), op.matchCase ? "gu" : "giu");
  const skip = new Set(Array.isArray(op.skip) ? op.skip.map((r) => Number(r) - 1) : []);
  const sheets = op.all ? model.book.sheets : [sheetOf(model, op.sheet)], ranges = op.range == null ? null : (Array.isArray(op.range) ? op.range : [op.range]).map((g) => rangeOf(g));
  const list = [], kept = [];
  for (const s of sheets) for (const [a, cell] of Object.entries(model.sheets[s.id].cells)) {
    if (cell.f ? where === "values" : where === "formulas" || cell.v == null || cell.type === "checkbox") continue;
    const p = parseAddr(a);
    if (skip.has(p.r) || (ranges && !ranges.some((g) => inRange(g, p.r, p.c)))) continue;
    // text kept as text ('007) stays text
    const shown = cell.f || editText(cell, model.book.locale), raw = !cell.f && typeof cell.v === "string" && shown.startsWith("'") && shown !== cell.v, was = raw ? cell.v : shown;
    let n = 0;
    const text = was.replace(re, () => { n++; return to; });
    if (!n || text === was) continue;
    if (!cell.f) { list.push({ sid: s.id, a, n, text, raw }); continue; }
    let ok = text.startsWith("=");
    if (ok) try { parse(text); } catch { ok = false; }
    if (ok) list.push({ sid: s.id, a, n, f: text }); else kept.push(`${sheets.length > 1 ? sheetRef(s.name) + "!" : ""}${a}`);
  }
  return { list, kept };
}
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
    rows: spec.rows.map((f) => o(f, ["order", "heading", "group"])),
    cols: spec.col ? [o(spec.col, ["order", "group"])] : [],
    values: spec.values.map((f) => o(f, ["by", "sort", "heading"])),
    filters: spec.filters.map((f) => o(f, ["keep", "match"])),
  };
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
  const group = (x) => { if (x.group == null || x.group === "" || x.group === "none") return {}; const v = String(x.group).toLowerCase(); if (!PIVOT_GROUPS.includes(v)) fail(`group is ${PIVOT_GROUPS.join(", ")} or none`); return { group: v }; };
  const rows = list(pick("rows"), "rows").map((x) => ({ c: colFor(x, "each row"), ...(desc(x.order) ? { order: "desc" } : {}), ...(x.heading ? { heading: String(x.heading) } : {}), ...group(x) }));
  const colsIn = list(op.cols !== undefined ? op.cols : op.columns !== undefined ? op.columns : before.cols, "cols");
  if (colsIn.length > 1) fail("a pivot table has one field in cols");
  const col = colsIn.length ? { c: colFor(colsIn[0], "cols"), ...(desc(colsIn[0].order) ? { order: "desc" } : {}), ...group(colsIn[0]) } : null;
  const values = list(pick("values"), "values").map((x) => {
    const by = String(x.by || x.summarize || "sum").toLowerCase();
    if (!PIVOT_VALUE_KINDS.includes(by)) fail(`by is one of ${PIVOT_VALUE_KINDS.join(", ")}, not ${JSON.stringify(by)}`);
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

function filterFrom(op) {
  const f = {};
  if (op.values != null) { if (!Array.isArray(op.values)) fail("values is the list of values to show"); f.values = op.values.map((v) => (v == null ? "" : String(v))); }
  if (op.test === "either") {
    if (!Array.isArray(op.tests) || op.tests.length < 2 || op.tests.length > 12) fail('either takes tests: [{test: "gt", value: 100}, {test: "lt", value: 10}]');
    return { op: "either", tests: op.tests.map((x) => { const test = x?.test ?? x?.op; if (!test || test === "either") fail("each of tests is {test, value?, value2?}"); return filterFrom({ test, value: x.value, value2: x.value2 }); }) };
  }
  if (op.test != null) {
    if (!["gt", "lt", "gte", "lte", "eq", "ne", "between", "contains", "empty", "notEmpty"].includes(op.test)) fail("test is gt, lt, gte, lte, eq, ne, between, contains, empty, notEmpty, or either with tests");
    f.op = op.test; if (op.value !== undefined) f.value = op.value; if (op.value2 !== undefined) f.value2 = op.value2;
  }
  return f;
}
const chartsOf = (S) => S.charts.map((c) => `${c.id}${c.title ? ` (${c.title})` : ""}`);
// "no chart "c1" on “Plan”", and where it is when another tab has it: sheet left out means the first one.
function notHere(model, s, what, key, id, list) {
  const hit = (y) => id == null || y.id === id || (y.name && String(y.name).toLowerCase() === String(id).toLowerCase());
  const other = model.book.sheets.find((x) => x !== s && (model.sheets[x.id]?.[key] || []).some(hit));
  return `no ${what}${id == null ? "" : ` ${JSON.stringify(id)}`} on “${s.name}”; ${other ? `${id == null ? "there is one" : "it is"} on “${other.name}”: add sheet: ${JSON.stringify(other.name)}` : list.length ? `there ${list.length > 1 ? "are" : "is"} ${list.slice(0, 12).join(", ")}` : "there is none"}`;
}

// ---------- ranges that fill from a web address or a file

function sourceOp(model, op) {
  const s = sheetOf(model, op.sheet), S = model.sheets[s.id], list = S.sources || [];
  const x = list.find((y) => y.id === op.source || y.range === op.source) || (op.source == null && list.length === 1 ? list[0] : null);
  if (!x) fail(notHere(model, s, "source", "sources", op.source, list.map((y) => `${y.id} (${y.range})`)));
  return { s, S, x };
}
function originOf(op, was) {
  const kind = op.kind ?? (op.url != null ? "url" : op.name != null ? "file" : was.kind), out = { kind };
  if (kind === "url") {
    const url = String(op.url ?? was.url ?? "").trim();
    if (!/^https?:\/\/[^\s/?#]+/i.test(url) || url.length > 4000) fail("url is a web address that starts with http:// or https://");
    if (/^https?:\/\/[^/?#]*@/i.test(url)) fail("leave the name and password out of the address: everyone who can open the sheet would see them");
    out.url = url;
  } else if (kind === "file") { out.name = String(op.name ?? was.name ?? "").trim().slice(0, 200); if (!out.name) fail("name is the file's name"); } else fail("kind is url or file");
  const format = op.format ?? (op.kind || op.url || op.name ? null : was.format);
  if (format) { if (!["csv", "tsv", "json"].includes(format)) fail("format is csv, tsv or json"); out.format = format; }
  return out;
}
// x as the op leaves it. From a web address to a file: the address goes, and so do the minutes it was read again after.
function sourceNow(op, x) {
  const y = { ...x, ...originOf(op, x) };
  if (y.kind === "file" && x.kind === "url") { delete y.url; delete y.every; }
  return y;
}
// What a fill of these values needs outside the range it has: the cells there that hold something. g: the range it has.
export function fillOver(sheet, values, g) {
  const W = values.reduce((n, r) => Math.max(n, r.length), 1), to = { r1: g.r1, c1: g.c1, r2: g.r1 + Math.max(1, values.length) - 1, c2: g.c1 + W - 1 }, hit = [];
  if (to.r2 > g.r2 || to.c2 > g.c2) for (const [a, cell] of Object.entries(sheet.cells)) { if (!hasContent(cell)) continue; const p = parseAddr(a); if (inRange(to, p.r, p.c) && !inRange(g, p.r, p.c)) hit.push(a); }
  return { to, hit };
}
// What a reading left in a source's range, as short marks (seen): what a reading by itself (auto) checks first. Up to
// 5,000 cells, one per cell ("c" and 3 letters each); past that one per row (5 letters); rows past 20,000, one for all.
const markOf = (t, n = 5) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).padStart(7, "0").slice(-n); };
const cellMark = (c) => (hasContent(c) ? JSON.stringify([c.v ?? null, c.f ?? null]) : "");
const CELL_MARKS = 5000;
function rowMarks(S, g) {
  const rows = g.r2 - g.r1 + 1, cols = g.c2 - g.c1 + 1;
  if (rows * cols <= CELL_MARKS) { let out = "c"; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) out += markOf(cellMark(S.cells[addr(r, c)]), 3); return out; }
  const row = (r) => { let t = ""; for (let c = g.c1; c <= g.c2; c++) t += cellMark(S.cells[addr(r, c)]) + "\u0001"; return t; };
  if (rows > 20000) { let all = ""; for (let r = g.r1; r <= g.r2; r++) all += markOf(row(r)); return `*${markOf(all)}:${rows}`; }
  let out = "";
  for (let r = g.r1; r <= g.r2; r++) out += markOf(row(r));
  return out;
}
// The cells of a source changed since its last reading, by anyone, in any way (typed, sorted, an agent's): as A1
// addresses, a row's range when all of its cells changed, or the source's range when rows went in or out. Past 5,000
// cells, in a row that changed, the ones that aren't what values (a reading now) has. [] for one read before there were
// marks.
export function changedSince(S, x, values = null) {
  if (!x?.seen) return [];
  const g = parseRange(x.range), now = rowMarks(S, g), cols = g.c2 - g.c1 + 1;
  if (now === x.seen) return [];
  if (x.seen.startsWith("*") || now.length !== x.seen.length || now[0] !== x.seen[0]) return [x.range];
  const out = [], cells = now[0] === "c";
  for (let i = cells ? 1 : 0, r = g.r1; r <= g.r2; r++) {
    const odd = [];
    if (cells) { for (let c = g.c1; c <= g.c2; c++, i += 3) if (now.slice(i, i + 3) !== x.seen.slice(i, i + 3)) odd.push(addr(r, c)); }
    else {
      const same = now.slice(i, i + 5) === x.seen.slice(i, i + 5);
      i += 5;
      if (same) continue;
      const want = values?.[r - g.r1];
      for (let c = g.c1; c <= g.c2; c++) { const v = S.cells[addr(r, c)]?.v, w = want?.[c - g.c1]; if (!want || String(v ?? "") !== String(w ?? "")) odd.push(addr(r, c)); }
      if (!odd.length) odd.length = cols;
    }
    if (!odd.length) continue;
    out.push(...(odd.length < cols ? odd : [rangeText({ r1: r, c1: g.c1, r2: r, c2: g.c2 })]));
  }
  return out.length ? out : [x.range];
}
export function changedText(list) {
  const names = list.length > 3 ? `${list.slice(0, 2).join(", ")} and ${list.length - 2} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
  return `${names} ${list.length > 1 ? "were" : "was"} changed here, so it no longer refreshes by itself. Refresh now replaces it.`;
}
// Whether rows or columns were put in between what a source filled: they would be written over too.
export function sourceGrew(x) { const g = parseRange(x.range); return g.c2 - g.c1 + 1 > (x.cols ?? Infinity) || g.r2 - g.r1 > Math.max(x.rows ?? Infinity, 0); }
function asText(old, v) { const { f, ...rest } = old || {}; return { ...rest, v }; }
// was: the source as it is, when it was filled before.
function fillOp(model, s, op, x, R, was = null) {
  const S = model.sheets[s.id], values = op.values;
  if (!Array.isArray(values) || !values.length || !values.every(Array.isArray)) fail("values is a list of rows, the columns' names first");
  if (values.length * values.reduce((n, r) => Math.max(n, r.length), 0) > 500000) fail("at most 500,000 cells at once");
  if (op.time != null && Number.isNaN(Date.parse(op.time))) fail("time is when it was read, like 2026-12-19T10:00:00Z");
  // a new one has no cell of its own yet: what stands where it starts counts too
  // a reading that started by itself writes over nothing somebody changed in the range since the last one (the server
  // decides, as it writes: two tabs in any order); a person's Refresh now does
  // since: when it was last read as the page that read it by itself saw it. Read meanwhile by another page (the hosted
  // site's one reading for all is kept per server): that reading is in, and this one goes with its rows put in, all of it.
  if (op.auto && was && op.since !== undefined && (was.at ?? null) !== op.since) fail("it was read meanwhile, by another page that has the sheet open");
  if (op.auto && was) { const changed = changedSince(S, was, values); if (changed.length) fail(changedText(changed)); }
  const g = parseRange(x.range), own = was ? g : { ...g, r2: g.r1 - 1 }, { to, hit } = fillOver(S, values, own);
  if (to.r2 >= MAX_ROWS || to.c2 >= MAX_COLS) fail("that runs off the sheet");
  if (hit.length && !op.over) fail(`${hit.length === 1 ? `cell ${hit[0]} holds` : `${hit.length} cells (${hit.slice(0, 6).join(", ")}${hit.length > 6 ? "..." : ""}) hold`} something where this would go. Give another at, or, when the user agrees, send it again with over: true`);
  if (was && !op.over && sourceGrew(was)) fail(`rows or columns were added inside ${was.range} since it was filled, and filling it again would write over them. When the user agrees, send it again with over: true`);
  for (const y of S.sources || []) if (y.id !== x.id) { const h = parseRange(y.range); if (h.r1 <= to.r2 && h.r2 >= to.r1 && h.c1 <= to.c2 && h.c2 >= to.c1) fail(`it would run into ${y.range}, which fills from ${y.url || y.name}`); }
  const merge = (S.merges || []).find((m) => { const h = parseRange(m); return h.r1 <= to.r2 && h.r2 >= to.r1 && h.c1 <= to.c2 && h.c2 >= to.c1; });
  if (merge) fail(`the merged cells ${merge} are in the way; unmerge them first`);
  const read = op.raw ? null : readColumns(values.slice(1), model.book.locale), is = (r, c) => (read && r > to.r1 ? read.rows[r - to.r1 - 1][c - to.c1] : null);
  forRange(to, (r, c, a) => {
    const val = values[r - to.r1][c - to.c1] ?? null, old = S.cells[a], known = is(r, c);
    if (val !== null && typeof val === "object") fail("a value is a number, text, true/false or null");
    // a column's name is text, and what comes from elsewhere is never a formula of this sheet
    const nc = typeof val === "string" && val && (op.raw || r === to.r1 || /^['=]/.test(val) || (known && typeof known === "object" && typeof known.v === "string")) ? asText(old, val) : known && typeof known === "object" && !keepsText(old) ? withRead(bareCell(old), known) : cellFromValue(old, val, { locale: model.book.locale });
    if (JSON.stringify(nc) !== JSON.stringify(old)) setCell(model, s.id, a, nc, R);
  });
  if (was) forRange(g, (r, c, a) => { const old = S.cells[a]; if (inRange(to, r, c) || !hasContent(old)) return; const { v, f, ...rest } = old; setCell(model, s.id, a, rest, R); });
  // filled again with more rows: what named all of them names the new ones too
  if (was && to.r2 > g.r2) growUnder(model, s.id, new Map([[g.r2 + 1, null]]), R, new Set(Array.from({ length: to.r2 - g.r2 }, (_, i) => g.r2 + 1 + i)), to.r2);
  R.meta(s.id);
  const range = rangeText(to), next = { ...x, range, at: op.time ? new Date(op.time).toISOString() : new Date().toISOString(), rows: values.length - 1, cols: to.c2 - to.c1 + 1, seen: rowMarks(S, to) };
  if (was) for (const t of S.tables) if (t.range === was.range && to.r2 > to.r1 && !S.tables.some((y) => { const h = y !== t && parseRange(y.range); return h && h.r1 <= to.r2 && h.r2 >= to.r1 && h.c1 <= to.c2 && h.c2 >= to.c1; })) t.range = range;
  S.sources = was ? S.sources.map((y) => (y.id === x.id ? next : y)) : [...(S.sources || []), next];
  return read?.said || [];
}
const keepsText = (c) => !!c && (c.fmt === "@" || ["checkbox", "dropdown", "person"].includes(c.type));
const bareCell = (c) => { const { f, ...rest } = c || {}; return rest; };

function viewOp(model, op) {
  const s = sheetOf(model, op.sheet), S = model.sheets[s.id], list = S.views || [], k = String(op.view ?? "").toLowerCase();
  const v = list.find((x) => x.id === op.view) || list.find((x) => x.name.toLowerCase() === k);
  if (!v) fail(notHere(model, s, "view", "views", op.view, list.map((x) => `${x.id} (${x.name})`)));
  return { s, S, v };
}
function viewName(S, name, own) {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!n) fail("a view has a name");
  if ((S.views || []).some((v) => v !== own && v.name.toLowerCase() === n.toLowerCase())) fail(`there is a view called ${n} already`);
  return n;
}
// The tables of a view.add or view.update: given as a view holds them, or one table's filters, query and sort.
function viewTables(model, op, was) {
  if (op.tables != null) {
    const wrong = wrongPart("views", "", { name: "", tables: op.tables });
    if (wrong || JSON.stringify(op.tables).length > 200000) fail(wrong || "that view is too big");
    return clone(op.tables);
  }
  if (op.filters == null && op.query == null && op.sort == null) return was;
  const { t, s, g } = tableOp(model, op, true), x = { ...was[t.id] };
  const col = (v) => colName(colIn(model, s.id, g, v, "col", "the table"));
  if (op.filters != null) {
    if (!Array.isArray(op.filters)) fail("filters is a list: [{col: \"B\", values: [\"Open\"]}]");
    x.filters = Object.fromEntries(op.filters.map((f) => [col(f?.col), filterFrom(f)]));
  }
  if (op.query != null) { if (op.query) x.query = String(op.query).slice(0, 200); else delete x.query; }
  if (op.sort != null) { if (!Array.isArray(op.sort)) fail("sort is a list: [{col: \"B\", desc: true}]"); x.sort = op.sort.map((k) => ({ col: col(k?.col), ...(k.desc ? { desc: true } : {}) })); }
  return { ...was, [t.id]: x };
}

// ---------- groups of rows or columns that fold

// The groups of one axis after n levels more (or less) on the lines a to b: those that still cover what they did keep
// their id and whether they are closed.
function regroup(groups, axis, a, b, n, id) {
  const k = axis === "rows" ? ["r1", "r2"] : ["c1", "c2"], own = groups.filter((g) => axisOf(g.range) === axis).map((g) => { const x = parseRange(g.range); return { g, a: x[k[0]], b: x[k[1]] }; });
  const cuts = [...new Set([a, b + 1, ...own.flatMap((o) => [o.a, o.b + 1])])].sort((x, y) => x - y);
  const level = cuts.slice(0, -1).map((at) => Math.max(0, own.filter((o) => at >= o.a && at <= o.b).length + (at >= a && at <= b ? n : 0)));
  if (Math.max(0, ...level) > 7) fail("groups go seven levels deep");
  const runs = [];
  for (let d = 1; d <= Math.max(0, ...level); d++) for (let i = 0; i < level.length; i++) if (level[i] >= d) { let j = i; while (j + 1 < level.length && level[j + 1] >= d) j++; runs.push({ a: cuts[i], b: cuts[j + 1] - 1 }); i = j; }
  const left = new Set(own), take = (r, fits) => { if (r.g) return; for (const o of left) if (fits(o, r)) { r.g = o.g; left.delete(o); return; } };
  for (const r of runs) take(r, (o) => o.a === r.a && o.b === r.b);
  for (const r of runs) take(r, (o) => o.a <= r.b && o.b >= r.a);
  const text = (r) => (axis === "rows" ? `${r.a + 1}:${r.b + 1}` : `${colName(r.a)}:${colName(r.b)}`), now = new Map(runs.filter((r) => r.g).map((r) => [r.g, text(r)]));
  const out = groups.filter((g) => axisOf(g.range) !== axis || now.has(g)).map((g) => (now.has(g) && now.get(g) !== g.range ? { ...g, range: now.get(g) } : g));
  for (const r of runs) if (!r.g) out.push({ id: freeId(out.concat(groups), id), range: text(r) });
  return out;
}
function groupOp(model, op, R, axis, n) {
  const s = sheetOf(model, op.sheet), S = model.sheets[s.id], rows = axis === "rows";
  const at = rows ? rowOf(op.at) : colOf(op.at), end = at + posInt(op.count) - 1;
  if (end >= (rows ? MAX_ROWS : MAX_COLS) - 1 && at === 0) fail(`leave one of the ${rows ? "rows" : "columns"} out of the group`);
  if (end >= (rows ? MAX_ROWS : MAX_COLS)) fail(`there are only ${rows ? MAX_ROWS + " rows" : MAX_COLS + " columns"}`);
  const groups = regroup(S.groups || [], axis, at, end, n, idOr(op.id, "g"));
  R.meta(s.id);
  S.groups = groups;
  return { groups: groups.filter((g) => axisOf(g.range) === axis) };
}
function foldOp(model, op, R, axis) {
  const s = sheetOf(model, op.sheet), S = model.sheets[s.id], rows = axis === "rows", [k1, k2] = rows ? ["r1", "r2"] : ["c1", "c2"];
  const list = (S.groups || []).filter((g) => axisOf(g.range) === axis).map((g) => ({ g, x: parseRange(g.range) })), closed = op.closed !== false;
  let hit = list;
  if (op.group != null) hit = list.filter((o) => o.g.id === op.group || o.g.range === op.group);
  else if (op.at != null) {
    const a = rows ? rowOf(op.at) : colOf(op.at), b = a + posInt(op.count) - 1;
    hit = list.filter((o) => o.x[k1] <= b && o.x[k2] >= a);
    if (op.count == null) hit = hit.filter((o) => !!o.g.closed !== closed).sort((p, q) => p.x[k2] - p.x[k1] - (q.x[k2] - q.x[k1])).slice(0, 1);
  }
  if (!hit.length && (op.group != null || !list.length)) fail(`no group ${op.group != null ? JSON.stringify(op.group) : `of ${rows ? "rows" : "columns"}`}; the groups are ${list.map((o) => `${o.g.id} (${o.g.range})`).join(", ") || "none"}`);
  const on = new Set(hit.map((o) => o.g));
  R.meta(s.id);
  S.groups = S.groups.map((g) => { if (!on.has(g) || !!g.closed === closed) return g; const { closed: _, ...x } = g; return closed ? { ...x, closed: true } : x; });
}
// The rows or columns (0-based) in closed groups. mine: what this page folds for itself (a reader's), {<group id>: closed}.
export function foldedLines(sheet, axis, mine = null) {
  const out = new Set();
  for (const g of sheet?.groups || []) {
    if (axisOf(g.range) !== axis || !(mine?.[g.id] ?? g.closed)) continue;
    const x = parseRange(g.range);
    for (let i = axis === "rows" ? x.r1 : x.c1; i <= (axis === "rows" ? x.r2 : x.c2); i++) out.add(i);
  }
  return out;
}

function moveOp(model, op, R, axis) {
  const s = sheetOf(model, op.sheet), rows = axis === "rows", last = rows ? MAX_ROWS : MAX_COLS, count = posInt(op.count);
  const at = rows ? rowOf(op.at) : colOf(op.at), to = op.to === last + 1 ? last : rows ? rowOf(op.to, "to") : colOf(op.to, "to");
  if (at + count > last) fail(`there are only ${last} ${rows ? "rows" : "columns"}`);
  if (to >= at && to <= at + count) return { sheet: s.id, at: op.at };
  shiftSheet(model, s.id, axis, at, count, R, { to });
  const now = shiftIndex(at, at, count, to);
  if (op.widen && rows) widenTotals(model, s, now, count, R);      // dragged right above a total: it counts them
  return { sheet: s.id, at: rows ? now + 1 : colName(now) };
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
    // a height or width typing or an agent gave (fit) follows what is in it later; one set by hand stays
    if (key === "w" || key === "h") { if (op.fit && val != null) o.fit = true; else delete o.fit; }
    if (Object.keys(o).length) bag[k] = o; else delete bag[k];
  }
}

function tableOp(model, op, filters = false) {
  const s = sheetOf(model, op.sheet);
  const S = model.sheets[s.id];
  let t = S.tables.find((x) => x.id === op.table || (x.name && op.table && x.name.toLowerCase() === String(op.table).toLowerCase()));
  if (!t && op.table == null && op.at) { const p = addrOf(op.at); t = tableAt(S, p.r, p.c); }
  if (!t && op.table == null && S.tables.length === 1) t = S.tables[0];
  if (!t) fail(`${notHere(model, s, "table", "tables", op.table, S.tables.map((x) => `${x.id} (${x.range})`))}${filters && !model.book.sheets.some((x) => model.sheets[x.id]?.tables?.length) ? "; a filter works on a table: table.add makes one" : ""}`);
  return { s, S, t, g: parseRange(t.range) };
}

function cleanName(n) {
  const v = String(n ?? "").replace(/\s+/g, " ").trim();
  if (!v) fail("A tab needs a name");
  if (v.length > 100) fail("A tab's name is at most 100 characters");
  if (/[\\/?*[\]:]/.test(v)) fail("A tab's name can't have \\ / ? * [ ] or :");
  return v;
}
function uniqueName(model, name) {
  let n = name, k = 2;
  while (model.book.sheets.some((s) => s.name.toLowerCase() === n.toLowerCase())) n = `${name} ${k++}`;
  return n;
}
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// The last row of a block's data, leaving out rows at the bottom that sum up (or average, count...) the rows above: a row
// with a formula over two or more of the rows above in its own column, or over another column when the row has no number of
// its own. Data are: a running total (=C2+B3), and a range that goes along with the rows, so that the cell right above
// has the same one a row higher, or ending a row higher (the average of the months before this one).
// Sorting keeps total rows at the bottom; charts leave them out.
export function lastDataRow(sheet, g, r1 = g.r1) {
  const at = (r, c) => sheet.cells?.[addr(r, c)];
  const over = (r, c) => { const f = at(r, c)?.f; if (!f) return []; try { return refsIn(f).filter((x) => !x.sheet && x.range.r2 > x.range.r1 && x.range.r1 >= r1 && x.range.r2 < r && x.range.c1 <= g.c2 && x.range.c2 >= g.c1).map((x) => x.range); } catch { return []; } };
  const word = (r, c) => /^[=\s]*([A-Z.]*)/i.exec(at(r, c)?.f || "")[1].toUpperCase();
  const along = (a, r, c) => word(r, c) === word(r - 1, c) && over(r - 1, c).some((b) => b.c1 === a.c1 && b.c2 === a.c2 && b.r2 === a.r2 - 1 && (b.r1 === a.r1 || b.r1 === a.r1 - 1));
  let r2 = g.r2;
  while (r2 > r1) {
    let sums = false, beside = false, typed = false;
    for (let c = g.c1; c <= g.c2 && !sums; c++) {
      if (typeof at(r2, c)?.v === "number" && !at(r2, c).f) typed = true;
      const xs = over(r2, c).filter((a) => !along(a, r2, c));
      if (xs.some((a) => a.c1 <= c && a.c2 >= c)) sums = true;
      else if (xs.length) beside = true;
    }
    if (!sums && !(beside && !typed)) break;
    r2--;
  }
  return r2;
}

// Rows put in with widen (a person's Insert row) right above a total, or right under the names over the rows it adds up,
// are counted by it: a SUM(B2:B4)
// under them becomes SUM(B2:B5), as someone who adds an order above the Total line means (a sheet program leaves it out
// without a word). Only a range of two or more rows in the formula's own column that ends right above the new rows, with
// nothing but empty cells between them and the formula, or that starts right under them below a row without a number.
// =B2+B3+B4 is a total too, of cells next to each other: lines put in (count at at, k: "r" or "c") between them or right
// before it are added in their place. -> the ones they were put in right before.
function widenPlus(model, s, at, count, k, R) {
  if (R.plain) return [];
  const S = model.sheets[s.id], o = k === "r" ? "c" : "r", next = at + count, place = (p, i) => addr(k === "r" ? i : p.r, k === "r" ? p.c : i), ends = [], taken = new Set(), all = [...knownOf(S.cells).formulas], into = (q) => q?.[k] >= at && q[k] < next;
  // (lines dragged here that are all another formula beside them adds up or reads stay its own: none counts them)
  if (all.some((a) => plusCells(S.cells[a].f).every((q) => q?.[o] === parseAddr(a)[o] && into(q)))) return [];
  for (const a of all) {
    const cell = S.cells[a], p = parseAddr(a);
    if (!PLUS_SUM.test(cell.f)) continue;
    const was = plusCells(cell.f).map((q) => (q?.[o] === p[o] ? q[k] - (q[k] < at ? 0 : count) : NaN)), end = was.at(-1) === at - 1;
    // (a row dragged is in it already where it was one of these)
    if (plusCells(cell.f).some(into) || !was.every((v, i) => v === was[0] + i) || was[0] >= at || was.at(-1) < at - 1) continue;
    // (not a line that reads others of this column: a total, dragged in among the rows, is none of them)
    const own = (f) => refsIn(f).some(({ sheet, range: g }) => sheet == null && g && g[`${o}1`] <= p[o] && g[`${o}2`] >= p[o]);
    if (Array.from({ length: count }, (_, i) => S.cells[place(p, at + i)]?.f).some((f) => f && own(f))) continue;
    if (end) { let i = next; while (i < p[k] && !hasContent(S.cells[place(p, i)])) i++; if (i !== p[k]) continue; ends.push(a); }
    setCell(model, s.id, a, { ...cell, f: `=${Array.from({ length: was.length + count }, (_, i) => place(p, was[0] + i)).join("+")}` }, R); taken.add(p[o]).add(a);
  }
  // a line dragged from another total's rows leaves that one, as it leaves a SUM: counted by both it was twice in what adds them up
  if (taken.size) for (const a of all) {
    const cell = S.cells[a], p = parseAddr(a), l = plusCells(cell.f), stay = l.filter((q) => !into(q));
    if (taken.has(p[o]) && !taken.has(a) && plusLine(cell.f, p) === o && stay.length < l.length) setCell(model, s.id, a, { ...cell, f: `=${stay.map((q) => addr(q.r, q.c)).join("+")}` }, R);
  }
  return ends;
}
function widenTotals(model, s, at, count, R) {
  const S = model.sheets[s.id], counts = widenPlus(model, s, at, count, "r", R), next = at + count, name = s.name.toLowerCase(), tops = new Set();
  // a range of two rows or more on this tab, its first and last row's ends
  const span = (t, own) => {
    if (t.kind !== "range" || t.parts.length !== 2 || String(t.sheet ?? own).toLowerCase() !== name || t.parts.some((z) => z.c == null || z.r == null)) return null;
    const [lo, hi] = t.parts[0].r <= t.parts[1].r ? t.parts : [t.parts[1], t.parts[0]];
    return hi.r > lo.r ? { lo, hi } : null;
  };
  const put = (t, q, r) => refTokenText({ ...t, parts: t.parts.map((z) => (z === q ? { ...z, r } : z)) });
  // the total itself, dragged up there: it reads what is under it, and is no row to add up
  const heads = new Map(), itself = (c) => { if (!heads.has(c)) heads.set(c, Array.from({ length: count }, (_, i) => S.cells[addr(at + i, c)]?.f).some((f) => f && refsIn(f).some(({ sheet, range: g }) => sheet == null && g && g.r1 <= next && g.r2 >= next && g.c1 <= c && g.c2 >= c))); return heads.get(c); };
  for (const a of [...knownOf(S.cells).formulas]) {
    const cell = S.cells[a], p = parseAddr(a);
    if (p.r < next) continue;
    let from = null;
    rewriteRefs(cell.f, (t) => {
      const q = span(t, s.name), above = S.cells[addr(at - 1, p.c)];
      if (!q || Math.min(q.lo.c, q.hi.c) > p.c || Math.max(q.lo.c, q.hi.c) < p.c) return;
      if (q.hi.r === at - 1) { for (let r = next; r < p.r; r++) if (hasContent(S.cells[addr(r, p.c)])) return; from = q.lo.r; }
      else if (q.lo.r === next && at > 0 && ((typeof above?.v !== "number" && above?.f == null) || nameAt(S, at - 1, p.c)) && !itself(p.c)) tops.add(q.hi.r);
    });
    if (from == null) continue;
    counts.push(a);
    // (with the ranges beside it that it reads by the same rows: SUMIF(E2:E9,"x",F2:F9))
    setCell(model, s.id, a, { ...cell, f: rewriteRefs(cell.f, (t) => { const q = span(t, s.name); return q && q.hi.r === at - 1 && q.lo.r === from ? put(t, q.hi, next - 1) : undefined; }) }, R);
  }
  // right under the names: what began at the old first row and ends where that total does begins at the new one, everywhere
  // (not the last of a running sum)
  if (tops.size) {
    const first = (f, own, p = null) => rewriteRefs(f, (t) => { const q = span(t, own); return q && q.lo.r === next && tops.has(q.hi.r) && p?.r !== q.hi.r ? put(t, q.lo, at) : undefined; });
    const text = (x) => { const g = parseRange(x); return g && g.r1 === next && tops.has(g.r2) ? rangeText({ ...g, r1: at }) : x; };
    for (const x of model.book.sheets) for (const a of [...knownOf(model.sheets[x.id]?.cells || {}).formulas]) { const cell = model.sheets[x.id].cells[a], f = first(cell.f, x.name, x === s ? parseAddr(a) : null); if (f !== cell.f) setCell(model, x.id, a, { ...cell, f }, R); }
    if (S.cf?.some((f) => text(f.range) !== f.range)) { R.meta(s.id); S.cf = S.cf.map((f) => ({ ...f, range: text(f.range) })); }
    for (const [n, ref] of Object.entries(model.book.names)) { const now = shiftName(ref, model, s.name, text, (f) => first(f, model.book.sheets[0].name)); if (now && now !== ref) { R.book(); model.book.names[n] = now; } }
  }
  return [...new Set(counts)];
}

// Whether the name at (r, c) is the next after the ones before it: Mar after Jan and Feb, Week 3, 2027.
export function goesOn(S, r, c, locale) {
  const at = (i) => S.cells[addr(r, i)], v = at(c)?.v, same = (x) => (typeof v === "string" ? String(x).toLowerCase() === v.trim().toLowerCase() : x === v);
  return hasContent(at(c)) && [2, 1].some((n) => { const src = Array.from({ length: n }, (_, i) => at(c - n + i)); if (c < n || !src.every(hasContent)) return false; const [x] = seriesFrom(src, 1, locale); return !x.copy && same(x.cell?.v); });
}
// Columns put in with widen (a person's Insert column) right before each row's total (=SUM(B2:C2) beside them): a month
// more. The totals take them in, and so does what reads these rows up to the column before them: an average, a chart, the
// colours, a table, a name, a sum on another tab. The new ones have the last one's formats, and its style where
// the one before it has the same. rows: [first, last] of a table a month was typed beside, whatever totals it has: the
// total under the last column goes on under it (under one put in, with its first number: fillAcross).
const sumsOver = (f, r, c) => { const l = refsIn(f), own = ({ range: g }) => g && g.c1 === c && g.c2 === c && g.r2 < r; return l.some((x) => own(x) && x.range.r2 > x.range.r1) || (l.length > 1 && l.every(own)); };
// The first numbers written ([[r, c]]; before: rowsBefore) in a column their rows' totals count along with the one before
// it: the total under that one goes on under it. (Not with a later number: one cleared stays away.) -> the cells that got one
function fillAcross(model, sid, cells, before, R) {
  if (R.plain) return [];
  const S = model.sheets[sid], out = [], tried = new Set(), mine = new Set(cells.map(([r, c]) => addr(r, c)));
  for (const [r, c] of cells) {
    if (c < 1 || tried.has(c) || typeof S.cells[addr(r, c)]?.v !== "number") continue;
    tried.add(c);
    if (before.get(r)?.has(c)) continue;
    // (=SUM(B2:C2), =B2+C2; not Qty times Price)
    const both = (f) => { const l = refsIn(f).filter((x) => x.sheet == null && x.range?.r1 === r && x.range.r2 === r).map((x) => x.range), has = (k) => l.some((g) => g.c1 <= k && g.c2 >= k); return l.some((g) => g.c1 < c && g.c2 >= c) || (/^=[\w\s$+]+$/.test(f) && has(c - 1) && has(c)); };
    if (!Array.from({ length: 40 }, (_, i) => S.cells[addr(r, c + 1 + i)]?.f).some((f) => f && both(f))) continue;
    // (the subtotal of its part, and the total under the parts)
    for (let t = r + 1, hit = [r]; t < r + 500; t++) {
      const x = S.cells[addr(t, c - 1)], a = addr(t, c);
      if (!x?.f || !sumsOver(x.f, t, c - 1)) continue;
      const own = refsIn(x.f).map((y) => y.range).filter(Boolean), top = Math.min(...own.map((g) => g.r1));
      if (!own.some((g) => hit.some((h) => g.r1 <= h && g.r2 >= h))) continue;
      hit.push(t);
      // (nor in a row of totals written along with it: as it was written)
      if (before.has(t) || hasContent(S.cells[a]) || !Array.from({ length: t - top }, (_, i) => addr(top + i, c)).every((y) => mine.has(y) || typeof S.cells[y]?.v !== "number")) continue;
      setCell(model, sid, a, { ...(x.fmt ? { fmt: x.fmt } : {}), ...S.cells[a], f: moveFormula(x.f, 0, 1) }, R); out.push(a);
    }
  }
  return out;
}
function widenAcross(model, s, at, count, R, rows = null) {
  const S = model.sheets[s.id], name = s.name.toLowerCase(), end = at - 1, next = at + count, grew = [], filled = [];
  const here = (sheet, own) => String(sheet ?? own).toLowerCase() === name, ends = (g) => !!g && g.c2 === end && g.c1 < end;
  const bare = (p) => { for (let c = next; c < p.c; c++) if (hasContent(S.cells[addr(p.r, c)])) return false; return true; };
  const counts = (r) => { lo = Math.min(lo, r); hi = Math.max(hi, r); };
  let [lo, hi] = rows || [Infinity, -1];
  if (!rows) for (const a of widenPlus(model, s, at, count, "c", R)) { counts(parseAddr(a).r); grew.push({ kind: "formula", sheet: s.name, at: a }); }
  if (!rows) for (const a of knownOf(S.cells).formulas) {
    const p = parseAddr(a);
    if (p.c < next || !bare(p)) continue;
    rewriteRefs(S.cells[a].f, (t) => { const g = t.kind === "range" && here(t.sheet, s.name) ? refRange(t) : null; if (ends(g) && g.r1 === p.r && g.r2 === p.r) counts(p.r); });
  }
  if (hi < 0) return;
  // (the names over these rows, and a line of totals under them)
  const grows = (g) => ends(g) && g.r1 >= lo - 1 && g.r2 <= hi + 1;
  const text = (x) => { const g = parseRange(x); return grows(g) ? rangeText({ ...g, c2: next - 1 }) : x; };
  // (not a running sum in the columns themselves)
  const formula = (f, own, p = null) => rewriteRefs(f, (t) => {
    const g = t.kind === "range" && here(t.sheet, own) ? refRange(t) : null;
    if (!grows(g) || (p && p.c <= end && p.r >= g.r1 && p.r <= g.r2)) return;
    const parts = t.parts.map((x) => ({ ...x })); parts[parts[0].c > parts[1].c ? 0 : 1].c = next - 1;
    return refTokenText({ ...t, parts });
  });
  for (const x of model.book.sheets) for (const a of [...knownOf(model.sheets[x.id]?.cells || {}).formulas]) {
    const cell = model.sheets[x.id].cells[a], p = x === s ? parseAddr(a) : null;
    const f = formula(cell.f, x.name, p);
    if (f !== cell.f) { setCell(model, x.id, a, { ...cell, f }, R); grew.push({ kind: "formula", sheet: x.name, at: a }); }
  }
  R.meta(s.id);
  for (const [k, kind] of [["tables", "table"], ["cf", "colours"]]) S[k] = (S[k] || []).map((x) => { const range = text(x.range); if (range === x.range) return x; grew.push({ kind, name: x.name || "", range }); return { ...x, range }; });
  eachChart(model, R, (ch, x) => { const n = shiftChart(ch, (k) => here(k, x.name), "cols", at, count, text); if (n !== ch) grew.push({ kind: "chart", title: ch.title || "" }); return n; });
  for (const [n, ref] of Object.entries(model.book.names)) { const now = shiftName(ref, model, s.name, text, (f) => formula(f, model.book.sheets[0].name)); if (now && now !== ref) { R.book(); model.book.names[n] = now; grew.push({ kind: "name", name: n }); } }
  for (let r = Math.max(0, lo - 1); r <= hi + 1; r++) {
    const x = S.cells[addr(r, end)], y = S.cells[addr(r, end - 1)];
    if (!x) continue;
    const under = !!rows && x.f && (!y?.f || moveFormula(y.f, 0, 1) === x.f) && sumsOver(x.f, r, end);
    const look = { ...(x.fmt && (x.f || typeof x.v === "number") ? { fmt: x.fmt } : {}), ...(x.s && JSON.stringify(x.s) === JSON.stringify(y?.s) ? { s: x.s } : {}) };
    for (let c = at; c < next; c++) {
      const z = S.cells[addr(r, c)], sum = under && !hasContent(z);
      if (sum) filled.push(addr(r, c));
      if (sum || look.fmt || look.s) setCell(model, s.id, addr(r, c), { ...look, ...z, ...(sum ? { f: moveFormula(x.f, 0, c - end) } : {}) }, R);
    }
  }
  const moved = rows ? null : R.lastShift?.();
  if (moved && moved.axis === "cols" && moved.at === at && moved.count === count) moved.grew = [lo - 1, hi + 1];      // (for what somebody typed meanwhile: takeInRows)
  return { sheet: s.id, cols: Array.from({ length: count }, (_, i) => at + i), grew, filled };
}

// Rows a person put in take the number formats of the row above, as in any spreadsheet: a number typed in a row put in
// above a total shows € like the rest of its column. Only where that cell holds a number (so names over the rows give
// nothing); the row under them when the one above has none. They have the kind of cell of their column too (an empty tick
// box between two others, a dropdown with its options), and the look the rows above and under them share.
function formatsAbove(model, s, at, count, R) {
  const S = model.sheets[s.id], up = new Map(), down = new Map();
  for (const [a, cell] of Object.entries(S.cells)) { const p = parseAddr(a); if (p.r === at - 1) up.set(p.c, cell); else if (p.r === at + count) down.set(p.c, cell); }
  const of = (row) => [...row].filter(([, x]) => x.fmt && (typeof x.v === "number" || x.f != null)).map(([c, x]) => [c, x.fmt]);
  let src = of(up);
  if (!src.length) src = of(down);
  const give = new Map(src.map(([c, fmt]) => [c, { fmt }]));
  for (const c of new Set([...up.keys(), ...down.keys()])) {
    const a = up.get(c), b = down.get(c), kind = kindOf(S, a?.type ? a : b, at, c), look = {};
    if (a?.s && b?.s) for (const k of Object.keys(a.s)) if (JSON.stringify(a.s[k]) === JSON.stringify(b.s[k])) look[k] = a.s[k];
    if (kind || Object.keys(look).length) give.set(c, { ...give.get(c), ...kind, ...(Object.keys(look).length ? { s: look } : {}) });
  }
  for (const [c, x] of give) for (let r = at; r < at + count; r++) { const a = addr(r, c), was = S.cells[a]; if (!was || Object.keys(x).some((k) => was[k] == null)) setCell(model, s.id, a, { ...clone(x), ...(was || {}) }, R); }
}
// A row written right under the data, with nothing in it before, has its columns' kinds of cell as well: the next line of a
// to-do list its tick box. Not a total under them.
function kindsUnder(model, sid, rows, written, R) {
  const S = model.sheets[sid], at = (r, c) => S.cells[addr(r, c)], all = [];
  for (const [r, had] of rows) if (!had?.size) { let k = r; do all.push(k); while (written.has(++k) && !rows.has(k)); }
  for (const r of all.sort((a, b) => a - b)) {
    const mine = [...(filledIn(S, new Map([[r, null]])).get(r) || [])], c0 = mine.find((c) => hasContent(at(r - 1, c)));
    if (c0 == null) continue;
    let a = c0, b = c0;
    while (a > 0 && hasContent(at(r - 1, a - 1))) a--;
    while (b < c0 + 200 && hasContent(at(r - 1, b + 1))) b++;
    let sum = null;
    for (let c = a; c <= b; c++) {
      const now = at(r, c), x = !now?.type && !now?.f && kindOf(S, at(r - 1, c), r, c);
      if (!x || (sum ??= totalRow(S, r, a, b, { typing: true }))) continue;
      // (what is there already stays as it is: a word in a column of tick boxes is no tick box)
      const v = now?.v ?? null, fits = v == null || v === "" || (x.type === "checkbox" ? typeof v === "boolean" : x.type === "dropdown" ? (x.options || []).some((o) => String(o?.label ?? o) === String(v)) : x.type === "person" ? typeof v === "string" : false);
      if (fits) setCell(model, sid, addr(r, c), { ...x, ...(now || {}), ...(v == null || v === "" ? (x.v == null ? {} : { v: x.v }) : {}) }, R);
    }
  }
}
// The kind of cell a new row at r has in column c, as the row beside it (like) has there: its type, a dropdown's options,
// an empty tick box. A list that stands over the cell (sheet-check.js) makes it a dropdown by itself, once filled in.
function kindOf(S, like, r, c) {
  if (!like?.type || like.f) return null;
  if (like.type === "dropdown" && (S.cf || []).some((f) => { const g = f.rule?.kind === "list" && parseRange(f.range); return g && inRange(g, r, c); })) return null;
  return { type: like.type, ...(like.options ? { options: like.options } : {}), ...(like.type === "checkbox" ? { v: false } : {}) };
}

// The block of data around a cell: grown while a row or column next to it holds something.
export function regionAround(sheet, r, c) {
  const has = (rr, cc) => hasContent(sheet.cells[addr(rr, cc)]), at = sheet.cells[addr(r, c)];
  // (rows of empty tick boxes under a list are no rows of it, unless it is one of those that is asked about)
  const row = hasContent(at) && emptyBox(at) ? has : (rr, cc) => holds(sheet.cells[addr(rr, cc)]);
  const g = { r1: r, c1: c, r2: r, c2: c };
  // a side: the line looked at and how much of it is known to be empty, so a long block is gone through once
  const side = (cell) => {
    let at = -1, lo = 0, hi = -1;
    return (line, a, b) => {
      if (line < 0) return false;
      if (line !== at) { at = line; lo = a; hi = a - 1; }
      for (let i = a; i <= b; i++) { if (i >= lo && i <= hi) { i = hi; continue; } if (cell(line, i)) return true; }
      lo = Math.min(lo, a); hi = Math.max(hi, b);
      return false;
    };
  };
  const up = side(row), down = side(row), left = side((cc, rr) => has(rr, cc)), right = side((cc, rr) => has(rr, cc));
  for (let grew = true; grew;) {
    grew = false;
    if (up(g.r1 - 1, Math.max(0, g.c1 - 1), g.c2 + 1)) { g.r1--; grew = true; }
    if (down(g.r2 + 1, Math.max(0, g.c1 - 1), g.c2 + 1)) { g.r2++; grew = true; }
    if (left(g.c1 - 1, Math.max(0, g.r1 - 1), g.r2 + 1)) { g.c1--; grew = true; }
    if (right(g.c2 + 1, Math.max(0, g.r1 - 1), g.r2 + 1)) { g.c2++; grew = true; }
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
  // one of several conditions on the column ("over 100 or under 10")
  if (f.op === "either" && Array.isArray(f.tests)) { const any = f.tests.map(filterTest); return (v, text) => !any.length || any.some((t) => t(v, text)); }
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
        case "eq": return typeof v === "number" ? sameNumber(v, n(f.value)) : String(text ?? "").toLowerCase() === String(f.value ?? "").toLowerCase();
        case "ne": return typeof v === "number" ? !sameNumber(v, n(f.value)) : String(text ?? "").toLowerCase() !== String(f.value ?? "").toLowerCase();
        case "gt": return over(v, n(f.value));
        case "lt": return under(v, n(f.value));
        case "gte": return typeof v === "number" && (v >= n(f.value) || sameNumber(v, n(f.value)));
        case "lte": return typeof v === "number" && (v <= n(f.value) || sameNumber(v, n(f.value)));
        case "between": { const a = n(f.value), b = n(f.value2); return typeof v === "number" && !Number.isNaN(a + b) && !under(v, Math.min(a, b)) && !over(v, Math.max(a, b)); }
      }
      return true;
    });
  }
  return (v, text) => tests.every((t) => t(v, text));
}

// What a view says of a table in the range g: {filters: [[column index, filter]], query, sort: [{c, desc}]}, without the
// columns that are no longer the table's.
export function viewOf(x, g) {
  const own = (k) => { const c = colIndex(k); return c >= g.c1 && c <= g.c2 ? c : -1; };
  return {
    filters: Object.entries(x.filters || {}).map(([k, f]) => [own(k), f]).filter(([c]) => c >= 0), query: x.query || "",
    sort: (x.sort || []).map((k) => ({ c: own(k.col), desc: !!k.desc })).filter((k) => k.c >= 0),
  };
}
// What everyone sees of a table, as a view says it.
export function sharedView(t) {
  const g = parseRange(t.range);
  return { ...(t.filters ? { filters: Object.fromEntries(Object.entries(t.filters).map(([k, f]) => [colName(g.c1 + Number(k)), f])) } : {}), ...(t.query ? { query: t.query } : {}) };
}

// show(sid, r, c) -> {value, text}. Returns the Set of 0-based rows a sheet's filters hide: rows at the bottom of a table
// that add up the ones above stay. view: {tables}, what is seen of
// the tables it names instead of what everyone sees; by default the page's own (sheet.mine), null for everyone's.
// The total rows of a table's rows r0..last: one with a formula that adds up two or more of those rows in its own column,
// or one named a total ("Total", "North total") whose number is the sum of the rows above it (sheet-totals.js; "Total" on a
// fuel receipt is a row like the others). A filter
// neither offers them as values nor hides them, as a spreadsheet's own total row. show(sid, r, c).
export function totalRowsIn(sheet, sid, g, r0, last, show) {
  const out = new Set();
  for (let r = r0; r <= last; r++) {
    let adds = false;
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = sheet.cells[addr(r, c)];
      if (cell?.f && !adds) { try { for (const x of refsIn(cell.f)) { const q = x.range; if (x.sheet == null && q && q.c1 <= c && q.c2 >= c && q.r2 > q.r1 && q.r1 >= r0 && q.r2 <= last && (q.r2 < r || q.r1 > r)) adds = true; } } catch {} }
    }
    if (adds || totalRow(sheet, r, g.c1, g.c2, { value: (y, c) => show(sid, y, c).value })) out.add(r);
  }
  return out;
}
export function filteredRows(sheet, sid, show, view = sheet.mine) {
  const hidden = new Set();
  for (const t of sheet.tables || []) {
    const g = parseRange(t.range), x = view?.tables?.[t.id];
    if (!g || (!x && !t.filters && !t.query)) continue;
    const { filters, query } = viewOf(x || sharedView(t), g);
    if (!filters.length && !query) continue;
    const r0 = g.r1 + (t.header !== false ? 1 : 0);
    const tests = filters.map(([c, f]) => [c, filterTest(f)]);
    const q = query ? String(query).toLowerCase() : null;
    const last = lastDataRow(sheet, g, r0), totals = totalRowsIn(sheet, sid, g, r0, last, show);
    for (let r = r0; r <= last; r++) {
      if (totals.has(r)) continue;
      let ok = true;
      for (const [c, test] of tests) { const s = show(sid, r, c); if (!test(s.value, s.text)) { ok = false; break; } }
      if (ok && q) { ok = false; for (let c = g.c1; c <= g.c2; c++) if (String(show(sid, r, c).text || "").toLowerCase().includes(q)) { ok = true; break; } }
      if (!ok) hidden.add(r);
    }
  }
  return hidden;
}

// rows in the order of their values in the columns keys ([{c, desc}]), the first first: empty ones last either way, and
// equal ones as they were. value(r, c).
export function sortedRows(rows, keys, value) {
  return rows.map((r, i) => ({ r, i, keys: keys.map((k) => value(r, k.c)) })).sort((a, b) => {
    for (let i = 0; i < keys.length; i++) {
      const x = a.keys[i], y = b.keys[i], ex = x == null || x === "", ey = y == null || y === "";
      if (ex !== ey) return ex ? 1 : -1;
      const k = compareValues(x, y);
      if (k) return keys[i].desc ? -k : k;
    }
    return a.i - b.i;
  }).map((x) => x.r);
}
// The order someone sees a sheet's tables in who sorts them for themselves: [{table, at: the first row, rows: the row at
// each place from there}]. No cell moves. A table with a merge over more than one of its rows stays as it is. value(r, c).
export function viewOrder(sheet, value, view = sheet.mine) {
  const out = [];
  for (const t of sheet.tables || []) {
    const x = view?.tables?.[t.id], g = x && parseRange(t.range);
    if (!g) continue;
    const { sort } = viewOf(x, g), span = sortedSpan(sheet, t);
    if (!sort.length || !span) continue;
    const [r1, r2] = span;
    const rows = upTo(r1, r2), order = sortedRows(rows, sort, value);
    if (out.some((o) => o.at <= r2 && o.at + o.rows.length > r1)) continue;    // a row can't follow two tables side by side
    if (order.some((r, i) => r !== rows[i])) out.push({ table: t.id, at: r1, rows: order });
  }
  return out;
}
// The first and last row of a table that sorting it for one person puts in order (total rows stay below), or null.
export function sortedSpan(sheet, t) {
  const g = parseRange(t.range), r1 = g.r1 + (t.header !== false ? 1 : 0), r2 = lastDataRow(sheet, g, r1);
  return r2 <= r1 || sortBlocked(sheet, t) ? null : [r1, r2];
}
// Why a table can't be sorted for one person: the rows move on the screen, and so does all that is beside it on them.
export function sortBlocked(sheet, t) {
  const g = parseRange(t.range), r1 = g.r1 + (t.header !== false ? 1 : 0);
  for (const m of sheet.merges || []) { const x = parseRange(m); if (x.r2 > x.r1 && x.r1 <= g.r2 && x.r2 >= r1) return `the merged cells ${m} run over more than one of its rows`; }
  return sheet.frozen?.rows > r1 && sheet.frozen.rows <= g.r2 ? "some of its rows are frozen" : null;
}
