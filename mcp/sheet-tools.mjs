// OpenRender MCP tools for sheets: read a sheet as the person sees it (values worked out by the same engine as the
// page), set a block of cells, format a range, and any sheet op (rows, columns, sheets, tables, sort, filters, charts,
// merges, freezing, named ranges, conditional formats). Every call goes through the server's HTTP API as the agent,
// so the person's open page shows each change at once and keeps what they are typing.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseAddr, parseRange, rangeText, blocksOf } from "../viewer/sheet-formula.js";
import { say } from "./say.mjs";
import { selectedNow } from "./selected.mjs";
import { sheetSystemLine } from "./ds-tools.mjs";
import { FUNCS } from "../viewer/sheet-funcs.js";
import { decodeText } from "../viewer/dash-page.js";
import { keptKind, agentKind, kindSaid } from "../viewer/chart-kinds.js";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };
const sheet = str("Else first.");
const base = str("From your last read; refused if rows moved.");
const over = { type: "boolean", description: "Protected cells too, if asked." };

// Functions by a word, or by their names with commas between: [{name, args, about}].
// Rows written right under the data that the ranges over it took in: said, as the person's page says it.
function grewText(results) {
  const list = (results || []).filter((x) => x?.grew?.length);
  if (!list.length) return "";
  const rows = [...new Set(list.flatMap((x) => x.rows))].sort((a, b) => a - b);
  const what = [...new Set(list.flatMap((x) => x.grew).map((g) => (g.kind === "formula" || g.kind === "pivot" ? `${g.sheet}!${g.at}` : g.kind === "chart" ? `the chart${g.title ? ` “${g.title}”` : ""}` : g.kind === "table" ? `the table${g.name ? ` ${g.name}` : ""}` : g.kind === "colours" ? `the colour rule on ${g.range}` : `the name ${g.name}`)))];
  return ` ${rows.length > 1 ? `Rows ${rows[0] + 1} to ${rows.at(-1) + 1} are` : `Row ${rows[0] + 1} is`} under the data, so these take ${rows.length > 1 ? "them" : "it"} in now: ${what.join(", ")} (undo_change takes it all back).`;
}

