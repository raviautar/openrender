// An older version of a sheet beside another: what differs, marked and said. For viewer/sheet.js, which shows the version.
import { addr } from "./sheet-formula.js";
import { compareBooks, marksFor, cellText } from "./sheet-compare.js";
import { setChanges, legend } from "./versions.js";
import { esc, say, toast } from "./ui.js";

// The version shown marked against the one before it (against ""), now, or another: changed cells, rows and columns
// put in or taken out (sheet-compare.js), said in the bar; a cell's old and new words on hover.
export async function compareWith({ G, bar, grid, read, verLabel, renderTabs }, against) {
  const V = G.viewing;
  if (!V) return;
  V.against = against;
  const i = V.list.findIndex((x) => x.id === V.v.id);
  const o = against === "now" ? V.list.find((x) => x.current) : against ? V.list.find((x) => x.id === against) : V.list[i + 1];
  let other = null;
  try {
    if (o?.current) other = V.liveModel;
    else if (o) other = V.cache.get(o.id) || V.cache.set(o.id, await read(o.id)).get(o.id);
  } catch (e) { toast(e.message, { error: true }); }
  if (G.viewing !== V || V.against !== against) return;
  if (!other) { G.versionMarks = null; V.cmp = null; setChanges(bar, o ? "" : `<p class="vb-said">The first version</p>`); grid.draw(); renderTabs(); return; }
  const vNewer = V.list.indexOf(o) > i;
  const t0 = performance.now();
  const c = compareBooks(vNewer ? other : V.data, vNewer ? V.data : other);
  V.cmp = { older: verLabel(vNewer ? o : V.v), newer: verLabel(vNewer ? V.v : o), side: vNewer ? "newer" : "older", other: verLabel(o), tabs: new Map(c.tabs.map((t) => [t.sid, t])) };
  G.versionMarks = new Map(c.tabs.filter((t) => t.rows).map((t) => [t.sid, marksFor(t, V.cmp.side)]));
  V.ms = performance.now() - t0;
  const text = `${c.said[0].toUpperCase()}${c.said.slice(1)}, from ${V.cmp.older} to ${V.cmp.newer}`;
  setChanges(bar, `${legend([["chg", "changed"], ["add", "put in"], ["del", "taken out"]])}<p class="vb-said">${esc(text)}</p>`);
  say(text);
  grid.draw(); renderTabs();
}

// What a mark means, under the pointer: a cell's words in both versions, a line only one has, lines only the other has.
export function versionTip(G, h) {
  const VM = G.versionMarks?.get(G.sid), C = G.viewing?.cmp;
  if (!VM || !C) return null;
  const n = (k, one, more) => (k === 1 ? `1 ${one}` : `${k} ${more}`);
  if (h.area === "cell") {
    const d = VM.cells.get(addr(h.r, h.c));
    if (d) return cellText(d.was) === cellText(d.now) ? [`Only its look changed, from ${C.older} to ${C.newer}`] : [`${C.older}: ${cellText(d.was)}`, `${C.newer}: ${cellText(d.now)}`];
    const k = VM.rows.get(h.r) || VM.cols.get(h.c);
    if (k) return [`${VM.rows.get(h.r) ? "This row" : "This column"} isn't in ${k === "new" ? C.older : C.newer}`];
  }
  if (h.area === "rowhead") {
    const k = VM.rows.get(h.r), g = VM.gapRows.get(h.r);
    if (k) return [`This row isn't in ${k === "new" ? C.older : C.newer}`];
    if (g) return [`${n(g.n, "row", "rows")} above this one ${g.n === 1 ? "is" : "are"} only in ${C.other}`];
  }
  if (h.area === "colhead") {
    const k = VM.cols.get(h.c), g = VM.gapCols.get(h.c);
    if (k) return [`This column isn't in ${k === "new" ? C.older : C.newer}`];
    if (g) return [`${n(g.n, "column", "columns")} left of this one ${g.n === 1 ? "is" : "are"} only in ${C.other}`];
  }
  return null;
}
