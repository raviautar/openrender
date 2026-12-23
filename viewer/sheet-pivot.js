// OpenRender sheets: a pivot table as its formula and back. Shared by the page, the server and the agent tools.
//
// A pivot table is one formula in a cell that spills the whole table (PIVOT in viewer/sheet-funcs.js):
//   =PIVOT(Sheet1!$B$1:$B$9, "rows", Sheet1!$A$1:$A$9, "sum", Sheet1!$C$1:$C$9)
// readPivot(formula) gives its parts with columns as indexes; pivotFormula(spec) writes them back. Every change in
// the pivot panel, and every pivot.add or pivot.update op, is one rewrite of that formula.
//
//   spec = {sheet: "Sheet1" | null, r1, r2,                  the source's sheet and rows (the header is row r1)
//           col: {c, order?, group?} | null,                  the column field
//           rows: [{c, order?: "desc", heading?, group?}],    row fields, in order; group: "week" | "month" | "quarter" | "year"
//           values: [{c, by, sort?: "asc" | "desc", heading?}],   value fields and how each is summarized
//           filters: [{c, keep?: [values], match?: "condition"}]}

import { parse, colName, sheetRef } from "./sheet-formula.js";
import { PIVOT_VALUE_KINDS, PIVOT_GROUPS } from "./sheet-funcs.js";

export { PIVOT_VALUE_KINDS, PIVOT_GROUPS };
// what the panel offers to summarize a value by, in its order
export const PIVOT_BY = [["sum", "Sum"], ["counta", "Count"], ["countunique", "Distinct count"], ["average", "Average"], ["min", "Smallest"], ["max", "Largest"], ["percent", "% of total"]];
const OPTS = ["order", "sort", "heading", "keep", "match", "by"];

export const isPivotFormula = (f) => typeof f === "string" && /^=\s*PIVOT\s*\(/i.test(f);

// The parts of a PIVOT formula, or null when it is not one we can read.
export function readPivot(f) {
  if (!isPivotFormula(f)) return null;
  let ast;
  try { ast = parse(f); } catch { return null; }
  if (ast.t !== "fn" || ast.name !== "PIVOT") return null;
  const spec = { sheet: null, r1: null, r2: null, col: null, rows: [], values: [], filters: [] };
  const rangeOf = (n) => {
    if (!n || (n.t !== "range" && n.t !== "ref")) return null;
    const g = n.t === "ref" ? { r1: n.r, c1: n.c, r2: n.r, c2: n.c } : { r1: n.r1, c1: n.c1, r2: n.r2, c2: n.c2 };
    if (spec.r1 == null) { spec.sheet = n.sheet ?? null; spec.r1 = g.r1; spec.r2 = g.r2; }
    return g;
  };
  const constOf = (n) => (n == null || n.t === "blank" ? null : n.t === "neg" && n.a?.t === "num" ? -n.a.v : n.t === "num" || n.t === "str" || n.t === "bool" ? n.v : undefined);
  const a = ast.args;
  let last = null;
  if (a[0] && a[0].t !== "blank") {
    const g = rangeOf(a[0]);
    if (!g) return null;
    spec.col = { c: g.c1 };
    last = spec.col;
  }
  for (let i = 1; i < a.length; i += 2) {
    const kind = String(constOf(a[i]) ?? "").trim().toLowerCase();
    const arg = a[i + 1];
    if (OPTS.includes(kind)) {
      if (!last) return null;
      if (kind === "by") {
        const v = String(constOf(arg) ?? "").toLowerCase();
        if (!PIVOT_GROUPS.includes(v) || !(last === spec.col || spec.rows.includes(last))) return null;
        last.group = v;
      } else if (kind === "keep") {
        if (arg?.t !== "arr") { const v = constOf(arg); if (v === undefined) return null; last.keep = [v]; }
        else last.keep = arg.rows.flat().map(constOf).filter((v) => v !== undefined);
      } else {
        const v = constOf(arg);
        if (v === undefined) return null;
        if (v != null && v !== "") last[kind] = kind === "order" || kind === "sort" ? String(v).toLowerCase() : String(v);
      }
      continue;
    }
    const g = rangeOf(arg);
    if (!g) return null;
    if (kind === "rows") last = spec.rows[spec.rows.push({ c: g.c1 }) - 1];
    else if (kind === "cols") { spec.col = { c: g.c1 }; last = spec.col; }
    else if (kind === "filter") last = spec.filters[spec.filters.push({ c: g.c1 }) - 1];
    else if (PIVOT_VALUE_KINDS.includes(kind)) last = spec.values[spec.values.push({ c: g.c1, by: kind }) - 1];
    else return null;
  }
  if (spec.r1 == null) return null;
  return spec;
}

const lit = (v) => (typeof v === "number" ? String(v) : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v == null ? '""' : `"${String(v).replace(/"/g, '""')}"`);

// The formula for a spec: the column field first (or empty), then each field as a kind and its range, with its options.
export function pivotFormula(spec) {
  const sh = spec.sheet ? `${sheetRef(spec.sheet)}!` : "";
  const ref = (c) => `${sh}$${colName(c)}$${spec.r1 + 1}:$${colName(c)}$${spec.r2 + 1}`;
  const parts = [];
  const opts = (f, { order = false, sort = false, heading = false, group = false } = {}) => {
    if (order && f.order === "desc") parts.push('"order"', '"desc"');
    if (group && PIVOT_GROUPS.includes(f.group)) parts.push('"by"', `"${f.group}"`);
    if (sort && (f.sort === "asc" || f.sort === "desc")) parts.push('"sort"', `"${f.sort}"`);
    if (heading && f.heading) parts.push('"heading"', lit(f.heading));
  };
  if (spec.col) opts(spec.col, { order: true, group: true });
  for (const f of spec.rows || []) { parts.push('"rows"', ref(f.c)); opts(f, { order: true, heading: true, group: true }); }
  for (const f of spec.values || []) { parts.push(lit(f.by || "sum"), ref(f.c)); opts(f, { sort: true, heading: true }); }
  for (const f of spec.filters || []) {
    parts.push('"filter"', ref(f.c));
    if (Array.isArray(f.keep)) parts.push('"keep"', `{${f.keep.map(lit).join(",")}}`);
    else if (f.match != null && f.match !== "") parts.push('"match"', lit(f.match));
  }
  return `=PIVOT(${spec.col ? ref(spec.col.c) : ""}${parts.length ? "," + parts.join(",") : ""})`;
}
