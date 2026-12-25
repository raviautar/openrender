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
// until    "gap": the rows go on to the first empty one, however far range goes; "gaps": past an empty row when more of the
//          same rows follow it (goesOn); "list": the rows of the list, to the first empty one or its total. Without it
//          range says how many.
//
// An address over exactly the whole of a list is that list, also next month: listAt gives it the names and "list" when it
// is saved. One saved before, or over a part, stays the address it is, and restOf counts the rows that go on under it.
//   listAt(live, {sheet, range}, on) -> {columns, until: "list"} | null     on: also when more of it stands under the range
//   restOf(live, {sheet, range}) -> how many, or 0

//
// Cells that are no table ("Target" with 2,000 beside it) are found by their labels, and come as they stand in the sheet:
//   {kind: "sheet", artifact, sheet, range: "H20:I21", labels: [{text: "Target", at: [0, 0], value: [0, 1]}]}
//   placeCells(live, {sheet, range, labels}) -> {columns: ["A", "B"], rows}
// at       where in the range the words stand, as [row, column] from its first cell; value: the same for what they name.
//          They are followed down to the first empty row, with new rows in between. When no more than half of them can be
//          found, or they stand in two places, it is an error that says so: never the cells that stand there now. No labels
//          at all ([]): the cells of that address, whatever stands there.

import { addr, colName, parseRange, rangeText } from "../viewer/sheet-formula.js";
import { isDateFormat, isPercentFormat } from "../viewer/sheet-format.js";
import { TOTAL, emptyBox } from "../viewer/sheet-op-parts.js";
import { totalsRow } from "../viewer/sheet-ops.js";

export { TOTAL };

// A cell as rows() gives it: a date, an error or a list as its text.
export const cellOf = (engine, sid, r, c) => {
  const t = engine.show(sid, r, c), v = t.value;
  return v == null || v === "" ? null : typeof v === "object" ? t.text || null : typeof v === "number" && isDateFormat(t.fmt) ? t.text : v;
};


// The table g (its names in row g.r1) goes on after the one empty row r, as a sheet with a blank row between its regions
// does: the rows that follow, up to the next empty one, each have a number where the table has numbers and words where
// it has words, and are two or more. One row alone goes on when it says it is a total, or, once the table went on past
// an empty row before (again), when it fills every column its rows fill. Gives the last of those rows, or -1. A note, a
// second table under its own names, a single "Target 900" or a few percentages under a table of amounts don't go on.
// one reading with the chart, the pivot and colour rules (viewer/sheet-table.js)
import { goesOn, carriesOn } from "../viewer/sheet-table.js";
export { goesOn, carriesOn };

// Whether something stands there for a list to go on: an empty tick box under it doesn't.
const stands = (engine, sid, S, r, c) => { const v = cellOf(engine, sid, r, c); return v != null && !(v === false && emptyBox(S.cells[addr(r, c)])); };
const list = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const quoted = (a) => list(a.slice(0, 4).map((x) => `“${x}”`).concat(a.length > 4 ? [`${a.length - 4} more`] : []));

const addressOf = (model, { sheet, range }) => {
  const s = model.book.sheets.find((x) => x.id === sheet || x.name === sheet) || (sheet ? null : model.book.sheets[0]), g = typeof range === "string" && /^\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+$/i.test(range.trim()) ? parseRange(range.trim()) : null;
  return s && g ? { s, g, S: model.sheets[s.id] } : null;
};
const sumsUp = (engine, s, S, g, r) => totalsRow(S, r, g.c1, g.c2, (y, c) => engine.value(s.id, y, c));
export function listAt({ model, engine }, q, on = false) {
  const { s, g, S } = addressOf(model, q) || {}, b = s && engine.bounds(s.id);
  if (!s || g.r2 <= g.r1 || g.r2 >= b.rows || g.c2 <= g.c1) return null;
  const columns = [], free = (r) => { for (let c = g.c1; c <= g.c2; c++) if (stands(engine, s.id, S, r, c)) return false; return true; };
  for (let c = g.c1; c <= g.c2; c++) { const v = cellOf(engine, s.id, g.r1, c); if (typeof v !== "string" || !v.trim() || columns.includes(v.trim())) return null; columns.push(v.trim()); }
  for (let r = g.r1 + 1; r <= g.r2; r++) if (free(r)) return null;
  return on || !sumsUp(engine, s, S, g, g.r2) && (free(g.r2 + 1) || sumsUp(engine, s, S, g, g.r2 + 1)) ? { columns, until: "list" } : null;
}
export function restOf({ model, engine }, q) {
  const { s, g, S } = addressOf(model, q) || {}, end = s ? carriesOn(engine, s.id, g, g.r2 + 1) : -1;
  let n = 0; for (let r = end > 0 ? g.r2 + 1 : 1; r <= end; r++) if (!sumsUp(engine, s, S, g, r)) n++;
  return n;
}

