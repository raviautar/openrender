// OpenRender minimap, for a design's page: its boards as small boxes in their own colours and what is in view as a
// frame, in the corner above the zoom. A press or a drag in it moves the view there at the same zoom. On a page of many
// boards it shows by itself; the zoom menu turns it on or off for good (remembered on this computer). Drawn on a
// canvas at most once a frame: a hundred boxes are a fraction of a millisecond.
//
//   mapView(boards: [{x, y, w, h}], W, H, pad) -> {s, ox, oy} | null    world -> map: x * s + ox
//   initMinimap({boards: () => [{x, y, w, h, fill}], view: () => {z, tx, ty, w, h}, moveTo(wx, wy), many?})
//     -> {draw(), shown(), set(on | null)}

import { store } from "./ui.js";

const KEY = "oa-minimap", W = 192, H = 120, PAD = 6;
const phone = () => !!globalThis.matchMedia?.("(max-width: 640px) and (hover: none) and (pointer: coarse)").matches;

export function mapView(boards, w = W, h = H, pad = PAD) {
  if (!boards.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boards) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  const s = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0));
  return { s, ox: (w - (x1 - x0) * s) / 2 - x0 * s, oy: (h - (y1 - y0) * s) / 2 - y0 * s };
}

export function initMinimap({ boards, view, moveTo, many = 10, doc = document }) {
  const el = doc.createElement("div");
  el.id = "minimap";
  el.hidden = true;
  el.title = "Minimap: press or drag to move there";
  const cv = doc.createElement("canvas");
  cv.width = W * 2; cv.height = H * 2;
  cv.style.width = W + "px"; cv.style.height = H + "px";
  el.append(cv);
  doc.body.append(el);
  const g = cv.getContext("2d");
  let want = store(KEY), req = 0, map = null, colours = null;
  const shown = () => !el.hidden;

  function paint() {
    req = 0;
    const list = boards();
    const on = want === "1" ? list.length > 0 : want !== "0" && list.length >= many && !phone();
    el.hidden = !on;
    if (!on) return;
    colours ??= (() => { const cs = getComputedStyle(doc.documentElement); return { line: cs.getPropertyValue("--line-strong").trim() || "#c8ccd2", accent: cs.getPropertyValue("--accent").trim() || "#2f6bff" }; })();
    map = mapView(list);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    const { s, ox, oy } = map;
    g.lineWidth = 0.5;
    g.strokeStyle = colours.line;
    for (const b of list) {
      const x = b.x * s + ox, y = b.y * s + oy, w = Math.max(1.5, b.w * s), h = Math.max(1.5, b.h * s);
      g.fillStyle = b.fill || "#fff";
      g.fillRect(x, y, w, h);
      g.strokeRect(x, y, w, h);
    }
    // what is in view, clipped to the map
    const v = view(), vx = (-v.tx / v.z) * s + ox, vy = (-v.ty / v.z) * s + oy, vw = (v.w / v.z) * s, vh = (v.h / v.z) * s;
    g.save();
    g.beginPath(); g.rect(1, 1, W - 2, H - 2); g.clip();
    g.lineWidth = 1.5;
    g.strokeStyle = colours.accent;
    g.strokeRect(vx, vy, vw, vh);
    g.restore();
  }
  const draw = () => { if (!req) req = requestAnimationFrame(paint); };

  // a press or a drag: the view's middle goes to that point
  const go = (e) => { if (!map) return; const r = cv.getBoundingClientRect(); moveTo((e.clientX - r.left - map.ox) / map.s, (e.clientY - r.top - map.oy) / map.s); };
  cv.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    cv.setPointerCapture(e.pointerId);
    go(e);
    const move = (m) => go(m), up = () => { cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", up); };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
  });
  el.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); });

  return {
    draw, shown,
    // on: always shown, off: never, null: on a page of many boards
    set(on) {
      want = on == null ? null : on ? "1" : "0";
      if (want == null) { try { localStorage.removeItem(KEY); } catch {} } else store(KEY, want);
      paint();
    },
  };
}
