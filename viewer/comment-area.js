// Comments on an area: a rectangle dragged with the comment tool on a design or a whiteboard. Its thread's anchor is a
// point comment's ({board | note | item, x, y} or {x, y}, the rectangle's top left) with w and h beside it, so a copy of
// OpenRender that knows nothing of areas shows a pin at that corner.
//
//   areaPress(e, {...})        a press that may become a rectangle: a mouse drags it, a finger holds still first
//   areaOn(rect, boxes)        what a rectangle sits on and moves with: {board} | {note} | {item} | null (the canvas)
//   areaSpot(r, card, area)    where a thread's card goes: beside the rectangle, or else over it by its pin
//   insideWords(nodes, area)   what is inside an area of an artboard, in words, for the agent
//   insideBoard(board, page, area), insideCanvas(canvas, page, area)   the items, or the boards and notes, inside it
//   overOf(canvas, page, area, noteBox)   what an area on a design's canvas lies over, to stay on: [{board | note, title, x, y}]
//   overNow(anchor, find)      where such an area is now: on the first of them still there; {x, y, on, gone}
//
//   cutTo(r, box)              the part of a rectangle that is on a box (a slide), or null where hardly any is
//   tapOnly(e, onTap)          a finger's tap, on a page whose own panning doesn't tell of one
//
// insideBoard and insideCanvas run on the server (lib/comments.mjs); the rest in the page.

import { boxOf } from "./board-geom.js";

export const HOLD = 350;         // ms a finger holds still before it draws
const SLOP = 5, TOUCH_SLOP = 8, LEAST = 10;       // px: what still counts as a click, as a tap, and the smallest rectangle

const size = (b) => Math.max(0, b.w) * Math.max(0, b.h);
export function shared(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

// show(rect | null): the rectangle as it is drawn, in canvas pixels; done(rect); tap(): nothing was dragged (a finger that
// didn't hold is the pan's, which has its own tap); held(): the finger has held, so the pan lets go of it.
export function areaPress(e, { stage, toWorld, show, done, tap = () => {}, held = () => {}, hold = HOLD, doc = document }) {
  const touch = e.pointerType === "touch", id = e.pointerId;
  const x0 = e.clientX, y0 = e.clientY, from = toWorld(x0, y0);
  let ready = !touch, drawing = false, timer = null;
  const far = (ev) => Math.hypot(ev.clientX - x0, ev.clientY - y0);
  const mine = (ev) => { ev.preventDefault?.(); ev.stopImmediatePropagation(); };
  const stop = () => {
    clearTimeout(timer);
    for (const [t, fn] of Object.entries(on)) doc.removeEventListener(t, fn, true);
    stage.classList.remove("area-hold");
    show(null);
  };
  const on = {
    pointermove(ev) {
      if (ev.pointerId !== id) return;
      if (!ready) { if (far(ev) > TOUCH_SLOP) stop(); return; }
      if (!drawing && !touch && far(ev) < SLOP) return;
      mine(ev);
      drawing = true;
      show(rectOf(from, toWorld(ev.clientX, ev.clientY)));
    },
    pointerup(ev) {
      if (ev.pointerId !== id) return;
      if (!ready) { stop(); return; }
      if (touch || drawing) mine(ev);
      stop();
      if (drawing && Math.abs(ev.clientX - x0) >= LEAST && Math.abs(ev.clientY - y0) >= LEAST) done(rectOf(from, toWorld(ev.clientX, ev.clientY)));
      else tap();
    },
    pointercancel(ev) { if (ev.pointerId === id) stop(); },
    // A second finger: a pinch. Another press of a mouse's buttons ends it too.
    pointerdown(ev) { if (ev.pointerId !== id || ev.button) stop(); },
    keydown(ev) { if (ev.key === "Escape" && (drawing || ready)) { if (drawing || touch) mine(ev); stop(); } },
  };
  for (const [t, fn] of Object.entries(on)) doc.addEventListener(t, fn, true);
  if (touch) timer = setTimeout(() => {
    ready = true;
    held();
    stage.classList.add("area-hold");
    const d = 24, a = toWorld(x0 - d, y0 - d), b = toWorld(x0 + d, y0 + d);
    show(rectOf(a, b));
    try { navigator.vibrate?.(8); } catch {}
  }, hold);
  else try { stage.setPointerCapture?.(id); } catch {}
  return stop;
}

// boxes: {board | note | item, box, in?: the section it is in}, from back to front. The smallest thing that holds most of
// the rectangle; else the one thing most of which is in it; else the section all of those are in.
export function areaOn(rect, boxes) {
  const all = size(rect);
  if (!all) return null;
  const hit = ({ board, note, item }) => (board ? { board } : note ? { note } : { item });
  let best = null;
  for (const b of boxes) if (size(b.box) && shared(rect, b.box) >= all * 0.6 && (!best || size(b.box) <= size(best.box))) best = b;
  if (best) return hit(best);
  const held = boxes.filter((b) => size(b.box) && shared(rect, b.box) >= size(b.box) * 0.6);
  const outer = held.filter((b) => !b.in || !held.some((x) => x.item === b.in));
  if (outer.length === 1) return hit(outer[0]);
  const home = outer[0]?.in;
  return home && outer.every((b) => b.in === home) ? { item: home } : null;
}

export function cutTo(r, b, least = 4) {
  const x = Math.max(r.x, b.x), y = Math.max(r.y, b.y), w = Math.min(r.x + r.w, b.x + b.w) - x, h = Math.min(r.y + r.h, b.y + b.h) - y;
  return w >= least && h >= least ? { x, y, w, h } : null;
}

// Returns what calls it off.
export function tapOnly(e, onTap, { doc = document } = {}) {
  const stop = () => { for (const [t, fn] of Object.entries(on)) doc.removeEventListener(t, fn, true); };
  const on = {
    pointerup(ev) { if (ev.pointerId !== e.pointerId) return; stop(); if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= TOUCH_SLOP) onTap(); },
    pointercancel: stop, pointerdown(ev) { if (ev.pointerId !== e.pointerId) stop(); },
  };
  for (const [t, fn] of Object.entries(on)) doc.addEventListener(t, fn, true);
  return stop;
}

