// OpenRender: Excel workbooks (.xlsx), written and read by our own code. The zip is lib/zip.mjs (node:zlib inflates
// what Excel compresses); the XML is SpreadsheetML, written and read with a few regular expressions.
//
//   xlsx(model, {value(sid, r, c), engine, left}) -> Buffer   every sheet: values, formulas with their cached results, number
//                                                        formats, bold, italic, underline, strikethrough, colours, fills,
//                                                        borders, alignment, wrap, column widths, row heights, merges,
//                                                        frozen panes, hidden sheets, rows and columns, named ranges; with
//                                                        the engine also each chart as an Excel chart (lib/xlsx-charts.mjs)
//                                                        and each pivot table as its values, with a note naming its data;
//                                                        tables are lib/xlsx-tables.mjs, dropdowns and conditional formats
//                                                        lib/xlsx-rules.mjs. left: a list that gets {what, why} for each
//                                                        thing Excel has no place for
//   readXlsx(buffer) -> {book, sheets, left}              the same back: values, formulas, sheets, simple styles, widths,
//                                                        charts, tables, dropdowns, conditional formats; a PIVOT formula
//                                                        opens as a working pivot table. left: what didn't come
//                                                        in (lib/xlsx-left.mjs)
//
// Formulas on their way out and in are lib/xlsx-formulas.mjs. One that spills (SORT, FILTER, =A1:A9*2) goes out as Excel
// writes it: an array formula over the cells it fills, marked dynamic (xl/metadata.xml), with the last values in them.

import { zip, openZip, ZipTooBig } from "./zip.mjs";
import { parse, parseAddr, addr, colName, colIndex, parseRange, moveFormula, rangeText, sheetRef, blocksOf, inBook } from "../viewer/sheet-formula.js";
import { isDateFormat, dateKind, toSerial, formatValue } from "../viewer/sheet-format.js";
import { normalizeBook, emptySheet, mergeAt, filteredRows, groupLevels, foldedLines, groupsFrom, axisOf, DEFAULT_W, DEFAULT_H, printOf } from "../viewer/sheet-ops.js";
import { FErr } from "../viewer/sheet-funcs.js";
import { isPivotFormula } from "../viewer/sheet-pivot.js";
import { pivotsOn } from "../viewer/sheet-ops.js";
import { openPivotTables, openPivotReaders } from "./xlsx-pivots.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { dict } from "../viewer/own.js";
import { writeCharts, readCharts, settleCharts, relsOf, canonXml, REL_DRAWING, CT_DRAWING, CT_CHART } from "./xlsx-charts.mjs";
import { tablesOut, writeTables, readTables, filterGoes, settleFilter, styleLook, REL_TABLE, CT_TABLE } from "./xlsx-tables.mjs";
import { writeRules, withExt, readFormats, readLists, listRules, readChecks, labelsOf, tooLong } from "./xlsx-rules.mjs";
import { fileFormula, fileError, spillsIn, openFormula, notOurs } from "./xlsx-formulas.mjs";
import { isGoogles, openGoogles } from "./xlsx-google.mjs";
import { leftInFile } from "./xlsx-left.mjs";
import { writeNotes, readNotes, writeLinks, readLinks } from "./xlsx-notes.mjs";
import { readSparks, sparkOf, writeSparks } from "./xlsx-spark.mjs";
import { textWidth } from "../viewer/sheet-fit.js";
import { hexOf } from "../viewer/sheet-ink.js";
import { sourceParts } from "./xlsx-back.mjs";
import { MAX_INDENT, isTurn } from "../viewer/sheet-shape.js";

