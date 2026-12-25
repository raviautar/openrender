// What of a whiteboard is inside an area of it, for a comment on that area (viewer/comment-area.js). On the server
// (lib/comments.mjs), so no page loads a whiteboard's shapes for its comments.

import { boxOf } from "./board-geom.js";
import { cut, most, said } from "./comment-area.js";

// A whiteboard's: the items most of which is in the area, and the arrows with both ends on them. area in board pixels.
export function insideBoard(board, page, area, { except = null, max = 60 } = {}) {
  const first = board.pages?.[0]?.id ?? null, items = Object.entries(board.items || {});
  const here = items.filter(([, it]) => it && (it.page || first) === (page || first));
  const list = here.filter(([id, it]) => it.kind !== "connector" && id !== except).map(([id, it]) => ({ id, it, box: boxOf(it, id) })).filter((x) => x.box && most(x.box, area));
  const ids = new Set(list.map((x) => x.id));
  const out = said(list, ({ id, it }) => {
    const words = String(it.text || it.title || (it.kind === "table" ? (it.rows || []).map((r) => (Array.isArray(r) ? r.join(", ") : "")).join("; ") : it.kind === "sticker" ? it.name : it.alt) || "").replace(/\s+/g, " ").trim();
    return { item: id, kind: it.kind, ...(words ? { text: cut(words, 160) } : {}) };
  }, max);
  for (const [id, it] of here) {
    if (it.kind !== "connector" || !ids.has(it.from?.item) || !ids.has(it.to?.item) || out.inside.length >= max) continue;
    out.inside.push({ item: id, kind: "connector", from: it.from.item, to: it.to.item, ...(it.label ? { text: cut(String(it.label), 160) } : {}) });
  }
  return out;
}
