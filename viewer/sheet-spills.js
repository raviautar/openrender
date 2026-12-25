// OpenRender: the cells formulas fill beyond their own: a pivot table, a list of SORT's or FILTER's. A sheet keeps the
// formula alone, so whoever goes through its cells (Find, a page to print) asks here for the rest.
//
//   spilled(engine, sid, S) -> [{r, c, r2, c2}]   each such formula's block, from its own cell

import { parseAddr } from "./sheet-formula.js";

export function spilled(engine, sid, S) {
  const out = [];
  for (const a of Object.keys(S.cells || {})) {
    if (!S.cells[a]?.f) continue;
    const p = parseAddr(a), f = p && (engine.spillAt(sid, p.r, p.c + 1) || engine.spillAt(sid, p.r + 1, p.c));
    if (f?.area && f.r === p.r && f.c === p.c) out.push({ ...p, r2: f.area.r2, c2: f.area.c2 });
  }
  return out;
}
