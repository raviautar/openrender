// OpenRender whiteboard editor: the tools in the bottom bar (with the draw tray, the shape grid and the
// sticker picker), making things, selecting, moving, resizing, connectors and their side dots, text typed in
// place, the bar above a selection, the right-click menu, copy and paste, grouping, locking and undo. Every edit
// becomes board ops (board-ops.js) handed to whiteboard.js, which shows them at once and sends them.
//
// Keys: V select, H hand, T text, F (or #) section, S sticky, P draw, R shape, L connector. Space-drag, a middle or
// a right-button drag pans (pan.js). Delete removes, Escape clears, arrows nudge (Shift: 10 px), Enter edits the
// text of the selection, typing with an empty sticky or shape selected writes into it. ⌘Z undo, ⇧⌘Z redo, ⌘C copy,
// ⌘V paste, ⌘D duplicate, ⌘A select all, ⌘G group, ⇧⌘G ungroup, ⇧⌘L lock, ⌥⌘L copy a link to the item.
//
// Stickies stay square when resized; shapes keep their proportions with Shift; pictures keep theirs unless Shift.

import { icon, esc, toast, openMenu, menuOpen, store, addToolsToggle, shownBottom, barLeft, onPanels, use } from "./ui.js";
import { randomId, FILLS, INKS, SHAPES, TURNS, ordered, STICKY_SIZE, PAGECARD, pasteOps, pastedWords, TABLE_COL, TABLE_ROW, TABLE_MAX, FIELDS } from "./board-ops.js";
import { keepAside, SHARE } from "./file-parts.js";
import { wordsBeside, adding } from "./doc-pictures.js";
import { serverInfo } from "./server-info.js";
import { distributeMoves } from "./space-out.js";
import { nearestSide, sidePoint, sectionAt, union, contains, defaultSize, titleRoom, clearSpot } from "./board-geom.js";
import { drawItem, shapeIcon, TEXT_SIZES, PEN, SHAPE_LABELS, fillOf, inkOf, svgEl, fitText } from "./wb-draw.js";
import { searchStickers, stickerSvg, stickerLabel } from "./stickers.js";
import { initBoardMore } from "./wb-more.js";
import { fillRich, readRich, atMenu, pagesForAt, hasRefs, composing } from "./wb-refs.js";
import { actMoves, panGesture, pressesIt, rightPress } from "./pan.js";
import { heldMs, keepTouchFocus } from "./pinch.js";
import { keepAboveKeyboard } from "./wb-keyboard.js";
import { pressed } from "./keys.js";
import { webHref } from "./links.js";
import { stickersOn } from "./votes.js";
import { nameHint, nameMoved } from "./name-hint.js";

const $ = (s) => document.querySelector(s);
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = (e) => (IS_MAC ? e.metaKey : e.ctrlKey);
const K = (s) => (IS_MAC ? s : s.replace("⇧", "Shift+").replace("⌥", "Alt+").replace("⌘", "Ctrl+").replace("⌫", "Del"));
const CLIP = "openrender/whiteboard";
const clone = (v) => JSON.parse(JSON.stringify(v));
const round = (v) => Math.round(v);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const DRAFT = "draft-connector";
// A phone or a tablet: a finger, no mouse, and a keyboard that covers half of what shows.
const touchOnly = () => typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;

const TOOLS = {
  select: { label: "Select", key: "V", icon: "cursor" },
  hand: { label: "Hand", key: "H", icon: "hand" },
  text: { label: "Text", key: "T", icon: "text" },
  section: { label: "Section", key: "F", icon: "hash" },
  sticky: { label: "Sticky note", key: "S", icon: "sticky" },
  draw: { label: "Draw", key: "P", icon: "draw" },
  connector: { label: "Connector", key: "L", icon: "connector" },
  sticker: { label: "Stickers", key: "", icon: "sticker" },
  media: { label: "Media", key: "", icon: "image" },
};
const FILL_NAMES = Object.keys(FILLS);
const PERSON_FILLS = ["yellow", "orange", "pink", "green", "blue", "purple"];
const INK_LIST = [["Default", ""], ...Object.keys(INKS).map((k) => [cap(k), k])];
const BORDERS = [["None", 0], ["Thin", 1], ["Medium", 2], ["Thick", 4]];
const WIDTHS = [["Fine", 2], ["Medium", 4], ["Bold", 8], ["Wide", 20]];
const TEXTY = new Set(["sticky", "shape", "text"]);
const DOTTED = new Set(["sticky", "shape", "text", "section", "image", "video", "table", "pagecard"]);

