// OpenRender sheets: which rows of a block add up the others (Total, Subtotal North, Average, a SUM of the rows above), so
// that a pivot, a chart, a filter, a table and a sum that grows don't count them as data. A word alone doesn't make one:
// Max is a colleague, Average a rating, Total a petrol station, and "Lump sum fee" a cost. The row's number says it: it is
// the sum (or the average, the highest...) of the rows above it. No DOM, no Node, no imports but the formulas'.
//
//   totalRow(S, r, c1, c2, {value, typing}) -> true for such a row, looking at its cells in the columns c1 to c2
//     value(r, c)   what a cell gives; without it a formula's result isn't known, and then the word decides
//     typing        the row is being written: a word for a total with no number yet is one, until its number says otherwise
//   blockLeft(S, g)   the first column of the block a range stands in: the word for a total may stand left of the range
import { addr, rewriteRefs, refRange } from "./sheet-formula.js";
import { isDateFormat } from "./sheet-format.js";
import { TOTAL } from "./sheet-op-parts.js";

const SUB = "(?:(?:grand|sub|eind|end|gesamt|zwischen)[ -]?)?";
// a total and nothing else in the cell
const ALONE = new RegExp(`^\\s*${SUB}(?:totals?|totaal|totalen|totale|summen?|gesamt|insgesamt)\\s*:?\\s*$`, "iu");
// another summary, alone in the cell too: how its number comes of the rows above
const STATS = [["sum", /^\s*(?:sum|som)\s*:?\s*$/iu], ["mean", /^\s*(?:average|avg|mean|gemiddelde?|durchschnitt|mittelwert|moyenne)\s*:?\s*$/iu], ["median", /^\s*(?:median|mediaan|médiane)\s*:?\s*$/iu],
  ["min", /^\s*min(?:imum)?\s*:?\s*$/iu], ["max", /^\s*max(?:imum)?\s*:?\s*$/iu], ["count", /^\s*(?:count|aantal|anzahl)\s*:?\s*$/iu], ["overall", /^\s*overall\s*:?\s*$/iu]];
const FIRST = new RegExp(`^\\s*${SUB}(?:totals?|totaal|totalen|totale|summen?|gesamt)(?![\\p{L}])`, "iu");
// named, and no name of a shop: "Subtotal North", "Grand total EU", "Total 2026"
const FIRM = /^\s*(?:(?:grand|sub|eind|end|gesamt|zwischen)[ -]?(?:total|totaal|summe)|(?:totals?|totaal|summe|gesamt)\s+(?:19|20)\d\d\b)/iu;
const wordOf = (t) => (ALONE.test(t) ? "total" : STATS.find(([, re]) => re.test(t))?.[0] ?? (TOTAL.test(t) ? "named" : null));