export function placeRows({ model, engine }, rows, { sheet, range, columns, until }) {
  const names = Array.isArray(columns) ? columns.map(String) : null;
  if (!names?.length && until !== "gap" && until !== "list") return rows({ sheet, range });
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
    // a name changed in the sheet (Amount is Revenue now): the column that stands where it stood, when no name claims it
    if (at.some((c) => c == null) && g.c2 - g.c1 + 1 === names.length) at = at.map((c, i) => c ?? (left.includes(g.c1 + i) && text(g.r1, g.c1 + i) ? g.c1 + i : null));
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
      // and one whose name changed (Amount is Revenue now) is the column where it stood, when that is no other one's name
      if (here.filter((c) => c != null).length * 2 >= names.length) { r = hint.r1; at = here.map((c, i) => c ?? (text(hint.r1, hint.c1 + i) && !names.includes(text(hint.r1, hint.c1 + i)) ? hint.c1 + i : null)); }
    }
    if (!at) throw new Error(`the columns ${quoted(names)} aren't on the sheet “${s.name}” any more. Put the names back, or make the dashboard again from the sheet`);
    const known = at.filter((c) => c != null), gone = at.some((c) => c == null);
    // (a dashboard made before 25 Dec 2026 has 2,000 rows more than its table had: it was to go on to the end as well)
    const all = !until && hint && hint.r2 - hint.r1 >= 2000;
    g = { r1: r, r2: all ? Math.max(r, b.rows - 1) : Math.max(r, (hint ? hint.r2 - hint.r1 : 0) + r), c1: gone ? hint.c1 : known[0], c2: gone ? hint.c2 : known.at(-1) };
  }

  // one cell is what the id of a table that is no table any more reads as (t1): its rows are the ones under its names
  if (until === "gap" || until === "gaps" || until === "list" || (names && !table && (!hint || (hint.r1 === hint.r2 && hint.c1 === hint.c2)))) {
    // the cells it reads made a table since (renamed, grown or not): that table is these rows, not another one under them
    const all = tables.filter((t) => t !== table).map((t) => parseRange(t.range)).filter(Boolean);
    const own = table ? null : all.find((o) => g.r1 >= o.r1 && g.r1 <= o.r2 && o.c1 <= g.c2 && o.c2 >= g.c1);
    const others = all.filter((o) => o !== own);
    const free = (r) => { for (let c = g.c1; c <= g.c2; c++) if (stands(engine, s.id, model.sheets[s.id], r, c) && !others.some((o) => r >= o.r1 && r <= o.r2 && c >= o.c1 && c <= o.c2)) return false; return true; };
    let end = table ? g.r2 : own ? Math.max(g.r1, own.r2) : g.r1;
    // a table made of them since ends them where it ends, unless it stops at a subtotal while the same columns go on
    // under it (the Q2 rows once the empty row was taken out): those come along, so the dashboard keeps the whole half
    // year it read; another block under it doesn't
    if (own && until !== "gaps") { const more = carriesOn(engine, s.id, { ...g, r2: end }, end + 1); if (more > end) end = more; }
    // "gaps": on past an empty row between groups of the same rows (goesOn)
    if (!own || until === "gaps") for (let more = 0, again = false; ; end = more, again = true) {
      while (end + 1 < b.rows && !free(end + 1)) end++;
      if (until !== "gaps" || (more = goesOn(engine, s.id, { ...g, r2: end }, end + 1, { again })) < 0) break;
    }
    if (until === "list") while (end > g.r1 + 1 && sumsUp(engine, s, model.sheets[s.id], g, end)) end--;
    g = { ...g, r2: end };
  }

  const out = rows({ sheet: s.id, range: rangeText(g) });
  if (!names) return out;
  // each column by the name the dashboard knows it by
  const own = new Map(at.map((c, i) => [c, names[i]]).filter(([c]) => c != null)), used = new Set(names);
  const named = out.columns.map((n, i) => { if (own.has(g.c1 + i)) return own.get(g.c1 + i); let k = n; for (let j = 2; used.has(k); j++) k = `${n}_${j}`; used.add(k); return k; });
  const missing = names.filter((_, i) => at[i] == null);
  const renamed = names.map((n, i) => [n, at[i] == null ? null : text(g.r1, at[i])]).filter(([n, t]) => t && !is(n, t, [t]) && !n.startsWith(`${t}_`));
  const said = [out.message, ...renamed.map(([n, t]) => `“${n}” is called “${t}” in the sheet now; it is still “${n}” here`), ...(missing.length ? [`the sheet has no column ${quoted(missing)} any more`] : [])].filter(Boolean);
  return {
    ...out, columns: named, rows: named.every((n, i) => n === out.columns[i]) ? out.rows : out.rows.map((r) => Object.fromEntries(named.map((n, i) => [n, r[out.columns[i]]]))),
    ...(said.length ? { message: said.join("; ") } : {}),
    ...(out.meta?.coins ? { meta: { coins: Object.fromEntries(Object.entries(out.meta.coins).map(([n, l]) => [named[out.columns.indexOf(n)] ?? n, l])) } } : {}),
  };
}

