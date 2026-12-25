// OpenRender sheets: how wide text is, without a canvas to measure it on, and the columns an agent's cells need. Shared by
// the page and the server (no DOM, no Node).
//
//   textWidth(text, size, bold) -> pixels, near enough and rather too wide: each letter counts by its kind
//   fitColumns({S, g, engine, sid, max, box}) -> Map(column -> width): the columns that show too little of the cells in g.
//                                   box: a block whose own edge a text stops at too, as at a table's
//   cutTexts({S, g, engine, sid, hidden}) -> [{cell, text, why: next | table | number | cell}]: the cells in g that don't
//                                   show whole; hidden: rows a filter hides
//   letterRows({S, engine, sid}) -> Map(row -> height): the rows without a height of their own that larger letters make higher
//   fitNumber(text, value, avail, measure, {locale, date}) -> {text, scale}: how the page draws a number wider than its cell,
//                                   never as ###: a little smaller (to three quarters), else short ("€ 1.2M"), smaller
//                                   still if need be; measure(text) is its width at full size. The cell keeps its value.
//
// A column is too narrow when a number or a date in it shows ###, or a text is cut off by what is in the next cells (text
// runs on over empty ones). Only columns nobody gave a width are looked at (cols[X].w, but for one this set: fit), and
// none gets narrower.

import { addr, colName, parseRange } from "./sheet-formula.js";
import { INDENT, STACKED } from "./sheet-shape.js";

export const FIT_MAX = 280;

// A table typed headers made by themselves (t.auto) shows nothing, no outline or filter marks, until it is filtered or
// sorted, in the sheet or in one's own view (S.mine). Kept here, where the widths need it too; viewer/sheet-ops.js says it on.
export function quietTable(t, S) {
  if (!t?.auto || Object.keys(t.filters || {}).length || t.query || t.sort?.length) return false;
  const m = S?.mine?.tables?.[t.id];
  return !(m && (Object.keys(m.filters || {}).length || m.query || m.sort?.length));
}
const DEFAULT_W = 92, PAD = 10, MAX_LOOK = 5000;

