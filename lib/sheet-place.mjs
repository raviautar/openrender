// Where a dashboard finds its table in a sheet that somebody goes on working in. A table or a named range follows when rows
// and columns come and go (sheets.mjs rows()). A plain block of cells has no name to follow, so its source lists the names
// of its columns, and is found again by them:
//   {kind: "sheet", artifact, sheet, range: "A1:C2003", columns: ["Region", "Shop", "Sales"], until?: "gap"}
//
//   placeRows(live, rows, {sheet, range, columns, until}) -> what rows() answers
//
// columns  the names its columns have in the answer, in order. Read where range says when they stand there; else in the one
//          row of that sheet where all of them stand in this order, with any new columns in between. A name changed in the
//          sheet is said in message; when they aren't found, or stand in two places, it is an error: never other cells.
// until    "gap": the rows go on to the first empty one, however far range goes. Without it range says how many.

import { colName, parseRange, rangeText } from "../viewer/sheet-formula.js";
import { isDateFormat } from "../viewer/sheet-format.js";

// A cell as rows() gives it: a date, an error or a list as its text.
export const cellOf = (engine, sid, r, c) => {
  const t = engine.show(sid, r, c), v = t.value;
  return v == null || v === "" ? null : typeof v === "object" ? t.text || null : typeof v === "number" && isDateFormat(t.fmt) ? t.text : v;
};

const list = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const quoted = (a) => list(a.slice(0, 4).map((x) => `“${x}”`).concat(a.length > 4 ? [`${a.length - 4} more`] : []));

export function placeRows({ model, engine }, rows, { sheet, range, columns, until }) {
  const names = Array.isArray(columns) ? columns.map(String) : null;
  if (!names?.length && until !== "gap") return rows({ sheet, range });
  const s = model.book.sheets.find((x) => x.id === sheet || x.name === sheet) || (sheet ? null : model.book.sheets[0]);
  if (!s) return rows({ sheet, range });                 // its own words for a sheet that isn't there
  const tables = model.sheets[s.id].tables || [], table = tables.find((t) => t.id === range), hint = table ? null : parseRange(range);
  if (!names && !table && !hint) return rows({ sheet, range });
  const b = engine.bounds(s.id), text = (r, c) => String(cellOf(engine, s.id, r, c) ?? "").trim();
  // a name is the cell's text; a second one of the same name ends in _2, and an empty cell has its column's letters
  const is = (name, t, taken) => name === t || (t ? name.startsWith(`${t}_`) && /^_\d+$/.test(name.slice(t.length)) && taken.includes(t) : /^[A-Z]{1,3}$/.test(name));

  // the columns of row r that have the names, in order and as close together as they come; null when one is missing
  const inRow = (r) => {
    let best = null;
    const first = (c) => is(names[0], text(r, c), []);
    for (let c0 = 0; c0 < b.cols; c0++) {
      if (!first(c0)) continue;
      const at = [c0], taken = [text(r, c0)];
      for (let c = c0 + 1; c < b.cols && at.length < names.length; c++) { const t = text(r, c); if (is(names[at.length], t, taken)) { at.push(c); taken.push(t); } }
      if (at.length === names.length && (!best || at.at(-1) - c0 <= best.at(-1) - best[0])) best = at;
    }
    return best;
  };

  let g = table ? parseRange(table.range) : hint, at = null;
  if (names && table) {
    // the table is where it is: which of its columns are the ones
    const taken = [], left = []; for (let c = g.c1; c <= g.c2; c++) left.push(c);
    at = names.map((n) => { const i = left.findIndex((c) => is(n, text(g.r1, c), taken)); if (i < 0) return null; taken.push(text(g.r1, left[i])); return left.splice(i, 1)[0]; });
  } else if (names) {
    let r = hint && hint.r1 < b.rows ? hint.r1 : -1;
    at = r >= 0 ? inRow(r) : null;
    if (!at) {
      const found = [];
      for (let k = 0; k < b.rows; k++) { const x = inRow(k); if (x) found.push([k, x]); }
      if (found.length > 1) throw new Error(`the sheet changed, and ${found.length} rows of “${s.name}” have the columns ${quoted(names)}: which one this reads can't be told. Make the cells a table in the sheet and the dashboard again`);
      if (found.length) [[r, at]] = found;
    }
    if (!at && hint && hint.r1 < b.rows) {
      // the same place with some names changed: at least half of them are still where they were
      const taken = [], here = names.map((n, i) => { const t = text(hint.r1, hint.c1 + i), ok = t && is(n, t, taken); taken.push(t); return ok ? hint.c1 + i : null; });
      if (here.filter((c) => c != null).length * 2 >= names.length) { r = hint.r1; at = here; }
    }
    if (!at) throw new Error(`the columns ${quoted(names)} aren't on the sheet “${s.name}” any more. Put the names back, or make the dashboard again from the sheet`);
    const known = at.filter((c) => c != null), gone = at.some((c) => c == null);
    g = { r1: r, r2: Math.max(r, (hint ? hint.r2 - hint.r1 : 0) + r), c1: gone ? hint.c1 : known[0], c2: gone ? hint.c2 : known.at(-1) };
  }

  // one cell is what the id of a table that is no table any more reads as (t1): its rows are the ones under its names
  if (until === "gap" || (names && !table && (!hint || (hint.r1 === hint.r2 && hint.c1 === hint.c2)))) {
    const others = tables.filter((t) => t !== table).map((t) => parseRange(t.range)).filter(Boolean);
    const free = (r) => { for (let c = g.c1; c <= g.c2; c++) if (cellOf(engine, s.id, r, c) != null && !others.some((o) => r >= o.r1 && r <= o.r2 && c >= o.c1 && c <= o.c2)) return false; return true; };
    let end = table ? g.r2 : g.r1;
    while (end + 1 < b.rows && !free(end + 1)) end++;
    g = { ...g, r2: end };
  }

  const out = rows({ sheet: s.id, range: rangeText(g) });
  if (!names) return out;
  // each column by the name the dashboard knows it by
  const own = new Map(at.map((c, i) => [c, names[i]]).filter(([c]) => c != null)), used = new Set(names);
  const named = out.columns.map((n, i) => { if (own.has(g.c1 + i)) return own.get(g.c1 + i); let k = n; for (let j = 2; used.has(k); j++) k = `${n}_${j}`; used.add(k); return k; });
  const missing = names.filter((_, i) => at[i] == null);
  return {
    ...out, columns: named, rows: named.every((n, i) => n === out.columns[i]) ? out.rows : out.rows.map((r) => Object.fromEntries(named.map((n, i) => [n, r[out.columns[i]]]))),
    ...(missing.length ? { message: [out.message, `the sheet has no column ${quoted(missing)} any more`].filter(Boolean).join("; ") } : {}),
  };
}