// ---------- cells by their labels

// The labels of a block, for its source: in each row the first words, when a value stands beside them, or else under them.
// A long one is known by its first and last ones.
export function labelsOf(engine, sid, g) {
  const out = [], v = (r, c) => (r > g.r2 || c > g.c2 ? null : cellOf(engine, sid, r, c)), num = (x) => typeof engine.value(sid, x[0], x[1]) === "number";
  const put = (r, c, at) => out.push({ text: String(v(r, c)).trim().slice(0, 200), at: [r - g.r1, c - g.c1], value: [at[0] - g.r1, at[1] - g.c1] });
  for (let r = g.r1; r <= g.r2; r++) {
    const words = []; for (let c = g.c1; c <= g.c2; c++) if (v(r, c) != null && !num([r, c]) && String(v(r, c)).trim()) words.push(c);
    const beside = words.find((c) => { let k = c + 1; while (k <= g.c2 && v(r, k) == null) k++; return k <= g.c2 && num([r, k]); });
    if (beside != null) { let k = beside + 1; while (v(r, k) == null) k++; put(r, beside, [r, k]); continue; }
    const over = words.filter((c) => v(r + 1, c) != null && num([r + 1, c]));
    if (over.length) { for (const c of over) put(r, c, [r + 1, c]); continue; }
    if (words.length > 1) put(r, words[0], [r, words[1]]);
  }
  // only words: a note goes by its first ones
  if (!out.length) for (let r = g.r1; r <= g.r2 && !out.length; r++) for (let c = g.c1; c <= g.c2; c++) { if (num([r, c])) return []; if (!out.length && String(v(r, c) ?? "").trim()) put(r, c, [r, c]); }
  return out.length > 60 ? [...out.slice(0, 30), ...out.slice(-30)] : out;
}

