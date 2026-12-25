// OpenRender sheets: what each field of a cell, a column, a table, a chart may hold. An op's cells go through here, and
// one of the wrong kind is refused in words; a file written by hand or by an agent skips the ops, so what can't be read
// in it is left out and everything after (the engine, the grid, the Excel and CSV files) finds the kinds it knows.
//
//   fitCell(cell, bad)           the cell with every field of its kind ("14" as a size is 14), the same object when it
//                                is. bad(words) is told of a field that doesn't fit, which is then left out
//   fitLink(text, bad), linkOf(cell, {value, evalText})      a cell's link, and where a cell leads
//   fitOptions(list, bad)        a dropdown's options: [{label, color?}], from names alone too
//   fitSizes, fitFrozen, fitTable, fitChart, fitRule      the parts of a sheet's file

import { parseAddr, addr, colIndex, colName, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { own } from "./own.js";
import { typedHref, webHref } from "./links.js";

export const CHART_TYPES = ["bar", "line", "stacked", "column", "area", "pie", "scatter", "donut", "combo", "waterfall", "histogram", "radar"];
// The kinds that came after the first seven are saved beside one of those ({type: "pie", kind: "donut"}), so a page or a
// server from before them (live, or after a rollback) draws the nearest it knows and keeps the kind when it writes the sheet
// again. A kind counts only beside its own type: one changed there to another type is that type.
export const KIND_BASE = { donut: "pie", combo: "bar", waterfall: "bar", histogram: "bar", radar: "line" };
export const chartSaved = (c) => (KIND_BASE[c?.type] ? { ...c, type: KIND_BASE[c.type], kind: c.type } : c);
export const CELL_TYPES = ["checkbox", "dropdown", "date", "person"];
const SAID = { b: "bold", i: "italic", u: "underline", st: "strike", al: "align", va: "valign" };
// How far a cell's words stand in from its side, in steps, and how far they are turned, in degrees to the left (90: they
// read upwards) or, below 0, to the right; 255: letters under each other. As Excel has them.
export const MAX_INDENT = 15, INDENT = 10, STACKED = 255;
export const isTurn = (n) => Number.isInteger(n) && (n === STACKED || (n >= -90 && n <= 90));
const FLAGS = ["b", "i", "u", "st"], TEXTS = ["al", "va", "color", "fill", "wrap", "font", "bt", "bb", "bl", "br", "uk", "vs", "jy", "dd", "du", "pat"];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const numOf = (v) => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) ? n : null; };
const wordOf = (v) => (typeof v === "string" ? v : numOf(v) != null ? String(v) : null);
const quiet = () => {};
// o with some of its fields as given here, undefined for one that goes; o itself when that changes nothing.
function withFields(o, fields) {
  const diff = Object.entries(fields).filter(([k, v]) => (v === undefined ? Object.hasOwn(o, k) : own(o, k) !== v));
  if (!diff.length) return o;
  const out = { ...o };
  for (const [k, v] of diff) if (v === undefined) delete out[k]; else out[k] = v;
  return out;
}

// ---------- a cell

