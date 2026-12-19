// OpenRender sheets: the cells a chart plots. Shared by the page and the server (no DOM, no Node).
//
// A chart's range is one block ("A1:C9") or several with commas between them, side by side ("A1:A9,C1:C9" leaves
// column B out); when every column comes back further down, the columns carry on there ("A1:B4,A7:B9"). A block on
// another sheet names it as a formula does ("Data!A1:C9", "'Q1 plan'!A1:B5"); one without a name is on the chart's own
// sheet. "#REF!" is a chart whose cells are all deleted: it stays on the sheet and says so.
//
//   chartParts(text) -> [{sheet: name | null, g: {r1, c1, r2, c2}}] | null   null for "#REF!" and for what is no range
//   partsText(parts) -> the range as text
//   shiftChart, renameInChart, dropFromChart, moveInChart -> the chart after rows, columns, sheets or cells moved: the
//   same object when nothing it plots did

import { parseRange, rangeText, sheetRef, shiftIndex } from "./sheet-formula.js";

export const GONE = "#REF!";
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

export function chartParts(text) {
  const out = [];
  for (const piece of String(text ?? "").match(/(?:'(?:[^']|'')*'|[^,'])+/g) || []) {
    const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(piece.trim());
    const g = parseRange(m ? m[3] : piece);
    if (!g) return null;
    out.push({ sheet: m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2].trim()) : null, g });
  }
  return out.length ? out : null;
}
export const partsText = (parts) => (parts.length ? parts.map((p) => (p.sheet != null ? `${sheetRef(p.sheet)}!` : "") + rangeText(p.g)).join(",") : GONE);

// fn(part) -> the part as it is now, or null when its cells are gone.
function mapParts(ch, fn) {
  const parts = chartParts(ch.range);
  if (!parts) return ch;
  const next = parts.map(fn);
  return next.every((p, i) => p === parts[i]) ? ch : { ...ch, range: partsText(next.filter(Boolean)) };
}

// Rows or columns inserted (count > 0) or deleted at index at. mine(sheet name | null): the part is on the sheet that
// changed; shift(range text) -> its new text, or null when all of it is deleted.
// to: they were moved there (viewer/sheet-formula.js), not put in.
export function shiftChart(ch, mine, axis, at, count, shift, to = null) {
  const out = mapParts(ch, (p) => {
    if (!mine(p.sheet)) return p;
    const was = rangeText(p.g), now = shift(was);
    return now === was ? p : now ? { ...p, g: parseRange(now) } : null;
  });
  // the row of names or the column of labels deleted: what is first now is data
  const first = chartParts(ch.range)?.[0];
  if (out !== ch && count < 0 && first && mine(first.sheet)) {
    const i = axis === "rows" ? first.g.r1 : first.g.c1;
    if (i >= at && i < at - count) delete out[(axis === "rows") !== !!ch.byRows ? "head" : "labels"];
  }
  if (out !== ch && to != null && first && mine(first.sheet)) {
    const i = axis === "rows" ? first.g.r1 : first.g.c1, now = chartParts(out.range)?.[0]?.g;
    if (now && i >= at && i < at + count && now[axis === "rows" ? "r1" : "c1"] !== shiftIndex(i, at, count, to)) delete out[(axis === "rows") !== !!ch.byRows ? "head" : "labels"];
  }
  return out;
}
export const renameInChart = (ch, from, to) => mapParts(ch, (p) => (p.sheet != null && same(p.sheet, from) ? { ...p, sheet: to } : p));
export const dropFromChart = (ch, name) => mapParts(ch, (p) => (p.sheet != null && same(p.sheet, name) ? null : p));
// Cells cut from f on one sheet and pasted dr rows down and dc columns right on another: a block wholly among them goes
// along. own: the chart's sheet; from, to: the sheets' names.
export const moveInChart = (ch, own, from, f, to, dr, dc) => mapParts(ch, (p) => (same(p.sheet ?? own, from) && p.g.r1 >= f.r1 && p.g.r2 <= f.r2 && p.g.c1 >= f.c1 && p.g.c2 <= f.c2
  ? { sheet: same(to, own) ? null : to, g: { r1: p.g.r1 + dr, r2: p.g.r2 + dr, c1: p.g.c1 + dc, c2: p.g.c2 + dc } } : p));
