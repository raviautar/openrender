// OpenRender sheets: AutoSum (⌥=), what a person would add up in a cell: the numbers above it, else the ones left of it.
// No DOM here but in sum(), the press.
//
//   sumFor(at, see) -> "B2:B9" | "B5,B10" | null      the cells a sum in the cell at {r, c} would take
//   sumsFor(g, see) -> {puts: [{r, c, f}], taken: ["B10"]}      a block selected: a sum under each of its columns of
//                      numbers (in its last row when that is empty, else in the row under it) and beside each row when its
//                      last column is empty; every cell empty: each cell its own. taken: where a sum would go, but
//                      something is there already
//     see   {S: the sheet, value(r, c), date(r, c): it shows as a date}
//
// Names and titles over the numbers stay out (viewer/sheet-lines.js reads them, as for a sort), years over columns of
// figures too. A cell that adds up the ones before it counts instead of them, so nothing is counted twice: under two
// subtotals the sum is of those two. An average or a count in the way is left out; a text or an error among the numbers
// doesn't end them, and neither do rows of the same list that have no number yet (as Excel takes them).

import "./sheet-fns.js";      // what it writes comes from what the cells show: with every function in, or not at all
import { addr, rangeText, refsIn } from "./sheet-formula.js";
import { isDateFormat } from "./sheet-format.js";
import { toast, touchOnly } from "./ui.js";
import { regionAround } from "./sheet-ops.js";
import { linesOf } from "./sheet-lines.js";

const empty = (v) => v == null || v === "";
function kindOf(see, r, c) {
  const v = see.value(r, c);
  return empty(v) ? "blank" : typeof v === "number" ? (see.date(r, c) ? "date" : "number") : v.error ? "number" : "text";
}
// What a formula on a line (a column when down, else a row) does with the cells before it there: {from}: it adds them up
// from that one on; {}: it works something else out of several of them (an average); null: neither.
function ofLine(see, r, c, down) {
  const f = see.S.cells[addr(r, c)]?.f;
  if (!f) return null;
  let refs;
  try { refs = refsIn(f); } catch { return null; }
  const own = refs.map((x) => (x.sheet ? null : x.range)).filter((g) => g && (down ? g.c1 <= c && g.c2 >= c && g.r2 < r : g.r1 <= r && g.r2 >= r && g.c2 < c)).map((g) => (down ? [g.r1, g.r2] : [g.c1, g.c2]));
  if (!own.length) return null;
  const from = Math.min(...own.map((x) => x[0]));
  if (/^=\s*(SUM|SUBTOTAL)\s*\(/i.test(f) || (own.length > 1 && /^=[\s$A-Z\d+]+$/i.test(f))) return { from };
  return own.length > 1 || own.some(([a, b]) => b > a) ? {} : null;
}
// The numbers on a line from last back to first: [{a, b, total?}] in the line's order.
function walk(kind, of, stop, first, last) {
  const got = [];
  let open = null;
  for (let i = last; i >= first && !stop(i);) {
    const k = kind(i);
    if (k === "date") break;
    if (k === "number") {
      const t = of(i);
      if (t) { open = null; if (t.from != null) { got.push({ a: i, b: i, total: true }); i = t.from; } } else if (open) open.a = i; else got.push((open = { a: i, b: i }));
    }
    i--;
  }
  return got.reverse();
}
function above(at, see, first = 0) {
  const { S } = see, c = at.c, value = see.value, out = [];
  for (let r = at.r - 1; ;) {
    while (r >= first && empty(value(r, c))) r--;
    if (r < first) break;
    const g = regionAround(S, r, c), b = { ...g, r1: Math.max(first, g.r1), r2: Math.min(g.r2, r) }, plan = linesOf(S, b, value, true), top = Math.max(b.r1, plan.from, plan.head != null ? plan.head + 1 : 0);
    // a names row of years: whole numbers from 1900 to 2100 and nothing else, over figures that aren't
    const year = (v) => Number.isInteger(v) && v >= 1900 && v <= 2100;
    const years = (k) => k === top && k < r && year(value(k, c)) && !year(value(k + 1, c)) && ((n) => n > 1 && n === Array.from({ length: b.c2 - b.c1 + 1 }, (_, j) => value(k, b.c1 + j)).filter((v) => typeof v === "number").length)(Array.from({ length: b.c2 - b.c1 + 1 }, (_, j) => value(k, b.c1 + j)).filter(year).length);
    const bold = (k) => kindOf(see, k, c) === "text" && !!S.cells[addr(k, c)]?.s?.b;
    const got = walk((k) => kindOf(see, k, c), (k) => ofLine(see, k, c, true), (k) => bold(k) || years(k), top, r);
    if (!got.length || (out.length && !got.every((x) => x.total))) break;
    // rows of the list under its last number, still empty in this column: in the sum, for when they are filled in
    if (!out.length && !got.at(-1).total && got.at(-1).b === r && g.r2 > r) got.at(-1).b = Math.min(g.r2, at.r - 1);
    out.unshift(...got);
    if (!got.every((x) => x.total)) break;
    r = b.r1 - 1;       // only subtotals: the ones of the blocks above count too
  }
  return out.map((x) => ({ r1: x.a, r2: x.b, c1: c, c2: c }));
}
function before(at, see, first = 0) {
  let c = at.c - 1;
  while (c >= first && empty(see.value(at.r, c))) c--;
  if (c < first) return [];
  const g = regionAround(see.S, at.r, c);
  // (a text left of the numbers names the row)
  return walk((k) => kindOf(see, at.r, k), (k) => ofLine(see, at.r, k, false), (k) => kindOf(see, at.r, k) === "text", Math.max(first, g.c1), c).map((x) => ({ r1: at.r, r2: at.r, c1: x.a, c2: x.b }));
}
// (as a person would write them: B2:B9, not B2,B3:B9)
const joined = (list) => list.reduce((out, g) => { const l = out[out.length - 1]; if (l && l.c1 === g.c1 && l.c2 === g.c2 && l.r2 === g.r1 - 1) l.r2 = g.r2; else if (l && l.r1 === g.r1 && l.r2 === g.r2 && l.c2 === g.c1 - 1) l.c2 = g.c2; else out.push({ ...g }); return out; }, []);
const said = (list) => (list.length ? joined(list).map((g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : rangeText(g))).join(",") : null);

export function sumFor(at, see) {
  const beside = at.r && kindOf(see, at.r - 1, at.c) !== "number" && at.c && kindOf(see, at.r, at.c - 1) === "number";
  return beside ? said(before(at, see)) || said(above(at, see)) : said(above(at, see)) || said(before(at, see));
}

export function sumsFor(g, see) {
  const { S, value } = see, puts = [], taken = [];
  const none = (r, c) => empty(value(r, c)) && !S.cells[addr(r, c)]?.f;
  const all = (r1, r2, c1, c2, fn) => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!fn(r, c)) return false; return true; };
  const put = (r, c, refs) => { if (!refs) return; if (none(r, c)) puts.push({ r, c, f: `=SUM(${refs})` }); else taken.push(addr(r, c)); };
  if (all(g.r1, g.r2, g.c1, g.c2, none)) {
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) put(r, c, sumFor({ r, c }, see));
    return { puts, taken };
  }
  const row = g.r2 > g.r1 && all(g.r2, g.r2, g.c1, g.c2, none), col = g.c2 > g.c1 && all(g.r1, g.r2, g.c2, g.c2, none);
  const r2 = row ? g.r2 - 1 : g.r2, c2 = col ? g.c2 - 1 : g.c2;
  if (col || (g.r1 === g.r2 && g.c2 > g.c1)) for (let r = g.r1; r <= r2; r++) put(r, c2 + 1, said(before({ r, c: c2 + 1 }, see, g.c1)));
  if (row || (!col && !(g.r1 === g.r2 && g.c2 > g.c1))) for (let c = g.c1; c <= c2; c++) put(r2 + 1, c, said(above({ r: r2 + 1, c }, see, g.r1)));
  // both: the corner adds up the sums under the columns
  if (row && col) put(g.r2, g.c2, said(before({ r: g.r2, c: g.c2 }, { ...see, value: (r, c) => (r === g.r2 && puts.some((x) => x.r === r && x.c === c) ? 1 : value(r, c)) }, g.c1)));
  return { puts, taken };
}