function fitStyle(s, bad) {
  if (!isObj(s)) return bad('s is an object: {b: true, fill: "#fde68a", ...}');
  const out = {};
  for (const k of FLAGS) if (own(s, k) != null) {
    if (![true, false, 1, 0].includes(s[k])) bad(`${SAID[k]} is true or false, not ${JSON.stringify(s[k])}`);
    out[k] = s[k] ? true : undefined;
  }
  for (const k of TEXTS) if (own(s, k) != null && typeof s[k] !== "string") out[k] = bad(`${SAID[k] || k} is ${/^(color|fill)$/.test(k) ? 'a colour like "#fde68a"' : "text"}, not ${JSON.stringify(s[k])}`);
  if (own(s, "size") != null) { const n = numOf(s.size); out.size = n > 0 ? clamp(n, 1, 409) : bad("size is a number"); }
  if (own(s, "in") != null) { const n = numOf(s.in); out.in = n == null || n < 0 ? bad(`indent is 0 to ${MAX_INDENT}`) : Math.min(MAX_INDENT, Math.round(n)) || undefined; }
  if (own(s, "ro") != null) { const n = numOf(s.ro); out.ro = isTurn(n) ? n || undefined : bad("rotate is -90 to 90 degrees, 90 reading upwards"); }
  return withFields(s, out);
}
export function fitOptions(list, bad = quiet) {
  if (!Array.isArray(list)) return bad("options is a list: [{label, color}]");
  const out = list.map((o) => {
    const label = wordOf(isObj(o) ? o.label ?? "" : o);
    if (label == null) { bad("options is a list: [{label, color}]"); return null; }
    if (isObj(o) && o.color != null && typeof o.color !== "string") bad("an option's color is text");
    return isObj(o) && typeof o.label === "string" ? withFields(o, { color: typeof o.color === "string" && o.color ? o.color : undefined }) : { label };
  }).filter((o) => o?.label);
  return out.length === list.length && out.every((o, i) => o === list[i]) ? list : out;
}
export function fitCell(cell, bad = quiet) {
  // a value alone
  if (!isObj(cell)) return Array.isArray(cell) || cell == null ? null : typeof cell === "string" && /^=./.test(cell) ? { f: cell } : { v: cell };
  const out = {}, has = (k) => own(cell, k) != null;
  if (has("v") && !["string", "boolean"].includes(typeof cell.v) && numOf(cell.v) == null) {
    bad("v is a number, text, or true or false");
    out.v = typeof cell.v === "object" ? (typeof cell.v.error === "string" ? cell.v.error : JSON.stringify(cell.v)) : undefined;
  }
  if (has("f") && !(typeof cell.f === "string" && /^=./.test(cell.f))) {
    bad("f is a formula that starts with =");
    out.f = typeof cell.f === "string" && /^[^=]/.test(cell.f) ? `=${cell.f}` : undefined;
  }
  if (has("fmt") && typeof cell.fmt !== "string") out.fmt = bad("fmt is a number format like 0.00 or yyyy-mm-dd");
  if (has("s")) out.s = fitStyle(cell.s, bad);
  if (has("type") && !CELL_TYPES.includes(cell.type)) out.type = bad(`type is one of ${CELL_TYPES.join(", ")}`);
  if (has("rt") && !(Array.isArray(cell.rt) && cell.rt.length <= 2000 && cell.rt.every((x) => isObj(x) && typeof x.t === "string" && Object.entries(x).every(([k, v]) => (["b", "i", "u", "st"].includes(k) ? typeof v === "boolean" : k === "size" ? numOf(v) > 0 && v <= 409 : ["t", "color", "font", "vs"].includes(k) && typeof v === "string"))))) out.rt = undefined;
  if (has("options")) out.options = fitOptions(cell.options, bad);
  if (has("protected") && cell.protected !== true) out.protected = cell.protected ? true : undefined;
  if (has("note") && (typeof cell.note !== "string" || !cell.note.trim() || cell.note.length > MAX_NOTE)) { if (typeof cell.note !== "string") bad("note is text"); out.note = typeof cell.note === "string" && cell.note.trim() ? cell.note.slice(0, MAX_NOTE) : undefined; }
  if (has("link")) out.link = fitLink(cell.link, bad);
  return withFields(cell, out);
}
// A cell's note is as long as Excel lets one be; its link leads to a web address, a mail address, or cells of this book:
// "#Prices!B4", "#B4", "#Sales" (a named range).
export const MAX_NOTE = 32767;
export function fitLink(v, bad = quiet) {
  if (typeof v !== "string") return bad("link is text: an address, or #Sheet1!A1");
  const t = v.trim();
  if (!t) return undefined;
  if (t.startsWith("#")) return t.length > 1 ? t.slice(0, 2000) : undefined;
  const h = t.startsWith("/") ? null : typedHref(/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(t) ? `mailto:${t}` : t);
  return h && h.length <= 8000 && !/\s/.test(h) ? h : bad("link is a web address, a mail address, or #Sheet1!A1");
}