// Characters XML can't hold are dropped.
const esc = (s) => String(s).toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
// A cell's text: at most 32,767 characters, and those XML can't hold as Excel spells them (_x000D_).
const MAX_TEXT = 32767;
const escText = (s) => esc(String(s).slice(0, MAX_TEXT).replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_").replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`));
const unescText = (s) => unesc(s).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const hex = (c) => { const h = c ? hexOf(c) : null; return h && "FF" + h.slice(1).toUpperCase(); };
const BORDER_STYLE = dict({ thin: "thin", medium: "medium", thick: "thick", double: "double", dashed: "dashed", dotted: "dotted" });
// Excel's other lines, as the nearest here
const LINE_IN = dict({ ...BORDER_STYLE, hair: "dotted", mediumDashed: "dashed", dashDot: "dashed", mediumDashDot: "dashed", dashDotDot: "dashed", mediumDashDotDot: "dashed", slantDashDot: "dashed" });
const ACROSS = dict({ left: "left", center: "center", right: "right" }), DOWN = dict({ top: "top", middle: "center", bottom: "bottom" });
const parseLine = (v) => { const [, style, color] = /^(\S*)\s*(.*)$/s.exec(String(v || "").trim()); return { style: BORDER_STYLE[style] || "thin", color: color || "#1f2937" }; };

// ---------- writing

// How a tab prints: its margins (in inches: left, right, top, bottom, header, footer), side, paper, and what stands at the
// top and the foot of every page.
function pageXml(p) {
  const [l, r, t, b, h, f] = p?.margins || [0.7, 0.7, 0.75, 0.75, 0.3, 0.3];
  const setup = p && (p.side || p.fit || p.paper) ? `<pageSetup${p.paper ? ` paperSize="${p.paper}"` : ""}${p.fit ? ` fitToWidth="1" fitToHeight="${p.fit === "page" ? 1 : 0}"` : ""}${p.side ? ` orientation="${p.side}"` : ""}/>` : "";
  return `${p?.center ? `<printOptions${p.center.includes("h") ? ' horizontalCentered="1"' : ""}${p.center.includes("v") ? ' verticalCentered="1"' : ""}/>` : ""}<pageMargins left="${l}" right="${r}" top="${t}" bottom="${b}" header="${h}" footer="${f}"/>${setup}${p?.head || p?.foot ? `<headerFooter>${p.head ? `<oddHeader>${esc(p.head)}</oddHeader>` : ""}${p.foot ? `<oddFooter>${esc(p.foot)}</oddFooter>` : ""}</headerFooter>` : ""}${breaksXml("rowBreaks", p?.pages, 16383)}${breaksXml("colBreaks", p?.across, 1048575)}`;
}
const breaksXml = (tag, at, max) => {
  const l = at ? [...new Set(at.split(",").map((t) => { const g = parseRange(t); return g && (tag === "rowBreaks" ? g.r1 : g.c1); }).filter((n) => n > 0))].sort((a, b) => a - b) : [];
  return l.length ? `<${tag} count="${l.length}" manualBreakCount="${l.length}">${l.map((n) => `<brk id="${n}" max="${max}" man="1"/>`).join("")}</${tag}>` : "";
};

// Whether the lines a tab's groups add up to stand after them: Excel has one answer for all of an axis. (Groups that touch
// are one there, but for the mark on the line before a closed one.)
const totalsAfter = (S, axis) => {
  const l = (S.groups || []).filter((g) => axisOf(g.range) === axis).map((g) => { const x = parseRange(g.range); return { g, a: axis === "rows" ? x.r1 : x.c1, b: axis === "rows" ? x.r2 : x.c2 }; });
  return l.length > 0 && l.every((x) => x.g.after) && !l.some((x) => l.some((y) => y.a === x.b + 1));
};
// Each sheet's name in the file: Excel takes 31 characters, none of []:*?/\\, no quote at either end, and no two alike.
function fileNames(sheets) {
  const out = new Map(), taken = new Set();
  for (const s of sheets) {
    const base = s.name.replace(/[[\]:*?/\\\u0000-\u001f]/g, " ").replace(/^'+|'+$/g, "").trim() || "Sheet";
    let name = /^history$/i.test(base) ? "History 1" : base.slice(0, 31).toWellFormed();
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base.slice(0, 31 - ` ${k}`.length).toWellFormed()} ${k}`;
    taken.add(name.toLowerCase());
    out.set(s.id, name);
  }
  return out;
}
// R, C and R1C1 are addresses to Excel: a sheet called that is quoted, a name can't be.
const LIKE_R1C1 = /^(r\d*|c\d*|r\d*c\d*)$/i;
const fileRef = (name) => (LIKE_R1C1.test(name) ? `'${name}'` : sheetRef(name));
const absolute = (ref) => rangeText(parseRange(ref)).replace(/([A-Z]+)|(\d+)/g, "$$$&");

// A number format as Excel takes it: the words among the digits ("0.0 km") and in a date ("d mmm at h:mm") marked as
// words.
function fileFormat(code) {
  const keep = '"[^"]*"|\\\\.|_.|\\*.|\\[[^\\]]*\\]|General|';
  return code.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((sec) => {
    const bare = sec.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]|s\.0+/gi, "");
    if (/[0#?]/.test(bare)) return sec.replace(new RegExp(`${keep}E[+-]|[A-Za-z]+`, "g"), (m) => (/^[A-Za-z]+$/.test(m) && m !== "General" ? `"${m}"` : m));
    return sec.replace(new RegExp(`${keep}AM/PM|A/P|[ymdhs]+|[A-Za-z]`, "gi"), (m) => (/^[^ymdhs]$/i.test(m) ? `\\${m}` : m));
  }).join(";").slice(0, 255);
}

// Option lists too long for a rule are written out on a hidden sheet of this name, a column each; readXlsx takes it off again.
const LISTS = "Dropdown options";
function withLists(model) {
  const lists = new Map();
  for (const s of model.book.sheets) for (const cell of [...Object.values(model.sheets[s.id]?.cells || {}), ...(model.sheets[s.id]?.cf || []).filter((f) => f.rule?.kind === "list" && f.rule.options).map((f) => ({ type: "dropdown", options: f.rule.options }))]) {
    const labels = cell.type === "dropdown" ? labelsOf(cell) : [];
    if (labels.length && tooLong(labels) && !lists.has(JSON.stringify(labels))) lists.set(JSON.stringify(labels), labels);
  }
  if (!lists.size) return { model, listAt: () => null };
  const S = emptySheet(), id = "dropdown-options", at = new Map();
  let name = LISTS;
  for (let n = 2; model.book.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase()); n++) name = `${LISTS} ${n}`;
  [...lists].forEach(([k, labels], c) => {
    labels.forEach((v, r) => { S.cells[addr(r, c)] = { v }; });
    at.set(k, `'${name}'!$${colName(c)}$1:$${colName(c)}$${labels.length}`);
  });
  return {
    model: { ...model, book: { ...model.book, sheets: [...model.book.sheets, { id, name, hidden: true }] }, sheets: { ...model.sheets, [id]: S } },
    listAt: (labels) => at.get(JSON.stringify(labels)),
  };
}
// A width in pixels as Excel counts it, in characters. Also said for the columns nobody sized: left out, Excel makes them a
// third narrower than they are here, and amounts show as ####.
const excelWidth = (w) => Math.round(((w - 5) / 7) * 100) / 100;
// What is hidden in a sheet goes along with it: worth a word before the file is sent on.
export function hiddenIn(s, S, filtered = new Set()) {
  const n = (list, one) => `${list} hidden ${one}${list === 1 ? "" : "s"}`;
  const rows = new Set([...Object.entries(S.rows || {}).filter(([, v]) => v?.hidden).map(([k]) => Number(k) - 1), ...filtered]).size, cols = Object.values(S.cols || {}).filter((v) => v?.hidden).length;
  return [...(s.hidden ? [{ what: `The hidden sheet “${s.name}”`, why: "it is in the file, where anyone can show it" }] : []),
    ...(rows || cols ? [{ what: `${[rows && n(rows, "row"), cols && n(cols, "column")].filter(Boolean).join(" and ")} on “${s.name}”`, why: "in the file all the same" }] : [])];
}
// What a sheet has that the file can't hold: {what, why} each. A table is one there too, without what its filter hides.
function notInExcel(s, S, areaOf) {
  const out = [], on = `on “${s.name}”`, cells = Object.values(S.cells);
  if (cells.some((c) => c.type === "checkbox")) out.push({ what: `The checkboxes ${on}`, why: "they are TRUE and FALSE there" });
  if (cells.some((c) => c.type === "dropdown" && (c.options || []).some((o) => o?.color))) out.push({ what: `The colours of the dropdown options ${on}`, why: "Excel's lists have none" });
  const asTables = new Set(tablesOut(S, areaOf).map((x) => x.t));
  for (const t of S.tables || []) {
    const filtered = t.query || Object.keys(t.filters || {}).length;
    const why = [!asTables.has(t) && "its cells are there as plain cells", filtered && !(asTables.has(t) && filterGoes(t)) && "the rows its filter hides are hidden rows"].filter(Boolean).join(", and ");
    if (why) out.push({ what: `The table ${t.name ? `“${t.name}” ` : ""}${on} (${t.range})`, why });
  }
  if (s.protected || S.protectedRanges?.length || cells.some((c) => c.protected)) out.push({ what: `The protection ${on}`, why: "anyone can change those cells in the file" });
  return out;
}

// source: {id, sent}, the sheet it is and the copy sent (lib/xlsx-back.mjs): the file can come back onto it.
export function xlsx(model, how) { return inBook(model.book, () => writeBook(model, how)); }
function writeBook(model, { value = () => null, engine = null, left = [], source = null, font: stack = "" } = {}) {
  // font: the design system's, by its first name (the generic ones are no name to Excel)
  const own = String(stack).split(",")[0].trim().replace(/^["']|["']$/g, ""), face = own && !/^(system-ui|-apple-system|ui-[\w-]+|sans-serif|serif|monospace)$/i.test(own) ? esc(own) : esc(model.book.font || "Calibri");
  const filteredOn = (sid) => (engine && model.sheets[sid] ? filteredRows(model.sheets[sid], sid, (id, r, c) => engine.show(id, r, c)) : new Set());
  for (const s of model.book.sheets) if (model.sheets[s.id]) left.push(...notInExcel(s, model.sheets[s.id], (r, c) => engine?.spillArea(s.id, r, c)), ...hiddenIn(s, model.sheets[s.id], filteredOn(s.id)));
  const lists = withLists(model);
  model = lists.model;
  const book = model.book;
  const strings = [], stringIdx = new Map();
  const str = (s) => { s = String(s); let i = stringIdx.get(s); if (i == null) { i = strings.length; strings.push(s); stringIdx.set(s, i); } return i; };

  // styles: fonts, fills, borders, number formats and the cell formats made of them
  const fonts = [`<font><sz val="11"/><name val="${face}"/><family val="2"/></font>`], fontIdx = new Map([[fonts[0], 0]]);
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fillIdx = new Map();
  const borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"], borderIdx = new Map([[borders[0], 0]]);
  const numFmts = [], numFmtIdx = new Map();
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], xfIdx = new Map([[xfs[0], 0]]);
  const exts = [];                         // what each sheet says in Excel's extensions
  const noteParts = [];                    // the files of the sheets that have notes
  const NO_RELS = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const dxfs = [], dxfIdx = new Map();      // what a conditional format makes a cell look like
  const put = (list, map, x) => { let i = map.get(x); if (i == null) { i = list.length; list.push(x); map.set(x, i); } return i; };
  function styleOf(cell) {
    const s = cell.s || {};
    let fmtId = 0;
    if (cell.fmt === "@") fmtId = 49;
    else if (cell.fmt && cell.fmt !== "General") { let i = numFmtIdx.get(cell.fmt); if (i == null) { i = 164 + numFmts.length; numFmts.push(`<numFmt numFmtId="${i}" formatCode="${esc(fileFormat(cell.fmt))}"/>`); numFmtIdx.set(cell.fmt, i); } fmtId = i; }
    const font = `<font>${s.b ? "<b/>" : ""}${s.i ? "<i/>" : ""}${s.st ? "<strike/>" : ""}${s.u ? '<u/>' : ""}<sz val="${Number(s.size) > 0 ? Number(s.size) : 11}"/>${hex(s.color) ? `<color rgb="${hex(s.color)}"/>` : ""}<name val="${own ? face : esc(s.font || "") || face}"/><family val="2"/></font>`;
    const fontId = put(fonts, fontIdx, font);
    let fillId = 0;
    if (hex(s.fill)) { const f = `<fill><patternFill patternType="solid"><fgColor rgb="${hex(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`; fillId = fillIdx.get(f); if (fillId == null) { fillId = fills.length; fills.push(f); fillIdx.set(f, fillId); } }
    const side = (tag, v) => { if (!v) return `<${tag}/>`; const L = parseLine(v); return `<${tag} style="${L.style}"><color rgb="${hex(L.color) || "FF1F2937"}"/></${tag}>`; };
    const border = `<border>${side("left", s.bl)}${side("right", s.br)}${side("top", s.bt)}${side("bottom", s.bb)}<diagonal/></border>`;
    const borderId = put(borders, borderIdx, border);
    const al = s.al || s.va || s.wrap === "wrap" || s.in || s.ro ? `<alignment${s.al ? ` horizontal="${ACROSS[s.al] || "general"}"` : ""}${s.va ? ` vertical="${DOWN[s.va] || "bottom"}"` : ""}${s.wrap === "wrap" ? ' wrapText="1"' : ""}${s.in ? `${s.al ? "" : ' horizontal="left"'} indent="${s.in}"` : ""}${s.ro ? ` textRotation="${s.ro < 0 ? 90 - s.ro : s.ro}"` : ""}/>` : "";
    const xf = `<xf numFmtId="${fmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${fmtId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${al ? ' applyAlignment="1">' + al + "</xf>" : "/>"}`;
    return put(xfs, xfIdx, xf);
  }

  const inFile = fileNames(book.sheets);
  const refOf = (sid) => fileRef(inFile.get(sid));
  const sheetRefs = new Map(book.sheets.map((s) => [s.name.toLowerCase(), refOf(s.id)]));
  const nameRefs = new Map(Object.keys(book.names || {}).map((n) => [n.toLowerCase(), LIKE_R1C1.test(n) ? `_${n}` : n]));
  let arrays = false;       // some formula spills: the file needs xl/metadata.xml
  // a cell's XML. f: its <f>; v: the value, a formula's as it last was
  const cellXml = (ref, attr, v, f = "") => {
    if (v instanceof FErr || (v && typeof v === "object" && v.error)) return `<c r="${ref}"${attr} t="e">${f}<v>${esc(fileError(v.error))}</v></c>`;
    if (typeof v === "boolean") return `<c r="${ref}"${attr} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${attr}>${f}<v>${v}</v></c>`;
    if (typeof v === "string") return f ? `<c r="${ref}"${attr} t="str">${f}<v>${escText(v)}</v></c>` : v === "" ? `<c r="${ref}"${attr}/>` : `<c r="${ref}"${attr} t="s"><v>${str(v)}</v></c>`;
    return f ? `<c r="${ref}"${attr}>${f}</c>` : `<c r="${ref}"${attr}/>`;
  };
  let asValues = [];        // the cells of a sheet whose formula Excel has no words for
  // a formula cell. One Excel would not take goes out as its value (one that gives none, as its own text).
  function formulaXml(sid, r, c, cell, attr) {
    const ref = addr(r, c), v = value(sid, r, c);
    const text = fileFormula(cell.f, { sheets: sheetRefs, names: nameRefs });
    if (text == null && (engine || !isPivotFormula(cell.f))) { asValues.push(ref); return cellXml(ref, attr, v == null || v.error ? cell.f : v); }
    const area = engine?.arrayAt(sid, r, c) ? engine.spillArea(sid, r, c) : null;
    // one that might spill, and doesn't, is no array formula in a merged cell: Excel refuses the two together
    if (engine && text != null && (engine.spillArea(sid, r, c) || !mergeAt(model.sheets[sid], r, c) && spillsIn(parse(cell.f), (n) => { const g = parseRange(String(Object.entries(book.names || {}).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1] ?? "").replace(/^.*!/, "")); return !!g && (g.r1 !== g.r2 || g.c1 !== g.c2); }))) {
      arrays = true;
      return cellXml(ref, `${attr} cm="1"`, v, `<f t="array" ref="${area ? fullRange(area) : ref}">${esc(text)}</f>`);
    }
    return cellXml(ref, attr, v, `<f>${esc(text ?? cell.f.slice(1))}</f>`);
  }

  const sheetsXml = [], drawings = [], chartParts = [], sheetRels = [];
  const shown = Math.max(0, book.sheets.findIndex((s) => !s.hidden));
  for (const [k, s] of book.sheets.entries()) {
    const S0 = model.sheets[s.id] || emptySheet();
    asValues = [];
    if (engine && Object.values(S0.cells).some((c) => isPivotFormula(c.f))) left.push({ what: `The pivot table on “${s.name}”`, why: "it is there as its values, which don't follow the data any more" });
    for (const ch of engine ? S0.charts || [] : []) if ((ch.group || ch.top) && !["scatter", "histogram", "waterfall"].includes(ch.type)) left.push({ what: `The chart${ch.title ? ` “${ch.title}”` : ""} on “${s.name}”`, why: `it ${ch.group ? "adds up rows" : "shows only the largest"}, which Excel's charts can't, so its numbers don't follow the cells there` });
    const S = { ...S0, cells: engine ? spillCells(engine, s.id, pivotCells(model, engine, s.id, S0)) : S0.cells };
    const byRow = new Map(), sparks = [];
    for (const [a, cell] of Object.entries(S.cells)) {
      const p = parseAddr(a);
      if (!p) continue;
      if (!byRow.has(p.r)) byRow.set(p.r, []);
      byRow.get(p.r).push([p.c, cell]);
    }
    // What a table's filter hides here is hidden there.
    const filtered = filteredOn(s.id);
    const deep = { rows: groupLevels(S0, "rows"), cols: groupLevels(S0, "cols") }, shut = { rows: foldedLines(S0, "rows"), cols: foldedLines(S0, "cols") };
    // the line before a closed group says so (Excel's "summary rows above detail", as the sheet shows it), or the one after
    // it where its totals stand
    const marks = { rows: new Set(), cols: new Set() };
    for (const g of S0.groups || []) if (g.closed) { const x = parseRange(g.range), axis = axisOf(g.range); marks[axis].add(totalsAfter(S0, axis) ? (axis === "rows" ? x.r2 : x.c2) + 1 : (axis === "rows" ? x.r1 : x.c1) - 1); }
    const outline = (axis, i) => `${deep[axis].has(i) ? ` outlineLevel="${deep[axis].get(i)}"` : ""}${marks[axis].has(i) ? ' collapsed="1"' : ""}`;
    for (const r of [...deep.rows.keys(), ...marks.rows]) if (r >= 0 && !byRow.has(r)) byRow.set(r, []);
    for (const k2 of Object.keys(S.rows || {})) { const r = Number(k2) - 1; if (r >= 0 && !byRow.has(r)) byRow.set(r, []); }
    const rows = [...byRow.keys()].sort((a, b) => a - b);
    let dim = { r1: Infinity, c1: Infinity, r2: 0, c2: 0 };
    const rowXml = rows.map((r) => {
      const cells = byRow.get(r).sort((a, b) => a[0] - b[0]);
      const meta = S.rows?.[String(r + 1)] || {};
      const cx = cells.map(([c, cell]) => {
        dim = { r1: Math.min(dim.r1, r), c1: Math.min(dim.c1, c), r2: Math.max(dim.r2, r), c2: Math.max(dim.c2, c) };
        const ref = addr(r, c);
        const st = styleOf(cell);
        const sa = st ? ` s="${st}"` : "";
        const spark = cell.f && sparkOf(cell.f);
        if (spark) { sparks.push({ a: ref, spark, color: cell.s?.color }); return cellXml(ref, sa, null); }
        return cell.f ? formulaXml(s.id, r, c, cell, sa) : cellXml(ref, sa, cell.v);
      }).join("");
      const ht = meta.h ? ` ht="${Math.round(meta.h * 0.75 * 100) / 100}" customHeight="1"` : "";
      return `<row r="${r + 1}"${ht}${meta.hidden || filtered.has(r) || shut.rows.has(r) ? ' hidden="1"' : ""}${outline("rows", r)}>${cx}</row>`;
    }).join("");
    const colKeys = { ...Object.fromEntries([...deep.cols.keys(), ...marks.cols].filter((c) => c >= 0).map((c) => [colName(c), {}])), ...S.cols };
    const colsEntries = Object.entries(colKeys).map(([k2, v]) => [colIndex(k2), v]).filter(([c]) => c >= 0).sort((a, b) => a[0] - b[0]);
    const colsXml = colsEntries.length ? `<cols>${colsEntries.map(([c, v]) => `<col min="${c + 1}" max="${c + 1}" width="${excelWidth(v.w || DEFAULT_W)}"${Object.keys(v).some((x) => x !== "look") ? ' customWidth="1"' : ""}${v.hidden || shut.cols.has(c) ? ' hidden="1"' : ""}${outline("cols", c)}/>`).join("")}</cols>` : "";
    const fr = S.frozen || {};
    let pane = "";
    if (fr.rows || fr.cols) {
      const tl = addr(fr.rows || 0, fr.cols || 0);
      const which = fr.rows && fr.cols ? "bottomRight" : fr.rows ? "bottomLeft" : "topRight";
      pane = `<pane${fr.cols ? ` xSplit="${fr.cols}"` : ""}${fr.rows ? ` ySplit="${fr.rows}"` : ""} topLeftCell="${tl}" activePane="${which}" state="frozen"/>`;
    }
    // Excel refuses merges that overlap, and an array formula's cells among them
    const merges = [], areas = Object.keys(engine ? S0.cells : {}).map((a) => (S0.cells[a].f ? engine.spillArea(s.id, parseAddr(a).r, parseAddr(a).c) : null)).filter(Boolean);
    for (const g of (S.merges || []).map(parseRange)) if (g && (g.r1 !== g.r2 || g.c1 !== g.c2) && ![...merges, ...areas].some((x) => x.r1 <= g.r2 && x.r2 >= g.r1 && x.c1 <= g.c2 && x.c2 >= g.c1)) merges.push(g);
    const dimRef = dim.r1 === Infinity ? "A1" : rangeText(dim);
    const parts = writeCharts({ model, engine, sid: s.id, refOf, chartNo: chartParts.length + 1 });
    let drawingXml = "";
    if (parts) {
      const n = drawings.length + 1;
      drawings.push({ n, xml: parts.drawing, rels: parts.drawingRels });
      chartParts.push(...parts.charts);
      sheetRels[k] = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_DRAWING}" Target="../drawings/drawing${n}.xml"/></Relationships>`;
      drawingXml = `<drawing r:id="rId1"/>`;
    }
    if (asValues.length) left.push({ what: `${asValues.length === 1 ? "A formula" : `${asValues.length} formulas`} on “${s.name}” (${blocksOf(asValues).slice(0, 5).join(", ")})`, why: "Excel can't read it, so its last value is there" });
    const rules = writeRules({ S: S0, ref: s.name, value: (r, c) => (S.cells[addr(r, c)]?.f ? value(s.id, r, c) : S.cells[addr(r, c)]?.v), dxf: (x) => put(dxfs, dxfIdx, x), listAt: lists.listAt, left });
    const named = new Map(book.sheets.map((x) => [x.name.toLowerCase(), x.id]));
    exts[k] = [rules.ext, writeSparks(sparks, (n) => refOf((n != null && named.get(n.toLowerCase())) || s.id))];
    const linked = writeLinks(S0.cells, { book, inFile }), noted = writeNotes(S0.cells, noteParts.length + 1);
    if (noted) noteParts.push(noted);
    const addRels = (xml) => { if (xml) sheetRels[k] = (sheetRels[k] || NO_RELS).replace("</Relationships>", `${xml}</Relationships>`); };
    addRels(linked.rels); addRels(noted?.rels);
    sheetsXml.push(XML + `<worksheet ${NS}>${S0.groups?.length || s.print?.fit || s.color ? `<sheetPr>${s.color ? `<tabColor rgb="FF${s.color.slice(1).toUpperCase()}"/>` : ""}${S0.groups?.length ? `<outlinePr summaryBelow="${totalsAfter(S0, "rows") ? 1 : 0}" summaryRight="${totalsAfter(S0, "cols") ? 1 : 0}"/>` : ""}${s.print?.fit ? '<pageSetUpPr fitToPage="1"/>' : ""}</sheetPr>` : ""}<dimension ref="${dimRef}"/><sheetViews><sheetView${s.bare ? ' showGridLines="0"' : ""} workbookViewId="0"${k === shown ? ' tabSelected="1"' : ""}>${pane}</sheetView></sheetViews><sheetFormatPr defaultColWidth="${excelWidth(DEFAULT_W)}" defaultRowHeight="${DEFAULT_H * 0.75}" customHeight="1"${deep.rows.size ? ` outlineLevelRow="${Math.max(...new Set(deep.rows.values()))}"` : ""}${deep.cols.size ? ` outlineLevelCol="${Math.max(...new Set(deep.cols.values()))}"` : ""}/>${colsXml}<sheetData>${rowXml}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${fullRange(m)}"/>`).join("")}</mergeCells>` : ""}${rules.cf}${rules.dv}${linked.xml}${pageXml(s.print)}${drawingXml}${noted ? noted.at : ""}</worksheet>`);
  }

  // tables: the last thing in a sheet's xml
  const tables = [], taken = new Set([...nameRefs.values()].map((n) => n.toLowerCase()));
  for (const [k, s] of book.sheets.entries()) {
    const own = writeTables({ S: model.sheets[s.id] || emptySheet(), taken, areaOf: (r, c) => engine?.spillArea(s.id, r, c), attr: escText });
    if (!own.length) continue;
    const rel = own.map((xml, i) => { tables.push(XML + xml(tables.length + 1)); return `<Relationship Id="rId${i + 2}" Type="${REL_TABLE}" Target="../tables/table${tables.length}.xml"/>`; }).join("");
    sheetRels[k] = (sheetRels[k] || NO_RELS).replace("</Relationships>", `${rel}</Relationships>`);
    sheetsXml[k] = `${sheetsXml[k].slice(0, -"</worksheet>".length)}<tableParts count="${own.length}">${own.map((x, i) => `<tablePart r:id="rId${i + 2}"/>`).join("")}</tableParts></worksheet>`;
  }

  // what only Excel's extensions say, after everything else
  for (const [k, list] of exts.entries()) if (list?.some(Boolean)) sheetsXml[k] = `${sheetsXml[k].slice(0, -"</worksheet>".length)}${withExt(list)}</worksheet>`;

  // which cells of a tab print, and what is on every page
  const printNames = book.sheets.flatMap((s, i) => {
    const p = s.print || {}, on1 = (t) => t.split(",").map((x) => `${refOf(s.id)}!${absolute(x)}`).join(), titles = [p.cols, p.rows].filter(Boolean).join();
    return [["_xlnm.Print_Area", p.area], ["_xlnm.Print_Titles", titles]].filter((x) => x[1]).map(([n, t]) => `<definedName name="${n}" localSheetId="${i}">${esc(on1(t))}</definedName>`);
  }).join("");
  // a name's cells by their absolute address: a relative one would move with the cell that uses it
  const definedNames = Object.entries(book.names || {}).map(([n, ref]) => {
    if (ref.startsWith("=")) { const f = fileFormula(ref, { sheets: sheetRefs, names: nameRefs, fixed: true }); return f == null ? "" : `<definedName name="${esc(nameRefs.get(n.toLowerCase()))}">${esc(f)}</definedName>`; }
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref), g = parseRange(m ? m[3] : ref);
    const sheet = m ? sheetRefs.get((m[1] != null ? m[1].replace(/''/g, "'") : m[2]).toLowerCase()) : refOf(book.sheets[0].id);
    return g ? `<definedName name="${esc(nameRefs.get(n.toLowerCase()))}">${esc(sheet ? `${sheet}!${absolute(m ? m[3] : ref)}` : "#REF!")}</definedName>` : "";
  }).join("");
  const workbook = XML + `<workbook ${NS}><workbookPr/><bookViews><workbookView${shown ? ` firstSheet="${shown}" activeTab="${shown}"` : ""}/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(inFile.get(s.id))}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets>${definedNames || printNames ? `<definedNames>${printNames}${definedNames}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
  const wbRels = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${book.sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${book.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${book.sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>${arrays ? `<Relationship Id="rId${book.sheets.length + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata" Target="metadata.xml"/>` : ""}</Relationships>`;
  const sst = XML + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t xml:space="preserve">${escText(s)}</t></si>`).join("")}</sst>`;
  const styles = XML + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.join("")}</numFmts>` : ""}<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${dxfs.length ? `<dxfs count="${dxfs.length}">${dxfs.join("")}</dxfs>` : ""}</styleSheet>`;
  const back = source?.id ? sourceParts(source) : null;
  const types = XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${noteParts.length ? '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' : ""}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${book.sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}${drawings.map((d) => `<Override PartName="/xl/drawings/drawing${d.n}.xml" ContentType="${CT_DRAWING}"/>`).join("")}${chartParts.map((c) => `<Override PartName="/xl/charts/chart${c.n}.xml" ContentType="${CT_CHART}"/>`).join("")}${tables.map((x, i) => `<Override PartName="/xl/tables/table${i + 1}.xml" ContentType="${CT_TABLE}"/>`).join("")}${noteParts.map((n) => `<Override PartName="/xl/comments${n.n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>${arrays ? '<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/>' : ""}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${back ? back.type : ""}</Types>`;
  const rels = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>${back ? back.rel : ""}</Relationships>`;
  const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const core = XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>OpenRender</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified></cp:coreProperties>`;
  const app = XML + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>OpenRender</Application></Properties>`;
  return zip([
    { name: "[Content_Types].xml", data: types }, { name: "_rels/.rels", data: rels },
    { name: "docProps/core.xml", data: core }, { name: "docProps/app.xml", data: app }, ...(back ? [back.part] : []),
    { name: "xl/workbook.xml", data: workbook }, { name: "xl/_rels/workbook.xml.rels", data: wbRels },
    { name: "xl/styles.xml", data: styles }, { name: "xl/sharedStrings.xml", data: sst },
    ...(arrays ? [{ name: "xl/metadata.xml", data: METADATA }] : []),
    ...sheetsXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x })),
    ...sheetRels.map((x, i) => (x ? { name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: x } : null)).filter(Boolean),
    ...drawings.flatMap((d) => [{ name: `xl/drawings/drawing${d.n}.xml`, data: d.xml }, { name: `xl/drawings/_rels/drawing${d.n}.xml.rels`, data: d.rels }]),
    ...chartParts.map((c) => ({ name: `xl/charts/chart${c.n}.xml`, data: c.xml })),
    ...tables.map((x, i) => ({ name: `xl/tables/table${i + 1}.xml`, data: x })),
    ...noteParts.flatMap((n) => n.parts),
  ], { deflate: true });
}

// What cm="1" on a cell points at: its formula is a dynamic array, so Excel spills it and shows no braces or @.
const METADATA = XML + '<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>';
// A range by its corners, whole rows and columns too.
const fullRange = (g) => `${addr(g.r1, g.c1)}${g.r1 === g.r2 && g.c1 === g.c2 ? "" : `:${addr(g.r2, g.c2)}`}`;

// A sheet's cells with the values its formulas spill, and the format each formula takes from what it reads (a date, a
// currency), which Excel doesn't work out by itself.
function spillCells(engine, sid, S) {
  const cells = { ...S };
  for (const [a, cell] of Object.entries(S)) {
    if (!cell.f) continue;
    const at = parseAddr(a);
    const fmt = (r, c, own) => { const f = own?.fmt || engine.fmtOf(sid, r, c); return f ? { fmt: f } : {}; };
    cells[a] = { ...cell, ...fmt(at.r, at.c, cell) };
    engine.arrayAt(sid, at.r, at.c)?.forEach((row, i) => row.forEach((v, j) => {
      if (!i && !j) return;
      const b = addr(at.r + i, at.c + j);
      cells[b] = { ...(S[b] || {}), ...fmt(at.r + i, at.c + j, S[b]), v };
    }));
  }
  return cells;
}

// A sheet's cells with each pivot table written out as its values (Excel has no PIVOT): the header and Total rows
// bold, numbers in their formats, and under the table a note naming its data.
function pivotCells(model, engine, sid, S) {
  const pivots = Object.values(S.cells).some((c) => isPivotFormula(c.f)) ? pivotsOn(model, engine, sid) : [];
  if (!pivots.length) return S.cells;
  const cells = { ...S.cells };
  for (const p of pivots) {
    const at = parseAddr(p.at);
    const arr = engine.arrayAt(sid, at.r, at.c);
    if (!arr) continue;
    const bold = arr.meta?.bold || 0;
    arr.forEach((row, i) => row.forEach((v, j) => {
      const a = addr(at.r + i, at.c + j);
      const cell = { ...(cells[a] || {}) };
      delete cell.f;
      if (v == null || (typeof v === "object" && !v.error)) delete cell.v; else cell.v = v?.error ? v.error : v;
      const fmt = engine.fmtOf(sid, at.r + i, at.c + j);
      if (fmt && !cell.fmt) cell.fmt = fmt;
      if (i < bold || i === arr.meta?.total) cell.s = { ...(cell.s || {}), b: true };
      cells[a] = cell;
    }));
    const note = addr(at.r + arr.length + 1, at.c);
    if (!cells[note]) cells[note] = { v: `Pivot table of ${p.from}`, s: { i: true, color: "#6b7280" } };
  }
  return cells;
}

// ---------- reading

const BUILTIN_FMT = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: "$#,##0;($#,##0)", 6: "$#,##0;[Red]($#,##0)", 7: "$#,##0.00;($#,##0.00)", 8: "$#,##0.00;[Red]($#,##0.00)",
  9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm", 37: "#,##0_);(#,##0)", 41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', 38: "#,##0_);[Red](#,##0)", 39: "#,##0.00_);(#,##0.00)",
  40: "#,##0.00_);[Red](#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
};
const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
const on = (v) => v === "1" || v === "true";
// One at a time, as a sheet can have a million of them.
function* tagEach(xml, tag) { for (const m of String(xml).matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))) yield { a: attrs(m[1]), body: m[2] ?? "" }; }
const tagAll = (xml, tag) => [...tagEach(xml, tag)];
const tagOne = (xml, tag) => tagEach(xml, tag).next().value || null;

// a text in pieces (rich text), without the reading aid over it (rPh)
const textOf = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescText(m[1] ?? "")).join("");
// Excel's first 64 colours by number; the theme's by theirs, lighter or darker by the tint.
const INDEXED = ("000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF".repeat(2) + "800000008000000080808000800080008080C0C0C08080809999FF993366FFFFCCCCFFFF660066FF80800066CCCCCCFF000080FF00FFFFFF0000FFFF800080800000008080"
  + "0000FF00CCFFCCFFFFCCFFCCFFFF9999CCFFFF99CCCC99FFFFCC993366FF33CCCC99CC00FFCC00FF9900FF6600666699969696003366339966003300333300993300993366333399333333").match(/.{6}/g);
// (a file without a theme, as ours are, has Excel's own)
const OFFICE = "FFFFFF 000000 E7E6E6 44546A 4472C4 ED7D31 A5A5A5 FFC000 5B9BD5 70AD47 0563C1 954F72".split(" ");
function colorsOf(theme) {
  const scheme = /<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/.exec(theme || "")?.[1] || "";
  const t = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"].map((k, i) => /(?:lastClr|srgbClr val)="([0-9A-Fa-f]{6})"/.exec(new RegExp(`<a:${k}>([\\s\\S]*?)</a:${k}>`).exec(scheme)?.[1] || "")?.[1] || OFFICE[i]);
  return (xml) => {
    const m = /<(?:color|fgColor)\b([^>]*)/.exec(xml || "");
    if (!m) return null;
    const a = attrs(m[1]);
    const c = a.rgb ? a.rgb.slice(-6) : a.theme != null ? t[Number(a.theme)] : a.indexed != null ? INDEXED[Number(a.indexed)] : null;
    if (!c || !/^[0-9A-Fa-f]{6}$/.test(c)) return null;
    const tint = Number(a.tint) || 0;
    return "#" + c.match(/../g).map((x) => { const n = parseInt(x, 16); return Math.round(tint < 0 ? n * (1 + tint) : n + (255 - n) * tint).toString(16).padStart(2, "0"); }).join("");
  };
}

// Rows a program wrote without a height: Excel makes them as high as their words need when it opens the file, so a wrapped
// text or a large title isn't cut off here either. Cells merged over several rows don't count, as there.
function fitRows(S, rows) {
  if (!rows.size) return;
  const merged = new Map(), px = new Map();
  for (const m of S.merges || []) { const g = parseRange(m); if (g) for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 5000); r++) merged.set(r, [...(merged.get(r) || []), g]); }
  for (const [a, cell] of Object.entries(S.cells)) {
    const s = cell.s;
    if (!s || (s.wrap !== "wrap" && !(Number(s.size) > 13))) continue;
    const p = parseAddr(a);
    if (!rows.has(p.r + 1) || S.rows[String(p.r + 1)]?.h || cell.v == null) continue;
    const g = merged.get(p.r)?.find((g) => p.c >= g.c1 && p.c <= g.c2), wide = (c) => S.cols[colName(c)]?.w || DEFAULT_W;
    if (g && g.r1 !== g.r2) continue;
    let w = wide(p.c);
    if (g) for (let c = p.c + 1; c <= Math.min(g.c2, p.c + 200); c++) w += wide(c);
    const size = ((Number(s.size) || 10) * 4) / 3, room = Math.max(10, w - 10);
    const lines = s.wrap !== "wrap" ? 1 : String(cell.v).slice(0, 5000).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(textWidth(l, size, s.b) / room)), 0);
    px.set(p.r, Math.max(px.get(p.r) || 0, Math.round(lines * size * 1.3) + 7));
  }
  for (const [r, h] of px) if (h > DEFAULT_H + 2) S.rows[String(r + 1)] = { ...(S.rows[String(r + 1)] || {}), h: Math.min(h, 546) };
}

// What a workbook may be: unpacked (lib/zip.mjs), in cells, and in tags (a cell with a number is four), as a cell of twenty
// letters takes many times that in memory. Less on the hosted site.
export const XLSX_LIMITS = { max: 300 << 20, one: 200 << 20, files: 5000, times: 100, cells: 3e6, tags: 20e6 };
const tooMuch = (limits) => new ZipTooBig(`Can't open this Excel file: it has more in it than fits here, at most about ${limits.cells.toLocaleString("en-US")} cells`);