export function placeCells({ model, engine }, { sheet, range, labels }) {
  const s = model.book.sheets.find((x) => x.id === sheet || x.name === sheet) || model.book.sheets[0], g = parseRange(range);
  if (!g) throw new Error(`range ${JSON.stringify(range)} is no address like A1:C10`);
  const b = engine.bounds(s.id), v = (r, c) => (r < 0 || c < 0 || r >= b.rows || c >= b.cols ? null : cellOf(engine, s.id, r, c)), text = (r, c) => String(v(r, c) ?? "").trim().slice(0, 200);
  const come = (c0, r1, r2, message, more = 0) => {
    const columns = [], rows = [], looks = [];
    for (let c = 0; c <= g.c2 - g.c1 + more; c++) columns.push(colName(c));
    // a number is handed on as the number (a chart or a slide reading it counts that), its look beside it for the page
    // that shows the cells (€ 1,234.50, 12%); a date as it is shown, as a sheet's rows hand it
    for (let r = r1; r <= r2; r++) {
      const look = {};
      rows.push(Object.fromEntries(columns.map((n, i) => {
        const t = engine.show(s.id, r, c0 + i), x = cellOf(engine, s.id, r, c0 + i);
        if (typeof x !== "number" || !t.fmt || t.fmt === "General") return [n, x];
        if (isDateFormat(t.fmt)) return [n, t.text];
        look[n] = t.text;
        return [n, x];
      })));
      looks.push(look);
    }
    // cells a table of the sheet has taken in since: which one, so a page that reads that table doesn't show them twice
    const T = (model.sheets[s.id].tables || []).find((t) => { const o = parseRange(t.range); return o && r1 >= o.r1 && r2 <= o.r2 && c0 >= o.c1 && c0 + columns.length - 1 <= o.c2; });
    const meta = { ...(T ? { within: T.id } : {}), ...(looks.some((l) => Object.keys(l).length) ? { looks } : {}) };
    return { columns, rows, truncated: false, place: { tab: s.id, name: s.name, cols: columns.map((_, i) => colName(c0 + i)), rows: [[r1 + 1, rows.length]] }, ...(message ? { message } : {}), ...(Object.keys(meta).length ? { meta } : {}) };
  };
  if (!labels.length) return come(g.c1, g.r1, g.r2);
  const wide = g.c2 - g.c1, empty = (r, c1) => { for (let c = c1; c <= c1 + wide; c++) if (v(r, c) != null) return false; return true; };
  // does its value still stand where it stood beside or under it
  const has = (l, r, c) => v(r + l.value[0] - l.at[0], c + l.value[1] - l.at[1]) != null;
  const number = (l, r, c) => typeof v(r + l.value[0] - l.at[0], c + l.value[1] - l.at[1]) === "number";

  // from label k at (r, c): where the others after it stand, in the same order and with no empty row in between
  const from = (k, r, c) => {
    const c1 = c - labels[k].at[1], got = new Map([[k, r]]);
    if (c1 < 0) return null;
    let row = r, last = labels[k];
    for (let i = k + 1; i < labels.length; i++) {
      const l = labels[i];
      for (let x = row + (l.at[0] > last.at[0] ? 1 : 0); x < b.rows && !empty(x, c1); x++) {
        if (text(x, c1 + l.at[1]) !== l.text) { if (l.at[0] === last.at[0]) break; continue; }
        got.set(i, x); row = x; last = l; break;
      }
    }
    return { r1: Math.max(0, r - labels[k].at[0]), c1, got, n: got.size };
  };
  const need = Math.floor(labels.length / 2) + 1, name = `“${labels[0].text}”`, where = `“${s.name}”`;
  const still = from(0, g.r1 + labels[0].at[0], g.c1 + labels[0].at[1]);
  let best = null;
  // all of them where they were
  if (labels.every((l) => text(g.r1 + l.at[0], g.c1 + l.at[1]) === l.text)) best = { r1: g.r1, c1: g.c1, got: still.got, n: labels.length };
  else {
    let all = [];
    for (let k = 0; k <= labels.length - need && !all.length; k++) for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) {
      if (v(r, c) == null || text(r, c) !== labels[k].text) continue;
      const x = from(k, r, c); if (x && x.n >= need) all.push({ ...x, fit: [...x.got].filter(([i, at]) => has(labels[i], at, x.c1 + labels[i].at[1])).length, num: [...x.got].filter(([i, at]) => number(labels[i], at, x.c1 + labels[i].at[1])).length });
    }
    for (const key of ["n", "fit", "num"]) { const most = Math.max(...all.map((x) => x[key])); all = all.filter((x) => x[key] === most); }
    // names that come back (a rep a month): the place nearest to where it read them, as rows put in or taken out above
    // move it a little; two as near are asked about, by their rows
    const far = (x) => Math.abs(x.r1 - g.r1) + Math.abs(x.c1 - g.c1), near = Math.min(...all.map(far));
    all = all.filter((x) => far(x) === near);
    if (all.length > 1) {
      const rows = [...new Set(all.map((x) => x.r1 + labels[0].at[0] + 1))].sort((a, b) => a - b), at = g.r1 + labels[0].at[0] + 1;
      const steps = near === 1 ? "one row" : `${near} rows`, many = rows.length > 2 ? "all" : "both";
      throw new Error(`${name} is in rows ${rows.length > 2 ? `${rows.slice(0, -1).join(", ")} and ${rows.at(-1)}` : rows.join(" and ")} of ${where} now, ${many} ${steps} from row ${at} where this dashboard found it, so it can't tell which one to show. Tell your agent which row is right, or make the dashboard again from the sheet`);
    }
    best = all[0] || null;
  }
  // a note with other words now, and still no number in it
  if (!best && labels.every((l) => String(l.at) === String(l.value))) {
    let n = 0; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (typeof engine.value(s.id, r, c) === "number") n++;
    if (!n) return come(g.c1, g.r1, g.r2);
  }
  if (!best) throw new Error(`${name} isn't on ${where} any more, so its number can't be told. Put the name back, or make the dashboard again from the sheet`);

  let r1 = best.r1, r2 = Math.max(...best.got.values()), more = 0;
  while (r2 + 1 < b.rows && !empty(r2 + 1, best.c1)) r2++;
  // the first label has other words now: from the first row under an empty one
  if (!best.got.has(0)) while (r1 > 0 && !empty(r1 - 1, best.c1)) r1--;
  // a column put in between a label and its value
  const valued = (by) => [...best.got].every(([i, r]) => labels[i].value[1] === labels[i].at[1] || v(r + labels[i].value[0] - labels[i].at[0], best.c1 + labels[i].value[1] + by) != null);
  if (!valued(0)) for (let by = 1; by <= 5 && !more; by++) if (valued(by)) more = by;
  const gone = labels.filter((_, i) => !best.got.has(i)).map((l) => l.text);
  return come(best.c1, r1, r2, gone.length ? `${quoted(gone)} ${gone.length > 1 ? "aren't" : "isn't"} there any more` : "", more);
}