export function textWidth(s, size, bold = false) {
  let n = 0;
  for (const ch of String(s)) n += /[ilj.,:;'|!()[\]]/.test(ch) ? 0.29 : /[mwMW@%]/.test(ch) ? 0.86 : ch === "-" ? 0.46 : /[0-9€$£¥]/.test(ch) ? 0.62 : /[A-Z#_]/.test(ch) ? 0.66 : ch === " " ? 0.27 : ch.charCodeAt(0) > 0x2e80 ? 1 : 0.56;
  return n * size * (bold ? 1.06 : 1);
}

// How a cell shows: need(r, c, wide) -> {text, need, room, why} in pixels, or null for one that is never cut (empty, wrapped,
// merged, a checkbox). wide(c): a column's width. why: what stops it:
// "next" (a cell), "table" (the outline of a table it is in: past it the text reads as cut), "number"
// or "cell" (its own edge).
function sizesOf({ S, engine, sid, box = null }) {
  const merges = (S.merges || []).map(parseRange).filter(Boolean);
  const merged = (r, c) => merges.some((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
  const boxes = (S.tables || []).filter((t) => !quietTable(t, S)).map((t) => parseRange(t.range)).filter(Boolean);
  if (box) boxes.push(box);
  const edgeOf = (r, c) => boxes.find((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2)?.c2 ?? Infinity;
  const taken = (r, c) => { const x = S.cells[addr(r, c)]; return !!(engine.show(sid, r, c).text || x?.s?.fill || x?.type) || merged(r, c); };
  const need = (r, c, wide) => {
    const shown = engine.show(sid, r, c), cell = S.cells[addr(r, c)], st = cell?.s || {};
    if (!shown.text || cell?.type === "checkbox" || st.wrap === "wrap" || st.ro || merged(r, c)) return null;
    const chip = cell?.type === "dropdown" || cell?.type === "person", num = typeof shown.value === "number";
    let text = shown.text, room = wide(c), why = num ? "number" : "cell";
    // without a format a number loses decimals to fit, so only its whole part has to
    if (num && !chip && (!shown.fmt || shown.fmt === "General")) text = text.replace(/[.,]\d+$/, "");
    const need = Math.ceil(textWidth(text, ((Number(st.size) || 10) * 4) / 3, st.b || shown.bold)) + (chip ? 34 : PAD) + (st.al === "center" ? 0 : (Number(st.in) || 0) * INDENT);
    if (!num && !chip && !shown.error && typeof shown.value === "string" && (st.al || "left") === "left" && st.wrap !== "clip") {
      const edge = edgeOf(r, c);
      for (let k = c + 1; k <= c + 10 && room < need; k++) {
        if (k > edge) { why = "table"; break; }
        if (taken(r, k)) { why = "next"; break; }
        room += wide(k);
      }
    }
    return { text: shown.text, need, room, why };
  };
  return { taken, need };
}

export function fitColumns({ S, g, engine, sid, max = FIT_MAX, box = null }) {
  const out = new Map(), b = engine.bounds(sid);
  const sized = (c) => { const x = S.cols?.[colName(c)]; return !!x && (x.hidden || (x.w != null && !x.fit)); };
  const wide = (c) => { const x = S.cols?.[colName(c)]; return x?.hidden ? 0 : out.get(c) ?? x?.w ?? DEFAULT_W; };
  const { taken, need } = sizesOf({ S, engine, sid, box });
  // from the right: a text may run on over empty columns, as wide as those are by then
  const look = (r, c) => {
    if (c < 0 || sized(c) || wide(c) >= max) return;
    const n = need(r, c, wide);
    if (n && n.need > n.room) out.set(c, Math.min(max, wide(c) + n.need - n.room + 4));
  };
  const r2 = Math.min(g.r2, b.rows - 1, g.r1 + MAX_LOOK), c2 = Math.min(g.c2, b.cols - 1);
  for (let c = c2; c >= g.c1; c--) for (let r = g.r1; r <= r2; r++) look(r, c);
  // the text before the block, which ran on over cells that are filled now
  for (let r = g.r1; r <= r2; r++) if (taken(r, g.c1)) for (let c = g.c1 - 1; c >= Math.max(0, g.c1 - 10); c--) if (engine.show(sid, r, c).text) { look(r, c); break; }
  return out;
}

// The rows nobody gave a height that have larger letters in them, a title: Map(row -> height), as high as those need.
export function letterRows({ S, engine, sid }) {
  const out = new Map(), merges = (S.merges || []).map(parseRange).filter((m) => m && m.r2 > m.r1);
  for (const [r, cells] of engine.bigIn(sid)) {
    if (S.rows?.[r + 1]?.h) continue;
    let size = 0;
    let high = 0;
    for (const [c, n] of cells) {
      if (merges.some((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2)) continue;
      const st = S.cells[addr(r, c)]?.s;
      if (st?.ro) high = Math.max(high, turnedHigh(engine.show(sid, r, c).text, st, n)); else if (n > size) size = n;
    }
    if (size || high) out.set(r, Math.max(size ? lineHigh(size) : 0, high));
  }
  return out;
}
// ... and as words turned in their cell need (viewer/sheet-grid.js drawTurned), a long text no higher than a dozen rows
const turnedHigh = (text, st, size) => {
  const px = (size * 4) / 3, lines = String(text ?? "").split("\n"), a = Math.abs((st.ro * Math.PI) / 180);
  const n = st.ro === STACKED ? [...String(text ?? "")].length * px * 1.25 : Math.sin(a) * Math.max(...lines.map((l) => textWidth(l, px, st.b))) + Math.cos(a) * lines.length * px * 1.25;
  return Math.min(280, Math.ceil(n + 9));
};
export const lineHigh = (size, lines = 1) => Math.min(2000, Math.ceil(lines * ((size * 4) / 3) * 1.3 + 8));

export function cutTexts({ S, g, engine, sid, hidden = new Set() }) {
  const wide = (c) => { const x = S.cols?.[colName(c)]; return x?.hidden ? 0 : x?.w ?? DEFAULT_W; };
  const out = [], { need } = sizesOf({ S, engine, sid });
  for (let r = g.r1; r <= g.r2; r++) {
    if (hidden.has(r) || S.rows?.[String(r + 1)]?.hidden) continue;
    for (let c = g.c1; c <= g.c2; c++) {
      if (!wide(c)) continue;
      const n = need(r, c, wide);
      // the widths are guesses, a little too wide: only what is clearly cut
      if (n && n.need * 0.94 > n.room) out.push({ cell: addr(r, c), text: n.text, why: n.why });
    }
  }
  return out;
}

export function fitNumber(text, value, avail, measure, { locale = "en-US", date = false } = {}) {
  const w = measure(text);
  if (w <= avail) return { text, scale: 1 };
  if (w * 0.75 <= avail) return { text, scale: avail / w };
  // a day is never a short number: without its time, then smaller
  if (date) {
    const day = /\d.*\s\d{1,2}:\d{2}/.test(text) ? text.replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s?[AP]M)?$/i, "") : text, d = measure(day);
    return { text: day, scale: Math.max(0.5, Math.min(1, avail / d)) };
  }
  const money = /[€$£¥]/.exec(text)?.[0], pct = /%\s*$/.test(text), n = pct ? value * 100 : value;
  let short = "";
  for (const digits of [1, 0]) {
    let core;
    try { core = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: digits }).format(n); } catch { core = String(Math.round(n)); }
    short = `${money && text.trim().startsWith(money) ? `${money} ` : ""}${core}${pct ? "%" : ""}${money && !text.trim().startsWith(money) ? ` ${money}` : ""}`;
    if (measure(short) <= avail) return { text: short, scale: 1 };
  }
  return { text: short, scale: Math.max(0.5, Math.min(1, avail / measure(short))) };
}
