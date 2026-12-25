import { pivotSource, pivotNames, pivotFields } from "./sheet-ops.js";
import { readPivot } from "./sheet-pivot.js";
import { parseAddr, rangeText, sheetRef } from "./sheet-formula.js";

// The pivot tables on a sheet, for an agent and the panel: [{at, range, from, rows, cols, values, filters, formula, spec, error?}]
export function pivotsOn(model, engine, sid) {
  const out = [];
  const s = model.book.sheets.find((x) => x.id === sid);
  for (const [a, cell] of Object.entries(model.sheets[sid]?.cells || {})) {
    const spec = readPivot(cell.f);
    if (!spec) continue;
    const p = parseAddr(a);
    let src;
    try { src = pivotSource(model, spec, s); } catch { continue; }
    const names = pivotNames(model, { values: () => engine.value }, src.s.id, src.g);
    const area = engine.spillArea?.(sid, p.r, p.c);
    const v = engine.value(sid, p.r, p.c);
    out.push({ at: a, range: area ? rangeText(area) : a, from: `${sheetRef(src.s.name)}!${rangeText(src.g)}`, ...pivotFields(spec, names, src.g), formula: cell.f, spec, source: src, names, ...(v?.error ? { error: v.error } : {}) });
  }
  return out;
}
