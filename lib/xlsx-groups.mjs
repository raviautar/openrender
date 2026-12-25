// Groups of rows and columns as an Excel file has them: a level for each line, and which are closed.
import { axisOf } from "../viewer/sheet-ops.js";
import { parseRange, colName } from "../viewer/sheet-formula.js";

// How many groups each row or column (0-based) is in: Map(index -> level).
export function groupLevels(sheet, axis) {
  const out = new Map();
  for (const g of sheet?.groups || []) {
    if (axisOf(g.range) !== axis) continue;
    const x = parseRange(g.range);
    for (let i = axis === "rows" ? x.r1 : x.c1; i <= (axis === "rows" ? x.r2 : x.c2); i++) out.set(i, (out.get(i) || 0) + 1);
  }
  return out;
}
// The groups that say the same: lines is Map(index -> {level, hidden, mark: a closed group is beside it}), before: whether
// the mark is on the line before a group, else the one behind it. Gives [{id, range, closed?}], the outer ones first.
export function groupsFrom(lines, axis, before) {
  // whether the group from a on ends at p with another right behind it: that one is closed (p has its mark and is no
  // less deep), or this one is and the line behind shows
  const ends = (a, p, d) => { const x = lines.get(p), y = lines.get(p + 1); return y.level === d && x.mark && y.hidden || lines.get(a).level === d && lines.get(a - 1)?.mark && x.hidden && !y.hidden; };
  const at = [...lines.keys()].filter((i) => lines.get(i).level > 0).sort((a, b) => a - b), out = [], shut = [];
  for (let d = 1; d <= 7; d++) for (let i = 0; i < at.length; i++) {
    if (lines.get(at[i]).level < d) continue;
    let j = i;
    while (j + 1 < at.length && at[j + 1] === at[j] + 1 && lines.get(at[j + 1]).level >= d && !(before && ends(at[i], at[j], d))) j++;
    const a = at[i], b = at[j], hidden = at.slice(i, j + 1).every((x) => lines.get(x).hidden);
    const closed = hidden && (!!lines.get(before ? a - 1 : b + 1)?.mark || !shut.some((x) => a >= x[0] && b <= x[1]));
    if (closed) shut.push([a, b]);
    out.push({ id: `${axis[0]}${out.length + 1}`, range: axis === "rows" ? `${a + 1}:${b + 1}` : `${colName(a)}:${colName(b)}`, ...(closed ? { closed: true } : {}), ...(before ? {} : { after: true }) });
    i = j;
  }
  return out;
}
