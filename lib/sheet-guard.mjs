// OpenRender: cells the person protected. On their page a change to one asks first; an agent's is refused here, before
// anything is written, unless it says over: true (the person asked for it). Undoing an agent's change and bringing a
// version back aren't asked about.
//
// guardOps(model, ops)      throws a 403 that names the cells, when these ops would change a protected one or take
//                           protection off. Protection the ops themselves put on doesn't count.
// protectionOn(model, sid)  what get_sheet says: {sheet?: true, ranges: ["A1:B3"], others: [names of other tabs with any]}, or null
//
// The ops are tried on a copy, one at a time: that says which cells each one writes, also one that comes to its cells by
// itself (a sort, a paste of any size), and where the protected ones are after rows moved.

import { StoreError } from "./store.mjs";
import { applySheetOps } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { parseAddr, parseRange, rangeText, blocksOf } from "../viewer/sheet-formula.js";

const meet = (a, b) => { const g = { r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1), r2: Math.min(a.r2, b.r2), c2: Math.min(a.c2, b.c2) }; return g.r1 <= g.r2 && g.c1 <= g.c2 ? g : null; };
const ALL = parseRange("A:XFD");

// A tab's protected cells: {whole, ranges: [rect]}, the single ones as blocks; null when it has none.
export function lockedOn(entry, S) {
  const cells = blocksOf(Object.keys(S.cells).filter((a) => S.cells[a].protected));
  const ranges = [...(S.protectedRanges || []), ...cells].map(parseRange).filter(Boolean);
  return entry.protected || ranges.length ? { whole: !!entry.protected, ranges } : null;
}

export function protectionOn(model, sid) {
  const of = (s) => lockedOn(s, model.sheets[s.id]), here = of(model.book.sheets.find((s) => s.id === sid));
  const others = model.book.sheets.filter((s) => s.id !== sid && of(s)).map((s) => s.name);
  return here || others.length ? { ...(here?.whole ? { sheet: true } : {}), ranges: (here?.ranges || []).map(rangeText), others } : null;
}

export function guardOps(model, ops, opts = {}) {
  if (!Array.isArray(ops) || !model.book.sheets.some((s) => lockedOn(s, model.sheets[s.id]))) return;
  // A cell is replaced when it changes, never edited, so the copy can share them.
  const copy = { book: structuredClone(model.book), sheets: {} };
  for (const [sid, { cells, ...rest }] of Object.entries(model.sheets)) copy.sheets[sid] = { ...structuredClone(rest), cells: { ...cells } };
  // The values a sort or a paste goes by, worked out only for an op that asks.
  let e = null;
  const engine = new Proxy({}, { get: (_, k) => (k === "rebuild" || k === "touch" ? () => { e = null; } : (e ||= createEngine(copy))[k]) });
  const before = new Map(Object.entries(model.sheets).map(([sid, S]) => [sid, S.cells]));      // the cells each tab had
  const hit = new Map(), off = new Map();      // the tab's name -> rects, or "all of it"
  const add = (to, name, g) => { if (!to.has(name)) to.set(name, []); to.get(name).push(g); };

  for (const op of ops) {
    if ((op?.op === "protect.range" || op?.op === "sheet.protect") && op.on !== false) continue;
    const was = copy.book.sheets.map((s) => ({ id: s.id, name: s.name, lock: lockedOn(s, copy.sheets[s.id]), ranges: copy.sheets[s.id].protectedRanges || [] })).filter((s) => s.lock);
    let out;
    e = null;
    try { out = applySheetOps(copy, [op], { ...opts, engine, undo: false }); } catch { return; }       // refused for a reason of its own, which it then says itself
    const { changed, results } = out;
    const put = op.op === "cells.copy" && op.cut ? [[results[0]?.sheet, parseRange(results[0]?.range)], [copy.book.sheets.find((s) => [s.id, s.name].includes(op.fromSheet ?? op.sheet))?.id ?? copy.book.sheets[0].id, parseRange(op.from)]] : null;
    for (const { id, name, lock, ranges } of was) {
      const entry = copy.book.sheets.find((s) => s.id === id), S = copy.sheets[id], within = (g) => (lock.whole ? [g] : lock.ranges.map((x) => meet(x, g)).filter(Boolean));
      if (!entry) { add(hit, name, "the whole tab"); continue; }
      const shifts = changed.shifts.filter((s) => s.sheet === id), sorts = changed.sorts.filter((s) => s.sheet === id);
      for (const s of shifts) if (s.count < 0) for (const g of within(s.axis === "rows" ? { ...ALL, r1: s.at, r2: s.at - s.count - 1 } : { ...ALL, c1: s.at, c2: s.at - s.count - 1 })) add(hit, name, g);
      for (const s of sorts) for (const g of within({ r1: s.at, r2: s.at + s.count - 1, c1: s.c1, c2: s.c2 })) add(hit, name, g);
      // Formulas that follow what moved still read the same cells: no change to them.
      const follows = changed.shifts.length || changed.renames.length || changed.structure.size;
      if (!follows && !sorts.length) for (const a of changed.cells.get(id) || []) {
        const p = parseAddr(a), g = { r1: p.r, c1: p.c, r2: p.r, c2: p.c }, old = before.get(id)?.[a], now = S.cells[a];
        if (!within(g).length || JSON.stringify(old ?? null) === JSON.stringify(now ?? null)) continue;
        if (put && old?.f && now?.f && !put.some(([sid, x]) => sid === id && x && meet(x, g))) continue;
        add(hit, name, a);
      }
      if (lock.whole && !entry.protected) add(off, name, "the whole tab");
      if (op.op === "protect.range") for (const g of within(parseRange(op.range) || ALL)) add(off, name, g);
      else if (!follows) for (const t of ranges) if (!S.protectedRanges.includes(t)) add(off, name, parseRange(t));
    }
    for (const sid of changed.structure.size || changed.sorts.length ? Object.keys(copy.sheets) : []) before.set(sid, { ...copy.sheets[sid].cells });
  }
  if (!hit.size && !off.size) return;
  const said = (map) => [...map].map(([name, l]) => {
    const rects = [...blocksOf(l.filter((x) => typeof x === "string" && parseAddr(x))), ...new Set(l.filter((x) => typeof x === "object").map(rangeText))];
    return `${l.includes("the whole tab") ? "the whole tab " : ""}“${name}”${rects.length && !l.includes("the whole tab") ? ` ${rects.slice(0, 8).join(", ")}${rects.length > 8 ? ` and ${rects.length - 8} more` : ""}` : ""}`;
  }).join("; ");
  throw new StoreError(403, `nothing was written: ${[hit.size ? `this changes protected cells: ${said(hit)}` : null, off.size ? `this takes the protection off ${said(off)}` : null].filter(Boolean).join(", and ")}. Leave them as they are, or ask the user; over: true goes ahead, only when they asked for it`);
}
