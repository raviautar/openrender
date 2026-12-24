// OpenRender: a tab of a sheet as a page to print (lib/sheets.mjs exportFile "print"); Chrome makes the PDF of it, as it
// does for a doc (lib/docs.mjs printPdf).
//
//   printPage(model, engine, sid, {title, only?, seen?}) -> {html, left}
//
// The cells as they show, with their look, merges and widths, and the colours their rules give; rows and columns hidden,
// or out of sight in a filter, stay out. It fits on one A4 page, upright or on its side, whichever shows it bigger; a tab
// that would be smaller than a third that way goes as wide as the page and over as many pages as it takes. left: what
// isn't on it ({what, why}), as an export says.

import { filteredRows, ruleLook, ruleHolds, totalsRow, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { parseRange, parseAddr, colName, addr } from "../viewer/sheet-formula.js";

const PAGE = { w: 718, h: 1047 };      // A4 at 96 px an inch, 10 mm off each side
const SMALLEST = 1 / 3;                 // smaller than this on one page can't be read: then it goes over more pages
const TOP = 30;                         // the line over the cells: the sheet's and the tab's names
const HEAD = { fill: "#eef2f9", color: "#5b6478" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const color = (c) => (typeof c === "string" && /^#[0-9a-f]{3,8}$|^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/i.test(c) ? c : null);

// white to the accent, as the grid draws a scale (viewer/sheet-grid.js mix) in light mode
const mix = (t) => { t = Math.max(0, Math.min(1, t)); const k = 0.15 + 0.7 * t, a = [255, 255, 255], b = [111, 147, 255]; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(",")})`; };

function rulesOf(S, sid, engine) {
  const out = [];
  for (const f of S.cf || []) {
    const g = parseRange(f.range || ""), rule = f.rule || {};
    if (!g) continue;
    const item = { g, rule };
    if (rule.kind === "scale") {
      // a row that adds up the others neither sets the scale nor gets a colour (as on the grid)
      let lo = Infinity, hi = -Infinity;
      const b = engine.bounds(sid);
      item.sums = new Set();
      if (g.r2 - g.r1 >= 2) for (let r = g.r1; r <= Math.min(g.r2, b.rows - 1); r++) if (totalsRow(S, r, 0, g.c2)) item.sums.add(r);
      for (let r = g.r1; r <= Math.min(g.r2, b.rows - 1); r++) for (let c = g.c1; c <= Math.min(g.c2, b.cols - 1); c++) {
        const v = engine.value(sid, r, c);
        if (!item.sums.has(r) && typeof v === "number") { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
      item.lo = rule.min ?? lo; item.hi = rule.max ?? hi;
    }
    out.push(item);
  }
  return out;
}
function ruleAt(rules, engine, sid, r, c) {
  let out = null;
  for (const f of rules) {
    if (r < f.g.r1 || r > f.g.r2 || c < f.g.c1 || c > f.g.c2) continue;
    const v = engine.value(sid, r, c), rule = f.rule;
    if (rule.kind === "scale") { if (!f.sums.has(r) && typeof v === "number") out = { fill: f.hi > f.lo ? mix((v - f.lo) / (f.hi - f.lo)) : mix(0.5) }; continue; }
    if (ruleHolds(rule, v, r, c, { evalAt: (t, rr, cc) => engine.evalText(t, sid, rr, cc), text: () => engine.show(sid, r, c).text })) { const look = ruleLook(rule); out = { fill: look.fill || out?.fill || null, color: look.color }; }
  }
  return out;
}

// How far a tab shows something on paper: its last row and column with words or a number, a fill, a border, a checkbox
// or a merge. A whole column given a format holds cells with nothing but that format down the tab: those print nothing,
// and the page doesn't run on under the list (it ran to row 101, on two pages).
export function shownBounds(S, engine, sid) {
  const b = engine.bounds(sid);
  let rows = 0, cols = 0;
  for (const a of Object.keys(S.cells || {})) {
    const p = parseAddr(a);
    if (!p || p.r >= b.rows || p.c >= b.cols) continue;
    const cell = S.cells[a], st = cell?.s || {};
    if (!(engine.show(sid, p.r, p.c).text || st.fill || st.bt || st.bb || st.bl || st.br || cell?.type === "checkbox")) continue;
    rows = Math.max(rows, p.r + 1); cols = Math.max(cols, p.c + 1);
  }
  for (const m of S.merges || []) { const g = parseRange(m); if (g) { rows = Math.max(rows, g.r2 + 1); cols = Math.max(cols, g.c2 + 1); } }
  return { rows: Math.min(b.rows, Math.max(rows, 1)), cols: Math.min(b.cols, Math.max(cols, 1)) };
}

// only: the rows as somebody sees them (a view, their own filters and order), in that order; seen: what that is called,
// said beside the tab's name.
export function printPage(model, engine, sid, { title = "", only = null, seen = "" } = {}) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid)?.name || sid, left = [];
  const b = shownBounds(S, engine, sid), out = filteredRows(S, sid, (id, r, c) => engine.show(id, r, c));
  const rows = [], cols = [];
  if (only) { for (const r of only) if (Number.isInteger(r) && r >= 0 && r < b.rows && !S.rows?.[String(r + 1)]?.hidden) rows.push(r); }
  else for (let r = 0; r < b.rows; r++) if (!out.has(r) && !S.rows?.[String(r + 1)]?.hidden) rows.push(r);
  for (let c = 0; c < b.cols; c++) if (!S.cols?.[colName(c)]?.hidden) cols.push(c);
  if (S.charts?.length) left.push({ what: `The ${S.charts.length > 1 ? `${S.charts.length} charts` : "chart"} on “${name}”`, why: "a PDF of a tab has its cells; Excel has the charts too" });
  const wide = (c) => S.cols?.[colName(c)]?.w || DEFAULT_W, high = (r) => S.rows?.[String(r + 1)]?.h || DEFAULT_H;
  const W = cols.reduce((n, c) => n + wide(c), 0) || DEFAULT_W, H = rows.reduce((n, r) => n + high(r), 0) + TOP;

  // whichever way round shows it bigger; too small to read on one page: as wide as the page, on more pages. The tab's
  // print settings (sheet.print) may say the side, and one page or as wide as the page.
  const set = model.book.sheets.find((s) => s.id === sid)?.print || {};
  const up = Math.min(1, PAGE.w / W, PAGE.h / H), side = Math.min(1, PAGE.h / W, PAGE.w / H);
  let land = set.side ? set.side === "landscape" : side > up, zoom = set.side ? (land ? side : up) : Math.max(up, side), pages = 1;
  const wide1 = () => { zoom = Math.min(1, (land ? PAGE.h : PAGE.w) / W); pages = Math.ceil((H * zoom) / (land ? PAGE.w : PAGE.h)); };
  if (set.fit === "width") { if (!set.side) land = W > PAGE.w; wide1(); }
  else if (set.fit !== "page" && zoom < SMALLEST) { if (!set.side) land = W > PAGE.w; wide1(); }

  const merges = (S.merges || []).map((m) => parseRange(m)).filter(Boolean);
  const covered = new Set(), anchor = new Map();
  for (const g of merges) {
    const rs = rows.filter((r) => r >= g.r1 && r <= g.r2), cs = cols.filter((c) => c >= g.c1 && c <= g.c2);
    if (!rs.length || !cs.length) continue;
    anchor.set(`${rs[0]},${cs[0]}`, { rows: rs.length, cols: cs.length });
    for (const r of rs) for (const c of cs) if (r !== rs[0] || c !== cs[0]) covered.add(`${r},${c}`);
  }
  const rules = rulesOf(S, sid, engine);
  const heads = (S.tables || []).filter((t) => t.header !== false).map((t) => parseRange(t.range)).filter(Boolean);
  const inHead = (r, c) => heads.some((g) => r === g.r1 && c >= g.c1 && c <= g.c2);
  const empty = (r, c) => !engine.show(sid, r, c).text && !covered.has(`${r},${c}`) && !anchor.has(`${r},${c}`);

  const body = [];
  for (const r of rows) {
    const tds = [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i], k = `${r},${c}`;
      if (covered.has(k)) continue;
      const cell = S.cells[addr(r, c)], st = cell?.s || {}, sh = engine.show(sid, r, c), cf = ruleAt(rules, engine, sid, r, c), head = inHead(r, c);
      const isNum = typeof sh.value === "number" && !sh.error;
      const css = [];
      const fill = color(cf?.fill) || color(st.fill) || (head ? HEAD.fill : null);
      if (fill) css.push(`background:${fill}`);
      const ink = color(cf?.color) || color(sh.color) || color(st.color) || (sh.error ? "#c62828" : head ? HEAD.color : null);
      if (ink) css.push(`color:${ink}`);
      if (st.b || sh.bold) css.push("font-weight:600");
      if (st.i) css.push("font-style:italic");
      if (st.u || st.st) css.push(`text-decoration:${[st.u && "underline", st.st && "line-through"].filter(Boolean).join(" ")}`);
      if (Number(st.size)) css.push(`font-size:${(Number(st.size) * 4) / 3}px`);
      const al = st.al || (sh.error || typeof sh.value === "boolean" ? "center" : isNum ? "right" : "left");
      if (al !== "left") css.push(`text-align:${al}`);
      if (st.va === "top" || st.va === "middle") css.push(`vertical-align:${st.va}`);
      if (st.wrap === "wrap") css.push("white-space:normal");
      let span = anchor.get(k);
      // text longer than its cell goes on over the empty cells to its right, as on the grid
      if (!span && al === "left" && !isNum && st.wrap !== "wrap" && st.wrap !== "clip" && sh.text) {
        const need = String(sh.text).length * 7 * ((Number(st.size) || 10) / 10) + 8;
        let n = 1, room = wide(c);
        while (room < need && i + n < cols.length && empty(r, cols[i + n])) { room += wide(cols[i + n]); n++; }
        if (n > 1) { span = { rows: 1, cols: n }; for (let j = 1; j < n; j++) covered.add(`${r},${cols[i + j]}`); }
      }
      const spans = span ? `${span.cols > 1 ? ` colspan="${span.cols}"` : ""}${span.rows > 1 ? ` rowspan="${span.rows}"` : ""}` : "";
      // a checkbox as a box, ticked or not, as on the grid (not TRUE and FALSE)
      const text = cell?.type === "checkbox" && typeof sh.value === "boolean" ? (sh.value ? "☑" : "☐") : sh.text;
      tds.push(`<td${spans}${css.length ? ` style="${css.join(";")}"` : ""}>${esc(text)}</td>`);
    }
    body.push(`<tr style="height:${high(r)}px">${tds.join("")}</tr>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title ? `${title} · ${name}` : name)}</title><style>
