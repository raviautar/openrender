// OpenRender sheets, on the page, in an older version: Put these cells back. The selected cells as they are in it are put
// in today's sheet (values, formulas, formats), and nothing else, in one step that one Undo takes back. Rows whose name
// is another now (rows put in or taken out since) are said first: the cells go to the same places.
import { confirmDialog, toast } from "./ui.js";
import { addr, colName } from "./sheet-formula.js";

export async function putBack(X) {
  const { G } = X;
  if (!G.viewing) return;
  const v = G.viewing.v, sid = G.sid, old = G.model.sheets[sid], live = G.viewing.liveModel.sheets[sid];
  if (!live) { toast("This tab isn't in the sheet any more. Restore the whole version to get it back.", { error: true }); return; }
  const cells = {}, rows = new Set(), cols = new Set();
  let n = 0;
  // rows a filter hides stay as they are now, as Delete leaves them; how many is said
  const hidden = new Set();
  for (const x of G.sel.ranges.map(X.clip)) { const shown = new Set(X.shownRuns(x).flatMap((g) => Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => g.r1 + i))); for (let r = x.r1; r <= x.r2; r++) if (!shown.has(r)) hidden.add(r); }
  for (const g of G.sel.ranges.flatMap((x) => X.shownRuns(X.clip(x)))) {
    if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 50000) { toast("That's too many cells to put back at once. Select fewer, or restore the whole version.", { error: true }); return; }
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      const a = addr(r, c), was = old.cells[a] || null;
      rows.add(r); cols.add(c);
      if (JSON.stringify(was) !== JSON.stringify(live.cells[a] || null)) { cells[a] = was; n++; }
    }
  }
  const when = new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const left = hidden.size ? ` ${hidden.size === 1 ? "1 row" : `${hidden.size} rows`} a filter hides ${hidden.size === 1 ? "was" : "were"} left as ${hidden.size === 1 ? "it is" : "they are"}.` : "";
  if (!n) { toast(`These cells are the same now as in the version of ${when}.${left}`); return; }
  // the row's name: its first cell of words outside the selection, there and now
  const name = (S, r) => { for (let c = 0; c < 200; c++) { if (cols.has(c)) continue; const x = S.cells[addr(r, c)]; if (x && !x.f && typeof x.v === "string" && x.v.trim()) return { c, v: x.v }; } return null; };
  const moved = [...rows].sort((a, b) => a - b).filter((r) => { const was = name(old, r); return was && live.cells[addr(r, was.c)]?.v !== was.v; });
  if (moved.length) {
    const r = moved[0], was = name(old, r), now = live.cells[addr(r, was.c)]?.v;
    const ok = await confirmDialog({ title: "Put these cells back?", body: `Row ${r + 1} was “${was.v}” in this version and is ${now != null && now !== "" ? `“${now}”` : "empty"} now${moved.length > 1 ? `, and ${moved.length - 1} more ${moved.length > 2 ? "rows are" : "row is"} another one too` : ""}: rows may have been put in or taken out since. The cells go back to the same places, ${colName(Math.min(...cols))}${r + 1} and on.`, confirm: "Put them back" });
    if (!ok || !G.viewing) return;
  }
  X.closeVersion();
  X.setSel(Math.min(...rows), Math.min(...cols));
  if (X.apply([{ op: "cells.put", sheet: sid, cells }])) X.undoToast(`Put back ${n === 1 ? "1 cell" : `${n} cells`} as ${n === 1 ? "it was" : "they were"} on ${when}.${left}`);
}
