// OpenRender MCP tools for sheets: read a sheet as the person sees it (values worked out by the same engine as the
// page), set a block of cells, format a range, and any sheet op (rows, columns, sheets, tables, sort, filters, charts,
// merges, freezing, named ranges, conditional formats). Every call goes through the server's HTTP API as the agent,
// so the person's open page shows each change at once and keeps what they are typing.

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The sheet artifact's id, as list_artifacts or create_artifact gives it." };
const sheet = str("A sheet of the workbook: its id (s1) or its name. Leave it out for the first sheet.");
const base = str("The base your last get_sheet or write of this sheet printed. The write is refused, with nothing written, when rows or columns were moved or sorted since, as the cells you name would be others. Left out, it is this connection's last read.");

export const SHEET_TOOLS = [
  {
    name: "get_sheet",
    description: "A sheet as the user sees it: the used range as a table of shown values with column letters and row numbers (formulas already worked out, numbers in their formats), the sheets of the workbook, tables, charts, merges and frozen panes. formulas: true also lists each formula cell's formula; formats: true each cell's number format, style and type. Read it before you change a sheet: the user edits too.",
    inputSchema: obj({ id, sheet, range: str("Only this range, e.g. A1:F40. Leave it out for the used range (up to 4000 cells)."), formulas: { type: "boolean", description: "Also list the formulas." }, formats: { type: "boolean", description: "Also list number formats, styles and cell types." } }, ["id"]),
  },
  {
    name: "set_cells",
    description: "Write a block of cells from the cell at: values is rows of values. A string starting with = is a formula (=SUM(B2:B9), =B2*C2, =VLOOKUP(A2,Prices!A:B,2,FALSE)); other text is read as the user would type it (\"12%\", \"$1,200\", \"2026-12-10\" become a percent, a currency, a date) unless raw is true; numbers and true/false as they are; null clears a cell's value; a cell you skip with no entry past the end of a row stays as it is. Only the cells you give change, so the user's typing elsewhere is kept. Returns the block as it now shows, formulas worked out.",
    inputSchema: obj({
      id, sheet, at: str("The top left cell of the block, e.g. A1."),
      values: { type: "array", description: "Rows of values, e.g. [[\"Item\", \"Price\"], [\"Tea\", 3.5], [\"Total\", \"=SUM(B2:B2)\"]].", items: { type: "array", items: {} } },
      raw: { type: "boolean", description: "Keep text as text (no reading of numbers, percents or dates)." }, base,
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
      borderColor: str("The borders' colour."), borderStyle: { type: "string", enum: ["thin", "medium", "thick", "dashed", "dotted"] }, base,
      type: { type: ["string", "null"], enum: ["checkbox", "dropdown", "date", "person", null], description: "A cell type, or null for plain cells." },
      options: { type: "array", description: "For a dropdown: its options, as text or {label, color}.", items: {} },
    }, ["id", "range"]),
  },
  {
    name: "edit_sheet",
    description: "Any sheet op, applied in order, all or none, to the latest files. The ops (sheet is an id or a name; leave it out for the first sheet): cells.set {at, values, raw?}, cells.clear {range, what?: all|contents|formats}, cells.format {range, fmt?, style?: {b, i, u, st, al, va, color, fill, size, wrap}, type?, options?}, cells.borders {range, kind, color?}, cells.fill {from, to} (the fill handle: series of numbers, dates, weekdays, months or copies, formulas moving), cells.copy {from, to, fromSheet?, cut?}, rows.insert | rows.delete {at: row number, count?}, cols.insert | cols.delete {at: \"C\", count?} (formulas everywhere follow), rows.resize | cols.resize {at, count?, size}, rows.hide | cols.hide {at, count?, hidden}, sheet.add {name?}, sheet.rename {sheet, name}, sheet.move {sheet, to}, sheet.duplicate {sheet}, sheet.hide {sheet, hidden}, sheet.protect {sheet, on}, sheet.delete {sheet}, freeze {rows?, cols?}, merge | unmerge {range}, table.add {range, name?}, table.update {table, range?, name?, header?}, table.remove {table}, sort {range | table, by: [{col: \"B\", desc?}], header?}, filter.set {table, col: \"B\", values? (the values to show) | test: gt|lt|gte|lte|eq|ne|between|contains|empty|notEmpty, value?, value2?, query? (show rows holding this text)}, filter.clear {table, col?}, chart.add {type: bar|line|stacked|column|area|pie|scatter, range (may name another sheet and leave columns out: \"Data!A1:A9,Data!C1:C9\"), title?, at?, w?, h?, legend?}, chart.update {chart, ...}, chart.remove {chart}, name.set {name, ref: \"Sheet1!A1:B9\"}, name.remove {name}, cf.add {range, rule: {kind: scale | gt | lt | between | contains | eq, value?, value2?, fill?, color?}}, cf.remove {id}, protect.range {range, on}, book.update {locale?, timeZone?}, pivot.add {from: \"Sheet1!A1:C9\" (the data with its header row; leave out a Total row under it), rows: [\"Day\" | {field, order?: asc|desc, heading?}], cols?: [field] (one at most, and then one value), values: [{field, by: sum|count|counta|countunique|average|min|max|percent, sort?: asc|desc (rows by this value), heading?}], filters?: [{field, keep: [values]} | {field, match: \">=10\"}], at? (a cell like \"Sheet2!E1\"; left out, a new sheet “Pivot table” after the data's sheet gets it in A1)} (fields go by their header text or column letter; the pivot is one PIVOT formula that spills and follows its data), pivot.update {sheet, at?: \"A1\", from?, rows?, cols?, values?, filters?} (what you give replaces that part).",
    inputSchema: obj({ id, ops: { type: "array", description: "The ops, e.g. [{\"op\": \"rows.insert\", \"at\": 5}, {\"op\": \"chart.add\", \"type\": \"line\", \"range\": \"A1:C13\"}].", items: { type: "object" } }, base }, ["id", "ops"]),
  },
];