// Words in <![CDATA[ ]]> as any others are written, and comments out: some programs write both.
const plainXml = (x) => (!x.includes("<!") ? x : x.replace(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, t) => (t == null ? "" : t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))));

// The parts of a workbook by name, as text.
function openParts(buf, limits) {
  const parts = new Map();
  for (const f of openZip(buf, limits)) parts.set(f.name.replace(/^\//, "").toLowerCase(), f);
  const read = new Map();
  let tags = 0;
  return (name) => {
    const k = String(name).replace(/^\//, "").toLowerCase(), f = parts.get(k);
    if (!f) return null;
    if (!read.has(k)) {
      let data;
      try { data = f.read(); } catch { throw new Error("Can't open this Excel file: a part of it is damaged. Download or copy it again, or open it in Excel and save it again, then bring that in"); }
      for (let i = data.indexOf(60); i >= 0; i = data.indexOf(60, i + 1)) if (++tags > limits.tags) throw tooMuch(limits);
      const enc = data[0] === 0xff && data[1] === 0xfe ? "utf16le" : "utf8";
      read.set(k, plainXml(data.toString(enc).replace(/^\ufeff/, "")));
    }
    return read.get(k);
  };
}

// The addresses in a range, or where that is most of a sheet the filled ones: a file can say any range.
function* within(S, g) {
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 10000) for (const a of Object.keys(S.cells)) { const p = parseAddr(a); if (p && p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2) yield a; }
  else for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) yield addr(r, c);
}

// The options a dropdown takes from cells: "$A$1:$A$9", "Lists!$A$1:$A$9" or a named range.
function listed(ref, own, { found, sheets, names, locale }) {
  const named = Object.keys(names).find((n) => n.toLowerCase() === ref.toLowerCase());
  const m = /^(?:(?:'((?:[^']|'')+)'|([^!]+))!)?([^!]+)$/.exec(named ? names[named] : ref), g = m && parseRange(m[3]);
  const sheet = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2] ?? own), S = g && sheets[found.find((s) => s.name.toLowerCase() === sheet.toLowerCase())?.id];
  if (!S) return [];
  return [...within(S, g)].map((a) => S.cells[a]).filter((x) => x?.v != null && x.v !== "").map((x) => (typeof x.v === "number" ? formatValue(x.v, x.fmt, locale).text : String(x.v)));
}

