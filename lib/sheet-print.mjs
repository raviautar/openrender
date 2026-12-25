// OpenRender: a tab of a sheet as a page to print (lib/sheets.mjs exportFile "print"); Chrome makes the PDF of it, as it
// does for a doc (lib/docs.mjs printPdf).
//
//   printPage(model, engine, sid, {title, only?, seen?}) -> {html, left}
//
// The cells as they show, with their look, merges and widths, and the colours their rules give; rows and columns hidden,
// or out of sight in a filter, stay out. It fits on one A4 page, upright or on its side, whichever shows it bigger; a tab
// that would be smaller than a third that way goes as wide as the page and over as many pages as it takes. Its charts lie
// over the cells where they lie on the grid, and a page doesn't end in the middle of one. left: what isn't on it
// ({what, why}), as an export says.

import { filteredRows, foldedLines, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { letterRows, textWidth } from "../viewer/sheet-fit.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { linkOf, INDENT, STACKED } from "../viewer/sheet-shape.js";
import { webHref } from "../viewer/links.js";
import { hexOf } from "../viewer/sheet-ink.js";
import { runsOf } from "../viewer/sheet-looks.js";
import { hatchOf, patOf } from "../viewer/sheet-patterns.js";
import { chartData, chartSvg } from "../viewer/sheet-chart.js";
import { spilled } from "../viewer/sheet-spills.js";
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

// A cell's own line, as the grid draws it ("thin #1f2937").
const LINE = { thin: "1px solid", medium: "2px solid", thick: "3px solid", double: "3px double", dashed: "1.5px dashed", dotted: "1.5px dotted" };
const lineCss = (side, spec) => { const [style, c] = String(spec).split(/\s+/); return `border-${side}:${LINE[style] || LINE.thin} ${color(c) || "#1f2937"}`; };
// A patterned fill or a gradient over its plain colour (viewer/sheet-looks.js), and lines from corner to corner.
function patCss(st) {
  const p = patOf(st);
  if (!p) return [];
  if (p.stops) return [`linear-gradient(${p.deg + 90}deg,${p.stops.map(([at, c]) => `${color(c)} ${Math.round(at * 100)}%`).join(",")})`];
  const lines = hatchOf(p.kind), thin = (x) => `${x}px`;
  return lines.length ? [...lines.map(({ turn, wide, apart }) => `repeating-linear-gradient(${turn === 0 ? 0 : turn === 90 ? 90 : turn < 0 ? 135 : 45}deg,${color(p.fg)} 0 ${thin(wide)},transparent ${thin(wide)} ${thin(apart)})`), `linear-gradient(${color(p.bg)},${color(p.bg)})`] : [];
}
const slant = (spec, down) => { const c = color(String(spec).split(/\s+/)[1]) || "#1f2937"; return `url(data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 ${down ? "0L100 100" : "100L100 0"}" stroke="${c}" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>`)})`; };
// What a cell's or a piece's words are drawn with.
const wordCss = (st) => [...("b" in st ? [`font-weight:${st.b ? 600 : 400}`] : []), ...("i" in st ? [`font-style:${st.i ? "italic" : "normal"}`] : []),
  ...(st.u || st.st ? [`text-decoration:${[st.u && "underline", st.st && "line-through"].filter(Boolean).join(" ")}${/^(double|acc2)$/.test(st.uk || "") ? " double" : ""}`] : []),
  ...(color(st.color) ? [`color:${color(st.color)}`] : []), ...(st.vs === "super" || st.vs === "sub" ? [`vertical-align:${st.vs};line-height:0;font-size:${((Number(st.size) || 10) * 4 * 0.68 / 3).toFixed(1)}px`] : Number(st.size) ? [`font-size:${(Number(st.size) * 4) / 3}px`] : [])].join(";");
// Words turned in their cell (viewer/sheet-grid.js drawTurned), in a box as large as the cell.
function turned(deg, words, w, h, al, va) {
  const flex = { left: "flex-start", right: "flex-end" }[al] || "center", down = { top: "flex-start", middle: "center" }[va] || "flex-end";
  const box = `display:flex;width:${w - 9}px;height:${h - 2}px;overflow:hidden;`;
  if (deg === STACKED) return `<div style="${box}justify-content:${flex};align-items:${down}"><span style="writing-mode:vertical-rl;text-orientation:upright;white-space:nowrap">${words}</span></div>`;
  if (deg === 90 || deg === -90) return `<div style="${box}justify-content:${flex};align-items:${down}"><span style="writing-mode:vertical-rl;white-space:nowrap${deg === 90 ? ";transform:rotate(180deg)" : ""}">${words}</span></div>`;
  return `<div style="${box}overflow:visible;justify-content:${flex};align-items:${down}"><span style="white-space:nowrap;transform:rotate(${-deg}deg)">${words}</span></div>`;
}

// How far a tab shows something on paper: its last row and column with words or a number (a formula's further cells too), a fill, a border, a checkbox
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
  for (const f of spilled(engine, sid, S)) for (let r = f.r; r <= f.r2; r++) for (let c = f.c; c <= f.c2; c++) if ((r >= rows || c >= cols) && engine.show(sid, r, c).text) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
  for (const m of S.merges || []) { const g = parseRange(m); if (g) { rows = Math.max(rows, g.r2 + 1); cols = Math.max(cols, g.c2 + 1); } }
  return { rows: Math.min(b.rows, Math.max(rows, 1)), cols: Math.min(b.cols, Math.max(cols, 1)) };
}

// only: the rows as somebody sees them (a view, their own filters and order), in that order; seen: what that is called,
// said beside the tab's name.
export const printPage = (model, engine, sid, opts) => engine.together(() => pageOf(model, engine, sid, opts));     // what its colour rules all read, once
function pageOf(model, engine, sid, { title = "", only = null, seen = "" } = {}) {
  const S = model.sheets[sid], name = model.book.sheets.find((s) => s.id === sid)?.name || sid, left = [];
  const entry = model.book.sheets.find((s) => s.id === sid) || {}, set = entry.print || {};
  // only some cells print (sheet.print area): those, or every one when it names several blocks
  const area = set.area && !set.area.includes(",") ? parseRange(set.area) : null;
  // where a new page begins, set by hand; on one page there is none
  const starts = new Set(set.pages && set.fit !== "page" ? set.pages.split(",").map((t) => parseRange(t)?.r1) : []);
  const b = shownBounds(S, engine, sid), out = filteredRows(S, sid, (id, r, c) => engine.show(id, r, c));
  const rows = [], cols = [], shut = { rows: foldedLines(S, "rows"), cols: foldedLines(S, "cols") };       // (in a closed group: out of sight too)
  if (only) { for (const r of only) if (Number.isInteger(r) && r >= 0 && r < b.rows && !S.rows?.[String(r + 1)]?.hidden && !shut.rows.has(r)) rows.push(r); }
  else for (let r = 0; r < b.rows; r++) if (!out.has(r) && !S.rows?.[String(r + 1)]?.hidden && !shut.rows.has(r)) rows.push(r);
  for (let c = 0; c < b.cols; c++) if (!S.cols?.[colName(c)]?.hidden && !shut.cols.has(c)) cols.push(c);
  if (area) for (const [list, a, z] of [[rows, area.r1, area.r2], [cols, area.c1, area.c2]]) { const own = list.filter((i) => i >= a && i <= z); list.splice(0, list.length, ...own); }
  const wide = (c) => S.cols?.[colName(c)]?.w || DEFAULT_W, letters = letterRows({ S, engine, sid }), high = (r) => S.rows?.[String(r + 1)]?.h || letters.get(r) || DEFAULT_H;
  const cellsW = cols.reduce((n, c) => n + wide(c), 0) || DEFAULT_W, cellsH = rows.reduce((n, r) => n + high(r), 0);
  // its charts, in pixels from the first cell on the page: past the last one too (of a tab of which only some cells print, those that begin among them)
  const before = (list, i, size, isShut) => { let n = 0; for (const k of list) if (k < i) n += size(k); for (let k = Math.max(-1, ...list) + 1; k < i; k++) if (!isShut(k)) n += size(k); return n; };
  const charts = (S.charts || []).map((ch) => ({ ch, p: parseAddr(ch.at) || { r: 0, c: 0 } })).filter(({ p }) => !area || (p.r >= area.r1 && p.r <= area.r2 && p.c >= area.c1 && p.c <= area.c2)).map(({ ch, p }) => ({
    ch, x: before(cols, p.c, wide, (c) => S.cols?.[colName(c)]?.hidden || shut.cols.has(c)) + (ch.dx || 0), y: before(rows, p.r, high, (r) => out.has(r) || S.rows?.[String(r + 1)]?.hidden || shut.rows.has(r)) + (ch.dy || 0) }));
  const W = Math.max(cellsW, ...charts.map((c) => c.x + c.ch.w + 1)), under = Math.max(cellsH, ...charts.map((c) => c.y + c.ch.h + 1)), H = under + TOP;

  // whichever way round shows it bigger; too small to read on one page: as wide as the page, on more pages. The tab's
  // print settings (sheet.print) may say the side, and one page or as wide as the page.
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
  // a table's own colours (from the Excel style it came with), or ours for its header
  const tabs = (S.tables || []).map((t) => ({ t, g: parseRange(t.range) })).filter((x) => x.g), dark = new Set();
  for (const { t, g } of tabs) if (t.look?.band) rows.filter((r) => r > g.r1 - (t.header === false ? 1 : 0) && r <= g.r2).forEach((r, k) => { if (!(k % 2)) dark.add(`${t.id} ${r}`); });
  const headOf = (r, c) => { const x = tabs.find(({ t, g }) => t.header !== false && r === g.r1 && c >= g.c1 && c <= g.c2)?.t; return x && (x.look ? { fill: x.look.head, color: x.look.ink } : HEAD); };
  const bandOf = (r, c) => { const x = tabs.find(({ t, g }) => t.look && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2 && !(t.header !== false && r === g.r1))?.t; return x && ((dark.has(`${x.id} ${r}`) && x.look.band) || x.look.body); };
  const empty = (r, c) => !engine.show(sid, r, c).text && !covered.has(`${r},${c}`) && !anchor.has(`${r},${c}`);

  // how the cell printed beside one looks, dr rows and dc columns on; none beside a merged one
  const rowAt = new Map(rows.map((r, i) => [r, i])), colAt = new Map(cols.map((c, i) => [c, i]));
  const beside = (r, c, dr, dc) => { const y = rows[rowAt.get(r) + dr], x = cols[colAt.get(c) + dc], k = `${y},${x}`; return y == null || x == null || covered.has(k) || anchor.has(k) || anchor.has(`${r},${c}`) ? null : S.cells[addr(y, x)]?.s; };
  // empty lines under the last row as far as a chart goes; no page ends between two lines a chart lies over (one longer than a page may)
  const lines = [...rows.map(high), ...Array(Math.ceil((under - cellsH) / DEFAULT_H)).fill(DEFAULT_H)], at = [0], whole = new Set();
  for (const h of lines) at.push(at.at(-1) + h);
  const spots = charts.map(({ y, ch }) => [y, y + ch.h]).sort((a, b) => a[0] - b[0]).reduce((l, [a, z]) => { if (l.length && a < l.at(-1)[1]) l.at(-1)[1] = Math.max(l.at(-1)[1], z); else l.push([a, z]); return l; }, []);
  for (const [a, z] of spots) if ((z - a + 3 * DEFAULT_H) * zoom < (land ? PAGE.w : PAGE.h)) lines.forEach((h, i) => { if (at[i + 1] > a && at[i + 1] < z) whole.add(i); });
  const hidden = charts.length ? filteredRows(S, sid, (id, r, c) => engine.show(id, r, c), null) : null;
  const drawn = ({ ch, x, y }, i) => `<div class="chart" style="left:${Math.round(x)}px;top:${Math.round(y - at[i])}px;width:${ch.w}px;height:${ch.h}px">${chartSvg(ch, chartData(engine, sid, ch, hidden, S, model.sheets), { w: ch.w, h: ch.h, ink: "#152038", muted: "#5b6886", line: "#dbe4f3", bg: "#fff", ...(ch.colours ? { colours: ch.colours } : {}) })}</div>`;
  let toDraw = [...charts];       // each hangs on the line it begins in; one in the heading, which every page repeats, on the first under it
  const hang = (i, tds) => { if (!tds.length) return; const now = toDraw.filter((c) => c.y < at[i + 1]); toDraw = toDraw.filter((c) => c.y >= at[i + 1]); if (now.length) tds[0] = tds[0].replace(/<\/td>$/, `${now.map((c) => drawn(c, i)).join("")}</td>`); };

  const body = [], top = pages > 1 && /^1:(\d+)$/.exec(set.rows || "")?.[1], heading = [];
  for (const r of rows) {
    const tds = [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i], k = `${r},${c}`;
      if (covered.has(k)) continue;
      const cell = S.cells[addr(r, c)], st = cell?.s || {}, sh = engine.show(sid, r, c), cf = rules.length ? lookOf(rules, r, c, { value, evalAt: (t, rr, cc) => engine.evalText(t, sid, rr, cc), text: () => engine.show(sid, r, c).text, mix }) : null, head = headOf(r, c);
      const isNum = typeof sh.value === "number" && !sh.error;
      const css = [];
      const fill = color(cf?.fill) || color(st.fill) || color(head ? head.fill : bandOf(r, c));
      if (fill) css.push(`background:${fill}`);
      const ink = color(cf?.color) || color(sh.color) || color(st.color) || (sh.error ? "#c62828" : head ? head.color : null);
      if (ink) css.push(`color:${ink}`);
      if (cf?.bar && cf.bar.to > cf.bar.from) css.push(barCss(cf.bar));
      const over = [...(cf?.fill ? [] : patCss(st)), ...(st.dd ? [slant(st.dd, true)] : []), ...(st.du ? [slant(st.du, false)] : [])];
      if (over.length && !cf?.bar) css.push(`background-image:${over.join(",")}`);
      if (st.b || sh.bold || cf?.b || (head && head !== HEAD)) css.push("font-weight:600");
      if (st.i || cf?.i) css.push("font-style:italic");
      if (st.u || st.st || cf?.u || cf?.st) css.push(`text-decoration:${[(st.u || cf?.u) && "underline", (st.st || cf?.st) && "line-through"].filter(Boolean).join(" ")}${/^(double|acc2)$/.test(st.uk || "") ? " double" : ""}`);
      if (Number(st.size)) css.push(`font-size:${(Number(st.size) * 4) / 3}px`);
      const al = st.al || (sh.error || typeof sh.value === "boolean" ? "center" : isNum ? "right" : "left");
      if (st.jy === "justify" || st.jy === "distributed") css.push(`text-align:justify${st.jy === "distributed" ? ";text-align-last:justify" : ""}`);
      else if (al !== "left") css.push(`text-align:${al}`);
      if (st.in && al !== "center" && !st.ro) css.push(`padding-${al}:${4 + st.in * INDENT}px`);
      if (st.va === "top" || st.va === "middle") css.push(`vertical-align:${st.va}`);
      // (a line stands between two cells: said by one alone, the grid's own thin line of the other could win over it)
      for (const [side, own, theirs, x] of [["top", "bt", "bb", beside(r, c, -1, 0)], ["bottom", "bb", "bt", beside(r, c, 1, 0)], ["left", "bl", "br", beside(r, c, 0, -1)], ["right", "br", "bl", beside(r, c, 0, 1)]]) if (st[own] || x?.[theirs]) css.push(lineCss(side, st[own] || x[theirs]));
      if (st.wrap === "wrap") css.push("white-space:pre-line");
      let span = anchor.get(k);
      // a number too long for its cell a little smaller, as on the grid: cut off it reads as another one
      let text0 = null;
      if (st.jy === "fill" && sh.text) text0 = String(sh.text).repeat(Math.max(1, Math.min(500, Math.floor((wide(c) - 9) / textWidth(String(sh.text), ((Number(st.size) || 10) * 4) / 3, st.b)))));
      if ((isNum || (st.wrap === "shrink" && sh.text)) && !st.ro && st.wrap !== "wrap") {
        const px = ((Number(st.size) || 10) * 4) / 3, room = (span ? cols.slice(i, i + span.cols).reduce((n, x) => n + wide(x), 0) : wide(c)) - 9 - (Number(st.in) || 0) * INDENT, need = textWidth(String(sh.text), px, st.b || sh.bold);
        if (need > room) css.push(`font-size:${Math.max(px * (st.wrap === "shrink" ? 0.1 : 0.5), (px * room) / need).toFixed(1)}px`);
      }
      // text longer than its cell goes on over the empty cells to its right, as on the grid
      if (!span && al === "left" && !isNum && !st.ro && !["wrap", "clip", "shrink"].includes(st.wrap) && !st.jy && sh.text) {
        const need = String(sh.text).length * 7 * ((Number(st.size) || 10) / 10) + 8;
        let n = 1, room = wide(c);
        while (room < need && i + n < cols.length && empty(r, cols[i + n])) { room += wide(cols[i + n]); n++; }
        if (n > 1) { span = { rows: 1, cols: n }; for (let j = 1; j < n; j++) covered.add(`${r},${cols[i + j]}`); }
      }
      // centred across the cells beside it that are left empty for that
      if (!span && st.ac && al === "center") { let n = 1; while (i + n < cols.length && S.cells[addr(r, cols[i + n])]?.s?.ac && empty(r, cols[i + n])) { covered.add(`${r},${cols[i + n]}`); n++; } if (n > 1) span = { rows: 1, cols: n }; }
      const spans = span ? `${span.cols > 1 ? ` colspan="${span.cols}"` : ""}${span.rows > 1 ? ` rowspan="${span.rows}"` : ""}` : "";
      // a checkbox as a box, ticked or not, as on the grid (not TRUE and FALSE)
      const text = cf?.only ? "" : cell?.type === "checkbox" && typeof sh.value === "boolean" ? (sh.value ? "☑" : "☐") : text0 ?? sh.text;
      // a web address stays one in the PDF
      const to = cell && !cell.type && (cell.link || cell.f || typeof cell.v === "string") ? linkOf(cell, { value: sh.value, evalText: (t) => engine.evalText(t, sid, r, c) }) : null, href = to && !to.href.startsWith("#") ? webHref(to.href) : null;
      const icon = cf?.icon ? `<span style="float:left;color:${cf.icon.color}">${glyph(cf.icon)}</span>` : "";
      // words in pieces of their own look, one raised or lowered, and an accounting format's sign at the left of its cell
      const runs = typeof sh.value === "string" && !sh.error && !cell?.f && text === sh.text ? (cell?.rt && runsOf(cell, text)) || (st.vs ? [{ t: text, vs: st.vs, size: st.size }] : null) : null;
      const inner = runs ? runs.map(({ t, ...own }) => `<span style="${wordCss(own)}">${esc(t)}</span>`).join("") : sh.gap > 0 && text === sh.text && !st.ro && textWidth(text, ((Number(st.size) || 10) * 4) / 3, st.b) < wide(c) - 9 ? `<span style="float:left">${esc(text.slice(0, sh.gap).trimEnd())}</span>${esc(text.slice(sh.gap))}` : esc(text);
      const words = `${icon}${href ? `<a href="${esc(href)}"${st.color ? ' style="color:inherit"' : ""}>${inner}</a>` : inner}`;
      tds.push(`<td${spans}${css.length ? ` style="${css.join(";")}"` : ""}>${st.ro ? turned(st.ro, words, span ? cols.slice(i, i + span.cols).reduce((n, x) => n + wide(x), 0) : wide(c), high(r) * (span?.rows || 1), al, st.va) : words}</td>`);
    }
    const i = rowAt.get(r), inHead = top && r < Number(top);
    if (!inHead) hang(i, tds);
    (inHead ? heading : body).push(`<tr style="height:${high(r)}px${starts.has(r) && body.length ? ";break-before:page" : ""}${whole.has(i) ? ";break-after:avoid" : ""}">${tds.join("")}</tr>`);
  }
  for (let i = rows.length; i < lines.length; i++) { const tds = [`<td colspan="${cols.length || 1}"></td>`]; hang(i, tds); body.push(`<tr class="no" style="height:${lines[i]}px${whole.has(i) ? ";break-after:avoid" : ""}">${tds[0]}</tr>`); }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title ? `${title} · ${name}` : name)}</title><style>
@page { size: A4 ${land ? "landscape" : "portrait"}; margin: 10mm; }
html, body { margin: 0; background: #fff; }
.page { zoom: ${zoom.toFixed(4)}; font: 13px/1.25 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1d2433; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.top { height: ${TOP}px; font-size: 12px; color: #5b6478; display: flex; gap: 8px; align-items: center; }
.top b { color: #1d2433; font-weight: 600; }
table { border-collapse: collapse; table-layout: fixed; width: ${cellsW}px; }
td { border: ${entry.bare ? "0" : "1px solid #e3e7ee"}; padding: 0 4px; white-space: nowrap; overflow: hidden; vertical-align: bottom; }
tr { break-inside: avoid; position: relative; }
.no td { border: 0; }
.chart { position: absolute; z-index: 1; box-sizing: border-box; overflow: hidden; border: 1px solid #dbe4f3; border-radius: 10px; background: #fff; white-space: normal; text-align: left; font-weight: 400; }
.chart svg { display: block; }
</style></head><body><div class="page" data-pages="${pages}" data-zoom="${zoom.toFixed(4)}" data-side="${land ? "landscape" : "portrait"}"><div class="top">${title ? `<b>${esc(title)}</b><span>·</span>` : ""}<span>${esc(name)}</span>${seen ? `<span>·</span><span>${esc(seen)}</span>` : ""}</div>
<table><colgroup>${cols.map((c) => `<col style="width:${wide(c)}px">`).join("")}</colgroup>${heading.length ? `<thead>${heading.join("\n")}</thead>` : ""}<tbody>${body.join("\n")}</tbody></table></div></body></html>`;
  return { html, left, pages, zoom, side: land ? "landscape" : "portrait" };
}
