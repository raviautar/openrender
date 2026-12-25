// OpenRender sheet page: what a key, the toolbar and the menus alike do to the selected cells: a style, a format, rows and
// columns put in or taken out. It is there from the page's first look, so ⌘B does the same before the toolbar is drawn.
//
//   createActs(X) -> {style(), format(patch), toggleStyle(key), decimals(by), insertLines(), deleteLines(), toggleFormulas(),
//                     askAgent(extra, end), clipFormat(g), shownSel()}      X: the page's controller (viewer/sheet.js)

import { addr, colName, rangeText, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { changeDecimals } from "./sheet-format.js";

const FULL_R = MAX_ROWS - 1, FULL_C = MAX_COLS - 1;

export function createActs(X) {
  const { G, grid, apply } = X;
  const style = () => X.cell(G.sel.r, G.sel.c)?.s || {};

  // formats go on whole columns and rows as far as the used part, plus a little
  function clipFormat(g) {
    const b = G.engine.bounds(G.sid);
    return { r1: g.r1, c1: g.c1, r2: g.r2 >= FULL_R ? Math.max(g.r1, b.rows - 1, g.r1 + 100) : g.r2, c2: g.c2 >= FULL_C ? Math.max(g.c1, b.cols - 1, g.c1 + 25) : g.c2 };
  }
  // What is selected, without the rows a filter hides: those are left as they are.
  const shownSel = () => X.selRanges().flatMap((g) => X.shownRuns(clipFormat(g)));
  // for a format: whole columns go as they are (nothing hidden in them), so the column keeps it for cells written there
  // later, however far down (viewer/sheet-ops.js cells.format); the rest as shownSel
  const formatSel = () => X.selRanges().flatMap((g) => {
    const runs = X.shownRuns(clipFormat(g));
    return g.r1 === 0 && g.r2 >= FULL_R && runs.length === 1 ? [{ ...g, c2: clipFormat(g).c2 }] : runs;
  });
  async function format(patch) {
    if (!(await X.guard())) return;
    const gs = formatSel();
    // a format that shows more (a long date, money with cents) widens columns nobody sized, in the same step, as for
    // an agent's cells: it isn't drawn small or cut. Rows nobody sized are then as high as the wrapped text in them needs
    const fmt = "fmt" in patch, seen = fmt || "type" in patch || ["wrap", "size", "b"].some((k) => k in (patch.style || {}));
    X.applyFit([...gs.map((g) => ({ op: "cells.format", range: rangeText(g), ...patch })), ...(fmt && gs.length ? [{ op: "cols.fit", sheet: G.sid, ranges: gs.map((g) => rangeText(X.clip(g))) }] : [])],
      seen && { rows: gs.map((g) => [g.r1, g.r2]), cols: fmt ? gs.map((g) => [g.c1, g.c2]) : [] });
  }
  function toggleStyle(k) {
    const on = !style()[k];
    format({ style: { [k]: on ? true : null } });
  }

  // The rows (or columns) of every block selected, [first, how many] from the last up.
  function lines(cols) {
    const out = [];
    for (const [a, b] of X.selRanges().map(X.clip).flatMap((g) => (cols ? [[g.c1, g.c2]] : X.shownRuns(g).map((x) => [x.r1, x.r2]))).sort((x, y) => x[0] - y[0])) {
      const l = out.at(-1);
      if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else out.push([a, b]);
    }
    return out.reverse().map(([a, b]) => [a, b - a + 1]);
  }
  const wholeCols = () => X.selRanges().every((g) => g.r1 === 0 && g.r2 >= FULL_R && !(g.c1 === 0 && g.c2 >= FULL_C));
  // ⌥⌘= and ⌥⌘-: as many as are selected go in before them, or they go: columns where whole columns are selected, else rows
  function insertLines() {
    const cols = wholeCols();
    apply(lines(cols).map(([at, count]) => (cols ? { op: "cols.insert", at: colName(at), count, widen: true } : { op: "rows.insert", at: at + 1, count, widen: true })));
  }
  async function deleteLines() {
    const cols = wholeCols(), list = lines(cols), still = X.still();
    if (!(await X.guard(list.map(([a, n]) => (cols ? { r1: 0, r2: FULL_R, c1: a, c2: a + n - 1 } : { r1: a, r2: a + n - 1, c1: 0, c2: FULL_C })))) || !still()) return;
    if (!apply(list.map(([at, count]) => (cols ? { op: "cols.delete", at: colName(at), count } : { op: "rows.delete", at: at + 1, count })))) return;
    // one block: what came in its place is selected, so the key can be pressed again
    if (list.length > 1) X.setSel(cols ? 0 : list.at(-1)[0], cols ? list.at(-1)[0] : G.sel.c);
  }

  function decimals(by) {
    const v = G.engine.value(G.sid, G.sel.r, G.sel.c);
    const f = changeDecimals(X.cell(G.sel.r, G.sel.c)?.fmt || G.engine.fmtOf(G.sid, G.sel.r, G.sel.c), by, typeof v === "number" ? v : null);
    format({ fmt: f });
  }

  // What is picked, said in the agent's chat box.
  function askAgent(extra = "", end = ": ") {
    const g = X.clip(X.selRange());
    const where = g.r1 === g.r2 && g.c1 === g.c2 ? `cell ${addr(g.r1, g.c1)}` : `range ${rangeText(g)}`;
    X.ctx.chat()?.open(`In the sheet “${X.sheetName()}”, ${where}${extra}${end}`);
  }

  function toggleFormulas() { G.showFormulas = !G.showFormulas; grid.schedule(); }

  return { style, format, toggleStyle, insertLines, deleteLines, toggleFormulas, decimals, askAgent, clipFormat, shownSel };
}