export const MAX_FMT = 255;
const MAX_MERGE = 100000, MAX_FROZEN = { rows: 200, cols: 50 };
// limits: XLSX_LIMITS, or some of them smaller.
export function readXlsx(buf, limits = {}) {
  const book = { v: 1, sheets: [], locale: "en-US", timeZone: null, names: {} };
  return inBook(book, () => readBook(buf, limits, book));
}
function readBook(buf, limits, book) {
  limits = { ...XLSX_LIMITS, ...limits };
  let get;
  if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0) throw new Error("Can't open this Excel file: it is an old one (.xls) or it has a password. In Excel: File, Save As, Excel Workbook (.xlsx), without a password, then bring that in");
  try { get = openParts(buf, limits); } catch (e) { throw e instanceof ZipTooBig || /halfway/.test(e.message) ? new Error(`Can't open this Excel file: ${e.message}`) : new Error("not an Excel file (.xlsx): it may be another kind of file given an Excel name"); }
  // SpreadsheetML without a prefix, whichever one the file gives it
  const part = (n) => { const x = n && get(n); return x && /^\s*(?:<\?[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<\w+:/.test(x) ? canonXml(x) : x; };
  const main = relsOf(get, "/").find((r) => /\/officeDocument$/.test(r.type))?.target;
  const wbPath = main && get(main) ? main : "xl/workbook.xml";
  const wb = part(wbPath);
  if (!wb || !/<workbook\b/.test(wb)) throw new Error("not an Excel file: it has no sheets in it");
  const wbRels = relsOf(get, wbPath);
  const rels = new Map(wbRels.map((r) => [r.id, r.target]));
  const partOf = (kind, name) => part(wbRels.find((r) => r.type.endsWith(`/${kind}`))?.target || name) || "";
  const shared = [];
  for (const s of tagEach(partOf("sharedStrings", "xl/sharedStrings.xml"), "si")) shared.push(textOf(s.body));
  const rgbOf = colorsOf(canonXml(partOf("theme", "xl/theme/theme1.xml")));
  const shift1904 = on(tagOne(wb, "workbookPr")?.a.date1904) ? 1462 : 0;
  // styles
  const st = partOf("styles", "xl/styles.xml");
  const fmts = dict({ ...BUILTIN_FMT });
  // Excel itself takes at most 255 characters; a longer one only costs time each time a cell is shown (sheet-format.js).
  let longFmts = 0;
  const odd = [];        // what a file made to be slow had, and was left out
  for (const n of tagAll(tagOne(st, "numFmts")?.body || "", "numFmt")) { if (String(n.a.formatCode ?? "").length > MAX_FMT) longFmts++; else fmts[n.a.numFmtId] = n.a.formatCode; }
  const faces = [], fonts = tagAll(tagOne(st, "fonts")?.body || "", "font").map((f) => {
    const o = {}, face = unesc(/<(?:name|rFont)\s+val="([^"]*)"/.exec(f.body)?.[1] ?? "").trim().slice(0, 60);
    faces.push(face && !/["'<>;{}\\]/.test(face) ? face : "Calibri");
    if (/<b\s*\/>|<b\s+val="(1|true)"/.test(f.body)) o.b = true;
    if (/<i\s*\/>|<i\s+val="(1|true)"/.test(f.body)) o.i = true;
    if (/<u\b(?![^>]*val="none")/.test(f.body)) o.u = true;
    if (/<strike\s*\/>|<strike\s+val="(1|true)"/.test(f.body)) o.st = true;
    const c = rgbOf(f.body); if (c && c !== "#000000") o.color = c;
    const sz = /<sz\s+val="([\d.]+)"/.exec(f.body); if (sz && Math.abs(Number(sz[1]) - 11) > 0.01) o.size = Number(sz[1]);
    return o;
  });
  const fills = tagAll(tagOne(st, "fills")?.body || "", "fill").map((f) => (/patternType="solid"/.test(f.body) ? rgbOf(tagOne(f.body, "patternFill")?.body) : null));
  const borders = tagAll(tagOne(st, "borders")?.body || "", "border").map((b) => {
    const o = {};
    for (const [tag, k] of [["left", "bl"], ["right", "br"], ["top", "bt"], ["bottom", "bb"]]) {
      const m = new RegExp(`<${tag}\\b[^>]*style="(\\w+)"[^>]*>([\\s\\S]*?)</${tag}>`).exec(b.body) || new RegExp(`<${tag}\\b[^>]*style="(\\w+)"[^>]*/>`).exec(b.body);
      if (m && m[1] !== "none") o[k] = `${LINE_IN[m[1]] || "thin"} ${rgbOf(m[2] || "") || "#1f2937"}`;
    }
    return o;
  });

  // a rule's look: a solid fill's colour is its bgColor there
  const dxfs = tagAll(tagOne(st, "dxfs")?.body || "", "dxf").map((d) => {
    const fill = tagOne(d.body, "fill")?.body || "", font = tagOne(d.body, "font")?.body || "", color = rgbOf(font), has = (t, k) => (new RegExp(`<${t}\\b(?![^>]*val="(?:0|false|none)")[^>]*>`).test(font) ? { [k]: true } : {});
    const c = /<patternFill\b[^>]*patternType="none"/.test(fill) ? null : rgbOf((/<bgColor\b[^>]*/.exec(fill)?.[0] || /<fgColor\b[^>]*/.exec(fill)?.[0] || "").replace("<bgColor", "<fgColor"));
    return { ...(c ? { fill: c } : {}), ...(color ? { color } : {}), ...has("b", "b"), ...has("i", "i"), ...has("u", "u"), ...has("strike", "st") };
  });

  const sheets = {};
  const found = tagAll(wb, "sheet").map((s, i) => {
    const path = rels.get(s.a["r:id"]) || `xl/worksheets/sheet${i + 1}.xml`;
    const id = `s${i + 1}`, name = s.a.name || `Sheet${i + 1}`;
    book.sheets.push({ id, name, ...(s.a.state === "hidden" || s.a.state === "veryHidden" ? { hidden: true } : {}) });
    return { id, name, path, xml: part(path) || "" };
  });
  const looks = tagAll(tagOne(st, "cellXfs")?.body || "", "xf"), faceOf = (x) => faces[Number(x?.a.fontId) || 0] || "Calibri";
  // the typeface most of its cells are in is the workbook's; only the others keep their own
  const used = new Map();
  if (new Set(looks.map(faceOf)).size > 1) for (const s of found) for (const m of s.xml.matchAll(/<c\b([^>]*)>/g)) { const f = faceOf(looks[Number(/\ss="(\d+)"/.exec(m[1])?.[1] || 0)]); used.set(f, (used.get(f) || 0) + 1); }
  const plain = [...used].sort((a, b) => b[1] - a[1])[0]?.[0] || faceOf(looks[0]);
  if (plain !== "Calibri") book.font = plain;
  const xfs = looks.map((x) => {
    const out = {};
    const nf = x.a.numFmtId;
    if (nf && nf !== "0" && fmts[nf]) out.fmt = fmts[nf];
    const s = { ...(fonts[Number(x.a.fontId)] || {}) };
    const fill = fills[Number(x.a.fillId)]; if (fill) s.fill = fill;
    Object.assign(s, borders[Number(x.a.borderId)] || {});
    const al = tagOne(x.body, "alignment");
    if (al) {
      if (["left", "center", "right"].includes(al.a.horizontal)) s.al = al.a.horizontal;
      if (al.a.vertical === "top") s.va = "top"; else if (al.a.vertical === "center") s.va = "middle";
      if (al.a.wrapText === "1" || al.a.wrapText === "true") s.wrap = "wrap";
      const inn = Math.min(MAX_INDENT, Math.round(Number(al.a.indent)) || 0), turn = Number(al.a.textRotation) || 0, ro = turn > 90 && turn <= 180 ? 90 - turn : turn;
      if (inn > 0) s.in = inn;
      if (ro && isTurn(ro)) s.ro = ro;
    }
    // (by itself it makes no cell of an empty one)
    out.faced = !Object.keys(s).length && faceOf(x) !== plain;
    if (faceOf(x) !== plain) s.font = faceOf(x);
    if (Object.keys(s).length) out.s = s;
    return out;
  });
  const names1 = new Map();       // a tab's id -> {area?, rows?, cols?}
  // what formulas may name: ranges the workbook keeps as names, other names, tables, spills
  const perName = new Map(); for (const d of tagAll(tagOne(wb, "definedNames")?.body || "", "definedName")) { const k = String(d.a.name).toLowerCase(); perName.set(k, (perName.get(k) || 0) + 1); }
  const alone = (k) => perName.get(k) === 1;
  const ctx = { sheets: found.map((s) => s.name), names: new Map(), kept: new Map(), tables: new Map(), spills: new Map() };
  const isName = (n) => /^[A-Za-z_][A-Za-z0-9_.]{0,60}$/.test(n) && !parseAddr(n) && !/^(TRUE|FALSE)$/i.test(n) && !(n in {}), made = [];
  for (const d of tagAll(tagOne(wb, "definedNames")?.body || "", "definedName")) {
    // (which cells of a tab print, and its rows and columns on every page; one that is worked out, OFFSET(Sheet1!$A$1,...),
    // isn't the cells it names: then all of the tab prints)
    const page = /^_xlnm\.Print_(Area|Titles)$/i.exec(d.a.name)?.[1].toLowerCase(), tab = page && found[Number(d.a.localSheetId)];
    if (tab) {
      const says = unesc(d.body), refs = (!/\(/.test(says.replace(/'(?:[^']|'')+'/g, "")) && says.match(/(?:'(?:[^']|'')+'|[^!,']+)![^,]+/g) || []).map((x) => x.slice(x.lastIndexOf("!") + 1).replace(/\$/g, "")), at = names1.get(tab.id) || {};
      if (page === "area" && refs.length) at.area = refs.join();
      if (page === "titles") for (const x of refs) at[/^\d/.test(x) ? "rows" : "cols"] = x;
      names1.set(tab.id, at);
    }
    if (/^_xlnm\./i.test(d.a.name)) continue;
    const text = unesc(d.body).replace(/^=/, "").trim(), key = d.a.name.toLowerCase();
    const own = d.a.localSheetId != null ? found[Number(d.a.localSheetId)] : null;
    if (d.a.localSheetId != null && !own) continue;
    const m = /^(?:'((?:[^']|'')+)'|([^!':]+))!([^!]+)$/.exec(text);
    const sheet = m && found.find((s) => s.name.toLowerCase() === (m[1] != null ? m[1].replace(/''/g, "'") : m[2]).toLowerCase());
    // (one that belongs to a single tab, and no other has: here it is the workbook's)
    if ((!own || alone(key)) && sheet && parseRange(m[3]) && isName(d.a.name)) {
      if (own) ctx.names.set(`${own.name.toLowerCase()}!${key}`, text);
      book.names[d.a.name] = `${sheetRef(sheet.name)}!${m[3]}`;
      ctx.kept.set(key, book.names[d.a.name]);
    } else if (!own && /^(_xlfn\.)?LAMBDA\(/i.test(text) && isName(d.a.name)) { made.push([d.a.name, text]); ctx.kept.set(key, "#REF!"); }
    else ctx.names.set(own ? `${own.name.toLowerCase()}!${key}` : key, text);
  }
  // functions of the file's own: a name for a LAMBDA
  for (const [n, text] of made) { const f = openFormula(text, ctx, { sheet: found[0]?.name, array: true }); if (f) book.names[n] = f; else ctx.kept.delete(n.toLowerCase()); }
  for (const s of found) for (const rel of relsOf(get, s.path)) {
    if (!/\/table$/.test(rel.type)) continue;
    const t = tagOne(part(rel.target) || "", "table");
    const g = t && parseRange(t.a.ref);
    if (g) ctx.tables.set((t.a.displayName || t.a.name || "").toLowerCase(), { sheet: s.name, name: t.a.displayName || t.a.name, g, header: Number(t.a.headerRowCount ?? 1), totals: Number(t.a.totalsRowCount ?? 0), cols: tagAll(t.body, "tableColumn").map((c) => unescText(c.a.name || "")), filter: tagOne(t.body, "autoFilter")?.body, look: styleLook(tagOne(t.body, "tableStyleInfo")?.a, (theme, tint) => rgbOf(`<color theme="${theme}" tint="${tint}"/>`)) });
  }
  let cells = 0, wordless = 0;
  const asked = new Map();  // table -> what its filter asks for
  const dropdowns = [];     // [{S, name: the sheet's, ranges, labels | ref}]
  const formulas = [];      // read once every sheet is: a formula may name any of them
  for (const { id, name, path, xml } of found) {
    const S = emptySheet();
    const unfitted = new Set(), masters = new Map(), lines = { rows: new Map(), cols: new Map() };
    const line = (axis, i, a) => { if (a.outlineLevel || on(a.collapsed)) lines[axis].set(i, { level: Number(a.outlineLevel) || 0, hidden: on(a.hidden), mark: on(a.collapsed) }); };
    let rn = 0;
    if (!/<sheetData\b[^>]*\/>|<\/sheetData>/.test(xml) && !wbRels.some((r) => r.target === path && !/\/worksheet$/.test(r.type))) odd.push({ what: `The cells of “${name}”`, why: "that part of the file is missing or cut off, so the tab is empty here" });
    for (const row of tagEach(tagOne(xml, "sheetData")?.body || "", "row")) {
      rn = Number(row.a.r) || rn + 1;
      // a height Excel fitted to the words by itself counts only when it is more than a row here has
      const h = Math.round(Number(row.a.ht) / 0.75);
      if (h > 0 && (on(row.a.customHeight) || h > DEFAULT_H + 2)) S.rows[String(rn)] = { ...(S.rows[String(rn)] || {}), h: Math.min(h, 1000) };
      else if (!row.a.ht) unfitted.add(rn);
      line("rows", rn - 1, row.a);
      if (on(row.a.hidden)) S.rows[String(rn)] = { ...(S.rows[String(rn)] || {}), hidden: true };
      let cn = -1;
      for (const c of tagEach(row.body, "c")) {
        // a cell without its address is the next one
        const p = parseAddr(c.a.r) || { r: rn - 1, c: cn + 1 };
        cn = p.c;
        const { faced, ...cell } = xfs[Number(c.a.s || 0)] || {};
        if (cell.s) cell.s = { ...cell.s };
        const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(c.body);
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c.body)?.[1];
        const t = c.a.t || "n";
        if (t === "inlineStr") cell.v = textOf(tagOne(c.body, "is")?.body || "");
        else if (raw != null && t === "s") { cell.v = shared[Number(raw)] ?? ""; if (shared[Number(raw)] == null) wordless++; }
        else if (raw != null && t === "b") cell.v = on(raw.trim());
        else if (raw != null && t === "str") cell.v = unescText(raw);
        else if (raw != null && t === "e") cell.v = unesc(raw);
        else if (raw != null && t === "d") {
          const d = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/.exec(raw.trim());
          cell.v = d ? toSerial(...d.slice(1).map((x) => Number(x || 0))) : unesc(raw);
          if (d && !cell.fmt) cell.fmt = cell.v % 1 ? "yyyy-mm-dd h:mm" : "yyyy-mm-dd";
        } else if (raw != null) { const n = Number(raw); cell.v = raw.trim() && Number.isFinite(n) ? n : unesc(raw); if (shift1904 && typeof cell.v === "number" && isDateFormat(cell.fmt)) from1904(cell); }
        // an error typed in stays an error, as a formula that gives it
        if (!fm && t === "e" && cell.v === fileError(cell.v)) { cell.f = `=${cell.v}`; delete cell.v; }
        if (fm) {
          const fa = attrs(fm[1]);
          let text = fm[2] != null ? unesc(fm[2]) : "";
          if (fa.t === "shared") {
            if (text) masters.set(fa.si, { text, r: p.r, c: p.c });
            else { const m = masters.get(fa.si); if (m) text = moveFormula("=" + m.text, p.r - m.r, p.c - m.c).slice(1); }
          }
          const g = fa.t === "array" ? parseRange(fa.ref) : null;
          if (g) ctx.spills.set(`${name.toLowerCase()}!${addr(p.r, p.c)}`, rangeText(g));
          if (text && fa.t !== "dataTable") formulas.push({ S, cell, text, at: { sheet: name, r: p.r, c: p.c, array: fa.t === "array" }, g });
        }
        if (cell.v == null && !cell.f && !cell.fmt && (!cell.s || faced) && !fm) continue;
        if (++cells > limits.cells) throw tooMuch(limits);
        S.cells[addr(p.r, p.c)] = cell;
      }
    }
    for (const col of tagAll(tagOne(xml, "cols")?.body || "", "col")) {
      const w = Number(col.a.width);
      const lo = Number(col.a.min), hi = Math.min(Number(col.a.max), lo + 200);
      for (let c = lo; c <= hi; c++) {
        const o = {};
        if (w && on(col.a.customWidth)) o.w = Math.max(4, Math.round(w * 7 + 5));
        if (on(col.a.hidden)) o.hidden = true;
        line("cols", c - 1, col.a);
        if (Object.keys(o).length) S.cols[colName(c - 1)] = o;
      }
    }
    // a closed group's lines are hidden by it, not by hand
    const outl = tagOne(xml, "outlinePr")?.a || {};
    S.groups = [...groupsFrom(lines.rows, "rows", outl.summaryBelow != null && !on(outl.summaryBelow)), ...groupsFrom(lines.cols, "cols", outl.summaryRight != null && !on(outl.summaryRight))];
    for (const axis of ["rows", "cols"]) for (const i of foldedLines(S, axis)) { const k = axis === "rows" ? String(i + 1) : colName(i), o = S[axis][k]; if (o) { delete o.hidden; if (!Object.keys(o).length) delete S[axis][k]; } }
    for (const m of tagEach(tagOne(xml, "mergeCells")?.body || "", "mergeCell")) {
      if (++cells > limits.cells) throw tooMuch(limits);
      const g = parseRange(m.a.ref);
      if (!g) continue;
      // A merge over a whole page or more is no title: drawing it would cost the page millions of cells.
      if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > MAX_MERGE) { odd.push({ what: `The merged cells ${m.a.ref} on “${name}”`, why: `they cover more than ${MAX_MERGE.toLocaleString("en-US")} cells, so they stay apart` }); continue; }
      S.merges.push(m.a.ref);
    }
    // the print settings: on its side, fit to one page or to the width (upright is any file's default: as fits best)
    const setup = tagOne(xml, "pageSetup"), pr = {};
    if (setup?.a.orientation === "landscape") pr.side = "landscape";
    if (on(tagOne(xml, "pageSetUpPr")?.a.fitToPage)) pr.fit = setup?.a.fitToHeight === "0" ? "width" : "page";
    const entry = book.sheets.find((x) => x.id === id), prints = names1.get(id) || {}, num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
    if (num(setup?.a.paperSize)) pr.paper = num(setup.a.paperSize);
    const edge = tagOne(xml, "pageMargins")?.a, sides = edge && ["left", "right", "top", "bottom", "header", "footer"].map((k) => num(edge[k]) ?? 0.5), middle = tagOne(xml, "printOptions")?.a || {};
    if (sides && sides.join() !== "0.7,0.7,0.75,0.75,0.3,0.3") pr.margins = sides;
    if (on(middle.horizontalCentered) || on(middle.verticalCentered)) pr.center = `${on(middle.horizontalCentered) ? "h" : ""}${on(middle.verticalCentered) ? "v" : ""}`;
    for (const [k, tag] of [["head", "oddHeader"], ["foot", "oddFooter"]]) { const t = unescText(tagOne(xml, tag)?.body || ""); if (t.trim()) pr[k] = t; }
    // where a new page begins, set by hand: before the line after each break
    for (const [k, tag, at] of [["pages", "rowBreaks", (n) => `${n + 1}:${n + 1}`], ["across", "colBreaks", (n) => `${colName(n)}:${colName(n)}`]]) {
      const l = tagAll(tagOne(xml, tag)?.body || "", "brk").filter((x) => on(x.a.man) && Number(x.a.id) > 0 && Number(x.a.id) < (k === "pages" ? 1048576 : 16384)).slice(0, 1000).map((x) => at(Number(x.a.id)));
      if (l.length) pr[k] = l.join();
    }
    Object.assign(pr, prints);
    if (printOf(pr)) entry.print = printOf(pr);
    if (/^(0|false)$/.test(tagOne(xml, "sheetView")?.a.showGridLines ?? "")) entry.bare = true;
    const tab = tagOne(xml, "tabColor"), tint = tab && rgbOf(`<color${Object.entries(tab.a).map(([k, v]) => ` ${k}="${v}"`).join("")}/>`);
    if (tint) book.sheets.find((x) => x.id === id).color = tint;
    fitRows(S, unfitted);
    const pane = tagOne(xml, "pane");
    if (pane && (pane.a.state === "frozen" || pane.a.state === "frozenSplit")) {
      const f = { rows: Number(pane.a.ySplit || 0), cols: Number(pane.a.xSplit || 0) };
      // What stays in place is what fits on a screen; more would hold the page still.
      if (!(f.rows <= MAX_FROZEN.rows && f.cols <= MAX_FROZEN.cols)) odd.push({ what: `The frozen ${f.rows} rows and ${f.cols} columns on “${name}”`, why: `more than a screen holds (${MAX_FROZEN.rows} rows, ${MAX_FROZEN.cols} columns), so nothing is frozen` });
      else S.frozen = f;
    }
    try { S.charts = readCharts({ get, sheetPath: path, sheet: S, own: name, names: book.names }); } catch { S.charts = []; }
    const filter = tagOne(xml.slice(xml.lastIndexOf("</sheetData>")), "autoFilter");
    S.tables = readTables([...[...ctx.tables.values()].filter((t) => t.sheet === name).map((t) => ({ g: t.g, name: t.name, header: t.header > 0, filter: t.filter, look: t.look })), { g: parseRange(filter?.a.ref), header: true, filter: filter?.body }], asked);
    const rest = xml.replace(/<sheetData\b[\s\S]*<\/sheetData>/, "");
    // (onto the cell itself: a formula goes into the one it was read with, further down)
    const more = (a, x) => Object.assign(S.cells[a] ||= {}, x);
    for (const { a, f, color } of readSparks(rest, name, rgbOf)) if (S.cells[a]?.v == null && !formulas.some((x) => x.S === S && x.cell === S.cells[a])) more(a, { f, ...(color && !S.cells[a]?.s?.color ? { s: { ...S.cells[a]?.s, color } } : {}) });
    for (const [a, note] of readNotes(get, path)) more(a, { note });
    for (const [a, link] of readLinks(rest, get, path)) more(a, { link });
    S.cf = [...readFormats(rest, dxfs, { rgbOf }), ...readChecks(rest)];
    for (const l of readLists(rest)) dropdowns.push({ S, name, ...l });
    sheets[id] = S;
  }
  // dropdowns, once every sheet is read: a list may stand on another one
  const ours = book.sheets.find((s) => s.hidden && new RegExp(`^${LISTS}( \\d+)?$`).test(s.name)), lists = new Map();
  for (const d of dropdowns) {
    const labels = d.labels || listed(d.ref, d.name, { found, sheets, names: book.names, locale: book.locale });
    // its options stay in the cells they stand in, and the list follows them
    let from = d.ref && !(ours && d.ref.includes(ours.name)) ? d.ref : null;
    if (from) try { parse(`=${from}`); } catch { from = null; }
    if (!labels.length && !from) continue;
    const kept = lists.get(d.S) || 0, more = listRules({ ...d, labels }, from), ruled = more.length > 0 && kept + more.length <= 5000;
    if (ruled) { more.forEach((f, i) => d.S.cf.push({ id: `l${kept + i + 1}x`, ...f })); lists.set(d.S, kept + more.length); }
    const options = labels.slice(0, 1000).map((label) => ({ label }));
    let last = -1;
    for (const g of d.ranges) {
      const all = !ruled && (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 500;
      // a list set far down an empty column: as far as the sheet is filled
      if (!all && last < 0) for (const a of Object.keys(d.S.cells)) last = Math.max(last, parseAddr(a).r);
      for (const a of within(d.S, all ? g : { ...g, r2: Math.min(g.r2, last) })) {
        // (under a rule an empty cell is one already)
        if (ruled && d.S.cells[a]?.v == null) continue;
        if (!d.S.cells[a] && ++cells > limits.cells) throw tooMuch(limits);
        Object.assign(d.S.cells[a] ||= {}, { type: "dropdown", ...(options.length ? { options } : {}) });
      }
    }
  }
  // our own sheet of long lists goes, when nothing else reads it
  if (ours && dropdowns.some((d) => d.ref?.includes(ours.name)) && !formulas.some((f) => f.text.includes(ours.name)) && !Object.values(book.names).some((n) => n.includes(ours.name))) {
    book.sheets.splice(book.sheets.indexOf(ours), 1);
    delete sheets[ours.id];
  }
  const googles = [];
  let lost = [];
  for (const { S, cell, text, at, g } of formulas) {
    if (isGoogles(text)) { googles.push({ S, cell, text, at }); continue; }
    const f = openFormula(text, ctx, at), no = f == null ? [] : notOurs(f, ctx.kept);
    // its last value stays, also of one with a function that isn't here, unless that was an error
    if (f == null || (no.length && cell.v != null && cell.v !== fileError(cell.v))) { lost.push({ ...at, no, f, cell }); continue; }
    cell.f = f; delete cell.v;
    // the values under a formula that spills are its own: it fills them again
    if (g && !no.length) for (const a of within(S, g)) {
      const under = S.cells[a];
      // an error among them was read as one typed in
      if (!under || under === cell || (under.f && under.f !== `=${fileError(under.f.slice(1))}`)) continue;
      delete under.v; delete under.f;
      if (!Object.keys(under).length) delete S.cells[a];
    }
  }
  for (const S of Object.values(sheets)) for (const [a, cell] of Object.entries(S.cells)) if (!Object.keys(cell).length) delete S.cells[a];
  const out = { book: normalizeBook(book), sheets };
  if (googles.length) lost.push(...openGoogles(out, googles, ctx));
  openPivots(out);
  try { if (openPivotTables({ get, found, model: out, tables: ctx.tables })) lost = openPivotReaders(out, lost); } catch (e) { if (e instanceof ZipTooBig) throw e; console.error(e); }
  if (asked.size) try { const e = createEngine(out); for (const [sid, S] of Object.entries(sheets)) for (const t of S.tables) if (asked.has(t)) settleFilter(S, sid, t, asked.get(t), e.show); } catch {}
  if (Object.values(sheets).some((S) => S.charts.length)) try { settleCharts(out, createEngine(out)); } catch {}
  try { out.left = leftInFile({ get, wb, wbRels, found, book: out.book, sheets, lost, strings: partOf("sharedStrings", "xl/sharedStrings.xml") }); } catch (e) { if (!(e instanceof ZipTooBig)) console.error(e); out.left = [{ what: "Comments, pictures and the like", why: "whether the file has any couldn't be read" }]; }
  if (wordless) out.left.push({ what: wordless === 1 ? "The words in a cell" : `The words in ${wordless.toLocaleString("en-US")} cells`, why: "the file has lost its list of words, so those cells are empty" });
  out.left.push(...odd);
  if (longFmts) out.left.push({ what: longFmts === 1 ? "A number format" : `${longFmts} number formats`, why: `longer than the ${MAX_FMT} characters Excel takes, so those cells show their plain values` });
  return out;
}

// A PIVOT formula (from Claude's sheets, say) comes with its last values in the cells it spills into: those go, so
// the formula spills again and follows its data.
function openPivots(model) {
  if (!Object.values(model.sheets).some((S) => Object.values(S.cells).some((c) => isPivotFormula(c.f)))) return;
  let engine;
  try { engine = createEngine(model); } catch { return; }
  for (const [sid, S] of Object.entries(model.sheets)) {
    for (const [a, cell] of Object.entries(S.cells)) {
      if (!isPivotFormula(cell.f)) continue;
      const p = parseAddr(a);
      const g = engine.spillArea(sid, p.r, p.c);
      if (!g) continue;
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        const k = addr(r, c);
        if (k !== a && S.cells[k] && !S.cells[k].f) delete S.cells[k];
      }
    }
  }
}

// A cell of a file that counts its days from 1904, as a day counted from 1900. A length of time ([h]:mm, or under a day in
// a clock's format) is the same in both; one below zero, which only such a file has, takes a format that can show it.
function from1904(cell) {
  if (/\[(h+|m+|s+)\]/i.test(cell.fmt)) return;
  if (dateKind(cell.fmt) === "date" || cell.v >= 1) cell.v += 1462;
  else if (cell.v < 0) cell.fmt = cell.fmt.replace(/h+/i, "[h]");
}
