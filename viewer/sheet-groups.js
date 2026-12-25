// OpenRender sheet page: groups of rows and columns that fold, and rows and columns dragged somewhere else by their
// headers. The brackets of the groups stand in a strip of their own left of the row numbers and above the column letters
// (the grid makes room for them); the button of a group is on the nearest line shown before it, or after one that
// starts the sheet (or has only hidden lines above it), and after one whose total stands there, as its Excel file said
// (after: true on the group).
// Who can't edit folds for themselves.
//
// createGroups(X) -> {place(), items(axis): the header menu's part, startMove(h, e): true when the drag is a move}

import { parseRange, colName, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { axisOf } from "./sheet-ops.js";
import { HH, HW } from "./sheet-grid.js";
import { esc, toast } from "./ui.js";

const FULL_R = MAX_ROWS - 1, FULL_C = MAX_COLS - 1;

// The groups of an axis with how deep each lies: [{g, a, b, level}], level 0 the outermost.
export function bracketsOf(groups, axis) {
  const list = (groups || []).filter((g) => axisOf(g.range) === axis).map((g) => { const x = parseRange(g.range); return axis === "rows" ? { g, a: x.r1, b: x.r2 } : { g, a: x.c1, b: x.c2 }; });
  return list.map((o, i) => ({ ...o, level: list.filter((p, j) => p !== o && p.a <= o.a && p.b >= o.b && (p.b - p.a > o.b - o.a || j < i)).length }));
}

export function createGroups(X) {
  const { G, grid } = X, host = grid.over.parentElement, stage = host.parentElement;
  const strips = { rows: document.createElement("div"), cols: document.createElement("div") };
  for (const axis of ["rows", "cols"]) {
    strips[axis].className = `sx-folds ${axis}`;
    strips[axis].hidden = true;
    stage.append(strips[axis]);
    strips[axis].addEventListener("click", (e) => {
      const b = e.target.closest("[data-g]");
      if (b) fold(axis, b.dataset.g, b.getAttribute("aria-expanded") === "true");
    });
  }
  const coarse = matchMedia("(pointer: coarse)");
  const closedNow = (g) => G.sheet().mine?.folds?.[g.id] ?? !!g.closed;
  function fold(axis, id, closed) {
    if (G.readOnly) { X.mine.fold(id, closed); return; }
    X.apply([{ op: `${axis}.fold`, group: id, closed }]);
  }

  let was = "";
  function place() {
    const S = G.sheet(), L = grid.L;
    if (!S || !L) return;
    const step = coarse.matches ? 32 : 18, deep = {}, all = {};
    for (const axis of ["rows", "cols"]) { all[axis] = bracketsOf(S.groups, axis); deep[axis] = all[axis].length ? (Math.max(...all[axis].map((o) => o.level)) + 1) * step + 4 : 0; }
    const room = `${deep.rows}/${deep.cols}`;
    if (room !== was) { was = room; host.style.left = deep.rows + "px"; host.style.top = deep.cols + "px"; }
    for (const axis of ["rows", "cols"]) {
      const strip = strips[axis], rows = axis === "rows";
      strip.hidden = !deep[axis];
      if (!deep[axis]) { strip.textContent = ""; continue; }
      // boxes are in screen pixels, the layout in the sheet's own: zoomed, these go by the zoom
      const z = grid.zoom(), off = rows ? deep.cols : deep.rows, head = (rows ? HH : HW) * z, edge = head + (rows ? L.frH : L.fcW) * z;
      strip.style[rows ? "width" : "height"] = deep[axis] + "px";
      // where a line starts on the strip; one scrolled under the frozen ones stops at their edge
      const at = (i) => { const b = grid.placeBox(rows ? { r1: i, r2: i, c1: 0, c2: 0 } : { r1: 0, r2: 0, c1: i, c2: i }), v = rows ? b.y : b.x; return i >= (rows ? L.fr : L.fc) ? Math.max(edge, v) : v; };
      const size = (i) => z * (rows ? L.rowY[Math.min(i + 1, L.nRows)] - L.rowY[Math.min(i, L.nRows)] : L.colX[Math.min(i + 1, L.nCols)] - L.colX[Math.min(i, L.nCols)]);
      const last = rows ? L.nRows : L.nCols, view = rows ? grid.viewSize().h : grid.viewSize().w;
      strip.innerHTML = all[axis].map(({ g, a, b, level }) => {
        if (a >= last) return "";
        // the button: on the nearest line shown before the group (a filter may hide the one right above), else after it
        let line = g.after && b + 1 < last ? -1 : a - 1;
        for (let n = 0; line >= 0 && !size(line) && n < 5000; n++) line--;
        if (line < 0) { line = Math.min(b + 1, last - 1); while (line < last - 1 && !size(line)) line++; }
        const closed = closedNow(g), x = level * step + 2;
        if (!size(line)) return "";
        const c = at(line) + size(line) / 2, from = at(a), to = at(Math.min(b + 1, last - 1)), gone = !size(line) || c < (line >= (rows ? L.fr : L.fc) ? edge : head) - 2 || c > view;
        const name = `${rows ? (a === b ? `row ${a + 1}` : `rows ${a + 1} to ${b + 1}`) : a === b ? `column ${colName(a)}` : `columns ${colName(a)} to ${colName(b)}`}`;
        const css = (main, len, cross, w) => (rows ? `top:${Math.round(off + main)}px;height:${Math.round(len)}px;left:${cross}px;width:${w}px` : `left:${Math.round(off + main)}px;width:${Math.round(len)}px;top:${cross}px;height:${w}px`);
        return (closed || to <= from ? "" : `<i style="${css(from, to - from - 3, x + step / 2 - 1, 6)}"></i>`)
          + (gone ? "" : `<button type="button" data-g="${esc(g.id)}" aria-expanded="${!closed}" aria-label="${closed ? "Show" : "Fold"} ${name}" style="${css(c - step / 2 + 1, step - 2, x, step - 2)}">${closed ? "+" : "−"}</button>`);
      }).join("");
    }
  }

  // ---------- the header's menu

  function items(axis) {
    const rows = axis === "rows", runs = X.blockRuns(), g = X.selRange(), S = G.sheet(), k = rows ? ["r1", "r2"] : ["c1", "c2"], a = g[k[0]], b = g[k[1]], n = b - a + 1;
    if ((rows ? b >= FULL_R : b >= FULL_C) || runs.length > 1) return [];
    const at = (i) => (rows ? i + 1 : colName(i)), here = bracketsOf(S.groups, axis).filter((o) => o.a <= b && o.b >= a).sort((x, y) => y.level - x.level);
    const own = here.find((o) => o.a <= a && o.b >= b), last = rows ? MAX_ROWS : MAX_COLS;
    const to = (gap) => () => move(axis, a, n, gap);
    const step = (by) => { let i = by < 0 ? a - 1 : b + 1; const size = rows ? (r) => grid.rowH(r) : (c) => grid.colW(c); while (i > 0 && i < last - 1 && size(i) === 0) i += by; return by < 0 ? i : i + 1; };
    return [
      { label: `Move ${rows ? "up" : "left"}`, disabled: a === 0 || G.readOnly, onSelect: to(step(-1)) },
      { label: `Move ${rows ? "down" : "right"}`, disabled: b >= last - 1 || G.readOnly, onSelect: to(step(1)) },
      { label: n === 1 ? `Group this ${rows ? "row" : "column"}` : `Group these ${n} ${rows ? "rows" : "columns"}`, disabled: G.readOnly, onSelect: () => X.apply([{ op: `${axis}.group`, at: at(a), count: n }]) },
      ...(here.length ? [{ label: "Ungroup", disabled: G.readOnly, onSelect: () => X.apply([{ op: `${axis}.ungroup`, at: at(a), count: n }]) }] : []),
      ...(own ? [{ label: closedNow(own.g) ? "Show the group" : "Fold the group", onSelect: () => fold(axis, own.g.id, !closedNow(own.g)) }] : []),
      ...(bracketsOf(S.groups, axis).length > 1 && !G.readOnly ? [{ label: "Fold every group", onSelect: () => X.apply([{ op: `${axis}.fold`, closed: true }]) }, { label: "Show every group", onSelect: () => X.apply([{ op: `${axis}.fold`, closed: false }]) }] : []),
      "-",
    ];
  }

  // ---------- moving rows and columns

  async function move(axis, at, count, to) {
    const rows = axis === "rows";
    if (to >= at && to <= at + count) return;
    if (rows && G.order.on) { toast("You sorted these rows just for you. Go back to what everyone sees to move rows.", { error: true }); return; }
    if (!(await X.guard([rows ? { r1: at, r2: at + count - 1, c1: 0, c2: FULL_C } : { r1: 0, r2: FULL_R, c1: at, c2: at + count - 1 }]))) return;
    const name = (i) => (rows ? i + 1 : colName(i)), out = X.apply([{ op: `${axis}.move`, at: name(at), count, to: name(to), ...(rows ? { widen: true } : {}) }]);
    if (!out) return;
    const now = to <= at ? to : to - count;
    X.setSel(rows ? now : 0, rows ? 0 : now, { range: rows ? { r1: now, r2: now + count - 1, c1: 0, c2: FULL_C } : { r1: 0, r2: FULL_R, c1: now, c2: now + count - 1 } });
  }
  // A drag that starts on the header of a row or column that is selected whole carries it: a line shows where it lands.
  // startMove says whether it does; done(moved) is told when the pointer lifts.
  function startMove(h, e, done) {
    const rows = h.area === "rowhead", i = rows ? h.r : h.c, list = X.blockRuns(), g = list.find((x) => i >= x[rows ? "r1" : "c1"] && i <= x[rows ? "r2" : "c2"]);
    if (G.readOnly || list.length > 1 || G.sel.ranges.length > 1 || !g || !(rows ? g.c1 === 0 && g.c2 >= FULL_C : g.r1 === 0 && g.r2 >= FULL_R) || (rows ? g.r2 >= FULL_R : g.c2 >= FULL_C)) return false;
    if (rows && G.order.on) return false;
    const a = rows ? g.r1 : g.c1, count = (rows ? g.r2 : g.c2) - a + 1, sc = grid.scroller, p0 = rows ? e.clientY : e.clientX;
    const line = document.createElement("div"), ghost = document.createElement("div");
    line.className = `sx-drop ${rows ? "row" : "col"}`; ghost.className = `sx-ghost ${rows ? "row" : "col"}`;
    let to = null, on = false, scroll = null, point = null;
    const drop = () => {
      const x = grid.hit(point.clientX, point.clientY), j = rows ? x.place ?? x.r : x.c;
      if (j == null || j < 0) return;
      const b = grid.placeBox(rows ? { r1: j, r2: j, c1: 0, c2: 0 } : { r1: 0, r2: 0, c1: j, c2: j }), mid = rows ? b.y + b.h / 2 : b.x + b.w / 2, after = (rows ? x.vy : x.vx) > mid;
      to = j + (after ? 1 : 0);
      const at = Math.round((rows ? b.y : b.x) + (after ? (rows ? b.h : b.w) : 0)) - 1, gb = grid.boxOf(rows ? { ...g, c2: 0 } : { ...g, r2: 0 }), by = (rows ? point.clientY : point.clientX) - p0;
      line.style[rows ? "top" : "left"] = at + "px";
      Object.assign(ghost.style, rows ? { top: gb.y + by + "px", height: gb.h + "px" } : { left: gb.x + by + "px", width: gb.w + "px" });
      line.classList.toggle("none", to >= a && to <= a + count);
    };
    const mv = (ev) => {
      point = ev;
      if (!on) { if (Math.abs((rows ? ev.clientY : ev.clientX) - p0) < 5) return; on = true; grid.over.append(line, ghost); document.body.classList.add("sx-moving"); }
      drop();
      const b = sc.getBoundingClientRect(), d = rows ? (ev.clientY < b.top + 40 ? -1 : ev.clientY > b.bottom - 24 ? 1 : 0) : ev.clientX < b.left + 70 ? -1 : ev.clientX > b.right - 24 ? 1 : 0;
      clearInterval(scroll);
      if (d) scroll = setInterval(() => { sc[rows ? "scrollTop" : "scrollLeft"] += d * 20; drop(); }, 30);
    };
    const end = (ok) => {
      clearInterval(scroll);
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", stop); removeEventListener("keydown", key, true); sc.removeEventListener("contextmenu", held); X.onMoved.delete(held);
      line.remove(); ghost.remove(); document.body.classList.remove("sx-moving");
      if (ok && on && to != null) move(rows ? "rows" : "cols", a, count, to);
      done(on);
    };
    const up = () => end(true), stop = () => end(false), held = () => { on = true; end(false); }, key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); on = true; end(false); } };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", stop); addEventListener("keydown", key, true);
    // a finger that rests opens the menu of all that is selected, and rows that others move are no longer the ones picked up
    sc.addEventListener("contextmenu", held); X.onMoved.add(held);
    return true;
  }
  // A finger on a selected header carries it too, rather than scrolling the grid.
  grid.scroller.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1 || G.readOnly) return;
    const h = grid.hit(t.clientX, t.clientY), g = X.selRange();
    if ((h.area === "rowhead" && g.c2 >= FULL_C && g.r2 < FULL_R && h.r >= g.r1 && h.r <= g.r2) || (h.area === "colhead" && g.r2 >= FULL_R && g.c2 < FULL_C && h.c >= g.c1 && h.c <= g.c2)) e.preventDefault();
  }, { passive: false });

  return { place, items, startMove, move };
}
