// OpenRender sheets: parts of the ops in sheet-ops.js, in a file of their own. They run on the page and on the server.

import { addr } from "./sheet-formula.js";
import { isDateFormat } from "./sheet-format.js";

// How a table from elsewhere is read by column (sheet-read.js readColumns, which puts itself here): only what fills cells
// from an address or a file needs it, so the page's first look goes without. The server has it always (lib/sheets.mjs).
export const READ = { columns: null };

// Ranges without the cells of g: each stays, or what is left of it does, in up to four pieces (above, left, right, below).
export function rangesWithout(list, g) {
  return list.flatMap((x) => {
    if (x.r2 < g.r1 || x.r1 > g.r2 || x.c2 < g.c1 || x.c1 > g.c2) return [x];
    const r1 = Math.max(x.r1, g.r1), r2 = Math.min(x.r2, g.r2);
    return [{ ...x, r2: g.r1 - 1 }, { r1, r2, c1: x.c1, c2: g.c1 - 1 }, { r1, r2, c1: g.c2 + 1, c2: x.c2 }, { ...x, r1: g.r2 + 1 }].filter((p) => p.r1 <= p.r2 && p.c1 <= p.c2);
  });
}

// Cells as they show, without their formulas: rows of {v, fmt?}, {f, fmt?} for an error (it stays one), or null for one
// that shows nothing. rows: the sheet's rows; value, engine: an op's (opts).
export function shownCells(S, sid, rows, c1, c2, { value, engine }) {
  return rows.map((r) => Array.from({ length: c2 - c1 + 1 }, (_, i) => {
    const c = c1 + i, cell = S.cells[addr(r, c)], v = value ? value(sid, r, c) : cell?.v, fmt = engine?.fmtOf(sid, r, c) || cell?.fmt;
    if (v == null && !cell) return null;
    const is = v?.error ? { f: `=${v.error}` } : { v: v != null && typeof v === "object" ? engine?.show(sid, r, c).text ?? null : v ?? null };
    return { ...is, ...(fmt ? { fmt } : {}) };
  }));
}

// A word for a total, in English, Dutch or German: "Total", "Grand total", "Subtotaal Noord", "Gesamt".
export const TOTAL = /(^|[^\p{L}])(?:(?:grand|sub|eind|end|gesamt|zwischen)[ -]?)?(totals?|totaal|totalen|totale|summen?|sum|som|gesamt|insgesamt|samen|zusammen)(?![\p{L}])/iu;

// Does the first row of a block name what is under it? "yes": all text, over a column of numbers or dates. "maybe": all
// text, over text. "no" for the rest. value(r, c): what a cell gives. With its sheet, months as dates and years are names
// too, over figures that are none, beside a word or an empty corner: Post | 2025 | 2026. One year alone may be a price: "maybe".
export function headed(g, value, sheet = null) {
  const empty = (v) => v == null || v === "", time = (r, c, v) => typeof v === "number" && (isDateFormat(sheet.cells[addr(r, c)]?.fmt) ? "day" : v >= 1900 && v <= 2100 && v % 1 === 0 && "year");
  let any = !!sheet && empty(value(g.r1, g.c1)), over = false, year = 0, run = 0;
  for (let c = g.c1; c <= g.c2; c++) {
    const top = value(g.r1, c);
    if (empty(top)) continue;
    if (typeof top !== "string") {
      const kind = sheet && time(g.r1, c, top);
      let n = 0, same = 0;
      if (kind) for (let r = g.r1 + 1; r <= g.r2; r++) { const v = value(r, c); if (typeof v === "number") { n++; if (time(r, c, v) === kind) same++; } }
      if (same * 2 >= n) return "no";
      if (kind === "day") over = true; else { run ||= Math.abs(top - year) === 1; year = top; }
      continue;
    }
    any = true;
    if (over) continue;
    let n = 0, other = 0;
    for (let r = g.r1 + 1; r <= g.r2; r++) { const v = value(r, c); if (typeof v === "number") n++; else if (!empty(v) && typeof v !== "object") other++; }
    over = n > other;      // an "n/a" among the numbers doesn't make it text
  }
  return !any || g.r1 === g.r2 ? "no" : run || (over && !year) ? "yes" : "maybe";
}

// An empty tick box says nothing yet: a row with nothing but those is a row still to be filled in (a list with its boxes
// down to row 100, a row put in between two others).
export const emptyBox = (c) => c?.type === "checkbox" && c.v !== true && !c.f;
