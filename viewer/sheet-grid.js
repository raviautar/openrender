// OpenRender sheet page: the grid, drawn on one canvas. Rows and columns are laid out as running sums (so 10,000
// rows scroll at full speed: only what shows is drawn), frozen rows and columns stay put, merged cells draw as one,
// text runs over empty neighbours, and checkboxes, dropdown chips and people draw in their cells. A transparent
// scroller on top takes the wheel and the scroll bars; a layer above it holds what is HTML (the editor, charts,
// buttons).
//
// createGrid(G, stage) -> grid; G is the page's state (sheet.js): model, engine, sid, sel, and what is being typed.
//
// Who sorted a table for themselves sees its rows in an order of their own (G.order, sheet-order.js): the running sums and
// the drawing go by the places on the screen, everything asked and answered outside (a click, a selection) by the sheet's rows.

import { parseRange, parseAddr, addr, colName, commaMeant, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { DEFAULT_W, DEFAULT_H, mergeAt, tableAt, foldedLines, quietTable } from "./sheet-ops.js";
import { prepareRules, lookOf } from "./sheet-cf.js";
import { checkAt, checksIn, fits } from "./sheet-check.js";
import { patOf, hatchOf, runsOf } from "./sheet-looks.js";
import { isLinkFormula, INDENT, STACKED } from "./sheet-shape.js";
import { webHref } from "./links.js";
import { fitNumber, letterRows } from "./sheet-fit.js";
import { inkOn, lineOn } from "./sheet-ink.js";
import { isDateFormat, loc } from "./sheet-format.js";

export const MIN_ZOOM = 0.5, MAX_ZOOM = 3;
// An older version's marks (G.versionMarks): changed cells amber, rows and columns put in green, taken out red.
const MARK = { chg: "rgba(232, 166, 20, 0.26)", new: "rgba(22, 160, 96, 0.18)", gone: "rgba(214, 64, 64, 0.16)" };
const MARK_LINE = { new: "#16a060", gone: "#d64040" };
export const HH = 24, HW = 46;          // header height, row-number width
// How much of a floating thing (a chart) at x, y, anchored at row r and column c, hides under the headers and the frozen
// rows and columns as the sheet scrolls: {top, left} in pixels to cut off. One anchored in the frozen part stays whole.
export function paneClip(L, r, c, x, y) {
  const top = HH + (r >= (L?.fr || 0) ? L?.frH || 0 : 0), left = HW + (c >= (L?.fc || 0) ? L?.fcW || 0 : 0);
  return { top: Math.max(0, Math.round(top - y)), left: Math.max(0, Math.round(left - x)) };
}
// The zoom a phone opens a sheet at: the block at the top left whole when it only just misses the width (to 82%), so
// its last column isn't cut at the screen's edge (a short number there, right-aligned, would not show at all); a wider
// sheet stays at 100%, to be scrolled. viewW: the grid's width; need: how far the block's last column reaches.
export function openingZoom(viewW, need) {
  if (!(viewW > 0) || viewW > 600 || !(need > viewW)) return 1;
  const z = viewW / need;
  return z >= 0.82 ? Math.floor(z * 1000) / 1000 : 1;
}

// The zoom at which a chart (w by h in the sheet's pixels) fits the view whole beside the headers and frozen panes
// (left, top), for a phone to read it: never above 100%, never below the smallest zoom.
export function chartZoom(view, left, top, w, h) {
  if (!(view?.w > 0) || !(view?.h > 0) || !(w > 0) || !(h > 0)) return 1;
  const z = Math.min(1, view.w / (left + w + 8), view.h / (top + h + 8));
  return Math.max(MIN_ZOOM, Math.floor(z * 1000) / 1000);
}

export const REF_COLORS =["#3d6df2", "#d9480f", "#7b61ff", "#0e8a6a", "#c2255c", "#b08900", "#0b7285"];

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function createGrid(G, stage) {
  const canvas = document.createElement("canvas");
  canvas.className = "sg-canvas";
  const scroller = document.createElement("div");
  scroller.className = "sg-scroll";
  scroller.tabIndex = -1;
  const spacer = document.createElement("div");
  spacer.className = "sg-spacer";
  scroller.append(spacer);
  const over = document.createElement("div");
  over.className = "sg-over";
  // what is on it (the cell being typed in) sits on its cell: a browser scrolling it to show a caret or a focused box
  // past the edge would move it off, so it never scrolls
  over.addEventListener("scroll", () => { if (over.scrollLeft || over.scrollTop) over.scrollLeft = over.scrollTop = 0; });
  stage.append(canvas, scroller, over);
  const ctx = canvas.getContext("2d");

  let L = null;            // layout of the shown sheet
  let theme = null;
  let W = 0, H = 0, dpr = 1;  // W, H: the view in the sheet's own pixels (the screen's divided by the zoom)
  let Z = 1;                   // the zoom: two fingers make the sheet bigger or smaller (1 = as it is)
  let cssW = 1, cssH = 1;      // the view in screen pixels
  const scrolled = () => ({ sx: scroller.scrollLeft / Z, sy: scroller.scrollTop / Z });
  let queued = false;
  const loWait = [];       // formulas in view whose leftOut() isn't known yet
  let loTimer = 0;
  let folded = { rows: new Set(), cols: new Set() };      // in closed groups

  function readTheme() {
    theme = {
      bg: css("--surface") || "#fff", head: css("--stage") || "#eef2f9", headSel: css("--accent-soft") || "#e2eaff",
      line: css("--line") || "#dbe4f3", lineStrong: css("--line-strong") || "#c6d3ea", ink: css("--ink") || "#152038",
      muted: css("--muted") || "#5b6886", faint: css("--faint") || "#8a96b0", accent: css("--accent") || "#3d6df2",
      accentSoft: css("--accent-soft") || "#e2eaff", tint: css("--surface-2") || "#eef3fc", danger: css("--danger") || "#d0405a",
      comment: "#e8a33a", dark: document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches),
    };
  }
  readTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readTheme(); schedule(); });
  new MutationObserver(() => { readTheme(); schedule(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ---------- layout

  function layout() {
    const S = G.sheet();
    const used = G.engine.bounds(G.sid);
    const prevRows = L && L.sid === G.sid ? L.nRows : 0;
    // (as far as its charts too: one placed past the last column is drawn where it is, not nowhere)
    const far = (S.charts || []).reduce((m, ch) => { const p = parseAddr(ch.at || ""); return p ? { r: Math.max(m.r, p.r), c: Math.max(m.c, p.c) } : m; }, { r: 0, c: 0 });
    const nRows = Math.min(MAX_ROWS, Math.max(1000, used.rows + 200, prevRows, (S.frozen?.rows || 0) + 50, (G.sel?.r || 0) + 100, far.r + 60));
    const nCols = Math.min(MAX_COLS, Math.max(26, used.cols + 6, (S.frozen?.cols || 0) + 10, L && L.sid === G.sid ? L.nCols : 0, (G.sel?.c || 0) + 10, far.c + 12));
    const rowY = new Float64Array(nRows + 1), colX = new Float64Array(nCols + 1);
    folded = { rows: foldedLines(S, "rows", S.mine?.folds), cols: foldedLines(S, "cols", S.mine?.folds) };
    const colMeta = S.cols || {};
    bigSeen = G.engine.bigIn(G.sid); lettersH = letterRows({ S, engine: G.engine, sid: G.sid });
    for (let p = 0; p < nRows; p++) rowY[p + 1] = rowY[p] + heightOf(S, rowAt(p));
    for (let c = 0; c < nCols; c++) {
      const m = colMeta[colName(c)];
      const w = (m && m.hidden) || folded.cols.has(c) ? 0 : (m && m.w) || DEFAULT_W;
      colX[c + 1] = colX[c] + w;
    }
    // At most what a screen holds stays put (lib/xlsx.mjs leaves more out of a file); more would draw every row of it.
    const fr = Math.min(S.frozen?.rows || 0, nRows, 200), fc = Math.min(S.frozen?.cols || (!S.frozen?.colsSet && labelsStay(S, used, colX) ? 1 : 0), nCols, 50);
    const merges = (S.merges || []).map(parseRange).filter(Boolean);
    L = { sid: G.sid, nRows, nCols, rowY, colX, fr, fc, frH: rowY[fr], fcW: colX[fc], merges };
    spacer.style.width = (HW + colX[nCols] + 200) * Z + "px";
    spacer.style.height = (HH + rowY[nRows] + under()) * Z + "px";
    schedule();
    return L;
  }

  // A tab wider than the view whose first column names its rows (a year overview: Rent, Groceries, … then twelve months):
  // that column stays in view while the rest scrolls, as if frozen, until somebody says how its columns freeze.
  function labelsStay(S, used, colX) {
    const viewW = W - HW;
    if (!(viewW > 0) || used.cols < 3 || colX[Math.min(used.cols, colX.length - 1)] <= viewW || colX[1] > viewW * 0.6) return false;
    let words = 0, numbers = 0;
    for (let r = 0; r < Math.min(used.rows, 400); r++) { const v = G.engine.value(G.sid, r, 0); if (typeof v === "string" && v.trim()) words++; else if (typeof v === "number") numbers++; }
    return words >= 3 && words >= numbers * 3;
  }
  // the row at a place on the screen, and the place a row is at
  const rowAt = (p) => (G.order?.on ? G.order.row(p) : p), placeOf = (r) => (G.order?.on ? G.order.place(r) : r);
  const heightOf = (S, r) => { const m = S.rows?.[r + 1]; return (m && m.hidden) || G.hiddenRows?.has(r) || folded.rows.has(r) ? 0 : (m && m.h) || lettersH.get(r) || DEFAULT_H; };
  // the rows larger letters make higher, and what they were worked out from (viewer/sheet-fit.js)
  let lettersH = new Map(), bigSeen = null;
  const heightAt = (p) => L.rowY[p + 1] - L.rowY[p], rowH = (r) => heightAt(placeOf(r));
  const colW = (c) => L.colX[c + 1] - L.colX[c];
  // the index whose span holds pos (running sums, binary search)
  function find(arr, n, pos) {
    let lo = 0, hi = n - 1;
    if (pos <= 0) return 0;
    if (pos >= arr[n]) return n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (arr[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo;
  }

  // Where a cell is on screen (pixels from the stage's top left), merged cells as a whole.
  function cellBox(r, c) {
    const m = mergeAt(G.sheet(), r, c);
    if (m) return boxOf(m);
    return boxOf({ r1: r, c1: c, r2: r, c2: c });
  }
  // A range's box; of one whose rows lie apart on the screen, the part that has its last row (for the fill handle).
  function boxOf(g) { const list = boxesOf(g); return list.at(-1); }
  const boxesOf = (g) => partsOf(g).map(placeBox);
  // Boxes go out in screen pixels (where the page puts what lies over a cell); the grid works in the sheet's own.
  const placeBox = (g) => { const b = placeRaw(g); return { x: b.x * Z, y: b.y * Z, w: b.w * Z, h: b.h * Z }; };
  // A range as blocks of places
  const partsOf = (g) => (G.order?.on ? G.order.places(g.r1, g.r2).map(([r1, r2]) => ({ ...g, r1, r2 })) : [g]);
  function placeRaw(g) {
    const { sx, sy } = scrolled();
    const x = HW + L.colX[g.c1] - (g.c1 >= L.fc ? sx : 0);
    const y = HH + L.rowY[g.r1] - (g.r1 >= L.fr ? sy : 0);
    const x2 = HW + L.colX[Math.min(g.c2 + 1, L.nCols)] - (g.c2 >= L.fc ? sx : 0);
    const y2 = HH + L.rowY[Math.min(g.r2 + 1, L.nRows)] - (g.r2 >= L.fr ? sy : 0);
    return { x, y, w: x2 - x, h: y2 - y };
  }

  // What is under a point given in client pixels.
  // finger: a wider reach for the fill handle.
  function hit(clientX, clientY, finger = false) {
    const b = canvas.getBoundingClientRect();
    const vx = (clientX - b.left) / Z, vy = (clientY - b.top) / Z;
    const { sx, sy } = scrolled();
    const toC = (x) => { const lx = x - HW; return lx < L.fcW ? find(L.colX, L.nCols, lx) : find(L.colX, L.nCols, lx + sx); };
    const toR = (y) => { const ly = y - HH; return ly < L.frH ? find(L.rowY, L.nRows, ly) : find(L.rowY, L.nRows, ly + sy); };
    const out = { vx: vx * Z, vy: vy * Z };      // in screen pixels, as boxes are
    if (vx < HW && vy < HH) return { ...out, area: "corner" };
    if (vy < HH) {
      const c = toC(vx);
      const bx = cellBox(0, c);
      const xr = HW + L.colX[c + 1] - (c >= L.fc ? sx : 0), xl = HW + L.colX[c] - (c >= L.fc ? sx : 0);
      if (Math.abs(vx - xr) <= 4) return { ...out, area: "colEdge", c };
      if (Math.abs(vx - xl) <= 3 && c > 0) return { ...out, area: "colEdge", c: c - 1 };
      return { ...out, area: "colhead", c, box: bx };
    }
    if (vx < HW) {
      const r = toR(vy);
      const yb = HH + L.rowY[r + 1] - (r >= L.fr ? sy : 0), yt = HH + L.rowY[r] - (r >= L.fr ? sy : 0);
      if (Math.abs(vy - yb) <= 3) return { ...out, area: "rowEdge", r: rowAt(r) };
      if (Math.abs(vy - yt) <= 2 && r > 0) return { ...out, area: "rowEdge", r: rowAt(r - 1) };
      return { ...out, area: "rowhead", r: rowAt(r), place: r };
    }
    const p = toR(vy), r = rowAt(p), c = toC(vx);
    // the fill handle: the dot at the selection's bottom right
    const fg = G.fillHandle?.(), fb = fg && placeRaw(fg), fh = fb && { x: fb.x + fb.w - 1, y: fb.y + fb.h - 1 };
    const reach = finger ? 16 : 5;
    if (fh && Math.abs(vx - fh.x) <= reach && Math.abs(vy - fh.y) <= reach) return { ...out, area: "fill", r, c, place: p };
    // the selection's edge (a cell still, for a click or the menu): a drag from there moves its cells (as in Sheets and
    // Excel); not for a finger, whose drag scrolls
    if (fb && !finger) {
      const inX = vx >= fb.x - 3 && vx <= fb.x + fb.w + 3, inY = vy >= fb.y - 3 && vy <= fb.y + fb.h + 3;
      const nearX = Math.abs(vx - fb.x) <= 3 || Math.abs(vx - (fb.x + fb.w)) <= 3, nearY = Math.abs(vy - fb.y) <= 3 || Math.abs(vy - (fb.y + fb.h)) <= 3;
      if ((nearX && inY) || (nearY && inX)) return { ...out, area: "cell", edge: true, r, c, place: p };
    }
    // the ring of a total that leaves something out (its top left)
    if (G.engine.leftOutKnown?.(G.sid, r, c)) {
      const lx = HW + L.colX[c] - (c >= L.fc ? sx : 0), ly = HH + L.rowY[p] - (p >= L.fr ? sy : 0), near = finger ? 14 : 8;
      if (vx - lx >= 0 && vx - lx <= near + 3 && vy - ly >= 0 && vy - ly <= near + 3) return { ...out, area: "leftout", r, c, place: p };
    }
    return { ...out, area: "cell", r, c, place: p };
  }

  function viewSize() { return { w: cssW, h: cssH }; }
  function visibleRows() {
    const { sy } = scrolled();
    const top = find(L.rowY, L.nRows, sy + L.frH), bottom = find(L.rowY, L.nRows, sy + H - HH);
    return { top, bottom, count: Math.max(1, bottom - top) };
  }

  // What the page's toolbar covers of the grid's bottom (G.bottomInset, in screen pixels), in the sheet's: a cell gone to
  // is kept clear of it, and the last rows can always be scrolled up out from under it.
  const inset = () => Math.max(0, Number(G.bottomInset?.()) || 0) / Z;
  const under = () => Math.max(60, inset() + 24);
  // Scroll so a cell shows.
  function reveal(r, c) {
    if (r >= L.nRows - 1 || c >= L.nCols - 1) layout();
    r = placeOf(r);
    const box = { y: L.rowY[r], h: heightAt(r), x: L.colX[c], w: colW(c) };
    // (a view lower or narrower than the cell, as over a phone's keyboard held sideways: the cell's top and left)
    const viewH = Math.max(box.h, H - HH - L.frH - 16 - inset()), viewW = Math.max(box.w, W - HW - L.fcW - 16);
    const { sx, sy } = scrolled();
    if (r >= L.fr) {
      const top = sy + L.frH;
      if (box.y < top) scroller.scrollTop = (box.y - L.frH) * Z;
      else if (box.y + box.h > top + viewH) scroller.scrollTop = (box.y + box.h - viewH - L.frH) * Z;
    }
    if (c >= L.fc) {
      const left = sx + L.fcW;
      if (box.x < left) scroller.scrollLeft = (box.x - L.fcW) * Z;
      else if (box.x + box.w > left + viewW) scroller.scrollLeft = (box.x + box.w - viewW - L.fcW) * Z;
    }
    // more rows when the bottom comes near
  }

  // ---------- drawing

  function resize() {
    const b = stage.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    cssW = Math.max(1, Math.floor(b.width)); cssH = Math.max(1, Math.floor(b.height));
    const wasW = W;
    W = cssW / Z; H = cssH / Z;
    if (L && wasW !== W) layout();      // a column that stays when the tab is wider than the view
    canvas.width = Math.floor(cssW * dpr); canvas.height = Math.floor(cssH * dpr);
    canvas.style.width = cssW + "px"; canvas.style.height = cssH + "px";
    schedule();
  }
  new ResizeObserver(resize).observe(stage);

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }

  scroller.addEventListener("scroll", () => {
    // more rows near the bottom
    if (scrolled().sy + H > HH + L.rowY[L.nRows] - 400 && L.nRows < MAX_ROWS) { const n = L.nRows; L.nRows = Math.min(MAX_ROWS, n + 1000); extendRows(n); }
    draw();
    G.onScroll?.();
  }, { passive: true });

  function extendRows(from) {
    const S = G.sheet();
    const rowY = new Float64Array(L.nRows + 1);
    rowY.set(L.rowY.subarray(0, from + 1));
    for (let p = from; p < L.nRows; p++) rowY[p + 1] = rowY[p] + heightOf(S, rowAt(p));
    L.rowY = rowY;
    spacer.style.height = (HH + rowY[L.nRows] + under()) * Z + "px";
  }

  const fontOf = (s) => `${s?.i ? "italic " : ""}${s?.b ? "600" : "400"} ${Math.round(((Number(s?.size) || 10) * 4) / 3 * 10) / 10}px ${G.system?.font || '"Public Sans", system-ui, sans-serif'}`;
  const hue = (c) => G.system?.hue(c) || c;      // a colour of the design system the sheet is on, as it is now

  // what the colour rules of the cells in view all read is worked out once for a paint
  function draw() { if (L && theme) G.engine.together(paint); }
  function paint() {
    if (L.sid !== G.sid || G.engine.bigIn(G.sid) !== bigSeen) layout();
    const S = G.sheet();
    const sid = G.sid;
    const { sx, sy } = scrolled();
    ctx.setTransform(dpr * Z, 0, 0, dpr * Z, 0, 0);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);
    const cells = S.cells;
    const sel = G.sel;
    const cfs = prepCf(S);
    const tables = (S.tables || []).map((t) => ({ t, g: parseRange(t.range) })).filter((x) => x.g);
    const comments = G.commentCells?.() || new Map();
    const VM = G.versionMarks?.get(sid) || null;

    // rows and columns in each part of the view: frozen, then scrolled
    const rowsOf = (frozen) => {
      if (frozen) return L.fr ? [0, L.fr - 1] : null;
      const r1 = find(L.rowY, L.nRows, sy + L.frH), r2 = find(L.rowY, L.nRows, sy + H - HH);
      return [Math.max(r1, L.fr), r2];
    };
    const colsOf = (frozen) => {
      if (frozen) return L.fc ? [0, L.fc - 1] : null;
      const c1 = find(L.colX, L.nCols, sx + L.fcW), c2 = find(L.colX, L.nCols, sx + W - HW);
      return [Math.max(c1, L.fc), c2];
    };
    const parts = [];
    for (const fr of [false, true]) for (const fc of [false, true]) {
      const rr = rowsOf(fr), cc = colsOf(fc);
      if (!rr || !cc || rr[0] > rr[1] || cc[0] > cc[1]) continue;
      const x0 = HW + (fc ? 0 : L.fcW), y0 = HH + (fr ? 0 : L.frH);
      parts.push({ rr, cc, ox: fc ? HW : HW - sx, oy: fr ? HH : HH - sy, clip: [x0, y0, fc ? L.fcW : W - x0, fr ? L.frH : H - y0] });
    }

    for (const P of parts) {
      ctx.save();
      ctx.beginPath(); ctx.rect(...P.clip); ctx.clip();
      const [p1, p2] = P.rr, [c1, c2] = P.cc;
      const X = (c) => P.ox + L.colX[c], Y = (p) => P.oy + L.rowY[p];
      // merged cells cover others
      const covered = new Set();
      const mergesHere = L.merges.map((m) => ({ ...m, p1: placeOf(m.r1), p2: placeOf(m.r2) })).filter((m) => m.p2 >= p1 && m.p1 <= p2 && m.c2 >= c1 && m.c1 <= c2);
      for (const m of mergesHere) for (let p = Math.max(m.p1, p1); p <= Math.min(m.p2, p2); p++) for (let c = Math.max(m.c1, c1); c <= Math.min(m.c2, c2); c++) covered.add(p * MAX_COLS + c);
      // fills
      for (let p = p1; p <= p2; p++) {
        const h = heightAt(p), r = rowAt(p); if (!h) continue;
        for (let c = c1; c <= c2; c++) {
          const w = colW(c); if (!w || covered.has(p * MAX_COLS + c)) continue;
          const fill = fillOf(S, cells[addr(r, c)], r, c, cfs, tables);
          if (fill) { ctx.fillStyle = fill; ctx.fillRect(X(c), Y(p), w, h); const s = cells[addr(r, c)]?.s; if (s?.pat && hue(s.fill) === fill) drawPattern(s, X(c), Y(p), w, h); }
        }
      }
      // an older version compared with another (sheet.js): what changed, over the cells' own fill
      if (VM) for (let p = p1; p <= p2; p++) {
        const h = heightAt(p), r = rowAt(p); if (!h) continue;
        const rk = VM.rows.get(r);
        for (let c = c1; c <= c2; c++) {
          const w = colW(c); if (!w) continue;
          const k = rk || VM.cols.get(c) || (VM.cells.has(addr(r, c)) ? "chg" : null);
          if (k) { ctx.fillStyle = MARK[k]; ctx.fillRect(X(c), Y(p), w, h); }
        }
      }
      // grid lines, unless this tab has none (an invoice)
      if (!G.model.book.sheets.find((s) => s.id === sid)?.bare) {
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let p = p1; p <= p2 + 1; p++) { const y = Math.round(Y(p)) - 0.5; ctx.moveTo(X(c1), y); ctx.lineTo(X(c2 + 1), y); }
      for (let c = c1; c <= c2 + 1; c++) { const x = Math.round(X(c)) - 0.5; ctx.moveTo(x, Y(p1)); ctx.lineTo(x, Y(p2 + 1)); }
      ctx.stroke();
      }
      // where the other version has rows or columns this one doesn't: a line there
      if (VM) {
        for (const [r, g] of VM.gapRows) { const p = placeOf(r); if (p >= p1 && p <= p2 + 1) { ctx.fillStyle = MARK_LINE[g.kind]; ctx.fillRect(X(c1), Y(p) - 1.5, X(c2 + 1) - X(c1), 3); } }
        for (const [c, g] of VM.gapCols) if (c >= c1 && c <= c2 + 1) { ctx.fillStyle = MARK_LINE[g.kind]; ctx.fillRect(X(c) - 1.5, Y(p1), 3, Y(p2 + 1) - Y(p1)); }
      }
      // merged cells: one box each
      for (const m of mergesHere) {
        const x = X(m.c1), y = Y(m.p1), w = L.colX[m.c2 + 1] - L.colX[m.c1], h = L.rowY[m.p2 + 1] - L.rowY[m.p1];
        const own = cells[addr(m.r1, m.c1)], fill = fillOf(S, own, m.r1, m.c1, cfs, tables) || theme.bg;
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w - 1, h - 1);
        if (own?.s?.pat && hue(own.s.fill) === fill) drawPattern(own.s, x, y, w - 1, h - 1);
        // Begun in a frozen part, or scrolled past: the piece of its words that lies here.
        if (x < X(c1) || y < Y(p1)) drawCell(S, sid, m.r1, m.c1, x, y, w, h, cfs, tables, true);
      }
      // text and controls
      for (let p = p1; p <= p2; p++) {
        const h = heightAt(p), r = rowAt(p); if (!h) continue;
        // words that begin left of what shows here (scrolled past, or in a frozen column) and run on into it
        if (c1 > 0) {
          let b = c1;
          while (b > 0 && c1 - b < 50 && emptyAt(S, sid, r, b)) b--;
          if (b < c1 && colW(b) && typeof G.engine.show(sid, r, b).value === "string" && !cells[addr(r, b)]?.type && cells[addr(r, b)]?.s?.al !== "right" && !mergeAt(S, r, b)) drawCell(S, sid, r, b, X(b), Y(p), colW(b), h, cfs, tables, false);
        }
        for (let c = c1; c <= c2; c++) {
          const key = p * MAX_COLS + c;
          if (covered.has(key) && !mergesHere.some((m) => m.r1 === r && m.c1 === c)) continue;
          const m = covered.has(key) ? mergesHere.find((x) => x.r1 === r && x.c1 === c) : null;
          const w = m ? L.colX[m.c2 + 1] - L.colX[m.c1] : colW(c);
          const hh = m ? L.rowY[m.p2 + 1] - L.rowY[m.p1] : h;
          if (!w) continue;
          drawCell(S, sid, r, c, X(c), Y(p), w, hh, cfs, tables, !!m);
        }
      }
      // borders on top
      for (let p = p1; p <= p2; p++) for (let c = c1, r = rowAt(p); c <= c2; c++) {
        const s = cells[addr(r, c)]?.s;
        if (!s || !(s.bt || s.bb || s.bl || s.br || s.dd || s.du)) continue;
        // merged cells are one: only the lines around them show, each cell's own share of them
        const m = covered.has(p * MAX_COLS + c) ? mergesHere.find((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) : null;
        const x = X(c), y = Y(p), w = colW(c), h = heightAt(p);
        const line = (spec, x1, y1, x2, y2) => {
          if (!spec) return;
          const [style, color] = String(spec).split(/\s+/);
          ctx.strokeStyle = !color ? theme.ink : theme.dark ? lineOn(hue(color), theme.bg) : hue(color);
          ctx.lineWidth = style === "thick" ? 3 : style === "medium" ? 2 : 1;
          ctx.setLineDash(style === "dashed" ? [4, 3] : style === "dotted" ? [1, 2] : []);
          // (two thin lines, one on either side of the edge)
          const flat = y1 === y2 ? 1 : 0;
          for (const d of style === "double" ? [-1, 1] : [0]) { ctx.beginPath(); ctx.moveTo(x1 + d * (1 - flat), y1 + d * flat); ctx.lineTo(x2 + d * (1 - flat), y2 + d * flat); ctx.stroke(); }
          ctx.setLineDash([]);
        };
        // from corner to corner, of the whole box when cells are merged
        if ((s.dd || s.du) && (!m || (r === m.r1 && c === m.c1))) {
          const x2 = (m ? X(m.c2 + 1) : x + w) - 0.5, y2 = (m ? Y(m.p2 + 1) : y + h) - 0.5;
          line(s.dd, x, y, x2, y2); line(s.du, x, y2, x2, y);
        }
        if (!m || r === m.r1) line(s.bt, x - 0.5, y - 0.5, x + w - 0.5, y - 0.5);
        if (!m || r === m.r2) line(s.bb, x - 0.5, y + h - 0.5, x + w - 0.5, y + h - 0.5);
        if (!m || c === m.c1) line(s.bl, x - 0.5, y - 0.5, x - 0.5, y + h - 0.5);
        if (!m || c === m.c2) line(s.br, x + w - 0.5, y - 0.5, x + w - 0.5, y + h - 0.5);
      }
      // tables: an outline and a filter mark in each header cell
      for (const { t, g } of tables) {
        // (a table's places are its rows: only the order in it is one's own)
        if (g.r2 < p1 || g.r1 > p2 || g.c2 < c1 || g.c1 > c2 || quietTable(t, S)) continue;
        const x = X(g.c1), y = Y(g.r1), w = L.colX[g.c2 + 1] - L.colX[g.c1], h = L.rowY[g.r2 + 1] - L.rowY[g.r1];
        ctx.strokeStyle = t.look?.line || theme.lineStrong; ctx.lineWidth = 1;
        ctx.strokeRect(x - 0.5, y - 0.5, w, h);
        if (t.header !== false && g.r1 >= p1 && g.r1 <= p2) {
          const own = S.mine?.tables?.[t.id], filters = own ? own.filters : null;
          for (let c = Math.max(g.c1, c1); c <= Math.min(g.c2, c2); c++) {
            if (!colW(c)) continue;
            const on = own ? filters?.[colName(c)] : t.filters && t.filters[c - g.c1], own1 = cells[addr(g.r1, c)]?.s, st = t.look && !own1?.color && !own1?.fill ? { color: t.look.ink, fill: t.look.head } : own1;
            drawFilterMark(X(c) + colW(c) - 16, Y(g.r1) + heightAt(g.r1) / 2, on ? st?.color || theme.accent : st?.color ? st.color + (st.color.length === 7 ? "a0" : "") : theme.dark && st?.fill ? inkOn(null, theme.faint, st.fill, theme.bg) : theme.faint, on);
          }
        }
      }
      // notes: a mark in the cell's corner, beside a comment's
      const talked = new Set([...comments].map(([k]) => k.join(" ")));
      // what doesn't fit its cell's check (sheet-check.js): a red one, beside those
      const checks = checksIn(S);
      if (checks.length) for (let p = p1; p <= p2; p++) for (let c = c1, r = rowAt(p); c <= c2; c++) {
        if (!colW(c) || !heightAt(p)) continue;
        const k = checks.findLast(({ g }) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
        if (!k || fits(k.rule, G.engine.value(G.sid, r, c), r, c, (t, rr, cc, all) => onePaint(cfs, t, rr, cc, all))) continue;
        const g = mergeAt(S, r, c), x = X(g ? g.c2 : c) + colW(g ? g.c2 : c) - (talked.has(`${r} ${c}`) ? 9 : 0) - (cells[addr(r, c)]?.note ? 8 : 0), y = Y(p);
        ctx.fillStyle = theme.danger;
        ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 7); ctx.closePath(); ctx.fill();
      }
      // the chosen cell under a list, still empty: its arrow, as a dropdown's
      const at = checks.length && !G.readOnly && !cells[addr(G.sel.r, G.sel.c)] && placeOf(G.sel.r);
      if (at !== false && at >= p1 && at <= p2 && G.sel.c >= c1 && G.sel.c <= c2 && colW(G.sel.c) && heightAt(at) && checkAt(S, G.sel.r, G.sel.c)?.rule.kind === "list") arrow(X(G.sel.c), Y(at), colW(G.sel.c), heightAt(at));
      for (let p = p1; p <= p2; p++) for (let c = c1, r = rowAt(p); c <= c2; c++) {
        if (!cells[addr(r, c)]?.note || !colW(c) || !heightAt(p)) continue;
        const g = mergeAt(S, r, c), x = X(g ? g.c2 : c) + colW(g ? g.c2 : c) - (talked.has(`${r} ${c}`) ? 9 : 0), y = Y(p);
        ctx.fillStyle = theme.muted;
        ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 6); ctx.closePath(); ctx.fill();
      }
      // comments: a mark in the cell's corner
      for (const [k, st] of comments) {
        const [r, c] = k;
        const p = placeOf(r);
        if (p < p1 || p > p2 || c < c1 || c > c2) continue;
        const x = X(c) + colW(c), y = Y(p);
        ctx.fillStyle = st === "agent" ? css("--agent") || "#7b61ff" : theme.comment;
        ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 7); ctx.closePath(); ctx.fill();
      }
      // a total that leaves something out without a word (text it skips, an amount of the other sign it nets): a small
      // ring at its top left, worked out after the drawing for the formulas in view. So has a formula that counts 1,21 as
      // two numbers (commaMeant), which its card says
      const dec = loc(G.model.book.locale).dec;
      for (let p = p1; p <= p2; p++) for (let c = c1, r = rowAt(p); c <= c2; c++) {
        if (!cells[addr(r, c)]?.f || !colW(c) || !heightAt(p)) continue;
        const o = G.engine.leftOutKnown?.(sid, r, c);
        if (o === undefined) loWait.push([sid, r, c]);
        if (!o && !commaMeant(cells[addr(r, c)].f, dec)) continue;
        ctx.strokeStyle = theme.comment; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(X(c) + 5.5, Y(p) + 5.5, 3, 0, Math.PI * 2); ctx.stroke();
      }
      // the cells a fix after an import changed (viewer/sheet-tidy-line.js): a quiet mark in the bottom-left corner
      for (const [r, c] of G.tidyMarks?.() || []) {
        const p = placeOf(r);
        if (p < p1 || p > p2 || c < c1 || c > c2 || !colW(c)) continue;
        const x = X(c), y = Y(p) + heightAt(p);
        ctx.fillStyle = theme.accent;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 6, y); ctx.lineTo(x, y - 6); ctx.closePath(); ctx.fill();
      }
      drawSelection(P, X, Y);
      ctx.restore();
    }

    // frozen dividers
    if (L.fr) { ctx.fillStyle = theme.lineStrong; ctx.fillRect(0, HH + L.frH - 1, W, 2); }
    if (L.fc) { ctx.fillStyle = theme.lineStrong; ctx.fillRect(HW + L.fcW - 1, 0, 2, H); }
    drawHeaders(sx, sy);
    if (loWait.length && !loTimer) {
      const list = loWait.splice(0);
      loTimer = setTimeout(() => { loTimer = 0; const t = performance.now(); for (const [sid, r, c] of list) { G.engine.leftOut?.(sid, r, c); if (performance.now() - t > 40) break; } schedule(); }, 30);
    }
    loWait.length = 0;
    G.afterDraw?.();
  }

  function drawFilterMark(x, y, color, on) {
    ctx.strokeStyle = color; ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y - 3.5); ctx.lineTo(x + 9, y - 3.5);
    ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y);
    ctx.moveTo(x + 3.5, y + 3.5); ctx.lineTo(x + 5.5, y + 3.5);
    ctx.stroke();
    if (on) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + 10, y - 5, 2.2, 0, Math.PI * 2); ctx.fill(); }
  }

  // ---------- conditional formats

  // worked out once for the sheet as it is: 40,000 rows of a scale gone through at every scroll took its time
  let cfHeld = null;
  function prepCf(S) {
    if (!S.cf?.length) return [];
    const key = [S.cf, G.sid, G.engine, G.engine.stamp?.()];
    if (!cfHeld || cfHeld.key.some((x, i) => x !== key[i])) cfHeld = { key, rules: prepareRules(S, { value: (r, c) => G.engine.value(G.sid, r, c), bounds: G.engine.bounds(G.sid) }) };
    return cfHeld.rules;
  }
  // A rule's formula for a cell, worked out once a paint: the fill and the words' colour both asked for it, so a formula
  // of one's own reading a whole column (=COUNTIF($B$1:$B$100000,$B1)>1 over 200,000 cells) took twice its time, a second
  // a scroll.
  function onePaint(cfs, t, r, c, all = false) {
    const memo = cfs.memo || (cfs.memo = new Map()), k = `${r},${c}${all ? "," : ""}\u0000${t}`;
    if (memo.has(k)) return memo.get(k);
    const v = G.engine.evalText(t, G.sid, r, c, all);
    memo.set(k, v);
    return v;
  }
  function arrow(x, y, w, h) {
    const ax = x + w - 12, ay = y + h / 2;
    ctx.strokeStyle = theme.faint; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(ax - 3.5, ay - 1.75); ctx.lineTo(ax, ay + 1.75); ctx.lineTo(ax + 3.5, ay - 1.75); ctx.stroke();
  }
  function cfOf(cfs, r, c) {
    const memo = cfs.looks || (cfs.looks = new Map()), k = r * MAX_COLS + c;
    let look = memo.get(k);
    if (look === undefined) { look = lookOf(cfs, r, c, { value: (rr, cc) => G.engine.value(G.sid, rr, cc), evalAt: (t, rr, cc) => onePaint(cfs, t, rr, cc), text: () => G.engine.show(G.sid, r, c).text, mix }); memo.set(k, look); }
    return look;
  }
  // white to our accent, a little lighter in dark mode
  function mix(t) {
    t = Math.max(0, Math.min(1, t));
    const a = theme.dark ? [27, 36, 57] : [255, 255, 255], b = theme.dark ? [80, 120, 240] : [111, 147, 255];
    const k = 0.15 + 0.7 * t;
    return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(",")})`;
  }

  function fillOf(S, cell, r, c, cfs, tables) {
    const cf = cfs.length ? cfOf(cfs, r, c) : null;
    if (cf?.fill) return hue(cf.fill);
    const f = cell ? cell.s?.fill : S.cols?.[colName(c)]?.look?.s?.fill;      // an empty cell: its column's look
    if (f) return hue(f);
    for (const { t, g } of tables) {
      if (c < g.c1 || c > g.c2 || r < g.r1 || r > g.r2) continue;
      const head = t.header !== false && r === g.r1, own = t.look && (head ? t.look.head : striped(t, g, r) ? t.look.band || t.look.body : t.look.body);
      if (own) return own;
      if (head && !t.look) return theme.head;
    }
    return null;
  }
  // whether a row of a table with colours of its own is one of the darker ones: every other row, of those that show
  function striped(t, g, r) {
    const all = L.stripes ||= new Map();
    let rows = all.get(t.id);
    if (!rows) {
      all.set(t.id, rows = new Set());
      for (let p = g.r1 + (t.header !== false ? 1 : 0), k = 0; p <= Math.min(g.r2, L.nRows - 1); p++) if (heightAt(p) && !(k++ % 2)) rows.add(rowAt(p));
    }
    return rows.has(r);
  }

  // ---------- one cell

  // a cell the words beside it may run over
  const emptyAt = (S, sid, r, c) => !G.engine.show(sid, r, c).text && !S.cells[addr(r, c)]?.type && !mergeAt(S, r, c);
  // the lines of a patterned fill over the plain colour it comes down to, or a gradient in its place (sheet-looks.js)
  function drawPattern(s, x, y, w, h) {
    const p = patOf(s);
    if (!p) return;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    if (p.stops) {
      const a = (p.deg * Math.PI) / 180, cx = x + w / 2, cy = y + h / 2, l = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
      const g = ctx.createLinearGradient(cx - Math.cos(a) * l, cy - Math.sin(a) * l, cx + Math.cos(a) * l, cy + Math.sin(a) * l);
      for (const [at, c] of p.stops) g.addColorStop(at, hue(c));
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    } else {
      const lines = hatchOf(p.kind);
      if (lines.length) { ctx.fillStyle = hue(p.bg); ctx.fillRect(x, y, w, h); ctx.strokeStyle = hue(p.fg); }
      // (from the sheet's own corner, so the lines of cells beside each other run on)
      for (const { turn, wide, apart } of lines) {
        ctx.lineWidth = wide; ctx.beginPath();
        if (turn === 0) for (let v = Math.ceil(y / apart) * apart; v < y + h; v += apart) { ctx.moveTo(x, v); ctx.lineTo(x + w, v); }
        else if (turn === 90) for (let v = Math.ceil(x / apart) * apart; v < x + w; v += apart) { ctx.moveTo(v, y); ctx.lineTo(v, y + h); }
        else { const d = apart * Math.SQRT2 * 1.2, up = turn < 0; for (let v = Math.floor((up ? x + y : x - y - h) / d) * d; v < (up ? x + w + y + h : x + w - y); v += d) { if (up) { ctx.moveTo(v - y, y); ctx.lineTo(v - y - h, y + h); } else { ctx.moveTo(v + y, y); ctx.lineTo(v + y + h, y + h); } } }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  // Words in pieces of their own look (sheet-looks.js runsOf), or raised or lowered: [{t, from, st}] of a line that begins
  // at from in the cell's words. The line's own font and colour are the cell's.
  function piecesOf(runs, st, line, from) {
    const out = [];
    let at = 0;
    for (const { t, ...own } of runs) { const a = Math.max(from, at), b = Math.min(from + line.length, at + t.length); if (b > a) out.push({ t: line.slice(a - from, b - from), st: { ...st, ...own } }); at += t.length; }
    return out;
  }
  const pieceFont = (s) => fontOf(s.vs ? { ...s, size: (Number(s.size) || 10) * 0.68 } : s);
  function widthOf(runs, st, line, from) {
    if (!runs) return ctx.measureText(line).width;
    const was = ctx.font;
    let n = 0;
    for (const p of piecesOf(runs, st, line, from)) { ctx.font = pieceFont(p.st); n += ctx.measureText(p.t).width; }
    ctx.font = was;
    return n;
  }
  // under: what the cell is filled with, for the colours in dark mode
  function drawPieces(runs, st, line, from, align, tx, ty, under) {
    const was = [ctx.font, ctx.fillStyle, ctx.textAlign], wide = widthOf(runs, st, line, from);
    let x = align === "left" ? tx : align === "right" ? tx - wide : tx - wide / 2;
    ctx.textAlign = "left";
    for (const p of piecesOf(runs, st, line, from)) {
      const size = ((Number(p.st.size) || 10) * 4) / 3, given = p.st.color && p.st.color !== st.color ? hue(p.st.color) : null, y = ty + (p.st.vs === "super" ? -size * 0.33 : p.st.vs === "sub" ? size * 0.14 : 0);
      ctx.font = pieceFont(p.st); ctx.fillStyle = given ? (theme.dark ? inkOn(given, theme.ink, under, theme.bg) : given) : was[1];
      ctx.fillText(p.t, x, y);
      decorate(p.st, p.t, "left", x, 0, 0, y);
      x += ctx.measureText(p.t).width;
    }
    [ctx.font, ctx.fillStyle, ctx.textAlign] = was;
  }

  function drawCell(S, sid, r, c, x, y, w, h, cfs, tables, merged) {
    const cell = S.cells[addr(r, c)];
    let st = cell?.s || {};
    const type = cell?.type;
    let pad = 5;
    if (type === "checkbox") {
      const v = G.engine.value(sid, r, c) === true;
      const s = 13, bx = x + (st.al === "left" ? pad : st.al === "right" ? w - s - pad : (w - s) / 2), by = y + (h - s) / 2;
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = v ? theme.accent : theme.faint;
      ctx.fillStyle = v ? theme.accent : "transparent";
      roundRect(bx, by, s, s, 3);
      if (v) ctx.fill();
      ctx.stroke();
      if (v) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(bx + 3, by + 6.8); ctx.lineTo(bx + 5.6, by + 9.3); ctx.lineTo(bx + 10.2, by + 3.8); ctx.stroke(); }
      return;
    }
    let shown = G.engine.show(sid, r, c);
    if (G.showFormulas && cell?.f) shown = { text: cell.f, value: cell.f };
    let text = shown.text;
    if (!text && type !== "dropdown") return;
    const cf = cfs.length ? cfOf(cfs, r, c) : null;
    if (cf && (cf.b || cf.i || cf.u || cf.st)) st = { ...st, ...(cf.b ? { b: true } : {}), ...(cf.i ? { i: true } : {}), ...(cf.u ? { u: true } : {}), ...(cf.st ? { st: true } : {}) };
    // a link looks like one, unless the cell has a colour of its own (from Excel it brings its blue and its line along)
    const linked = !!cell && !type && (!!cell.link || isLinkFormula(cell.f) || (typeof shown.value === "string" && shown.value.length < 2000 && !!webHref(shown.value)));
    if (linked && !st.color && !shown.error) st = { ...st, u: true, color: theme.accent };
    if (cf?.bar) drawBar(cf.bar, x, y, w, h);
    if (cf?.icon) drawIcon(cf.icon, x + 4, y + h / 2 - 6, 12);
    if (cf?.only) return;
    const inHead = tables.find(({ t, g }) => t.header !== false && r === g.r1 && c >= g.c1 && c <= g.c2)?.t, inTableHead = !st.color && inHead;
    ctx.font = fontOf((shown.bold || inHead?.look) && !st.b ? { ...st, b: true } : st);
    const given = hue(cf?.color || shown.color || st.color) || (inTableHead && inHead.look?.ink) || null, plain = shown.error ? theme.danger : inTableHead && !inHead.look ? theme.muted : theme.ink;
    const under = theme.dark ? fillOf(S, cell, r, c, cfs, tables) : null;      // (a workbook's colours are picked for white paper: viewer/sheet-ink.js)
    ctx.fillStyle = theme.dark ? inkOn(given, plain, under, theme.bg) : given || plain;
    if (type === "dropdown" || type === "person") {
      // an empty one: its arrow, so it shows it has a list (a click on it opens the list)
      if (!text && type === "dropdown") { arrow(x, y, w, h); return; }
      const opt = (cell.options || []).find((o) => o.label === text);
      const color = type === "person" ? null : opt?.color || null;
      const tw = Math.min(w - 2 * pad - 4, ctx.measureText(text).width + (type === "person" ? 26 : 16));
      const cw = Math.max(18, tw), side = st.al || (typeof shown.value === "number" ? "right" : "left");
      const cx = side === "right" ? x + w - cw - pad + 1 : side === "center" ? x + (w - cw) / 2 : x + pad - 1, cy = st.va === "top" ? y + Math.min(3, (h - 18) / 2) : y + (h - 18) / 2;
      roundRect(cx, cy, cw, 18, 9);
      const pale = under && inkOn(null, theme.ink, under, theme.bg) !== theme.ink;       // on a light fill: a pill as on a light page
      ctx.fillStyle = pale ? hexA(color || "#1b2333", color ? 0.22 : 0.08) : color ? chipBg(color) : theme.tint;
      ctx.fill();
      if (type === "person") {
        ctx.fillStyle = theme.accent; ctx.beginPath(); ctx.arc(cx + 9, cy + 9, 6.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.font = `600 8.5px "Public Sans", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText((text.trim()[0] || "?").toUpperCase(), cx + 9, cy + 9.5);
        ctx.font = fontOf(st);
      }
      ctx.fillStyle = pale ? (color ? darken(color) : inkOn(null, theme.ink, under, theme.bg)) : color ? chipInk(color) : theme.ink;
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.save(); ctx.beginPath(); ctx.rect(cx, cy, cw, 18); ctx.clip();
      ctx.fillText(text, cx + (type === "person" ? 19 : 7), cy + 9.5);
      ctx.restore();
      return;
    }
    const isNum = typeof shown.value === "number" && !shown.error;
    const align = st.al || (shown.error || typeof shown.value === "boolean" ? "center" : isNum ? "right" : "left");
    if (cf?.icon && align === "left") pad = 20;       // beside its icon
    const va = st.va || "bottom";
    ctx.textBaseline = "alphabetic";
    const size = ((Number(st.size) || 10) * 4) / 3;
    if (st.ro) { drawTurned(st, text, align === "left" && !st.al ? "center" : align, va, size, x, y, w, h, pad); return; }
    // (in from its side: the room on that side is smaller, the words end where they did)
    const inn = align === "center" ? 0 : Math.min((Number(st.in) || 0) * INDENT, Math.max(0, w - 2 * pad - 8));
    if (inn) { w -= inn; if (align === "left") x += inn; }
    // a table's header: its words end where the filter mark begins
    const mark = tables.some(({ t, g }) => t.header !== false && r === g.r1 && c >= g.c1 && c <= g.c2 && !quietTable(t, S)) && w > 40 ? 16 : 0;
    // words in pieces of their own look; one raised or lowered as a whole is one such piece
    const runs = typeof shown.value === "string" && !shown.error ? (!cell?.f && cell?.rt && runsOf(cell, text)) || (st.vs ? [{ t: text }] : null) : null;
    const wide = runs ? (line, from) => widthOf(runs, st, line, from) : undefined;
    // centred across the cells beside it that are left empty for that
    if (st.ac && align === "center" && !merged) {
      let cc = c + 1;
      for (; cc < L.nCols && S.cells[addr(r, cc)]?.s?.ac && emptyAt(S, sid, r, cc); cc++) {
        ctx.save(); ctx.fillStyle = fillOf(S, S.cells[addr(r, cc - 1)], r, cc - 1, cfs, tables) || theme.bg; ctx.fillRect(Math.round(x + w) - 1, y, 1, h - 1); ctx.restore();
        w += colW(cc);
      }
    }
    if (st.wrap === "wrap") {
      const wrapped = (width) => wrapAt(text, width, wide);
      let lines = wrapped(w - 2 * pad), lh = size * 1.3;
      // (a row as high as Excel made it for its smaller lines: a little closer together before one is cut off)
      if (lines.length > 1 && lines.length * lh > h - 3) lh = Math.max(size * 1.15, (h - 3) / lines.length);
      if (mark) { const beside = wrapped(w - 2 * pad - mark); if (beside.length * lh <= h) { lines = beside; w -= mark; } }
      const total = lines.length * lh;
      let ty = va === "top" ? y + size + 3 : va === "middle" ? y + (h - total) / 2 + size : y + h - total + size - 4;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w - 1, h - 1); ctx.clip();
      ctx.textAlign = align;
      lines.forEach(({ t: line, from }, i) => {
        const tx = align === "left" ? x + pad : align === "right" ? x + w - pad : x + w / 2;
        // set out to both sides: every line but the last
        const words = (st.jy === "justify" && i < lines.length - 1 && text[from + line.length] !== "\n") || st.jy === "distributed" ? line.split(/\s+/).filter(Boolean) : [];
        if (words.length > 1 && !runs) {
          const room = (w - 2 * pad - words.reduce((n, t) => n + ctx.measureText(t).width, 0)) / (words.length - 1);
          ctx.textAlign = "left";
          for (let k = 0, at = x + pad; k < words.length; k++) { ctx.fillText(words[k], at, ty); at += ctx.measureText(words[k]).width + room; }
          ctx.textAlign = align;
        } else if (runs) drawPieces(runs, st, line, from, align, tx, ty, under);
        else { ctx.fillText(line, tx, ty); decorate(st, line, align, x, w, pad, ty); }
        ty += lh;
      });
      ctx.restore();
      return;
    }
    const ty = va === "top" ? y + size + 3 : va === "middle" ? y + h / 2 + size * 0.36 : y + h - 6;
    if (st.jy === "fill" && text && !runs) { const one = ctx.measureText(text).width; if (one > 0) text = text.repeat(Math.max(1, Math.min(500, Math.floor((w - 2 * pad) / one)))); }
    let tw = runs ? wide(text, 0) : ctx.measureText(text).width;
    if (tw + 2 * pad + mark > w) w -= mark;
    let clipW = w - 1;
    // run over the empty cells beside it, as in any spreadsheet: to the right, a text put right to the left, one in the
    // middle to both sides; the lines between those cells don't show through the words
    let lw = 0;
    if (tw > w - 2 * pad && !["clip", "shrink"].includes(st.wrap) && !st.jy && !(st.ac && align === "center") && typeof shown.value === "string" && !shown.error && !merged && (!mark || align === "right")) {
      const over = tw + 2 * pad - w;
      const run = (d, need) => {
        let got = 0;
        for (let cc = c + d; got < need && cc >= 0 && cc < L.nCols && Math.abs(cc - c) <= 200 && emptyAt(S, sid, r, cc); cc += d) {
          const x0 = d > 0 ? x + w + got : x - got, k = d > 0 ? cc - 1 : cc;
          ctx.save(); ctx.fillStyle = fillOf(S, S.cells[addr(r, k)], r, k, cfs, tables) || theme.bg; ctx.fillRect(Math.round(x0) - 1, y, 1, h - 1); ctx.restore();
          got += colW(cc);
        }
        return got;
      };
      if (align === "right") lw = run(-1, over);
      else if (align === "center") { lw = run(-1, over / 2); clipW += run(1, over / 2); }
      else clipW += run(1, over);
    }
    // in General format a long number loses decimals to fit, as in any spreadsheet
    if (isNum && tw > w - 2 * pad && (!shown.fmt || shown.fmt === "General") && !Number.isInteger(shown.value) && Math.abs(shown.value) < 1e15) {
      for (let d = 9; d >= 0; d--) { const t2 = String(Number(shown.value.toFixed(d))); if (ctx.measureText(t2).width <= w - 2 * pad) { text = t2; tw = ctx.measureText(t2).width; break; } }
    }
    // still too wide: a little smaller, else short ("€ 1.2M"), never ### (viewer/sheet-fit.js)
    let scaled = null;
    if (st.wrap === "shrink" && tw > w - 2 * pad && !runs) {
      scaled = ctx.font; const k = Math.max(0.1, (w - 2 * pad) / tw);
      ctx.font = ctx.font.replace(/([\d.]+)px/, (m, n) => `${(Number(n) * k).toFixed(2)}px`); tw = ctx.measureText(text).width;
    } else if (isNum && tw > w - 2 * pad && !st.wrap) {
      const f = fitNumber(text, shown.value, w - 2 * pad, (t) => ctx.measureText(t).width, { locale: G.model.book?.locale || "en-US", date: isDateFormat(shown.fmt) });
      text = f.text;
      if (f.scale < 1) { scaled = ctx.font; ctx.font = ctx.font.replace(/([\d.]+)px/, (m, n) => `${(Number(n) * f.scale).toFixed(2)}px`); }
      tw = ctx.measureText(text).width;
    }
    ctx.save(); ctx.beginPath(); ctx.rect(x - lw, y, clipW + lw, h - 1); ctx.clip();
    ctx.textAlign = align;
    const tx = align === "left" ? x + pad : align === "right" ? x + w - pad : x + w / 2;
    // an accounting format: its sign at the left of the cell, its number at the right
    const gap = shown.gap > 0 && text === shown.text && !scaled ? shown.gap : 0;
    if (runs) drawPieces(runs, st, text, 0, align, tx, ty, under);
    else if (gap) {
      const a = text.slice(0, gap).trimEnd(), b = text.slice(gap);
      ctx.textAlign = "left"; ctx.fillText(a, x + pad, ty); ctx.textAlign = "right"; ctx.fillText(b, x + w - pad, ty);
    } else ctx.fillText(text, tx, ty);
    if (!runs) decorate(st, text, align, x, w, pad, ty, isNum);
    ctx.restore();
    if (scaled) ctx.font = scaled;
  }
  // words turned in their cell: st.ro degrees to the left (90 reads upwards), to the right below 0; 255 has the letters
  // under each other. They start at the edge the cell's words stand on (the bottom, unless it says otherwise).
  function drawTurned(st, text, align, va, size, x, y, w, h, pad) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w - 1, h - 1); ctx.clip();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const lines = String(text).split("\n"), lh = size * 1.25;
    if (st.ro === STACKED) {
      const letters = [...String(text).replace(/\n/g, " ")], high = letters.length * lh, cx = align === "left" ? x + pad + size / 2 : align === "right" ? x + w - pad - size / 2 : x + w / 2;
      let ty = va === "top" ? y + 3 + lh / 2 : va === "middle" ? y + Math.max(3, (h - high) / 2) + lh / 2 : y + Math.max(3, h - high - 3) + lh / 2;
      for (const l of letters) { ctx.fillText(l, cx, ty); ty += lh; }
    } else {
      const a = (st.ro * Math.PI) / 180, long = Math.max(...lines.map((l) => ctx.measureText(l).width)), thick = lines.length * lh;
      const bw = Math.abs(Math.cos(a)) * long + Math.abs(Math.sin(a)) * thick, bh = Math.abs(Math.sin(a)) * long + Math.abs(Math.cos(a)) * thick;
      const cx = align === "left" ? x + pad + bw / 2 : align === "right" ? x + w - pad - bw / 2 : x + w / 2;
      // (too long for the cell: from its start)
      const cy = bh > h - 6 ? (st.ro > 0 ? y + h - 4 - bh / 2 : y + 4 + bh / 2) : va === "top" ? y + 4 + bh / 2 : va === "middle" ? y + h / 2 : y + h - 4 - bh / 2;
      ctx.translate(cx, cy); ctx.rotate(-a);
      lines.forEach((l, i) => { const ty = (i - (lines.length - 1) / 2) * lh; ctx.fillText(l, 0, ty); if (st.u || st.st) { const lw = ctx.measureText(l).width; ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; for (const dy of [st.u ? size * 0.45 : null, st.st ? 0 : null]) if (dy != null) { ctx.beginPath(); ctx.moveTo(-lw / 2, ty + dy); ctx.lineTo(lw / 2, ty + dy); ctx.stroke(); } } });
    }
    ctx.restore();
  }
  // a bar rule's bar, under the number
  function drawBar(b, x, y, w, h) {
    const x0 = x + 2, room = w - 5;
    if (b.to > b.from) { ctx.fillStyle = hexA(b.color, theme.dark ? 0.55 : 0.5); ctx.fillRect(x0 + b.from * room, y + 3, Math.max(1, (b.to - b.from) * room), h - 7); }
  }
  // an icon rule's picture (viewer/sheet-cf.js ICON_SETS), s high and wide from x, y
  function drawIcon(k, x, y, s) {
    const cx = x + s / 2, cy = y + s / 2, R = s / 2, poly = (...p) => { ctx.beginPath(); for (let i = 0; i < p.length; i += 2) ctx[i ? "lineTo" : "moveTo"](cx + p[i] * R, cy + p[i + 1] * R); ctx.closePath(); ctx.fill(); };
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = k.color; ctx.lineWidth = 1.6; ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (k.turn) { ctx.translate(cx, cy); ctx.rotate((k.turn * Math.PI) / 180); ctx.translate(-cx, -cy); }
    const line = (...p) => { ctx.beginPath(); for (let i = 0; i < p.length; i += 2) ctx[i ? "lineTo" : "moveTo"](cx + p[i] * R, cy + p[i + 1] * R); ctx.stroke(); };
    if (k.shape === "arrow") poly(-0.9, -0.3, 0.1, -0.3, 0.1, -0.85, 0.95, 0, 0.1, 0.85, 0.1, 0.3, -0.9, 0.3);
    else if (k.shape === "dot") { ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.fill(); }
    else if (k.shape === "diamond") poly(0, -0.95, 0.95, 0, 0, 0.95, -0.95, 0);
    else if (k.shape === "triangle") poly(0, -0.8, 0.9, 0.75, -0.9, 0.75);
    else if (k.shape === "dash") ctx.fillRect(cx - R * 0.85, cy - R * 0.2, R * 1.7, R * 0.4);
    else if (k.shape === "cross") { line(-0.6, -0.6, 0.6, 0.6); line(0.6, -0.6, -0.6, 0.6); }
    else if (k.shape === "tick") line(-0.7, 0.05, -0.2, 0.6, 0.7, -0.6);
    else if (k.shape === "mark") { line(0, -0.75, 0, 0.2); ctx.beginPath(); ctx.arc(cx, cy + R * 0.7, 1.1, 0, Math.PI * 2); ctx.fill(); }
    else if (k.shape === "flag") { line(-0.6, -0.9, -0.6, 0.9); poly(-0.6, -0.9, 0.8, -0.4, -0.6, 0.15); }
    else if (k.shape === "star") {
      const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 0.42 : 1; p.push(Math.cos(a) * q, Math.sin(a) * q); }
      if (k.part > 0) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, s * k.part, s); ctx.clip(); poly(...p); ctx.restore(); }
      ctx.lineWidth = 1; line(...p, p[0], p[1]);
    } else if (k.shape === "pie") {
      ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.stroke();
      if (k.part > 0) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R * 0.82, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k.part); ctx.closePath(); ctx.fill(); }
    } else if (k.shape === "steps") for (let i = 0; i < 4; i++) { ctx.globalAlpha = i < Math.round(k.part * 4) ? 1 : 0.25; const hh = (s * (i + 1)) / 4; ctx.fillRect(x + i * 3, y + s - hh, 2.2, hh); }
    else if (k.shape === "boxes") for (let i = 0; i < 4; i++) { ctx.globalAlpha = i < Math.round(k.part * 4) ? 1 : 0.25; ctx.fillRect(x + (i % 2) * 6, y + (i < 2 ? 6 : 0), 5, 5); }
    ctx.restore();
  }
  function decorate(st, text, align, x, w, pad, ty, number = false) {
    if (!st.u && !st.st) return;
    // (an accountant's line under a number goes from side to side)
    const across = st.u && number && /^acc/.test(st.uk || ""), tw = across ? w - 2 * pad : ctx.measureText(text).width, low = st.uk === "acc2" ? 2 : st.uk === "acc" ? 3.5 : 2.5;
    const left = across ? x + pad : align === "left" ? x + pad : align === "right" ? x + w - pad - tw : x + w / 2 - tw / 2;
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1;
    ctx.beginPath();
    if (st.u) for (const d of /^(double|acc2)$/.test(st.uk || "") ? [0, 2] : [0]) { ctx.moveTo(left, ty + low + d); ctx.lineTo(left + tw, ty + low + d); }
    if (st.st) { ctx.moveTo(left, ty - 4); ctx.lineTo(left + tw, ty - 4); }
    ctx.stroke();
  }
  const wrapLines = (text, width) => wrapAt(text, width).map((l) => l.t);
  // the lines of a text in this width, each with where it begins; wide(line, from): how wide, for one in pieces
  function wrapAt(text, width, wide = (line) => ctx.measureText(line).width) {
    const out = [];
    let at = 0;
    for (const para of String(text).split("\n")) {
      let line = "", from = at, p = at;
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (line && wide(next, from) > width) { out.push({ t: line.trimEnd(), from }); line = word.trimStart(); from = p + word.length - line.length; }
        else line = next;
        p += word.length;
      }
      out.push({ t: line, from });
      at += para.length + 1;
    }
    return out;
  }
  function roundRect(x, y, w, h, rr) {
    ctx.beginPath();
    ctx.moveTo(x + rr, y); ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath();
  }
  const chipBg = (c) => (theme.dark ? hexA(c, 0.28) : hexA(c, 0.18));
  const chipInk = (c) => (theme.dark ? "#e5ebf9" : darken(c));
  function hexA(c, a) { const m = /^#?([0-9a-f]{6})$/i.exec(c); if (!m) return c; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  function darken(c) { const m = /^#?([0-9a-f]{6})$/i.exec(c); if (!m) return theme.ink; const n = parseInt(m[1], 16); return `rgb(${[(n >> 16), (n >> 8) & 255, n & 255].map((x) => Math.round(x * 0.55)).join(",")})`; }

  // ---------- selection, references being typed, the copy outline, the fill preview

  function drawSelection(P, X, Y) {
    const sel = G.sel;
    if (!sel) return;
    const boxesOfRange = (g) => partsOf(g).map(placesBox);
    const placesBox = (g) => {
      const x = X(g.c1), y = Y(g.r1);
      return { x, y, w: X(Math.min(g.c2 + 1, L.nCols)) - x, h: Y(Math.min(g.r2 + 1, L.nRows)) - y };
    };
    // the ranges a formula being typed names
    for (const ref of G.typedRefs?.() || []) for (const b of boxesOfRange(ref.g)) {
      ctx.fillStyle = hexA(ref.color, 0.1); ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = ref.color; ctx.lineWidth = 2; ctx.setLineDash(ref.dashed ? [5, 3] : []);
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 2, b.h - 2); ctx.setLineDash([]);
    }
    if (!G.editing || !G.editing.formula) {
      for (const g of sel.ranges) for (const b of boxesOfRange(g)) {
        if (g.r1 !== g.r2 || g.c1 !== g.c2 || sel.ranges.length > 1) { ctx.fillStyle = hexA(theme.accent, theme.dark ? 0.18 : 0.1); ctx.fillRect(b.x, b.y, b.w, b.h); }
        ctx.strokeStyle = theme.accent; ctx.lineWidth = 1; ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      }
    }
    // the current cell
    const m = mergeAt(G.sheet(), sel.r, sel.c);
    const cg = m || { r1: sel.r, c1: sel.c, r2: sel.r, c2: sel.c };
    const cb = boxesOfRange(cg)[0];
    if (!(G.editing && G.editing.inCell)) {
      ctx.strokeStyle = theme.accent; ctx.lineWidth = 2;
      ctx.strokeRect(cb.x + 0.5, cb.y + 0.5, cb.w - 2, cb.h - 2);
    }
    // a spill's area
    const sp = G.engine.spillAt(G.sid, sel.r, sel.c) || (G.engine.isSpill(G.sid, sel.r, sel.c) ? { r: sel.r, c: sel.c } : null);
    if (sp) {
      const anchor = G.engine.isSpill(G.sid, sp.r, sp.c);
      if (anchor) {
        let r2 = sp.r, c2 = sp.c;
        while (r2 + 1 < L.nRows && G.engine.spillAt(G.sid, r2 + 1, sp.c)?.r === sp.r) r2++;
        while (c2 + 1 < L.nCols && G.engine.spillAt(G.sid, sp.r, c2 + 1)?.c === sp.c) c2++;
        ctx.strokeStyle = theme.accent; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        for (const b of boxesOfRange({ r1: sp.r, c1: sp.c, r2, c2 })) ctx.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3);
        ctx.setLineDash([]);
      }
    }
    // the fill handle and its preview
    const at = G.fillHandle?.();
    if (at) {
      const b = placesBox(at);
      ctx.fillStyle = theme.accent; ctx.strokeStyle = theme.bg; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(b.x + b.w - 1, b.y + b.h - 1, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (G.fillTo) {
      const b = placesBox(G.fillTo);
      ctx.strokeStyle = theme.faint; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1); ctx.setLineDash([]);
    }
    if (G.copied && G.copied.sid === G.sid) {
      ctx.strokeStyle = theme.accent; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -((Date.now() / 60) % 9);
      for (const x of G.copied.gs || [G.copied.g]) for (const b of boxesOfRange(x)) ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
  }

  // ---------- headers

  function drawHeaders(sx, sy) {
    const sel = G.sel, VMh = G.versionMarks?.get(G.sid) || null;
    const selCols = new Set(), selRows = new Set();
    let fullC = new Set(), fullR = new Set();
    if (sel) for (const g of sel.ranges) {
      for (let c = g.c1; c <= Math.min(g.c2, L.nCols - 1); c++) { selCols.add(c); if (g.r1 === 0 && g.r2 >= MAX_ROWS - 1) fullC.add(c); }
      for (let r = g.r1; r <= Math.min(g.r2, L.nRows - 1); r++) { selRows.add(r); if (g.c1 === 0 && g.c2 >= MAX_COLS - 1) fullR.add(r); }
    }
    ctx.font = `500 11.5px "Public Sans", system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    // column letters
    ctx.save();
    ctx.beginPath(); ctx.rect(HW, 0, W - HW, HH); ctx.clip();
    ctx.fillStyle = theme.head; ctx.fillRect(HW, 0, W - HW, HH);
    // each pane's letters cut to the pane: a column half under the frozen ones shows no letter over theirs
    const cRanges = [];
    if (L.fc) cRanges.push([0, L.fc - 1, HW, HW, HW + L.fcW]);
    cRanges.push([Math.max(L.fc, find(L.colX, L.nCols, sx + L.fcW)), find(L.colX, L.nCols, sx + W - HW), HW - sx, HW + L.fcW, W]);
    for (const [c1, c2, ox, x1, x2] of cRanges) {
      ctx.save(); ctx.beginPath(); ctx.rect(x1, 0, Math.max(0, x2 - x1), HH); ctx.clip();
      for (let c = c1; c <= c2; c++) {
        const x = ox + L.colX[c], w = colW(c);
        if (c >= L.fc && x + w < HW + L.fcW) continue;
        if (!w) { ctx.fillStyle = theme.faint; ctx.fillRect(x - 2, HH - 7, 4, 4); continue; }
        if (selCols.has(c)) { ctx.fillStyle = fullC.has(c) ? theme.accent : theme.headSel; ctx.fillRect(x, 0, w, HH); }
        const vk = VMh?.cols.get(c); if (vk) { ctx.fillStyle = MARK_LINE[vk]; ctx.fillRect(x, HH - 3, w, 3); }
        ctx.fillStyle = fullC.has(c) ? "#fff" : selCols.has(c) ? theme.accent : theme.muted;
        ctx.fillText(colName(c), x + w / 2, HH / 2 + 0.5);
        ctx.fillStyle = theme.line; ctx.fillRect(Math.round(x + w) - 1, 4, 1, HH - 8);
      }
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = theme.line; ctx.fillRect(0, HH - 1, W, 1);
    // row numbers
    ctx.save();
    ctx.beginPath(); ctx.rect(0, HH, HW, H - HH); ctx.clip();
    ctx.fillStyle = theme.head; ctx.fillRect(0, HH, HW, H - HH);
    // each pane's numbers cut to the pane: a row half under the frozen ones shows no number over theirs
    const rRanges = [];
    if (L.fr) rRanges.push([0, L.fr - 1, HH, HH, HH + L.frH]);
    rRanges.push([Math.max(L.fr, find(L.rowY, L.nRows, sy + L.frH)), find(L.rowY, L.nRows, sy + H - HH), HH - sy, HH + L.frH, H]);
    const filtered = G.filteredTables?.() || [];
    for (const [r1, r2, oy, y1, y2] of rRanges) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, y1, HW, Math.max(0, y2 - y1)); ctx.clip();
      for (let p = r1; p <= r2; p++) {
        const y = oy + L.rowY[p], h = heightAt(p), r = rowAt(p);
        if (p >= L.fr && y + h < HH + L.frH) continue;
        if (!h) { ctx.fillStyle = theme.faint; ctx.fillRect(HW - 8, y - 2, 4, 4); continue; }
        if (selRows.has(r)) { ctx.fillStyle = fullR.has(r) ? theme.accent : theme.headSel; ctx.fillRect(0, y, HW, h); }
        const vk = VMh?.rows.get(r); if (vk) { ctx.fillStyle = MARK_LINE[vk]; ctx.fillRect(0, y, 3, h); }
        const inFilter = filtered.some((g) => r > g.r1 && r <= g.r2);
        ctx.fillStyle = fullR.has(r) ? "#fff" : selRows.has(r) ? theme.accent : inFilter ? theme.accent : theme.muted;
        ctx.fillText(String(r + 1), HW / 2, y + h / 2 + 0.5);
        ctx.fillStyle = theme.line; ctx.fillRect(4, Math.round(y + h) - 1, HW - 8, 1);
      }
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = theme.line; ctx.fillRect(HW - 1, 0, 1, H);
    ctx.fillStyle = theme.head; ctx.fillRect(0, 0, HW - 1, HH - 1);
    // the corner: select all
    ctx.fillStyle = theme.faint; ctx.beginPath(); ctx.moveTo(HW - 6, HH - 13); ctx.lineTo(HW - 6, HH - 6); ctx.lineTo(HW - 13, HH - 6); ctx.closePath(); ctx.fill();
  }

  // the widest text in a column, for a double-click on its edge; nums: only the numbers (text may run over)
  function fitWidth(c, nums = false) {
    const S = G.sheet();
    const b = G.engine.bounds(G.sid);
    let w = 30;
    for (let r = 0; r < Math.min(b.rows, 5000); r++) {
      if (nums && typeof G.engine.value(G.sid, r, c) !== "number") continue;
      const cell = S.cells[addr(r, c)];
      const t = G.engine.show(G.sid, r, c).text;
      if (!t) continue;
      ctx.font = fontOf(cell?.s);
      w = Math.max(w, ctx.measureText(t).width + (cell?.type === "dropdown" || cell?.type === "person" ? 34 : 14));
    }
    return Math.min(600, Math.ceil(w));
  }
  // Rows as high as the wrapped text in them needs: Map(row -> its height from now on, null: the default), only the rows
  // that aren't already. rows: [[r1, r2], ...] the ones asked about; cols: the ones with wrapped text in these columns.
  // A height someone set by hand stays, unless all. Text over several merged rows is left out, as nobody could say which
  // of them grows; bigger letters count, so a row fitted to a title doesn't cut it.
  function fitRows({ rows = [], cols = [], all = false } = {}) {
    const S = G.sheet(), sizes = S.rows || {}, held = new Map(), hit = new Set(), out = new Map(), lines = new Map();
    const list = rows.length > 8 && !rows.some(([a, b]) => b - a > 1e5) ? new Set(rows.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))) : null;
    const asked = (r) => (list ? list.has(r) : rows.some(([a, b]) => r >= a && r <= b));
    const take = (a, cell) => {
      const wraps = cell?.s?.wrap === "wrap";
      if ((!wraps && !(Number(cell?.s?.size) > 13)) || ["dropdown", "person", "checkbox"].includes(cell.type)) return;
      const p = parseAddr(a), m = p && S.merges?.length ? mergeAt(S, p.r, p.c) : null;
      if (!p || (m && (m.r1 !== m.r2 || m.c1 !== p.c))) return;
      const c2 = m ? m.c2 : p.c;
      if (wraps && (asked(p.r) || cols.some(([x, y]) => p.c <= y && c2 >= x))) hit.add(p.r);
      if (held.has(p.r)) held.get(p.r).push([p.c, c2, cell]); else held.set(p.r, [[p.c, c2, cell]]);
    };
    const n = rows.reduce((k, [a, b]) => k + b - a + 1, 0), wide = G.engine.bounds(G.sid).cols;
    if (!cols.length && n * wide < 5000) { for (const [a, b] of rows) for (let r = a; r <= b; r++) for (let c = 0; c < wide; c++) { const x = addr(r, c); take(x, S.cells[x]); } }
    else for (const a in S.cells) take(a, S.cells[a]);
    const count = (text, w) => {
      const k = `${ctx.font} ${w} ${text}`;
      if (!lines.has(k)) lines.set(k, !text.includes("\n") && ctx.measureText(text).width <= w ? 1 : wrapLines(text, w).length);
      return lines.get(k);
    };
    const need = (r) => {
      let h = DEFAULT_H;
      for (const [c, c2, cell] of held.get(r) || []) {
        const shown = G.engine.show(G.sid, r, c), st = cell.s, text = String(shown.text ?? "");
        let w = 0;
        for (let i = c; i <= c2; i++) w += colW(i);
        if (!text || !w) continue;
        ctx.font = fontOf(shown.bold && !st.b ? { ...st, b: true } : st);
        const k = st.wrap === "wrap" ? count(text, w - 10) : 1;
        // one line fits the row as it is, up to letters of 13 (as for an Excel file, lib/xlsx.mjs)
        if (k > 1 || Number(st.size) > 13) h = Math.max(h, Math.ceil(k * ((Number(st.size) || 10) * 4 / 3) * 1.3 + 8));
      }
      return h > DEFAULT_H ? Math.min(2000, h) : null;
    };
    // (a row fitted before whose wrapped text is gone goes back down)
    for (const k in sizes) if (sizes[k].h != null && (sizes[k].fit || all) && asked(Number(k) - 1)) hit.add(Number(k) - 1);
    if (all) for (const r of held.keys()) if (asked(r)) hit.add(r);
    for (const r of hit) {
      const o = sizes[r + 1];
      if (o?.h != null && !o.fit && !all) continue;
      const h = need(r);
      if (h !== (o?.h ?? null) || (h != null && !o.fit)) out.set(r, h);
    }
    return out;
  }

  layout();
  resize();
  // ---------- zoom

  // The sheet bigger or smaller, the point px, py (screen pixels from the grid's top left) staying where it is.
  function zoomTo(z, px = cssW / 2, py = cssH / 2) {
    z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    if (!L || Math.abs(z - Z) < 0.001) return;
    const { sx, sy } = scrolled();
    const cx = px / Z - HW + sx, cy = py / Z - HH + sy;      // the sheet's point under it
    Z = z; W = cssW / Z; H = cssH / Z;
    over.style.clipPath = Z === 1 ? "" : `inset(${HH * Z}px 0 0 ${HW * Z}px)`;      // what lies over the cells ends at the headers, however big they are (sheet.css: at 1)
    spacer.style.width = (HW + L.colX[L.nCols] + 200) * Z + "px";
    spacer.style.height = (HH + L.rowY[L.nRows] + under()) * Z + "px";
    scroller.scrollLeft = Math.max(0, (HW + cx - px / Z) * Z);
    scroller.scrollTop = Math.max(0, (HH + cy - py / Z) * Z);
    draw();
    G.onScroll?.();
    G.onZoom?.(Z);
  }
  // Two fingers on the grid zoom about the point between them and move the sheet with them, as in a phone's sheets
  // app. Safari's own zoom of the whole page (bars and all) stays out of it; one finger still scrolls and taps.
  let pin = null;
  const mid = (e) => { const [a, b] = e.touches, r = canvas.getBoundingClientRect(); return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }; };
  scroller.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const m = mid(e);
    pin = { z: Z, d: m.d, x: m.x, y: m.y };
  }, { passive: false });
  scroller.addEventListener("touchmove", (e) => {
    if (!pin || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const m = mid(e);
    scroller.scrollLeft -= m.x - pin.x; scroller.scrollTop -= m.y - pin.y;
    pin.x = m.x; pin.y = m.y;
    zoomTo(pin.z * m.d / pin.d, m.x, m.y);
  }, { passive: false });
  for (const t of ["touchend", "touchcancel"]) scroller.addEventListener(t, (e) => { if (e.touches.length < 2) pin = null; });
  for (const t of ["gesturestart", "gesturechange"]) scroller.addEventListener(t, (e) => e.preventDefault(), { passive: false });

  return {
    canvas, scroller, over, layout, resize, draw, schedule, hit, cellBox, boxOf, boxesOf, placeBox, rowAt, placeOf, reveal, visibleRows, viewSize, fitWidth, fitRows,
    zoom: () => Z, zoomTo,
    get L() { return L; }, rowH, colW, readTheme, tableAt: (r, c) => tableAt(G.sheet(), r, c),
  };
}
