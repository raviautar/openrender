// OpenRender: what a chart made from a pivot table, or from what another formula fills (SORT, UNIQUE), is of. It comes with
// the sheet's menus (sheet-menus.js), as does the list a chart is of when an empty cell is picked; a chart's own cells are read in sheet-chart.js.

import { rangeText, parseAddr, inRange } from "./sheet-formula.js";
import { fillUnder } from "./sheet-chart.js";
import { tableFrom } from "./sheet-table.js";

// What a new chart is of when the cell picked is in such a table, or all of it is picked: its rows without the total under
// them, and of a pivot table with a column per month those, not the sums over all of them. null: as picked.
export function fillPicked(engine, sid, g) {
  const one = g.r1 === g.r2 && g.c1 === g.c2, o = one && (engine.spillAt(sid, g.r1, g.c1) || [[1, 0], [0, 1]].map(([y, x]) => engine.spillAt(sid, g.r1 + y, g.c1 + x)).find((x) => x && x.r === g.r1 && x.c === g.c1));
  const a = one ? o?.area && { r1: o.r, c1: o.c, ...o.area } : g, f = a && fillUnder(engine, sid, [{ sheet: null, g: a }]);
  if (!f || (!one && g.r2 <= f.row)) return null;
  const rows = { r1: f.r1, r2: f.row };
  return one && f.wide === f.c1 + 2 ? `${rangeText({ ...rows, c1: f.c1, c2: f.c1 })},${rangeText({ ...rows, c1: f.wide, c2: f.c2 })}` : rangeText({ ...rows, c1: a.c1, c2: a.c2 });
}

// The one list on a tab, for a chart asked for on an empty cell away from it: {r1, c1, r2, c2}, or null when there are
// two, or none with numbers under each other. A title or a note, one row high, is no list.
export function onlyList(engine, sid, sheet) {
  const seen = [], lists = [];
  for (const [a, c] of Object.entries(sheet.cells)) {
    if (!c || (c.f == null && (c.v == null || c.v === ""))) continue;
    const p = parseAddr(a);
    if (seen.some((g) => inRange(g, p.r, p.c))) continue;
    const g = tableFrom(engine, sid, sheet, p.r, p.c) || { r1: p.r, c1: p.c, r2: p.r, c2: p.c };
    if (seen.push(g) > 200) return null;
    let numbers = 0;
    for (let k = g.c1; k <= g.c2 && numbers < 2; k++) { numbers = 0; for (let r = g.r1; r <= g.r2 && numbers < 2; r++) if (typeof engine.value(sid, r, k) === "number") numbers++; }
    if (numbers > 1 && lists.push(g) > 1) return null;
  }
  return lists[0] || null;
}
