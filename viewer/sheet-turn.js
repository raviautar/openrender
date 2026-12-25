import { rewriteRefs, refTokenText, sheetRef, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";

// A formula copied from the cell `from` to the cell `to` with its block turned, rows to columns (Paste special, Transposed),
// as Excel does it: a cell two to the left of the formula is two above it now, A:A is a row, $A$1 stays. A reference
// fixed one way only ($A1), or a range with one end fixed ($B$2:B5), would read other cells either way it was turned: it
// goes on reading the ones it read.
export function turnFormula(text, from, to) {
  return rewriteRefs(text, (t) => {
    if (t.parts.some((p) => p.ar || p.ac)) return undefined;
    const parts = t.parts.map((p) => ({ ac: false, ar: false, r: p.c == null ? null : to.r + p.c - from.c, c: p.r == null ? null : to.c + p.r - from.r }));
    if (parts.some((p) => (p.r != null && (p.r < 0 || p.r >= MAX_ROWS)) || (p.c != null && (p.c < 0 || p.c >= MAX_COLS)))) return (t.sheet != null ? sheetRef(t.sheet) + "!" : "") + "#REF!";
    return refTokenText({ ...t, parts });
  });
}