// r: the rectangle on the screen (its pin stands on its top left corner); card and area as cardSpot's in comments.js.
export function areaSpot(r, { w, h }, { W, H, Y0 = 0 }, gap = 10) {
  const y = Math.max(Y0 + 8, Math.min(r.y, H - h - 8));
  if (r.x + r.w + gap + w <= W - 8) return { x: r.x + r.w + gap, y };
  if (r.x - gap - w >= 8) return { x: r.x - gap - w, y };
  const x = Math.max(8, Math.min(r.x, W - w - 8));
  if (r.y + r.h + gap + h <= H - 8) return { x, y: r.y + r.h + gap };
  if (r.y - 28 - gap - h >= Y0 + 8) return { x, y: r.y - 28 - gap - h };
  return null;
}

// ---------- what is inside

const HOLDS = new Set(["Column", "Row", "Rows", "Frame", "List"]);
const most = (box, area) => size(box) > 0 && shared(box, area) >= size(box) * 0.5;

// nodes: an artboard's elements, {path, role, words, kids, rect}. Each is named once: a button, not also its words.
export function insideWords(nodes, area, max = 24) {
  const out = [], taken = [];
  const before = (a, b) => { for (let i = 0; ; i++) { if (i >= a.length || i >= b.length) return a.length - b.length; if (a[i] !== b[i]) return a[i] - b[i]; } };
  for (const n of [...nodes].sort((a, b) => before(a.path, b.path))) {
    if (!n.rect || !most(n.rect, area)) continue;
    if (taken.some((p) => p.length < n.path.length && p.every((x, i) => x === n.path[i]))) continue;
    const words = String(n.words || "").replace(/\s+/g, " ").trim();
    if (HOLDS.has(n.role) || (n.role === "Text" && n.kids && !words)) continue;
    if (!words && (n.role === "Text" || n.role === "Cell")) continue;
    taken.push(n.path);
    if (out.length < max) out.push(words ? `${n.role} "${words.length > 60 ? words.slice(0, 59) + "…" : words}"` : n.role);
  }
  // An area drawn over part of a button, a line or a picture, none of it mostly inside: the one it covers most of.
  if (!out.length) {
    let best = null, top = 0.1;
    for (const n of nodes) {
      if (!n.rect || HOLDS.has(n.role) || !size(n.rect)) continue;
      const words = String(n.words || "").replace(/\s+/g, " ").trim(), part = shared(n.rect, area) / size(n.rect);
      if ((words || (!n.kids && n.role !== "Text" && n.role !== "Cell")) && part > top) { best = n; top = part; }
    }
    if (best) out.push(said1(best, nodes));
  }
  return out;
}

// What a comment at a point of a board is on, in words (Button "Book for €35"): the smallest element there that
// says something, a picture or a shape; null on the board's background. nodes as insideWords.
export const elementAt = (nodes, x, y) => elementBoxAt(nodes, x, y)?.name ?? null;