export function functionHelp(search = "") {
  const q = String(search || "").trim(), names = q.split(/[\s,]+/).map((x) => x.replace(/\(.*$/, "").toUpperCase()).filter((x) => FUNCS[x]);
  const word = q.toLowerCase(), all = Object.keys(FUNCS).sort();
  const hit = !q ? all : names.length && (names.length > 1 || names[0] === q.toUpperCase()) ? names : all.filter((n) => n.toLowerCase().includes(word) || FUNCS[n].desc.toLowerCase().includes(word));
  return hit.map((n) => ({ name: n, args: FUNCS[n].args, about: FUNCS[n].desc }));
}

export const SHEET_TOOLS = [
  {
    name: "get_sheet",
    description: "A sheet as shown: values, tabs, tables, views, sources, charts, merges.",
    inputSchema: obj({ id, sheet, range: str("A1:F40; else up to 4000 cells."), formulas: { type: "boolean" }, formats: { type: "boolean" }, view: str("A saved view, or \"shared\"."), full: { type: "boolean", description: "Texts uncut." }, version: {} }, ["id"]),
  },
  {
    name: "sheet_functions",
    description: "Formula functions: what each takes.",
    inputSchema: obj({ search: str("A name or a word.") }),
  },
  {
    name: "set_cells",
    description: "Write cells from at: =SUM(B2:B9) is a formula, \"12%\" reads as typed unless raw, null clears. Answers with them as shown.",
    inputSchema: obj({
      id, sheet, at: str("Top left: A1."),
      values: { type: "array", description: "Rows: [[\"Tea\", 3.5]]", items: { type: "array", items: {} } },
      raw: { type: "boolean" }, base, over,
    }, ["id", "at", "values"]),
  },
  {
    name: "format_cells", also: "edit_sheet",
    description: "Format a range; false or null clears a style.",
    inputSchema: obj({
      id, sheet, range: str("A1:D1, B:B or 2:2."),
      fmt: str("0.00, #,##0, 0%, yyyy-mm-dd, €#,##0, @ (text)..."),
      bold: { type: "boolean" }, italic: { type: "boolean" }, underline: { type: "boolean" }, strike: { type: "boolean" },
      color: { type: "string" }, fill: { type: "string" },
      align: { enum: ["left", "center", "right"] }, valign: { enum: ["top", "middle", "bottom"] },
      wrap: { enum: ["wrap", "overflow", "clip"] }, size: { type: "number" },
      borders: { enum: ["all", "outer", "inner", "top", "bottom", "left", "right", "none"] },
      borderColor: { type: "string" }, borderStyle: { enum: ["thin", "medium", "thick", "double", "dashed", "dotted"] }, base,
      type: { enum: ["checkbox", "dropdown", "date", "person", null] },
      options: { type: "array", description: "Texts or {label, color}.", items: {} }, over,
    }, ["id", "range"]),
  },
  {
    name: "fill_from_source",
    description: "Fill cells from a web address or file, or refresh. Cells it would overwrite come back: ask, then over: true.",
    inputSchema: obj({ id, sheet, url: { type: "string" }, path: { type: "string" }, at: str("Else A1"), source: str("Refresh: its id"), format: { enum: ["csv", "tsv", "json"] }, over: { type: "boolean" }, base }, ["id"]),
  },
  {
    name: "edit_sheet",
    description: [
      "In order, all or none; sheet: else the first; |: or.",
      "cells.set {at, values}, cells.clear {range}, cells.format {range, fmt: 0.00|0%|yyyy-mm-dd|@, bold, italic, color, fill, size, align, wrap, type: checkbox|dropdown|date|person, options, note, link}, cells.borders {range, kind: all|outer|none}, cells.fill {from, to}, cells.copy {from, to}, cells.replace {find, replace}",
      "rows|cols.insert|delete|group|ungroup|move|fold|resize|hide {at: 5|C, count?, to?, size?}, freeze {rows, cols}, merge|unmerge {range}",
      "sheet.add|rename|move|duplicate|delete|hide|protect|color|gridlines, protect.range {range, on}, sheet.print {landscape, fit: page, area}",
      "table.add {range}, table.update|remove {table}, sort {range|table, by: [{col, desc?}]}, filter.set|clear {table, col, values}, view.add|update|remove|apply, source.update|remove {source, url?, every?: minutes, 0: never}",
      "chart.add {type: column|bar across|stacked|line|area|pie|donut|combo|waterfall|histogram|radar|scatter, range: A1:A9,C1:C9 (or in rows), title, group: label|month, top: 10}, chart.update|remove {chart}",
      "cf.add {range, rule: {kind: scale|bars|icons|gt|lt|between|contains|eq|formula|check, value, fill}} (=B3 on C3:C20: by row; =$G3>0: rows), cf.remove, name.set|remove {name, ref}, book.update",
      "pivot.add {from, rows: [field], values: [{field, by: sum|count|average}]}, pivot.update",
    ].join("\n"),
    inputSchema: obj({ id, ops: { type: "array", description: "[{op: rows.insert, at: 5}]", items: { type: "object" } }, base, over }, ["id", "ops"]),
  },
];

// A file on this computer as what the server takes: {text, file}.
export function readSource(file, Err = Error) {
  const p = path.resolve(String(file).replace(/^~(?=$|\/)/, os.homedir()));
  if (!/\.(csv|tsv|txt|json)$/i.test(p)) throw new Err(`${path.basename(p)} is not a .csv, .tsv or .json file${/\.xlsx?$/i.test(p) ? "; import_file brings an Excel file in, with this sheet's id as new tabs" : ""}`);
  let text;
  try { if (fs.statSync(p).size > 10 << 20) throw new Err(`${path.basename(p)} is over 10 MB`); text = decodeText(fs.readFileSync(p)); } catch (e) { throw e instanceof Err && !e.code ? e : new Err(e.code === "ENOENT" ? `there is no file ${file}` : `cannot read ${file}: ${e.code || e.message}`); }
  return { text, file: path.basename(p) };
}

const CUT = 40;
const oneLine = (s) => String(s ?? "").replace(/\s+/g, (x) => (x.includes("\n") ? " ⏎ " : x));
// A table of shown values with column letters and row numbers. full: whole texts, else cut to a readable width.
export function sheetTable(v, { full = false } = {}) {
  if (!v.rows.length) return "(empty)";
  // A1:C9, or a whole row (1:1) or column (A:C) as a range can be written
  const m = /^([A-Z]+)?(\d+)?/.exec(v.range);
  const c0 = m[1] ? colIdx(m[1]) : 0, r0 = m[2] ? Number(m[2]) : 1;
  const cut = (s) => { s = oneLine(s); return s.length > CUT && !full ? s.slice(0, CUT - 1) + "…" : s; };
  const cols = v.rows[0].length;
  const w = [];
  for (let c = 0; c < cols; c++) w[c] = Math.min(CUT, Math.max(colName(c0 + c).length, ...v.rows.map((r) => cut(r[c]).length)));
  const no = (i) => v.rowNumbers?.[i] ?? r0 + i, rw = String(v.rowNumbers ? Math.max(...v.rowNumbers) : r0 + v.rows.length - 1).length;
  const head = " ".repeat(rw) + " | " + w.map((x, c) => colName(c0 + c).padEnd(x)).join(" | ");
  const lines = v.rows.map((r, i) => String(no(i)).padStart(rw) + " | " + w.map((x, c) => cut(r[c]).padEnd(x)).join(" | ").trimEnd());
  return [head, ...lines].join("\n");
}
// Formats by cell -> a line for each format and the ranges that have it.
function formatLines(formats) {
  const by = new Map();
  for (const [a, f] of Object.entries(formats)) { const k = JSON.stringify(f); if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
  return [...by].map(([k, at]) => `${blocksOf(at).join(", ")} ${k}`);
}

// The batch with its columns made wide enough for what it writes: cols.fit (viewer/sheet-ops.js) goes in before anything
// that moves cells or sheets, and at the end. -> {ops, at: where each op of list is in it}
const MOVES = /^((rows|cols)\.(insert|delete|move)|sort|sheet\.|cells\.copy)/;
function fitted(list) {
  const out = [], at = [], wait = new Map();
  const flush = () => { for (const [s, ranges] of wait) out.push({ op: "cols.fit", ...(s ? { sheet: s } : {}), ranges }); wait.clear(); };
  for (const op of list) {
    if (MOVES.test(op?.op)) flush();
    at.push(out.push(op) - 1);
    const p = op?.op === "cells.set" && Array.isArray(op.values) && op.values.every(Array.isArray) ? parseAddr(op.at) : null;
    const range = p ? rangeText({ r1: p.r, c1: p.c, r2: p.r + Math.max(1, op.values.length) - 1, c2: p.c + Math.max(1, ...op.values.map((r) => r.length)) - 1 }) : op?.op === "cells.fill" && parseRange(op.to) ? op.to : null;
    if (range) { const s = op.sheet || ""; if (!wait.has(s)) wait.set(s, []); wait.get(s).push(range); }
  }
  flush();
  return { ops: out, at };
}

const FEW = 5;           // errors shown with their formula
const SMALL = 60;        // cells a write shows by itself
const TOP = 5, END = 2;  // the rows a bigger one shows, at its start and its end
function colIdx(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
function colName(c) { let s = ""; c += 1; while (c > 0) { const k = (c - 1) % 26; s = String.fromCharCode(65 + k) + s; c = Math.floor((c - 1) / 26); } return s; }

// What each op takes, for edit_sheet: a word there isn't would do nothing without a sign of it. After the / : taken, not said.
const LINES = { insert: "at count", delete: "at count", move: "at count to", resize: "at count size", hide: "at count hidden", group: "at count", ungroup: "at count", fold: "at group count closed" };
const FORMAT = "bold italic underline strike color fill size align valign wrap", CHART = "type range title group top stacked legend values at w h labels head byRows hidden / dx dy auto id";
const VIEW = "name table filters query sort / tables at id", PIVOT = "from rows cols values filters at name / range columns after id";
export const TAKES = Object.fromEntries(Object.entries({
  "cells.set": "at values raw / rows grow", "cells.clear": "range what", "cells.format": `range fmt ${FORMAT} type options note link / style protected strikethrough indent rotate font b i u st al va in ro bt bb bl br`,
  "cells.borders": "range kind color style", "cells.fill": "from to / skip fromRows toRows grow", "cells.copy": "from to fromSheet values cut / skip fromRows toRows cells grow", "cells.replace": "find replace range all matchCase whole in / skip",
  ...Object.fromEntries(["rows", "cols"].flatMap((x) => Object.entries(LINES).map(([k, v]) => [`${x}.${k}`, `${v} / id widen fit`]))),
  "sheet.add": "name at / id print color bare", "sheet.rename": "name", "sheet.move": "to / after", "sheet.duplicate": "name / id", "sheet.hide": "hidden", "sheet.protect": "on", "sheet.print": "landscape fit area", "sheet.color": "color", "sheet.gridlines": "on", "sheet.delete": "",
  freeze: "rows cols", merge: "range", unmerge: "range", sort: "range table by header / at col desc order c1 c2 follow",
  "table.add": "range name header / id auto own", "table.update": "table range name header / at grow look", "table.remove": "table / at",
  "filter.set": "table col values test value value2 tests query / at", "filter.clear": "table col / at",
  "view.add": VIEW, "view.update": `view ${VIEW}`, "view.remove": "view", "view.apply": "view sort",
  "source.update": "source url every / name kind format", "source.remove": "source", "chart.add": CHART, "chart.update": `chart ${CHART}`, "chart.remove": "chart",
  "cf.add": "range rule / id", "cf.remove": "id", "name.set": "name ref", "name.remove": "name", "protect.range": "range on", "book.update": "locale timeZone", "pivot.add": PIVOT, "pivot.update": PIVOT,
}).map(([k, v]) => { const [said, taken = ""] = v.split("/"); return [k, [said, taken].map((x) => x.split(" ").filter(Boolean))]; }));
const MEANT = { background: "fill", backgroundColor: "fill", bg: "fill", fontSize: "size", fontColor: "color", width: "size", height: "size", format: "fmt", numberFormat: "fmt", n: "count", row: "rows", col: "cols", title: "name", to: "count" };
// "Nothing was written: op 3 (cols.resize) has no "width": use size. It takes at, count, size", or null
export function oddKey(list) {
  for (const [i, o] of list.entries()) {
    const has = o && Object.hasOwn(TAKES, o.op) ? TAKES[o.op] : null, odd = has && Object.keys(o).find((k) => k !== "op" && k !== "sheet" && !has[0].includes(k) && !has[1].includes(k));
    if (odd) return `Nothing was written: ${list.length > 1 ? `op ${i + 1} (${o.op})` : o.op} has no ${JSON.stringify(odd)}${has[0].includes(MEANT[odd]) ? `: use ${MEANT[odd]}` : ""}. It takes ${has[0].join(", ") || "only sheet"}`;
  }
  return null;
}

export function makeSheetTools({ when = (t) => t, client, artifactLink, agent, platform, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const url = (aid) => `/api/artifacts/${enc(aid)}/sheet`;
  const pretty = say;

  async function sheetOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "sheet") throw new ToolError(`${aid} is a ${a.type}; this tool works on sheets`);
    return a;
  }
  // How far this agent has read each sheet. Someone who put in, took out or sorted rows after that moved the cells it
  // knows: the server refuses the write, and nothing is in the wrong row. Where this map doesn't live on (the hosted
  // site), the agent gives the base that was printed.
  const read = new Map(), me = `mcp-${Math.random().toString(36).slice(2, 10)}`;
  const baseText = ({ seq, run }) => `${seq}.${run}`;
  // An agent that only wrote knows the rows as they were at its first write. (Not after a read: a write that names no
  // cell goes through though rows moved, and they are still not where it read them.)
  const first = (aid, r) => { if (r.run && !read.has(aid)) read.set(aid, { seq: r.seq, run: r.run }); };
  function sinceOf(aid, given) {
    if (given == null || given === "") return read.get(aid);
    const m = /^(\d+)\.(.+)$/.exec(String(given));
    if (!m) throw new ToolError("base is what get_sheet printed after “base:”, or leave it out");
    return { seq: Number(m[1]), run: m[2] };
  }
  // how: {base, over} as the agent gave them.
  const send = (aid, list, since, over, based) => client.call("POST", `${url(aid)}/ops`, { ops: list, client: me, ...(over ? { over: true } : {}), ...(since ? { since } : {}), ...(based ? { based: true } : {}), ...as() });
  async function ops(aid, list, { base: given, over } = {}) {
    const since = sinceOf(aid, given), based = given != null && given !== "", f = fitted(list);
    let r;
    try { r = await send(aid, f.ops, since, over, based); } catch (e) {
      // which of the ops it was, as the agent counts them (fitted puts cols.fit in between)
      const k = e.data?.op == null ? -1 : f.at.indexOf(e.data.op);
      if (k >= 0 && !/^Nothing was /.test(e.message)) e.message = `Nothing was written: ${list.length > 1 ? `op ${k + 1} (${list[k]?.op}): ` : ""}${e.message}`;
      // a server from before cols.fit: the write goes on without it
      if (f.ops.length === list.length || !/unknown op "cols\.fit"/.test(e.message)) throw e;
      r = await send(aid, list, since, over, based);
      first(aid, r);
      return { ...r, base: baseText(r) };
    }
    first(aid, r);
    return { ...r, base: baseText(r), results: f.at.map((i) => r.results[i] ?? null) };
  }
  const called = (r, sid) => (r.names?.[sid] ? `“${r.names[sid]}”` : sid);
  // The cells that newly show an error, a few with their formula, the rest counted. but(e): one the answer shows already.
  function errorLines(r, but = () => false) {
    const list = (r.errors || []).filter((e) => !but(e)), more = list.slice(FEW), past = (r.errorCount || 0) - (r.errors || []).length;
    const lines = list.slice(0, FEW).map((e) => `${called(r, e.sheet)} ${e.cell} ${e.error} ${e.from ? `from ${e.from} ` : ""}${e.why ? `(${e.why}) ` : ""}${e.formula.length > 100 ? e.formula.slice(0, 99) + "…" : e.formula}`);
    if (more.length + past > 0) {
      const by = new Map();
      for (const e of more) { const k = called(r, e.sheet); if (!by.has(k)) by.set(k, []); by.get(k).push(e.cell); }
      lines.push(`and ${more.length + past} more: ${[...by].map(([k, cells]) => { const b = blocksOf(cells); return `${k} ${b.slice(0, 6).join(", ")}${b.length > 6 ? ", …" : ""}`; }).join("; ")}`);
    }
    return lines;
  }
  // What was written where the sheet says something else goes: ["“Orders” B4 150 (takes a whole number from 1 to 100)"].
  const coverLines = (r) => (r.covered || []).map((x) => `${called(r, x.sheet)} ${x.cells} under ${x.title ? `“${x.title}” ` : ""}(${x.chart}); chart.update with at moves the chart`);
  const misfitLines = (r) => (r.misfits || []).map((m) => `${called(r, m.sheet)} ${m.cell} ${m.text} (takes ${m.takes})`);
  // After a clear: the formulas whose value changed, a line a sheet: ["“Plan”: B9 $1,200, C9 0"].
  function changedFormulas(r) {
    if (!r.formulas) return null;
    if (!r.formulas.length) return ["no formula's value changed"];
    const by = new Map();
    for (const f of r.formulas.slice(0, SMALL)) { if (!by.has(f.sheet)) by.set(f.sheet, []); by.get(f.sheet).push(`${f.cell} ${f.text || "(empty)"}`); }
    const more = r.formulaCount - Math.min(SMALL, r.formulas.length);
    return [...[...by].map(([sid, l]) => `${called(r, sid)}: ${l.join(", ")}`), ...(more > 0 ? [`and ${more} more`] : [])];
  }
  // What a small write shows: {"“Budget” A1:E5": [the table's lines]}, or null when it is big or its cells moved after.
  async function smallWrite(aid, r, list) {
    const wrote = r.results.map((x, i) => (["cells.set", "cells.fill", "cells.copy"].includes(list[i].op) ? { i, sheet: x?.sheet, g: parseRange(x?.range) } : null)).filter(Boolean);
    const moved = list.findLastIndex((o) => /^((rows|cols)\.(insert|delete|move)|sort|sheet\.(delete|add|move|duplicate))/.test(o.op));
    const size = (g) => (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
    if (!wrote.length || wrote.some((w) => !w.sheet || !w.g || w.i < moved) || wrote.reduce((n, w) => n + size(w.g), 0) > SMALL) return null;
    const blocks = [];
    for (const sid of new Set(wrote.map((w) => w.sheet))) {
      const gs = wrote.filter((w) => w.sheet === sid).map((w) => w.g);
      const all = { r1: Math.min(...gs.map((g) => g.r1)), c1: Math.min(...gs.map((g) => g.c1)), r2: Math.max(...gs.map((g) => g.r2)), c2: Math.max(...gs.map((g) => g.c2)) };
      blocks.push(...(size(all) <= SMALL ? [all] : gs).map((g) => ({ sid, g })));
    }
    if (blocks.length > 12) return null;
    const out = {};
    for (const { sid, g } of blocks) { const v = await values(aid, { sheet: sid, range: rangeText(g) }); out[`“${v.sheet.name}” ${v.range}`] = sheetTable(v).split("\n"); }
    return out;
  }
  const values = (aid, q) => client.call("GET", `${url(aid)}/values?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v != null && v !== false).map(([k, v]) => [k, String(v === true ? 1 : v)])))}`);

  // What a block shows once written: whole when it is small, else its first and last rows. shows(r, c): is that cell in it?
  async function written(aid, sid, g) {
    const at = (r1, r2) => values(aid, { sheet: sid, range: rangeText({ ...g, r1, r2 }) }), n = g.r2 - g.r1 + 1;
    if (n <= TOP + END + 1 || n * (g.c2 - g.c1 + 1) <= SMALL) { const v = await at(g.r1, g.r2); return { v, lines: sheetTable(v).split("\n"), shows: (r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2 }; }
    const v = await at(g.r1, g.r1 + TOP - 1), rest = await at(g.r2 - END + 1, g.r2), nums = [g.r1 + 1, g.r2 - END + 2].flatMap((from, k) => Array.from({ length: k ? END : TOP }, (_, i) => from + i));
    const lines = sheetTable({ ...v, rows: [...v.rows, ...rest.rows], rowNumbers: nums }).split("\n");
    lines.splice(1 + TOP, 0, `… ${n - TOP - END} more rows (get_sheet shows them)`);
    return { v, lines, shows: (r, c) => nums.includes(r + 1) && c >= g.c1 && c <= g.c2 };
  }

  const handlers = {
    async sheet_functions({ search } = {}) {
      const list = functionHelp(search);
      if (!list.length) throw new ToolError(`no function has "${search}" in its name or its line of help`);
      return search ? list.slice(0, 80).map((f) => `${f.name}(${f.args}): ${f.about}`).join("\n") + (list.length > 80 ? `\nand ${list.length - 80} more: ask for something narrower` : "") : `${list.length} functions: ${list.map((f) => f.name).join(", ")}`;
    },

    async get_sheet({ id: aid, sheet: s, range, formulas, formats, full, view, version }) {
      const a = await sheetOf(aid);
      // an older version (list_versions): as it was then, to read; no base to write with
      const v = await values(aid, { sheet: s, range, formulas, formats, view, read: 1, cut: full ? null : CUT, ...(version ? { version } : {}) });
      if (version) { delete v.run; v.view = null; }
      if (v.run) read.set(aid, { seq: v.seq, run: v.run });
      const sheets = v.sheets.map((x) => `${x.id} “${x.name}”${x.id === v.sheet.id ? " (this one)" : ""}${x.hidden ? " (hidden)" : ""}`).join(", ");
      const out = [
        `Sheet “${a.title}” (${aid}) · ${artifactLink(aid)}${version ? ` · as it was in version ${version}, not now` : ""}`,
        `Sheets: ${sheets}`,
        ...(v.run ? [`base: ${baseText(v)}`] : []),
        `${v.used ? `Used ${v.used}` : "Empty"} · showing ${v.range}${v.truncated ? " (cut short: ask for a range)" : ""}${v.view ? ` · ${v.view.id === "shared" ? "only the rows everyone's filters show" : `as the view “${v.view.name}” shows it`}` : ""}`,
        "",
        sheetTable(v, { full }),
      ];
      if (a.designSystem && !version) { const line = await sheetSystemLine(client, aid); if (line) out.splice(out.indexOf(""), 0, line); }
      // the cells he has selected in the open sheet: "here", "these"
      if (!version && !a.readOnly) { const { selected } = await selectedNow(client, aid); if (selected) out.splice(out.indexOf(""), 0, `Selected: ${selected}`); }
      if (!full && v.rows.some((r) => r.some((x) => oneLine(x).length > CUT))) out.push("(… marks a text cut short: full: true gives it whole)");
      if (v.heavy) out.push(v.heavy);
      if (v.formulas && Object.keys(v.formulas).length) out.push("", "Formulas:", ...Object.entries(v.formulas).map(([k, f]) => `${k} ${f}`));
      if (v.formats && Object.keys(v.formats).length) out.push("", "Formats:", ...formatLines(v.formats));
      if (v.tables?.length) out.push("", "Tables: " + v.tables.map((t) => `${t.id}${t.name ? ` “${t.name}”` : ""} ${t.range}${t.filters ? ` filters ${JSON.stringify(t.filters)}` : ""}${t.query ? ` showing rows with “${t.query}”` : ""}`).join("; "));
      if (v.everyone?.length) out.push(`The totals count this view's rows. In the sheet they count everyone's: ${v.everyone.map((x) => `${x.cell} ${x.text}`).join(", ")}`);
      if (v.filteredRows?.length) out.push(`Rows hidden by filters: ${v.filteredRows.join(", ")}`);
      if (v.views?.length) out.push("Views (a saved filter and order, for who opens it): " + v.views.map((x) => `${x.id} “${x.name}” ${JSON.stringify(x.tables)}`).join("; "));
      if (v.sources?.length) out.push("Filled from elsewhere (fill_from_source with source refreshes one): " + v.sources.map((x) => `${x.id} ${x.range} from ${x.url || `the file ${x.name}`}, last read ${when(x.at)}`).join("; "));
      if (v.groups?.length) out.push("Groups: " + v.groups.map((g) => `${g.range}${g.closed ? " (closed)" : ""}`).join(", "));
      if (v.charts?.length) out.push("Charts: " + v.charts.map((c) => `${c.id} ${agentKind(c.type)} of ${c.range}${c.title ? ` “${c.title}”` : ""} at ${c.at}${c.plots ? `: ${c.plots}` : ""}`).join("; "));
      if (v.merges?.length) out.push("Merged: " + v.merges.join(", "));
      if (v.frozen?.rows || v.frozen?.cols) out.push(`Frozen: ${v.frozen.rows} row(s), ${v.frozen.cols} column(s)`);
      if (v.protection) {
        const p = v.protection, here = p.sheet ? "this whole tab" : p.ranges.join(", ");
        out.push(`Protected (change these only when the user asks): ${[here, p.others.length ? `${here ? "and " : ""}cells on ${p.others.map((n) => `“${n}”`).join(", ")}` : ""].filter(Boolean).join(", ")}`);
      }
      if (v.names && Object.keys(v.names).length) out.push("Named ranges: " + Object.entries(v.names).map(([k, r]) => `${k} = ${r}`).join(", "));
      if (v.notes) out.push("Notes: " + Object.entries(v.notes).map(([k, t]) => `${k} “${full ? t : oneLine(t).slice(0, 200)}”`).join("; "));
      if (v.links) out.push("Links: " + Object.entries(v.links).map(([k, to]) => `${k} ${to}`).join("; "));
      if (v.cf?.length) out.push("Conditional formats: " + v.cf.map((f) => `${f.id} ${f.range} ${JSON.stringify(f.rule)}`).join("; "));
      if (v.checks?.length) out.push("What cells may hold (cf.remove {id} takes one off): " + v.checks.map((k) => `${k.id} ${k.range} ${k.takes}`).join("; "));
      if (v.pivots?.length) {
        out.push("", "Pivot tables (each is one PIVOT formula in its first cell; change it with pivot.update):");
        const fld = (f) => `${f.field}${f.order === "desc" ? " (descending)" : ""}${f.heading ? ` as “${f.heading}”` : ""}`;
        for (const p of v.pivots) {
          out.push(`- ${p.at} spills ${p.range}${p.error ? ` (${p.error})` : ""} from ${p.from}`
            + `; rows: ${p.rows.map(fld).join(", ") || "none"}`
            + (p.cols.length ? `; columns: ${p.cols.map(fld).join(", ")}` : "")
            + `; values: ${p.values.map((x) => `${x.by} of ${x.field}${x.sort ? ` (rows sorted ${x.sort === "desc" ? "largest" : "smallest"} first)` : ""}${x.heading ? ` as “${x.heading}”` : ""}`).join(", ") || "none"}`
            + (p.filters.length ? `; filters: ${p.filters.map((x) => `${x.field} ${x.keep ? `keeps ${JSON.stringify(x.keep)}` : x.match ? `matches ${JSON.stringify(x.match)}` : "keeps all"}`).join(", ")}` : ""));
          out.push(`  ${p.formula}`);
        }
      }
      // asked to explain a sheet of some size: on the page, not in the chat (lib/sheet-tour.mjs)
      if (!range && !version && !a.readOnly && (v.sheets.filter((x) => !x.hidden).length > 1 || parseRange(v.used || "A1").r2 > 60)) out.push("", 'To walk the user through this sheet, show it on the page: add_comment with on: {tour: [{title, text, cells: "Costs!A1:D9", change: "Costs!B4:B9", from: "Rates!A1:B9"}, …]}, a step for each tab or block that matters, the answer the sheet gives first, a text of at most 500 characters; change: every cell in it to type in, from: where its figures come from.');
      return out.join("\n");
    },

    async set_cells({ id: aid, sheet: s, at, values: vals, raw, base: given, over }) {
      await sheetOf(aid);
      if (typeof at !== "string" || !at) throw new ToolError("at is needed: the top left cell, e.g. A1");
      if (!Array.isArray(vals) || !vals.every(Array.isArray)) throw new ToolError("values is a list of rows, e.g. [[\"Item\", \"Price\"], [\"Tea\", 3.5]]");
      const r = await ops(aid, [{ op: "cells.set", ...(s ? { sheet: s } : {}), at, values: vals, ...(raw ? { raw: true } : {}) }], { base: given, over });
      const range = r.results[0].range;
      const { v, lines, shows } = await written(aid, r.results[0].sheet, parseRange(range));
      const bad = errorLines(r, (e) => { const p = parseAddr(e.cell); return !e.why && e.sheet === v.sheet.id && shows(p.r, p.c); });
      return `Set ${range}${v.sheets.length > 1 ? ` on “${v.sheet.name}”` : ""}.${grewText(r.results)} It shows:\n${lines.join("\n")}\n${bad.length ? `${lines.length > v.rows.length + 1 ? "Other cells" : "Cells elsewhere"} that now show an error:\n${bad.join("\n")}\n` : ""}${r.misfits ? `Marked red, not what the cell takes:\n${misfitLines(r).join("\n")}\n` : ""}${r.covered ? `Under a chart, so not seen:\n${coverLines(r).join("\n")}\n` : ""}${r.heavy ? `${r.heavy}\n` : ""}base: ${r.base}\n${artifactLink(aid)}`;
    },

    async format_cells(args) {
      const { id: aid, sheet: s, range } = args;
      await sheetOf(aid);
      if (typeof range !== "string" || !range) throw new ToolError("range is needed, e.g. A1:D1");
      const style = {};
      const map = { bold: "b", italic: "i", underline: "u", strike: "st", color: "color", fill: "fill", align: "al", valign: "va", wrap: "wrap", size: "size" };
      for (const [k, sk] of Object.entries(map)) if (k in args) style[sk] = args[k] === false ? null : args[k];
      const list = [];
      const f = { op: "cells.format", ...(s ? { sheet: s } : {}), range };
      if (Object.keys(style).length) f.style = style;
      if ("fmt" in args) f.fmt = args.fmt;
      if ("type" in args) f.type = args.type;
      if ("options" in args) f.options = args.options;
      if (f.style || "fmt" in f || "type" in f || "options" in f) list.push(f);
      if (args.borders) list.push({ op: "cells.borders", ...(s ? { sheet: s } : {}), range, kind: args.borders, ...(args.borderColor ? { color: args.borderColor } : {}), ...(args.borderStyle ? { style: args.borderStyle } : {}) });
      if (!list.length) throw new ToolError("nothing to change: give fmt, a style, borders or a type");
      const r = await ops(aid, list, args);
      return `Formatted ${range}. ${artifactLink(aid)}\nbase: ${r.base}`;
    },

    async fill_from_source({ id: aid, sheet: s, url: address, path: file, at, source, format, over, base: given }) {
      await sheetOf(aid);
      if (address && file) throw new ToolError("give url or path, not both");
      if (!address && !file && !source) throw new ToolError("give url or path, or source to refresh one the sheet has");
      let from = address ? { url: address } : {};
      if (file) {
        if (platform === "hosted") throw new ToolError("a file can't be read from here; give its rows to set_cells, or a web address");
        from = readSource(file, ToolError);
      }
      const since = sinceOf(aid, given), r = await client.call("POST", `${url(aid)}/sources${source ? `/${enc(source)}/refresh` : ""}`, { ...(s ? { sheet: s } : {}), ...(at ? { at } : {}), ...from, ...(format ? { format } : {}), ...(over ? { over: true } : {}), client: me, ...(since ? { since } : {}), ...as() });
      if (r.unchanged) return `Nothing changed in ${r.range}: ${r.note} base: ${baseText(r)}\n${artifactLink(aid)}`;
      const sheetId = r.results[0].sheet, g = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r.range), last = Math.min(Number(g[4] || g[2]), Number(g[2]) + 10);
      const v = await values(aid, { sheet: sheetId, range: `${g[1]}${g[2]}:${g[3] || g[1]}${last}` });
      return `${source ? "Refreshed" : "Filled"} ${r.range}${v.sheets.length > 1 ? ` on “${v.sheet.name}”` : ""} with ${r.rows} row${r.rows === 1 ? "" : "s"}${r.truncated ? " (there were more; it stops at 50,000)" : ""}; its source id is ${r.source}.${r.message ? ` Not all of it is in: ${r.message}.` : ""}${r.note ? ` ${r.note}` : ""} It starts:\n${sheetTable(v)}\nbase: ${baseText(r)}\n${artifactLink(aid)}`;
    },

    async edit_sheet({ id: aid, ops: list, base: given, over }) {
      await sheetOf(aid);
      if (!Array.isArray(list) || !list.length) throw new ToolError("ops is a list with at least one op, e.g. [{\"op\": \"rows.insert\", \"at\": 5}]");
      // a chart's kind as the agent says it: column and bar stand up, bar across lies across (viewer/chart-kinds.js)
      list = list.map((o) => (o && /^chart\.(add|update)$/.test(o.op) && typeof o.type === "string" ? { ...o, type: keptKind(o.type) } : o));
      const odd = oddKey(list);
      if (odd) throw new ToolError(odd);
      const r = await ops(aid, list, { base: given, over });
      const made = r.results.map((x, i) => {
        const op = list[i].op, chart = r.charts?.find((c) => c.id === (x?.id ?? list[i].chart));
        if (x?.first) return x.first === "yes" ? `sort: row ${x.row} stayed on top, as the header (header: false sorts it too)` : `sort: row ${x.row} was sorted along (header: true keeps it on top)`;
        if (x?.formula) return `${op}: ${x.at} on ${x.name ? `“${x.name}” (${x.sheet})` : x.sheet} ${x.formula}`;
        if (chart && op.startsWith("chart.")) return `${op}: ${chart.id} on ${called(r, chart.sheet)}, ${kindSaid(list[i].type) ? `${kindSaid(list[i].type)}, ` : ""}${chart.plots}`;
        if (x?.look) return `${op}: ${x.id} on ${called(r, x.sheet)} ${x.range}, ${x.look}`;
        if (op === "sheet.print" && x) return `sheet.print: ${called(r, x.sheet)} prints ${x.print?.side === "landscape" ? "on its side" : x.print?.side ? "upright" : "either way round, as it fits best"}, ${x.print?.fit === "page" ? "all on one page" : x.print?.fit === "width" ? "as wide as the page" : "on one page if it can be read there"}${x.print?.area ? `, only ${x.print.area}` : ""}`;
        if (!x || !(x.id || x.range)) return null;
        return `${op}: ${[x.id, x.name ? `“${x.name}”` : !x.id && x.sheet ? called(r, x.sheet) : null, x.range].filter(Boolean).join(" ")}`;
      }).filter(Boolean);
      const errors = errorLines(r), shows = await smallWrite(aid, r, list), then = changedFormulas(r), grew = grewText(r.results).trim();
      return pretty({ applied: list.length, ...(made.length ? { made } : {}), ...(grew ? { grew } : {}), ...(errors.length ? { now_show_an_error: errors } : {}), ...(r.misfits ? { not_what_the_cell_takes: misfitLines(r) } : {}), ...(r.covered ? { hidden_under_a_chart: coverLines(r) } : {}), ...(r.heavy ? { too_heavy: r.heavy } : {}), ...(then ? { formulas_now: then } : {}), ...(shows ? { shows } : {}), changed_sheets: r.sheets.map((sid) => (r.names?.[sid] ? `“${r.names[sid]}” (${sid})` : sid)), base: r.base, url: artifactLink(aid), ...(shows || (then && list.every((o) => /^cells\.(clear|set)$/.test(o.op)) && !list.some((o) => o.op === "cells.set")) ? {} : { next: "get_sheet shows the result" }) });
    },
  };
  return { handlers, first };
}
