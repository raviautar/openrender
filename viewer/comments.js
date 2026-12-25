// OpenRender comments on the canvas: the comment tool (the bubble in the page bar, or C), pins, the composer,
// a thread's popover, and the All comments panel. Threads come from threads.js; the canvas they sit on is the
// host's (design.js for a design, whiteboard.js for a whiteboard).
//
// host: {
//   stage, readOnly, kind: "design" | "whiteboard",
//   toWorld(clientX, clientY) -> {x, y}      canvas pixels
//   toScreen(x, y) -> {x, y}                 pixels from the stage's top left
//   z() -> zoom, pageId() -> the page shown (null on a whiteboard), pages() -> [{id, name}], go(pageId)
//   centerOn(x, y, z?), board(file) -> {x, y, w, h, title, page} | null, note(id) -> {x, y, box, kind, text, page} | null
//   item(id) -> {x, y, box, kind, text, page} | null        a whiteboard's item
//   areas() -> [{board | note | item, box, in?}] what an area can sit on (a design's, a whiteboard's and a deck's: comment-area.js),
//   cutArea(r) -> r | null: the part of a drawn rectangle that counts (a deck's: what is on the slide),
//   panBy(dx, dy): moves the view by screen pixels, for a pin held at the window's edge (left out: it doesn't),
//   describeArea(file, {x, y, w, h}) -> [what is in it, in words], panTap(e, onTap) and endPan() for a finger
//   hit({x, y}) -> {board} | {note} | {item} | null, onView(fn), onRender(fn), focusOpen() -> bool, leaveFocus(), clearSelection()
// }

import { icon, esc, decoded, toast, openMenu, confirmDialog, touchOnly, keyboardUp, shownBottom, shownTop } from "./ui.js";
import { avatarColor, initial, face, shown, shortTime, statusOf, asksQuestion } from "./threads.js";
import { pressed } from "./keys.js";
import { draftStore } from "./comment-drafts.js";
import { isMac } from "./pan.js";
import { sendBox, sendsOnEnter, leftOver } from "./send-box.js";
import { heldMs, keepTouchFocus } from "./pinch.js";
import { edgePan } from "./edge-pan.js";
import { areaPress, areaOn, areaSpot, tapOnly, overNow } from "./comment-area.js";

const PIN = 28;
const GAP = 8;

// Where a card goes for a pin whose tip is at s (the pin covers s.x..s.x+PIN, s.y-PIN..s.y), in an area W x H.
// Beside the pin when it fits there, else under or above it, so the card never covers the pin.
// margin: the pin stands in the margin right of a page's words: with no room right of it the card goes under it, not over them.
export function cardSpot(s, { w, h }, { W, H, Y0 = 0 }, { margin = false } = {}) {
  // Y0: the top of what shows (iOS scrolls the page up under a keyboard), so the card's buttons stay in sight.
  const clampY = (y) => Math.max(Y0 + GAP, Math.min(y, H - h - GAP));
  const right = s.x + PIN + 10, left = s.x - w - 10;
  if (right >= GAP && right + w <= W - GAP) return { x: right, y: clampY(s.y - PIN - 6) };
  if (!margin && left >= GAP && left + w <= W - GAP) return { x: left, y: clampY(s.y - PIN - 6) };
  const x = Math.max(GAP, Math.min(margin ? s.x - 6 : s.x + PIN / 2 - w / 2, W - w - GAP));
  // (a line of words tapped in its middle on a phone stays in sight above the card)
  const below = s.y + GAP + (W <= 640 && !margin ? 10 : 0), above = s.y - PIN - GAP - h;
  if (below + h <= H - GAP) return { x, y: clampY(below) };
  if (above >= Y0 + GAP) return { x, y: Math.min(above, H - h - GAP) };   // a pin under the keyboard: the box stays in sight
  // No room either way (a keyboard up on a short screen): the box stays whole and in sight, on the side with more
  // room, covering as little of the pin as it can.
  return { x, y: H - s.y > s.y - PIN ? clampY(below) : clampY(above) };
}

// Pins that would lie on each other, by their places on the screen ([{x, y}]): [[index, ...], ...].
// Each group is everything within reach of its first one, so a long row of pins is several groups and not one.
export function gather(points, reach) {
  const groups = [];
  points.forEach((p, i) => {
    const g = groups.find(([j]) => Math.abs(points[j].x - p.x) < reach && Math.abs(points[j].y - p.y) < reach);
    if (g) g.push(i); else groups.push([i]);
  });
  return groups;
}

// The words to give an agent so it reads the comments on a render (lib/comments.mjs is where it finds them: list_comments).
// Several titles (a page and the files beside it): all of them, in one line.
export const askAgentWords = (title) => {
  const q = (x) => `‘${String(x || "this render").replace(/\s+/g, " ").trim().slice(0, 120)}’`, all = [].concat(title).map(q);
  return `Answer my comments on ${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0]} in OpenRender.`;
};
const AROUND_MS = 10 * 60 * 1000;
// Whether an agent is at work on this render: writing now, or it changed something or answered a comment in the last
// ten minutes. Not known (an old server, no answer): taken as around, so nothing is said that may be wrong.
export async function agentAround(id, threads, now = Date.now()) {
  const recent = (at) => now - Date.parse(at || 0) < AROUND_MS;
  if ((threads.state?.threads || []).some((t) => (t.messages || []).some((m) => m.author?.kind === "agent" && recent(m.at)))) return true;
  try {
    const r = await fetch(`/api/artifacts/${encodeURIComponent(id)}/agent`);
    if (!r.ok) return true;
    const j = await r.json();
    return !!(j.writing?.length || (j.changes || []).some((c) => recent(c.at)));
  } catch { return true; }
}