// The same element with its box on the board ({x, y, w, h}), to outline it: { rect, name }, or null.
export function elementBoxAt(nodes, x, y) {
  let best = null;
  const here = [];
  for (const n of nodes) {
    const r = n.rect, words = String(n.words || "").replace(/\s+/g, " ").trim();
    if (!r || !(x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || HOLDS.has(n.role)) continue;
    here.push({ ...n, words });
    if (!words && (n.kids || n.role === "Text" || n.role === "Cell")) continue;
    if (!best || size(r) < size(best.rect)) best = here.at(-1);
  }
  if (!best) return null;
  const el = outerOf(best, here);
  return { rect: el.rect, name: said1(el, []) };
}

// One element in words; the words of a button are in a line inside it: the button, the outermost that says only them.
function said1(el, nodes) {
  el = outerOf(el, nodes);
  const w = clean(el);
  return w ? `${el.role} "${w.length > 60 ? w.slice(0, 59) + "…" : w}"` : el.role;
}
const clean = (n) => String(n.words || "").replace(/\s+/g, " ").trim();
function outerOf(el, nodes) {
  const w = clean(el);
  for (const n of nodes) if (w && n.path.length < el.path.length && n.path.every((v, i) => v === el.path[i]) && clean(n) === w && !HOLDS.has(n.role)) el = n;
  return el;
}

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const read = (a, b) => (Math.abs(a.box.y - b.box.y) > Math.min(a.box.h, b.box.h) / 2 ? a.box.y - b.box.y : a.box.x - b.box.x);
const said = (list, name, max) => {
  const all = list.sort(read);
  return { inside: all.slice(0, max).map(name), ...(all.length > max ? { more: all.length - max } : {}) };
};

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

// A design's canvas: the artboards and notes in the area.
export function insideCanvas(canvas, page, area, { noteBox, max = 60 }) {
  const first = canvas.pages?.[0]?.id ?? null, here = (x) => (x.page || first) === (page || first);
  const list = [
    ...Object.entries(canvas.boards || {}).filter(([, b]) => b && here(b)).map(([file, b]) => ({ box: { x: b.x, y: b.y, w: b.w, h: b.h }, as: { board: file, title: b.title || file.replace(/\.dc\.html$/, "") } })),
    ...Object.entries(canvas.notes || {}).filter(([, n]) => n && here(n)).map(([id, n]) => ({ box: noteBox(n), as: { note: id, kind: n.kind === "title1" ? "text" : n.kind || "sticky", ...(n.text ? { text: cut(String(n.text).replace(/\s+/g, " ").trim(), 160) } : {}) } })),
  ].filter((x) => most(x.box, area));
  return said(list, (x) => x.as, max);
}

// ---------- an area on a design's canvas over artboards or notes (two screens, say)
// It sits on none of them alone, so its anchor is the canvas; what it lay over is kept beside it (lib/comments.mjs), so
// it stays on what is left of them when they move, merge or go, and can say what it was on when none is left.
// -> up to four, the most covered first: {board, title, x, y} or {note, title, x, y}, x, y the area's top left from theirs
export function overOf(canvas, page, area, noteBox) {
  const first = canvas?.pages?.[0]?.id ?? null, here = (x) => (x.page || first) === (page || first);
  const part = (box) => { const s = shared(box, area); return s > 0 && s >= Math.min(size(box), size(area)) * 0.25 ? s : 0; };
  const pick = (list) => list.map((x) => ({ ...x, s: part(x.box) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4)
    .map(({ box, as }) => ({ ...as, x: Math.round((area.x - box.x) * 10) / 10, y: Math.round((area.y - box.y) * 10) / 10 }));
  const boards = pick(Object.entries(canvas?.boards || {}).filter(([, b]) => b && here(b)).map(([file, b]) => ({ box: { x: b.x, y: b.y, w: b.w, h: b.h }, as: { board: file, title: cut(String(b.title || file.replace(/\.dc\.html$/, "")), 60) } })));
  if (boards.length) return boards;
  return pick(Object.entries(canvas?.notes || {}).filter(([, n]) => n && here(n) && n.kind !== "arrow" && n.kind !== "line").map(([id, n]) => ({ box: noteBox(n), as: { note: id, title: cut(String(n.text || n.kind || "note").replace(/\s+/g, " ").trim(), 60) } })));
}
// find({board} | {note}) -> {x, y} where it is now, or null. -> null when the anchor keeps no such list
export function overNow(an, find) {
  if (!Array.isArray(an?.over) || !an.over.length) return null;
  const at = an.over.find((o) => find(o));
  const gone = an.over.filter((o) => !find(o));
  if (!at) return { x: an.x, y: an.y, on: null, gone };
  const it = find(at);
  return { x: it.x + at.x, y: it.y + at.y, on: at, gone };
}