const FAR = 100000;
export function totalRow(S, r, c1, c2, { value = null, typing = false } = {}) {
  c2 = Math.min(c2, c1 + 200);
  const cell = (y, x) => S.cells[addr(y, x)], filled = (x) => !!x && (x.f != null || (x.v != null && x.v !== ""));
  // undefined: a formula whose result isn't known here
  const val = (y, x) => { const k = cell(y, x); return !k ? null : k.f != null ? (value ? value(y, x) : undefined) : k.v; };
  const day = (y, x) => { const k = cell(y, x); return !!k?.fmt && isDateFormat(k.fmt); };
  let how = null, at = -1;
  const nums = [];
  for (let c = c1; c <= c2; c++) {
    const k = cell(r, c);
    if (!filled(k)) continue;
    if (k.f != null && adds(k.f, r, c, cell)) return true;
    const v = val(r, c);
    if (typeof v === "string" && !how) { const w = wordOf(v); if (w) { how = w; at = c; } }
    else if ((typeof v === "number" || v === undefined) && !day(r, c)) nums.push([c, v]);
  }
  if (!how) return false;
  // the row has what the rows above it have beside their numbers: a day, a category
  let near = r - 1;
  while (near > 0 && near > r - 4 && !filled(cell(near, at))) near--;
  let others = 0, full = true;
  if (near >= 0) for (let c = c1; c <= c2; c++) if (c !== at && filled(cell(near, c)) && (typeof val(near, c) === "string" || day(near, c))) { others++; if (!filled(cell(r, c))) full = false; }
  full = full && others > 0;
  if (!nums.length) return typing ? how !== "named" : how === "total" ? !full : how === "named" && !full && FIRST.test(val(r, at));

  const said = nums.map(([c, v]) => (v === undefined ? null : ofAbove(c, v)));
  const yes = said.filter((x) => x === true).length, no = said.filter((x) => x === false).length;
  // nothing above to go by: the word decides, but not a word that is a name or a mark as well
  if (!yes && !no) return how === "total" || how === "mean" || how === "median" || how === "overall" || ((how === "named" || how === "sum" || how === "count") && !full);
  if (how === "min" || how === "max") return yes > 0 && !no && !full && beside();
  if (full ? yes * 2 > nums.length : yes > 0) return true;
  // a total typed at the bottom that isn't the sum (a row left out, an amount kept as text) is one all the same when it is
  // more than any row; so is "Total 2026"
  return !full && (how === "total" || (how === "named" && FIRM.test(val(r, at)))) && ends() && nums.some(([c, v]) => typeof v === "number" && over(c, v));

  function ofAbove(c, v) {
    let n = 0, all = 0, own = 0, lo = Infinity, hi = -Infinity, known = true, k = 0;
    const list = how === "median" ? [] : null;
    const near = (x) => Math.abs(v - x) <= Math.max(0.0101, Math.abs(x) * 0.005), few = (how === "total" || how === "named" ? 1 : 2);
    const fits = () => {
      if (n < few) return false;
      if (how === "mean") return near(own / n);
      if (how === "min") return v === lo;
      if (how === "max") return v === hi;
      if (how === "count") return v === n;
      if (how === "median") { const l = list.slice().sort((a, b) => a - b), m = l.length >> 1; return near(l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2); }
      return (how === "named" && n < 2 ? false : near(own) || near(all)) || (how === "overall" && near(own / n));
    };
    for (let y = r - 1; y >= 0 && k < FAR; y--, k++) {
      const x = val(y, c);
      if (x === undefined) { known = false; continue; }
      if (typeof x !== "number" || day(y, c)) { if (n && known && fits()) return true; continue; }      // the names over it, an empty row, a word
      const w = val(y, at), sum = typeof w === "string" && wordOf(w);
      if (sum && n && known && fits()) return true;
      all += x;
      if (sum) continue;
      own += x; n++; lo = Math.min(lo, x); hi = Math.max(hi, x); list?.push(x);
      if (n > 50 && how !== "median" && how !== "count" && Math.abs(own) > 20 * Math.abs(v) + 1 && Math.abs(all) > 20 * Math.abs(v) + 1 && how !== "mean" && how !== "min" && how !== "max") return known ? false : null;
    }
    if (n && known && fits()) return true;
    return !n || !known ? null : false;
  }
  // the last row of its block, or one summary under another
  function ends() { for (let c = c1; c <= c2; c++) if (filled(cell(r + 1, c))) { const w = val(r + 1, at); return typeof w === "string" && !!wordOf(w); } return true; }
  function beside() { return [r - 1, r + 1].some((y) => { const w = y >= 0 ? val(y, at) : null; return typeof w === "string" && !!wordOf(w); }) || (r > 0 && Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i).every((c) => !filled(cell(r - 1, c)))); }
  function over(c, v) { let hi = 0; for (let y = r - 1, k = 0; y >= 0 && k < 5000; y--, k++) { const x = val(y, c); if (typeof x === "number" && !day(y, c)) hi = Math.max(hi, Math.abs(x)); } return Math.abs(v) >= hi; }
}

// A formula that adds up (or averages, counts...) two or more of the rows above it in its own column, and reads nothing of
// its own row. Not one that goes along with the rows: the average of the three months before each month, or the next
// number of an invoice (=MAX(A$2:A9)+1).
const NEXT = /\b(?:MAX|COUNTA?)\s*\([^()]*\)\s*\+\s*1\s*$/i;
function adds(f, r, c, cell) {
  const over = (text, at) => {
    const list = []; let own = false;
    try { rewriteRefs(text, (t) => { const g = t.sheet == null ? refRange(t) : null; if (g) { if (g.r1 <= at && g.r2 >= at) own = true; else if (g.r2 < at && g.r2 > g.r1) list.push(g); } return undefined; }); } catch { return []; }
    return own ? [] : list;
  };
  const up = over(f, r);
  if (!up.length || NEXT.test(f)) return false;
  const along = (g) => [-1, 1].some((d) => { const x = r + d < 0 ? null : cell(r + d, c)?.f; return x && over(x, r + d).some((h) => h.c1 === g.c1 && h.c2 === g.c2 && h.r2 === g.r2 + d && (h.r1 === g.r1 || h.r1 === g.r1 + d)); });
  const rest = up.filter((g) => !along(g));
  return rest.some((g) => g.c1 <= c && g.c2 >= c) || (rest.length > 0 && !numberBeside(r, c, cell));
}
// a number typed in the row, left or right of the formula: the row has something of its own
function numberBeside(r, c, cell) { for (let x = Math.max(0, c - 12); x <= c + 12; x++) { const k = x === c ? null : cell(r, x); if (k && k.f == null && typeof k.v === "number") return true; } return false; }

export function blockLeft(S, g) {
  let c = g.c1;
  const any = (x) => { for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 200); r++) { const k = S.cells[addr(r, x)]; if (k && (k.f != null || (k.v != null && k.v !== ""))) return true; } return false; };
  while (c > 0 && c > g.c1 - 30 && any(c - 1)) c--;
  return c;
}
