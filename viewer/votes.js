// Votes on a whiteboard: the stickers put on an item, counted. Used by the page (a small total on what was voted on,
// and a list sorted by votes) and by the agent's tools. Plain data, so the server reads the same count.
//
// A sticker belongs to the item under its middle. A thumbs up, +1, heart, star, check or a person's own dot is a vote for;
// a thumbs down or a cross is one against; any other sticker (a question, a warning, a clock) is a remark, not a vote.

import { ordered, pageOfItem } from "./board-ops.js";
import { boxOf } from "./board-geom.js";

const FOR = { me: ["dot", "dots"], "thumbs-up": ["thumbs up", "thumbs up"], "plus-one": ["+1", "+1"], heart: ["heart", "hearts"], star: ["star", "stars"], check: ["check", "checks"] };
const AGAINST = { "thumbs-down": ["thumbs down", "thumbs down"], cross: ["cross", "crosses"] };
const NEAR = 12;      // a sticker whose middle hangs this far over the edge is still on the item
const KIND = { sticky: "Sticky note", text: "Text", shape: "Shape", image: "Picture", video: "Video", table: "Table", pagecard: "Page card" };

// The item a sticker sits on: the topmost of boxes ([id, box], back to front) under its middle, or undefined.
export function under(sticker, boxes, kindOf) {
  const x = sticker.x + sticker.w / 2, y = sticker.y + sticker.h / 2;
  let on;
  for (const [k, o] of boxes) {
    if (["sticker", "stroke", "section", "connector"].includes(kindOf(k))) continue;
    if (x >= o.x - NEAR && x <= o.x + o.w + NEAR && y >= o.y - NEAR && y <= o.y + o.h + NEAR) on = k;
  }
  return on;
}

// Every sticker on one page that sits on an item, votes and remarks alike: Map(sticker id -> item id). The page moves them
// with their item, so a vote goes where the note goes.
export function stickersOn(board, pageId, boxFor = (id) => boxOf(board.items[id], id)) {
  const I = board.items;
  const ids = ordered(board).filter((id) => pageOfItem(board, I[id]) === pageId);
  const out = new Map();
  if (!ids.some((id) => I[id].kind === "sticker")) return out;
  const boxes = ids.filter((id) => I[id].kind !== "connector").map((id) => [id, boxFor(id)]).filter(([, b]) => b);
  const at = new Map(boxes);
  for (const id of ids) {
    const on = I[id].kind === "sticker" && at.has(id) && under(at.get(id), boxes, (k) => I[k].kind);
    if (on) out.set(id, on);
  }
  return out;
}

// What was voted on, on one page, the most votes first: [{id, votes, against, by: {sticker: how many}}]. With as many votes,
// the one with fewer against it comes first, then the one further back on the board.
export function votesOn(board, pageId, boxFor = (id) => boxOf(board.items[id], id)) {
  const I = board.items;
  const ids = ordered(board).filter((id) => pageOfItem(board, I[id]) === pageId);
  const cast = ids.filter((id) => I[id].kind === "sticker" && (Object.hasOwn(FOR, I[id].name) || Object.hasOwn(AGAINST, I[id].name)));
  if (!cast.length) return [];
  const boxes = ids.filter((id) => I[id].kind !== "connector").map((id) => [id, boxFor(id)]).filter(([, b]) => b);
  const at = new Map(boxes), out = new Map();
  for (const id of cast) {
    const on = at.has(id) && under(at.get(id), boxes, (k) => I[k].kind);
    if (!on) continue;
    if (!out.has(on)) out.set(on, { id: on, votes: 0, against: 0, by: {} });
    const v = out.get(on), name = I[id].name;
    v[Object.hasOwn(FOR, name) ? "votes" : "against"]++;
    v.by[name] = (v.by[name] || 0) + 1;
  }
  const place = new Map(ids.map((id, i) => [id, i]));
  return [...out.values()].sort((a, b) => b.votes - a.votes || a.against - b.against || place.get(a.id) - place.get(b.id));
}

// "3 votes, 1 against", and what they were: "2 thumbs up, 1 dot, 1 cross".
export function totalText(v) {
  const n = `${v.votes} ${v.votes === 1 ? "vote" : "votes"}`;
  return v.against ? (v.votes ? `${n}, ${v.against} against` : `${v.against} against`) : n;
}
export function byText(v) {
  return Object.entries({ ...FOR, ...AGAINST }).filter(([k]) => v.by[k]).map(([k, [one, many]]) => `${v.by[k]} ${v.by[k] === 1 ? one : many}`).join(", ");
}

// An item as the list names it: its words, else what it is.
export function itemName(it) {
  const words = String(it?.text || it?.title || it?.alt || (it?.kind === "table" ? (it.rows?.[0] || []).join(", ") : "")).replace(/@?\[([^\]]*)\]\(page:[^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  return words ? (words.length > 60 ? words.slice(0, 59).trimEnd() + "…" : words) : KIND[it?.kind] || "Item";
}

// The list, as a menu's rows; picking one shows the item.
export function voteItems(list, items, onPick) {
  return list.map((v) => ({ label: itemName(items[v.id]), desc: byText(v), badge: totalText(v), onSelect: () => onPick(v.id) }));
}

// The totals on the board: one small button on the lower edge of each item with two or more stickers (one sticker
// counts itself), the same size at every zoom. layer is moved by nobody else; toScreen puts a board point on the stage.
export function initTotals({ layer, toScreen, zoom, boxOf, open }) {
  let shown = [];
  const els = new Map();
  function render(list) {
    shown = list.filter((v) => v.votes + v.against > 1);
    const keep = new Set(shown.map((v) => v.id));
    for (const [id, el] of els) if (!keep.has(id)) { el.remove(); els.delete(id); }
    for (const v of shown) {
      let el = els.get(v.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.className = "wb-votes";
        el.addEventListener("pointerdown", (e) => { if (e.button !== 2) e.stopPropagation(); });
        el.addEventListener("click", (e) => { e.stopPropagation(); open(el); });
        els.set(v.id, el);
        layer.append(el);
      }
      const words = v.against ? `${v.votes} · ${v.against} against` : String(v.votes);
      if (el.textContent !== words) el.textContent = words;
      el.setAttribute("aria-label", `${totalText(v)}. Show every item by votes`);
      el.title = byText(v);
    }
    place();
  }
  function place() {
    const far = zoom() < 0.2;       // too far out to tell whose total it is
    for (const v of shown) {
      const el = els.get(v.id), b = boxOf(v.id);
      el.hidden = far || !b;
      if (el.hidden) continue;
      const p = toScreen(b.x + b.w, b.y + b.h);
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(calc(-100% - 10px), -50%)`;
    }
  }
  return { render, place };
}