// title(): the render's name, for the words an agent is given.
export function initComments(host, threads, { onPanel = () => {}, title = () => "" } = {}) {
  const stage = host.stage;
  const layer = document.createElement("div");
  layer.id = "pins";
  document.body.append(layer);
  const pins = new Map();        // thread id -> pin element
  // A pin sits on top of what it's on. A still click opens its thread; a drag moves the comment, and only the comment:
  // where it is let go it sits on the board, note or item there, or on the canvas (a slide's stays on the slide).
  // A finger moves it only after holding still on it for a moment (the pin lifts): one that moves at once pans, and a
  // second finger makes it a pinch, so a pan or a pinch that happens to start on a pin never moves it.
  // Where pins can't move (code, an animation, a render that is read only) a drag goes to what is under the pin, as
  // a right press and the wheel always do.
  const HOLD_MS = 350;
  let pinPress = null;
  const handed = new Set();      // presses given to the design: their end goes there too
  const movable = () => !host.readOnly && ["design", "whiteboard", "slides"].includes(host.kind);
  // Space held or the hand tool: a drag pans, also one that begins on a pin.
  const panning = () => stage.matches(".space, .hand");
  // A finger that held still on a pin (p.hold) lifts it.
  const lift = (p) => { if (p.hold && pinPress === p) { p.held = true; p.pin.classList.add("lifted"); } };
  // A press on a pin becomes the design's: a pan, a pinch with another finger, a right-drag.
  function handOver(p, move = null) {
    if (pinPress === p) pinPress = null;
    clearTimeout(p.hold);
    p.pin.classList.remove("lifted");
    p.pin.dataset.dragged = "1";
    handed.add(p.e.pointerId);
    stage.dispatchEvent(new PointerEvent("pointerdown", p.e));
    if (move) stage.dispatchEvent(new PointerEvent("pointermove", move));
  }
  // A second finger anywhere while the first is on a pin: both are the design's (a pinch).
  document.addEventListener("pointerdown", (e) => {
    if (pinPress && e.pointerId !== pinPress.e.pointerId && e.pointerType === "touch") handOver(pinPress);
  }, true);
  // A press of the mouse or a pen just off a pin (its round corners, or a few px beside it) is the pin's, not the
  // board's under it: the nearest pin within NEAR px of where it was pressed. Less on a small board, note or item, so
  // that at a low zoom it can still be taken; never on a board's name or a control. Before the press the pin shows it
  // (lit, the hand cursor), so what is seen is what a press does. A finger has its own way (hold, then drag).
  const NEAR = 8;
  function nearPin(e) {
    if ((e.pointerType !== "mouse" && e.pointerType !== "pen") || !pins.size) return null;
    const t = e.target;
    if (!t?.closest || !stage.contains(t) || t.closest(".pin, .board-label, .wb-sec-title, .handle, .wb-dot, .lock-badge, button, input, textarea, select, [contenteditable='true']")) return null;
    let best = null, least = Infinity;
    for (const el of pins.values()) {
      const r = el.isConnected && el.getBoundingClientRect();
      if (!r?.width) continue;
      const d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
      if (d < NEAR + 0.5 && d <= least) { best = el; least = d; }
    }
    if (!best) return null;
    // What the press would take otherwise (the page knows: a whiteboard's items aren't hit by the browser), by its
    // shorter side on the screen: a board or a sticky little wider than a pin leaves the pin little or no margin.
    let side = Infinity;
    try {
      const h = host.hit?.(host.toWorld(e.clientX, e.clientY));
      const box = h?.board ? host.board(h.board) : h?.note ? host.note(h.note)?.box : h?.item ? host.item?.(h.item)?.box : null;
      if (box?.w > 0 && box?.h > 0 && !(h.item && host.item(h.item)?.kind === "section")) side = Math.min(box.w, box.h) * host.z();
    } catch {}
    return least < Math.min(NEAR, (side - PIN) / 4) + 0.5 ? best : null;
  }
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (isMac() && e.ctrlKey) || pinPress || C.moving || handed.size) return;
    const pin = !panning() && nearPin(e);
    if (!pin || !(movable() || !C.on)) return;
    e.stopPropagation();
    e.preventDefault();
    delete pin.dataset.dragged;
    pinPress = { e, pin, near: true };
  }, true);
  let lit = null;
  const light = (pin) => {
    if (pin === lit) return;
    lit?.classList.remove("near");
    lit = pin;
    pin?.classList.add("near");
    document.body.classList.toggle("pin-near", !!pin);
  };
  document.addEventListener("pointermove", (e) => { if (!e.buttons && !C.moving) light(nearPin(e)); }, { passive: true });
  // A press near a pin ends with the pin: its click opens the thread, and the board under it hears nothing of it.
  const swallowClick = () => {
    const stop = (e) => { if (!e.target.closest?.(".pin")) { e.stopPropagation(); e.preventDefault(); } };
    document.addEventListener("click", stop, true);
    setTimeout(() => document.removeEventListener("click", stop, true), 0);
  };
  layer.addEventListener("pointerdown", (e) => {
    const pin = e.target.closest?.(".pin[data-thread], .pin.bunch");
    if (pin) delete pin.dataset.dragged;
    // A right press (or Ctrl+press on a Mac) on a pin is the design's at once: a right-drag pans, a still one opens
    // the design's menu, as anywhere else on it. So is the middle button, and a finger that joins one already given to it.
    if (pin && (e.button === 1 || e.button === 2 || (isMac() && e.button === 0 && e.ctrlKey) || (e.pointerType === "touch" && handed.size))) {
      pinPress = null;
      handed.add(e.pointerId);
      stage.dispatchEvent(new PointerEvent("pointerdown", e));
      return;
    }
    if (C.moving) return;      // a second finger while one moves a pin
    pinPress = pin && e.button === 0 && (movable() || !C.on) ? { e, pin } : null;
    const p = pinPress;
    if (p && e.pointerType === "touch" && movable() && pin.dataset.thread) p.hold = setTimeout(() => lift(p), HOLD_MS);
  });
  layer.addEventListener("contextmenu", (e) => {
    if (!e.target.closest?.(".pin[data-thread], .pin.bunch")) return;
    e.preventDefault();
    if (pinPress) lift(pinPress);
    if (pinPress?.held || C.moving) return;      // a held finger: the pin is lifted, or on its way already; no menu
    stage.dispatchEvent(new MouseEvent("contextmenu", e));
  });
  document.addEventListener("pointermove", (e) => {
    if (C.moving) {
      const m = C.moving, carry = () => {
        const w = host.toWorld(e.clientX, e.clientY);
        m.w = { x: w.x - m.off.x, y: w.y - m.off.y };
        place();
        hoverWhileMoving();
      };
      if (e.pointerId !== m.pointer) return;
      carry();
      if (host.panBy) edgePan(e, m, { stage, on: () => C.moving === m, pan: host.panBy, again: carry });
      return;
    }
    const p = pinPress;
    // A finger wobbles: a tap stays a tap up to 10 px.
    if (!p) return;
    const slop = p.e.pointerType === "touch" ? 10 : 4;
    if (e.pointerId !== p.e.pointerId || Math.hypot(e.clientX - p.e.clientX, e.clientY - p.e.clientY) < slop) return;
    if (heldMs(p.e, e) >= HOLD_MS) lift(p);
    const t = movable() && !panning() && threads.thread(p.pin.dataset.thread), at = t && pointOf(t);
    // A finger that didn't hold first pans; so does any drag where pins can't move.
    if (!at || (p.e.pointerType === "touch" && !p.held)) { handOver(p, e); return; }
    pinPress = null;
    clearTimeout(p.hold);
    p.pin.dataset.dragged = "1";
    // Where on the pin it was taken stays under the pointer.
    const w0 = host.toWorld(p.e.clientX, p.e.clientY);
    C.moving = { tid: t.id, pointer: e.pointerId, pin: p.pin, off: { x: w0.x - at.x, y: w0.y - at.y }, w: at, below: p.pin.classList.contains("below"), near: !!p.near };
    p.pin.classList.add("moving");
    document.body.classList.add("pin-moving");
    const w = host.toWorld(e.clientX, e.clientY);
    C.moving.w = { x: w.x - C.moving.off.x, y: w.y - C.moving.off.y };
    place();
  });
  // A press handed to the design ends there too: a finger's lift still lands on the pin (a touch keeps its first
  // target), and the design would wait for it for ever.
  const endPress = (e) => {
    const near = (pinPress?.near && e.pointerId === pinPress.e.pointerId) || (C.moving?.near && e.pointerId === C.moving.pointer);
    const still = near && pinPress?.near && e.type === "pointerup" ? pinPress.pin : null;
    if (near) { e.stopPropagation(); swallowClick(); }
    if (C.moving && e.pointerId === C.moving.pointer) endMove(e.type === "pointerup");
    if (handed.has(e.pointerId)) {
      handed.delete(e.pointerId);
      if (!stage.contains(e.target)) stage.dispatchEvent(new PointerEvent(e.type, e));
    }
    if (pinPress && e.pointerId === pinPress.e.pointerId) { clearTimeout(pinPress.hold); pinPress.pin.classList.remove("lifted"); pinPress = null; }
    setTimeout(() => { for (const el of [...pins.values(), ...bunches.values()]) delete el.dataset.dragged; });
    if (still) still.click();
  };
  document.addEventListener("pointerup", endPress, true);
  document.addEventListener("pointercancel", endPress, true);
  layer.addEventListener("wheel", (e) => {
    if (!e.target.closest?.(".pin")) return;
    e.preventDefault();
    stage.dispatchEvent(new WheelEvent("wheel", e));
  }, { passive: false });
  // A comment pressed or being moved: the canvas holds still under it (a trackpad's scroll still coming in would carry the page
  // off under the finger), so only the comment moves.
  window.addEventListener("wheel", (e) => { if (C.moving || pinPress) { e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true, passive: false });
  const C = {
    on: false, hide: false, draft: null, open: null, pop: null, panel: null, filter: "open", show: "all", hover: null, forced: null,
    drawn: null, peek: null,       // the area being drawn, and the pin the mouse is on
    moving: null,                  // a pin being dragged: {tid, pointer, pin, off, w: where its point is now}
  };
  // Comments moved here whose move the server hasn't answered yet: thread id -> the anchor it moves to. A list read
  // meanwhile still has the old spot.
  const moved = new Map(), latest = new Map();      // latest: the last spot each was moved to here
  // Words typed and not posted, kept in this browser across a reload: the new comment's draft ("new": {anchor, page,
  // text}), replies by thread, and an edit to a message by thread ({mid, text}).
  const store = draftStore(threads.state.id);
  const replies = store.map("reply:"), edits = store.map("edit:"), replying = new Map();
  const btn = document.querySelector("#comments-btn"), more = document.querySelector("#comments-more");
  // On a phone Comment is also in the bar at the bottom, where the thumb is (artifact.css shows it only there): it stays
  // on for comment after comment, until it is tapped again.
  const tb = document.querySelector("#toolbar"), thumb = document.createElement("button");
  thumb.type = "button";
  thumb.className = "icon-btn c-thumb";
  thumb.setAttribute("aria-label", "Comment");
  thumb.setAttribute("aria-pressed", "false");
  thumb.innerHTML = icon("comment", 18);
  thumb.addEventListener("click", () => setMode(!C.on));
  // (The page may draw its bar again: the button goes back in after Add.)
  const putThumb = () => { if (tb && !thumb.isConnected) tb.insertBefore(thumb, tb.querySelector(".tools-toggle")?.nextSibling || tb.firstChild); };
  if (tb && btn) { putThumb(); if (typeof MutationObserver === "function") new MutationObserver(putThumb).observe(tb, { childList: true }); }

  // ---------- where a thread sits

  function anchorTarget(t) {
    const a = t.anchor || {};
    if (a.board) return { kind: "board", it: host.board(a.board) };
    if (a.note) return { kind: "note", it: host.note(a.note) };
    if (a.item) return { kind: "item", it: host.item?.(a.item) ?? null };
    return { kind: "canvas", it: null };
  }

  // A comment on a slide's words follows them (host.findWords): where they are now, or that they're gone (its pin
  // stays where it was, faded, and its card says so, as a doc's does). Looked for again whenever the page is drawn.
  const followed = new Map();    // thread id -> {x, y, gone?, key: the anchor it was found for}
  const keyOf = (a) => JSON.stringify([a.board, a.words, a.x, a.y, a.ex, a.ey]);
  let following = 0;
  // A comment from before words were kept with it takes them once, the first time its artboard is live, from the element
  // still at its point, and follows them from then on. Never a guess: on a board written since the comment, only when the
  // element it named is there with the same words; a point on nothing, or anything else, and it stays where it is.
  const adoptTried = new Set();
  const plainWords = (w) => String(w || "").replace(/…$/, "").replace(/\s+/g, " ").trim().toLowerCase();
  async function adopt(cur) {
    if (!host.boardWrittenAt || host.readOnly) return;
    for (const t of threads.comments()) {
      const a = t.anchor;
      if (!a?.board || a.words || a.w > 0 || adoptTried.has(t.id) || String(t.id).startsWith("w") || pageOfThread(t) !== cur || C.moving?.tid === t.id) continue;
      const w = await host.wordsAt(a.board, a.x, a.y, { live: true }).catch(() => null);
      if (w === undefined) continue;          // not live yet: looked at when it is
      adoptTried.add(t.id);
      if (!w) continue;
      const named = plainWords(/"(.+)"$/.exec(a.element || "")?.[1]), here = plainWords(w.words);
      const same = !!named && (here.startsWith(named) || named.startsWith(here));
      const at = await host.boardWrittenAt(a.board), made = Date.parse(t.createdAt || t.messages?.[0]?.at || "");
      if (!same && !(at != null && Number.isFinite(made) && at <= made)) continue;
      const now = threads.thread(t.id);
      if (!now || now.anchor !== a) continue;          // moved meanwhile
      await threads.moveAnchor(t.id, { ...a, words: w.words, ex: w.ex, ey: w.ey }).catch(() => {});
    }
  }
  async function follow() {
    if (!host.findWords) return;
    const run = ++following, cur = host.pageId();
    await adopt(cur);
    if (run !== following) return;
    const list = threads.comments().filter((t) => t.anchor?.board && t.anchor.words && !(t.anchor.w > 0) && pageOfThread(t) === cur && C.moving?.tid !== t.id);
    let changed = false;
    for (const t of list) {
      const a = t.anchor, ex = Number(a.ex) || 0, ey = Number(a.ey) || 0;
      const r = await host.findWords(a.board, a.words, a.x - ex, a.y - ey).catch(() => undefined);
      if (run !== following) return;
      if (r === undefined) continue;
      const v = r ? { x: r.x + Math.max(0, Math.min(ex, r.w)), y: r.y + Math.max(0, Math.min(ey, r.h)) } : { x: a.x, y: a.y, gone: true };
      v.key = keyOf(a);
      const was = followed.get(t.id);
      if (!was || was.key !== v.key || was.x !== v.x || was.y !== v.y || !!was.gone !== !!v.gone) { followed.set(t.id, v); changed = true; }
    }
    if (changed) { renderPins(); renderPop(); }
  }
  const goneFrom = (t) => { const f = followed.get(t.id); return !!f?.gone && f.key === keyOf(t.anchor || {}); };
  // A comment on an artboard an agent changed after it was left, and not following words there (left before words were
  // kept, or those words gone): what it was on may look different now. -> the time it was left, when so
  const leftAt = (t) => Date.parse(t.createdAt || t.messages?.[0]?.at || "");
  const changedUnder = (t) => { const a = t.anchor; return !!a?.board && !t.resolved && (!a.words || goneFrom(t)) && Number.isFinite(leftAt(t)) && !!host.changeSince?.(a.board, leftAt(t)); };
  // On an artboard, a note or an item that isn't there (deleted, or an earlier version restored without it): its pin stays
  // where it was, faded, and its card says so. -> what it was on, or null
  const lostFrom = (t) => { const { kind, it } = anchorTarget(t); return kind !== "canvas" && !it ? ({ board: host.kind === "slides" ? "slide" : "artboard", note: "note", item: "item" })[kind] : kind === "canvas" && overOf(t)?.on === null ? "area" : null; };

  function pointOf(t) {
    if (C.moving && C.moving.tid === t.id) return C.moving.w;
    const a = t.anchor || { x: 0, y: 0 };
    const { kind, it } = anchorTarget(t);
    const s = it && a.item && host.spot?.(a);
    if (s) return s;
    const f = it && followed.get(t.id);
    if (f && f.key === keyOf(a)) return { x: it.x + f.x, y: it.y + f.y };
    if (it) return { x: it.x + a.x, y: it.y + a.y };
    if (kind !== "canvas") return a.cx != null ? { x: a.cx, y: a.cy } : null;
    const o = overOf(t);
    if (o) return { x: o.x, y: o.y };
    // A spot on the page that an artboard has come over since (an agent drew its answer there): the pin shows just
    // outside that artboard, at its nearest edge, so it isn't read as on it; where it was left is kept (0c24a2).
    const on = host.kind === "design" && a.w == null ? (host.areas?.() || []).find((x) => x.board && a.x > x.box.x && a.x < x.box.x + x.box.w && a.y > x.box.y && a.y < x.box.y + x.box.h) : null;
    return on ? clearOf(a, on.box) : { x: a.x, y: a.y };
  }
  function clearOf(p, b) {
    // (a pin hangs right of and below its point: on the left or top it goes back by its own size too)
    const GAP = 8, PIN = 30 / Math.max(0.05, host.z?.() || 1), d = [[p.x - b.x, b.x - GAP - PIN, p.y], [b.x + b.w - p.x, b.x + b.w + GAP, p.y], [p.y - b.y, p.x, b.y - GAP - PIN], [b.y + b.h - p.y, p.x, b.y + b.h + GAP]];
    const [, x, y] = d.sort((m, n) => m[0] - n[0])[0];
    return { x, y };
  }
  // An area on the canvas over artboards or notes (lib/comments.mjs keeps which): on the first of them still there.
  const overOf = (t) => overNow(t.anchor, (o) => (o.board ? host.board?.(o.board) : o.note ? host.note?.(o.note) : null) || null);
  const names = (list) => list.map((o) => o.title).join(list.length === 2 ? " and " : ", ");

  // A page that was deleted: its comments show on the first page, where they can still be read and resolved.
  const pageOfThread = (t) => {
    const pg = anchorTarget(t).it?.page ?? t.page ?? null;
    const pages = host.pages?.() || [];
    return pg != null && pages.length && !pages.some((p) => p.id === pg) ? pages[0].id : pg;
  };
  // A draft's page: the board or note it is on, wherever that went since (Move to page), as a posted thread's.
  const draftPage = (d) => (d ? pageOfThread({ anchor: d.anchor, page: d.page }) : null);

  // The rectangle of a comment on an area, where it is now; null for one on a point.
  function areaOf(t) {
    const a = t?.anchor, p = a?.w > 0 && a?.h > 0 ? pointOf(t) : null;
    return p && { x: p.x, y: p.y, w: a.w, h: a.h };
  }

  // Words as a label: whole ones, up to about 48 letters.
  const cutWords = (text) => { const w = text.replace(/\s+/g, " ").trim(); return w.length > 48 ? `${w.slice(0, 48).replace(/\s+\S*$/, "").replace(/[\s,;:]+$/, "")}…` : w; };
  const anchorLabel = (t) => (t.anchor?.w > 0 ? `Area · ${placeLabel(t)}` : placeLabel(t));
  function placeLabel(t) {
    const a = t.anchor || {};
    if (a.board) return (host.board(a.board)?.title || a.board.replace(/\.dc\.html$/, "")) + (a.t != null ? ` · ${Math.round(a.t * 10) / 10} s` : "") + (a.element ? ` · ${a.element}` : "");
    if (a.note) {
      const n = host.note(a.note);
      if (!n) return "Note";
      if (n.kind === "sticky") return n.text ? `Sticky note “${n.text.split("\n")[0].slice(0, 24)}”` : "Sticky note";
      if (n.kind === "title1") return n.text ? `“${n.text.slice(0, 24)}”` : "Text";
      const shape = { rect: "Rectangle", oval: "Ellipse", arrow: "Arrow", line: "Line", pen: "Drawing", image: "Picture" }[n.kind] || "Note";
      return n.text ? `${shape} “${n.text.split("\n")[0].slice(0, 24)}”` : shape;
    }
    if (a.item) {
      const it = host.item?.(a.item);
      if (!it) return host.kind === "code" ? "A line that's gone" : "Item";
      // Words picked in a file: those words, not the line they are in.
      if (it.kind === "line" && a.words) return `“${cutWords(host.said?.(a.words) ?? a.words)}”`;
      const kind = { sticky: "Sticky note", text: "Text", shape: "Shape", section: "Section", connector: "Arrow", stroke: "Drawing", sticker: "Sticker", image: "Picture", line: "Line" }[it.kind] || "Item";
      return it.text ? `${kind} “${it.kind === "line" ? cutWords(it.text) : it.text.split("\n")[0].slice(0, 24)}”` : kind;
    }
    const o = overOf(t);
    if (o) return o.on ? `${names(t.anchor.over.filter((x) => !o.gone.includes(x)).map((x) => ({ title: host.board?.(x.board)?.title || x.title })))}${o.gone.length ? ` (${names(o.gone)} gone)` : ""}` : names(t.anchor.over);
    return host.kind === "whiteboard" ? "Whiteboard" : host.kind === "slides" ? "Slide" : host.kind === "code" ? "Render" : host.kind === "motion" ? "Animation" : "Design";
  }

  // ---------- pins

  // The page bar's Comment, and the thumb's: how many comments ask him something (the agent's question, his turn), as a
  // small count on it, on every page of the render.
  function markButton() {
    const n = threads.comments().filter((t) => !t.resolved && statusOf(t) === "asks").length;
    for (const b of [btn, thumb]) {
      if (!b) continue;
      let el = b.querySelector(".c-badge");
      b.setAttribute("aria-label", n ? `Comment, ${n} ask${n === 1 ? "s" : ""} you` : "Comment");
      if (!n) { el?.remove(); continue; }
      if (!el) { el = document.createElement("span"); el.className = "c-badge"; el.setAttribute("aria-hidden", "true"); b.append(el); }
      el.textContent = n > 9 ? "9+" : String(n);
    }
    return n;
  }

  // ---------- what waits for the agent: one count for this render and the ones that go with it (host.related: a page's
  // files), and one press that copies the line to give the agent. Open and his word last: the agent hasn't answered.
  const forAgent = document.createElement("button");
  forAgent.type = "button";
  forAgent.className = "text-btn c-for-agent";
  forAgent.hidden = true;
  forAgent.dataset.tipPos = "left";
  document.querySelector("#comments-split")?.before(forAgent);
  let others = [], reading = null;
  const waitsFor = (t) => !t.resolved && !t.waiting && statusOf(t) === "open";
  async function readOthers() {
    if (!host.related) return;
    const mine = (reading = {});
    const list = await Promise.all((await host.related().catch(() => [])).map(async (r) => {
      try { const l = await (await fetch(`/api/comments?status=open&id=${encodeURIComponent(r.id)}`)).json(); return { ...r, n: l.filter((t) => t.kind === "comment" && t.status === "open").length }; }
      catch { return { ...r, n: 0 }; }
    }));
    if (reading === mine) { others = list; markAgent(); }
  }
  function markAgent() {
    const n0 = threads.comments().filter(waitsFor).length, all = [{ title: title(), n: n0 }, ...others].filter((x) => x.n);
    const n = all.reduce((a, x) => a + x.n, 0);
    forAgent.hidden = !n || !!host.readOnly || !btn || !host.related;
    if (!n) return;
    const titles = all.map((x) => x.title), was = forAgent.dataset.words;
    forAgent.dataset.words = askAgentWords(titles.length ? titles : title());
    const label = `${n} for your agent`;
    if (forAgent.dataset.label !== label || was !== forAgent.dataset.words) {
      forAgent.dataset.label = label;
      forAgent.innerHTML = `${icon("copy", 14)}${icon("sparkle", 14)}<span>${n}<i> for your agent</i></span>`;      // (on a phone the agent's mark and the number)
      forAgent.dataset.tip = `Copy the line to give your agent: ${forAgent.dataset.words}`;
      forAgent.setAttribute("aria-label", `${label}. Copy the line to give it`);
    }
  }
  forAgent.addEventListener("click", () => {
    const words = forAgent.dataset.words, span = forAgent.querySelector("span"), narrow = matchMedia("(max-width: 640px)").matches;
    Promise.resolve(navigator.clipboard?.writeText(words)).then(() => {
      if (narrow) toast("Copied: paste it to your agent");
      else if (span) { span.textContent = "Copied: paste it to your agent"; setTimeout(() => { forAgent.dataset.label = ""; markAgent(); }, 2500); }
    }, () => toast(words, { ms: 10000 }));
  });
  document.addEventListener("or-recount", () => readOthers());
  if (host.related) setTimeout(readOthers, 0);

  function renderPins() {
    markButton();
    markAgent();
    marks();
    const cur = host.pageId();
    const want = new Set();
    for (const t of threads.comments()) {
      if (t.resolved && C.open !== t.id && C.forced !== t.id) continue;
      if (pageOfThread(t) !== cur || !pointOf(t)) continue;
      want.add(t.id);
      let el = pins.get(t.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.className = "pin";
        el.dataset.thread = t.id;
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          if (el.dataset.dragged) { delete el.dataset.dragged; return; }
          if (C.open === t.id) closePop(); else openThread(t.id);
        });
        // Its area shows while the mouse is on the pin.
        el.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { C.peek = t.id; placeArea(); } });
        el.addEventListener("pointerleave", () => { if (C.peek === t.id) { C.peek = null; placeArea(); } });
        // Got to by Tab while off the screen: the view goes there, so the ring and the pin are seen.
        el.addEventListener("focus", () => {
          const now = threads.thread(t.id), p = now && pointOf(now), s = p && host.toScreen(p.x, p.y);
          if (s && host.kind !== "slides" && el.matches(":focus-visible") && !(s.x >= 0 && s.y >= PIN && s.x <= stage.clientWidth && s.y <= stage.clientHeight)) host.centerOn(p.x, p.y);
        });
        layer.append(el);
        pins.set(t.id, el);
      }
      const first = t.messages[0];
      const agentSpoke = t.messages.some((m) => m.author?.kind === "agent"), asks = statusOf(t) === "asks";
      const sig = [shown(first?.author)?.name, shown(first?.author)?.avatar, agentSpoke, asks, !!t.resolved, C.open === t.id, !!t.waiting].join("|");
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.style.setProperty("--pin", avatarColor(first?.author));
        // The agent asks him something (and he hasn't answered): a question mark, not the mark of an answer.
        el.innerHTML = `<span class="pin-face">${face(first?.author)}</span>${asks ? '<span class="pin-agent asks" title="The agent asks you">?</span>' : agentSpoke ? `<span class="pin-agent" title="An agent replied">${icon("sparkle", 10)}</span>` : ""}`;
        el.classList.toggle("open", C.open === t.id);
        el.classList.toggle("resolved", !!t.resolved);
        el.classList.toggle("waiting", !!t.waiting);
        el.classList.toggle("asks", asks);
        el.setAttribute("aria-label", `${t.waiting ? "Waiting for the connection. " : ""}${asks ? "The agent asks you. " : ""}Comment by ${first?.author?.name || "someone"}: ${(first?.text || "").slice(0, 80)}`);
      }
    }
    for (const t of threads.comments()) pins.get(t.id)?.classList.toggle("gone", goneFrom(t) || !!lostFrom(t));
    for (const [tid, el] of pins) if (!want.has(tid)) { el.remove(); pins.delete(tid); }
    place();
  }

  // A pin that would stand on an artboard's name (its point near the board's top, zoomed out) hangs below its
  // point instead, inside the board, so the name stays readable. s: the point on the layer.
  const nameBoxes = () => [...document.querySelectorAll(".board-label")].filter((l) => l.style.display !== "none").map((l) => l.getBoundingClientRect());
  const hangs = (s, names, origin) => {
    const x = Math.round(s.x), top = Math.round(s.y - PIN);
    return names.some((r) => x + origin.left < r.right && x + origin.left + PIN > r.left && top + origin.top < r.bottom && top + origin.top + PIN > r.top);
  };
  // A pin let go where it would turn the other way (hanging below its point near a board's name, standing on it
  // elsewhere) has its point there moved by its height, so it stays where it was let go instead of jumping.
  function sameSide(m, w) {
    const names = nameBoxes();
    if (!names.length) return w;
    const origin = layer.getBoundingClientRect(), s = host.toScreen(w.x, w.y), d = PIN / host.z();
    if (m.below && !hangs({ x: s.x, y: s.y + PIN }, names, origin)) return { x: w.x, y: w.y + d };
    if (!m.below && hangs(s, names, origin) && hangs({ x: s.x, y: s.y - PIN }, names, origin)) return { x: w.x, y: w.y - d };
    return w;
  }

  // Zoomed out under half size, pins that would lie on each other are one mark with their number; a press on it zooms in
  // on them until they part. The open comment and the one being moved stay themselves.
  const bunches = new Map();     // its first comment's id -> the mark
  function bunch(can) {
    const kept = new Set(), hid = new Set(), out = [];
    for (const g of host.z() < 0.5 && ["design", "whiteboard"].includes(host.kind) ? gather(can, PIN) : []) {
      if (g.length < 2) continue;
      const list = g.map((i) => can[i]), { tid } = list[0];
      let el = bunches.get(tid);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.className = "pin bunch";
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          if (el.dataset.dragged) { delete el.dataset.dragged; return; }
          zoomOn(el.list);
          if (!e.detail) el.list[0].el.focus();      // (by a key: the mark is gone, its first comment has the keyboard)
        });
        layer.append(el);
        bunches.set(tid, el);
      }
      kept.add(tid);
      for (const x of list) hid.add(x.el);
      el.list = list;
      const n = String(list.length), asks = list.some((x) => x.el.classList.contains("asks"));
      if (el.textContent !== n || el.classList.contains("asks") !== asks) {
        el.textContent = n;
        el.classList.toggle("asks", asks);
        el.setAttribute("aria-label", `${n} comments${asks ? ", the agent asks you" : ""}. Zoom in on them`);
      }
      out.push([el, list[0]]);
    }
    for (const el of pins.values()) if (el.hidden !== hid.has(el)) el.hidden = hid.has(el);
    for (const [tid, el] of bunches) if (!kept.has(tid)) { el.remove(); bunches.delete(tid); }
    return out;
  }
  function zoomOn(list) {
    const xs = list.map((o) => o.p.x), ys = list.map((o) => o.p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    const room = Math.min((stage.clientWidth - 240) / Math.max(1, w), (stage.clientHeight - 240) / Math.max(1, h));
    host.centerOn(x0 + w / 2, y0 + h / 2, Math.min(1, Math.max(room, host.z() * 1.6)));
  }

  function place() {
    // Where every pin goes first (a pin on a sticky reads the sticky's height), then they move: a read between the
    // moves would lay the page out again for each pin, on every frame of a pan.
    const spots = [], can = [];
    for (const [tid, el] of pins) {
      const t = threads.thread(tid);
      const p = t && pointOf(t);
      if (!p) continue;
      const s = host.toScreen(p.x, p.y);
      spots.push([el, s]);
      if (C.open !== tid && C.moving?.tid !== tid && pinPress?.pin !== el) can.push({ tid, el, p, x: s.x, y: s.y });
    }
    spots.push(...bunch(can));
    const at = C.draft && draftPoint(), ds = at && host.toScreen(at.x, at.y);
    if (ds) spots.push([C.draft.pin, ds]);
    const names = spots.length ? nameBoxes() : [];
    const origin = names.length ? layer.getBoundingClientRect() : null;
    for (const [el, s] of spots) {
      const x = Math.round(s.x), top = Math.round(s.y - PIN);
      // (A pin being dragged keeps the side it started on, so it stays under the pointer.)
      const below = el === C.moving?.pin ? C.moving.below : hangs(s, names, origin);
      el.classList.toggle("below", below);
      el.style.transform = `translate(${x}px, ${below ? Math.round(s.y) : top}px)`;
    }
    if (C.draft) {
      const dp = draftPage(C.draft);
      C.draft.pin.hidden = dp != null && dp !== host.pageId();
      if (!C.draft.kept) placeCard(C.draft.card, ds, areaOf(C.draft), inMargin(C.draft.anchor));
    }
    if (C.pop) {
      const t = threads.thread(C.pop.tid);
      const p = t && pointOf(t);
      if (p) placeCard(C.pop.card, host.toScreen(p.x, p.y), areaOf(t), inMargin(t.anchor));
    }
    placeArea();
    if (C.hover) placeHover();
  }

  // A card next to its pin, never over it: to the right, else to the left, and on a narrow screen (a phone) under
  // it or above it. Kept inside the part of the stage that shows, above a phone's keyboard.
  const inMargin = (a) => !!(a?.item && host.margin?.());
  function placeCard(card, s, r = null, margin = false) {
    const area = shownArea();
    // Never taller than what shows (a phone's keyboard up): its messages scroll, its reply box stays in sight.
    const mh = Math.round(Math.min(520, area.H - (area.Y0 || 0) - 2 * GAP)) + "px";
    if (card.style.maxHeight !== mh) card.style.maxHeight = mh;
    const size = { w: card.offsetWidth, h: card.offsetHeight }, z = host.z();
    const { x, y } = (r && areaSpot({ x: s.x, y: s.y, w: r.w * z, h: r.h * z }, size, area)) || cardSpot(s, size, area, { margin });
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // The outline of an area: the one being drawn, the new comment's, the open thread's, or that of the pin pointed at.
  function placeArea() {
    const open = C.pop && threads.thread(C.pop.tid), peek = C.peek && threads.thread(C.peek);
    const here = (t) => { const p = pageOfThread(t); return p == null || p === host.pageId(); };
    const r = C.drawn || (C.draft && here(C.draft) ? areaOf(C.draft) : null) || (open && here(open) && areaOf(open)) || (peek && here(peek) && areaOf(peek)) || null;
    // A comment at a point of an artboard: the element it is on, outlined and named.
    const on = !r && !C.drawn ? elementOf(C.draft ? (here(C.draft) ? C.draft : null) : open ? (here(open) ? open : null) : peek && here(peek) ? peek : null) : null;
    let el = layer.querySelector(".c-area");
    if (!r && !on) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "c-area"; layer.insertBefore(el, layer.firstChild); }
    const who = C.drawn || C.draft ? threads.state.user : (open || peek).messages[0]?.author;
    const box = r || on, a = host.toScreen(box.x, box.y), z = host.z();
    el.style.setProperty("--pin", avatarColor(who));
    el.classList.toggle("drawing", !!C.drawn);
    el.classList.toggle("on-el", !r);
    nameTag(el, r ? null : on.name);
    Object.assign(el.style, { left: a.x + "px", top: a.y + "px", width: box.w * z + "px", height: box.h * z + "px" });
  }

  // The element under a comment at a point of an artboard, on the page ({x, y, w, h, name}), read from the artboard
  // and kept a moment; null for one on an area, a note or the canvas, and until the artboard has said.
  const elBoxes = new Map();      // "file|x|y" -> { t, r }
  function elementOf(t) {
    const a = t?.anchor;
    if (!a?.board || a.w > 0 || !host.elementBox) return null;
    const p = pointOf(t), b = host.board(a.board);
    if (!p || !b) return null;
    const x = Math.round(p.x - b.x), y = Math.round(p.y - b.y), key = `${a.board}|${x}|${y}`;
    let c = elBoxes.get(key);
    if (!c || performance.now() - c.t > 3000) {
      if (elBoxes.size > 50) elBoxes.clear();
      const was = c;
      c = { t: performance.now(), r: was?.r ?? null };
      elBoxes.set(key, c);
      host.elementBox(a.board, x, y).then((r) => { c.r = r || null; placeArea(); }, () => {});
    }
    return c.r ? { x: b.x + c.r.rect.x, y: b.y + c.r.rect.y, w: c.r.rect.w, h: c.r.rect.h, name: `${b.title} · ${c.r.name}` } : null;
  }

  // The name over an outline (null: none).
  function nameTag(el, name) {
    let tag = el.querySelector(".c-el-name");
    if (!name) { tag?.remove(); return; }
    if (!tag) { tag = document.createElement("span"); tag.className = "c-el-name"; el.append(tag); }
    if (tag.textContent !== name) tag.textContent = name;
  }

  // The layer's visible part: the visual viewport shrinks when a phone keyboard opens, the layer doesn't.
  // A comment box also stays above the bottom tool bar and the zoom control, which sit over the layer.
  function shownArea() {
    const W = layer.clientWidth, top = layer.getBoundingClientRect().top;
    let H = layer.clientHeight;
    for (const el of document.querySelectorAll("#toolbar:not([hidden]), #zoom:not([hidden])")) {
      const r = el.getBoundingClientRect?.();
      if (r && r.height && r.top - top > H / 2) H = Math.min(H, r.top - top);
    }
    const vv = window.visualViewport;
    if (!vv) return { W, H };
    return { W: Math.min(W, vv.offsetLeft + vv.width), H: Math.max(0, Math.min(H, shownBottom() - top)), Y0: Math.max(0, shownTop() - top) };
  }
  // A phone keyboard coming up over a low pin: the design moves up once so the pin and its box both show, the box
  // above the pin when there's room, else under it.
  let kbUp = false;
  function keepPinInSight() {
    const up = keyboardUp(), was = kbUp;
    kbUp = up;
    if (!up || was) return;
    const card = C.draft && !C.draft.kept ? C.draft.card : C.pop?.card;
    const t = card && card !== C.draft?.card ? threads.thread(C.pop.tid) : null;
    const p = !card ? null : t ? pointOf(t) : card === C.draft?.card ? draftPoint() : null;
    if (!p) return;
    const s = host.toScreen(p.x, p.y), A = shownArea(), h = card.offsetHeight;
    const at = cardSpot(s, { w: card.offsetWidth, h }, A);
    const covers = at.y < s.y && at.y + h > s.y - PIN && at.x < s.x + PIN && at.x + card.offsetWidth > s.x;
    const y0 = A.Y0 || 0;      // iOS scrolled the page up under the keyboard: the top strip doesn't show
    if (s.y <= A.H - GAP && s.y - PIN >= y0 && !covers) return;
    // Slides can't scroll to a point (their centerOn fits the slide), so a pinched-in slide is left as it is.
    if (host.kind === "slides") return;
    const T = h + PIN + 3 * GAP <= A.H - y0 ? A.H - 2 * GAP : y0 + PIN + 2 * GAP;
    const z = host.z();
    host.centerOn(p.x, p.y + (stage.clientHeight / 2 - T) / z);
  }
  window.visualViewport?.addEventListener("resize", () => { keepPinInSight(); place(); });
  window.visualViewport?.addEventListener("scroll", () => place());

  // ---------- moving a pin

  // While a pin is dragged, what it would sit on shows.
  function hoverWhileMoving() {
    const m = C.moving;
    if (!m) return;
    const hit = dropOn(m.w, threads.thread(m.tid)?.anchor).hit;
    const keyOf = (h) => (h ? (h.board ? "b:" + h.board : h.item ? `i:${h.item}\n${h.words || ""}` : "n:" + h.note) : null);
    if (keyOf(hit) !== keyOf(C.hover)) setHover(hit);
  }

  // What a pin let go at w sits on: the board, note or item there (for an area, what most of it is on), else the
  // canvas. On a slide it stays on the slide.
  function dropOn(w, was) {
    const area = was?.w > 0 && was?.h > 0 ? { x: w.x, y: w.y, w: was.w, h: was.h } : null;
    let hit = area && host.areas ? areaOn(area, host.areas()) : host.hit(w);
    if (host.kind === "slides" && !hit?.board) {
      const a = host.areas?.()[0];
      if (!a) return { w, hit: null, off: true };
      const b = a.box;
      w = { x: Math.max(b.x, Math.min(w.x, b.x + b.w)), y: Math.max(b.y, Math.min(w.y, b.y + b.h)) };
      hit = { board: a.board };
    }
    return { w, hit };
  }

  // The pin let go (drop) or the drag called off (Escape, a cancelled touch).
  function endMove(drop) {
    const m = C.moving;
    if (!m) return;
    C.moving = null;
    m.pin.classList.remove("moving", "lifted");
    document.body.classList.remove("pin-moving");
    setHover(null);
    const t = threads.thread(m.tid);
    const was = t?.anchor;
    const { w, hit, off } = drop && t ? dropOn(sameSide(m, m.w), was) : { off: true };
    if (off) { place(); return; }
    const { anchor } = anchorFor(w, hit);
    if (was.w > 0 && was.h > 0) Object.assign(anchor, { w: was.w, h: was.h });
    const at = pointOf(t);
    if (at && Math.hypot(at.x - w.x, at.y - w.y) * host.z() < 1) { place(); return; }
    host.recordUndo?.({ undo: () => moveTo(t.id, was), redo: () => moveTo(t.id, anchor) }, "Move comment");
    moveTo(t.id, anchor).then((ok) => {
      if (!ok) return;
      // What is at its new spot, in words, for the agent (as a new comment has): only the page can see it.
      describe(anchor).then((more) => { if (more && latest.get(t.id) === anchor) threads.moveAnchor(t.id, anchor).catch(() => {}); });
    });
  }

  // On an artboard or a slide: the element at the spot, or what an area holds. True when it found something.
  async function describe(an) {
    if (!an.board) return false;
    try {
      if (an.w > 0 && host.describeArea) { const list = await host.describeArea(an.board, an); if (list?.length) { an.inside = list; return true; } }
      else {
        let found = false;
        if (!an.element && host.describeAt) { const el = await host.describeAt(an.board, an.x, an.y); if (el) { an.element = el; found = true; } }
        if (!an.words && host.wordsAt) { const w = await host.wordsAt(an.board, an.x, an.y); if (w) { Object.assign(an, w); found = true; } }
        return found;
      }
    } catch {}
    return false;
  }

  // A comment's new spot: shown at once, then written. Resolves true once it is written, false when it couldn't be
  // (it goes back where it was and says so).
  function moveTo(tid, anchor) {
    const t = threads.thread(tid);
    if (!t || !anchor) return Promise.resolve(false);
    const before = t.anchor;
    moved.set(tid, anchor);
    latest.set(tid, anchor);
    t.anchor = anchor;
    renderPins(); renderPop(); renderPanel();
    return threads.moveAnchor(tid, anchor).then(() => {
      if (moved.get(tid) === anchor) moved.delete(tid);
      return true;
    }, (er) => {
      if (moved.get(tid) === anchor) {
        moved.delete(tid);
        const x = threads.thread(tid);
        if (x && x.anchor === anchor) x.anchor = before;
        renderPins(); renderPop(); renderPanel();
      }
      toast(er?.status === 404 ? "That comment was deleted" : "Couldn't move the comment. Try again", { error: true });
      return false;
    });
  }

  // ---------- the comment tool

  function setMode(on) {
    // Playing a board: commenting goes back to the design, on that board (slides presenting just say no).
    if (on && host.focusOpen()) { if (!host.leaveFocus) return; host.leaveFocus(); }
    // Commenting leaves the selection: its handles and bar would sit under the comment boxes, and keys act on it.
    if (on && !C.on) host.clearSelection?.();
    C.on = on;
    stage.classList.toggle("commenting", on);
    quietPins(on);
    btn?.setAttribute("aria-pressed", String(on));
    thumb.setAttribute("aria-pressed", String(on));
    if (!on) { setHover(null); keepDraft(); endArea?.(); }
    // A finger pans in comment mode, so how it draws an area is said once.
    // Where there are no areas: what to tap, once too.
    else if (touchOnly()) {
      const key = host.areas ? "oa-area-told" : "oa-comment-told";
      try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
      toast(host.areas ? "Tap to comment on a spot. Hold, then drag, to comment on an area. Comment stays on until you tap it again." : "Tap the spot your comment is about. Comment stays on until you tap it again.", { ms: 7000 });
    }
  }

  function hitAt(e) {
    const w = host.toWorld(e.clientX, e.clientY);
    return { w, hit: host.hit(w) };
  }

  function setHover(hit) {
    C.hover = hit;
    C.hoverEl = null;
    let el = layer.querySelector(".c-hover");
    if (!hit) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "c-hover"; layer.insertBefore(el, layer.firstChild); }
    placeHover();
  }
  function placeHover() {
    const el = layer.querySelector(".c-hover");
    const h = C.hover, b = h?.board ? host.board(h.board) : null, e = b && C.hoverEl?.board === h.board ? C.hoverEl : null;
    const box = e ? { x: b.x + e.rect.x, y: b.y + e.rect.y, w: e.rect.w, h: e.rect.h } : b || h?.box || (h?.note ? host.note(h.note)?.box : h?.item ? host.item?.(h.item)?.box : null);
    if (!el || !box) { el?.remove(); return; }
    const a = host.toScreen(box.x, box.y), z = host.z();
    el.classList.toggle("on-el", !!e);
    nameTag(el, e ? `${b.title} · ${e.name}` : null);
    Object.assign(el.style, { left: a.x + "px", top: a.y + "px", width: box.w * z + "px", height: box.h * z + "px" });
  }
  // Over an artboard in comment mode: the element the pointer is on, as the artboard says it (one question at a
  // time, the latest point next). Only an artboard already showing live answers; until it does, the whole board.
  let hoverAsk = null;
  function hoverElement(file, w) {
    if (!host.elementBox) return;
    const want = { file, w };
    if (hoverAsk) { hoverAsk.next = want; return; }
    hoverAsk = want;
    const b = host.board(file);
    (b ? host.elementBox(file, w.x - b.x, w.y - b.y, { live: true }) : Promise.resolve(null)).catch(() => null).then((r) => {
      const next = hoverAsk?.next;
      hoverAsk = null;
      if (C.on && C.hover?.board === file) {
        const same = (x, y) => x && y && x.name === y.name && ["x", "y", "w", "h"].every((k) => x.rect[k] === y.rect[k]);
        const now = r ? { board: file, ...r } : null;
        if (!same(now, C.hoverEl)) { C.hoverEl = now; placeHover(); }
      }
      if (next && C.on && C.hover?.board === next.file) hoverElement(next.file, next.w);
    });
  }

  stage.addEventListener("pointerdown", (e) => {
    if (!C.on || e.button !== 0 || e.ctrlKey && isMac() || stage.classList.contains("space")) return;
    if (e.target.closest("#float-bar, .menu, .pop")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // A finger: one that moves pans the design (as with Select); one that lifts where it was comments there.
    // One that holds still first draws an area, as a mouse does by dragging.
    if (host.areas) {
      const touch = e.pointerType === "touch";
      const shut = touch ? false : closing();
      endArea?.();
      const stop = areaPress(e, {
        stage, toWorld: (x, y) => host.toWorld(x, y),
        show(r) { C.drawn = r; if (r) setHover(null); else if (endArea === stop) endArea = null; placeArea(); },
        held() { host.endPan?.(); endTap?.(); closing(); },
        tap() { if (!shut) startAt(e); },
        done(drawn) {
          const r = host.cutArea ? host.cutArea(drawn) : drawn;
          if (!r) return;
          startDraft({ x: r.x, y: r.y }, areaOn(r, host.areas()), r);
          if (touch) keepKeyboard();
        },
      });
      endArea = stop;
      if (touch && host.panTap) host.panTap(e, () => commentPress(e));
      else if (touch) endTap = tapOnly(e, () => commentPress(e));
      return;
    }
    if (e.pointerType === "touch" && host.panTap) { host.panTap(e, () => commentPress(e)); return; }
    commentPress(e);
  }, true);
  let endArea = null, endTap = null;      // stops the area being drawn, and the tap it might have been
  function commentPress(e) { if (!closing(e)) startAt(e); }
  // True when the press only closed what was open.
  function closing(e) {
    // On a phone a tap away from a new comment's box only closes it (words stay as a draft): the next tap comments.
    if (e?.pointerType === "touch" && C.draft && !C.draft.kept) { if (C.draft.ta.value.trim()) keepDraft(); else cancelDraft(); return true; }
    // A click away from an open comment box closes it; words typed in a new one stay as a draft.
    if (C.draft && !C.draft.kept && C.draft.ta.value.trim()) { keepDraft(); return true; }
    // An open thread: the click only closes it, as a click away does outside comment mode; the next one comments.
    if (C.pop) { closePop(); return true; }
    return false;
  }
  function startAt(e) {
    const { w, hit } = hitAt(e);
    startDraft(w, hit);
    if (e.pointerType === "touch") keepKeyboard();
  }
  // From a finger: the phone's own mouse press after the tap would take the focus (and the keyboard) away.
  function keepKeyboard() { if (C.draft && document.activeElement === C.draft.ta) keepTouchFocus(C.draft.ta); }
  for (const type of ["dblclick", "contextmenu"]) {
    stage.addEventListener(type, (e) => { if (C.on) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  stage.addEventListener("pointermove", (e) => {
    if (!C.on || e.buttons) return;
    const { hit } = hitAt(e);
    const keyOf = (h) => (h ? (h.board ? "b:" + h.board : h.item ? `i:${h.item}\n${h.words || ""}` : "n:" + h.note) : null);
    const key = keyOf(hit), was = keyOf(C.hover);
    if (key !== was) setHover(hit);
    if (hit?.board && e.pointerType === "mouse") hoverElement(hit.board, host.toWorld(e.clientX, e.clientY));
  });
  stage.addEventListener("pointerleave", () => setHover(null));

  // A new comment's spot: on a board or a note (it moves with them), else on the canvas.
  function anchorFor(w, hit) {
    if (hit?.board) {
      const b = host.board(hit.board);
      return { anchor: { board: hit.board, x: w.x - b.x, y: w.y - b.y, cx: w.x, cy: w.y, ...(hit.element ? { element: hit.element } : {}), ...(host.time ? { t: host.time(hit.board) } : {}) }, page: b.page ?? host.pageId() };
    }
    if (hit?.note) {
      const n = host.note(hit.note);
      return { anchor: { note: hit.note, x: w.x - n.x, y: w.y - n.y, cx: w.x, cy: w.y }, page: n.page ?? host.pageId() };
    }
    if (hit?.item) {
      const it = host.item?.(hit.item);
      if (it) return { anchor: { item: hit.item, ...(hit.words ? { words: hit.words } : {}), x: w.x - it.x, y: w.y - it.y, cx: w.x, cy: w.y }, page: it.page ?? host.pageId() };
    }
    return { anchor: { x: w.x, y: w.y }, page: host.pageId() };
  }

  function draftPoint() {
    const d = C.draft;
    return pointOf({ anchor: d.anchor }) || { x: d.anchor.cx ?? d.anchor.x, y: d.anchor.cy ?? d.anchor.y };
  }

  // area: the rectangle it is on, w its top left corner.
  function startDraft(w, hit, area = null) {
    if (hasWords()) {
      askDiscard().then((yes) => { if (yes) { cancelDraft(); startDraft(w, hit, area); } else reopenDraft(); });
      return;
    }
    cancelDraft();
    const { anchor, page } = anchorFor(w, hit);
    if (area) Object.assign(anchor, { w: Math.round(area.w * 10) / 10, h: Math.round(area.h * 10) / 10 });
    makeDraft(anchor, page);
    C.draft.ta.focus({ preventScroll: true });
    // What is in an area of an artboard, in words, for the agent: only the page can see where the elements are.
    if (area && anchor.board && host.describeArea) {
      const d = C.draft;
      d.reading = host.describeArea(anchor.board, anchor).then((list) => { if (list?.length) { anchor.inside = list; if (C.draft === d) saveDraft(); } }).catch(() => {});
      return;
    }
    // On a slide, the element at the point, in words, for the agent (slides.js).
    if (anchor.board && !anchor.element && host.describeAt) {
      host.describeAt(anchor.board, anchor.x, anchor.y).then((el) => { if (el) { anchor.element = el; saveDraft(); sayWhere(); } }).catch(() => {});
    }
    // ...and the words it is on, so it follows them when they move or change (findWords).
    if (anchor.board && !anchor.words && host.wordsAt) {
      host.wordsAt(anchor.board, anchor.x, anchor.y).then((w) => { if (w) { Object.assign(anchor, w); saveDraft(); } }).catch(() => {});
    }
  }

  // The new comment's pin and box; text and kept when it comes back from an earlier visit.
  function makeDraft(anchor, page, text = "", kept = false) {
    const pin = document.createElement("div");
    pin.className = "pin draft";
    pin.setAttribute("aria-label", "Your unposted comment");
    pin.addEventListener("pointerdown", (e) => e.stopPropagation());
    pin.addEventListener("click", (e) => { e.stopPropagation(); if (C.draft?.pin === pin) reopenDraft(); });
    pin.style.setProperty("--pin", avatarColor(threads.state.user));
    pin.innerHTML = `<span class="pin-face">${face(threads.state.user)}</span>`;
    const card = document.createElement("div");
    card.className = "c-card c-composer";
    const box = composer({
      placeholder: "Add a comment",
      onPost: async (text, rest) => {
        // (What its area holds is nearly always read by now; a slow artboard is not waited for.)
        if (C.draft?.pin === pin && C.draft.reading) await Promise.race([C.draft.reading, new Promise((r) => setTimeout(r, 1500))]);
        const t = await threads.create({ text, anchor, page });
        await box.composed();
        // Words typed while it was posting are the start of a reply to it: kept on its thread, which opens on them.
        const more = rest(), wasOpen = C.draft?.pin === pin && !C.draft.kept;
        if (more.trim() && t?.id) replies.set(t.id, more);
        // Only this comment's own box goes: a newer one started while this was posting keeps its words.
        if (C.draft?.pin === pin) cancelDraft();      // Comment stays on, also on a phone: the next tap is the next comment
        else { pin.remove(); card.remove(); }
        if (!more.trim() && t?.id) askOnce(t.id);
        if (more.trim() && t?.id) {
          if (wasOpen) { openThread(t.id); C.pop?.box.ta.focus({ preventScroll: true }); }
          else toast("Comment added. What you typed after it is kept as a reply.");
        }
        return t;
      },
      onCancel: keepDraft,
    });
    // On a design, the box says what the comment is on (the artboard, and the element once the artboard has said).
    let where = null;
    if (anchor.board && host.kind === "design") { where = document.createElement("div"); where.className = "c-where"; card.append(where); }
    card.append(box.el);
    layer.append(pin, card);
    C.draft = { anchor, page, pin, card, ta: box.ta, box, kept, told: kept, where };
    if (!kept) quietPins(true);
    sayWhere();
    if (text) { box.ta.value = text; box.ta.dispatchEvent(new Event("input")); }
    box.ta.addEventListener("input", saveDraft);
    if (kept) { card.hidden = true; pin.classList.add("kept"); }
    marks();
    place();
  }

  function sayWhere() {
    const d = C.draft;
    if (d?.where) d.where.textContent = anchorLabel({ anchor: d.anchor });
  }

  function saveDraft() {
    const d = C.draft;
    store.set("new", d ? { anchor: d.anchor, page: d.page ?? null, text: d.ta.value } : null);
  }

  // The words comments are on, for the page to mark: also those of the one being written, whose picking is gone once the
  // caret is in its box.
  function marks() {
    if (!host.marks) return;
    const d = C.draft?.anchor;
    host.marks([...threads.comments().filter((t) => !t.resolved && t.anchor?.item).map((t) => ({ id: t.id, item: t.anchor.item, words: t.anchor.words || "", open: C.open === t.id })), ...(d?.item ? [{ id: null, item: d.item, words: d.words || "", open: true }] : [])]);
  }

  function cancelDraft() {
    if (!C.draft) return;
    C.draft.pin.remove();
    C.draft.card.remove();
    C.draft = null;
    store.set("new", null);
    placeArea();          // its outline goes with it
    marks();
  }

  const hasWords = () => !!(C.draft && C.draft.ta.value.trim());

  // Close the new comment's box. Typed words are never thrown away: the box folds into its pin, a click on the pin
  // opens it again, and the toast offers to discard it. An empty one just goes.
  function keepDraft() {
    const d = C.draft;
    if (!d || d.kept) return;
    if (!d.ta.value.trim()) { cancelDraft(); return; }
    d.kept = true;
    d.card.hidden = true;
    d.pin.classList.add("kept");
    if (d.card.contains(document.activeElement)) document.activeElement.blur();
    if (d.told) return;
    d.told = true;
    toast(`Comment kept as a draft. ${touchOnly() ? "Tap" : "Click"} its pin to finish it.`, {
      ms: 6000,
      action: { label: "Discard", onClick: () => { if (C.draft === d) cancelDraft(); } },
    });
  }

  function reopenDraft() {
    const d = C.draft;
    if (!d) return;
    closePop();
    const dp = draftPage(d);
    if (dp != null && dp !== host.pageId()) host.go?.(dp);
    d.kept = false;
    d.told = false;     // folded again, the toast offers Discard again: the box itself has no way to drop it
    d.card.hidden = false;
    d.pin.classList.remove("kept");
    // Its pin may be off the screen by now (asked about from a new comment somewhere else): the view goes there.
    const p = draftPoint(), s = p && host.toScreen(p.x, p.y);
    if (s && host.kind !== "slides" && !(s.x >= 0 && s.y >= PIN && s.x <= stage.clientWidth && s.y <= stage.clientHeight)) host.centerOn(p.x, p.y);
    place();
    d.ta.focus({ preventScroll: true });
  }

  function askDiscard() {
    const text = C.draft.ta.value.trim();
    return confirmDialog({
      title: "Discard your unposted comment?",
      body: `“${text.length > 80 ? text.slice(0, 80) + "…" : text}”. Cancel to go back to it.`,
      confirm: "Discard", danger: true,
    });
  }

  // A comment at a point of the design (the right-click menu): on what is there, else on the design.
  function commentAt(w) {
    startDraft(w, host.hit(w));
  }

  // A comment on a note or an item, from the bar above it.
  function commentOn(key) {
    const [type, name] = [key.slice(0, 1), key.slice(2)];
    if (type === "i") {
      const it = host.item?.(name);
      if (it) startDraft({ x: it.box.x + it.box.w - 6, y: it.box.y + 6 }, { item: name });
    } else if (type === "b") {
      const b = host.board(name);
      if (b) startDraft({ x: b.x + b.w - 12, y: b.y + 12 }, { board: name });
    } else {
      const n = host.note(name);
      if (n) startDraft({ x: n.box.x + n.box.w - 6, y: n.box.y + 6 }, { note: name });
    }
  }

  // ---------- the composer: a text box and a post arrow

  function composer({ placeholder, onPost, onCancel, reply = false }) {
    const el = document.createElement("div");
    el.className = "c-compose" + (reply ? " reply" : "");
    el.innerHTML = `<textarea rows="1" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></textarea>
      <div class="c-row"><span class="grow"></span>
      <button type="button" class="c-send" aria-label="Post">${icon("send", 15)}</button></div>`;
    const ta = el.querySelector("textarea"), send = el.querySelector(".c-send");
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
    let busy = false;
    const post = async () => {
      const sent = ta.value, text = sent.trim();
      if (!text || busy) return;
      busy = true;
      sb.busy(true);
      try {
        await onPost(text, () => leftOver(sent, ta.value));
        // Only what was sent goes: words typed while it was sending stay, in the box and in the kept draft. A word the
        // keyboard is still composing is left alone until it's done.
        await sb.composed();
        ta.value = leftOver(sent, ta.value);
        ta.dispatchEvent(new Event("input"));
      } catch (e) { toast(e.message, { error: true }); } finally { busy = false; sb.busy(false); sb.sync(); }
    };
    const sb = sendBox(ta, send, post);
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (sendsOnEnter(e)) { e.preventDefault(); post(); }
      else if (e.key === "Escape") { e.preventDefault(); onCancel?.(); }
    });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    return { el, ta, composed: sb.composed, destroy: () => {} };
  }

  // ---------- a thread's popover

  function openThread(tid) {
    keepDraft();       // a new comment with words stays as a draft, not thrown away
    closePop();
    const t = threads.thread(tid);
    if (!t) return;
    C.open = tid;
    const card = document.createElement("div");
    card.className = "c-card c-thread";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Comment");
    card.innerHTML = '<div class="c-where" hidden></div><div class="c-msgs"></div><div class="c-status"></div>';
    const box = composer({
      placeholder: "Reply", reply: true,
      onPost: async (text, rest) => {
        // (Closed and opened again while it sent, and Enter once more: the same words go once.)
        const was = replying.get(tid), p = was?.text === text ? was.p : threads.reply(tid, text);
        replying.set(tid, { text, p });
        let r;
        try { r = await p; } finally { if (replying.get(tid)?.p === p) replying.delete(tid); }
        // Closed and opened again while it sent: that box holds the words now. Else this one, open or closed.
        const now = C.pop?.tid === tid && C.pop.box !== box ? C.pop.box.ta : null;
        if (now) { now.value = leftOver(text, now.value); now.dispatchEvent(new Event("input")); return r; }
        const more = rest();
        if (more.trim()) replies.set(tid, more); else replies.delete(tid);
        return r;
      },
      onCancel: closePop,
    });
    // A reply typed earlier and not posted comes back.
    if (replies.has(tid)) { box.ta.value = replies.get(tid); box.ta.dispatchEvent(new Event("input")); }
    box.ta.addEventListener("input", () => { if (C.pop && C.pop.box !== box) return; if (box.ta.value.trim()) replies.set(tid, box.ta.value); else replies.delete(tid); });
    card.append(box.el);
    card.addEventListener("pointerdown", (e) => e.stopPropagation());
    layer.append(card);
    // An edit left unfinished on this thread opens again where it was.
    const ed = edits.get(tid);
    // (One on its way to be saved isn't unfinished.)
    const editing = ed && !ed.sending && t.messages.some((m) => m.id === ed.mid) ? ed.mid : null;
    C.pop = { tid, card, box, editing };
    renderPop();
    renderPins();
  }

  // The first comment on a render while no agent is at work on it: its card opens on one quiet line, the words to give
  // the agent, with Copy. Once per render, in this browser; never when the agent answered it already. Nothing starts an
  // agent by itself.
  const ASKED = `oa-asked-agent:${threads.state.id}`;
  const asked = () => { try { return localStorage.getItem(ASKED) === "1"; } catch { return true; } };
  async function askOnce(tid) {
    if (asked() || host.readOnly || C.draft || C.pop || threads.thread(tid)?.waiting) return;
    if (await agentAround(threads.state.id, threads)) return;
    if (asked() || C.draft || C.pop || !threads.thread(tid)) return;
    try { localStorage.setItem(ASKED, "1"); } catch {}
    C.ask = tid;
    openThread(tid);
  }

  function closePop() {
    if (!C.pop) { C.open = null; return; }
    if (C.ask === C.pop.tid) C.ask = null;
    const gone = !threads.thread(C.pop.tid);
    if (gone) {
      // Deleted, here or elsewhere: nothing to open again, so nothing is kept, but the words can be copied.
      const words = (C.pop.card.querySelector(".c-edit") || C.pop.box.ta).value.trim();
      edits.delete(C.pop.tid);
      replies.delete(C.pop.tid);
      if (!C.pop.deleting) toldGone("This comment was deleted", words);
    } else if (C.pop.editing) {
      // An edit with changes is kept: the thread opens on it again.
      const ed = C.pop.card.querySelector(".c-edit"), m = threads.thread(C.pop.tid)?.messages.find((x) => x.id === C.pop.editing);
      if (ed && m && ed.value.trim() && ed.value.trim() !== m.text.trim()) {
        edits.set(C.pop.tid, { mid: m.id, text: ed.value });
        toast("Edit kept. Open the comment again to finish it.");
      } else edits.delete(C.pop.tid);
    } else if (C.pop.box.ta.value.trim()) toast("Reply kept. Open the comment again to finish it.");
    C.pop.box.destroy();
    C.pop.card.remove();
    C.pop = null;
    C.open = null;
    C.forced = null;
    renderPins();
  }

  function msgHtml(t, m, i) {
    const agent = m.author?.kind === "agent";
    const head = i === 0;
    const editing = C.pop?.editing === m.id;
    const actions = head
      ? `<button type="button" class="icon-btn c-resolve" aria-pressed="${!!t.resolved}" aria-label="${t.resolved ? "Reopen" : "Resolve"}" data-tip="${t.resolved ? "Reopen" : "Resolve"}">${icon("check", 15)}</button>
         <button type="button" class="icon-btn c-more" data-m="${esc(m.id)}" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button>
         <button type="button" class="icon-btn c-close" aria-label="Close">${icon("x", 15)}</button>`
      : `<button type="button" class="icon-btn c-more small" data-m="${esc(m.id)}" aria-label="More" aria-haspopup="menu">${icon("more", 14)}</button>`;
    return `<div class="c-msg${agent ? " agent" : ""}" data-m="${esc(m.id)}">
      <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${agent ? icon("sparkle", 11) : face(m.author)}</span>
        <span class="name">${esc(m.author?.name || "Someone")}</span>${agent ? '<span class="agent-tag">agent</span>' : ""}
        <span class="time" title="${esc(new Date(m.at).toLocaleString())}">${m.waiting ? "Waiting for the connection" : esc(shortTime(m.at))}${m.editedAt ? " · edited" : ""}</span>
        <span class="acts">${actions}</span></div>
      ${editing ? `<textarea class="c-edit" aria-label="Edit comment">${esc(m.text)}</textarea>` : `<div class="c-text">${esc(m.text)}</div>`}
      ${agent && !editing && t.anchor?.board && host.changeOf?.(t.anchor.board, m.at) ? `<button type="button" class="text-btn c-see" data-m="${esc(m.id)}">See what changed</button>` : ""}
    </div>`;
  }

  function renderPop() {
    if (!C.pop) return;
    const t = threads.thread(C.pop.tid);
    if (!t) { closePop(); return; }
    const { card } = C.pop;
    // What it is on, as the list says it ("17 Basket · Button "Pay""): a card on a phone's board may be far from it.
    const where = card.querySelector(".c-where"), on = anchorLabel(t) || "";
    if (where && where.textContent !== on) { where.textContent = on; where.hidden = !on; }
    const msgs = card.querySelector(".c-msgs");
    const keepScroll = msgs.scrollTop;
    if (C.pop.editing && !t.messages.some((m) => m.id === C.pop.editing)) lostEdit(t.id);
    const html0 = t.messages.map((m, i) => msgHtml(t, m, i)).join("");
    // A message being edited stays as it is, box, caret and half-composed word: only what is around it is drawn again.
    const open = C.pop.editing ? msgs.querySelector(".c-edit") : null, own = open?.closest(".c-msg");
    const editOn = !!own && own.dataset.m === C.pop.editing;
    if (editOn) {
      const tmp = document.createElement("div");
      tmp.innerHTML = html0;
      const fresh = [...tmp.children], at = t.messages.findIndex((m) => m.id === C.pop.editing);
      for (const el of [...msgs.children]) if (el !== own) el.remove();
      fresh.forEach((el, i) => { if (i < at) msgs.insertBefore(el, own); else if (i > at) msgs.append(el); });
      own.querySelector(".c-who")?.replaceWith(fresh[at].querySelector(".c-who"));
    } else msgs.innerHTML = html0;
    msgs.scrollTop = keepScroll;
    const status = card.querySelector(".c-status");
    const ask = C.ask === t.id && !t.resolved && !t.messages.some((m) => m.author?.kind === "agent");
    const waits = t.waiting || t.messages.some((m) => m.waiting);
    const see = `<button type="button" class="text-btn c-see-since">Before and after</button>`;
    const html = waits ? `<span class="c-note c-wait">No connection. ${t.waiting ? "This comment" : "Your reply"} waits here and goes by itself when you're back.</span>`
      : t.resolved ? `<span class="c-note">${icon("check", 13)}Resolved${t.resolvedBy ? ` by ${esc(t.resolvedBy.name)}` : ""}</span>`
      : goneFrom(t) ? `<span class="c-note c-gone">The words this comment was on are no longer on the ${host.kind === "slides" ? "slide" : "page"}.</span>${changedUnder(t) ? see : ""}`
      : lostFrom(t) === "area" ? `<span class="c-note c-gone">This comment was on ${esc(names(t.anchor.over))}, no longer there.</span>`
      : lostFrom(t) && host.kind !== "code" ? `<span class="c-note c-gone">The ${lostFrom(t)} this comment was on is no longer there.</span>`
      : changedUnder(t) ? `<span class="c-note c-gone">An agent changed this artboard after the comment was left: what it is on may look different now.</span>${see}`
      : ask ? `<span class="c-note c-ask">Your agent reads comments when you ask it to. Tell it: <q>${esc(forAgent.dataset.words || askAgentWords(title()))}</q></span><button type="button" class="text-btn c-ask-copy">Copy</button>` : "";
    status.innerHTML = html;
    status.hidden = !html;
    const ed = msgs.querySelector(".c-edit");
    if (ed && !editOn) {
      const kept = edits.get(t.id);
      if (kept?.mid === C.pop.editing) ed.value = kept.text;
      ed.addEventListener("input", () => edits.set(t.id, { mid: C.pop.editing, text: ed.value }));
      ed.focus({ preventScroll: true });
      ed.scrollIntoView?.({ block: "nearest" });
      ed.setSelectionRange(ed.value.length, ed.value.length);
      ed.addEventListener("keydown", (e) => {
        e.stopPropagation();
        // Plain Enter saves here on a phone too (this box has no Save button); not while an IME is still composing.
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          const v = ed.value.trim(), mid = C.pop.editing;
          C.pop.editing = null;
          // The edit stays kept until it is saved: a failed save puts the words back in the box, not just a toast.
          // (Only this edit's own words: a newer edit started in the thread meanwhile is left as it is.)
          const mine = () => { const k = edits.get(t.id); return k?.mid === mid && k.text.trim() === v; };
          if (!v) edits.delete(t.id);
          else edits.set(t.id, { mid, text: v, sending: true });
          if (v) threads.edit(t.id, mid, v).then(() => { if (mine()) edits.delete(t.id); }, (er) => {
            if (!edits.get(t.id) || mine()) edits.set(t.id, { mid, text: v });
            if (C.pop?.tid === t.id && !C.pop.editing) { C.pop.editing = mid; renderPop(); }
            toast(er.message, { error: true });
          });
          renderPop();
        } else if (e.key === "Escape") { e.preventDefault(); C.pop.editing = null; edits.delete(t.id); renderPop(); }
      });
    }
    place();
  }

  // The message being edited was deleted elsewhere: the box goes, and its words can be copied.
  function lostEdit(tid) {
    const words = (C.pop.card.querySelector(".c-edit")?.value ?? edits.get(tid)?.text ?? "").trim();
    const own = C.pop.editing === dropping;
    C.pop.editing = null;
    edits.delete(tid);
    if (!own) toldGone("The comment you were editing was deleted", words);
  }
  function toldGone(text, words) {
    toast(text, words ? { ms: 10000, action: { label: "Copy your words", onClick: () => { navigator.clipboard?.writeText(words).catch((er) => toast(er.message, { error: true })); } } } : {});
  }

  // A thread and its replies go for good, so it asks first (as in a doc).
  async function deleteThread(t) {
    // (A reply that came in while it asked: it asks again, with that one counted.)
    for (let n = -1, now; (now = threads.thread(t.id)) && now.messages.length - 1 > n;) {
      n = now.messages.length - 1;
      const yes = await confirmDialog({
        title: "Delete this comment?", body: n ? `The comment and its ${n} repl${n === 1 ? "y" : "ies"} go for good.` : "It goes for good.",
        confirm: "Delete", danger: true,
      });
      if (!yes) return;
    }
    if (!threads.thread(t.id)) return;      // gone meanwhile
    if (C.pop?.tid === t.id) C.pop.deleting = true;
    try { await threads.removeThread(t.id); } catch (er) { if (C.pop) C.pop.deleting = false; throw er; }
    replies.delete(t.id);
    edits.delete(t.id);
    if (C.pop?.tid === t.id) closePop();
  }
  let dropping = null;
  async function deleteReply(t, m) {
    if (!(await confirmDialog({ title: "Delete this reply?", body: "It goes for good.", confirm: "Delete", danger: true }))) return;
    if (!threads.thread(t.id)?.messages.some((x) => x.id === m.id)) return;      // gone meanwhile
    // An edit of it goes with it, once it is deleted: if it can't be, the words are still there.
    dropping = m.id;
    try { await threads.removeMessage(t.id, m.id); } finally { dropping = null; }
    if (edits.get(t.id)?.mid === m.id) edits.delete(t.id);
    if (C.pop?.editing === m.id) { C.pop.editing = null; renderPop(); }
  }

  layer.addEventListener("click", (e) => {
    if (!C.pop || !C.pop.card.contains(e.target)) return;
    const t = threads.thread(C.pop.tid);
    if (!t) return;
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("c-close")) closePop();
    else if (b.classList.contains("c-see-since")) host.seeSince?.(t.anchor.board, leftAt(t));
    else if (b.classList.contains("c-see")) { const m = t.messages.find((x) => x.id === b.dataset.m); if (m) host.seeChange?.(t.anchor.board, m.at); }
    else if (b.classList.contains("c-ask-copy")) {
      const words = forAgent.dataset.words || askAgentWords(title());
      Promise.resolve(navigator.clipboard?.writeText(words)).then(() => { b.textContent = "Copied"; }, () => toast(words, { ms: 10000 }));
    }
    else if (b.classList.contains("c-resolve")) {
      const was = !!t.resolved;
      const tid = t.id, set = (on) => threads.resolve(tid, on).catch((er) => { toast(er.message, { error: true }); throw er; });
      set(!was).then(() => {
        if (was) return;
        if (C.pop?.tid === tid) closePop();
        toast("Resolved", { ms: 6000, action: { label: "Undo", onClick: () => set(false).catch(() => {}) } });
      }, () => {});
    } else if (b.classList.contains("c-more")) {
      const m = t.messages.find((x) => x.id === b.dataset.m);
      if (!m) return;
      const mine = m.author?.kind === "person";
      const head = m === t.messages[0];
      openMenu(b, [
        { label: "Edit", icon: "edit", disabled: !mine, onSelect: () => { if (C.pop?.tid === t.id) { C.pop.editing = m.id; renderPop(); } } },
        { label: head ? "Delete comment" : "Delete", icon: "trash", danger: true, disabled: !mine,
          onSelect: () => (head ? deleteThread(t) : deleteReply(t, m)).catch((er) => toast(er.message, { error: true })) },
        "-",
        { label: "Copy link to comment", icon: "link", onSelect: () => copyLink(t.id) },
      ], { align: "right" });
    }
  });

  function copyLink(tid) {
    const url = `${location.origin}${location.pathname}#comment-${tid}`;
    try { navigator.clipboard.writeText(url).then(() => toast("Link copied"), () => toast(url, { ms: 6000 })); } catch { toast(url, { ms: 6000 }); }
  }

  // Go to a thread: its page, its pin in the middle, its popover open.
  async function focusThread(tid) {
    // A thread opened while playing (from All comments): back to the design first, where its pin is.
    if (host.focusOpen()) host.leaveFocus?.();
    if (!threads.state.loaded) await threads.load();
    let t = threads.thread(tid);
    if (!t) { await threads.load(); t = threads.thread(tid); }     // made a moment ago, perhaps
    if (!t) { toast("That comment isn't here any more"); return false; }
    if (t.kind === "chat") return false;
    const page = pageOfThread(t);
    if (page && page !== host.pageId()) host.go(page);
    host.toThread?.(t);      // an animation goes to the moment it was made at
    const p = pointOf(t);
    const r = areaOf(t);
    // An area is shown whole, with room for its card.
    if (r) host.centerOn(r.x + r.w / 2, r.y + r.h / 2, Math.min(Math.max(host.z(), 0.4), (stage.clientWidth * 0.6) / r.w, (stage.clientHeight * 0.7) / r.h));
    else if (p) host.centerOn(p.x, p.y, Math.max(host.z(), 0.4));
    if (t.resolved) C.forced = t.id;
    openThread(t.id);
    return true;
  }

  // ---------- the All comments panel

  function togglePanel(open = !C.panel) {
    if (!open) { C.panel?.remove(); C.panel = null; more?.setAttribute("aria-expanded", "false"); return; }
    if (C.panel) return;
    onPanel("comments");
    const el = document.createElement("aside");
    el.className = "c-panel";
    el.id = "comments-panel";
    el.setAttribute("aria-label", "All comments");
    el.innerHTML = `<div class="c-panel-head"><span class="title">All comments</span><span class="grow"></span>
      <button type="button" class="text-btn c-resolve-all">Resolve all</button>
      <button type="button" class="icon-btn c-filter" aria-label="Filter" aria-haspopup="menu" data-tip="Filter" data-tip-pos="left">${icon("filter", 16)}</button>
      <button type="button" class="icon-btn c-panel-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="c-seg" role="group" aria-label="Show"><button type="button" data-show="asks"></button><button type="button" data-show="waits"></button><button type="button" data-show="answered"></button><button type="button" data-show="all"></button></div>
      <div class="c-panel-body"></div>`;
    document.body.append(el);
    C.panel = el;
    el.querySelector(".c-panel-close").addEventListener("click", () => togglePanel(false));
    // Every open thread at once: asked first, as it is one click from Close.
    el.querySelector(".c-resolve-all").addEventListener("click", async () => {
      const n = threads.comments().filter((t) => !t.resolved).length;
      if (n > 1 && !(await confirmDialog({ title: `Resolve all ${n} comments?`, body: "They move to Resolved, where each can be reopened.", confirm: "Resolve all" }))) return;
      threads.resolveAll().then((r) => toast(r.resolved ? `Resolved ${r.resolved} comment${r.resolved === 1 ? "" : "s"}` : "Nothing to resolve")).catch((er) => toast(er.message, { error: true }));
    });
    el.querySelector(".c-filter").addEventListener("click", (e) => {
      const set = (f) => { C.filter = f; renderPanel(); };
      openMenu(e.currentTarget, [
        { label: "Open", checked: C.filter === "open", onSelect: () => set("open") },
        { label: "Resolved", checked: C.filter === "resolved", onSelect: () => set("resolved") },
      ], { align: "right" });
    });
    // Which ones: the ones still waiting for an answer, the ones the agent answered, or all.
    el.querySelector(".c-seg").addEventListener("click", (e) => { const b = e.target.closest("[data-show]"); if (b) { C.show = b.dataset.show; renderPanel(); } });
    el.querySelector(".c-panel-body").addEventListener("click", (e) => {
      const item = e.target.closest("[data-thread]");
      if (!item) return;
      // On a phone the list spans the screen over the comment it opens, so it steps aside.
      if (window.matchMedia?.("(max-width: 640px)").matches) togglePanel(false);
      focusThread(item.dataset.thread);
    });
    // Enter or Space on an item opens it, as a click does.
    el.querySelector(".c-panel-body").addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const item = e.target.closest("[data-thread]");
      if (!item || e.target !== item) return;
      e.preventDefault();
      e.stopPropagation();
      item.click();
    });
    renderPanel();
  }

  // asks: the agent asked him something and he hasn't said anything since (it opened the thread, or its last words end in
  // a question: threads.js statusOf); answered: he asked and the agent's words are the last; waits: his are (none from the
  // agent, or written after its answer); offline: not sent yet.
  const stateOf = (t) => (t.waiting || t.messages.some((m) => m.waiting) ? "offline" : ({ asks: "asks", answered: "answered" })[statusOf({ ...t, resolved: false })] || "waits");
  const stateHtml = (t) => ({
    asks: `<span class="c-state asks">${icon("sparkle", 11)}Asks you</span>`,
    answered: `<span class="c-state answered">${icon("sparkle", 11)}Agent answered</span>`,
    waits: `<span class="c-state waits"><span class="dot" aria-hidden="true"></span>${t.messages.some((m) => m.author?.kind === "agent") ? "Your reply not answered yet" : "Not answered yet"}</span>`,
    offline: `<span class="c-state waits">Waiting for the connection</span>`,
  })[stateOf(t)];

  function renderPanel() {
    if (!C.panel) return;
    const body = C.panel.querySelector(".c-panel-body");
    const keep = (t) => (C.filter === "resolved" ? t.resolved : !t.resolved);
    const all = threads.comments().filter(keep);
    // At a glance, of the open ones: which ask him something (first: they wait for him), which the agent answered, and
    // which still wait for the agent.
    const st = new Map(all.map((t) => [t.id, stateOf(t)])), kindOf = (t) => (st.get(t.id) === "offline" ? "waits" : st.get(t.id));
    const n = { asks: 0, waits: 0, answered: 0, all: all.length };
    for (const t of all) n[kindOf(t)]++;
    const seg = C.panel.querySelector(".c-seg");
    let show = C.filter === "resolved" ? "all" : C.show || "all";
    if (show === "asks" && !n.asks) show = "all";
    seg.hidden = C.filter === "resolved" || !all.length;
    for (const b of seg.querySelectorAll("[data-show]")) {
      const k = b.dataset.show;
      b.hidden = k === "asks" && !n.asks;      // (only while something asks him)
      b.innerHTML = `${{ asks: "Asks you", waits: "Not answered", answered: "Answered", all: "All" }[k]} <span class="n">${n[k]}</span>`;
      b.setAttribute("aria-pressed", String(k === show));
    }
    const list = all.filter((t) => show === "all" || kindOf(t) === show).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // Shown all: what asks him comes first, on its own, above the pages.
    const asking = show === "all" && C.filter !== "resolved" ? list.filter((t) => kindOf(t) === "asks") : [];
    if (asking.length) for (const t of asking) list.splice(list.indexOf(t), 1);
    const pages = host.pages();
    const groups = new Map(pages.map((p) => [p.id, []]));
    for (const t of list) {
      const pg = pageOfThread(t);
      if (!groups.has(pg)) groups.set(pg, []);
      groups.get(pg).push(t);
    }
    const cur = host.pageId();
    const name = (pid) => pages.find((p) => p.id === pid)?.name || (host.kind === "whiteboard" ? "Whiteboard" : "Other");
    let html = "";
    const sections = [...(asking.length ? [["asks", asking]] : []), ...groups];
    for (const [pid, ts] of sections) {
      if (!ts.length) continue;
      html += pid === "asks" && ts === asking ? `<section class="c-asks"><div class="c-group"><span>Asks you</span></div>`
        : `<section><div class="c-group"><span>${esc(name(pid))}</span>${pid === cur ? '<span class="viewing">Viewing</span>' : ""}</div>`;
      for (const t of ts) {
        const m = t.messages[0];
        const replies = t.messages.length - 1;
        html += `<div class="c-item${C.open === t.id ? " open" : ""}" data-thread="${esc(t.id)}" role="button" tabindex="0">
          <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${face(m.author)}</span>
          <span class="name">${esc(shown(m.author)?.name || "")}</span><span class="time">${esc(shortTime(m.at))}</span><span class="where">· ${esc(anchorLabel(t))}</span></div>
          <div class="c-text">${esc(m.text)}</div>
          <div class="c-foot">${t.resolved ? "" : stateHtml(t)}${replies ? `<span class="c-replies">${replies} repl${replies === 1 ? "y" : "ies"}</span>` : ""}</div>
        </div>`;
      }
      html += "</section>";
    }
    const none = show !== "all" && all.length ? ({ answered: "None answered yet.", asks: "Nothing asks you.", waits: "All answered." })[show] : "";
    const empty = { open: "No open comments. Turn on the comment tool (C) and click anywhere to add one" + (host.areas ? ", or drag over an area." : "."), resolved: "No resolved comments." }[C.filter];
    body.innerHTML = html || `<p class="c-empty">${esc(none || empty)}</p>`;
    C.panel.querySelector(".c-resolve-all").disabled = !threads.comments().some((t) => !t.resolved);
  }

  // ---------- the page bar's button, keys, live

  btn?.addEventListener("click", () => setMode(!C.on));
  // The rows of the arrow beside it (artifact.js opens them, before this file is in as well).
  const menu = () => { const n = markButton(); return [{ label: n ? `Show all comments · ${n} ask${n === 1 ? "s" : ""} you` : "Show all comments", icon: "list", checked: !!C.panel, onSelect: () => togglePanel() },
    canHide() && { label: "Hide comments", checked: C.hide, hint: isMac() ? "⇧⌥⌘M" : "Ctrl+Alt+Shift+M", onSelect: hidePins }].filter(Boolean); };
  // The pins out of the way of what they are on, until they are shown again, a comment is to be made (it would be gone
  // once it is there) or the page is opened anew. The open comment's always shows.
  const canHide = () => ["design", "whiteboard", "slides"].includes(host.kind);
  const quietPins = (show = false) => { if (show) C.hide = false; layer.classList.toggle("quiet", C.hide); };
  function hidePins() {
    C.hide = !C.hide;
    quietPins();
    toast(C.hide ? "Comments hidden" : "Comments shown");
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    if (C.moving) { e.stopImmediatePropagation(); endMove(false); return; }
    // An area being drawn: Escape calls off the drawing only, and Comment stays on (a second Escape ends it).
    if (C.drawn && endArea) { e.stopImmediatePropagation(); endArea(); return; }
    if (document.querySelector(".menu")) return;
    // Playing: a thread opened from the list shows over Play and Escape closes it; else Escape is Play's (the
    // comment tool or a draft behind it would take it unseen).
    // (A design's Play only: a deck being presented covers the card, and its Escape ends the show.)
    if (host.focusOpen()) { if (C.pop && document.body.classList.contains("play-open")) { e.stopImmediatePropagation(); closePop(); } return; }
    if (C.pop?.editing) return;
    // Escape in a rename, the find box or any other field is that field's (it cancels there), not comment mode's.
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") && !e.target.closest(".c-card")) return;
    if (C.draft && !C.draft.kept) { e.stopImmediatePropagation(); keepDraft(); return; }
    if (C.pop) { e.stopImmediatePropagation(); closePop(); return; }
    if (C.on) { e.stopImmediatePropagation(); setMode(false); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || host.focusOpen() || host.dragging?.()) return;
    if (document.body.classList.contains("vh-viewing")) return;     // an old version on screen
    const its = pressed(host.kind || "design", e).has("comment");
    if (canHide() && pressed(host.kind, e).has("hideComments")) { e.preventDefault(); hidePins(); return; }
    if (its && e.altKey) { e.preventDefault(); setMode(!C.on); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // (A key another tool took, like R on slides, still ends comment mode below; only C waits for it.)
    if (e.key.length === 1 && (host.typingInto?.() || (e.defaultPrevented && !C.on))) return;      // a letter typed into a selected text of an artboard
    const k = e.key.toLowerCase();
    if (its) { e.preventDefault(); setMode(!C.on); }
    else if (C.on && "vhtasprolf".includes(k) && k.length === 1) setMode(false);
  });
  document.querySelector("#toolbar")?.addEventListener("pointerdown", (e) => { if (C.on && e.target.closest("[data-tool]")) setMode(false); });

  // A click away from an open comment box closes it: the open thread, and a new comment (kept as a draft when it
  // has words).
  function clickAway() {
    if (C.pop) closePop();
    keepDraft();
  }
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.(".c-card, .pin, .menu, .c-panel, dialog, .toast")) return;
    if (C.on && stage.contains(e.target)) return;    // the comment tool handles it
    clickAway();
  }, true);
  // A click into a board that takes clicks (one being played or edited) never reaches this page: the page loses focus.
  window.addEventListener("blur", () => setTimeout(() => {
    const a = document.activeElement;
    if (a?.tagName === "IFRAME" && stage.contains(a)) clickAway();
  }, 0));

  host.onView(place);
  // Another page: an open thread or a new comment box from the page left behind closes (a new one's words are kept).
  // (A thread with no page, made through the API, belongs to every page.)
  let lastPage = host.pageId();
  host.onRender((how) => {
    const cur = host.pageId();
    const popPage = C.pop && pageOfThread(threads.thread(C.pop.tid) || {});
    if (C.pop && popPage != null && popPage !== cur) closePop();
    const dp = draftPage(C.draft);
    if (C.draft && !C.draft.kept && dp != null && dp !== cur) keepDraft();
    if (cur !== lastPage) { lastPage = cur; if (C.hover) setHover(null); }
    renderPins();
    if (!how?.moving) { renderPanel(); follow(); }      // the list doesn't change while something is dragged
  });
  // An artboard drawn again (an agent rewrote it): its comments look for their words there.
  host.onFrame?.(() => follow());
  threads.subscribe(() => {
    // A comment that waited for the connection went out: its card and pin follow it to its id on the server.
    if (C.pop && C.pop.tid.startsWith?.("w")) { const t = threads.thread(C.pop.tid); if (t && t.id !== C.pop.tid) { C.pop.tid = t.id; C.open = t.id; } }
    for (const [tid, an] of moved) { const t = threads.thread(tid); if (t) t.anchor = an; }
    renderPins(); renderPop(); renderPanel();
    agentSpoke();
    follow();
  });

  // What an agent says on a comment while the page is open is said here too, with its words, and Open goes to it:
  // otherwise only a small mark on the pin tells. Not what was there when the page opened, nor the comment open on the
  // screen (it shows there), nor one resolved. An agent working through many answers one a second: the ones that come
  // while its toast is still up go into that one toast, with how many ask him.
  const heard = new Set();
  let heardFirst = false, spoke = null;      // spoke: {el, list} the toast up now
  function agentSpoke() {
    if (!threads.state.loaded) return;
    const came = [];
    for (const t of threads.comments()) for (const m of t.messages) {
      if (m.author?.kind !== "agent" || heard.has(m.id)) continue;
      heard.add(m.id);
      if (heardFirst && !t.resolved && C.open !== t.id) came.push({ t, m });
    }
    heardFirst = true;
    if (!came.length) return;
    const who = came[0].m.author?.name || "Your agent";
    const list = spoke?.el.isConnected ? [...spoke.list.filter((x) => !came.some((y) => y.t.id === x.t.id)), ...came] : came;
    spoke?.el.remove();
    if (list.length > 1) {
      const asks = list.filter(({ m }) => asksQuestion(m.text)).length, all = new Set(list.map((x) => x.t.id)).size;
      const el = toast(`${who} answered ${all} comments${asks ? `; ${asks} ask${asks === 1 ? "s" : ""} you` : ""}`, { ms: 10000, action: { label: "See them", onClick: () => togglePanel(true) } });
      spoke = { el, list };
      return;
    }
    const { t, m } = list[0], words = String(m.text || "").replace(/\s+/g, " ").trim();
    const said = words.length > 90 ? words.slice(0, 89) + "…" : words;
    spoke = { el: toast(`${who} ${m.author?.kind === "agent" && asksQuestion(m.text) ? "asks you" : m === t.messages[0] ? "commented" : "answered"}: “${said}”`, { ms: 10000, action: { label: "Open", onClick: () => focusThread(t.id) } }), list };
  }
  window.addEventListener("resize", place);
  setInterval(() => { if (C.panel) renderPanel(); if (C.pop && !C.pop.editing) renderPop(); }, 60000);

  function fromHash() {
    const m = decoded(location.hash || "").match(/^#comment-(.+)$/);
    if (m) focusThread(m[1]);
  }
  window.addEventListener("hashchange", fromHash);
  threads.load().then(() => {
    renderPins();
    // A new comment left unposted on an earlier visit comes back, closed, on its pin.
    const saved = store.get("new");
    if (saved?.anchor && !C.draft) makeDraft(saved.anchor, saved.page ?? null, saved.text, true);
    fromHash();
  });

  // A comment on an element inside a board: x, y from the board's top left, element in words.
  // Words picked in a line of code or on a Markdown page (code.js): the pin at w, where they end or in the margin beside them.
  // Comment mode stays as it was: off, the next words can be picked straight away.
  function commentOnWords(item, words, w) {
    startDraft(w, { item, words });
  }

  function commentOnElement(file, x, y, element) {
    const b = host.board(file);
    if (b) startDraft({ x: b.x + x, y: b.y + y }, { board: file, element });
  }

  return {
    setMode, togglePanel, menu, commentOn, commentAt, commentOnElement, commentOnWords, focusThread, openThread, recount: () => readOthers(),
    closePanel: () => togglePanel(false),
    get on() { return C.on; },
  };
}
