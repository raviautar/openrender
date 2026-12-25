// OpenRender sheets: Paste special, worked out as plain ops (cells.set, cells.put, cols.resize) every server knows. The page
// makes them (sheet.js pasteSpecial, pasteAs below with what the page gives it); no DOM here.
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

import "./sheet-fns.js";      // what it writes comes from what the cells show: with every function in, or not at all
import { addr, colName, parseRange, moveFormula } from "./sheet-formula.js";
import { turnFormula } from "./sheet-turn.js";
import { isDateFormat, parseInput } from "./sheet-format.js";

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

// The page's side of it: what was copied, here (clip), in another window or elsewhere (text, html), onto the cells selected.
export async function pasteAs({ G, clip, toast, tableOf, widthOf, placeFor, guard, applyFit, rowsIn, setSel, blockRuns, paste, TOO_MANY }, how, text, html) {
  const here = clip && G.model.sheets[clip.sid], own = clip && text.replace(/\r/g, "") === clip.tsv && (here || clip.cells);
  if (own && clip.cut) { toast("Cells you cut go somewhere as they are. Copy them for Paste special", { error: true }); return; }
  let src, words = null;
  if (own) src = { rows: clip.taken, c1: clip.g.c1, vals: clip.vals, fmts: clip.fmts, widths: clip.widths, cells: clip.cells || clip.taken.map((r) => clip.vals[0].map((_, j) => here.cells[addr(r, clip.g.c1 + j)] || null)) };
  else {
    const { rows, kept } = tableOf(text, html);
    if (!rows?.length) return;
    // words from elsewhere have no formulas or formats of their own: they go in as they do with a plain paste
    if (!kept && how === "formulas") { await paste(text, html); return; }
    const w = widthOf(rows), read = (x) => (x && typeof x === "object" ? x : parseInput(x ?? "", G.model.book.locale));
    words = rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] == null || r[j] === "" ? null : r[j])));
    const got = words.map((r) => r.map(read)), whole = kept && kept.cells.length === rows.length && kept.cells.every((r) => r.length === w);
    src = { rows: whole ? kept.rows : [], c1: whole ? kept.c1 : 0, vals: got.map((r) => r.map((x) => x.v ?? null)), fmts: got.map((r) => r.map((x) => x.fmt || null)), widths: whole ? kept.widths : null, cells: whole ? kept.cells : null };
  }
  if (!src.vals.length) return;
  const turned = how === "transposed", h = src.vals.length, w = src.vals[0].length, to = placeFor(turned ? w : h, turned ? h : w, true);
  if (to.rows.length * to.w > 500000) { toast(TOO_MANY, { error: true }); return; }
  if (turned && own && clip.sid === G.sid && to.c <= clip.g.c2 && to.c + to.w - 1 >= clip.g.c1 && to.rows.some((r) => clip.taken.includes(r))) { toast("Transposed, this would land on the cells you copied. Pick a cell beside them", { error: true }); return; }
  if (how !== "widths" && !(await guard(to.gs))) return;
  const S = G.sheet();
  let ops;
  if (turned && !src.cells) ops = [{ op: "cells.set", at: addr(to.r, to.c), values: to.rows.map((_, i) => Array.from({ length: to.w }, (_, j) => words[j % h][i % w])), ...(to.plain ? {} : { rows: to.rows.map((r) => r + 1) }) }];
  else {
    // the cells a merged one covers, and the ones a formula beside them fills, are nobody's to write in
    const covered = (S.merges || []).map(parseRange).filter(Boolean);
    const skip = (r, c) => (S.merges?.length && covered.some((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && (r !== m.r1 || c !== m.c1))) || (!!COUNTS[how] && !S.cells[addr(r, c)] && !!G.engine.spillAt(G.sid, r, c));
    const made = specialOps(how, src, { ...to, skip, cell: (r, c) => S.cells[addr(r, c)] || null, value: (r, c) => G.engine.value(G.sid, r, c), fmt: (r, c) => G.engine.fmtOf(G.sid, r, c) });
    if (made.no != null) { toast(made.no, { error: true }); return; }
    ops = made.ops;
  }
  if (applyFit(ops, how === "widths" ? { cols: [[to.c, to.c + to.w - 1]] } : rowsIn(to.gs))) setSel(to.r, to.c, { ranges: how === "widths" ? blockRuns() : to.gs });
}
