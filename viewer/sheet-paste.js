// OpenRender sheets: Paste special, worked out as plain ops (cells.set, cells.put, cols.resize) every server knows. The page
// makes them (sheet.js pasteSpecial); no DOM here.
//
//   PASTES                  the kinds, as the cell menu lists them: [how, name]
//   specialOps(how, src, to) -> {ops} or {no: why nothing is pasted, in words}
//     src   what was copied: {rows: the row of each line, c1: its first column, cells: [[cell | null]], vals: [[value]],
//           fmts: [[the format it shows in]], widths: [pixels | null]}; cells: null for a table from elsewhere
//     to    where it goes: {rows: the row of each line, c: the first column, w: how many columns, skip(r, c): a cell to leave
//           alone (under a merged one, or filled by a formula), cell(r, c), value(r, c), fmt(r, c)}. More rows or columns
//           than were copied: the copied ones over again.
//
// Formulas and Formats touch only that half of a cell, so what someone else writes in the other half meanwhile stays.
// Add, Subtract, Multiply and Divide count with each copied number: a number there becomes the result, a formula
// =(what it was)*n, an empty cell counts as 0; text, dates, and cells over against an empty one or a text stay.

import { addr, colName, moveFormula, turnFormula } from "./sheet-formula.js";
import { isDateFormat } from "./sheet-format.js";

export const COUNTS = { add: "+", subtract: "-", multiply: "*", divide: "/" };
export const PASTES = [["values", "Values only"], ["formulas", "Formulas only"], ["formats", "Formats only"], ["transposed", "Transposed"], ["widths", "Column widths only"],
  ["add", "Add"], ["subtract", "Subtract"], ["multiply", "Multiply"], ["divide", "Divide"]];

const copyOf = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)));
const date = (fmt) => !!fmt && isDateFormat(fmt);
const empty = (v) => v == null || v === "";
// 0.1 * 3 is 0.3, as a spreadsheet shows and keeps it
const tidy = (n) => Number(n.toPrecision(15)) || 0;
const COUNT = { add: (a, b) => a + b, subtract: (a, b) => a - b, multiply: (a, b) => a * b, divide: (a, b) => a / b };

export function specialOps(how, src, to) {
  const H = src.vals.length, W = src.vals[0]?.length || 0, turned = how === "transposed";
  // each cell of the place, with the one of the copied block that goes there; undefined leaves it as it is
  const each = (fn) => to.rows.map((r, i) => Array.from({ length: to.w }, (_, j) => (to.skip(r, to.c + j) ? undefined : turned ? fn(j % H, i % W, r, to.c + j) : fn(i % H, j % W, r, to.c + j))));
  // (over JSON a hole in a list becomes null, which clears a cell: {} names nothing and leaves it)
  const set = (values) => {
    const row = to.rows.every((r, i) => r === to.rows[0] + i);
    return [{ op: "cells.set", at: addr(to.rows[0], to.c), values: values.map((l) => l.map((x) => (x === undefined ? {} : x))), raw: true, ...(row ? {} : { rows: to.rows.map((r) => r + 1) }) }];
  };

  if (how === "widths") {
    if (!src.widths) return { no: "No column widths came along with what you copied elsewhere" };
    const ops = [];
    for (let j = 0; j < to.w; j++) {
      const size = src.widths[j % W] ?? null, last = ops.at(-1);
      if (last && last.size === size) last.count++; else ops.push({ op: "cols.resize", at: colName(to.c + j), count: 1, size });
    }
    return { ops };
  }
  if (COUNTS[how]) {
    const n = (i, j) => { const v = src.vals[i][j]; return typeof v === "number" && Number.isFinite(v) && !date(src.fmts?.[i][j]) ? v : null; };
    const nums = src.vals.flatMap((l, i) => l.map((_, j) => n(i, j))).filter((x) => x != null);
    if (!nums.length) return { no: "There are no numbers in what you copied" };
    if (how === "divide" && nums.includes(0)) return { no: "Nothing can be divided by the 0 you copied, so nothing changed" };
    let any = false;
    const values = each((i, j, r, c) => {
      const by = n(i, j), cell = to.cell(r, c), v = to.value(r, c);
      if (by == null || date(to.fmt(r, c))) return undefined;
      let out;
      if (cell?.f) out = typeof v === "number" || (v && v.error) ? { f: `=(${cell.f.slice(1)})${COUNTS[how]}${by}` } : undefined;
      else if (empty(v) || typeof v === "number") { const x = tidy(COUNT[how](v || 0, by)); if (Number.isFinite(x)) out = { v: x }; }
      if (out) any = true;
      return out;
    });
    return any ? { ops: set(values) } : { no: "Only text and dates there, so nothing changed" };
  }
  if (!src.cells) return { no: how === "formats" ? "No formats came along with what you copied elsewhere" : "Copy cells of a sheet first" };
  if (how === "formulas") return { ops: set(each((i, j, r, c) => {
    const x = src.cells[i][j];
    return x?.f ? { f: moveFormula(x.f, r - src.rows[i], c - src.c1 - j) } : empty(x?.v) ? null : { v: x.v };
  })) };
  if (how === "formats") return { ops: set(each((i, j) => {
    const x = src.cells[i][j];
    // a formula shows its number as the cells it reads do ($): that is the look one copies
    return { fmt: x?.fmt ?? (x?.f && src.fmts?.[i][j] !== "General" ? src.fmts?.[i][j] : null) ?? null, s: copyOf(x?.s) };
  })) };
  if (turned) {
    const cells = {};
    const SIDES = { bt: "bl", bl: "bt", bb: "br", br: "bb" };
    each((i, j, r, c) => {
      const x = copyOf(src.cells[i][j]);
      if (x?.f) x.f = turnFormula(x.f, { r: src.rows[i], c: src.c1 + j }, { r, c });
      if (x?.s) x.s = Object.fromEntries(Object.entries(x.s).map(([k, v]) => [SIDES[k] || k, v]));
      cells[addr(r, c)] = x;
      return null;
    });
    return { ops: [{ op: "cells.put", cells }] };
  }
  return { no: "" };
}