// The press itself: ready in the cell for Enter; several cells selected: their sums at once. The rest are sheet.js's own.
export async function sum({ G, X, several, selRange, startEdit, cancelEdit, edText, isProtected, guard, apply, widen }) {
  const see = { S: G.sheet(), value: (r, c) => G.engine.value(G.sid, r, c), date: (r, c) => isDateFormat(G.engine.fmtOf(G.sid, r, c) || "") };
  if (!several() || G.readOnly) {
    const { r, c } = G.sel, refs = sumFor({ r, c }, see), go = () => {
      // (a phone: at once, as its number pad has no Return)
      if (refs && touchOnly()) { cancelEdit(); if (apply([{ op: "cells.set", at: addr(r, c), values: [[`=SUM(${refs})`]] }])) { widen(G.sheet(), r, c); X.undoToast(`Added up ${refs}`); } return; }
      startEdit({ text: `=SUM(${refs || ""})`, origin: "type" }); if (G.editing && !refs) edText.setSelectionRange(5, 5);
    };
    if (G.readOnly || !isProtected(r, c)) go(); else if (await guard([{ r1: r, c1: c, r2: r, c2: c }])) go();
    return;
  }
  const { puts, taken } = sumsFor(X.clip(selRange()), see);
  if (!puts.length) { toast(taken.length ? `${taken[0]} holds something already, so nothing was added up there` : "Select numbers to add them up", { error: true }); return; }
  if (!(await guard(puts.map(({ r, c }) => ({ r1: r, c1: c, r2: r, c2: c }))))) return;
  if (!apply(puts.map(({ r, c, f }) => ({ op: "cells.set", at: addr(r, c), values: [[f]] })))) return;
  for (const { r, c } of puts) widen(G.sheet(), r, c);
  if (taken.length) toast(`${taken.slice(0, 3).join(", ")}${taken.length > 3 ? ` and ${taken.length - 3} more` : ""} ${taken.length > 1 ? "hold" : "holds"} something already and stayed`);
}