export function initBoardEdit(D) {
  const S = D.S, stage = D.stage, world = D.world;
  const overlay = $("#overlay"), marks = overlay.querySelector(".marks"), bar = $("#toolbar");
  const E = {
    tool: "select", held: false, space: false,
    shape: SHAPES.includes(store("oa-wb-shape")) ? store("oa-wb-shape") : "rect",
    pen: { tool: PEN[store("oa-wb-pen")] || store("oa-wb-pen") === "eraser" ? store("oa-wb-pen") : "pen", color: store("oa-wb-ink") || "ink" },
    sticker: null,
    sel: new Set(), act: null, editing: null, pop: null, floatBar: null, barKey: null, ghost: null, connectFrom: null,
    clip: null, pasteN: 0, pasteAt: 0, tray: null,
  };
  const cur = () => S.shown;
  let more = null;              // tables, videos, lists and links (wb-more.js)
  const item = (id, b = cur()) => b.items[id];
  const isLocked = (id) => !!item(id)?.locked;
  const onPage = (id) => { const it = item(id); return !!it && D.pageOf(it) === S.pageId; };
  const boxOf = (id) => D.itemBox(id);
  const personFill = () => {
    const saved = store("oa-wb-fill");
    if (FILL_NAMES.includes(saved)) return saved;
    let h = 0;
    for (const ch of D.user) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PERSON_FILLS[h % PERSON_FILLS.length];
  };

  // ---------- selection: an item in a group brings the whole group

  function groupOf(id) {
    const g = item(id)?.group;
    if (!g) return [id];
    return D.idsOnPage().filter((k) => item(k).group === g);
  }
  function setSel(ids) {
    E.sel = new Set(ids.filter(onPage));
    renderOverlay();
  }
  // Sections bring the items inside them (and theirs) along when they move.
  function withChildren(ids) {
    const out = new Set(ids);
    const all = D.idsOnPage();
    let grew = true;
    while (grew) {
      grew = false;
      for (const k of all) {
        const p = item(k).parent;
        if (p && out.has(p) && !out.has(k)) { out.add(k); grew = true; }
      }
    }
    return [...out];
  }

  // These and the stickers on them (votes and remarks): a sticker goes where the item it sits on goes, unless it is locked.
  function withRiders(ids, b = S.data) {
    const set = new Set(ids);
    for (const [st, on] of stickersOn(b, S.pageId, D.boxFor(b))) if (set.has(on) && !isLocked(st)) set.add(st);
    return [...set];
  }

  // ---------- hit tests, in canvas pixels

  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  const strokeCache = new Map();
  function strokePts(it) {
    let c = strokeCache.get(it.d);
    if (!c) {
      const nums = String(it.d).match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) || [];
      c = [];
      for (let i = 0; i + 1 < nums.length; i += 2) c.push([nums[i], nums[i + 1]]);
      if (strokeCache.size > 3000) strokeCache.clear();
      strokeCache.set(it.d, c);
    }
    return c;
  }
  function nearPath(w, pts, tol) {
    for (let i = 1; i < pts.length; i++) if (distSeg(w.x, w.y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= tol) return true;
    return false;
  }
  function hitStroke(id, w, tol) {
    const it = item(id);
    const b = boxOf(id);
    const sw = (it.width || PEN[it.tool]?.width || 2.5) / 2 + tol;
    if (w.x < b.x - sw || w.x > b.x + b.w + sw || w.y < b.y - sw || w.y > b.y + b.h + sw) return false;
    const pts = strokePts(it).map(([x, y]) => ({ x: it.x + x, y: it.y + y }));
    if (pts.length === 1) return Math.hypot(w.x - pts[0].x, w.y - pts[0].y) <= sw;
    return nearPath(w, pts, sw);
  }
  const titleBox = (it) => { const h = Math.max(28, titleRoom(it)); return { x: it.x, y: it.y - h, w: Math.min(it.w, (320 * h) / 28), h }; };
  const inBox = (w, b, pad = 0) => b && w.x >= b.x - pad && w.x <= b.x + b.w + pad && w.y >= b.y - pad && w.y <= b.y + b.h + pad;

  function hitItem(id, w, tol) {
    const it = item(id);
    if (!it || id === DRAFT) return false;
    if (it.kind === "connector") {
      const pts = D.routeOf(id);
      return !!pts && nearPath(w, pts, tol + (it.width || 2) / 2 + 3);
    }
    if (it.kind === "stroke") return hitStroke(id, w, tol);
    if (it.kind === "section") return inBox(w, boxOf(id)) || inBox(w, titleBox(it));
    return inBox(w, boxOf(id));
  }

  // The topmost item under a point; skip: ids to look past.
  function hitTest(w, skip = null, filter = null) {
    const tol = 5 / S.z;
    const ids = D.idsOnPage();
    for (let i = ids.length - 1; i >= 0; i--) {
      const id = ids[i];
      if (skip?.has(id) || (filter && !filter(item(id)))) continue;
      if (hitItem(id, w, tol)) return id;
    }
    return null;
  }

  // ---------- the marks over the board: outlines, handles, side dots, the bar above

  function renderOverlay(rebuildBar = true) {
    for (const k of [...E.sel]) if (!onPage(k)) E.sel.delete(k);
    marks.replaceChildren();
    for (const d of S.els.values()) d.el.classList.remove("sel");
    const ids = [...E.sel];
    if (!ids.length || E.act?.hideMarks) { hideBar(); return; }
    if (E.editing) hideBar();
    const single = ids.length === 1;
    const editable = !D.readOnly;
    for (const id of ids) {
      const it = item(id);
      if (it.kind === "connector") {
        D.el(id)?.classList.add("sel");
        const pts = D.routeOf(id);
        if (!pts || E.editing) continue;
        if (single && editable && !it.locked) {
          endHandle(id, "from", pts[0]);
          endHandle(id, "to", pts[pts.length - 1]);
        }
        continue;
      }
      const b = boxOf(id);
      if (!b) continue;
      const p = D.toScreen(b.x, b.y), w = b.w * S.z, h = b.h * S.z;
      const sel = mark("sel-box wb-selbox" + (D.readOnly ? " look" : ""));
      Object.assign(sel.style, { left: p.x + "px", top: p.y + "px", width: w + "px", height: h + "px" });
      if (it.locked) lockBadge(p.x + w - 8, p.y - 18);
      if (!single || !editable || it.locked || E.editing) continue;
      // The handles go over the dots: a finger's reach of a dot (whiteboard.css) doesn't cover a handle.
      if (DOTTED.has(it.kind)) {
        const off = 14;
        sideDot(id, "top", p.x + w / 2, p.y - off, w);
        sideDot(id, "right", p.x + w + off, p.y + h / 2, h);
        sideDot(id, "bottom", p.x + w / 2, p.y + h + off, w);
        sideDot(id, "left", p.x - off, p.y + h / 2, h);
      }
      if (it.kind === "text") { handle(id, "l", p.x, p.y + h / 2); handle(id, "r", p.x + w, p.y + h / 2); }
      else if (it.kind !== "stroke") for (const c of ["nw", "ne", "sw", "se"]) handle(id, c, p.x + (c[1] === "e" ? w : 0), p.y + (c[0] === "s" ? h : 0));
      if (it.kind === "table") more?.overlay(id, p, w, h);
    }
    if (!single) {
      const u = union(ids.map((k) => (item(k).kind === "connector" ? null : boxOf(k))));
      if (u) {
        const a = D.toScreen(u.x, u.y);
        const g = mark("wb-group-box" + (ids.every((k) => item(k).group && item(k).group === item(ids[0]).group) ? " grouped" : ""));
        Object.assign(g.style, { left: a.x - 4 + "px", top: a.y - 4 + "px", width: u.w * S.z + 8 + "px", height: u.h * S.z + 8 + "px" });
      }
    }
    if (E.editing) return;
    if (rebuildBar || !E.floatBar) buildBar(ids); else placeBar();
  }

  function mark(cls) {
    const el = document.createElement("div");
    el.className = cls;
    marks.append(el);
    return el;
  }
  function lockBadge(x, y) {
    const el = mark("lock-badge");
    el.innerHTML = icon("lock", 11);
    el.title = "Locked";
    el.style.left = x + "px";
    el.style.top = y + "px";
  }
  function handle(id, which, x, y) {
    const el = mark("handle h-" + which);
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.addEventListener("pointerdown", (e) => startResize(e, id, which));
  }
  // length: the side's, on the screen. What a finger can hit of the dot (whiteboard.css) stays between the corners.
  function sideDot(id, side, x, y, length) {
    const el = mark("wb-dot d-" + side);
    el.style.setProperty("--hit", Math.round(Math.max(14, Math.min(36, length - 12))) + "px");
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.title = "Drag to connect";
    el.addEventListener("pointerdown", (e) => startConnect(e, id, side));
  }
  function endHandle(id, which, p) {
    const s = D.toScreen(p.x, p.y);
    const el = mark("handle round wb-end");
    el.style.left = s.x + "px";
    el.style.top = s.y + "px";
    el.addEventListener("pointerdown", (e) => startEndDrag(e, id, which));
  }

  // ---------- pointer

  stage.addEventListener("pointerdown", (e) => {
    // A right press pans from anywhere on the board, a selection's handles and dots included.
    const right = rightPress(e);
    if (e.target.closest(right ? "#float-bar, .pop, .menu, .wb-ghost, .wb-pop, [contenteditable='plaintext-only']"
      : "#float-bar, .handle, .wb-dot, .pop, .menu, .wb-ghost, .wb-pop, [contenteditable='plaintext-only']")) return;
    // A press beside the words being typed ends the typing and is a click like any other. A making tool in the hand makes
    // nothing with it, and a finger only lets go: its swipe would start while the keyboard goes down.
    if (E.editing) {
      // A double-tap: its first tap opened the words, the second lands on the same item, and typing goes on. (Ending it
      // there left iPhone Safari with half a page: it had begun to make room for the keyboard.)
      if (e.pointerType === "touch" && hitTest(D.toWorld(e.clientX, e.clientY)) === E.editing.id) { e.preventDefault(); keepTouchFocus(E.editing.target, undefined, 2000); return; }
      finishEdit();
      if (e.button === 0 && !right && !E.space && E.tool !== "hand" && (E.tool !== "select" || e.pointerType === "touch")) {
        if (!hitTest(D.toWorld(e.clientX, e.clientY))) setSel([]);
        return;
      }
    }
    if (E.act) return;
    closePop();
    closeTrays();
    if (E.ghost) { cancelGhost(); if (e.button === 0 && !right) return; }
    const pan = e.button === 1 || right || E.space || E.tool === "hand";
    if (pan) { startPan(e); return; }
    if (e.button !== 0) return;
    const w = D.toWorld(e.clientX, e.clientY);
    if (E.connectFrom) { finishConnectTo(w); return; }
    if (E.tool === "select") { selectDown(e, w); return; }
    if (D.readOnly) return;
    // A press that only closes a menu or the page list draws and places nothing.
    if (e.oaClosedMenu || [...document.querySelectorAll("#page-list, #zoom-menu")].some((m) => !m.hidden)) return;
    switch (E.tool) {
      case "text": startText(e, w); break;
      case "sticky": startSticky(e, w); break;
      case "draw": if (E.pen.tool === "eraser") startErase(e, w); else startStroke(e, w); break;
      case "section": case "shape": startFrame(e, w); break;
      case "connector": startFreeConnector(e, w); break;
      case "sticker": placeSticker(e, w); break;
      default: selectDown(e, w);
    }
  });
  const viewMoved = actMoves({ stage, act: () => E.act, panBy: (x, y) => D.setView(S.z, S.tx + x, S.ty + y) });
  const endAct = (e, cancel) => {
    const a = E.act;
    if (!a || e.pointerId !== a.id) return;
    E.act = null;
    try { stage.releasePointerCapture(a.id); } catch {}
    if (cancel) a.cancel?.(); else a.up?.(e);
    renderOverlay();
  };
  stage.addEventListener("pointerup", (e) => endAct(e, false));
  stage.addEventListener("pointercancel", (e) => endAct(e, true));

  function begin(e, act) {
    act.id = e.pointerId;
    E.act = act;
    try { stage.setPointerCapture(e.pointerId); } catch {}
    hideBar();
  }
  function cancelAct() {
    const a = E.act;
    if (!a) return;
    E.act = null;
    try { stage.releasePointerCapture(a.id); } catch {}
    a.cancel?.();
    renderOverlay();
  }

  // Middle, Space, Hand and right-button drags (pan.js): a right press that doesn't move opens the menu instead.
  const panner = panGesture({
    stage, view: () => ({ tx: S.tx, ty: S.ty }), setView: (tx, ty) => D.setView(S.z, tx, ty),
    openMenu: (e) => contextMenu(e),
  });
  function startPan(e) { begin(e, panner.act(e)); }

  // A finger on a phone: dragging moves the view, a tap selects (or opens a linked page), and only something
  // already selected moves under a finger, so a swipe to look around can't shift a sticky.
  function touchPan(e, tap) {
    const a = panner.act(e, false), sx = e.clientX, sy = e.clientY;
    let moved = false;
    begin(e, {
      move(ev) {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
        moved = true;
        a.move(ev);
      },
      up(ev) { a.up(ev); if (!moved) tap?.(); },
      cancel() { a.cancel(); },
    });
  }

  // A finger held still a moment on an item (a section, a sticky) lifts it: a drag then moves it with its group, as a
  // drag does once it is selected. One that moves sooner pans, a lift before then is a tap, and one held on without
  // moving opens the menu, a little later than elsewhere so the drag can start first (as on a design, edit.js).
  const LIFT_MS = 300, LIFT_MENU_MS = 900;
  function touchLift(e, w, ids, tap) {
    if (D.readOnly || ids.every(isLocked)) { touchPan(e, tap); return; }
    const sx = e.clientX, sy = e.clientY, target = e.target;
    let a = null, lifted = false, timer = 0, menuAt = 0, up = [];      // up: the items shown lifted
    // Lifted, the phone's own long-press menu waits until the finger lifts (also once it moves).
    const hold = (ev) => { lift(); ev.preventDefault(); ev.stopImmediatePropagation(); };
    const unhold = (ev) => {
      if (ev && ev.pointerId !== e.pointerId) return;
      window.removeEventListener("contextmenu", hold, true);
      for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, unhold, true);
    };
    const drop = () => { clearTimeout(timer); clearTimeout(menuAt); for (const el of up) el.classList.remove("lifting"); up = []; };
    const act = {
      move(ev) {
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy);
        if (far < 8) return;
        if (heldMs(e, ev) >= LIFT_MS) lift();
        if (lifted) { drop(); startMove(e, w, ids, true); E.act.move(ev); return; }
        if (!a) { clearTimeout(timer); a = panner.act(e, false); }
        a.move(ev);
      },
      up(ev) { drop(); if (a) a.up(ev); else tap?.(); },
      cancel() { drop(); a?.cancel(); },
    };
    const lift = () => {
      if (E.act !== act || a || lifted) return;
      lifted = true;
      if (!ids.every((k) => E.sel.has(k))) setSel(ids);
      up = ids.map((k) => S.els.get(k)?.el).filter(Boolean);
      for (const el of up) el.classList.add("lifting");
      navigator.vibrate?.(8);
      menuAt = setTimeout(() => {
        if (E.act !== act) return;
        drop();
        unhold();
        E.act = null;
        try { stage.releasePointerCapture(e.pointerId); } catch {}
        const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true, view: window, button: 2, clientX: sx, clientY: sy });
        ev.held = true;
        (target.isConnected ? target : stage).dispatchEvent(ev);
      }, LIFT_MENU_MS - LIFT_MS);
    };
    begin(e, act);
    window.addEventListener("contextmenu", hold, true);
    for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, unhold, true);
    timer = setTimeout(lift, LIFT_MS);
  }

  function selectDown(e, w) {
    const hit = hitTest(w);
    // A mention, a link to a page or a page card: a click (no drag) opens the page.
    // (Under a selection's marks too: look through what is at the point.)
    const refAt = () => {
      for (const el of document.elementsFromPoint?.(e.clientX, e.clientY) || [e.target]) {
        const r = el.closest?.("[data-pref]");
        if (r && world.contains(r)) return r.dataset.pref;
      }
      return null;
    };
    const ref = hit ? refAt() : null;
    if (e.pointerType === "touch" && !e.shiftKey) {
      if (!hit) { touchPan(e, () => { if (E.sel.size) setSel([]); }); return; }
      const ids = groupOf(hit);
      if (E.sel.has(hit) && !D.readOnly) { startMove(e, w, ids, true, ref); return; }
      const tap = () => { if (ref) { setSel([]); D.openPage(ref); } else setSel(ids); };
      if (ref) touchPan(e, tap); else touchLift(e, w, ids, tap);
      return;
    }
    if (hit) {
      const ids = groupOf(hit);
      if (e.shiftKey) {
        // ⇧ adds to what is picked, or takes it out; ⇧ and a drag moves what is picked in a straight line (as in Figma):
        // one already picked comes out only when the pointer doesn't move.
        const on = E.sel.has(hit);
        const flip = () => { for (const k of ids) { if (on) E.sel.delete(k); else E.sel.add(k); } renderOverlay(); };
        if (D.readOnly) { flip(); return; }
        if (!on) flip();
        startMove(e, w, [...E.sel], true, null, on ? flip : () => {});
        return;
      }
      const was = E.sel.has(hit);
      // Inside a section that isn't selected a drag never moves it (somebody missed a sticky, say): it draws a selection
      // box, and a click selects the section. Its title moves it at once, and once selected a drag anywhere in it does.
      // (A sticky still moves at once: that is what stickies are for.)
      const it = item(hit);
      if (!was && it?.kind === "section" && !inBox(w, titleBox(it))) { sectionPress(e, w, ids); return; }
      if (!was) setSel(ids);
      if (!D.readOnly) startMove(e, w, ids, was, ref);
      else if (ref) D.openPage(ref);
      return;
    }
    startMarquee(e, w);
  }

  // A section's title is what moves it from a standstill: the pointer says so over it (items take no pointer events).
  let overTitle = null;
  stage.addEventListener("pointermove", (e) => {
    let on = null;
    if (!e.buttons && e.pointerType === "mouse" && E.tool === "select" && !E.act) {
      const w = D.toWorld(e.clientX, e.clientY), id = hitTest(w), it = id && item(id);
      if (it?.kind === "section" && inBox(w, titleBox(it))) on = id;
    }
    if (on === overTitle) return;
    if (overTitle) D.el(overTitle)?.classList.remove("title-hover");
    overTitle = on;
    if (on) D.el(on)?.classList.add("title-hover");
    stage.classList.toggle("over-sec-title", !!on);
  });

  function sectionPress(e, w, ids) {
    const sx = e.clientX, sy = e.clientY;
    begin(e, {
      move(ev) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        startMarquee(e, w, { inside: ids[0] });
        E.act?.move?.(ev);
      },
      up() { setSel(ids); },
    });
  }

  // Ops that move items by dx, dy: free connector ends move too; attached ones follow their items.
  function moveOps(ids, dx, dy, b = S.data) {
    const ops = [];
    for (const id of ids) {
      const it = S.data.items[id] && b.items[id];     // (gone meanwhile: nothing to move)
      if (!it || it.locked) continue;
      if (it.kind === "connector") {
        const set = {};
        if (it.from && it.from.item == null) set.from = { x: round(it.from.x + dx), y: round(it.from.y + dy) };
        if (it.to && it.to.item == null) set.to = { x: round(it.to.x + dx), y: round(it.to.y + dy) };
        if (Object.keys(set).length) ops.push({ op: "item.update", id, set });
        continue;
      }
      ops.push({ op: "item.update", id, set: { x: round(it.x + dx), y: round(it.y + dy) } });
    }
    return ops;
  }

  // After a move or a resize: items now inside a section join it; items that left one leave it.
  function membershipOps(moved, shownBoard) {
    const ops = [];
    const movedSet = new Set(moved);
    for (const id of moved) {
      const it = shownBoard.items[id];
      if (!it || it.kind === "connector" || it.locked) continue;
      if (it.parent && movedSet.has(it.parent)) continue;          // it moved along with its section
      const skip = new Set(withChildren([id]));
      const box = D.boxFor(shownBoard)(id);
      if (!box) continue;
      const sec = sectionAt(shownBoard, S.pageId, box, skip);
      if ((sec || null) !== (it.parent || null)) ops.push({ op: "item.update", id, set: { parent: sec || null } });
    }
    return ops;
  }

  // Several things brought onto a section from outside it and let go with the pointer on it: all of them go in, in rows
  // in the order they were in (top to bottom, left to right), under what it holds already, and the section grows to hold
  // them. Moved as they lay, a spread-out selection mostly landed around the section, on its neighbours. -> ops or null
  const GATHER_GAP = 24;
  function gatherOps(ids, p) {
    const before = S.data, after = S.shown, all = new Set(withChildren(ids));
    const sec = sectionAt(after, S.pageId, { x: p.x, y: p.y, w: 0, h: 0 }, all);
    const s = sec && before.items[sec];
    if (!s || s.locked) return null;
    const top = ids.filter((id) => { const it = before.items[id]; return it && !["connector", "section", "sticker"].includes(it.kind) && !it.locked && !(it.parent && all.has(it.parent) && it.parent !== id); });
    const holds = new Set(Object.values(before.items).map((x) => x.parent).filter(Boolean));
    // Those already in it come into the rows too, so none is left under the others; one from outside at least.
    const coming = top.filter((id) => !holds.has(id));      // (a group keeps its own move)
    if (coming.length < 2 || coming.every((id) => before.items[id].parent === sec)) return null;
    const boxAfter = D.boxFor(after), boxBefore = D.boxFor(before);
    if (coming.every((id) => { const b = boxAfter(id); return b && contains(s, b); })) return null;      // they fit as they lie
    const order = coming.map((id) => [id, boxBefore(id)]).filter(([, b]) => b).sort(([, a], [, b]) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
    const cellW = Math.max(...order.map(([, b]) => b.w));
    const width = Math.max(s.w, cellW + 2 * GATHER_GAP), cols = Math.max(1, Math.floor((width - GATHER_GAP) / (cellW + GATHER_GAP)));
    let y = s.y + GATHER_GAP;
    for (const [id, it] of Object.entries(before.items)) if (it.parent === sec && !all.has(id)) { const b = boxBefore(id); if (b) y = Math.max(y, b.y + b.h + GATHER_GAP); }
    const ops = [], riders = stickersOn(before, S.pageId, boxBefore);
    let rowH = 0, col = 0;
    for (const [id, b] of order) {
      if (col === cols) { col = 0; y += rowH + GATHER_GAP; rowH = 0; }
      const it = before.items[id];
      const set = { x: round(s.x + GATHER_GAP + col * (cellW + GATHER_GAP) + (it.x - b.x)), y: round(y + (it.y - b.y)), parent: sec };
      ops.push({ op: "item.update", id, set });
      for (const [st, on] of riders) if (on === id && all.has(st)) ops.push(...moveOps([st], set.x - it.x, set.y - it.y, before));
      rowH = Math.max(rowH, b.h);
      col++;
    }
    const bottom = y + rowH + GATHER_GAP;
    if (bottom > s.y + s.h || width > s.w) ops.push({ op: "item.update", id: sec, set: { w: round(width), h: round(Math.max(s.h, bottom - s.y)) } });
    return ops;
  }

  function startMove(e, w, clicked, wasSelected, ref = null, tap = null) {
    const ids = withRiders(withChildren([...E.sel]).filter((k) => !isLocked(k)));
    // Where they were when taken: the drop puts them where this hand left them, even when someone else's move of the
    // same note comes in meanwhile (from the board as it is now, the two moves added up and it landed where nobody put it).
    const from = S.data;
    let moved = false, warned = false, ops = [];
    // ⌥ held: the drag takes a copy and leaves the picked things where they are (as in FigJam, Miro and Figma); let go of
    // ⌥ on the way and it moves them after all. The copy's ids stay the same while it is dragged.
    let clip = null, copy = null;
    const fresh = [], idOf = (n) => fresh[n] || (fresh[n] = newId());
    begin(e, {
      goes: true,
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        let dx = p.x - w.x, dy = p.y - w.y;
        if (!moved && Math.hypot(dx, dy) * S.z < 3) return;
        const copying = ev.altKey && !D.readOnly && E.sel.size > 0;
        if (!ids.length && !copying) { if (!warned) toast("Locked: unlock it to move it"); warned = true; return; }
        moved = true;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (copying) {
          clip ||= clipOf([...E.sel]);
          let n = 0;
          copy = pasteOps(from, clip.items, { page: S.pageId, dx: round(dx), dy: round(dy), itemIdOf: () => idOf(n++) });
          ops = copy.ops;
        } else { copy = null; ops = moveOps(ids, dx, dy, from); }
        D.preview(ops);
      },
      up(ev) {
        if (moved && copy && ops.length) {
          const made = copy.ids.filter((k) => S.shown.items[k]);
          if (D.commit(ops.concat(membershipOps(made, S.shown)), { label: "Duplicate" })) {
            setSel(made.filter((k) => item(k)?.kind !== "connector" || made.length === 1));
            E.lastDup = { page: S.pageId, from: new Map(Object.entries(copy.map).map(([o, c]) => [c, o])) };      // ⌘D next: the same step again
          }
        } else if (moved && ops.length) {
          const p = D.toWorld(ev.clientX, ev.clientY), gather = gatherOps(ids, p);
          // (gathered: their places in the section, in place of where the move took them)
          const done = gather ? D.commit(ops.filter((o) => !gather.some((g) => g.id === o.id)).concat(gather), { label: "Move into section" })
            : D.commit(ops.concat(membershipOps(ids, S.shown)), { label: "Move" });
          if (ids.some((id) => item(id)?.kind === "section")) nameMoved();
          if (done && ev.pointerType === "touch") sayDone(`Moved ${whatOf(clicked)}`);
        } else if (!moved && tap) tap();
        else if (!moved && ref && !ev.shiftKey) { setSel([]); D.openPage(ref); }
        else if (wasSelected && !ev.shiftKey && E.sel.size > clicked.length) setSel(clicked);
        // A finger's tap on the one selected sticky, shape or text types in it (a phone has no double-click). Here,
        // in the tap itself, so the phone raises its keyboard.
        else if (!moved && wasSelected && ev.pointerType === "touch" && clicked.length === 1 && E.sel.size === 1) {
          const it = item(clicked[0]);
          // (a section: its title, the words it has)
          if (it && !it.locked && (TEXTY.has(it.kind) || (it.kind === "section" && inBox(w, titleBox(it))))) startEdit(clicked[0]);
        }
      },
      cancel() { D.preview(null); },
    });
  }

  // inside: the section the box was started in (sectionPress). A box there that picks nothing says, the first time,
  // that its title moves it (name-hint.js): somebody who meant to move it saw nothing happen.
  function startMarquee(e, w, { inside = null } = {}) {
    const base = e.shiftKey ? new Set(E.sel) : new Set();
    const sx = e.clientX, sy = e.clientY;
    const r0 = stage.getBoundingClientRect();
    let box = null, moved = false;
    begin(e, {
      goes: true,
      move(ev) {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        moved = true;
        if (!box) { box = document.createElement("div"); box.className = "marquee"; overlay.append(box); }
        const c = D.toScreen(w.x, w.y), x = ev.clientX - r0.left, y = ev.clientY - r0.top;      // (its first corner stays where it is on the board)
        Object.assign(box.style, { left: Math.min(c.x, x) + "px", top: Math.min(c.y, y) + "px", width: Math.abs(x - c.x) + "px", height: Math.abs(y - c.y) + "px" });
        const p = D.toWorld(ev.clientX, ev.clientY);
        const r = { x: Math.min(w.x, p.x), y: Math.min(w.y, p.y), w: Math.abs(p.x - w.x), h: Math.abs(p.y - w.y) };
        E.sel = new Set(base);
        for (const k of D.idsOnPage()) {
          const it = item(k);
          if (k === DRAFT) continue;
          const b = boxOf(k);
          if (!b) continue;
          const hit = it.kind === "section" || it.kind === "connector" ? contains(r, b) : (b.x <= r.x + r.w && b.x + b.w >= r.x && b.y <= r.y + r.h && b.y + b.h >= r.y);
          if (hit) for (const g of groupOf(k)) E.sel.add(g);
        }
        renderOverlay(false);
      },
      up(ev) {
        box?.remove();
        if (!moved && !base.size) setSel([]);
        else if (moved && inside && !base.size && !E.sel.size && !item(inside)?.locked) nameHint(ev?.clientX ?? sx, ev?.clientY ?? sy, "Drag its title to move this section");
      },
      cancel() { box?.remove(); },
    });
  }

  // ---------- resize: corners for boxes, sides for text

  function startResize(e, id, which) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const it = clone(item(id, S.data));
    const b0 = boxOf(id);
    let ops = [], moved = false;
    begin(e, {
      goes: true,
      move(ev) {
        moved = true;
        const p = D.toWorld(ev.clientX, ev.clientY);
        let set;
        if (which === "l" || which === "r") {
          const right = b0.x + b0.w;
          let x = b0.x, wd;
          if (which === "r") wd = Math.max(24, p.x - b0.x);
          else { x = Math.min(right - 24, p.x); wd = right - x; }
          set = { x: round(x), w: round(wd) };
        } else {
          const fx = which.includes("w") ? b0.x + b0.w : b0.x, fy = which.includes("n") ? b0.y + b0.h : b0.y;
          const min = it.kind === "section" ? 80 : 24;
          let wd = Math.max(min, Math.abs(p.x - fx)), ht = Math.max(min, Math.abs(p.y - fy));
          const square = it.kind === "sticky" || it.kind === "sticker";
          const keepRatio = square || (it.kind === "image" ? !ev.shiftKey : ev.shiftKey);
          if (keepRatio) { const ratio = square ? 1 : b0.w / b0.h || 1; if (wd / ht > ratio) ht = wd / ratio; else wd = ht * ratio; }
          const x = which.includes("w") ? fx - wd : fx, y = which.includes("n") ? fy - ht : fy;
          set = it.kind === "sticker" ? { x: round(x), y: round(y), size: round(wd) } : { x: round(x), y: round(y), w: round(wd), h: round(ht) };
        }
        ops = [{ op: "item.update", id, set }];
        D.preview(ops);
      },
      up() {
        if (!moved) return;
        let extra = [];
        if (it.kind === "section") extra = sectionMembers(id, S.shown);
        D.commit(ops.concat(extra), { label: "Resize" });
      },
      cancel() { D.preview(null); },
    });
  }

  // A section's members after it was drawn or resized: what lies wholly inside joins, what lies outside leaves.
  function sectionMembers(secId, b) {
    const sec = b.items[secId];
    const ops = [];
    const boxFor = D.boxFor(b);
    for (const k of ordered(b)) {
      const it = b.items[k];
      if (k === secId || it.kind === "connector" || D.pageOf(it) !== S.pageId || it.locked) continue;
      const bx = boxFor(k);
      if (!bx) continue;
      const inside = contains(sec, bx);
      if (inside && !it.parent && !(it.kind === "section" && contains(bx, sec))) ops.push({ op: "item.update", id: k, set: { parent: secId } });
      else if (!inside && it.parent === secId) ops.push({ op: "item.update", id: k, set: { parent: null } });
    }
    return ops;
  }

  // ---------- making things

  const newId = () => "i" + randomId(10);
  function placed() { if (!E.held) setTool("select"); }
  // A page card under an item (from "@" › Card): it opens page `pid`.
  function addPageCard(underId, pid) {
    const bx = boxOf(underId);
    if (!bx || D.readOnly) return;
    const id = newId();
    const at = { x: Math.round(bx.x), y: Math.round(bx.y + bx.h + 16), w: PAGECARD.w, h: PAGECARD.h };
    const card = { kind: "pagecard", page: S.pageId, ...at, target: pid };
    const sec = parentAt(at);
    if (sec) card.parent = sec;
    if (D.commit([{ op: "item.add", id, item: card }], { label: "Page card" })) setSel([id]);
  }
  const parentAt = (box, b = S.data) => sectionAt(b, S.pageId, box) || undefined;

  function startSticky(e, w) {
    begin(e, {
      move() {},
      up() {
        const s = STICKY_SIZE;
        let x = round(w.x - s / 2), y = round(w.y - s / 2);
        // Placed by a click inside a section, it belongs to that section: moved fully inside when it would hang
        // over its edge (near the bottom, say), so it moves with the section.
        const home = sectionAt(S.data, S.pageId, { x: w.x, y: w.y, w: 0, h: 0 });
        const sec = home && item(home), pad = 12;
        if (sec && sec.w >= s + 2 * pad && sec.h >= s + 2 * pad) {
          x = Math.min(Math.max(x, round(sec.x + pad)), round(sec.x + sec.w - s - pad));
          y = Math.min(Math.max(y, round(sec.y + pad)), round(sec.y + sec.h - s - pad));
        }
        const it = { kind: "sticky", page: S.pageId, x, y, w: s, h: s, text: "", fill: personFill(), author: D.user, rot: Math.round((Math.random() * 2.4 - 1.2) * 10) / 10 };
        const parent = parentAt({ x, y, w: s, h: s }) || home || undefined;
        if (parent) it.parent = parent;
        const id = newId();
        placed();
        if (D.commit([{ op: "item.add", id, item: it }], { label: "New sticky" })) { setSel([id]); startEdit(id); }
      },
    });
  }

  // The next sticky beside the one just typed in (Tab: to the right, ⌘Return: below): its size, colour and section, which
  // grows to hold it, past whatever is in the way, in view; left empty it goes again, as a new text does.
  const NEXT_GAP = 24;
  function nextSticky(id, down) {
    finishEdit();
    const from = item(id);
    if (!from || D.readOnly) return;
    const step = down ? { x: 0, y: from.h + NEXT_GAP } : { x: from.w + NEXT_GAP, y: 0 };
    const others = D.idsOnPage().filter((k) => k !== id && !["section", "connector", "sticker", "stroke"].includes(item(k)?.kind)).map(boxOf).filter(Boolean);
    const hit = (b) => others.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
    let box = { x: from.x + step.x, y: from.y + step.y, w: from.w, h: from.h };
    for (let n = 0; n < 50 && hit(box); n++) box = { ...box, x: box.x + step.x, y: box.y + step.y };
    const it = { kind: "sticky", page: S.pageId, x: round(box.x), y: round(box.y), w: from.w, h: from.h, text: "", fill: from.fill || personFill(), author: D.user, rot: Math.round((Math.random() * 2.4 - 1.2) * 10) / 10 };
    if (from.size) it.size = from.size;
    const nid = newId(), ops = [{ op: "item.add", id: nid, item: it }];
    const sec = from.parent && item(from.parent)?.kind === "section" ? item(from.parent) : null;
    if (sec) {
      it.parent = from.parent;
      const right = Math.max(sec.x + sec.w, box.x + box.w + NEXT_GAP), bottom = Math.max(sec.y + sec.h, box.y + box.h + NEXT_GAP);
      if (right > sec.x + sec.w || bottom > sec.y + sec.h) {
        ops.push({ op: "item.update", id: from.parent, set: { w: round(right - sec.x), h: round(bottom - sec.y) } });
        ops.grew = { id: from.parent, w: sec.w, h: sec.h };      // (back to this if it is left empty)
      }
    } else { const p = parentAt(box); if (p) it.parent = p; }
    if (!D.commit(ops, { label: "New sticky" })) return;
    // In view: the board moves by as much as it needs, the zoom stays.
    const W = stage.clientWidth, H = stage.clientHeight, pad = 48, sx = box.x * S.z + S.tx, sy = box.y * S.z + S.ty, bw = box.w * S.z, bh = box.h * S.z;
    const dx = sx < pad ? pad - sx : Math.min(0, W - pad - sx - bw), dy = sy < pad ? pad - sy : Math.min(0, H - pad - sy - bh);
    if (dx || dy) D.setView(S.z, S.tx + dx, S.ty + dy);
    setSel([nid]);
    startEdit(nid, { isNew: ops });
  }

  function startText(e, w) {
    begin(e, {
      move() {},
      up() { placed(); textAt(w); },
    });
  }

  // A new text at w, being typed in; left empty, it goes again.
  function textAt(w) {
    const it = { kind: "text", page: S.pageId, x: round(w.x), y: round(w.y - 12), w: 320, text: "", size: 16 };
    const parent = parentAt({ x: it.x, y: it.y, w: 40, h: 24 });
    if (parent) it.parent = parent;
    const id = newId();
    const ops = [{ op: "item.add", id, item: it }];
    if (D.commit(ops, { label: "New text" })) { setSel([id]); startEdit(id, { isNew: ops }); }
  }

  // A shape or a section: drag a frame, or click for the standard size.
  function startFrame(e, w) {
    const kind = E.tool === "section" ? "section" : "shape";
    let g = null, draft = null;
    const base = kind === "section" ? { kind } : { kind, shape: E.shape };
    begin(e, {
      goes: true,
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        if (!g && Math.hypot(p.x - w.x, p.y - w.y) * S.z < 4) return;
        let wd = Math.abs(p.x - w.x), ht = Math.abs(p.y - w.y);
        if (ev.shiftKey) wd = ht = Math.max(wd, ht);
        g = { x: round(p.x < w.x ? w.x - wd : w.x), y: round(p.y < w.y ? w.y - ht : w.y), w: Math.max(1, round(wd)), h: Math.max(1, round(ht)) };
        draft?.remove();
        draft = drawItem(null, { ...base, ...g, title: "" }, { assetUrl: D.assetUrl });
        draft.classList.add("draft");
        world.append(draft);
      },
      up() {
        draft?.remove();
        if (!g || g.w * S.z < 6 || g.h * S.z < 6) {
          const s = defaultSize(base);
          g = { x: round(w.x - s.w / 2), y: round(w.y - s.h / 2), w: s.w, h: s.h };
        }
        const id = newId();
        const it = { ...base, page: S.pageId, ...g };
        if (kind === "section") it.title = "";
        else it.fill = "grey";
        const parent = parentAt(g);
        if (parent) it.parent = parent;
        placed();
        const ops = [{ op: "item.add", id, item: it }];
        if (kind === "section") {
          const after = applyPreview(ops);
          if (after) ops.push(...sectionMembers(id, after));
        }
        if (D.commit(ops, { label: kind === "section" ? "New section" : `New ${SHAPE_LABELS[E.shape].toLowerCase()}` })) {
          setSel([id]);
          if (kind === "section") startEdit(id);
        }
      },
      cancel() { draft?.remove(); },
    });
  }

  // The board with these ops applied, without showing or sending them.
  function applyPreview(ops) {
    try { D.preview(ops); const b = S.shown; D.preview(null); return b; } catch { D.preview(null); return null; }
  }

  function placeSticker(e, w) {
    const name = E.sticker || "thumbs-up";
    begin(e, {
      move() {},
      up() {
        const s = 64;
        const it = { kind: "sticker", page: S.pageId, x: round(w.x - s / 2), y: round(w.y - s / 2), size: s, name, author: D.user };
        if (name === "me") it.initial = (D.user.trim()[0] || "?").toUpperCase();
        // Voting is many dots in a row: the tool stays on, and nothing is selected, so no bar covers the next note.
        // Escape or another tool ends it.
        D.commit([{ op: "item.add", id: newId(), item: it }], { label: "Sticker" });
      },
    });
  }

  // ---------- drawing: freehand strokes, smoothed; the eraser takes whole strokes

  function startStroke(e, w) {
    const pts = [[w.x, w.y]];
    const pen = PEN[E.pen.tool] || PEN.pen;
    const svg = svgEl("svg", { class: "wb-item wb-stroke draft", width: 1, height: 1 });
    svg.style.left = "0px";
    svg.style.top = "0px";
    const path = svgEl("path", { d: `M${w.x} ${w.y}`, fill: "none", "stroke-width": pen.width, "stroke-linecap": "round", "stroke-linejoin": "round" });
    path.style.stroke = inkOf(E.pen.color);
    path.style.opacity = pen.opacity;
    svg.append(path);
    world.append(svg);
    begin(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        const last = pts[pts.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) * S.z < 1.5) return;
        pts.push([p.x, p.y]);
        path.setAttribute("d", "M" + pts.map((q) => `${q[0]} ${q[1]}`).join(" L"));
      },
      up() {
        svg.remove();
        if (pts.length < 2) pts.push([pts[0][0] + 0.5, pts[0][1] + 0.5]);
        const smooth = chaikin(chaikin(simplify(pts, 0.6 / S.z)));
        const xs = smooth.map((q) => q[0]), ys = smooth.map((q) => q[1]);
        const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys));
        const r1 = (v) => Math.round(v * 10) / 10;
        const d = "M" + smooth.map((q) => `${r1(q[0] - x)} ${r1(q[1] - y)}`).join(" L");
        const it = { kind: "stroke", page: S.pageId, x, y, w: Math.max(1, Math.ceil(Math.max(...xs) - x)), h: Math.max(1, Math.ceil(Math.max(...ys) - y)), d, tool: E.pen.tool, color: E.pen.color };
        D.commit([{ op: "item.add", id: newId(), item: it }], { label: "Drawing" });
      },
      cancel() { svg.remove(); },
    });
  }

  function startErase(e, w) {
    const gone = new Set();
    const tol = 6 / S.z;
    const look = (p) => {
      for (const id of D.idsOnPage()) {
        if (gone.has(id) || item(id).kind !== "stroke" || item(id).locked) continue;
        if (hitStroke(id, p, tol)) { gone.add(id); D.hide([...gone]); }
      }
    };
    look(w);
    begin(e, {
      hideMarks: true,
      move(ev) { look(D.toWorld(ev.clientX, ev.clientY)); },
      up() {
        D.hide([]);
        const ids = [...gone].filter((id) => S.data.items[id]);      // one may have been deleted meanwhile
        if (ids.length) D.commit(ids.map((id) => ({ op: "item.remove", id })), { label: "Erase" });
      },
      cancel() { D.hide([]); },
    });
  }

  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    let max = 0, idx = 0;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = distSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]);
      if (d > max) { max = d; idx = i; }
    }
    if (max <= eps) return [a, b];
    return simplify(pts.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(pts.slice(idx), eps));
  }
  function chaikin(pts) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]], [0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  // ---------- connectors

  const joinable = (it) => it && it.kind !== "connector" && it.kind !== "stroke";

  // Where a dragged end lands: an item or a spot. Dropped near one of the item's edges, it joins that side;
  // dropped well inside, the side is left to the connector (the one facing the other end), so an arrow dropped in
  // the middle of a box beside it runs straight in rather than round to its nearest side midpoint.
  function endAt(p, skip) {
    const hit = hitTest(p, skip, joinable);
    if (!hit) return { x: round(p.x), y: round(p.y) };
    const b = boxOf(hit);
    const edges = { left: p.x - b.x, right: b.x + b.w - p.x, top: p.y - b.y, bottom: b.y + b.h - p.y };
    const side = Object.keys(edges).reduce((m, k) => (edges[k] < edges[m] ? k : m), "left");
    const near = Math.max(16 / S.z, Math.min(b.w, b.h) * 0.18);
    return edges[side] <= near ? { item: hit, side } : { item: hit };
  }

  function connectorItem(from, to, extra = {}) {
    const it = { kind: "connector", page: S.pageId, from, to, ...extra };
    const last = store("oa-wb-route");
    if (last === "straight" && !extra.route) it.route = "straight";
    return it;
  }

  // From a side dot: an arrow follows the pointer; drop it on an item to join them, or on the board for a ghost. A click
  // or a tap on the dot puts the ghost beside the item, on that side.
  function startConnect(e, src, side) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const from = { item: src, side };
    const skip = new Set([src, DRAFT]), touch = e.pointerType === "touch";
    let to = null, moved = false;
    begin(e, {
      goes: true,
      hideMarks: true,
      move(ev) {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < (touch ? 8 : 3)) return;
        const p = D.toWorld(ev.clientX, ev.clientY);
        moved = true;
        to = endAt(p, skip);
        D.preview([{ op: "item.add", id: DRAFT, item: connectorItem(from, to) }]);
        marks.querySelector(".wb-target")?.remove();
        if (to.item) targetMark(to.item);
      },
      up() {
        marks.querySelector(".wb-target")?.remove();
        if (!moved || !to) {
          D.preview(null);
          // A finger's tap on the dot's wide reach was for the item that shows there, if one does.
          const under = touch && hitTest(D.toWorld(e.clientX, e.clientY), skip, (it) => it.kind !== "section");
          if (under) setSel(groupOf(under));
          else ghostBeside(src, from);
          return;
        }
        if (to.item) {
          D.preview(null);
          const id = newId();
          if (D.commit([{ op: "item.add", id, item: connectorItem(from, to) }], { label: "Connector" })) setSel([id]);
          return;
        }
        showGhost(src, from, to);
      },
      cancel() { D.preview(null); marks.querySelector(".wb-target")?.remove(); },
    });
  }

  function targetMark(id) {
    const b = boxOf(id);
    if (!b) return;
    const p = D.toScreen(b.x, b.y);
    const el = mark("wb-target");
    Object.assign(el.style, { left: p.x + "px", top: p.y + "px", width: b.w * S.z + "px", height: b.h * S.z + "px" });
  }

  // The ghost: a box of the source's kind where the arrow was dropped. A click on it, or Return, makes it.
  const likeOf = (s) => (s.kind === "sticky" ? { kind: "sticky", w: s.w, h: s.h, fill: s.fill || personFill() }
    : s.kind === "shape" ? { kind: "shape", shape: s.shape, w: s.w, h: s.h, fill: s.fill ?? "grey" }
      : { kind: "shape", shape: "rect", w: 200, h: 100, fill: "grey" });
  // Straight on from that side; where something stands there already, beside that, the nearest free place.
  function ghostBeside(src, from) {
    const { w, h } = likeOf(item(src)), b = boxOf(src), gap = 72, across = from.side === "left" || from.side === "right";
    const x = from.side === "left" ? b.x - gap - w : from.side === "right" ? b.x + b.w + gap : b.x + (b.w - w) / 2;
    const y = from.side === "top" ? b.y - gap - h : from.side === "bottom" ? b.y + b.h + gap : b.y + (b.h - h) / 2;
    const others = D.idsOnPage().filter((k) => !["connector", "section"].includes(item(k)?.kind)).map(boxOf).filter(Boolean);
    const near = (n) => { const d = Math.ceil(n / 2) * (n % 2 ? 1 : -1) * ((across ? h : w) + 24); return across ? { x, y: y + d, w, h } : { x: x + d, y, w, h }; };
    let at = near(0);
    for (let n = 0; n < 40 && others.some((o) => at.x < o.x + o.w + 8 && o.x < at.x + w + 8 && at.y < o.y + o.h + 8 && o.y < at.y + h + 8); n++) at = near(n + 1);
    const side = { left: "right", right: "left", top: "bottom", bottom: "top" }[from.side], to = sidePoint(at, side);
    D.preview([{ op: "item.add", id: DRAFT, item: connectorItem(from, { x: to.x, y: to.y }) }]);
    showGhost(src, from, to, { x: at.x, y: at.y, side });
    follow(at);
  }
  function showGhost(src, from, to, at = null) {
    const like = likeOf(item(src));
    const sp = sidePoint(boxOf(src), from.side);
    const dx = to.x - sp.x, dy = to.y - sp.y;
    let x, y, side;
    if (at) ({ x, y, side } = at);
    else if (Math.abs(dx) >= Math.abs(dy)) { side = dx >= 0 ? "left" : "right"; x = dx >= 0 ? to.x : to.x - like.w; y = to.y - like.h / 2; }
    else { side = dy >= 0 ? "top" : "bottom"; y = dy >= 0 ? to.y : to.y - like.h; x = to.x - like.w / 2; }
    const g = { ...like, x: round(x), y: round(y) };
    const el = document.createElement("div");
    el.className = "wb-ghost";
    Object.assign(el.style, { left: g.x + "px", top: g.y + "px", width: g.w + "px", height: g.h + "px" });
    el.innerHTML = `<span>${touchOnly() ? "Tap to add" : "Click or Return"}</span>`;
    world.append(el);
    E.ghost = { el, src, from, g, side };
    // Made at the click, as a phone's keyboard comes only then; not at that of the tap on the dot, which began elsewhere.
    let begun = false;
    el.addEventListener("pointerdown", (ev) => { ev.stopPropagation(); ev.preventDefault(); begun = true; });
    el.addEventListener("click", () => { if (begun) makeGhost(); });
  }
  function cancelGhost() {
    if (!E.ghost) return;
    E.ghost.el.remove();
    E.ghost = null;
    D.preview(null);
  }
  function makeGhost() {
    const gh = E.ghost;
    if (!gh) return;
    gh.el.remove();
    E.ghost = null;
    D.preview(null);
    const id = newId(), cid = newId();
    const it = { ...gh.g, page: S.pageId };
    if (it.kind === "sticky") Object.assign(it, { text: "", author: D.user, rot: Math.round((Math.random() * 2.4 - 1.2) * 10) / 10 });
    else it.text = "";
    const parent = parentAt(gh.g);
    if (parent) it.parent = parent;
    const ops = [{ op: "item.add", id, item: it }, { op: "item.add", id: cid, item: connectorItem(gh.from, { item: id, side: gh.side }) }];
    if (D.commit(ops, { label: "New connected item" })) { setSel([id]); startEdit(id); }
  }

  // Dragging a selected connector's end: join it to another item, or leave it on the board.
  function startEndDrag(e, id, which) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const c = item(id);
    const other = which === "from" ? c.to?.item : c.from?.item;
    const skip = new Set([id, DRAFT, ...(other ? [other] : [])]);
    let end = null;
    begin(e, {
      goes: true,
      move(ev) {
        end = endAt(D.toWorld(ev.clientX, ev.clientY), skip);
        D.preview([{ op: "item.update", id, set: { [which]: end } }]);
        marks.querySelector(".wb-target")?.remove();
        if (end.item) targetMark(end.item);
      },
      up() {
        marks.querySelector(".wb-target")?.remove();
        if (end) D.commit([{ op: "item.update", id, set: { [which]: end } }], { label: "Connector end" }); else D.preview(null);
      },
      cancel() { D.preview(null); },
    });
  }

  // The connector tool: drag from anything to anything.
  function startFreeConnector(e, w) {
    const start = endAt(w, new Set([DRAFT]));
    const from = start.item ? { item: start.item } : start;
    let to = null;
    begin(e, {
      goes: true,
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        to = endAt(p, new Set([DRAFT, ...(from.item ? [from.item] : [])]));
        D.preview([{ op: "item.add", id: DRAFT, item: connectorItem(from, to) }]);
      },
      up() {
        D.preview(null);
        placed();
        if (!to) return;
        const a = from.item ? sidePoint(boxOf(from.item), nearestSide(boxOf(from.item), w)) : from;
        const b = to.item ? sidePoint(boxOf(to.item), to.side) : to;
        if (Math.hypot(a.x - b.x, a.y - b.y) * S.z < 8) return;
        const id = newId();
        if (D.commit([{ op: "item.add", id, item: connectorItem(from, to) }], { label: "Connector" })) setSel([id]);
      },
      cancel() { D.preview(null); },
    });
  }

  // Connect to…: the next click on an item joins the selection to it.
  function connectTo() {
    const src = [...E.sel].find((k) => joinable(item(k)));
    if (!src) return;
    E.connectFrom = src;
    stage.classList.add("connecting");
    toast(touchOnly() ? "Tap the item to connect to" : "Click the item to connect to. Esc to stop.");
  }
  function finishConnectTo(w) {
    const src = E.connectFrom;
    E.connectFrom = null;
    stage.classList.remove("connecting");
    const hit = hitTest(w, new Set([src]), joinable);
    if (!hit) return;
    const id = newId();
    if (D.commit([{ op: "item.add", id, item: connectorItem({ item: src }, { item: hit }) }], { label: "Connector" })) setSel([id]);
  }

  // ---------- text typed in place: a sticky's, a shape's, a text's, a section's title, a connector's label

  // A double-tap on a phone is a zoom or a slip, not a new text: only a mouse's double-click makes one on empty board.
  let lastPointer = "mouse";
  stage.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType || "mouse"; }, true);
  stage.addEventListener("dblclick", (e) => {
    if (e.target.closest("#float-bar, .handle, .wb-dot, [contenteditable='plaintext-only']")) return;
    if (E.tool !== "select" || D.readOnly) return;
    const w = D.toWorld(e.clientX, e.clientY);
    const hit = hitTest(w);
    // on empty board: words go there, as with the Text tool
    if (!hit) { if (lastPointer === "mouse" && !e.target.closest(".wb-item, button, input, textarea, [role='toolbar'], [role='menu']")) textAt(w); return; }
    const it = item(hit);
    if (it.locked) return;
    if (it.kind === "table") { const c = more.cellAt(hit, w); if (c) { setSel([hit]); more.editCell(hit, c.r, c.c); } return; }
    if (E.editing?.id === hit) return;      // a double-tap's first tap opened it already
    if (TEXTY.has(it.kind) || it.kind === "connector") { setSel([hit]); startEdit(hit); }
    else if (it.kind === "section" && inBox(w, titleBox(it))) { setSel([hit]); startEdit(hit); }
  });

  function startEdit(id, { replace = null, isNew = null } = {}) {
    finishEdit();
    const it = item(id);
    if (!it || D.readOnly) return;
    let el = D.el(id);
    if (!el) return;
    let target, field;
    if (it.kind === "section") { target = el.querySelector(".wb-sec-title"); field = "title"; }
    else if (it.kind === "connector") {
      field = "label";
      target = el.querySelector(".wb-label");
      if (!target) {
        const pts = D.routeOf(id);
        if (!pts) return;
        const m = midOf(pts);
        target = document.createElement("div");
        target.className = "wb-label wb-label-new";
        target.style.left = (m.x - parseFloat(el.style.left)) + "px";
        target.style.top = (m.y - parseFloat(el.style.top)) + "px";
        el.append(target);
      }
    } else { target = el.querySelector(".wb-txt"); field = "text"; }
    if (!target) return;
    D.setEditing(id);
    target.contentEditable = "plaintext-only";
    target.spellcheck = true;
    if (field === "text" && hasRefs(it.text)) { target.replaceChildren(); fillRich(target, it.text, D.pageInfo); }
    else if (it.list || it.link) target.textContent = it[field] || "";
    const from = typed(target);
    if (replace != null) target.textContent = replace;
    el.classList.add("editing");
    E.editing = { id, field, target, el, from, isNew, was: clone(it) };
    renderOverlay();
    target.focus({ preventScroll: true });
    if (lastPointer === "touch") keepTouchFocus(target);
    const r = document.createRange();
    r.selectNodeContents(target);
    r.collapse(false);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    aboveKeyboard(target, el, () => E.editing?.target === target);
    const single = field !== "text" || it.kind === "text";
    // "@" mentions, links or cards a page (wb-refs.js); its keys come first.
    const at = field === "text" ? atMenu(target, { pages: () => pagesForAt(S.shown.pages, S.pageId), onCard: (pid) => { finishEdit(); addPageCard(id, pid); } }) : null;
    if (at) E.at = at;
    target.addEventListener("keydown", (ev) => { if (at?.keydown(ev)) ev.stopPropagation(); });
    target.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (composing(ev)) return;
      if (ev.key === "Escape") { ev.preventDefault(); finishEdit(); return; }
      // Typing stickies one after the other: Tab, the next one to the right; ⌘Return, the next one below.
      if (it.kind === "sticky" && field === "text" && !ev.altKey && !ev.shiftKey && ((ev.key === "Tab" && !mod(ev)) || (ev.key === "Enter" && mod(ev)))) {
        ev.preventDefault();
        nextSticky(id, ev.key === "Enter");
        return;
      }
      if (ev.key === "Enter" && (mod(ev) || (single && !ev.shiftKey && it.kind !== "text"))) { ev.preventDefault(); finishEdit(); return; }
      if (ev.key === "Enter" && it.kind === "text" && !ev.shiftKey) { ev.preventDefault(); finishEdit(); }
    });
    target.addEventListener("input", () => {
      if (it.kind === "text") { D.measure(id); renderOverlay(false); }
      // A sticky's words shrink to fit as they are typed, so the first line stays in view.
      if (it.kind === "sticky" && !it.size && !it.textSize) { fitText(target); if (target.scrollHeight <= target.clientHeight + 1) target.scrollTop = 0; }
    });
    target.addEventListener("blur", () => { if (E.editing?.target === target) finishEdit(); });
    target.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  }

  const aboveKeyboard = (target, el, open) => keepAboveKeyboard({ stage, item: el, target, open, pan: (dy) => D.setView(S.z, S.tx, S.ty + dy, true), at: () => [S.z, S.tx, S.ty, S.pageId] });

  function midOf(pts) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    let left = total / 2;
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (left <= l) { const t = l ? left / l : 0; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; }
      left -= l;
    }
    return pts[0];
  }

  // The words in an element being typed in, as they are stored.
  const typed = (target) => readRich(target).replace(/\n+$/, "").replace(/\u00a0/g, " ");

  // What was typed, as ops: none when the words are as they were (someone else's since then stay).
  function wordsOps(ed, text) {
    if (text === ed.from) return [];
    const it = S.data.items[ed.id];
    const value = ed.field === "label" && !text.trim() ? null : text;
    // (was: the words the typing began on, so words someone else wrote meanwhile stay, board-ops.js)
    if (it) return text === (it[ed.field] || "") ? [] : [{ op: "item.update", id: ed.id, set: { [ed.field]: value }, ...(typeof ed.from === "string" ? { was: { [ed.field]: ed.from } } : {}) }];
    return text.trim() ? backWith(ed.id, ed.was, { [ed.field]: value }) : [];
  }
  // An item that was deleted while someone typed in it comes back with their words, unless what it stood on is gone too.
  function backWith(id, was, set) {
    const b = S.data, it = { ...clone(was), ...set };
    if (!b.pages.some((p) => p.id === (it.page ?? b.pages[0].id)) || [it.from, it.to].some((e) => e?.item != null && !b.items[e.item])) return [];
    if (it.parent && b.items[it.parent]?.kind !== "section") delete it.parent;
    return [{ op: "item.add", id, item: it }];
  }

  function finishEdit() {
    const ed = E.editing;
    if (!ed) return;
    E.editing = null;
    E.at?.close(); E.at = null;
    const text = typed(ed.target);
    ed.target.contentEditable = "false";
    ed.target.removeAttribute("contenteditable");
    ed.el.classList.remove("editing");
    D.setEditing(null);
    const d = S.els.get(ed.id);
    if (d) d.key = null;
    const there = !!S.data.items[ed.id];
    const ops = wordsOps(ed, text);
    if (ed.isNew && !text.trim()) {
      const g = ed.isNew.grew, shrink = g && S.data.items[g.id] ? [{ op: "item.update", id: g.id, set: { w: g.w, h: g.h } }] : [];
      if (there) D.commit([{ op: "item.remove", id: ed.id }, ...shrink], { record: false }); else D.render();
      D.dropLastUndo(ed.isNew);
      E.sel.delete(ed.id);
    } else if (ops.length) D.commit(ops, { label: "Edit text" });
    else D.render();
    if (!there && text !== ed.from && text.trim()) toast(ops.length ? "It was deleted while you typed. It's back, with your words." : "It was deleted while you typed", { error: !ops.length });
    renderOverlay();
    stage.focus({ preventScroll: true });
  }

  // ---------- the bar above a selection

  function hideBar() {
    E.floatBar?.remove();
    E.floatBar = null;
    E.barKey = null;
    closePop();
  }

  const B = (b, inner, label, extra = "") => `<button type="button" class="icon-btn" data-b="${b}" aria-label="${esc(label)}" data-tip="${esc(label)}"${extra}>${inner}</button>`;
  const SEP = '<span class="sep"></span>';

  function buildBar(ids) {
    if (E.act || !ids.length) { hideBar(); return; }
    const items = ids.map((k) => item(k));
    if (D.readOnly) { hideBar(); return; }
    const sig = JSON.stringify([ids, items]);
    if (sig === E.barKey && E.floatBar) { placeBar(); return; }
    const popOpen = E.pop && E.floatBar?.contains(E.pop.anchor) ? E.pop.anchor.dataset.b : null;
    hideBar();
    const lock = ids.every(isLocked);
    const lockBtn = B("lock", icon(lock ? "lock" : "unlock", 16), `${lock ? "Unlock" : "Lock"}  ${K("⇧⌘L")}`, ` aria-pressed="${lock}"`);
    const commentBtn = B("comment", icon("comment", 16), "Comment");
    const moreBtn = B("more", icon("more", 16), "More", ' aria-haspopup="menu"');
    const parts = [];
    const one = items[0];
    if (ids.length > 1) {
      const fillable = items.filter((it) => ["sticky", "shape", "section"].includes(it.kind));
      if (fillable.length) parts.push(B("fill", `<span class="swatch" style="background:${esc(fillOf(fillable[0].fill, fillable[0].kind === "shape" ? FILLS.grey : FILLS.yellow))}"></span>`, "Colour", ' aria-haspopup="menu"'));
      const grouped = ids.every((k) => item(k).group && item(k).group === one.group);
      parts.push(B(grouped ? "ungroup" : "group", icon(grouped ? "ungroup" : "group", 16), grouped ? `Ungroup  ${K("⇧⌘G")}` : `Group  ${K("⌘G")}`));
      parts.push(B("align", icon("alignObjLeft", 16), "Line up", ' aria-haspopup="menu"'), B("tidy", icon("tidy", 16), "Tidy up"), B("wrap", icon("hash", 16), `Put in a section  ${K("⌥⌘G")}`), SEP, lockBtn, B("delete", icon("trash", 16), `Delete  ${K("⌫")}`), moreBtn);
    } else {
      const k = one.kind;
      if (k === "shape") parts.push(`<button type="button" class="text-btn wb-kind-btn" data-b="shapekind" aria-haspopup="menu" aria-label="Shape" data-tip="Shape">${shapeIcon(one.shape, 16)}${icon("down", 12)}</button>`);
      if (TEXTY.has(k)) {
        const size = one.kind === "shape" ? (one.textSize || 16) : (one.size || 16);
        const named = TEXT_SIZES.find((s) => s[1] === size);
        parts.push(`<button type="button" class="text-btn size-btn" data-b="size" aria-haspopup="menu" aria-label="Text size">${named ? `<span>${named[0]}</span>` : ""}<span class="num">${esc(size)}</span>${icon("down", 12)}</button>`,
          B("bold", icon("bold", 16), "Bold", ` aria-pressed="${!!one.bold}"`),
          B("italic", icon("italic", 16), "Italic", ` aria-pressed="${!!one.italic}"`),
          B("underline", icon("underline", 16), "Underline", ` aria-pressed="${!!one.underline}"`),
          B("ink", `<span class="ink-a" style="--ink:${esc(inkOf(one.color, "currentColor", k === "sticky" || k === "shape"))}">A</span>`, "Text colour", ' aria-haspopup="menu"'));
      }
      if (k === "sticky" || k === "shape" || k === "section") {
        parts.push(B("fill", `<span class="swatch${one.fill === "transparent" ? " none" : ""}" style="background:${esc(k === "section" && one.fill === "white" ? "var(--wb-section-white)" : fillOf(one.fill, k === "shape" ? FILLS.grey : k === "section" ? "#f6f7f9" : FILLS.yellow))}"></span>`, "Colour", ' aria-haspopup="menu"'));
      }
      if (k === "shape") parts.push(B("border", icon("border", 16), "Border", ' aria-haspopup="menu"'));
      if (more) parts.push(...more.barParts(one));
      if (TEXTY.has(k)) parts.push(B("align", icon(one.align === "right" ? "alignRight" : one.align === "left" || (!one.align && k !== "shape") ? "alignLeft" : "alignCenter", 16), "Align", ' aria-haspopup="menu"'));
      if (k === "connector") {
        parts.push(B("route", icon(one.route === "straight" ? "straight" : "elbow", 16), "Route", ' aria-haspopup="menu"'),
          B("head", icon(one.head === "both" ? "headBoth" : one.head === "none" ? "headNone" : "headEnd", 16), "Arrow heads", ' aria-haspopup="menu"'),
          B("dash", icon("dash", 16), "Dashed", ` aria-pressed="${!!one.dash}"`),
          B("linecolor", `<span class="swatch" style="background:${esc(inkOf(one.color, "var(--wb-line)"))}"></span>`, "Colour", ' aria-haspopup="menu"'),
          B("label", icon("label", 16), "Label"));
      }
      if (k === "stroke") {
        parts.push(B("linecolor", `<span class="swatch" style="background:${esc(inkOf(one.color))}"></span>`, "Colour", ' aria-haspopup="menu"'),
          B("width", icon("weight", 16), "Width", ' aria-haspopup="menu"'));
      }
      if (k === "sticker") parts.push(`<button type="button" class="text-btn size-btn" data-b="stickersize" aria-haspopup="menu" aria-label="Size"><span class="num">${esc(one.size || 64)}</span>${icon("down", 12)}</button>`);
      if (parts.length) parts.push(SEP);
      parts.push(lockBtn);
      if (k !== "stroke" && k !== "connector") parts.push(commentBtn);
      parts.push(moreBtn);
    }
    showBar(parts, sig, popOpen);
  }

  function showBar(parts, sig, popOpen = null) {
    const el = document.createElement("div");
    el.id = "float-bar";
    el.setAttribute("role", "toolbar");
    el.setAttribute("aria-label", "Selection");
    el.innerHTML = parts.join("");
    overlay.append(el);
    E.floatBar = el;
    E.barKey = sig;
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.getAttribute("aria-disabled") === "true") return;
      barAction(b.dataset.b, b);
    });
    placeBar();
    if (popOpen) el.querySelector(`[data-b="${popOpen}"]`)?.click();
  }

  onPanels(() => placeBar());
  function placeBar() {
    const el = E.floatBar;
    if (!el) return;
    const u = union([...E.sel].map((k) => boxOf(k)));
    if (!u) return;
    const a = D.toScreen(u.x, u.y), b = D.toScreen(u.x + u.w, u.y + u.h);
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = (a.x + b.x) / 2 - w / 2, y = a.y - h - 22;
    if (y < 8) y = b.y + 22;
    x = barLeft(x, w, stage);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (E.pop) placePop();
  }

  // ⌥⌘C and ⌥⌘V: the look of one thing onto others, each taking what its kind has (a sticky's colour onto a shape, a
  // text's size onto a sticky's words). Where the first had the plain look, the others go back to it.
  const LOOK = ["fill", "color", "size", "bold", "italic", "underline", "align", "border", "borderColor", "dash", "width", "head", "route", "tool"];
  const lookName = (kind, f) => (kind === "shape" && f === "size" ? "textSize" : f);
  function copyLook() {
    const it = E.sel.size === 1 && item([...E.sel][0]);
    if (!it || !FIELDS[it.kind] || it.kind === "sticker") return;
    E.look = { kind: it.kind, vals: Object.fromEntries(LOOK.filter((f) => FIELDS[it.kind].includes(lookName(it.kind, f))).map((f) => [f, it[lookName(it.kind, f)] ?? null])) };
    toast("Copied the look");
  }
  function pasteLook() {
    if (!E.look || D.readOnly) return;
    const ops = [...E.sel].map((k) => {
      const it = item(k);
      if (!it || it.locked || it.kind === "sticker" || !FIELDS[it.kind]) return null;
      const set = Object.fromEntries(Object.entries(E.look.vals).filter(([f]) => FIELDS[it.kind].includes(lookName(it.kind, f))).map(([f, v]) => [lookName(it.kind, f), v]));
      return Object.keys(set).length ? { op: "item.update", id: k, set } : null;
    }).filter(Boolean);
    if (ops.length) D.commit(ops, { label: "Paste the look" });
  }

  // The same fields on every selected item (of the kinds given).
  function setAll(set, label = "Style", kinds = null) {
    const ops = [...E.sel].filter((k) => !kinds || kinds.includes(item(k).kind)).map((k) => ({ op: "item.update", id: k, set }));
    if (ops.length) D.commit(ops, { label });
  }

  const askAgent = () => D.hooks.ask?.([...E.sel].map((k) => "i:" + k));
  function barAction(what, anchor) {
    const id = [...E.sel][0];
    const it = item(id);
    if (more?.barAction(what, anchor, id, it)) return;
    switch (what) {
      case "lock": toggleLock(); break;
      case "comment": D.hooks.comment?.("i:" + id); break;
      case "ask": askAgent(); break;
      case "delete": del(); break;
      case "more": openMenu(anchor, menuItems(id), { align: "right" }); break;
      case "group": group(); break;
      case "ungroup": ungroup(); break;
      case "tidy": tidy(); break;
      case "align": {
        const n = lineUnits().length;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [which, ic, name, key] of LINE_UPS) el.append(popItem(`${icon(ic, 16)}<span>${name}</span><span class="num">${K(key)}</span>`, false, () => lineUp(which)));
          el.append(document.createElement("hr"));
          for (const [axis, name, key] of SPREADS) {
            const it = popItem(`${icon(axis === "x" ? "row" : "column", 16)}<span>${name}</span><span class="num">${K(key)}</span>`, false, () => spread(axis));
            if (n < 3) { it.disabled = true; it.title = "Select three or more to space them out"; }
            el.append(it);
          }
        });
        break;
      }
      case "wrap": wrapInSection(); break;
      case "bold": case "italic": case "underline": setAll({ [what]: it[what] ? null : true }, cap(what)); break;
      case "dash": setAll({ dash: it.dash ? null : true }, "Dashed"); break;
      case "label": startEdit(id); break;
      case "size": {
        const key = it.kind === "shape" ? "textSize" : "size";
        const size = it[key] || 16;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of TEXT_SIZES) el.append(popItem(`${name}<span class="num">${v}</span>`, v === size, () => setAll({ [key]: v === 16 ? null : v }, "Text size")));
          numRow(el, "Custom", size, 8, 400, (v) => setAll({ [key]: v }, "Text size"));
        });
        break;
      }
      case "stickersize": {
        const size = it.size || 64;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of [["Small", 40], ["Medium", 64], ["Large", 120], ["Huge", 240]]) el.append(popItem(`${name}<span class="num">${v}</span>`, v === size, () => setAll({ size: v }, "Size")));
        });
        break;
      }
      case "ink": swatchPop(anchor, INK_LIST, it.color || "", (v) => setAll({ color: v || null }, "Text colour"), (v) => inkOf(v)); break;
      case "linecolor": swatchPop(anchor, INK_LIST, it.color || "", (v) => { setAll({ color: v || null }, "Colour"); if (it.kind === "stroke" && v) { E.pen.color = v; store("oa-wb-ink", v); } }, (v) => inkOf(v, "var(--wb-line)")); break;
      case "fill": {
        const kinds = ["sticky", "shape", "section"];
        const list = FILL_NAMES.map((f) => [cap(f), f]);
        if (it.kind === "shape" || it.kind === "section") list.push(["None", "transparent"]);
        swatchPop(anchor, list, it.fill || (it.kind === "shape" ? "grey" : it.kind === "section" ? "" : "yellow"), (v) => {
          setAll({ fill: v }, "Colour", kinds);
          if (it.kind === "sticky" && FILL_NAMES.includes(v)) store("oa-wb-fill", v);
        }, (v) => fillOf(v));
        break;
      }
      case "border": {
        const bw = it.border || 0;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of BORDERS) el.append(popItem(name, bw === v, () => setAll({ border: v || null }, "Border", ["shape"])));
        });
        break;
      }
      case "width": {
        const w = it.width || PEN[it.tool]?.width || 2.5;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of WIDTHS) el.append(popItem(`<span class="weight" style="height:${Math.max(1, Math.min(8, v / 2))}px"></span>${name}`, Math.abs(w - v) < 1, () => setAll({ width: v }, "Width", ["stroke"])));
        });
        break;
      }
      case "align": {
        const cur0 = it.align || (it.kind === "shape" ? "center" : "left");
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v, ic] of [["Left", "left", "alignLeft"], ["Centre", "center", "alignCenter"], ["Right", "right", "alignRight"]]) {
            el.append(popItem(`${icon(ic, 15)}${name}`, cur0 === v, () => setAll({ align: v }, "Align")));
          }
        });
        break;
      }
      case "shapekind": {
        pop(anchor, (el) => {
          el.classList.add("wb-shape-grid");
          for (const s of SHAPES) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "icon-btn";
            b.setAttribute("aria-label", SHAPE_LABELS[s]);
            b.title = SHAPE_LABELS[s];
            b.setAttribute("aria-pressed", String(s === it.shape));
            b.innerHTML = shapeIcon(s, 20);
            b.addEventListener("click", () => { closePop(); setAll({ shape: s }, "Shape", ["shape"]); });
            el.append(b);
          }
        });
        break;
      }
      case "route": pop(anchor, (el) => {
        el.classList.add("list");
        for (const [name, v, ic] of [["Elbow", "elbow", "elbow"], ["Straight", "straight", "straight"]]) {
          el.append(popItem(`${icon(ic, 15)}${name}`, (it.route || "elbow") === v, () => { setAll({ route: v === "elbow" ? null : v }, "Route", ["connector"]); store("oa-wb-route", v); }));
        }
      }); break;
      case "head": pop(anchor, (el) => {
        el.classList.add("list");
        for (const [name, v, ic] of [["Arrow at the end", "end", "headEnd"], ["Arrows at both ends", "both", "headBoth"], ["No arrow", "none", "headNone"]]) {
          el.append(popItem(`${icon(ic, 15)}${name}`, (it.head || "end") === v, () => setAll({ head: v === "end" ? null : v }, "Arrow heads", ["connector"])));
        }
      }); break;
    }
  }

  // ---------- small pop-overs

  function pop(anchor, build) {
    const again = E.pop?.anchor === anchor;
    closePop();
    if (again) return;
    const el = document.createElement("div");
    el.className = "pop";
    el.setAttribute("role", "menu");
    build(el);
    document.body.append(el);
    anchor.setAttribute("aria-expanded", "true");
    E.pop = { el, anchor };
    placePop();
  }
  function placePop() {
    const { el, anchor } = E.pop;
    if (!anchor.isConnected) { closePop(); return; }
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > shownBottom() - 8) top = r.top - h - 6;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
    el.style.top = Math.max(8, top) + "px";
  }
  function closePop() {
    if (!E.pop) return;
    E.pop.anchor.setAttribute("aria-expanded", "false");
    E.pop.el.remove();
    E.pop = null;
  }
  function popItem(html, checked, onSelect) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", String(!!checked));
    b.innerHTML = `<span class="check">${checked ? icon("check", 14) : ""}</span><span class="label">${html}</span>`;
    b.addEventListener("click", () => { closePop(); onSelect(); });
    return b;
  }
  function numRow(el, label, value, min, max, onSet) {
    const row = document.createElement("label");
    row.className = "num-row";
    row.innerHTML = `<span>${esc(label)}</span><input type="number" min="${min}" max="${max}" step="1" value="${esc(value)}" aria-label="${esc(label)} size in pixels">`;
    const input = row.querySelector("input");
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (composing(e)) return;
      if (e.key === "Enter") { const v = Math.round(Number(input.value)); if (v >= min && v <= max) { closePop(); onSet(v); } }
      if (e.key === "Escape") closePop();
    });
    el.append(row);
  }
  function swatchPop(anchor, list, current, onSelect, colorOf = (v) => v) {
    pop(anchor, (el) => {
      el.classList.add("swatches");
      for (const [name, v] of list) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sw" + (v === "transparent" ? " none" : "") + (v === "" ? " default" : "");
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", String(v === current));
        b.setAttribute("aria-label", name);
        b.title = name;
        b.style.background = v === "" ? "" : (colorOf(v) || "");
        b.addEventListener("click", () => { closePop(); onSelect(v); });
        el.append(b);
      }
    });
  }
  document.addEventListener("pointerdown", (e) => {
    if (E.pop && !E.pop.el.contains(e.target) && !E.pop.anchor.contains(e.target)) closePop();
  }, true);

  // ---------- commands

  function toggleLock() {
    if (D.readOnly) return;
    const ids = [...E.sel];
    if (!ids.length) return;
    const lock = ids.some((k) => !isLocked(k));
    D.commit(ids.map((k) => ({ op: "item.update", id: k, set: { locked: lock ? true : null } })), { label: lock ? "Lock" : "Unlock" });
  }

  // Delete: connectors first, so the items they hang on can go after them.
  function del() {
    if (D.readOnly) return;
    const ids = [...E.sel];
    const gone = ids.filter((k) => !isLocked(k));
    if (!gone.length) { if (ids.length) toast("Locked: unlock it to delete it"); return; }
    const conns = gone.filter((k) => item(k).kind === "connector");
    const rest = gone.filter((k) => item(k).kind !== "connector");
    const ops = conns.map((k) => ({ op: "item.remove", id: k, was: { label: item(k).label ?? "" } }));
    // Connectors that hang on deleted items go with them: leave them out of the list. was: what this page shows of it, so
    // words written or arrows drawn since that go with it are said (board-ops.js).
    for (const k of rest) ops.push({ op: "item.remove", id: k, was: shownOf(k) });
    if (D.commit(dedupeRemoves(ops), { label: "Delete" })) {
      setSel(ids.filter(isLocked));
      if (lastPointer === "touch") sayDone(`Deleted ${whatOf(gone)}`);
    }
  }
  function shownOf(k) {
    const it = item(k), out = {};
    for (const f of ["text", "title", "label"]) if (typeof it[f] === "string") out[f] = it[f];
    if (it.kind === "table") out.rows = it.rows;
    const arrows = Object.entries(S.data.items).filter(([, c]) => c.kind === "connector" && (c.from?.item === k || c.to?.item === k));
    out.arrows = arrows.map(([id]) => id);
    if (arrows.length) out.labels = Object.fromEntries(arrows.map(([id, c]) => [id, c.label ?? ""]));
    return out;
  }
  // A finger's move or delete says so, with Undo: on a phone Undo is otherwise far from the thumb (the ··· menu).
  let said = null;
  // Its Undo takes back only that step: after another (words typed, an Undo from the menu) it says so and does nothing.
  function sayDone(text) {
    said?.remove();
    const step = D.lastStep?.();
    said = toast(text, { action: { label: "Undo", onClick: () => {
      if (!step || D.lastStep() === step) D.undo();
      else toast("Couldn't undo that: something changed since. Undo is in the ··· menu");
    } } });
  }
  const KIND_WORD = { sticky: "the sticky", section: "the section", text: "the text", shape: "the shape", connector: "the arrow", table: "the table", image: "the picture", sticker: "the sticker", card: "the page card" };
  // ids -> "the sticky", "3 items"
  const whatOf = (ids) => (ids.length === 1 ? KIND_WORD[item(ids[0])?.kind] || "it" : `${ids.length} items`);
  function dedupeRemoves(ops) {
    const b = clone(S.data);
    const out = [];
    for (const op of ops) {
      if (!b.items[op.id]) continue;
      out.push(op);
      for (const [k, c] of Object.entries(b.items)) if (c.kind === "connector" && (c.from?.item === op.id || c.to?.item === op.id)) delete b.items[k];
      delete b.items[op.id];
    }
    return out;
  }

  // Moves made without a drag: what ends up in a section, or out of one, joins or leaves it as after a drag.
  function commitMoves(ids, ops, label) {
    const after = ops.length ? applyPreview(ops) : null;
    if (after) D.commit(ops.concat(membershipOps(ids, after)), { label });
  }
  function nudge(dx, dy) {
    const ids = withRiders(withChildren([...E.sel]).filter((k) => !isLocked(k)));
    commitMoves(ids, moveOps(ids, dx, dy), "Nudge");
  }

  function reorder(front) {
    const ids = [...E.sel];
    if (!ids.length) return;
    const all = ordered(S.data);
    const picked = all.filter((k) => ids.includes(k)), rest = all.filter((k) => !ids.includes(k));
    D.commit([{ op: "order.set", order: overParents(front ? rest.concat(picked) : picked.concat(rest)) }], { label: front ? "Bring to front" : "Send to back" });
  }
  // What a section holds stays over it: sent to the back, a sticky goes to the back of its section, not under its fill.
  function overParents(order) {
    const out = [...order];
    for (let n = 0; n < 8; n++) {
      let moved = false;
      for (const k of [...out]) {
        const p = item(k)?.parent, i = out.indexOf(k), j = p ? out.indexOf(p) : -1;
        if (j > i) { out.splice(i, 1); out.splice(out.indexOf(p) + 1, 0, k); moved = true; }
      }
      if (!moved) break;
    }
    return out;
  }
  // ⌘] and ⌘[: one step, past the next thing on this page that overlaps what is picked (one that doesn't overlap
  // changes nothing he can see), else past the next thing on the page.
  function reorderStep(dir) {
    const ids = new Set(E.sel);
    if (!ids.size) return;
    const all = ordered(S.data), picked = all.filter((k) => ids.has(k)), rest = all.filter((k) => !ids.has(k));
    if (!picked.length) return;
    const u = union(picked.map((k) => (item(k)?.kind === "connector" ? null : boxOf(k))));
    const meets = (k) => { const b = boxOf(k); return u && b && b.x < u.x + u.w && b.x + b.w > u.x && b.y < u.y + u.h && b.y + b.h > u.y; };
    const page = new Set(D.idsOnPage());
    // the things beyond the picked ones that way, nearest first
    const beyond = (dir > 0 ? all.slice(all.indexOf(picked[picked.length - 1]) + 1) : all.slice(0, all.indexOf(picked[0])).reverse())
      .filter((k) => !ids.has(k) && page.has(k));
    const up = new Set();      // the sections it is in: it never goes under them
    for (const k of picked) for (let p = item(k)?.parent, n = 0; p && n < 20; p = item(p)?.parent, n++) up.add(p);
    const past = beyond.find((k) => !up.has(k) && meets(k)) ?? beyond.find((k) => !up.has(k));
    if (!past) return;      // already at the front (or the back)
    const i = rest.indexOf(past) + (dir > 0 ? 1 : 0);
    D.commit([{ op: "order.set", order: overParents(rest.slice(0, i).concat(picked, rest.slice(i))) }], { label: dir > 0 ? "Bring forward" : "Send backward" });
  }

  function group() {
    const ids = [...E.sel];
    if (ids.length < 2) return;
    const g = "g" + randomId(8);
    D.commit([{ op: "group", ids, group: g }], { label: "Group" });
  }
  function ungroup() {
    const ids = [...E.sel].filter((k) => item(k).group);
    if (!ids.length) return;
    D.commit([{ op: "ungroup", ids }], { label: "Ungroup" });
  }

  // Tidy up: the selection on an even grid, in reading order, from where its top left is.
  // What is selected, put in a new section drawn round it (with a margin), its title typed next. What it was in, it stays
  // in: the new section is inside that one. -> the items it takes, [] when there is nothing to put in one
  const WRAP_PAD = 40;
  function wrappable() {
    const sel = [...E.sel].filter((k) => item(k) && !isLocked(k));
    const riding = stickersOn(S.data, S.pageId, D.boxFor(S.data));
    return sel.filter((k) => item(k).kind !== "connector" && !(item(k).parent && E.sel.has(item(k).parent)) && !(riding.has(k) && E.sel.has(riding.get(k))));
  }
  function wrapInSection() {
    const ids = wrappable();
    if (D.readOnly || !ids.length) return;
    const boxes = withRiders(withChildren(ids)).map(boxOf).filter(Boolean);
    if (!boxes.length) return;
    const u = union(boxes), id = newId();
    const sec = { kind: "section", page: S.pageId, title: "", x: round(u.x - WRAP_PAD), y: round(u.y - WRAP_PAD), w: round(u.w + 2 * WRAP_PAD), h: round(u.h + 2 * WRAP_PAD) };
    const outer = [...new Set(ids.map((k) => item(k).parent || null))];
    if (outer.length === 1 && outer[0] && item(outer[0])?.kind === "section") sec.parent = outer[0];
    else { const p = parentAt(sec); if (p) sec.parent = p; }
    const ops = [{ op: "item.add", id, item: sec }, ...ids.map((k) => ({ op: "item.update", id: k, set: { parent: id } }))];
    const after = applyPreview(ops);
    if (after) ops.push(...sectionMembers(id, after).filter((o) => !ids.includes(o.id)));
    if (D.commit(ops, { label: "Put in a section" })) { setSel([id]); startEdit(id); }
  }

  // Line up and space out evenly, as in a design (and FigJam, Miro): what is picked moves, a group as one, a section
  // with what is in it, the stickers on a thing with it; connectors and locked things stay.
  const LINE_UPS = [["left", "alignObjLeft", "Align left", "⌥A"], ["center", "alignObjCenter", "Align centres", "⌥H"], ["right", "alignObjRight", "Align right", "⌥D"],
    ["top", "alignObjTop", "Align top", "⌥W"], ["middle", "alignObjMiddle", "Align middles", "⌥V"], ["bottom", "alignObjBottom", "Align bottom", "⌥S"]];
  const SPREADS = [["x", "Space out across", "⇧⌥H"], ["y", "Space out down", "⇧⌥V"]];
  function lineUnits() {
    const riding = stickersOn(S.data, S.pageId, D.boxFor(S.data));
    const ids = [...E.sel].filter((k) => item(k) && item(k).kind !== "connector" && !isLocked(k) && !(item(k).parent && E.sel.has(item(k).parent)) && !(riding.has(k) && E.sel.has(riding.get(k))));
    const by = new Map();
    for (const k of ids) { const g = item(k).group || k; if (!by.has(g)) by.set(g, []); by.get(g).push(k); }
    let units = [...by.values()];
    if (units.length < 2) units = ids.map((k) => [k]);
    return units.map((keys) => ({ keys, b: union(keys.map(boxOf).filter(Boolean)) })).filter((u) => u.b);
  }
  function lineUp(which) {
    if (D.readOnly) return;
    const units = lineUnits();
    if (units.length < 2) { toast(E.sel.size < 2 ? "Select two or more to line them up" : "Locked ones stay where they are"); return; }
    const u = union(units.map((x) => x.b)), ops = [], moved = [];
    for (const { keys, b } of units) {
      let dx = 0, dy = 0;
      if (which === "left") dx = u.x - b.x;
      if (which === "center") dx = u.x + u.w / 2 - (b.x + b.w / 2);
      if (which === "right") dx = u.x + u.w - (b.x + b.w);
      if (which === "top") dy = u.y - b.y;
      if (which === "middle") dy = u.y + u.h / 2 - (b.y + b.h / 2);
      if (which === "bottom") dy = u.y + u.h - (b.y + b.h);
      if (Math.round(dx) || Math.round(dy)) { const ks = withRiders(withChildren(keys)); moved.push(...ks); ops.push(...moveOps(ks, round(dx), round(dy))); }
    }
    commitMoves(moved, ops, "Align");
  }
  function spread(axis) {
    if (D.readOnly) return;
    const units = lineUnits();
    if (units.length < 3) { toast("Select three or more to space them out"); return; }
    const ops = [], moved = [];
    for (const { k, d } of distributeMoves(units.map((x, i) => ({ k: i, b: x.b })), axis)) {
      if (!Math.round(d)) continue;
      const ks = withRiders(withChildren(units[k].keys));
      moved.push(...ks);
      ops.push(...moveOps(ks, axis === "x" ? round(d) : 0, axis === "y" ? round(d) : 0));
    }
    commitMoves(moved, ops, "Space out");
  }

  function tidy() {
    const riding = stickersOn(S.data, S.pageId, D.boxFor(S.data));
    const ids = [...E.sel].filter((k) => item(k).kind !== "connector" && !isLocked(k) && !(item(k).parent && E.sel.has(item(k).parent)) && !(riding.has(k) && E.sel.has(riding.get(k))));
    if (ids.length < 2) return;
    const boxes = new Map(ids.map((k) => [k, boxOf(k)]));
    const u = union([...boxes.values()]);
    const cw = Math.max(...[...boxes.values()].map((b) => b.w)), ch = Math.max(...[...boxes.values()].map((b) => b.h));
    const rowH = ch / 2;
    const sorted = ids.sort((a, b) => Math.round(boxes.get(a).y / rowH) - Math.round(boxes.get(b).y / rowH) || boxes.get(a).x - boxes.get(b).x);
    const cols = Math.max(1, Math.min(sorted.length, Math.round(u.w / (cw + 24)) || Math.ceil(Math.sqrt(sorted.length))));
    const gap = 24;
    const ops = [];
    sorted.forEach((k, i) => {
      const b = boxes.get(k);
      const x = u.x + (i % cols) * (cw + gap) + (cw - b.w) / 2, y = u.y + Math.floor(i / cols) * (ch + gap) + (ch - b.h) / 2;
      ops.push(...moveOps(withRiders(withChildren([k])), round(x - b.x), round(y - b.y)));
    });
    commitMoves(withRiders(withChildren(ids)), ops, "Tidy up");
  }

  // ---------- copy, paste, duplicate (between whiteboards too)

  function clipOf(ids) {
    const all = new Set(withChildren(ids));
    // Connectors between copied items come along.
    for (const k of D.idsOnPage()) {
      const c = item(k);
      if (c.kind === "connector" && (!c.from?.item || all.has(c.from.item)) && (!c.to?.item || all.has(c.to.item)) && (c.from?.item || c.to?.item) && [c.from?.item, c.to?.item].some((x) => x && ids.includes(x))) all.add(k);
    }
    const order = ordered(S.data).filter((k) => all.has(k));
    const items = order.map((k) => {
      const it = clone(S.data.items[k]);
      if (it.kind === "connector") {
        // An end on an item that is not copied becomes a spot.
        for (const end of ["from", "to"]) {
          if (it[end]?.item && !all.has(it[end].item)) {
            const pts = D.routeOf(k);
            const p = pts ? (end === "from" ? pts[0] : pts[pts.length - 1]) : { x: 0, y: 0 };
            it[end] = { x: round(p.x), y: round(p.y) };
          }
        }
      }
      return { id: k, item: it, box: it.kind === "connector" ? null : boxOf(k) };
    });
    return { kind: CLIP, v: 1, at: Date.now(), from: S.a.id, page: S.pageId, items };
  }

  function copy() {
    const ids = [...E.sel];
    if (!ids.length) return;
    const clip = clipOf(ids);
    // Their words go on the system clipboard too: another app gets them, and a paste here knows its own copy from
    // words copied elsewhere since (those come in as words)
    clip.text = clip.items.map((c) => (typeof c.item?.text === "string" ? c.item.text : "")).filter((t) => t.trim()).join("\n") || "\u200b";
    E.clip = clip;
    const keep = () => { try { localStorage.setItem("oa-board-clip", JSON.stringify(clip)); } catch {} };
    keep();
    Promise.resolve(navigator.clipboard?.writeText(clip.text)).catch(() => { clip.text = null; keep(); });
    toast(`Copied ${clip.items.length} item${clip.items.length === 1 ? "" : "s"}`);
  }

  // What is picked as a picture on the clipboard, or as an SVG's text, for Figma, a slide or a message: the server makes
  // both (lib/export.mjs), the SVG without a browser.
  async function copyAs(format) {
    const ids = [...E.sel];
    if (!ids.length) { toast("Select what to copy first"); return; }
    if (format === "png" && !(await serverInfo()).export) { toast("Copy as PNG needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
    if (!navigator.clipboard || !window.isSecureContext) { toast("This address isn't https, so the browser keeps the clipboard shut. Save it as a file instead: Save as, in this menu.", { ms: 9000 }); return; }
    const busy = toast(format === "png" ? "Taking the picture…" : "Copying…", { ms: 60000 }), type = format === "png" ? "image/png" : "text/plain";
    // (What was just moved is saved first; the clipboard is asked for now, while the click counts.)
    const made = Promise.resolve(D.settled()).then(() => fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ format, items: ids }) }))
      .then(async (res) => { if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "something went wrong"); const b = await res.blob(); return new Blob([b], { type }); });
    try { await navigator.clipboard.write([new ClipboardItem({ [type]: made })]); busy.remove(); toast(`Copied as ${format.toUpperCase()}`); }
    catch { busy.remove(); made.then(() => toast("This browser didn't let it onto the clipboard. Use Export in the ··· menu instead.", { error: true }), (e) => toast(`Couldn't copy it: ${e.message}`, { error: true })); }
  }

  function readClip() {
    let ls = null;
    try { ls = JSON.parse(localStorage.getItem("oa-board-clip") || "null"); } catch {}
    if (ls?.kind !== CLIP) ls = null;
    if (E.clip && (!ls || ls.at <= E.clip.at)) return E.clip;
    return ls;
  }

  function clipBounds(clip) {
    return union(clip.items.map((c) => c.box).filter(Boolean)) || { x: 0, y: 0, w: 0, h: 0 };
  }

  function paste(clip = readClip(), offset = null) {
    if (D.readOnly || !clip?.items?.length) return;
    const u = clipBounds(clip);
    let dx, dy;
    if (offset) ({ dx, dy } = offset);
    else {
      const vw = stage.clientWidth, vh = stage.clientHeight;
      const view = { x: -S.tx / S.z, y: -S.ty / S.z, w: vw / S.z, h: vh / S.z };
      const visible = u.x <= view.x + view.w && u.x + u.w >= view.x && u.y <= view.y + view.h && u.y + u.h >= view.y;
      if (clip.from === S.a.id && clip.page === S.pageId && visible) {
        E.pasteN = E.pasteAt === clip.at ? E.pasteN + 1 : 1;
        dx = dy = 24 * E.pasteN;
      } else {
        E.pasteN = 0;
        dx = round(view.x + view.w / 2 - (u.x + u.w / 2));
        dy = round(view.y + view.h / 2 - (u.y + u.h / 2));
      }
      E.pasteAt = clip.at;
    }
    const { ops, ids, left, map } = pasteOps(S.data, clip.items, { page: S.pageId, dx, dy, itemIdOf: newId });
    if (left) toast("A card to a page that isn't on this whiteboard was left out");
    if (!D.commit(ops, { label: offset ? "Duplicate" : "Paste" })) return null;
    setSel(ids.filter((k) => item(k)?.kind !== "connector" || ids.length === 1));
    return map;
  }

  // ⌘D puts the copy beside what was picked, as Miro and FigJam do, not on top of it. Pressed again on the copy it
  // takes the same step, also one he gave the copy by moving it (as in Figma): a row, a column or a stair of copies.
  function duplicate() {
    if (D.readOnly || !E.sel.size) return;
    const sel = [...E.sel], last = E.lastDup;
    let step = null;
    if (last && last.page === S.pageId && sel.every((k) => last.from.has(k))) {
      const k = sel.find((c) => item(c)?.kind !== "connector") ?? sel[0], was = last.from.get(k), a = boxOf(k), b = item(was) && boxOf(was);
      if (a && b) step = { dx: round(a.x - b.x), dy: round(a.y - b.y) };
    }
    if (!step || (!step.dx && !step.dy)) {
      const u = union(sel.map((k) => (item(k)?.kind === "connector" ? null : boxOf(k)))) || { w: 0 };
      step = { dx: round(u.w + Math.max(24, Math.min(80, u.w * 0.1))), dy: 0 };
    }
    const map = paste(clipOf(sel), step);
    E.lastDup = map ? { page: S.pageId, from: new Map(Object.entries(map).map(([o, c]) => [c, o])) } : null;
  }

  function copyLink(id) {
    const url = `${location.origin}${location.pathname}#item-${encodeURIComponent(id)}`;
    const done = () => toast("Link to the item copied");
    try { navigator.clipboard.writeText(url).then(done, () => toast(url, { ms: 6000 })); } catch { toast(url, { ms: 6000 }); }
  }

  // Pictures: from the Media button, dropped on the board, or pasted.
  // Where something a button, a drop or a paste puts in goes (board-geom.js clearSpot): the clear spot nearest `near`
  // (else the middle of the view) in view, never on something, inside a section only whole; with no room in view,
  // beside what is there, and the view moves only as far as it takes to show it. taken: boxes placed just now.
  // -> its top left.
  function clearFor(w, h, near = null, taken = []) {
    const z = S.z, pad = 16 / z;
    const view = { x: -S.tx / z + pad, y: -S.ty / z + pad, w: Math.max(w, stage.clientWidth / z - 2 * pad), h: Math.max(h, stage.clientHeight / z - 2 * pad) };
    const boxes = [...taken], holders = [];
    for (const k of D.idsOnPage()) {
      const it = item(k), b = it && it.kind !== "connector" && boxOf(k);
      if (b) (it.kind === "section" ? holders : boxes).push(b);
    }
    const at = clearSpot(boxes, w, h, near || { x: view.x + view.w / 2, y: view.y + view.h / 2 }, { view, holders });
    if (at.out) follow({ ...at, w, h });
    return at;
  }
  function follow(b) {
    const z = S.z, m = 40, vw = stage.clientWidth, vh = stage.clientHeight, sx = b.x * z + S.tx, sy = b.y * z + S.ty;
    const dx = sx < m ? m - sx : sx + b.w * z > vw - m ? vw - m - (sx + b.w * z) : 0;
    const dy = sy < m ? m - sy : sy + b.h * z > vh - m ? vh - m - (sy + b.h * z) : 0;
    if (dx || dy) D.setView(z, S.tx + dx, S.ty + dy);
  }
  // A few things put in together (pasted words): moved as one to a clear spot.
  function clearAll(list, near) {
    const u = union(list.map((it) => ({ x: it.x, y: it.y, w: it.w, h: it.h || 24 })));
    if (!u) return list;
    const p = clearFor(u.w, u.h, near);
    return list.map((it) => ({ ...it, x: round(it.x + p.x - u.x), y: round(it.y + p.y - u.y) }));
  }

  // A picture or a video as large as it is, at most 480, and whole in view (a phone shows 390 of the board).
  function sizeIn({ w, h }) {
    const room = (px) => Math.max(120, px / S.z - 48), k = Math.min(1, 480 / Math.max(w, h), room(stage.clientWidth) / w, room(stage.clientHeight) / h);
    return { w: round(w * k), h: round(h * k) };
  }
  async function addImages(files, at = null) {
    const imgs = [...files].filter((f) => /^image\//.test(f.type));
    if (!imgs.length || D.readOnly) return false;
    const page = S.pageId;      // where it was dropped, also when another page shows by the time it is in
    const ops = [], ids = [], taken = [], done = adding(imgs, toast);
    let near = at;
    for (const f of imgs) {
      let src;
      try { src = await D.upload(f); } catch (e) { toast(e.message, { error: true }); continue; }
      const size = await imageSize(f).catch(() => ({ w: 320, h: 240 }));
      const { w, h } = sizeIn(size);
      const id = newId();
      const box = { ...clearFor(w, h, near, taken), w, h }, parent = page === S.pageId && parentAt({ x: box.x + w / 2 - 20, y: box.y + h / 2 - 12, w: 40, h: 24 });
      delete box.out;
      ops.push({ op: "item.add", id, item: { kind: "image", page, ...box, src, ...(parent ? { parent } : {}) } });
      ids.push(id);
      taken.push(box);
      near = { x: box.x + w + 24 + w / 2, y: box.y + h / 2 };      // the next one beside it
    }
    done();
    // (the pen is put away: a drag on the picture moves it, it draws nothing on it)
    if (ops.length && D.commit(ops, { label: "Picture" })) { if (page === S.pageId && !["select", "hand"].includes(E.tool)) setTool("select"); setSel(ids); }
    return true;
  }
  function imageSize(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 }); URL.revokeObjectURL(url); };
      img.onerror = () => { reject(new Error("not an image")); URL.revokeObjectURL(url); };
      img.src = url;
    });
  }
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.hidden = true;
  document.body.append(fileInput);
  fileInput.addEventListener("change", () => { addImages(fileInput.files); fileInput.value = ""; });
  stage.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); stage.classList.add("dropping"); } });
  stage.addEventListener("dragleave", () => stage.classList.remove("dropping"));
  stage.addEventListener("drop", (e) => {
    stage.classList.remove("dropping");
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dropFiles([...e.dataTransfer.files], D.toWorld(e.clientX, e.clientY));
  });
  // Let go over the top bar or the tool bar, a file goes on the board too, in the middle of the view: the browser would
  // otherwise open it in place of the board.
  const holdsFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragover", (e) => { if (holdsFiles(e) && !e.defaultPrevented && !document.querySelector("dialog[open]")) e.preventDefault(); });
  document.addEventListener("drop", (e) => {
    if (!holdsFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (document.querySelector("dialog[open]") || !e.dataTransfer.files.length) return;
    dropFiles([...e.dataTransfer.files], null);
  });
  function dropFiles(files, at) {
    if (D.readOnly) { toast("Read-only. Duplicate to edit."); return; }
    more.addVideos(files, at);
    addImages(files, at);
    dropOthers(files.filter((f) => !/^(image|video)\//.test(f.type)), at);
  }
  // What isn't a picture or a video is never thrown away: a CSV comes in as a table, in the clear nearest where it was let go; a Word file, a
  // Markdown file, a workbook or a deck becomes a render of its own and its name, linked to it, goes where it was let go;
  // one that can't come in at all says why in one line. The board stays open.
  async function dropOthers(files, at) {
    let near = at;
    for (const f of files) {
      if (/\.(csv|tsv)$/i.test(f.name) && f.size < 200000) {
        const [{ parseDelimited }, { decodeText }] = await Promise.all([import("./sheet-io.js"), import("./dash-page.js")]);
        const rows = parseDelimited(decodeText(await f.arrayBuffer()), /\.tsv$/i.test(f.name) ? "\t" : null, {}).filter((r) => r.some((c) => String(c).trim()));
        const n = Math.max(0, ...rows.map((r) => r.length));
        if (rows.length && rows.length <= TABLE_MAX.rows && n <= TABLE_MAX.cols) {
          const cut = (t) => (t.length > TABLE_MAX.cell ? t.slice(0, TABLE_MAX.cell - 1) + "…" : t);
          const w = Math.max(2, n) * TABLE_COL, h = rows.length * TABLE_ROW, id = newId(), spot = clearFor(w, h, near);
          const item = { kind: "table", page: S.pageId, x: spot.x, y: spot.y, w, h, rows: rows.map((r) => [...r.map((c) => cut(String(c).trim())), ...Array(Math.max(2, n) - r.length).fill("")]) };
          if (D.commit([{ op: "item.add", id, item }], { label: "Table" })) { setSel([id]); toast(`${f.name} came in as a table`); }
          near = { x: spot.x + w / 2, y: spot.y + h + 40 };
          continue;
        }
      }
      const r = await keepAside(f, { where: ", linked here" });
      if (!r?.url || D.readOnly) continue;
      const text = f.name, w = Math.max(160, Math.min(400, text.length * 9 + 24)), id = newId(), spot = clearFor(w, 24, near);
      const link = new URL(r.url, location.origin).href, parent = parentAt({ x: spot.x, y: spot.y, w: 40, h: 24 });
      if (D.commit([{ op: "item.add", id, item: { kind: "text", page: S.pageId, x: spot.x, y: spot.y, w, text, size: 16, link, ...(parent ? { parent } : {}) } }], { label: "Link" })) setSel([id]);
      near = { x: spot.x + w / 2, y: spot.y + 24 + 40 };
    }
  }
  document.addEventListener("paste", (e) => {
    if (e.target.closest?.("input, textarea, [contenteditable]") || document.body.classList.contains("play-open")) return;
    const files = [...(e.clipboardData?.files || [])];
    if (files.some((f) => /^image\//.test(f.type)) && !wordsBeside(e.clipboardData)) { e.preventDefault(); addImages(files, E.hover && D.toWorld(E.hover.x, E.hover.y)); return; }
    if (files.some((f) => /^video\//.test(f.type))) { e.preventDefault(); more.addVideos(files); return; }
    e.preventDefault();
    const plain = e.clipboardData?.getData("text/plain") || "", own = readClip();
    // words copied outside since the board's own copy (or with none): they come in as words where the pointer is
    if (plain.trim() && (own?.text == null ? !own : own.text !== plain)) { pasteWords(plain); return; }
    paste();
  });
  // where the pointer was last over the board, for words pasted in
  stage.addEventListener("pointermove", (e) => { E.hover = { x: e.clientX, y: e.clientY }; }, { passive: true });
  stage.addEventListener("pointerleave", () => { E.hover = null; });

  // Words pasted from outside (board-ops.js pastedWords): one text, a sticky for each item of a list, or a table, at
  // the pointer (else the middle of the view), picked, as one Undo step.
  function pasteWords(plain) {
    if (D.readOnly) { toast("Read-only. Duplicate to edit."); return; }
    const got = pastedWords(plain);
    if (!got) return;
    const r = stage.getBoundingClientRect(), p = E.hover || { x: r.left + r.width / 2, y: r.top + r.height / 2 }, at = D.toWorld(p.x, p.y);
    const add = [];
    if (got.kind === "table") {
      const n = got.rows[0].length, w = n * TABLE_COL, h = got.rows.length * TABLE_ROW;
      add.push({ kind: "table", page: S.pageId, x: round(at.x - w / 2), y: round(at.y - h / 2), w, h, rows: got.rows });
    } else if (got.kind === "list") {
      const cols = Math.ceil(Math.sqrt(got.items.length)), s = STICKY_SIZE, gap = 24, fill = personFill();
      const rows = Math.ceil(got.items.length / cols), x0 = at.x - (cols * s + (cols - 1) * gap) / 2, y0 = at.y - (rows * s + (rows - 1) * gap) / 2;
      got.items.forEach((text, i) => add.push({ kind: "sticky", page: S.pageId, x: round(x0 + (i % cols) * (s + gap)), y: round(y0 + Math.floor(i / cols) * (s + gap)), w: s, h: s, text, fill, author: D.user }));
    } else {
      const longest = Math.max(...got.text.split("\n").map((l) => l.length));
      const w = Math.max(160, Math.min(560, Math.round(longest * 9) + 24));
      const link = webHref(got.text);      // a web address on its own comes in as a link, as in FigJam and Miro
      add.push({ kind: "text", page: S.pageId, x: round(at.x - w / 2), y: round(at.y - 12), w, text: got.text, size: 16, ...(link ? { link } : {}) });
    }
    const ids = add.map(() => newId()), placed = clearAll(add, at);
    const ops = placed.map((item, i) => { const parent = item.kind !== "table" && parentAt({ x: item.x, y: item.y, w: 40, h: 24 }); return { op: "item.add", id: ids[i], item: parent ? { ...item, parent } : item }; });
    if (D.commit(ops, { label: "Paste" })) setSel(ids);
  }

  // ---------- menus

  // A sticky, a text, a rectangle or an oval turned into another in place: its comments and arrows stay on it.
  function turnItem(ids, locked) {
    const its = ids.map((k) => [k, item(k)]);
    if (locked || !its.every(([, it]) => TURNS.includes(it?.kind) && !it.locked)) return [];
    const is = (it, to) => (to === "rect" || to === "ellipse" ? it.kind === "shape" && it.shape === to : it.kind === to);
    const turn = (to) => {
      const ops = its.filter(([, it]) => !is(it, to)).map(([k, it]) => {
        const kind = to === "rect" || to === "ellipse" ? "shape" : to, set = { kind };
        if (kind === "shape") set.shape = to;
        const h = Math.round(boxOf(k)?.h || 0);
        if (it.kind === "text" && kind !== "text" && h > (kind === "sticky" ? it.w || STICKY_SIZE : 100)) set.h = h + 24;
        return { op: "item.update", id: k, set };
      });
      if (ops.length) D.commit(ops, { label: "Turn into" });
    };
    return [{ label: "Turn into", icon: "shape", items: [["Sticky", "sticky"], ["Text", "text"], ["Rectangle", "rect"], ["Oval", "ellipse"]]
      .map(([label, to]) => ({ label, disabled: its.every(([, it]) => is(it, to)), onSelect: () => turn(to) })) }];
  }

  function menuItems(id) {
    if (!id) {
      return [
        { label: "Paste", icon: "page", hint: K("⌘V"), disabled: D.readOnly || !readClip(), onSelect: () => paste() },
        { label: "Select all", icon: "cursor", hint: K("⌘A"), onSelect: () => setSel(D.idsOnPage()) },
      ];
    }
    const ids = [...E.sel];
    const locked = ids.every(isLocked);
    const grouped = ids.some((k) => item(k).group);
    const items = [
      ...(ids.length === 1 && D.hooks.comment ? [{ label: "Comment", icon: "comment", onSelect: () => D.hooks.comment("i:" + id) }] : []),
      ...(D.hooks.ask && !D.readOnly ? [{ label: "Ask agent", icon: "sparkle", onSelect: () => askAgent() }] : []),
      ...(D.hooks.comment || D.hooks.ask ? ["-"] : []),
      { label: "Copy link to item", icon: "link", hint: K("⌥⌘L"), disabled: ids.length !== 1, onSelect: () => copyLink(id) },
      { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: copy },
      { label: "Copy as", icon: "image", items: [{ label: "PNG", hint: K("⇧⌘C"), onSelect: () => copyAs("png") }, { label: "SVG", onSelect: () => copyAs("svg") }] },
      { label: "Save as", icon: "download", items: [{ label: "PNG", onSelect: async () => { await D.settled(); use(SHARE, (m) => m.exportPng(S.a.id, { items: ids }, "board.png")); } }, { label: "SVG", onSelect: () => use(SHARE, (m) => m.boardSvg({ id: S.a.id, saved: D.settled }, { items: ids.join() })) }] },
    ];
    if (D.readOnly) return items;
    // (Return goes into a section by keyboard: its title is renamed here.)
    if (ids.length === 1 && item(id)?.kind === "section" && !locked) items.push({ label: "Rename", icon: "edit", onSelect: () => startEdit(id) });
    items.push(
      { label: "Paste", icon: "page", hint: K("⌘V"), disabled: !readClip(), onSelect: () => paste() },
      { label: "Duplicate", icon: "copy", hint: K("⌘D"), onSelect: duplicate },
      "-",
      grouped ? { label: "Ungroup", icon: "ungroup", hint: K("⇧⌘G"), onSelect: ungroup } : { label: "Group", icon: "group", hint: K("⌘G"), disabled: ids.length < 2, onSelect: group },
      { label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", hint: K("⇧⌘L"), onSelect: toggleLock },
      { label: "Bring to front", icon: "bringFront", onSelect: () => reorder(true) },
      { label: "Send to back", icon: "sendBack", onSelect: () => reorder(false) },
      { label: "Tidy up", icon: "tidy", disabled: ids.length < 2, onSelect: tidy },
      ...(ids.length > 1 ? [{ label: "Align left", icon: "alignObjLeft", hint: K("⌥A"), onSelect: () => lineUp("left") }, { label: "Align top", icon: "alignObjTop", hint: K("⌥W"), onSelect: () => lineUp("top") },
        { label: "Space out across", icon: "row", hint: K("⇧⌥H"), disabled: ids.length < 3, onSelect: () => spread("x") }] : []),
      { label: "Put in a section", icon: "hash", hint: K("⌥⌘G"), disabled: !wrappable().length, onSelect: wrapInSection },
      { label: "Connect to…", icon: "connector", disabled: !ids.some((k) => joinable(item(k))), onSelect: connectTo },
      ...turnItem(ids, locked),
      "-",
      { label: "Delete", icon: "trash", hint: K("⌫"), danger: true, disabled: locked, onSelect: del },
    );
    return items;
  }

  stage.addEventListener("contextmenu", (e) => {
    if (e.target.closest("#float-bar, [contenteditable='plaintext-only']")) return;
    e.preventDefault();
    if (E.act && (e.held || e.pointerType === "touch") && E.tool !== "select" && E.tool !== "hand") return;      // a finger drawing holds still
    panner.menu(e);
  });
  function contextMenu(e) {
    if (E.editing) finishEdit();
    const hit = hitTest(D.toWorld(e.clientX, e.clientY));
    if (hit && !E.sel.has(hit)) setSel(groupOf(hit));
    if (!hit && E.sel.size) setSel([]);
    openMenu(null, menuItems(hit), { x: e.clientX, y: e.clientY });
  }

  // ---------- keys

  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || menuOpen() || composing(e)) return;
    const key = e.key, is = pressed("whiteboard", e);       // (the list people see: keys.js)
    if (is.has("pan")) {
      if (pressesIt(e)) return;
      e.preventDefault();
      if (!E.space) { E.space = true; stage.classList.add("space"); }
      return;
    }
    if (is.has("undo") || is.has("redo")) {
      e.preventDefault();
      if (E.act || E.editing) return;
      if (is.has("redo")) D.redo(); else D.undo();
      return;
    }
    if (is.has("copyProps")) { e.preventDefault(); copyLook(); return; }
    if (is.has("pasteProps")) { e.preventDefault(); pasteLook(); return; }
    if (is.has("copyPng")) { e.preventDefault(); copyAs("png"); return; }
    if (is.has("copy")) { e.preventDefault(); copy(); return; }
    if (is.has("duplicate")) { e.preventDefault(); duplicate(); return; }
    if (is.has("all")) { e.preventDefault(); setSel(D.idsOnPage()); return; }
    if (is.has("wrap")) { e.preventDefault(); wrapInSection(); return; }
    if (is.has("group") || is.has("ungroup")) { e.preventDefault(); if (is.has("ungroup")) ungroup(); else group(); return; }
    if (is.has("copyLink")) { e.preventDefault(); if (E.sel.size === 1) copyLink([...E.sel][0]); return; }
    if (is.has("lock")) { e.preventDefault(); toggleLock(); return; }
    const line = ["Left", "Center", "Right", "Top", "Middle", "Bottom"].find((w) => is.has("align" + w));
    if (line && E.sel.size) { e.preventDefault(); lineUp(line.toLowerCase()); return; }
    if ((is.has("spaceAcross") || is.has("spaceDown")) && E.sel.size) { e.preventDefault(); spread(is.has("spaceAcross") ? "x" : "y"); return; }
    if (E.sel.size && !D.readOnly && ["front", "back", "forward", "backward"].some((k) => is.has(k))) {
      e.preventDefault();
      if (is.has("front") || is.has("back")) reorder(is.has("front")); else reorderStep(is.has("forward") ? 1 : -1);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;      // (⌘V: the paste event follows, with pictures from the system or our own clip)
    if (key === "Escape" && (E.act || is.has("up"))) {
      if (E.act) { cancelAct(); return; }
      if (E.ghost) { cancelGhost(); return; }
      if (E.connectFrom) { E.connectFrom = null; stage.classList.remove("connecting"); return; }
      if (E.pop) { closePop(); return; }
      if (E.tray && E.tray.kind !== "draw") { closeTrays(); return; }
      if (E.tool !== "select") { setTool("select"); return; }      // the pen too: its tray goes with it
      // Up a level, as ⇧↵ and Figma's Esc: one of a group to the group, what is in a section to the section, then nothing.
      const ids = [...E.sel], grp = ids.length === 1 ? groupOf(ids[0]) : ids;
      if (grp.length > ids.length) { setSel(grp); return; }
      const sec = ids.length && item(ids[0])?.parent;
      if (sec && item(sec) && ids.every((k) => item(k)?.parent === sec)) { setSel(groupOf(sec)); return; }
      setSel([]);
      return;
    }
    if (key === "Enter" && E.ghost) { e.preventDefault(); makeGhost(); return; }
    if (is.has("delete")) { e.preventDefault(); del(); return; }
    if (key.startsWith("Arrow") && E.sel.size) {
      e.preventDefault();
      if (D.readOnly) return;
      const step = e.shiftKey ? 10 : 1;
      nudge(key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0, key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0);
      return;
    }
    const one = E.sel.size === 1 ? [...E.sel][0] : null;
    const it = one && item(one);
    if (key === "Enter" && it && !D.readOnly && !it.locked && (TEXTY.has(it.kind) || it.kind === "section" || it.kind === "connector")) { e.preventDefault(); startEdit(one); return; }
    // Typing with one empty shape or sticky selected (one just made, say) writes into it; otherwise keys pick tools.
    if (it && key.length === 1 && !D.readOnly && !it.locked && (it.kind === "sticky" || it.kind === "shape") && !it.text) {
      e.preventDefault();
      e.stopImmediatePropagation();
      startEdit(one, { replace: key });
      return;
    }
    const t = ["select", "hand", "text", "section", "sticky", "draw", "shape", "connector"].find((x) => is.has(x));
    if (t) setTool(t);
  });
  document.addEventListener("keyup", (e) => { if (e.key === " " && E.space) { e.preventDefault(); E.space = false; stage.classList.remove("space"); } });
  window.addEventListener("blur", () => { E.space = false; stage.classList.remove("space"); });

  // ---------- the tool bar, the draw tray, the shape grid, the sticker picker

  function buildToolbar() {
    const ro = D.readOnly;
    const btn = (t, spec, extra = "", inner = null) => {
      const draws = t !== "select" && t !== "hand";
      const tip = ro && draws ? "Read-only. Duplicate to edit." : `${spec.label}${spec.key ? "  " + spec.key : ""}`;
      return `<button type="button" class="icon-btn" data-tool="${t}" aria-pressed="false" aria-label="${spec.label}" data-tip="${tip}" data-tip-pos="top"${ro && draws ? ' aria-disabled="true"' : ""}${extra}>${inner || icon(spec.icon, 17)}</button>`;
    };
    bar.classList.add("wb-toolbar");
    bar.innerHTML = btn("select", TOOLS.select) + btn("hand", TOOLS.hand) + '<span class="sep" aria-hidden="true"></span>'
      + btn("text", TOOLS.text) + btn("section", TOOLS.section) + btn("sticky", TOOLS.sticky) + btn("draw", TOOLS.draw)
      + `<span class="shape-group">${btn("shape", { label: SHAPE_LABELS[E.shape], key: "R" }, "", shapeIcon(E.shape, 17))}<button type="button" class="icon-btn shape-more" aria-label="Shapes" aria-haspopup="menu" aria-expanded="false" data-tip="Shapes" data-tip-pos="top"${ro ? ' aria-disabled="true"' : ""}>${icon("down", 12)}</button></span>`
      + btn("connector", TOOLS.connector) + btn("sticker", TOOLS.sticker) + btn("media", TOOLS.media)
      + '<span class="sep" aria-hidden="true"></span>'
      + `<button type="button" class="text-btn ask" data-tip="Ask your agent about this board" data-tip-pos="top">${icon("sparkle", 15)}Ask agent</button>`;
    if (!ro) addToolsToggle(bar, () => { closeTrays(false); setTool("select"); });
    bar.hidden = false;
    for (const b of bar.querySelectorAll("[data-tool]")) {
      b.addEventListener("click", () => {
        if (b.getAttribute("aria-disabled") === "true") return;
        const t = b.dataset.tool;
        if (t === "media") { if (D.readOnly) { toast("Read-only. Duplicate to edit."); return; } more.media(b, () => fileInput.click()); return; }
        if (t === "sticker") { toggleStickers(b); return; }
        // On a phone the bar has no Select button: a tool tapped again puts it down.
        if (E.tool === t && b.getAttribute("aria-pressed") === "true" && touchOnly()) { setTool("select"); return; }
        setTool(t, false);
      });
      b.addEventListener("dblclick", () => { if (b.getAttribute("aria-disabled") !== "true" && !["media", "sticker"].includes(b.dataset.tool)) setTool(b.dataset.tool, true); });
    }
    bar.querySelector(".ask").addEventListener("click", () => askAgent());
    bar.querySelector(".shape-more").addEventListener("click", (e) => { if (!ro) toggleShapes(e.currentTarget); });
    setTool("select");
  }

  function closeTrays(keepDraw = true) {
    if (!E.tray) return;
    if (keepDraw && E.tray.kind === "draw" && E.tool === "draw") return;
    E.tray.el.remove();
    E.tray.anchor?.setAttribute("aria-expanded", "false");
    E.tray = null;
    syncPressed();
  }
  function openTray(kind, anchor, build) {
    const again = E.tray?.kind === kind;
    if (E.tray) { E.tray.el.remove(); E.tray.anchor?.setAttribute("aria-expanded", "false"); E.tray = null; }
    if (again && kind !== "draw") { syncPressed(); return null; }
    const el = document.createElement("div");
    el.className = `wb-pop wb-tray-${kind}`;
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    build(el);
    document.body.append(el);
    const r = (kind === "draw" ? bar : anchor).getBoundingClientRect();
    const w = el.offsetWidth;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, kind === "draw" ? r.left + r.width / 2 - w / 2 : r.left + r.width / 2 - w / 2)) + "px";
    el.style.bottom = innerHeight - r.top + 8 + "px";
    anchor?.setAttribute("aria-expanded", "true");
    E.tray = { kind, el, anchor };
    syncPressed();
    return el;
  }
  document.addEventListener("pointerdown", (e) => {
    if (!E.tray || E.tray.el.contains(e.target) || E.tray.anchor?.contains(e.target) || bar.contains(e.target)) return;
    if (E.tray.kind !== "draw") closeTrays(false);
  }, true);

  // The draw tray: the pen, the marker, the highlighter and the eraser, drawn as the things themselves.
  const penArt = (tool, color) => {
    const c = inkOf(color);
    if (tool === "eraser") return `<svg viewBox="0 0 40 64" aria-hidden="true"><rect x="9" y="18" width="22" height="44" rx="4" fill="#e9edf5" stroke="#9aa4b8"/><path d="M9 26h22" stroke="#9aa4b8"/><rect x="9" y="6" width="22" height="16" rx="5" fill="#f3a6b4" stroke="#c97c8b"/></svg>`;
    if (tool === "highlighter") return `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M13 14l3-8h8l3 8z" fill="${c}" opacity=".75"/><rect x="10" y="14" width="20" height="10" rx="2" fill="${c}"/><rect x="8" y="24" width="24" height="40" rx="5" fill="#f4f6fa" stroke="#9aa4b8"/><path d="M8 34h24" stroke="${c}" stroke-width="3"/></svg>`;
    if (tool === "marker") return `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M15 16l3-10h4l3 10z" fill="${c}"/><rect x="11" y="16" width="18" height="48" rx="5" fill="${c}"/><path d="M11 28h18M11 32h18" stroke="#fff" stroke-opacity=".7" stroke-width="1.5"/></svg>`;
    return `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M20 2l5 16H15z" fill="#2a2f45"/><path d="M18.4 6.5h3.2L20 2z" fill="${c}"/><rect x="14" y="18" width="12" height="46" rx="3" fill="#f4f6fa" stroke="#9aa4b8"/><rect x="14" y="40" width="12" height="5" fill="${c}"/></svg>`;
  };
  function openDrawTray() {
    openTray("draw", null, (el) => {
      const tools = ["pen", "marker", "highlighter", "eraser"];
      el.innerHTML = `<div class="wb-pens">${tools.map((t) => `<button type="button" class="wb-pen${E.pen.tool === t ? " on" : ""}" data-pen="${t}" aria-label="${cap(t)}" aria-pressed="${E.pen.tool === t}" title="${cap(t)}">${penArt(t, E.pen.color)}</button>`).join("")}</div>
        <div class="wb-inks">${Object.keys(INKS).map((k) => `<button type="button" class="wb-ink${E.pen.color === k ? " on" : ""}" data-ink="${k}" aria-label="${cap(k)}" title="${cap(k)}" style="--c:${inkOf(k)}"></button>`).join("")}</div>`;
      el.addEventListener("click", (e) => {
        const p = e.target.closest("[data-pen]")?.dataset.pen, c = e.target.closest("[data-ink]")?.dataset.ink;
        if (p) { E.pen.tool = p; store("oa-wb-pen", p); }
        if (c) { E.pen.color = c; store("oa-wb-ink", c); if (E.pen.tool === "eraser") E.pen.tool = "pen"; }
        if (p || c) { openDrawTray(); stage.dataset.pen = E.pen.tool; }
      });
    });
  }

  function toggleShapes(anchor) {
    openTray("shapes", anchor, (el) => {
      el.classList.add("wb-shape-grid", "big");
      const items = [...SHAPES.map((s) => [s, SHAPE_LABELS[s], shapeIcon(s, 22)]), ["connector", "Connector", icon("connector", 22)]];
      for (const [s, label, art] of items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "icon-btn";
        b.setAttribute("aria-label", label);
        b.title = label;
        b.setAttribute("aria-pressed", String(s === E.shape && E.tool === "shape"));
        b.innerHTML = art;
        b.addEventListener("click", () => {
          closeTrays(false);
          if (s === "connector") { setTool("connector"); return; }
          E.shape = s;
          store("oa-wb-shape", s);
          setTool("shape");
        });
        el.append(b);
      }
    });
  }

  function toggleStickers(anchor) {
    // The picker takes over from the pen: drawing stops while it is open.
    if (E.tool === "draw") setTool("select");
    const el = openTray("stickers", anchor, (el) => {
      el.innerHTML = `<label class="wb-st-search">${icon("search", 15)}<input type="search" placeholder="Search stickers" aria-label="Search stickers"></label><div class="wb-st-grid" role="listbox" aria-label="Stickers"></div>`;
      const input = el.querySelector("input"), grid = el.querySelector(".wb-st-grid");
      const fill = () => {
        const list = searchStickers(input.value);
        grid.innerHTML = list.length ? list.map((s) => `<button type="button" class="wb-st" data-st="${s.name}" aria-label="${esc(s.label)}" title="${esc(s.label)}">${stickerSvg(s.name, (D.user.trim()[0] || "?").toUpperCase(), D.user)}</button>`).join("")
          : '<p class="wb-st-none">No sticker by that name</p>';
      };
      fill();
      input.addEventListener("input", fill);
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (composing(e)) return;
        if (e.key === "Escape") closeTrays(false);
        if (e.key === "Enter") grid.querySelector(".wb-st")?.click();
      });
      grid.addEventListener("click", (e) => {
        const name = e.target.closest("[data-st]")?.dataset.st;
        if (!name) return;
        closeTrays(false);
        E.sticker = name;
        setTool("sticker");
        toast(`${stickerLabel(name)}: ${touchOnly() ? "tap" : "click"} the board to place it, as often as you like${touchOnly() ? "" : ". Esc when done"}`);
      });
    });
    if (!touchOnly()) el?.querySelector("input")?.focus();
  }

  // One tool lit at a time: the sticker picker's button while it is open, else the tool in use. While any tray
  // is open the bar's tooltips stay hidden, so none shows half under it.
  function syncPressed() {
    const lit = E.tray?.kind === "stickers" ? "sticker" : E.tool;
    for (const b of bar.querySelectorAll("[data-tool]")) {
      const on = b.dataset.tool === lit;
      b.setAttribute("aria-pressed", String(on));
      b.classList.toggle("held", on && E.held && lit === E.tool);
    }
    document.body.classList.toggle("wb-tray-open", !!E.tray);
  }

  function setTool(t, held = false) {
    const draws = !["select", "hand"].includes(t);
    if (D.readOnly && draws) { toast("Read-only. Duplicate to edit."); return; }
    if (E.editing) finishEdit();
    if (E.ghost) cancelGhost();
    E.tool = t;
    E.held = held && draws;
    syncPressed();
    const sb = bar.querySelector('[data-tool="shape"]');
    if (sb) { sb.innerHTML = shapeIcon(E.shape, 17); sb.setAttribute("aria-label", SHAPE_LABELS[E.shape]); sb.dataset.tip = `${SHAPE_LABELS[E.shape]}  R`; }
    stage.dataset.tool = t;
    stage.dataset.pen = E.pen.tool;
    stage.classList.toggle("hand", t === "hand");
    if (t === "draw") openDrawTray();
    else if (E.tray?.kind === "draw") closeTrays(false);
  }

  more = initBoardMore({ D, S, E, stage, marks, item, setSel, renderOverlay, mark, pop, popItem, swatchPop, closePop, newId, setAll, addPageCard, backWith, aboveKeyboard, clearFor, sizeIn });

  buildToolbar();

  return {
    more,
    // The wheel moved the view: a right press held meanwhile (a two-finger press on a trackpad) has panned.
    scrolled() { panner.scrolled(); viewMoved(); },
    hit(w) { const id = hitTest(w); return id ? { item: id } : null; },
    // A finger in comment mode: it pans when it moves, and onTap() runs when it lifts where it was.
    panTap(e, onTap) { touchPan(e, onTap); },
    rendered() { renderOverlay(!E.act); },
    viewChanged() { if (E.sel.size || E.ghost) renderOverlay(false); },
    pageChanged() {
      if (E.tool === "draw") setTool("select");        // the pen and its tray don't follow to another page
      if (E.editing) finishEdit();
      if (E.act) { const a = E.act; E.act = null; a.cancel?.(); }
      E.connectFrom = null;
      stage.classList.remove("connecting");
      cancelGhost();
      E.sel = new Set();
      hideBar();
      marks.replaceChildren();
    },
    // What is being typed: finished, as a click elsewhere does, or as ops with the typing left open (null: nothing new).
    finishTyping() { finishEdit(); more.finishCell(); },
    typedOps() {
      const ops = E.editing ? wordsOps(E.editing, typed(E.editing.target)) : more.typedOps();
      return ops.length ? ops : null;
    },
    cancel() { if (E.act) { const a = E.act; E.act = null; try { stage.releasePointerCapture(a.id); } catch {} } },
    selection: () => [...E.sel],
    select: (ids) => setSel(ids),
    // For the keyboard (keyboard.js).
    busy: () => !!E.act, typing: () => !!E.editing, offering: () => !!E.ghost,
    editWords(id) { const it = item(id); if (D.readOnly || !it || it.locked || !(TEXTY.has(it.kind) || it.kind === "section" || it.kind === "connector")) return false; startEdit(id); return true; },
    menuHere: (id, x, y) => openMenu(null, menuItems(id), { x, y, keys: true }),
  };
}
