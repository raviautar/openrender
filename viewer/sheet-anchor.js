import { shiftIndex } from "./sheet-ops.js";
import { addr, parseAddr } from "./sheet-formula.js";

// Where a comment on a cell is once the sheet's rows or columns moved or were sorted (changed.moves): the anchor
// {sheet, cell}, the same object when it stays. One whose row or column was taken out is gone: {rows?: {by, off}, cols?},
// off lines into what the shift with the id `by` took out; the undo of that shift has its id and brings it back.
export function followAnchor(anchor, moves) {
  let out = anchor;
  for (const s of moves) {
    if (s.sheet !== out.sheet) continue;
    const p = parseAddr(out.cell);
    if (!p) return out;
    if (s.order) {
      const from = p.r - s.at, to = s.order.indexOf(from);
      if (!out.gone && to >= 0 && p.c >= s.c1 && p.c <= s.c2 && to !== from) out = { ...out, cell: addr(s.at + to, p.c) };
      continue;
    }
    if (!s.axis) continue;       // a tab copied or put back
    const was = out.gone?.[s.axis], { gone, ...rest } = out, { [s.axis]: mine, ...other } = gone || {};
    const put = (i, g) => { out = { ...rest, cell: s.axis === "rows" ? addr(i, p.c) : addr(p.r, i), ...(Object.keys(g).length ? { gone: g } : {}) }; };
    const i = s.axis === "rows" ? p.r : p.c, to = shiftIndex(i, s.at, s.count, s.to);
    if (was) { if (s.count > 0 && s.to == null && s.id && s.id === was.by && was.off < s.count) put(s.at + was.off, other); } else if (to == null) put(i, { ...other, [s.axis]: { by: s.id, off: i - s.at } });
    else if (to !== i) put(to, other);
  }
  return out;
}
