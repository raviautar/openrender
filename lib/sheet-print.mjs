// OpenRender: a tab of a sheet as a page to print (lib/sheets.mjs exportFile "print"); Chrome makes the PDF of it, as it
// does for a doc (lib/docs.mjs printPdf).
//
//   printPage(model, engine, sid, {title, only?, seen?}) -> {html, left}
//
// The cells as they show, with their look, merges and widths, and the colours their rules give; rows and columns hidden,
// or out of sight in a filter, stay out. It fits on one A4 page, upright or on its side, whichever shows it bigger; a tab
// that would be smaller than a third that way goes as wide as the page and over as many pages as it takes. left: what
// isn't on it ({what, why}), as an export says.

import { filteredRows, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { letterRows } from "../viewer/sheet-fit.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { linkOf } from "../viewer/sheet-shape.js";
import { webHref } from "../viewer/links.js";
import { hexOf } from "../viewer/sheet-ink.js";
import { parseRange, parseAddr, colName, addr } from "../viewer/sheet-formula.js";

const PAGE = { w: 718, h: 1047 };      // A4 at 96 px an inch, 10 mm off each side
const SMALLEST = 1 / 3;                 // smaller than this on one page can't be read: then it goes over more pages
const TOP = 30;                         // the line over the cells: the sheet's and the tab's names
const HEAD = { fill: "#eef2f9", color: "#5b6478" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const color = (c) => (typeof c === "string" && /^#[0-9a-f]{3,8}$|^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/i.test(c) ? c : typeof c === "string" ? hexOf(c) : null);

// white to the accent, as the grid draws a scale (viewer/sheet-grid.js mix) in light mode
const mix = (t) => { t = Math.max(0, Math.min(1, t)); const k = 0.15 + 0.7 * t, a = [255, 255, 255], b = [111, 147, 255]; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(",")})`; };

// an icon as a letter every font has, in its colour, and a bar as a fill as far as it goes
const GLYPH = { dot: "●", diamond: "◆", triangle: "▲", dash: "▬", cross: "✕", tick: "✓", mark: "!", flag: "⚑" };
const glyph = (k) => (k.shape === "arrow" ? { 90: "↓", 45: "↘", 0: "→", "-45": "↗", "-90": "↑" }[k.turn] : k.shape === "triangle" && k.turn === 180 ? "▼" : k.shape === "star" ? (k.part >= 1 ? "★" : k.part > 0 ? "⯪" : "☆") : k.shape === "pie" ? ["○", "◔", "◑", "◕", "●"][Math.round(k.part * 4)] : k.shape === "steps" || k.shape === "boxes" ? ["▁", "▂", "▄", "▆", "█"][Math.round(k.part * 4)] : GLYPH[k.shape]) || "●";
const pale = (c) => { const m = /^#([0-9a-f]{6})$/i.exec(c || ""); return m ? `rgb(${[0, 2, 4].map((i) => Math.round(255 - (255 - parseInt(m[1].slice(i, i + 2), 16)) * 0.5)).join(",")})` : "#b7c9ff"; };
const barCss = (b) => { const p = (x) => `${(x * 100).toFixed(1)}%`, c = pale(b.color); return `background-image:linear-gradient(90deg,transparent ${p(b.from)},${c} ${p(b.from)},${c} ${p(b.to)},transparent ${p(b.to)})`; };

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
export const printPage = (model, engine, sid, opts) => engine.together(() => pageOf(model, engine, sid, opts));     // what its colour rules all read, once
function pageOf(model, engine, sid, { title = "", only = null, seen = "" } = {}) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid)?.name || sid, left = [];
  const b = shownBounds(S, engine, sid), out = filteredRows(S, sid, (id, r, c) => engine.show(id, r, c));
  const rows = [], cols = [];
  if (only) { for (const r of only) if (Number.isInteger(r) && r >= 0 && r < b.rows && !S.rows?.[String(r + 1)]?.hidden) rows.push(r); }
  else for (let r = 0; r < b.rows; r++) if (!out.has(r) && !S.rows?.[String(r + 1)]?.hidden) rows.push(r);
  for (let c = 0; c < b.cols; c++) if (!S.cols?.[colName(c)]?.hidden) cols.push(c);
  if (S.charts?.length) left.push({ what: `The ${S.charts.length > 1 ? `${S.charts.length} charts` : "chart"} on “${name}”`, why: "a PDF of a tab has its cells; Excel has the charts too" });
  const wide = (c) => S.cols?.[colName(c)]?.w || DEFAULT_W, letters = letterRows({ S, engine, sid }), high = (r) => S.rows?.[String(r + 1)]?.h || letters.get(r) || DEFAULT_H;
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
  const value = (r, c) => engine.value(sid, r, c), rules = prepareRules(S, { value, bounds: engine.bounds(sid) });
  const heads = (S.tables || []).filter((t) => t.header !== false).map((t) => parseRange(t.range)).filter(Boolean);
  const inHead = (r, c) => heads.some((g) => r === g.r1 && c >= g.c1 && c <= g.c2);
  const empty = (r, c) => !engine.show(sid, r, c).text && !covered.has(`${r},${c}`) && !anchor.has(`${r},${c}`);

  const body = [];
  for (const r of rows) {
    const tds = [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i], k = `${r},${c}`;
      if (covered.has(k)) continue;
      const cell = S.cells[addr(r, c)], st = cell?.s || {}, sh = engine.show(sid, r, c), cf = rules.length ? lookOf(rules, r, c, { value, evalAt: (t, rr, cc) => engine.evalText(t, sid, rr, cc), text: () => engine.show(sid, r, c).text, mix }) : null, head = inHead(r, c);
      const isNum = typeof sh.value === "number" && !sh.error;
      const css = [];
      const fill = color(cf?.fill) || color(st.fill) || (head ? HEAD.fill : null);
      if (fill) css.push(`background:${fill}`);
      const ink = color(cf?.color) || color(sh.color) || color(st.color) || (sh.error ? "#c62828" : head ? HEAD.color : null);
      if (ink) css.push(`color:${ink}`);
      if (cf?.bar && cf.bar.to > cf.bar.from) css.push(barCss(cf.bar));
      if (st.b || sh.bold || cf?.b) css.push("font-weight:600");
      if (st.i || cf?.i) css.push("font-style:italic");
      if (st.u || st.st || cf?.u || cf?.st) css.push(`text-decoration:${[(st.u || cf?.u) && "underline", (st.st || cf?.st) && "line-through"].filter(Boolean).join(" ")}`);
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
      const text = cf?.only ? "" : cell?.type === "checkbox" && typeof sh.value === "boolean" ? (sh.value ? "☑" : "☐") : sh.text;
      // a web address stays one in the PDF
      const to = cell && !cell.type && (cell.link || cell.f || typeof cell.v === "string") ? linkOf(cell, { value: sh.value, evalText: (t) => engine.evalText(t, sid, r, c) }) : null, href = to && !to.href.startsWith("#") ? webHref(to.href) : null;
      const icon = cf?.icon ? `<span style="float:left;color:${cf.icon.color}">${glyph(cf.icon)}</span>` : "";
      tds.push(`<td${spans}${css.length ? ` style="${css.join(";")}"` : ""}>${icon}${href ? `<a href="${esc(href)}"${st.color ? ' style="color:inherit"' : ""}>${esc(text)}</a>` : esc(text)}</td>`);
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