@page { size: A4 ${land ? "landscape" : "portrait"}; margin: 10mm; }
html, body { margin: 0; background: #fff; }
.page { zoom: ${zoom.toFixed(4)}; font: 13px/1.25 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1d2433; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.top { height: ${TOP}px; font-size: 12px; color: #5b6478; display: flex; gap: 8px; align-items: center; }
.top b { color: #1d2433; font-weight: 600; }
table { border-collapse: collapse; table-layout: fixed; width: ${W}px; }
td { border: 1px solid #e3e7ee; padding: 0 4px; white-space: nowrap; overflow: hidden; vertical-align: bottom; }
tr { break-inside: avoid; }
</style></head><body><div class="page" data-pages="${pages}" data-zoom="${zoom.toFixed(4)}" data-side="${land ? "landscape" : "portrait"}"><div class="top">${title ? `<b>${esc(title)}</b><span>·</span>` : ""}<span>${esc(name)}</span>${seen ? `<span>·</span><span>${esc(seen)}</span>` : ""}</div>
<table><colgroup>${cols.map((c) => `<col style="width:${wide(c)}px">`).join("")}</colgroup><tbody>${body.join("\n")}</tbody></table></div></body></html>`;
  return { html, left, pages, zoom, side: land ? "landscape" : "portrait" };
}
