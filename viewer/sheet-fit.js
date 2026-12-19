// OpenRender sheets: how wide text is, without a canvas to measure it on, and the columns an agent's cells need. Shared by
// the page and the server (no DOM, no Node).
//
//   textWidth(text, size, bold) -> pixels, near enough and rather too wide: each letter counts by its kind
//   fitColumns({S, g, engine, sid, max}) -> Map(column -> width): the columns that show too little of the cells in g
//
// A column is too narrow when a number or a date in it shows ###, or a text is cut off by what is in the next cells (text
// runs on over empty ones). Only columns nobody gave a width are looked at (cols[X].w, but for one this set: fit), and
// none gets narrower.

import { addr, colName, parseRange } from "./sheet-formula.js";

export const FIT_MAX = 280;
const DEFAULT_W = 92, PAD = 10, MAX_LOOK = 5000;

export function textWidth(s, size, bold = false) {
  let n = 0;
  for (const ch of String(s)) n += /[ilj.,:;'|!()[\]]/.test(ch) ? 0.29 : /[mwMW@%]/.test(ch) ? 0.86 : ch === "-" ? 0.46 : /[0-9€$£¥]/.test(ch) ? 0.62 : /[A-Z#_]/.test(ch) ? 0.66 : ch === " " ? 0.27 : ch.charCodeAt(0) > 0x2e80 ? 1 : 0.56;
  return n * size * (bold ? 1.06 : 1);
}

export function fitColumns({ S, g, engine, sid, max = FIT_MAX }) {
  const out = new Map(), b = engine.bounds(sid);
  const sized = (c) => { const x = S.cols?.[colName(c)]; return !!x && (x.hidden || (x.w != null && !x.fit)); };
  const wide = (c) => { const x = S.cols?.[colName(c)]; return x?.hidden ? 0 : out.get(c) ?? x?.w ?? DEFAULT_W; };
  const merges = (S.merges || []).map(parseRange).filter(Boolean);
  const merged = (r, c) => merges.some((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
  const taken = (r, c) => { const x = S.cells[addr(r, c)]; return !!(engine.show(sid, r, c).text || x?.s?.fill || x?.type) || merged(r, c); };
  // from the right: a text may run on over empty columns, as wide as those are by then
  const look = (r, c) => {
    if (c < 0 || sized(c) || wide(c) >= max) return;
    const shown = engine.show(sid, r, c), cell = S.cells[addr(r, c)], st = cell?.s || {};
    if (!shown.text || cell?.type === "checkbox" || st.wrap === "wrap" || merged(r, c)) return;
    const chip = cell?.type === "dropdown" || cell?.type === "person", num = typeof shown.value === "number";
    let text = shown.text;
    // without a format a number loses decimals to fit, so only its whole part has to
    if (num && !chip && (!shown.fmt || shown.fmt === "General")) text = text.replace(/[.,]\d+$/, "");
    const need = Math.ceil(textWidth(text, ((Number(st.size) || 10) * 4) / 3, st.b || shown.bold)) + (chip ? 34 : PAD);
    let room = wide(c);
    if (!num && !chip && !shown.error && typeof shown.value === "string" && (st.al || "left") === "left" && st.wrap !== "clip") {
      for (let k = c + 1; k <= c + 10 && room < need; k++) { if (taken(r, k)) break; room += wide(k); }
    }
    if (need > room) out.set(c, Math.min(max, wide(c) + need - room + 4));
  };
  const r2 = Math.min(g.r2, b.rows - 1, g.r1 + MAX_LOOK), c2 = Math.min(g.c2, b.cols - 1);
  for (let c = c2; c >= g.c1; c--) for (let r = g.r1; r <= r2; r++) look(r, c);
  // the text before the block, which ran on over cells that are filled now
  for (let r = g.r1; r <= r2; r++) if (taken(r, g.c1)) for (let c = g.c1 - 1; c >= Math.max(0, g.c1 - 10); c--) if (engine.show(sid, r, c).text) { look(r, c); break; }
  return out;
}
