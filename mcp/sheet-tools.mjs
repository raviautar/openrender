// OpenRender MCP tools for sheets: read a sheet as the person sees it (values worked out by the same engine as the
// page), set a block of cells, format a range, and any sheet op (rows, columns, sheets, tables, sort, filters, charts,
// merges, freezing, named ranges, conditional formats). Every call goes through the server's HTTP API as the agent,
// so the person's open page shows each change at once and keeps what they are typing.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FUNCS } from "../viewer/sheet-funcs.js";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The sheet artifact's id, as list_artifacts or create_artifact gives it." };
const sheet = str("A sheet of the workbook: its id (s1) or its name. Leave it out for the first sheet.");

// Functions by a word, or by their names with commas between: [{name, args, about}].
export function functionHelp(search = "") {
  const q = String(search || "").trim(), names = q.split(/[\s,]+/).map((x) => x.replace(/\(.*$/, "").toUpperCase()).filter((x) => FUNCS[x]);
  const word = q.toLowerCase(), all = Object.keys(FUNCS).sort();
  const hit = !q ? all : names.length && (names.length > 1 || names[0] === q.toUpperCase()) ? names : all.filter((n) => n.toLowerCase().includes(word) || FUNCS[n].desc.toLowerCase().includes(word));
  return hit.map((n) => ({ name: n, args: FUNCS[n].args, about: FUNCS[n].desc }));
}

export const SHEET_TOOLS = [
  {
    name: "get_sheet",
    description: "A sheet as the user sees it: the used range as a table of shown values with column letters and row numbers (formulas already worked out, numbers in their formats), the sheets of the workbook, tables, charts, merges and frozen panes. formulas: true also lists each formula cell's formula; formats: true each cell's number format, style and type. Read it before you change a sheet: the user edits too.",
    inputSchema: obj({ id, sheet, range: str("Only this range, e.g. A1:F40. Leave it out for the used range (up to 4000 cells)."), formulas: { type: "boolean", description: "Also list the formulas." }, formats: { type: "boolean", description: "Also list number formats, styles and cell types." }, view: str("Only the rows a saved view shows, in its order (its id or name), or \"shared\" for what everyone's filters show. Left out: every row.") }, ["id"]),
  },
  {
    name: "sheet_functions",
    description: "The functions a formula can use (508: Excel's, with LET, LAMBDA and the array functions, and PIVOT), each with what it takes and what it does. Look one up before you use one you are not sure of.",
    inputSchema: obj({ search: str("A name or a word, e.g. XLOOKUP, date, regex. Several names with commas between. Left out: every name.") }),
  },
  {
    name: "set_cells",
    description: "Write a block of cells from the cell at: values is rows of values. A string starting with = is a formula (=SUM(B2:B9), =B2*C2, =VLOOKUP(A2,Prices!A:B,2,FALSE)); other text is read as the user would type it (\"12%\", \"$1,200\", \"2026-12-10\" become a percent, a currency, a date) unless raw is true; numbers and true/false as they are; null clears a cell's value; a cell you skip with no entry past the end of a row stays as it is. Only the cells you give change, so the user's typing elsewhere is kept. Returns the block as it now shows, formulas worked out.",
    inputSchema: obj({
      id, sheet, at: str("The top left cell of the block, e.g. A1."),
      values: { type: "array", description: "Rows of values, e.g. [[\"Item\", \"Price\"], [\"Tea\", 3.5], [\"Total\", \"=SUM(B2:B2)\"]].", items: { type: "array", items: {} } },
      raw: { type: "boolean", description: "Keep text as text (no reading of numbers, percents or dates)." },
    }, ["id", "at", "values"]),
  },
  {
    name: "format_cells",
    description: "Format a range: a number format (fmt: 0.00, #,##0, 0%, $#,##0.00, yyyy-mm-dd, mmm d, yyyy, h:mm AM/PM, @ for plain text, or General), bold, italic, underline, strike, text colour, fill, alignment, wrap, font size, borders, or a cell type (checkbox, dropdown with options, date, person). Give only what changes; false or null takes a style off.",
    inputSchema: obj({
      id, sheet, range: str("The range, e.g. A1:D1, B:B or 2:2."),
      fmt: str("A number format, or General."),
      bold: { type: "boolean" }, italic: { type: "boolean" }, underline: { type: "boolean" }, strike: { type: "boolean" },
      color: str("The text colour, e.g. #1f2937."), fill: str("The fill colour, e.g. #e8f0fe."),
      align: { type: "string", enum: ["left", "center", "right"] }, valign: { type: "string", enum: ["top", "middle", "bottom"] },
      wrap: { type: "string", enum: ["wrap", "overflow", "clip"] }, size: { type: "number", description: "Font size in points (10 is the default)." },
      borders: { type: "string", enum: ["all", "outer", "inner", "top", "bottom", "left", "right", "none"], description: "Borders to draw." },
      borderColor: str("The borders' colour."), borderStyle: { type: "string", enum: ["thin", "medium", "thick", "dashed", "dotted"] },
      type: { type: ["string", "null"], enum: ["checkbox", "dropdown", "date", "person", null], description: "A cell type, or null for plain cells." },
      options: { type: "array", description: "For a dropdown: its options, as text or {label, color}.", items: {} },
    }, ["id", "range"]),
  },
  {
    name: "fill_from_source",
    description: "Fill a range of a sheet from a web address (url) or a file on this computer (path): CSV, TSV, or JSON that is a list of objects, the columns' names in the first row. The sheet remembers where it came from, so the user and you can refresh it: give source (its id or range, as get_sheet lists them) to read it again; for one from a file, path again too. It is read only when asked, never by itself. A refresh replaces what is in its range and keeps the formats. When it would write over cells outside the range that hold something, or rows or columns someone put inside it, nothing is written and you are told which: ask the user before you give over: true. Private and local addresses are refused, and an address with a password or key in it would be seen by everyone who can open the sheet. source.remove in edit_sheet stops it and keeps the cells.",
    inputSchema: obj({
      id, sheet, url: str("A web address, http or https."), path: str("A file on this computer: .csv, .tsv or .json."),
      at: str("The top left cell for a new one, e.g. A1 (the default)."), source: str("One the sheet has, to refresh: its id or its range."),
      format: { type: "string", enum: ["csv", "tsv", "json"], description: "Only when it can't be told from the file or the answer." },
      over: { type: "boolean", description: "Write over the cells named in the refusal. Only with the user's yes." },
    }, ["id"]),
  },
  {
    name: "edit_sheet",
    description: "Any sheet op, applied in order, all or none, to the latest files. The ops (sheet is an id or a name; leave it out for the first sheet): cells.set {at, values, raw?}, cells.clear {range, what?: all|contents|formats}, cells.format {range, fmt?, style?: {b, i, u, st, al, va, color, fill, size, wrap}, type?, options?}, cells.borders {range, kind, color?}, cells.fill {from, to} (the fill handle: series of numbers, dates, weekdays, months or copies, formulas moving), cells.copy {from, to, fromSheet?, cut?}, cells.replace {find, replace, all?: true (every sheet), range?, matchCase?, whole? (only cells that are all of it), in?: values|formulas|both}, rows.insert | rows.delete {at: row number, count?}, cols.insert | cols.delete {at: \"C\", count?} (formulas everywhere follow), rows.resize | cols.resize {at, count?, size}, rows.hide | cols.hide {at, count?, hidden}, rows.move | cols.move {at, count?, to: the row or column they go in front of} (formulas, merges, charts, tables and rules follow), rows.group | cols.group {at, count?} (a group to fold; one over another is a level deeper), rows.ungroup | cols.ungroup {at, count?}, rows.fold | cols.fold {at? | group?, closed} (with neither, every group), sheet.add {name?}, sheet.rename {sheet, name}, sheet.move {sheet, to}, sheet.duplicate {sheet}, sheet.hide {sheet, hidden}, sheet.protect {sheet, on}, sheet.delete {sheet}, freeze {rows?, cols?}, merge | unmerge {range}, table.add {range, name?}, table.update {table, range?, name?, header?}, table.remove {table}, sort {range | table, by: [{col: \"B\", desc?}], header?}, filter.set {table, col: \"B\", values? (the values to show) | test: gt|lt|gte|lte|eq|ne|between|contains|empty|notEmpty, value?, value2?, query? (show rows holding this text)}, filter.clear {table, col?} (sort and filter.set are for everyone who opens the sheet), view.add {name, table?, filters?: [{col, values? | test?, value?}], sort?: [{col, desc?}], query?} (a saved filter and order that only shows for who opens it; it moves nothing), view.update {view, ...}, view.remove {view}, view.apply {view} (shows it to everyone), source.update {source, url} | source.remove {source} (a range that fills from somewhere; fill_from_source makes and refreshes one), chart.add {type: bar|line|stacked|column|area|pie|scatter, range (may name another sheet and leave columns out: \"Data!A1:A9,Data!C1:C9\"), title?, at?, w?, h?, legend?}, chart.update {chart, ...}, chart.remove {chart}, name.set {name, ref: \"Sheet1!A1:B9\" or a formula: \"=LAMBDA(x, x*1.21)\" then works as =Name(5)}, name.remove {name}, cf.add {range, rule: {kind: scale | gt | lt | between | contains | eq, value?, value2?, fill?, color?}}, cf.remove {id}, protect.range {range, on}, book.update {locale?, timeZone?}, pivot.add {from: \"Sheet1!A1:C9\" (the data with its header row; leave out a Total row under it), rows: [\"Day\" | {field, order?: asc|desc, heading?}], cols?: [field] (one at most, and then one value), values: [{field, by: sum|count|counta|countunique|average|min|max|percent, sort?: asc|desc (rows by this value), heading?}], filters?: [{field, keep: [values]} | {field, match: \">=10\"}], at? (a cell like \"Sheet2!E1\"; left out, a new sheet “Pivot table” after the data's sheet gets it in A1)} (fields go by their header text or column letter; the pivot is one PIVOT formula that spills and follows its data), pivot.update {sheet, at?: \"A1\", from?, rows?, cols?, values?, filters?} (what you give replaces that part).",
    inputSchema: obj({ id, ops: { type: "array", description: "The ops, e.g. [{\"op\": \"rows.insert\", \"at\": 5}, {\"op\": \"chart.add\", \"type\": \"line\", \"range\": \"A1:C13\"}].", items: { type: "object" } } }, ["id", "ops"]),
  },
];

// A table of shown values with column letters and row numbers, cut to a readable width.
// A file on this computer as what the server takes: {text, file}.
export function readSource(file, Err = Error) {
  const p = path.resolve(String(file).replace(/^~(?=$|\/)/, os.homedir()));
  if (!/\.(csv|tsv|txt|json)$/i.test(p)) throw new Err(`${path.basename(p)} is not a .csv, .tsv or .json file${/\.xlsx?$/i.test(p) ? "; an Excel file is imported whole instead" : ""}`);
  let text;
  try { if (fs.statSync(p).size > 10 << 20) throw new Err(`${path.basename(p)} is over 10 MB`); text = fs.readFileSync(p, "utf8"); } catch (e) { throw e instanceof Err && !e.code ? e : new Err(`cannot read ${file}: ${e.code || e.message}`); }
  return { text, file: path.basename(p) };
}

export function sheetTable(v) {
  if (!v.rows.length) return "(empty)";
  const m = /^([A-Z]+)(\d+)/.exec(v.range);
  const c0 = colIdx(m[1]), r0 = Number(m[2]);
  const cut = (s) => { s = String(s ?? "").replace(/\s*\n\s*/g, " ⏎ "); return s.length > 40 ? s.slice(0, 39) + "…" : s; };
  const cols = v.rows[0].length;
  const w = [];
  for (let c = 0; c < cols; c++) w[c] = Math.max(colName(c0 + c).length, ...v.rows.map((r) => cut(r[c]).length));
  const no = (i) => v.rowNumbers?.[i] ?? r0 + i, rw = String(v.rowNumbers ? Math.max(...v.rowNumbers) : r0 + v.rows.length - 1).length;
  const head = " ".repeat(rw) + " | " + w.map((x, c) => colName(c0 + c).padEnd(x)).join(" | ");
  const lines = v.rows.map((r, i) => String(no(i)).padStart(rw) + " | " + w.map((x, c) => cut(r[c]).padEnd(x)).join(" | ").trimEnd());
  return [head, ...lines].join("\n");
}
function colIdx(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
function colName(c) { let s = ""; c += 1; while (c > 0) { const k = (c - 1) % 26; s = String.fromCharCode(65 + k) + s; c = Math.floor((c - 1) / 26); } return s; }

export function makeSheetTools({ client, artifactLink, agent, platform, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const base = (aid) => `/api/artifacts/${enc(aid)}/sheet`;
  const pretty = (x) => JSON.stringify(x, null, 2);

  async function sheetOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "sheet") throw new ToolError(`${aid} is a ${a.type}; this tool works on sheets`);
    return a;
  }
  // How far this agent has read each sheet. Someone who put in, took out or sorted rows after that moved the cells it
  // knows, and the cell it wrote to may be another one than it meant: the answer says so.
  const read = new Map(), me = `mcp-${Math.random().toString(36).slice(2, 10)}`;
  async function ops(aid, list) {
    const since = read.get(aid), r = await client.call("POST", `${base(aid)}/ops`, { ops: list, client: me, ...(since ? { since } : {}), ...as() });
    return { ...r, note: r.moved ? "Someone put in, took out or sorted rows or columns here after you last read the sheet, so the cells you named may not be the ones you meant. Read it with get_sheet and put right what went to the wrong place." : "" };
  }
  const values = (aid, q) => client.call("GET", `${base(aid)}/values?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v != null && v !== false).map(([k, v]) => [k, String(v === true ? 1 : v)])))}`);

  const handlers = {
    async sheet_functions({ search } = {}) {
      const list = functionHelp(search);
      if (!list.length) throw new ToolError(`no function has "${search}" in its name or its line of help`);
      return search ? list.slice(0, 80).map((f) => `${f.name}(${f.args}): ${f.about}`).join("\n") + (list.length > 80 ? `\nand ${list.length - 80} more: ask for something narrower` : "") : `${list.length} functions: ${list.map((f) => f.name).join(", ")}`;
    },

    async get_sheet({ id: aid, sheet: s, range, formulas, formats, view }) {
      const a = await sheetOf(aid);
      const v = await values(aid, { sheet: s, range, formulas, formats, view });
      if (v.run) read.set(aid, { seq: v.seq, run: v.run });
      const sheets = v.sheets.map((x) => `${x.id} “${x.name}”${x.id === v.sheet.id ? " (this one)" : ""}${x.hidden ? " (hidden)" : ""}`).join(", ");
      const out = [
        `Sheet “${a.title}” (${aid}) · ${artifactLink(aid)}`,
        `Sheets: ${sheets}`,
        `${v.used ? `Used ${v.used}` : "Empty"} · showing ${v.range}${v.truncated ? " (cut short: ask for a range)" : ""}${v.view ? ` · ${v.view.id === "shared" ? "only the rows everyone's filters show" : `as the view “${v.view.name}” shows it`}` : ""}`,
        "",
        sheetTable(v),
      ];
      if (v.formulas && Object.keys(v.formulas).length) out.push("", "Formulas:", ...Object.entries(v.formulas).map(([k, f]) => `${k} ${f}`));
      if (v.formats && Object.keys(v.formats).length) out.push("", "Formats:", ...Object.entries(v.formats).map(([k, f]) => `${k} ${JSON.stringify(f)}`));
      if (v.tables?.length) out.push("", "Tables: " + v.tables.map((t) => `${t.id}${t.name ? ` “${t.name}”` : ""} ${t.range}${t.filters ? ` filters ${JSON.stringify(t.filters)}` : ""}${t.query ? ` showing rows with “${t.query}”` : ""}`).join("; "));
      if (v.filteredRows?.length) out.push(`Rows hidden by filters: ${v.filteredRows.join(", ")}`);
      if (v.views?.length) out.push("Views (a saved filter and order, for who opens it): " + v.views.map((x) => `${x.id} “${x.name}” ${JSON.stringify(x.tables)}`).join("; "));
      if (v.sources?.length) out.push("Filled from elsewhere (fill_from_source with source refreshes one): " + v.sources.map((x) => `${x.id} ${x.range} from ${x.url || `the file ${x.name}`}, last read ${x.at}`).join("; "));
      if (v.groups?.length) out.push("Groups: " + v.groups.map((g) => `${g.range}${g.closed ? " (closed)" : ""}`).join(", "));
      if (v.charts?.length) out.push("Charts: " + v.charts.map((c) => `${c.id} ${c.type} of ${c.range}${c.title ? ` “${c.title}”` : ""} at ${c.at}`).join("; "));
      if (v.merges?.length) out.push("Merged: " + v.merges.join(", "));
      if (v.frozen?.rows || v.frozen?.cols) out.push(`Frozen: ${v.frozen.rows} row(s), ${v.frozen.cols} column(s)`);
      if (v.names && Object.keys(v.names).length) out.push("Named ranges: " + Object.entries(v.names).map(([k, r]) => `${k} = ${r}`).join(", "));
      if (v.cf?.length) out.push("Conditional formats: " + v.cf.map((f) => `${f.id} ${f.range} ${JSON.stringify(f.rule)}`).join("; "));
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
      return out.join("\n");
    },

    async set_cells({ id: aid, sheet: s, at, values: vals, raw }) {
      await sheetOf(aid);
      if (typeof at !== "string" || !at) throw new ToolError("at is the top left cell, e.g. A1");
      if (!Array.isArray(vals) || !vals.every(Array.isArray)) throw new ToolError("values is a list of rows, e.g. [[\"Item\", \"Price\"], [\"Tea\", 3.5]]");
      const r = await ops(aid, [{ op: "cells.set", ...(s ? { sheet: s } : {}), at, values: vals, ...(raw ? { raw: true } : {}) }]);
      const range = r.results[0].range;
      const v = await values(aid, { sheet: r.results[0].sheet, range });
      return `Set ${range}${v.sheets.length > 1 ? ` on “${v.sheet.name}”` : ""}. It shows:\n${sheetTable(v)}\n${r.note ? `${r.note}\n` : ""}${artifactLink(aid)}`;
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
      const r = await ops(aid, list);
      return `Formatted ${range}. ${r.note ? `${r.note} ` : ""}${artifactLink(aid)}`;
    },

    async fill_from_source({ id: aid, sheet: s, url, path: file, at, source, format, over }) {
      await sheetOf(aid);
      if (url && file) throw new ToolError("give url or path, not both");
      if (!url && !file && !source) throw new ToolError("give url or path, or source to refresh one the sheet has");
      let from = url ? { url } : {};
      if (file) {
        if (platform === "hosted") throw new ToolError("a file can't be read from here; give its rows to set_cells, or a web address");
        from = readSource(file, ToolError);
      }
      const r = await client.call("POST", `${base(aid)}/sources${source ? `/${enc(source)}/refresh` : ""}`, { ...(s ? { sheet: s } : {}), ...(at ? { at } : {}), ...from, ...(format ? { format } : {}), ...(over ? { over: true } : {}), client: "mcp", ...as() });
      const sheetId = r.results[0].sheet, g = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r.range), last = Math.min(Number(g[4] || g[2]), Number(g[2]) + 10);
      const v = await values(aid, { sheet: sheetId, range: `${g[1]}${g[2]}:${g[3] || g[1]}${last}` });
      return `${source ? "Refreshed" : "Filled"} ${r.range}${v.sheets.length > 1 ? ` on “${v.sheet.name}”` : ""} with ${r.rows} row${r.rows === 1 ? "" : "s"}${r.truncated ? " (there were more; it stops at 50,000)" : ""}; its source id is ${r.source}.${r.message ? ` Not all of it is in: ${r.message}.` : ""} It starts:\n${sheetTable(v)}\n${artifactLink(aid)}`;
    },

    async edit_sheet({ id: aid, ops: list }) {
      await sheetOf(aid);
      if (!Array.isArray(list) || !list.length) throw new ToolError("ops is a list with at least one op, e.g. [{\"op\": \"rows.insert\", \"at\": 5}]");
      const r = await ops(aid, list);
      const made = r.results.map((x, i) => (x && x.formula ? `${list[i].op}: ${x.at} on ${x.name ? `“${x.name}” (${x.sheet})` : x.sheet} ${x.formula}`
        : x && (x.id || x.range) ? `${list[i].op}: ${x.id ? x.id : ""}${x.name ? ` “${x.name}”` : ""}${x.range ? ` ${x.range}` : ""}`.trim() : null)).filter(Boolean);
      return pretty({ applied: list.length, ...(made.length ? { made } : {}), changed_sheets: r.sheets, ...(r.note ? { note: r.note } : {}), url: artifactLink(aid), next: "get_sheet shows the result" });
    },
  };
  return { handlers };
}