// A table of shown values with column letters and row numbers, cut to a readable width.
export function sheetTable(v) {
  if (!v.rows.length) return "(empty)";
  const m = /^([A-Z]+)(\d+)/.exec(v.range);
  const c0 = colIdx(m[1]), r0 = Number(m[2]);
  const cut = (s) => { s = String(s ?? "").replace(/\s*\n\s*/g, " ⏎ "); return s.length > 40 ? s.slice(0, 39) + "…" : s; };
  const cols = v.rows[0].length;
  const w = [];
  for (let c = 0; c < cols; c++) w[c] = Math.max(colName(c0 + c).length, ...v.rows.map((r) => cut(r[c]).length));
  const rw = String(r0 + v.rows.length - 1).length;
  const head = " ".repeat(rw) + " | " + w.map((x, c) => colName(c0 + c).padEnd(x)).join(" | ");
  const lines = v.rows.map((r, i) => String(r0 + i).padStart(rw) + " | " + w.map((x, c) => cut(r[c]).padEnd(x)).join(" | ").trimEnd());
  return [head, ...lines].join("\n");
}
function colIdx(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
function colName(c) { let s = ""; c += 1; while (c > 0) { const k = (c - 1) % 26; s = String.fromCharCode(65 + k) + s; c = Math.floor((c - 1) / 26); } return s; }

export function makeSheetTools({ client, artifactLink, agent, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const url = (aid) => `/api/artifacts/${enc(aid)}/sheet`;
  const pretty = (x) => JSON.stringify(x, null, 2);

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
  function sinceOf(aid, given) {
    if (given == null || given === "") return read.get(aid);
    const m = /^(\d+)\.(.+)$/.exec(String(given));
    if (!m) throw new ToolError("base is what get_sheet printed after “base:”, or leave it out");
    return { seq: Number(m[1]), run: m[2] };
  }
  async function ops(aid, list, given) {
    const since = sinceOf(aid, given), r = await client.call("POST", `${url(aid)}/ops`, { ops: list, client: me, ...(since ? { since } : {}), ...as() });
    return { ...r, base: baseText(r) };
  }
  const values = (aid, q) => client.call("GET", `${url(aid)}/values?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v != null && v !== false).map(([k, v]) => [k, String(v === true ? 1 : v)])))}`);

  const handlers = {
    async get_sheet({ id: aid, sheet: s, range, formulas, formats }) {
      const a = await sheetOf(aid);
      const v = await values(aid, { sheet: s, range, formulas, formats });
      if (v.run) read.set(aid, { seq: v.seq, run: v.run });
      const sheets = v.sheets.map((x) => `${x.id} “${x.name}”${x.id === v.sheet.id ? " (this one)" : ""}${x.hidden ? " (hidden)" : ""}`).join(", ");
      const out = [
        `Sheet “${a.title}” (${aid}) · ${artifactLink(aid)}`,
        `Sheets: ${sheets}`,
        ...(v.run ? [`base: ${baseText(v)}`] : []),
        `${v.used ? `Used ${v.used}` : "Empty"} · showing ${v.range}${v.truncated ? " (cut short: ask for a range)" : ""}`,
        "",
        sheetTable(v),
      ];
      if (v.formulas && Object.keys(v.formulas).length) out.push("", "Formulas:", ...Object.entries(v.formulas).map(([k, f]) => `${k} ${f}`));
      if (v.formats && Object.keys(v.formats).length) out.push("", "Formats:", ...Object.entries(v.formats).map(([k, f]) => `${k} ${JSON.stringify(f)}`));
      if (v.tables?.length) out.push("", "Tables: " + v.tables.map((t) => `${t.id}${t.name ? ` “${t.name}”` : ""} ${t.range}${t.filters ? ` filters ${JSON.stringify(t.filters)}` : ""}${t.query ? ` showing rows with “${t.query}”` : ""}`).join("; "));
      if (v.filteredRows?.length) out.push(`Rows hidden by filters: ${v.filteredRows.join(", ")}`);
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

    async set_cells({ id: aid, sheet: s, at, values: vals, raw, base: given }) {
      await sheetOf(aid);
      if (typeof at !== "string" || !at) throw new ToolError("at is the top left cell, e.g. A1");
      if (!Array.isArray(vals) || !vals.every(Array.isArray)) throw new ToolError("values is a list of rows, e.g. [[\"Item\", \"Price\"], [\"Tea\", 3.5]]");
      const r = await ops(aid, [{ op: "cells.set", ...(s ? { sheet: s } : {}), at, values: vals, ...(raw ? { raw: true } : {}) }], given);
      const range = r.results[0].range;
      const v = await values(aid, { sheet: r.results[0].sheet, range });
      return `Set ${range}${v.sheets.length > 1 ? ` on “${v.sheet.name}”` : ""}. It shows:\n${sheetTable(v)}\nbase: ${r.base}\n${artifactLink(aid)}`;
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
      const r = await ops(aid, list, args.base);
      return `Formatted ${range}. ${artifactLink(aid)}\nbase: ${r.base}`;
    },

    async edit_sheet({ id: aid, ops: list, base: given }) {
      await sheetOf(aid);
      if (!Array.isArray(list) || !list.length) throw new ToolError("ops is a list with at least one op, e.g. [{\"op\": \"rows.insert\", \"at\": 5}]");
      const r = await ops(aid, list, given);
      const made = r.results.map((x, i) => (x && x.formula ? `${list[i].op}: ${x.at} on ${x.name ? `“${x.name}” (${x.sheet})` : x.sheet} ${x.formula}`
        : x && (x.id || x.range) ? `${list[i].op}: ${x.id ? x.id : ""}${x.name ? ` “${x.name}”` : ""}${x.range ? ` ${x.range}` : ""}`.trim() : null)).filter(Boolean);
      return pretty({ applied: list.length, ...(made.length ? { made } : {}), changed_sheets: r.sheets, base: r.base, url: artifactLink(aid), next: "get_sheet shows the result" });
    },
  };
  return { handlers };
}
