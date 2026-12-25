import { applySheetOps, fillOver, sourceGrew } from "./sheet-ops.js";
import { addr, parseRange } from "./sheet-formula.js";
import "./sheet-read.js";

// What a reading of a source would do to the sheet, before it is put in: {kind, room?, rows, had, columns?}. kind: "same"
// (nothing would change: nothing is written), "fewer" (fewer rows than it has), "columns" (other columns, or another
// number of them), "inside" (rows or columns were put in inside its range since) or "new". room: rows to put in under its
// range first, as what stands right under it (a Total, a note) is in the way of the new rows.
export function fillPlan(model, sid, id, values, { raw = false } = {}) {
  const S = model.sheets[sid], x = (S?.sources || []).find((y) => y.id === id);
  if (!x) return { kind: "gone" };
  const g = parseRange(x.range), had = g.r2 - g.r1, rows = values.length - 1, W = values.reduce((n, r) => Math.max(n, r.length), 1);
  const head = Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => S.cells[addr(g.r1, g.c1 + i)]?.v ?? "").map((v) => String(v).trim().toLowerCase());
  if (W !== g.c2 - g.c1 + 1 || values[0].some((v, i) => String(v ?? "").trim().toLowerCase() !== head[i])) return { kind: "columns", rows, had, columns: values[0].map((v) => String(v ?? "")) };
  if (sourceGrew(x)) return { kind: "inside", rows, had };
  if (rows < had) return { kind: "fewer", rows, had };
  const { hit } = fillOver(S, values, g), room = hit.length ? rows - had : 0;
  if (rows === had) {
    // the same shape: tried on a copy of the tab, and the same when not a cell would change
    const trial = { book: model.book, sheets: { ...model.sheets, [sid]: structuredClone(S) } };
    try { const out = applySheetOps(trial, [{ op: "source.fill", sheet: sid, source: id, values, ...(raw ? { raw: true } : {}), ...(x.at ? { time: x.at } : {}) }], { undo: false }); if (!out.changed.cells.get(sid)?.size) return { kind: "same", rows, had }; } catch {}
  }
  return { kind: "new", rows, had, ...(room > 0 ? { room } : {}) };
}