// Where a cell leads: {href, own: true when the link is set on the cell}, or null. Else it is what =HYPERLINK(address, name)
// leads to, or the words themselves when they are a whole web address.
export const isLinkFormula = (f) => typeof f === "string" && /\bHYPERLINK\s*\(/i.test(f);
export function linkOf(cell, { value, evalText }) {
  if (!cell) return null;
  const own = cell.link && fitLink(cell.link);
  if (own) return { href: own, own: true };
  // where the formula leads: the same one with each HYPERLINK giving its first part instead of its name
  if (isLinkFormula(cell.f)) {
    const to = evalText(cell.f.replace(/\bHYPERLINK\s*\(/gi, "CHOOSE(1,"));
    const href = typeof to === "string" && /[.:#@]/.test(to) ? fitLink(to) : null;
    return href ? { href } : null;
  }
  const v = cell.f ? value : cell.v;
  const href = typeof v === "string" && v.length < 2000 ? webHref(v) : null;
  return href ? { href } : null;
}
// ---------- the rest of a sheet's file

// {B: {w, hidden?}} or {"2": {h, hidden?}}; a size alone is the width or the height.
// A whole column's format, {fmt?, s?}: what a cell written there later takes (viewer/sheet-ops.js cells.format).
function lookOf(v) {
  if (!isObj(v)) return undefined;
  const out = {};
  if (typeof own(v, "fmt") === "string" && v.fmt) out.fmt = v.fmt;
  if (isObj(own(v, "s"))) { const s = fitStyle(v.s, quiet); if (s && Object.keys(s).length) out.s = s; }
  return Object.keys(out).length ? out : undefined;
}
export function fitSizes(bag, axis) {
  const out = {}, size = axis === "cols" ? "w" : "h";
  for (const [k, v] of Object.entries(isObj(bag) ? bag : {})) {
    const i = axis === "cols" ? (/^[A-Za-z]{1,3}$/.test(k) ? colIndex(k) : -1) : /^\d{1,7}$/.test(k) ? Number(k) - 1 : -1;
    if (i < 0 || i >= (axis === "cols" ? MAX_COLS : MAX_ROWS)) continue;
    const o = isObj(v) ? v : { [size]: v };
    const px = (n) => (n > 0 ? clamp(n, 1, 2000) : undefined);
    const fit = withFields(o, { w: px(numOf(own(o, "w"))), h: px(numOf(own(o, "h"))), hidden: own(o, "hidden") === "filter" ? "filter" : own(o, "hidden") ? true : undefined, look: axis === "cols" ? lookOf(own(o, "look")) : undefined });
    if (Object.keys(fit).length) out[axis === "cols" ? colName(i) : String(i + 1)] = fit;
  }
  return out;
}
export function fitFrozen(f) {
  const whole = (v, max) => clamp(Math.floor(numOf(v) ?? 0), 0, max - 1);
  return { rows: whole(f?.rows, MAX_ROWS), cols: whole(f?.cols, MAX_COLS), ...(f?.colsSet === true ? { colsSet: true } : {}) };
}

const idOf = (x) => wordOf(own(x, "id")) ?? undefined;
// The colours a table has of its own, from the Excel style it came with: {name, head?, ink?, body?, band?, line?}.
function lookIn(x) {
  if (!isObj(x)) return undefined;
  const ok = (k) => (k === "name" ? typeof x[k] === "string" && x[k].length < 80 : /^#[0-9a-f]{6}$/i.test(x[k])), keys = ["name", "head", "ink", "body", "band", "line"].filter(ok);
  return keys.length === Object.keys(x).length ? x : keys.length ? Object.fromEntries(keys.map((k) => [k, x[k]])) : undefined;
}
export function fitTable(t) {
  const filters = {};
  for (const [k, f] of Object.entries(isObj(t.filters) ? t.filters : {})) {
    if (!/^\d{1,5}$/.test(k) || !isObj(f)) continue;
    const values = Array.isArray(f.values) ? f.values.map((v) => (v == null ? "" : wordOf(v) ?? String(v))) : undefined;
    const fit = withFields(f, { values: values && f.values.every((v, i) => v === values[i]) ? f.values : values, op: typeof f.op === "string" ? f.op : undefined, value: wordOf(f.value) == null ? undefined : f.value, value2: wordOf(f.value2) == null ? undefined : f.value2, tests: undefined });
    if (fit.op === "either") { const tests = (Array.isArray(f.tests) ? f.tests : []).filter((x) => x && typeof x === "object" && typeof x.op === "string" && x.op !== "either").slice(0, 12).map((x) => withFields(x, { value: wordOf(x.value) == null ? undefined : x.value, value2: wordOf(x.value2) == null ? undefined : x.value2, values: undefined, tests: undefined })); if (!tests.length) continue; fit.tests = tests; }
    if (fit.values || fit.op) filters[k] = fit;
  }
  return { ...withFields(t, { id: idOf(t), name: wordOf(t.name) || undefined, query: wordOf(t.query) || undefined, filters: undefined, look: lookIn(t.look) }), ...(Object.keys(filters).length ? { filters } : {}) };
}
export function fitChart(c) {
  const at = typeof c.at === "string" ? parseAddr(c.at) : null, flag = (v) => (typeof v === "boolean" ? v : undefined);
  return {
    ...withFields(c, {
      id: idOf(c), type: KIND_BASE[c.kind] && KIND_BASE[c.kind] === c.type ? c.kind : CHART_TYPES.includes(c.type) ? c.type : "bar", kind: undefined, range: typeof c.range === "string" ? c.range : "", at: at ? addr(at.r, at.c) : "A1",
      title: wordOf(c.title) || undefined, legend: ["right", "top", "left"].includes(c.legend) ? c.legend : flag(c.legend), values: c.values ? true : undefined, head: flag(c.head), labels: flag(c.labels), stacked: c.stacked === "percent" ? "percent" : c.stacked ? true : undefined, byRows: c.byRows ? true : undefined, hidden: c.hidden ? true : undefined,
      group: c.group === "label" || c.group === "month" ? c.group : undefined, top: Number.isInteger(c.top) && c.top && Math.abs(c.top) <= 1000 ? c.top : undefined, auto: c.auto ? true : undefined,
    }),
    dx: numOf(c.dx) ?? 0, dy: numOf(c.dy) ?? 0, w: clamp(numOf(c.w) ?? 400, 160, 2400), h: clamp(numOf(c.h) ?? 240, 120, 1600),
  };
}
// A conditional format's rule.
export function fitRule(rule, bad = quiet) {
  const out = {};
  for (const k of ["value", "value2", "min", "max", "mid"]) if (own(rule, k) != null && !["string", "number", "boolean"].includes(typeof rule[k])) out[k] = bad(`the rule's ${k} is a number or text`);
  for (const k of ["fill", "color", "name", "show", "icons", "holds", "op", "words", "title", "ask"]) if (own(rule, k) != null && typeof rule[k] !== "string") out[k] = bad(`the rule's ${k} is text`);
  for (const k of ["b", "i", "u", "st", "reverse", "bare", "stop", "refuse", "warn"]) if (own(rule, k) != null && rule[k] !== true) out[k] = rule[k] ? true : undefined;
  if (own(rule, "options") != null && !(Array.isArray(rule.options) && rule.options.every((o) => typeof o === "string"))) out.options = bad('the rule\'s options are texts: ["Yes", "No"]');
  // a scale's colours, and where each begins: "min", "max", a number, "p50", "50%"
  const hexes = (l) => Array.isArray(l) && (l.length === 2 || l.length === 3) && l.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c));
  if (own(rule, "colors") != null && !hexes(rule.colors)) out.colors = bad('the rule\'s colors are two or three: ["#f8696b", "#ffeb84", "#63be7b"]');
  if (own(rule, "points") != null && !(Array.isArray(rule.points) && rule.points.length >= 2 && rule.points.length <= 5 && rule.points.every((p) => (typeof p === "number" ? Number.isFinite(p) : typeof p === "string" && /^(min|max|p\d+(\.\d+)?|\d+(\.\d+)?%)$/.test(p))))) out.points = bad('the rule\'s points are two to five of "min", "max", a number, "p50" or "50%"');
  return withFields(rule, out);
}
