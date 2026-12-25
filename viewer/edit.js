// OpenRender design editor: the tools in the bottom pill, selecting, moving, resizing and deleting boards and
// notes, the bar above a selection, text typed in place, the board and note menus, copy and paste, and undo.
// Every edit becomes canvas ops (canvas-ops.js) handed to design.js, which shows them at once and sends them.
//
// Keys: V select, H hand, T text, A artboard, S sticky, P pen, R rectangle, O ellipse, L line, Shift+L arrow.
// Space-drag, a middle-button or a right-button drag (on a Mac, a Ctrl+drag too) pans in any tool (pan.js). Delete or Backspace removes, Escape clears, arrows nudge (Shift: 10 px),
// ⌘Z undo, ⇧⌘Z redo, ⌘C copy, ⌘V paste, ⌘D duplicate, ⌘L lock, ⌥⌘L copy a link to the board, ⌘A select all,
// F2 rename a board, Enter edits the selected sticky or text. ⌘G groups what is selected and ⇧⌘G ungroups it: a
// click on anything in a group then selects the whole group (⌘-click picks one thing in it). ⌥A ⌥H ⌥D, ⌥W ⌥V ⌥S
// line up a selection, ⇧⌥H ⇧⌥V space it out, and the bar above several things aligns, spaces out evenly and groups them.

import { icon, esc, toast, openMenu, menuOpen, store, addToolsToggle, placeUnder, barLeft, onPanels, keyboardUp, shownBottom, touchOnly } from "./ui.js";
import { randomId, BLANK_BOARD, relinkNames, retype, BOX_KINDS } from "./canvas-ops.js";
import { textHash } from "./board-source.js";
import { drawNote, noteBox, kindOf, penPoints, strokeWidth, textStyle, boxStyle, isBox, FILL, FILL_NAMES, stickyFill, PEN_STROKE, PEN_WIDTH, LABEL_PAD } from "./notes.js";
import { pressed as keysOf, modOf, bracketOf } from "./keys.js";
import { inRows } from "./walk.js";
import { duplicateSpot, distributeMoves } from "./board-edits.js";
import { panGesture, rightPress } from "./pan.js";
import { keepTouchFocus, touchKeyboard } from "./pinch.js";
import { isLine, rebind, shownEnds } from "./connectors.js";
import { claimClipboard, initPictures } from "./pictures.js";
import { colorPicker } from "./inspect.js";
import { nameHint, nameMoved } from "./name-hint.js";


const $ = (s) => document.querySelector(s);
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = modOf;
const K = (s) => (IS_MAC ? s : s.replace(/⇧/g, "Shift+").replace(/⌥/g, "Alt+").replace(/⌘/g, "Ctrl+").replace("⌫", "Del"));
const RO_TIP = "Read-only. Duplicate to edit.";
const CLIP = "openrender/canvas";
const clone = (v) => JSON.parse(JSON.stringify(v));
const round = (v) => Math.round(v);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const TOOLS = {
  select: { label: "Select", key: "V", icon: "cursor" },
  hand: { label: "Hand", key: "H", icon: "hand" },
  text: { label: "Text", key: "T", icon: "text" },
  artboard: { label: "Artboard", key: "A", icon: "frame" },
  sticky: { label: "Sticky note", key: "S", icon: "sticky" },
  pen: { label: "Pen", key: "P", icon: "draw" },
};
const SHAPES = {
  rect: { label: "Rectangle", key: "R", icon: "rect" },
  oval: { label: "Ellipse", key: "O", icon: "ellipse" },
  line: { label: "Line", key: "L", icon: "line" },
  arrow: { label: "Arrow", key: "⇧L", icon: "arrow" },
  table: { label: "Table", key: "⇧T", icon: "sheet" },
};
const ALIGNS = [["left", "alignObjLeft", "Align left", "⌥A"], ["center", "alignObjCenter", "Align centres", "⌥H"], ["right", "alignObjRight", "Align right", "⌥D"],
  ["top", "alignObjTop", "Align top", "⌥W"], ["middle", "alignObjMiddle", "Align middles", "⌥V"], ["bottom", "alignObjBottom", "Align bottom", "⌥S"]];
const DISTRIBUTES = [["x", "Space out across", "⇧⌥H"], ["y", "Space out down", "⇧⌥V"]];
const STICKY_SIZES = [["Small", 14], ["Medium", 16], ["Large", 20], ["Extra large", 28]];
const TEXT_SIZES = [["Small", 16], ["Medium", 20], ["Large", 28], ["Extra large", 40], ["Huge", 75]];
const INKS = [["Default", ""], ["Grey", "#6b7280"], ["Red", "#c93535"], ["Orange", "#c7620a"], ["Green", "#2b7f48"],
  ["Teal", "#0d7272"], ["Blue", "#2f5de0"], ["Purple", "#7046cc"], ["Pink", "#bb3b74"]];
const STROKES = [["Default", ""], ["Ink", "#2b2a27"], ["Grey", "#9aa1ad"], ["Red", "#d64545"], ["Orange", "#e07b1f"],
  ["Green", "#3a9a5b"], ["Blue", "#3d6df2"], ["Purple", "#7b61ff"], ["Pink", "#d3508c"]];
const SHAPE_FILLS = [["Light grey", null], ...FILL_NAMES.map((n) => [cap(n), n]), ["White", "#ffffff"], ["None", "transparent"]];
const WEIGHTS = [["Thin", 2], ["Medium", 4], ["Thick", 8]];
const BORDERS = [["None", 0], ["Thin", 2], ["Thick", 6]];

export function initEdit(D) {
  const S = D.S, stage = D.stage, world = D.world;
  let lastPointer = "mouse";
  stage.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType || "mouse"; }, true);
  const overlay = $("#overlay"), marks = overlay.querySelector(".marks"), bar = $("#toolbar");
  const E = {
    tool: "select", held: false, shape: SHAPES[store("oa-shape")] ? store("oa-shape") : "rect", space: false,
    sel: new Set(), act: null, editing: null, pop: null, barKey: null, floatBar: null, clip: null, pasteN: 0, pasteAt: 0,
  };
  const cur = () => S.shown;

  // ---------- items and keys: "b:<board file>" or "n:<note id>"

  const keyType = (k) => (k.startsWith("b:") ? "board" : "note");
  const keyName = (k) => k.slice(2);
  function itemOf(k, c = cur()) {
    return keyType(k) === "board" ? c.boards[keyName(k)] : c.notes[keyName(k)];
  }
  const isLocked = (k) => !!itemOf(k)?.locked;
  const onPage = (k) => { const it = itemOf(k); return !!it && D.pageOf(it) === S.pageId; };

  function boundsOf(k) {
    const it = itemOf(k);
    if (!it) return null;
    if (keyType(k) === "board") return { x: it.x, y: it.y, w: it.w, h: it.h };
    return noteBox(it, D.noteEl(keyName(k)));
  }

  function union(keys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of keys) {
      const b = boundsOf(k);
      if (!b) continue;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  function noteIdsOnPage() {
    const c = cur();
    const order = c.noteOrder.filter((k) => c.notes[k]);
    const seen = new Set(order);
    return order.concat(Object.keys(c.notes).filter((k) => !seen.has(k)))
      .filter((id) => c.notes[id] && D.pageOf(c.notes[id]) === S.pageId && D.noteEl(id));
  }
  const allKeysOnPage = () => S.boardsOnPage.map((it) => "b:" + it.file).concat(noteIdsOnPage().map((id) => "n:" + id));

  function setSel(keys) {
    E.sel = new Set(keys);
    renderOverlay();
  }

  // ---------- groups: boards and notes with the same `group` move and select together

  const groupOf = (k) => itemOf(k)?.group || null;
  // The keys and every other board or note on the page in the same groups.
  function withGroups(keys) {
    const groups = new Set(keys.map(groupOf).filter(Boolean));
    if (!groups.size) return keys;
    const out = new Set(keys);
    for (const k of allKeysOnPage()) if (groups.has(groupOf(k))) out.add(k);
    return [...out];
  }
  // A press picks the whole group, or with ⌘ (Ctrl) just the one thing.
  const pick = (k, e) => (mod(e) ? [k] : withGroups([k]));
  const isOneGroup = (keys) => keys.length > 1 && !!groupOf(keys[0]) && keys.every((k) => groupOf(k) === groupOf(keys[0]))
    && withGroups([keys[0]]).length === keys.length;

  function group() {
    const keys = [...E.sel].filter((k) => itemOf(k));
    if (D.readOnly) return;
    if (keys.length < 2) { toast("Select two or more things to group them"); return; }
    const g = "g" + randomId(8);
    const ops = keys.map((k) => keyType(k) === "board"
      ? { op: "board.update", file: keyName(k), set: { group: g } }
      : { op: "note.update", id: keyName(k), set: { group: g } });
    if (D.commit(ops, { label: "Group" })) renderOverlay();
  }
  function ungroup() {
    const keys = [...E.sel].filter((k) => groupOf(k));
    if (D.readOnly) return;
    if (!keys.length) { toast("Nothing selected is grouped"); return; }
    const ops = keys.map((k) => keyType(k) === "board"
      ? { op: "board.update", file: keyName(k), set: { group: null } }
      : { op: "note.update", id: keyName(k), set: { group: null } });
    if (D.commit(ops, { label: "Ungroup" })) renderOverlay();
  }

  // ---------- hit tests, in canvas pixels

  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  const lineEnds = (n) => (n.from || n.to ? shownEnds(n, (k) => (onPage(k) ? boundsOf(k) : null)) : { x: n.x, y: n.y, x2: n.x2 ?? n.x, y2: n.y2 ?? n.y });

  function hitNote(id, w, tol) {
    const n = cur().notes[id];
    const kind = kindOf(n);
    if (kind === "arrow" || kind === "line") {
      // Where it is drawn: an end stuck in a sticky stops at its edge, so the sticky's words are the sticky's.
      const e = lineEnds(n);
      return distSeg(w.x, w.y, e.x, e.y, e.x2, e.y2) <= tol + strokeWidth(n, 4) / 2;
    }
    const b = boundsOf("n:" + id);
    if (!b) return false;
    if (kind === "pen") {
      if (w.x < b.x - tol * 2 || w.x > b.x + b.w + tol * 2 || w.y < b.y - tol * 2 || w.y > b.y + b.h + tol * 2) return false;
      const pts = penPoints(n.d);
      const sw = strokeWidth(n, PEN_WIDTH) / 2 + tol;
      for (let i = 1; i < pts.length; i++) {
        if (distSeg(w.x, w.y, n.x + pts[i - 1][0], n.y + pts[i - 1][1], n.x + pts[i][0], n.y + pts[i][1]) <= sw) return true;
      }
      return pts.length === 1 && Math.hypot(w.x - n.x - pts[0][0], w.y - n.y - pts[0][1]) <= sw;
    }
    return w.x >= b.x && w.x <= b.x + b.w && w.y >= b.y && w.y <= b.y + b.h;
  }

  // The board a shape or words drawn at w go into: the topmost one there that can be changed, else null.
  function boardAt(w) {
    if (!D.inside || D.readOnly) return null;
    for (let i = S.boardsOnPage.length - 1; i >= 0; i--) {
      const { b, file } = S.boardsOnPage[i];
      if (w.x > b.x && w.x < b.x + b.w && w.y > b.y && w.y < b.y + b.h) return b.locked ? null : file;
    }
    return null;
  }

  // A note, a board's frame (its edge), a board's inside, or nothing.
  function hitTest(w) {
    const tol = 6 / S.z;
    const ids = noteIdsOnPage();
    for (let i = ids.length - 1; i >= 0; i--) if (hitNote(ids[i], w, tol)) return { key: "n:" + ids[i] };
    for (let i = S.boardsOnPage.length - 1; i >= 0; i--) {
      const { b, file } = S.boardsOnPage[i];
      if (w.x < b.x - tol || w.x > b.x + b.w + tol || w.y < b.y - tol || w.y > b.y + b.h + tol) continue;
      const inside = w.x > b.x + tol && w.x < b.x + b.w - tol && w.y > b.y + tol && w.y < b.y + b.h - tol;
      return inside ? { content: file } : { key: "b:" + file };
    }
    return null;
  }

  function intersects(a, r) {
    return a.x <= r.x + r.w && a.x + a.w >= r.x && a.y <= r.y + r.h && a.y + a.h >= r.y;
  }

  // ---------- the marks: selection outlines, handles, locks, the bar above

  let selSig = "";
  function renderOverlay(rebuildBar = true) {
    for (const k of [...E.sel]) if (!onPage(k)) E.sel.delete(k);
    const sig = [...E.sel].join("\n");
    if (sig !== selSig) { selSig = sig; D.fire?.("select", [...E.sel]); }
    // Every size is read before anything is drawn: a read after a write would lay the page out again, once per
    // selected sticky, on every frame of a drag or a pan.
    const keys = [...E.sel];
    const show = keys.length && !E.editing;
    const boxes = new Map(show ? keys.map((k) => [k, boundsOf(k)]) : []);
    const ends = new Map(show ? keys.filter((k) => { const it = itemOf(k); return keyType(k) !== "board" && isLine(it); }).map((k) => [k, lineEnds(itemOf(k))]) : []);
    for (const it of S.boardsOnPage) it.label?.classList.toggle("selected", E.sel.has("b:" + it.file));
    marks.replaceChildren();
    if (!show) { hideBar(); return; }
    const single = keys.length === 1;
    const editable = !D.readOnly;
    for (const k of keys) {
      const it = itemOf(k), kind = keyType(k) === "board" ? "board" : kindOf(it);
      const locked = !!it.locked;
      const box = boxes.get(k);
      const p = D.toScreen(box.x, box.y), w = box.w * S.z, h = box.h * S.z;
      if (kind === "arrow" || kind === "line") {
        const e = ends.get(k) || lineEnds(it), a = D.toScreen(e.x, e.y), b = D.toScreen(e.x2, e.y2);
        const len = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        const ln = mark("sel-line");
        Object.assign(ln.style, { left: a.x + "px", top: a.y + "px", width: len + "px", transform: `rotate(${ang}rad)` });
        // The tip's handle is a ring, so a selected arrow still shows its head.
        if (single && editable && !locked) { handle(k, "p1", a.x, a.y, true); handle(k, "p2", b.x, b.y, true, kind === "arrow" ? "tip" : ""); }
        if (locked) lockBadge((a.x + b.x) / 2, Math.min(a.y, b.y) - 18);
        continue;
      }
      const sel = mark("sel-box" + (D.readOnly ? " look" : ""));
      Object.assign(sel.style, { left: p.x + "px", top: p.y + "px", width: w + "px", height: h + "px" });
      if (locked) lockBadge(p.x + w - 8, p.y - 18);
      if (!single || !editable || locked) continue;
      if (kind === "sticky" || kind === "title1") {
        handle(k, "l", p.x, p.y + h / 2); handle(k, "r", p.x + w, p.y + h / 2);
      } else if (kind !== "pen") {
        handle(k, "nw", p.x, p.y); handle(k, "ne", p.x + w, p.y); handle(k, "sw", p.x, p.y + h); handle(k, "se", p.x + w, p.y + h);
      }
    }
    // Several things: a box round them all, solid when they are one group.
    if (!single) {
      let u = null;
      for (const b of boxes.values()) {
        if (!b) continue;
        u = u ? { x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), r: Math.max(u.r, b.x + b.w), b: Math.max(u.b, b.y + b.h) } : { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h };
      }
      if (u) { u.w = u.r - u.x; u.h = u.b - u.y; }
      if (u) {
        const a = D.toScreen(u.x, u.y);
        const g = mark("sel-group-box" + (isOneGroup(keys) ? " grouped" : ""));
        Object.assign(g.style, { left: a.x - 4 + "px", top: a.y - 4 + "px", width: u.w * S.z + 8 + "px", height: u.h * S.z + 8 + "px" });
      }
    }
    if (rebuildBar || !E.floatBar) buildBar(keys); else placeBar();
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

  function handle(k, which, x, y, round = false, cls = "") {
    const el = mark("handle" + (round ? " round" : "") + " h-" + which + (cls ? " " + cls : ""));
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.addEventListener("pointerdown", (e) => startResize(e, k, which));
  }

  // ---------- pointer: tools, select, move, marquee, pan

  stage.addEventListener("pointerdown", (e) => {
    // A right press pans from anywhere on the canvas, a selection's handles included.
    const right = rightPress(e);
    if (e.target.closest(right ? "#float-bar, .pop, .board-label, .note-edit, .menu" : "#float-bar, .handle, .pop, .board-label, .note-edit, .menu")) return;
    // A press beside the words being typed ends the typing and is a click like any other. A making tool in the hand makes
    // nothing with it, and a finger only lets go: its swipe would start while the keyboard goes down.
    if (E.editing) {
      // A double-tap on a note: its first tap opened it, the second lands on it too, and typing goes on.
      if (e.pointerType === "touch" && E.editing.id && hitTest(D.toWorld(e.clientX, e.clientY))?.key === "n:" + E.editing.id) { e.preventDefault(); keepTouchFocus(E.editing.ta, undefined, 2000); return; }
      finishEdit();
      if (e.button === 0 && !right && !E.space && E.tool !== "hand" && (E.tool !== "select" || e.pointerType === "touch")) {
        if (!hitTest(D.toWorld(e.clientX, e.clientY))) setSel([]);
        return;
      }
    }
    if (E.act) return;
    closePop();
    const playing = D.playing();
    if (playing) D.stopPlay();
    const pan = e.button === 1 || right || E.space || E.tool === "hand";
    if (pan) { startPan(e); return; }
    if (e.button !== 0) return;
    if (E.zoomKey) { startZoom(e); return; }
    const w = D.toWorld(e.clientX, e.clientY);
    if (E.tool === "select") { selectDown(e, w); return; }
    if (D.readOnly) return;
    if (E.tool === "table") { placeTable(e, w); return; }
    if (E.tool === "text" || E.tool === "sticky") startPlace(e, w);
    else if (E.tool === "pen") startPen(e, w);
    else startDraw(e, w);
  });

  stage.addEventListener("pointermove", (e) => { if (E.act && e.pointerId === E.act.id) E.act.move(e); });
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
    E.menued = false;
    act.id = e.pointerId;
    E.act = act;
    try { stage.setPointerCapture(e.pointerId); } catch {}
    hideBar();
  }

  // Z held: a click zooms in there (Alt: out), a drag zooms to the area dragged.
  function startZoom(e) {
    const sx = e.clientX, sy = e.clientY, r0 = stage.getBoundingClientRect();
    let box = null, moved = false;
    begin(e, {
      move(ev) {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        moved = true;
        if (!box) { box = document.createElement("div"); box.className = "marquee zoom"; overlay.append(box); }
        Object.assign(box.style, { left: Math.min(sx, ev.clientX) - r0.left + "px", top: Math.min(sy, ev.clientY) - r0.top + "px", width: Math.abs(ev.clientX - sx) + "px", height: Math.abs(ev.clientY - sy) + "px" });
      },
      up(ev) {
        box?.remove();
        if (!moved) { D.zoomAt(sx - r0.left, sy - r0.top, ev.altKey ? 1 / 1.6 : 1.6); return; }
        const a = D.toWorld(Math.min(sx, ev.clientX), Math.min(sy, ev.clientY)), b = D.toWorld(Math.max(sx, ev.clientX), Math.max(sy, ev.clientY));
        D.zoomToBox({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, 0);
      },
      cancel() { box?.remove(); },
    });
  }

  // The Table tool: a table goes inside a board, where it was clicked (inspect-more.js).
  function placeTable(e, w) {
    const hit = hitTest(w);
    const file = hit?.content || (hit?.key && keyType(hit.key) === "board" ? keyName(hit.key) : null);
    let to = null;
    begin(e, {
      move(ev) { to = D.toWorld(ev.clientX, ev.clientY); },
      up() {
        placed();
        if (!file || !D.inside) { toast("Click inside an artboard to add a table"); return; }
        setSel([]);
        // Dragged: as wide as that, where the artboard places things by position.
        const wide = to && Math.abs(to.x - w.x) * S.z >= 4 ? Math.max(60, Math.abs(to.x - w.x)) : null;
        D.inside.addTable(file, wide ? { x: Math.min(w.x, to.x), y: Math.min(w.y, to.y) } : w, wide);
      },
    });
  }

  // Middle, Space, Hand and right-button drags (pan.js): a right press that doesn't move opens the menu instead.
  const panner = panGesture({
    stage, view: () => ({ tx: S.tx, ty: S.ty }), setView: (tx, ty) => D.setView(S.z, tx, ty),
    openMenu: (e, opts) => contextMenu(e, opts),
  });
  // menu: what a right-click from there opens ({board} from a board's name). The press captures the pointer, so the
  // browser sends its contextmenu to the canvas, not to the name it was pressed on.
  function startPan(e, menu = null) { const a = panner.act(e); a.menu = menu; begin(e, a); }

  // A right press inside a board that takes the pointer (one being edited, or played): the board's shim passes it on
  // (dc-shim.js), in this page's coordinates. kind: down, move, up, cancel or menu.
  function framePointer(kind, x, y, file) {
    const e = { button: 2, clientX: x, clientY: y, target: stage };
    // A still right-click: the menu of the element there when the board is being edited, else the board's.
    if (kind === "menu") { panner.menu(e, D.inside?.active && D.inside.state.file === file ? {} : { board: file }); return; }
    if (kind === "down") {
      if (E.act) return;
      if (E.editing) finishEdit();
      closePop();
      const act = panner.act(e, true);
      act.id = "frame:" + file;
      E.act = act;
      hideBar();
      return;
    }
    const a = E.act;
    if (!a || a.id !== "frame:" + file) return;
    if (kind === "move") { a.move(e); return; }
    E.act = null;
    if (kind === "cancel") a.cancel(); else a.up(e);
    renderOverlay();
  }

  // A finger on a phone: dragging moves the view, never the design. A tap selects what it lands on (or clears the
  // selection on empty canvas). Only something already selected moves under a finger, so a swipe to look around
  // can't shift a note or a board by accident.
  const TOUCH_SLOP = 8;
  function touchPan(e, tap) {
    const sx = e.clientX, sy = e.clientY;
    let a = null;      // the pan, from where the finger began to count as moving, so the view doesn't jump there
    begin(e, {
      move(ev) {
        if (!a) {
          const dx = ev.clientX - sx, dy = ev.clientY - sy, k = TOUCH_SLOP / Math.hypot(dx, dy);
          if (!(k <= 1)) return;
          a = panner.act({ button: 0, clientX: sx + dx * k, clientY: sy + dy * k }, false);
        }
        a.move(ev);
      },
      up(ev) { if (a) a.up(ev); else tap?.(); },
      cancel() { a?.cancel(); },
    });
  }

  // A finger held still a moment on a board's name, or on a board already selected, lifts it: a drag then moves it
  // (with what is selected with it), as the mouse does at once. A finger that moves sooner pans, a lift before then is
  // a tap, and one held on without moving opens the menu, a little later than elsewhere so the drag can start first.
  const LIFT_MS = 300, LIFT_MENU_MS = 900;
  function touchLift(e, k, keys, tap) {
    if (D.readOnly || keys.every(isLocked)) { touchPan(e, tap); return; }
    const sx = e.clientX, sy = e.clientY, w = D.toWorld(sx, sy), target = e.target, onName = !!target.closest?.(".board-label");
    let a = null, lifted = false, timer = 0, menuAt = 0, up = [];      // up: the boards shown lifted
    const files = new Set(keys.filter((x) => keyType(x) === "board").map(keyName));
    // Lifted, the phone's own long-press menu waits until the finger lifts (also once the board moves): it opens from
    // here later if the finger still hasn't moved.
    const hold = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); };
    const unhold = (ev) => {
      if (ev && ev.pointerId !== e.pointerId) return;
      window.removeEventListener("contextmenu", hold, true);
      for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, unhold, true);
    };
    const drop = () => {
      clearTimeout(timer); clearTimeout(menuAt);
      for (const el of up) el.classList.remove("lifting");
      up = [];
    };
    const act = {
      move(ev) {
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy);
        if (lifted) {
          if (far < TOUCH_SLOP) return;
          drop();
          startMove(e, w, k, true, keys);      // the move takes the press over from here
          E.act.move(ev);
          return;
        }
        if (!a) {
          const dx = ev.clientX - sx, dy = ev.clientY - sy, f = TOUCH_SLOP / far;
          if (!(f <= 1)) return;
          clearTimeout(timer);
          a = panner.act({ button: 0, clientX: sx + dx * f, clientY: sy + dy * f }, false);
          if (onName) nameHint(sx, sy, "Hold the name a moment, then drag to move it");
        }
        a.move(ev);
      },
      up(ev) { drop(); if (a) a.up(ev); else tap?.(); },
      cancel() { drop(); a?.cancel(); },
    };
    begin(e, act);
    timer = setTimeout(() => {
      if (E.act !== act || a) return;
      lifted = true;
      if (!keys.every((x) => E.sel.has(x))) setSel(keys);
      up = [...stage.querySelectorAll(".board")].filter((el) => files.has(el.dataset.file));
      for (const el of up) el.classList.add("lifting");
      navigator.vibrate?.(8);
      window.addEventListener("contextmenu", hold, true);
      for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, unhold, true);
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
    }, LIFT_MS);
  }

  function selectDown(e, w) {
    const hit = hitTest(w);
    // Inside a board (inspect.js): a press on the element selected drags it; on another of the same board's
    // elements, picks that one.
    if (D.inside?.active) {
      // ⇧ in the artboard being worked in (as in Figma): on what is picked, a drag moves it in a straight line; on
      // another of its things, it is added to what is picked, or taken out.
      const st = D.inside.state;
      if (hit?.content && e.shiftKey && st?.file === hit.content && !st.editing) {
        if (D.inside.isOn(hit.content, w)) { if (D.inside.down(e, hit.content, w)) return; }
        else { D.inside.togglePick(hit.content, w); return; }
      }
      if (hit?.content && !e.shiftKey && D.inside.down(e, hit.content, w)) return;
      D.inside.exit();
    }
    if (e.pointerType === "touch") {
      const k = hit?.key || (hit?.content ? "b:" + hit.content : null);
      if (!k) { touchPan(e, () => { if (E.sel.size) setSel([]); }); return; }
      const keys = pick(k, e);
      // Boards never move under a finger: a phone shows one filling the screen, so every swipe would start on it.
      const movable = !D.readOnly && keys.every((x) => E.sel.has(x)) && [...E.sel].every((x) => keyType(x) !== "board");
      if (movable) { startMove(e, w, k, true, keys); return; }
      // ...a selected one moves after a hold (touchLift).
      if (keys.every((x) => E.sel.has(x))) { touchLift(e, k, keys, () => setSel(keys)); return; }
      touchPan(e, () => setSel(keys));
      return;
    }
    if (hit?.key) {
      const keys = pick(hit.key, e);
      if (e.shiftKey) {
        if (E.sel.has(hit.key)) for (const k of keys) E.sel.delete(k); else for (const k of keys) E.sel.add(k);
        renderOverlay();
        return;
      }
      const was = keys.every((k) => E.sel.has(k));
      if (!was) setSel(keys);
      if (!D.readOnly) startMove(e, w, hit.key, was, keys);
      return;
    }
    // Inside a board: once it is selected a drag anywhere in it moves it; before that a press-drag never does (a board
    // shouldn't move because somebody missed something else): see boardPress. Its name moves it at once. A double-click
    // goes inside it (the dblclick below).
    if (hit?.content) {
      const k = "b:" + hit.content, keys = pick(k, e);
      if (e.shiftKey) { if (E.sel.has(k)) for (const x of keys) E.sel.delete(x); else for (const x of keys) E.sel.add(x); renderOverlay(); return; }
      const was = keys.every((x) => E.sel.has(x));
      if (was && !D.readOnly) startMove(e, w, k, was, keys);
      else boardPress(e, w, hit.content, keys);
      drawnTakes(e, w, hit.content);
      return;
    }
    startMarquee(e, w);
  }

  // A press inside a board that isn't selected: a click selects it; a drag from one of its layers picks that layer (as a
  // double-click does), and from a blank spot draws a selection box. The board stays where it is either way. What the
  // frame has at the press is asked at once, so it is usually known by the time the pointer has moved.
  function boardPress(e, w, file, keys) {
    const sx = e.clientX, sy = e.clientY, n = pressN;
    let layer, waiting = null, act;
    const take = (ev) => {
      if (E.act !== act) return;
      if (layer) { E.act = null; try { stage.releasePointerCapture(act.id); } catch {} setSel([]); D.inside.select(file, layer); return; }
      startMarquee(e, w, { inside: "b:" + file });
      E.act?.move?.(ev);
    };
    (D.inside?.layerAt ? D.inside.layerAt(file, w).catch(() => null) : Promise.resolve(null)).then((r) => {
      layer = n === pressN ? r : null;
      if (waiting) take(waiting);
    });
    act = {
      move(ev) {
        if (!act.moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        act.moved = true;
        if (layer === undefined) { waiting = ev; return; }
        take(ev);
      },
      up(ev) {
        if (!act.moved) { setSel(keys); return; }
        // Let go before the board said what is at the press (it has 400 ms; a board without the shim never says): the
        // drag is a box after all, drawn and done at once, so it picks what it covers or says what moves the board,
        // instead of nothing happening at all.
        if (layer === undefined) {
          startMarquee(e, w, { inside: "b:" + file });
          const m = E.act;
          E.act = null;
          try { stage.releasePointerCapture(act.id); } catch {}
          m?.move?.(ev);
          m?.up?.(ev);
          renderOverlay();
        }
      },
    };
    begin(e, act);
  }

  // A press on something drawn straight on a board (a shape or words placed with the tools) is that thing's: it is
  // selected and a drag moves it, like an object on the design. The board's frame says what is there in a moment;
  // until it does, and on the rest of the board (its own layout, a picture), the press is the board's. Zoomed out
  // (the board under DRAWN_MIN_PX wide) a press is always the board's, so a far view still picks boards.
  const DRAWN_MIN_PX = 120;
  // pressN tells a late answer from the frame that another press has come since: it is that press's, not this one's.
  let pressed = false, pressN = 0;
  window.addEventListener("pointerdown", () => { pressed = true; pressN++; }, true);
  for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, () => { pressed = false; }, true);
  function drawnTakes(e, w, file) {
    if (D.readOnly) return;
    const b = S.data?.boards?.[file];
    if (e.shiftKey || !D.inside?.drawnAt || !b || b.locked || b.w * S.z < DRAWN_MIN_PX) return;
    const act = E.act, n = pressN;
    D.inside.drawnAt(file, w).then(async (run) => {
      if (!run || n !== pressN || act?.moved || (E.act && E.act !== act)) return;
      // The stage keeps the pointer, so its release still comes back here even off the window.
      if (act && E.act === act) { E.act = null; act.cancel?.(); }
      setSel([]);
      if (!(await D.inside.take(file, run)) || n !== pressN) return;
      if (pressed && !D.readOnly && !E.act) D.inside.down(e, file, w);
    });
  }

  function labelDown(e, file) {
    // The middle and the right button pan from a board's name as they do from the canvas.
    if ((e.button === 1 || rightPress(e)) && !E.act) {
      if (E.editing) finishEdit();
      closePop();
      startPan(e, { board: file });
      return;
    }
    if (e.button !== 0 || E.tool !== "select" && E.tool !== "hand") return;
    if (E.editing) finishEdit();
    const k = "b:" + file;
    if (e.pointerType === "touch") {   // a finger on a board's name pans too, held a moment it lifts the board; a tap selects it
      closePop();
      D.inside?.exit();
      const keys = pick(k, e);
      touchLift(e, k, keys, () => setSel(keys));
      return;
    }
    D.inside?.exit();
    closePop();
    if (E.space || E.tool === "hand") { startPan(e); return; }
    const keys = pick(k, e);
    if (e.shiftKey) { if (E.sel.has(k)) for (const x of keys) E.sel.delete(x); else for (const x of keys) E.sel.add(x); renderOverlay(); return; }
    const was = keys.every((x) => E.sel.has(x));
    if (!was) setSel(keys);
    if (!D.readOnly) startMove(e, D.toWorld(e.clientX, e.clientY), k, was, keys);
  }

  function moveOps(keys, dx, dy, c = S.data) {
    const ops = [];
    // Locked things selected too stay put; an arrow moved with them keeps hold of them (its end there stays).
    const held = new Set([...E.sel].filter((k) => !keys.includes(k) && isLocked(k)));
    for (const k of keys) {
      if (keyType(k) === "board") {
        const b = S.data.boards[keyName(k)] && c.boards[keyName(k)];      // (gone meanwhile: nothing to move)
        if (b) ops.push({ op: "board.update", file: keyName(k), set: { x: round(b.x + dx), y: round(b.y + dy) } });
      } else {
        const n = S.data.notes[keyName(k)] && c.notes[keyName(k)];
        if (!n) continue;
        const set = { x: round(n.x + dx), y: round(n.y + dy) };
        if (typeof n.x2 === "number") set.x2 = round(n.x2 + dx);
        if (typeof n.y2 === "number") set.y2 = round(n.y2 + dy);
        // An arrow moved on its own keeps hold of what its ends still touch (a nudge doesn't let go).
        if (isLine(n)) for (const [end, px, py] of [["from", set.x, set.y], ["to", set.x2 ?? set.x, set.y2 ?? set.y]]) {
          if (!n[end] || keys.includes(n[end])) continue;
          if (held.has(n[end])) {
            set[end] = n[end];
            if (end === "from") { set.x = n.x; set.y = n.y; } else if (typeof n.x2 === "number") { set.x2 = n.x2; set.y2 = n.y2; }
            continue;
          }
          // As close as an end's handle may sit (just outside its edge, see startResize).
          const b = boundsOf(n[end]), g = 4 + 6 / S.z;
          if (b && px >= b.x - g && px <= b.x + b.w + g && py >= b.y - g && py <= b.y + b.h + g) set[end] = n[end];
        }
        ops.push({ op: "note.update", id: keyName(k), set });
      }
    }
    return ops;
  }

  // A screen's own note: a sticky right under the board (within 64 px), no wider than it, as each screen of a journey
  // is captioned. It comes along when the board is moved; one that is locked, grouped or picked itself moves as it is.
  function captionsOf(keys) {
    const c = cur(), have = new Set(keys);
    const boards = keys.filter((k) => keyType(k) === "board").map((k) => itemOf(k)).filter(Boolean);
    if (!boards.length) return [];
    return noteIdsOnPage().filter((id) => {
      const n = c.notes[id];
      if (have.has(`n:${id}`) || n.locked || n.group || kindOf(n) !== "sticky" || ![n.x, n.y].every(Number.isFinite)) return false;
      const w = Number(n.w) || 240;
      return boards.some((b) => n.y >= b.y + b.h - 4 && n.y <= b.y + b.h + 64 && n.x >= b.x - 8 && n.x + w <= b.x + b.w + 8);
    }).map((id) => `n:${id}`);
  }

  function startMove(e, w, clickKey, wasSelected, clickKeys = [clickKey]) {
    const keys = [...E.sel].filter((k) => !isLocked(k));
    keys.push(...captionsOf(keys));
    // From where they were when taken, so another person's move of the same thing meanwhile isn't added to this one.
    const from = S.data;
    let moved = false, warned = false, ops = [], at = { dx: 0, dy: 0 }, by = at;
    // Option held when it is let go: a copy lands there and the originals stay (as in other design tools).
    let clipP = null;
    begin(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        let dx = p.x - w.x, dy = p.y - w.y;
        if (!moved && Math.hypot(dx, dy) * S.z < 3) return;
        if (!keys.length) { if (!warned) toast("Locked: unlock it to move it"); warned = true; return; }
        moved = true;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        at = { dx: round(dx), dy: round(dy) };
        by = { dx, dy };
        // The boards' pages are read as soon as Option shows, so the copy is ready on release.
        if (ev.altKey && !clipP && !D.readOnly) clipP = clipOf(keys);
        ops = moveOps(keys, dx, dy, from);
        D.preview(ops);
      },
      up(ev) {
        if (moved && ops.length && ev.altKey && !D.readOnly) {
          D.preview(null);
          const off = at;
          (clipP || clipOf(keys)).then((clip) => paste(clip, off)).catch((er) => toast(er.message, { error: true }));
          return;
        }
        // (From what is there now: an agent may have moved or deleted one of them since the pointer last did.)
        if (moved && ops.length) {
          ops = moveOps(keys, by.dx, by.dy, from);
          if (ops.length && D.commit(ops, { label: "Move" }) && keys.some((k) => keyType(k) === "board")) nameMoved();
          else if (!ops.length) D.preview(null);
        }
        else if (wasSelected && !ev.shiftKey && E.sel.size > clickKeys.length && !E.menued) setSel(clickKeys);
        // A finger's tap on the one selected sticky or text types in it (a phone has no double-click), in the tap
        // itself so the phone raises its keyboard.
        else if (!moved && wasSelected && ev.pointerType === "touch" && E.sel.size === 1 && keyType(clickKey) === "note" && !D.readOnly) {
          const id = keyName(clickKey), n = S.data.notes[id], kind = n && kindOf(n);
          if ((kind === "sticky" || kind === "title1") && !isLocked(clickKey)) startEdit({ id, note: n });
        }
      },
      cancel() { D.preview(null); },
      get moved() { return moved; },
    });
  }

  // inside: the board the box was started in, which it selects only when it covers all of it.
  function startMarquee(e, w, { inside = null } = {}) {
    const before = new Set(E.sel), base = e.shiftKey ? new Set(E.sel) : new Set();
    const sx = e.clientX, sy = e.clientY;
    const r0 = stage.getBoundingClientRect();
    let box = null, moved = false, last = null;
    begin(e, {
      move(ev) {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        moved = true;
        if (!box) { box = document.createElement("div"); box.className = "marquee"; overlay.append(box); }
        const x = Math.min(sx, ev.clientX) - r0.left, y = Math.min(sy, ev.clientY) - r0.top;
        Object.assign(box.style, { left: x + "px", top: y + "px", width: Math.abs(ev.clientX - sx) + "px", height: Math.abs(ev.clientY - sy) + "px" });
        const p = D.toWorld(ev.clientX, ev.clientY);
        const r = { x: Math.min(w.x, p.x), y: Math.min(w.y, p.y), w: Math.abs(p.x - w.x), h: Math.abs(p.y - w.y) };
        last = r;
        E.sel = new Set(base);
        const hits = [];
        for (const k of allKeysOnPage()) { const b = boundsOf(k); if (b && intersects(b, r) && (k !== inside || (r.x <= b.x && r.y <= b.y && r.x + r.w >= b.x + b.w && r.y + r.h >= b.y + b.h))) hits.push(k); }
        for (const k of withGroups(hits)) E.sel.add(k);
        renderOverlay(false);
      },
      up(ev) {
        box?.remove();
        if (!moved && !base.size) setSel([]);
        // Started inside a board and caught nothing on the canvas: the board's layers wholly inside the box are picked
        // (inspect.js pickIn), as in Claude's designs. A box over only blank picks nothing: the first time, one line
        // says what moves the board (name-hint.js), since somebody who meant to move it saw nothing happen.
        else if (moved && inside && last && !base.size && !E.sel.size) {
          const b = boundsOf(inside), file = inside.slice(2), x = ev?.clientX ?? sx, y = ev?.clientY ?? sy;
          if (!b || S.data.boards[file]?.locked) return;
          // (said when the box picked nothing, or the board hasn't answered by then: a board still loading can take long)
          let said = false;
          const none = () => { if (!said) { said = true; nameHint(x, y, "Drag its name to move this artboard"); } };
          if (!D.inside?.pickIn) { none(); return; }
          const slow = setTimeout(none, 800);
          D.inside.pickIn(file, { x: last.x - b.x, y: last.y - b.y, w: last.w, h: last.h }).then((n) => { if (n) said = true; clearTimeout(slow); if (!n) none(); }, none);
        }
      },
      cancel() { box?.remove(); E.sel = before; },      // called off: what was selected before it
    });
  }

  // ---------- resize: sticky and text by their sides, shapes and boards by their corners, lines by their ends

  function startResize(e, k, which) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const it = clone(itemOf(k, S.data));
    const kind = keyType(k) === "board" ? "board" : kindOf(it);
    const box = boundsOf(k);
    const min = kind === "board" ? 40 : 8;
    let ops = [], moved = false;
    begin(e, {
      move(ev) {
        moved = true;
        const p = D.toWorld(ev.clientX, ev.clientY);
        let set;
        if (which === "p1" || which === "p2") {
          const ox = which === "p1" ? it.x2 : it.x, oy = which === "p1" ? it.y2 : it.y;
          let [x, y] = [p.x, p.y];
          if (ev.shiftKey) [x, y] = snap45(ox, oy, x, y);
          set = which === "p1" ? { x: round(x), y: round(y) } : { x2: round(x), y2: round(y) };
          // The end holds on to what it is dropped on, or lets go.
          // The handle sits just outside what the end is stuck to, so a small adjust keeps hold of it.
          const endKey = which === "p1" ? "from" : "to", was = it[endKey];
          let key = stickAt(x, y, keyName(k));
          if (!key && was) {
            const b = boundsOf(was), g = 4 + 6 / S.z;
            if (b && x >= b.x - g && x <= b.x + b.w + g && y >= b.y - g && y <= b.y + b.h + g) key = was;
          }
          set[endKey] = key;
          showStick(key);
        } else if (which === "l" || which === "r") {
          const right = box.x + box.w;
          let x = box.x, wd;
          if (which === "r") wd = Math.max(40, p.x - box.x);
          else { x = Math.min(right - 40, p.x); wd = right - x; }
          set = { x: round(x), w: round(wd) };
          if (kind === "title1") set.maxW = round(wd);
        } else {
          const fx = which.includes("w") ? box.x + box.w : box.x, fy = which.includes("n") ? box.y + box.h : box.y;
          let wd = Math.max(min, Math.abs(p.x - fx)), ht = Math.max(min, Math.abs(p.y - fy));
          if (ev.shiftKey !== (kind === "image")) { const ratio = box.w / box.h || 1; if (wd / ht > ratio) ht = wd / ratio; else wd = ht * ratio; }
          const x = which.includes("w") ? fx - wd : fx, y = which.includes("n") ? fy - ht : fy;
          set = { x: round(x), y: round(y), w: round(wd), h: round(ht) };
        }
        ops = [kind === "board" ? { op: "board.update", file: keyName(k), set } : { op: "note.update", id: keyName(k), set }];
        D.preview(ops);
      },
      up() {
        showStick(null);
        if (!moved) return;
        if (itemOf(k, S.data)) D.commit(ops, { label: "Resize" }); else { D.preview(null); toast("It was deleted meanwhile"); }
      },
      cancel() { showStick(null); D.preview(null); },
    });
  }

  // ---------- arrows that stick (connectors.js): what an arrow's end dropped at x, y holds on to

  // A note (not another line or arrow) or a board at a canvas point, as "n:<id>" or "b:<file>"; null on empty canvas.
  function stickAt(x, y, self = null) {
    const tol = 6 / S.z;
    const ids = noteIdsOnPage();
    for (let i = ids.length - 1; i >= 0; i--) {
      if (ids[i] === self || isLine(cur().notes[ids[i]])) continue;
      if (hitNote(ids[i], { x, y }, tol)) return "n:" + ids[i];
    }
    for (let i = S.boardsOnPage.length - 1; i >= 0; i--) {
      const { b, file } = S.boardsOnPage[i];
      if (x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol) return "b:" + file;
    }
    return null;
  }
  // The outline of what an end being drawn or dragged would hold on to.
  let stickMark = null;
  function showStick(key) {
    stickMark?.remove();
    stickMark = null;
    const box = key && boundsOf(key);
    if (!box) return;
    const p = D.toScreen(box.x, box.y);
    stickMark = document.createElement("div");
    stickMark.className = "stick-box";
    Object.assign(stickMark.style, { left: p.x + "px", top: p.y + "px", width: box.w * S.z + "px", height: box.h * S.z + "px" });
    overlay.append(stickMark);
  }

  function snap45(ox, oy, x, y) {
    const ang = Math.atan2(y - oy, x - ox), len = Math.hypot(x - ox, y - oy);
    const a = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    return [ox + Math.cos(a) * len, oy + Math.sin(a) * len];
  }

  // ---------- making things

  const newNoteId = () => "n" + randomId(10);
  function newBoardFile(prefix) {
    let f;
    do f = `${prefix}-${randomId(4)}.dc.html`; while (S.data.boards[f]);
    return f;
  }
  function nextArtboardTitle() {
    let n = 0;
    for (const b of Object.values(S.data.boards)) { const m = /^Artboard (\d+)$/.exec(b.title || ""); if (m) n = Math.max(n, Number(m[1])); }
    return `Artboard ${n + 1}`;
  }

  // An empty design's first artboard, picked from its empty card (design.js): a heading on white, in view, and the
  // heading open for typing at once, its word selected so the first key replaces it.
  async function firstBoard(size, e) {
    if (D.readOnly || !size) return;
    const keys = touchOnly();
    const file = newBoardFile("Artboard");
    const fs = Math.round(Math.min(64, Math.max(28, size.w / 22))), pad = Math.round(Math.min(96, Math.max(24, size.w / 16)));
    const html = BLANK_BOARD.replace("</helmet>", `</helmet><h1 style="margin:0;padding:${pad}px ${pad}px 0;font-size:${fs}px;line-height:1.15;font-weight:700">Heading</h1>`);
    const entry = { page: S.pageId, x: 0, y: 0, w: size.w, h: size.h, title: size.title, handmade: true };
    if (!D.commit([{ op: "board.add", file, entry, html }], { label: "New artboard" })) return;
    if (keys) touchKeyboard.raise(e.clientX, e.clientY);
    D.zoomToBox({ x: 0, y: 0, w: size.w, h: size.h }, 80, 1);
    await D.inside?.enter(file, { x: pad + 4, y: pad + fs / 2 });
    if (D.inside?.active && D.inside.state.file === file && !D.inside.state.editing) { D.inside.editText(); if (keys) wordsInSight(); } else touchKeyboard.drop();
  }

  // A click with the artboard tool: the size the newest artboard made by hand has now (drawn, or picked in Properties),
  // a phone's when there is none.
  function lastSize() {
    const c = cur(), file = c.order.filter((f) => c.boards[f]?.handmade).pop(), b = c.boards[file];
    return b ? { w: b.w, h: b.h } : { w: 390, h: 844 };
  }
  function placed() { if (!E.held) setTool("select"); }

  function startPlace(e, w) {
    const tool = E.tool;
    begin(e, {
      move() {},
      up() {
        const note = tool === "text"
          ? { kind: "title1", size: 28, w: 240, bold: false, text: "", x: round(w.x), y: round(w.y - 28 * 0.6), page: S.pageId }
          : { text: "", w: 240, size: 16, x: round(w.x - 16), y: round(w.y - 16), page: S.pageId };
        placed();
        setSel([]);
        // On a board: words of the board, typed in where they were placed (inspect-more.js).
        const file = tool === "text" ? boardAt(w) : null;
        if (file) {
          const keys = lastPointer === "touch";
          if (keys) touchKeyboard.raise(e.clientX, e.clientY);
          D.inside.addDrawn(file, "text", { x: round(w.x), y: round(w.y - 28 * 0.6) }).then((ok) => { if (!ok) touchKeyboard.drop(); else if (keys) wordsInSight(); });
          return;
        }
        startEdit({ note, isNew: true });
      },
    });
  }

  function startDraw(e, w) {
    const kind = E.tool === "artboard" ? "artboard" : E.tool;
    let draft = null, g = null, moved = false, on = null;
    const geom = (p, shift) => {
      if (kind === "line" || kind === "arrow") {
        let [x2, y2] = [p.x, p.y];
        if (shift) [x2, y2] = snap45(w.x, w.y, x2, y2);
        return { x: round(w.x), y: round(w.y), x2: round(x2), y2: round(y2) };
      }
      let wd = Math.abs(p.x - w.x), ht = Math.abs(p.y - w.y);
      if (shift) wd = ht = Math.max(wd, ht);
      return { x: round(p.x < w.x ? w.x - wd : w.x), y: round(p.y < w.y ? w.y - ht : w.y), w: round(wd), h: round(ht) };
    };
    const noteOf = (gg) => (kind === "line" || kind === "arrow")
      ? { kind, ...gg, css: { "stroke-width": "2" }, page: S.pageId }
      : { kind, ...gg, page: S.pageId };
    begin(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        if (!moved && Math.hypot(p.x - w.x, p.y - w.y) * S.z < 3) return;
        moved = true;
        g = geom(p, ev.shiftKey);
        if (kind === "line" || kind === "arrow") showStick(stickAt(g.x2, g.y2));
        draft?.remove();
        if (kind === "artboard") {
          draft = document.createElement("div");
          draft.className = "board-draft";
          Object.assign(draft.style, { left: g.x + "px", top: g.y + "px", width: g.w + "px", height: g.h + "px" });
        } else draft = drawNote(null, noteOf(g.w === 0 && g.h === 0 ? { ...g, w: 1, h: 1 } : g));
        if (draft) { draft.classList.add("draft"); world.append(draft); }
      },
      up() {
        draft?.remove();
        showStick(null);
        const tiny = !g || ((kind === "line" || kind === "arrow") ? Math.hypot(g.x2 - g.x, g.y2 - g.y) * S.z < 4 : g.w * S.z < 4 || g.h * S.z < 4);
        if (tiny) {
          // A click: a thing of a standard size, from where it was clicked.
          // An artboard on another one (a phone shows little else): as large as that one, in the free space beside it.
          on = kind === "artboard" && S.boardsOnPage.map((x) => x.b).filter((b) => w.x > b.x && w.x < b.x + b.w && w.y > b.y && w.y < b.y + b.h).pop();
          if (on) { g = { x: on.x, y: on.y, w: on.w, h: on.h }; const { dx, dy } = roomOn(S.pageId, g); g.x += dx; g.y += dy; }
          else if (kind === "artboard") g = { x: round(w.x), y: round(w.y), ...lastSize() };
          else if (kind === "line" || kind === "arrow") g = { x: round(w.x), y: round(w.y), x2: round(w.x + 160), y2: round(w.y) };
          else g = { x: round(w.x), y: round(w.y), w: 120, h: 120 };
        }
        if (kind === "artboard") {
          const file = newBoardFile("Artboard");
          const entry = { page: S.pageId, x: g.x, y: g.y, w: g.w, h: g.h, title: nextArtboardTitle(), handmade: true };
          if (D.commit([{ op: "board.add", file, entry, html: BLANK_BOARD }], { label: "New artboard" })) { D.inside?.exit(); setSel(["b:" + file]); if (on) bringIntoView(g); }
        } else if ((kind === "rect" || kind === "oval") && boardAt(w)) {
          // Drawn on a board: an element of that board, not a note over it (inspect-more.js).
          setSel([]);
          D.inside.addDrawn(boardAt(w), kind, g);
        } else {
          const id = newNoteId();
          const note = noteOf(g);
          // An arrow or a line drawn from or to a note or a board sticks to it.
          if (kind === "line" || kind === "arrow") {
            const from = stickAt(g.x, g.y), to = stickAt(g.x2, g.y2);
            if (from) note.from = from;
            if (to) note.to = to;
          }
          if (D.commit([{ op: "note.add", id, note }], { label: `New ${SHAPES[kind].label.toLowerCase()}` })) { D.inside?.exit(); setSel(["n:" + id]); }
        }
        placed();
      },
      cancel() { draft?.remove(); showStick(null); },
    });
  }

  function startPen(e, w) {
    const pts = [[w.x, w.y]];
    const svg = drawNote(null, { kind: "pen", x: 0, y: 0, d: `M${w.x} ${w.y}` });
    svg.classList.add("draft");
    world.append(svg);
    const path = svg.querySelector("path");
    begin(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        const last = pts[pts.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) * S.z < 2) return;
        pts.push([p.x, p.y]);
        path.setAttribute("d", "M" + pts.map((q) => `${q[0]} ${q[1]}`).join(" L"));
      },
      up() {
        svg.remove();
        if (pts.length < 2) return;
        const smooth = chaikin(simplify(pts, 0.8 / S.z));
        const xs = smooth.map((q) => q[0]), ys = smooth.map((q) => q[1]);
        const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys));
        const r1 = (v) => Math.round(v * 10) / 10;
        const d = "M" + smooth.map((q) => `${r1(q[0] - x)} ${r1(q[1] - y)}`).join(" L");
        const note = { kind: "pen", d, x, y, w: Math.ceil(Math.max(...xs) - x), h: Math.ceil(Math.max(...ys) - y), css: { "stroke-width": String(PEN_WIDTH) }, page: S.pageId };
        const id = newNoteId();
        if (D.commit([{ op: "note.add", id, note }], { label: "Pen stroke" }) && !E.held) setSel(["n:" + id]);
        placed();
      },
      cancel() { svg.remove(); },
    });
  }

  // Fewer points (Ramer-Douglas-Peucker), then corners rounded once (Chaikin): a light smoothing.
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

  // ---------- text typed in place

  // A double tap on an artboard's words types in them. A phone raises its keyboard only in a tap, and whether there are
  // words only the artboard's frame knows: it is asked at the first tap, so the second can raise it (pinch.js).
  let words = null;
  const near = (e) => words && Math.hypot(e.clientX - words.x, e.clientY - words.y) < 30 && e.timeStamp - words.t < 900;
  stage.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch" || D.readOnly || E.tool !== "select" || !D.inside || D.inside.state.editing || near(e)) return;
    const w = D.toWorld(e.clientX, e.clientY), file = hitTest(w)?.content, at = words = file ? { x: e.clientX, y: e.clientY, t: e.timeStamp, yes: false } : null;
    if (at) D.inside.typesAt(file, w).then((yes) => { at.yes = yes; }, () => {});
  }, true);
  // What is being typed in an artboard stays above the keyboard, as a note's words do.
  const wordsInSight = () => keepInSight({ getBoundingClientRect() {
    const r = D.inside.screenRect() || { x: 0, y: 0, w: 0, h: 0 }, b = stage.getBoundingClientRect(), top = b.top + r.y;
    return { top, bottom: top + r.h, height: r.h };
  } }, () => D.inside.state.editing);
  const insideReady = () => D.inside.typeByTap(stage, () => E.tool === "select" && !D.playing(), wordsInSight);

  stage.addEventListener("dblclick", (e) => {
    // On a board's name: rename it. (The press on a name holds the pointer for a move, so the double-click comes here,
    // not to the name.)
    const under = document.elementFromPoint?.(e.clientX, e.clientY), name = under?.closest?.(".board-label");
    if (name && !e.target.closest(".board-label")) { if (!under.closest("button, input") && E.tool === "select") rename(name.dataset.file); return; }
    if (e.target.closest("#float-bar, .handle, .board-label, .note-edit")) return;
    if (E.tool !== "select") return;
    const w = D.toWorld(e.clientX, e.clientY);
    const hit = hitTest(w);
    if (hit?.key && keyType(hit.key) === "note") {
      const id = keyName(hit.key), n = S.data.notes[id];
      const kind = kindOf(n);
      if (E.editing?.id === id) return;      // a double-tap's first tap opened it already
      if ((kind === "sticky" || kind === "title1" || isBox(n)) && !D.readOnly) startEdit({ id, note: n });
      return;
    }
    // Double-click inside a board selects the element under the pointer (inspect.js); on its edge it opens it.
    // On words, they open for typing with the word there picked (keys typed meanwhile go in); elsewhere it selects.
    if (hit?.content && D.inside) {
      setSel([]);
      const file = hit.content, since = performance.timeOrigin + e.timeStamp;
      if (D.readOnly) { D.inside.enter(file, w); return; }
      const keys = lastPointer === "touch" && words?.yes && near(e);
      if (keys) touchKeyboard.raise(e.clientX, e.clientY);
      D.inside.editAt(file, w, since).then((ok) => {
        if (ok) { if (keys) wordsInSight(); return; }
        touchKeyboard.drop();
        if (!D.inside.state?.editing) D.inside.enter(file, w);
      }).catch(() => touchKeyboard.drop());
      return;
    }
    const file = hit?.content || (hit?.key && keyName(hit.key));
    if (file) D.openFocus(file);
  });

  // A phone keyboard coming up over the note being typed, or an artboard's name: the design moves up once so it shows
  // above the keyboard. open(): it is still being typed in.
  function keepInSight(ta, open = () => E.editing?.ta === ta) {
    const vv = window.visualViewport;
    if (!vv) return;
    const here = () => JSON.stringify([S.z, S.tx, S.ty, S.pageId]);
    let moved = 0, left = null;
    const check = () => {
      if (!open()) {
        vv.removeEventListener("resize", check);
        // The keyboard goes: the design goes back to where it was, unless the person moved it since.
        if (moved && here() === left) D.setView(S.z, S.tx, S.ty + moved, true);
        return;
      }
      if (moved || !keyboardUp()) return;
      const top = stage.getBoundingClientRect().top;
      const shown = shownBottom() - top;
      const r = ta.getBoundingClientRect();
      if (r.top - top >= 8 && r.bottom - top <= shown - 8) return;
      // Moved up by what puts the note's top a third down the part above the keyboard.
      const want = Math.max(16, Math.min(shown / 3, shown - r.height - 16));
      moved = r.top - top - want;
      D.setView(S.z, S.tx, S.ty - moved, true);
      left = here();
    };
    vv.addEventListener("resize", check);
    setTimeout(check, 600);
  }

  function startEdit({ id = null, note, isNew = false }) {
    finishEdit();
    const kind = kindOf(note);
    const ta = document.createElement("textarea");
    const label = isBox(note);       // the words in the middle of a shape
    ta.className = "note-edit " + (kind === "sticky" ? "is-sticky" : label ? "is-label" : "is-text");
    ta.setAttribute("aria-label", kind === "sticky" ? "Sticky note text" : label ? "Label" : "Text");
    ta.rows = 1;
    Object.assign(ta.style, label ? boxStyle(note) : {}, textStyle(note), { left: note.x + "px", top: note.y + "px" });
    if (label) Object.assign(ta.style, { width: note.w + "px", height: note.h + "px" });
    if (kind === "sticky") ta.style.width = (note.w ?? 240) + "px";
    else if (note.maxW) ta.style.maxWidth = note.maxW + "px";
    ta.value = note.text || "";
    world.append(ta);
    const middle = () => {
      if (!label) return;
      ta.style.height = ta.style.paddingTop = "0px";
      const lines = ta.scrollHeight - LABEL_PAD || 0;      // (its own padding below counts)
      ta.style.height = note.h + "px";
      ta.style.paddingTop = Math.max(LABEL_PAD, ((ta.clientHeight || note.h) - lines) / 2) + "px";
    };
    middle();
    if (id) D.hideNote(id);
    E.editing = { id, note, isNew, ta, kind };
    if (id) E.sel = new Set(["n:" + id]);
    renderOverlay();
    ta.focus({ preventScroll: true });
    // From a finger: the phone's own mouse press after the tap would take the focus back to the design.
    if (lastPointer === "touch") { keepTouchFocus(ta); keepInSight(ta); }
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); finishEdit(); return; }
      if (e.key !== "Enter") return;
      if (mod(e)) { e.preventDefault(); finishEdit(); return; }
      if (kind !== "sticky") {
        if (!e.shiftKey) { e.preventDefault(); finishEdit(); }
        return;
      }
      // A sticky: Enter on a bulleted line starts the next bullet; on an empty bullet it ends the list.
      const pos = ta.selectionStart, start = ta.value.lastIndexOf("\n", pos - 1) + 1;
      const line = ta.value.slice(start, pos);
      if (/^\s*•\s*$/.test(line) && ta.selectionEnd === pos) {
        e.preventDefault();
        ta.setRangeText("", start, pos, "end");
      } else if (/^\s*•\s/.test(line)) {
        e.preventDefault();
        ta.setRangeText("\n• ", pos, ta.selectionEnd, "end");
      }
    });
    ta.addEventListener("input", () => {
      middle();
      // "- " or "* " at the start of a line in a sticky becomes a bullet.
      if (kind !== "sticky") return;
      const pos = ta.selectionStart, start = ta.value.lastIndexOf("\n", pos - 1) + 1;
      if (/^[-*] $/.test(ta.value.slice(start, pos))) ta.setRangeText("• ", start, pos, "end");
    });
    ta.addEventListener("blur", () => { if (E.editing?.ta === ta) finishEdit(); });
    ta.addEventListener("pointerdown", (e) => e.stopPropagation());
    ta.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  }

  function finishEdit(save = true) {
    const ed = E.editing;
    if (!ed) return;
    E.editing = null;
    const text = ed.ta.value.replace(/\s+$/, "");
    ed.ta.remove();
    if (ed.id) D.hideNote(null);
    if (save) {
      if (ed.isNew) {
        if (text.trim()) {
          const id = newNoteId();
          if (D.commit([{ op: "note.add", id, note: { ...ed.note, text } }], { label: ed.kind === "sticky" ? "New sticky" : "New text" })) E.sel = new Set(["n:" + id]);
        }
      } else {
        const was = ed.note.text || "", now = S.data.notes[ed.id];
        // Nothing typed: whatever it says by now (an agent may have written in it) stays.
        if (text === was.replace(/\s+$/, "")) { /* as it is */ }
        else if (!now) {
          // Deleted meanwhile, by an agent or another tab: the words typed go in a note of their own.
          if (text.trim()) {
            const id = newNoteId(), page = cur().pages.some((p) => p.id === ed.note.page) ? ed.note.page : S.pageId;
            const { locked, group, ...note } = ed.note;
            if (D.commit([{ op: "note.add", id, note: { ...note, page, text } }], { label: "Edit text" })) {
              E.sel = new Set(["n:" + id]);
              toast("It was deleted while you typed, so your words are in a new one");
            }
          }
        } else if (!text.trim() && (isBox(now) || isBox(ed.note))) {
          // A shape without words is a shape. One an agent turned into a sticky or a text while its words were emptied
          // stays too, without words: emptying wasn't deleting when it was done.
          D.commit([{ op: "note.update", id: ed.id, set: { text: isBox(now) ? null : "" } }], { label: "Edit text" });
        } else if (!text.trim()) {
          if (now.locked) toast("Locked: unlock it to delete it");
          else if ((now.text || "") !== was || (now.kind || "sticky") !== (ed.note.kind || "sticky")) toast("It was changed while you typed, so it stays");
          else D.commit([{ op: "note.remove", id: ed.id }], { label: "Delete" });
        } else if (text !== now.text) {
          const theirs = (now.text || "") !== was;
          if (D.commit([{ op: "note.update", id: ed.id, set: { text } }], { label: "Edit text" }) && theirs) toast(`It was changed while you typed. ${K("⌘Z")} brings the other words back.`, { ms: 6000 });
        }
      }
    }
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

  // On a read-only canvas the bar only holds the comment button.
  function buildBar(keys) {
    if (E.act) { hideBar(); return; }
    if (D.readOnly) {
      if (keys.length !== 1 || keyType(keys[0]) !== "note") { hideBar(); return; }
      const sig = JSON.stringify(["ro", keys]);
      if (sig === E.barKey && E.floatBar) { placeBar(); return; }
      hideBar();
      showBar([`<button type="button" class="icon-btn" data-b="comment" aria-label="Comment" data-tip="Comment">${icon("comment", 16)}</button>`], sig);
      return;
    }
    const items = keys.map((k) => itemOf(k));
    const sig = JSON.stringify([keys, items]);
    if (sig === E.barKey && E.floatBar) { placeBar(); return; }
    const popOpen = E.pop && E.floatBar?.contains(E.pop.anchor) ? E.pop.anchor.dataset.b : null;
    hideBar();
    const parts = [];
    const lock = keys.every(isLocked);
    const lockBtn = `<button type="button" class="icon-btn" data-b="lock" aria-pressed="${lock}" aria-label="${lock ? "Unlock" : "Lock"}" data-tip="${lock ? "Unlock" : "Lock"}  ${K("⇧⌘L")}">${icon(lock ? "lock" : "unlock", 16)}</button>`;
    if (keys.length > 1) {
      const grouped = isOneGroup(keys);
      parts.push(
        `<button type="button" class="icon-btn" data-b="align" aria-haspopup="menu" aria-label="Align" data-tip="Align">${icon("alignObjLeft", 16)}</button>`,
        `<button type="button" class="icon-btn" data-b="${grouped ? "ungroup" : "group"}" aria-label="${grouped ? "Ungroup" : "Group"}" data-tip="${grouped ? `Ungroup  ${K("⇧⌘G")}` : `Group  ${K("⌘G")}`}">${icon(grouped ? "ungroup" : "group", 16)}</button>`,
        `<button type="button" class="icon-btn" data-b="duplicate" aria-label="Duplicate" data-tip="Duplicate  ${K("⌘D")}">${icon("copy", 16)}</button>`,
        '<span class="sep"></span>', lockBtn,
        `<button type="button" class="icon-btn" data-b="delete" aria-label="Delete" data-tip="Delete  ${K("⌫")}">${icon("trash", 16)}</button>`);
    } else {
      const k = keys[0], n = items[0];
      if (keyType(k) === "board") return;
      const kind = kindOf(n), worded = isBox(n) && !!n.text;
      if (kind === "sticky" || kind === "title1" || worded) {
        const title = kind === "title1", sizes = title ? TEXT_SIZES : STICKY_SIZES;
        const size = Number(n.size) || (title ? 75 : 20);
        const named = sizes.find((s) => s[1] === size);
        const bold = title ? n.bold !== false : !!n.bold;
        parts.push(
          `<button type="button" class="text-btn size-btn" data-b="size" aria-haspopup="menu" aria-label="Text size">${named ? `<span>${named[0]}</span>` : ""}<span class="num">${size}</span>${icon("down", 12)}</button>`,
          `<button type="button" class="icon-btn" data-b="bold" aria-pressed="${bold}" aria-label="Bold" data-tip="Bold">${icon("bold", 16)}</button>`,
          `<button type="button" class="icon-btn" data-b="italic" aria-pressed="${!!n.italic}" aria-label="Italic" data-tip="Italic">${icon("italic", 16)}</button>`,
          `<button type="button" class="icon-btn" data-b="ink" aria-haspopup="menu" aria-label="Text colour" data-tip="Text colour"><span class="ink-a" style="--ink:${esc((worded ? n.ink : n.color) || "currentColor")}">A</span></button>`,
        );
        if (kind === "sticky") parts.push(`<button type="button" class="icon-btn" data-b="fill" aria-haspopup="menu" aria-label="Colour" data-tip="Colour"><span class="swatch" style="background:${esc(stickyFill(n.fill))}"></span></button>`);
        parts.push('<span class="sep"></span>');
        if (!worded) parts.push(lockBtn, `<button type="button" class="icon-btn" data-b="comment" aria-label="Comment" data-tip="Comment">${icon("comment", 16)}</button>`);
      }
      if (kind === "sticky" || kind === "title1") { /* all there */ }
      else if (kind === "image") {
        parts.push(`<button type="button" class="text-btn" data-b="picture">${icon("image", 16)}<span>Replace picture</span></button>`,
          '<span class="sep"></span>', lockBtn, `<button type="button" class="icon-btn" data-b="comment" aria-label="Comment" data-tip="Comment">${icon("comment", 16)}</button>`);
      } else if (kind === "rect" || kind === "oval") {
        const fill = n.fill ?? n.color;
        parts.push(
          `<button type="button" class="icon-btn" data-b="shapefill" aria-haspopup="menu" aria-label="Fill" data-tip="Fill"><span class="swatch${fill === "transparent" ? " none" : ""}" style="background:${esc(FILL[fill] || fill || "var(--shape-fill)")}"></span></button>`,
          `<button type="button" class="icon-btn" data-b="border" aria-haspopup="menu" aria-label="Border" data-tip="Border">${icon("border", 16)}</button>`,
          '<span class="sep"></span>', lockBtn, `<button type="button" class="icon-btn" data-b="comment" aria-label="Comment" data-tip="Comment">${icon("comment", 16)}</button>`,
        );
      } else {
        const color = (n.css || {}).stroke || n.color || "";
        parts.push(
          `<button type="button" class="icon-btn" data-b="stroke" aria-haspopup="menu" aria-label="Colour" data-tip="Colour"><span class="swatch" style="background:${esc(color || (kind === "pen" ? PEN_STROKE : "var(--canvas-arrow)"))}"></span></button>`,
          `<button type="button" class="icon-btn" data-b="weight" aria-haspopup="menu" aria-label="Stroke weight" data-tip="Stroke weight">${icon("weight", 16)}</button>`,
          '<span class="sep"></span>', lockBtn, `<button type="button" class="icon-btn" data-b="comment" aria-label="Comment" data-tip="Comment">${icon("comment", 16)}</button>`,
        );
      }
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
    const u = union([...E.sel]);
    if (!u) return;
    const a = D.toScreen(u.x, u.y), b = D.toScreen(u.x + u.w, u.y + u.h);
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = (a.x + b.x) / 2 - w / 2, y = a.y - h - 12;
    if (y < 8) y = b.y + 12;
    x = barLeft(x, w, stage);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (E.pop) placePop();
  }

  // Set the same fields on every selected note.
  function setNotes(set, label = "Style") {
    const ops = [...E.sel].filter((k) => keyType(k) === "note").map((k) => ({ op: "note.update", id: keyName(k), set }));
    if (ops.length) D.commit(ops, { label });
  }

  function cssSet(patch) {
    const k = [...E.sel][0], n = S.data.notes[keyName(k)];
    const css = { ...(n.css || {}) };
    for (const [a, v] of Object.entries(patch)) { if (v == null || v === "") delete css[a]; else css[a] = v; }
    setNotes({ css: Object.keys(css).length ? css : null });
  }

  // The chat starts with what is picked: elements in an artboard and where they are, else the artboards and notes.
  function askAgent() {
    if (D.inside?.active && S.data.boards[D.inside.state.file] && D.inside.askAgent()) return;
    D.hooks.ask?.([...E.sel]);
  }

  function barAction(what, anchor) {
    const k = [...E.sel][0];
    const n = itemOf(k);
    const kind = kindOf(n);
    switch (what) {
      case "lock": toggleLock(); break;
      case "picture": D.pictures?.replaceNote(keyName(k)); break;
      case "comment": D.hooks.comment?.(k); break;
      case "ask": askAgent(); break;
      case "delete": del(); break;
      case "group": group(); break;
      case "ungroup": ungroup(); break;
      case "duplicate": duplicate(); break;
      case "align": {
        const n2 = [...E.sel].filter((x) => !isLocked(x)).length;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [which, ic, name, key] of ALIGNS) el.append(popItem(`${icon(ic, 16)}<span>${name}</span><span class="num">${K(key)}</span>`, false, () => alignSel(which)));
          const sep = document.createElement("hr");
          el.append(sep);
          for (const [axis, name, key] of DISTRIBUTES) {
            const it = popItem(`${icon(axis === "x" ? "row" : "column", 16)}<span>${name}</span><span class="num">${K(key)}</span>`, false, () => distributeSel(axis));
            if (n2 < 3) { it.disabled = true; it.title = "Select three or more to space them out"; }
            el.append(it);
          }
        });
        break;
      }
      case "bold": setNotes({ bold: kind === "title1" ? n.bold === false : n.bold ? null : true }); break;
      case "italic": setNotes({ italic: n.italic ? null : true }); break;
      case "size": {
        const sizes = kind === "title1" ? TEXT_SIZES : STICKY_SIZES;
        const size = Number(n.size) || (kind === "title1" ? 75 : 20);
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of sizes) el.append(popItem(`${name}<span class="num">${v}</span>`, v === size, () => setNotes({ size: v }, "Text size")));
          const row = document.createElement("label");
          row.className = "num-row";
          row.innerHTML = `<span>Size</span><input type="number" min="6" max="400" step="1" value="${size}" aria-label="Text size in pixels">`;
          const input = row.querySelector("input");
          input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { const v = Math.round(Number(input.value)); if (v >= 6 && v <= 400) { closePop(); setNotes({ size: v }, "Text size"); } }
            if (e.key === "Escape") closePop();
          });
          el.append(row);
        });
        break;
      }
      case "ink": if (isBox(n)) colourPop(anchor, n.ink, (v) => setNotes({ ink: v }, "Text colour")); else swatchPop(anchor, INKS, n.color || "", (v) => setNotes({ color: v || null }, "Text colour")); break;
      case "fill": {
        // the sticky colours, and any other as #rrggbb
        const set = (v) => setNotes({ fill: v === "yellow" || !v ? null : v }, "Colour");
        colourPop(anchor, stickyFill(n.fill), set, { soft: [FILL_NAMES.map((f) => [cap(f), f]), n.fill || "yellow", set] });
        break;
      }
      case "shapefill": {
        const set = (v) => setNotes({ fill: v, color: null }, "Fill"), fill = n.fill ?? n.color ?? null;
        colourPop(anchor, FILL[fill] || fill, (v) => set(v || "transparent"), { none: true, soft: [SHAPE_FILLS, fill, set] });
        break;
      }
      case "border": {
        const sw = parseFloat((n.css || {})["stroke-width"]) || 0;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of BORDERS) el.append(popItem(name, (sw === 0 && v === 0) || (v && Math.abs(sw - v) < 1.5), () => cssSet({ "stroke-width": v ? String(v) : null, ...(v ? {} : { stroke: null }) })));
          const colours = document.createElement("div");
          colours.className = "pop-colours";
          colorPicker(colours, (n.css || {}).stroke, (v) => isColour(v, () => { closePop(); cssSet({ stroke: v, "stroke-width": String(sw || 2) }); }));
          el.append(colours);
        });
        break;
      }
      case "stroke": swatchPop(anchor, STROKES, (n.css || {}).stroke || "", (v) => cssSet({ stroke: v || null })); break;
      case "weight": {
        const sw = strokeWidth(n, kind === "pen" ? PEN_WIDTH : 4);
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v] of WEIGHTS) el.append(popItem(`<span class="weight" style="height:${Math.max(1, v / 2)}px"></span>${name}`, Math.abs(sw - v) < 1.5, () => cssSet({ "stroke-width": String(v) })));
        });
        break;
      }
    }
  }

  // ---------- small pop-overs under the bar's buttons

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
    el.querySelector("button, input")?.focus({ preventScroll: true });
  }
  function placePop() {
    const { el, anchor } = E.pop;
    if (!anchor.isConnected) { closePop(); return; }
    placeUnder(el, anchor);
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
  const isColour = (v, then) => { if (v && globalThis.CSS?.supports && !CSS.supports("color", v)) toast("That isn't a colour. Try #1b2a4a.", { error: true }); else then(); };
  // The colours an element of an artboard has (inspect.js), any other by its hex, and over them the canvas's own soft ones.
  function colourPop(anchor, current, onSelect, { none = false, soft = null } = {}) {
    pop(anchor, (el) => {
      colorPicker(el, current, (v) => isColour(v, () => { closePop(); onSelect(v); }), { none });
      if (!soft) return;
      const [list, now, set] = soft, row = document.createElement("div");
      row.className = "sw-grid soft";
      for (const [name, v] of list.filter(([, c]) => c !== "transparent" && c !== "#ffffff")) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sw";
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", String(v === now));
        b.setAttribute("aria-label", name);
        b.title = name;
        b.style.background = v == null ? "var(--shape-fill)" : FILL[v] || v;
        b.addEventListener("click", () => { closePop(); set(v); });
        row.append(b);
      }
      el.insertBefore(row, el.firstChild);
    });
  }
  document.addEventListener("pointerdown", (e) => {
    if (E.pop && !E.pop.el.contains(e.target) && !E.pop.anchor.contains(e.target)) closePop();
  }, true);

  // ---------- the commands: lock, delete, order, pages, copy, paste, duplicate, rename

  function toggleLock() {
    if (D.readOnly) return;
    const keys = [...E.sel];
    if (!keys.length) return;
    const lock = keys.some((k) => !isLocked(k));
    const ops = keys.map((k) => keyType(k) === "board"
      ? { op: "board.update", file: keyName(k), set: { locked: lock ? true : null } }
      : { op: "note.update", id: keyName(k), set: { locked: lock ? true : null } });
    if (D.commit(ops, { label: lock ? "Lock" : "Unlock" })) toast(lock ? "Locked" : "Unlocked");
  }

  // What goes with deleted screens and notes: a screen's own note (captionsOf), and an arrow or line tied to any of them,
  // which would point at nothing. Locked ones stay.
  function goesWith(keys) {
    const c = cur(), caps = captionsOf(keys), all = new Set([...keys, ...caps]);
    const arrows = noteIdsOnPage().filter((id) => {
      const n = c.notes[id];
      return !all.has(`n:${id}`) && !n.locked && ["arrow", "line"].includes(kindOf(n)) && [n.from, n.to].some((e) => e && all.has(e));
    }).map((id) => `n:${id}`);
    return { caps, arrows };
  }

  async function del(keys = [...E.sel], label = "Delete") {
    if (D.readOnly) return;
    let gone = keys.filter((k) => !isLocked(k));
    if (!gone.length) { if (keys.length) toast("Locked: unlock it to delete it"); return; }
    const named = gone.length;
    // (Cut takes only what it copied.)
    const along = label === "Delete" ? goesWith(gone) : { caps: [], arrows: [] };
    gone = [...gone, ...along.caps, ...along.arrows];
    const files = gone.filter((k) => keyType(k) === "board").map(keyName);
    let html;
    try { html = files.length ? await D.boardHtmls(files) : {}; } catch (e) { toast(`Couldn't delete it: ${e.message}`, { error: true }); return; }
    // What went meanwhile (an agent deleted it) needs no op.
    const ops = gone.filter((k) => itemOf(k, S.data)).map((k) => keyType(k) === "board" ? { op: "board.remove", file: keyName(k), ...(typeof html[keyName(k)] === "string" ? { was: { html: textHash(html[keyName(k)]) } } : {}) } : { op: "note.remove", id: keyName(k) });
    // Out of sight (the view was moved away from what stayed selected): it says so, with an Undo, since nothing on the
    // screen changed. On a phone, which has no ⌘Z, always.
    const vw = stage.clientWidth, vh = stage.clientHeight, view = { x: -S.tx / S.z, y: -S.ty / S.z, w: vw / S.z, h: vh / S.z };
    const away = gone.filter((k) => { const b = boundsOf(k); return b && !intersects(b, view); });
    const one = named === 1 && keyType(gone[0]) === "board" ? S.data.boards[keyName(gone[0])] : null;
    const what = one ? `“${one.title || keyName(gone[0]).replace(/\.dc\.html$/, "")}”` : named > 1 ? `${named} things` : "1 item";
    const n = along.caps.length, a = along.arrows.length;
    const with_ = n || a ? ` with ${[n ? (n === 1 ? "its note" : `${n} notes`) : "", a ? `${a} arrow${a === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}` : "";
    // (The boards' files took a moment: what was selected meanwhile stays.)
    if (ops.length && D.commit(ops, { html, label })) {
      setSel([...E.sel].filter((k) => !gone.includes(k)));
      // Its Undo takes back only this delete: after another step (words typed, an Undo meanwhile) it says so and does nothing.
      const step = D.lastStep?.();
      if (away.length || with_ || (label === "Delete" && touchOnly())) toast(`Deleted ${what}${with_}${away.length ? ", out of sight" : ""}`, { action: { label: "Undo", onClick: () => {
        if (!step || D.lastStep() === step) D.undo();
        else toast(`Couldn't undo that: something changed since. ${K("⌘Z")} undoes the latest`);
      } } });
    }
  }

  function nudge(dx, dy) {
    const keys = [...E.sel].filter((k) => !isLocked(k));
    if (keys.length) D.commit(moveOps(keys, dx, dy), { label: "Nudge", merge: "nudge:" + keys.join() });
  }

  // step: past the next one on this page only (Bring forward, Send backward), not all the way.
  function reorder(front, step = false) {
    const ids = [...E.sel].filter((k) => keyType(k) === "note").map(keyName);
    if (!ids.length) { if (E.sel.size) toast("Artboards always sit behind stickies and shapes"); return; }
    const c = S.data;
    const all = c.noteOrder.filter((k) => c.notes[k]).concat(Object.keys(c.notes).filter((k) => !c.noteOrder.includes(k)));
    let order;
    if (step) {
      const slots = [], sub = [];
      all.forEach((k, i) => { if (D.pageOf(c.notes[k]) === S.pageId) { slots.push(i); sub.push(k); } });
      const picked = (k) => ids.includes(k);
      if (front) { for (let i = sub.length - 2; i >= 0; i--) if (picked(sub[i]) && !picked(sub[i + 1])) [sub[i], sub[i + 1]] = [sub[i + 1], sub[i]]; }
      else { for (let i = 1; i < sub.length; i++) if (picked(sub[i]) && !picked(sub[i - 1])) [sub[i], sub[i - 1]] = [sub[i - 1], sub[i]]; }
      order = all.slice();
      slots.forEach((at, j) => { order[at] = sub[j]; });
    } else {
      const picked = all.filter((k) => ids.includes(k)), rest = all.filter((k) => !ids.includes(k));
      order = front ? rest.concat(picked) : picked.concat(rest);
    }
    if (order.every((k, i) => k === all[i]) && c.noteOrder.length === all.length) return;
    D.commit([{ op: "order.set", noteOrder: order }], { label: step ? (front ? "Bring forward" : "Send backward") : front ? "Bring to front" : "Send to back" });
  }

  // first: ops before the move (a new page, from "New page").
  function moveToPage(pageId, first = []) {
    const keys = [...E.sel];
    const movable = keys.filter((k) => !isLocked(k));
    if (!movable.length) { toast("Locked: unlock it to move it"); return; }
    // On the new page, in free space when its place there is taken.
    const u = union(movable);
    const { dx, dy } = u && movable.some((k) => keyType(k) === "board") ? roomOn(pageId, u) : { dx: 0, dy: 0 };
    const ops = (dx || dy ? moveOps(movable, dx, dy) : movable.map((k) => keyType(k) === "board"
      ? { op: "board.update", file: keyName(k), set: {} }
      : { op: "note.update", id: keyName(k), set: {} }));
    for (const op of ops) op.set.page = pageId;
    // A line and what it is stuck to on different pages afterwards: that end lets go.
    const going = new Set(movable);
    for (const [id, n] of Object.entries(S.data.notes)) {
      if (!isLine(n) || !(n.from || n.to) || D.pageOf(n) !== S.pageId) continue;
      const set = {};
      for (const end of ["from", "to"]) if (n[end] && going.has("n:" + id) !== going.has(n[end])) set[end] = null;
      if (!Object.keys(set).length) continue;
      const own = ops.find((o) => o.op === "note.update" && o.id === id);
      if (own) Object.assign(own.set, set); else ops.push({ op: "note.update", id, set });
    }
    if (D.commit(first.concat(ops), { label: "Move to page" })) {
      const name = cur().pages.find((p) => p.id === pageId)?.name || pageId;
      toast(`Moved to “${name}”`);
      setSel(keys.filter(isLocked));
    }
  }

  const pageItems = () => cur().pages.filter((p) => p.id !== S.pageId).map((p) => ({ label: p.name, onSelect: () => moveToPage(p.id) }))
    .concat([...(cur().pages.length > 1 ? ["-"] : []), { label: "New page", icon: "plus", onSelect: () => {
      const names = new Set(cur().pages.map((p) => p.name));
      let n = cur().pages.length + 1;
      while (names.has(`Page ${n}`)) n++;
      const id = "pg" + randomId(6);
      moveToPage(id, [{ op: "page.add", page: { id, name: `Page ${n}` } }]);
    } }]);

  async function clipOf(keys) {
    const files = keys.filter((k) => keyType(k) === "board").map(keyName).filter((f) => S.data.boards[f]);
    const ids = keys.filter((k) => keyType(k) === "note").map(keyName).filter((id) => S.data.notes[id]);
    const html = await D.boardHtmls(files);
    const here = files.filter((f) => S.data.boards[f]), notes = ids.filter((id) => S.data.notes[id]);      // gone meanwhile: not copied
    const boxes = Object.fromEntries(notes.map((id) => [id, noteBox(S.data.notes[id], D.noteEl(id))]));
    return {
      kind: CLIP, v: 1, at: Date.now(), from: S.a.id, page: S.pageId,
      boards: here.map((f) => ({ file: f, entry: clone(S.data.boards[f]), html: html[f] ?? BLANK_BOARD })),
      notes: notes.map((id) => ({ id, note: clone(S.data.notes[id]), box: boxes[id] })),
    };
  }

  // cut: what is copied goes next (⌘X), and a paste of it keeps its names (file, ids) where they are free, so links
  // to the board, comments on it and arrows' ends still find it.
  async function copy(verb = "Copied", keys = [...E.sel], { cut = false } = {}) {
    if (!keys.length) return;
    // A paste pressed while the boards' pages are still on their way waits for them (pasteWhenCopied).
    claimClipboard(keys.map((k) => { const it = itemOf(k); return it?.title || it?.text || it?.alt || (keyType(k) === "board" ? keyName(k).replace(/\.dc\.html$/, "") : "A drawing"); }).join("\n"));
    const p = clipOf(keys);
    E.copying = p;
    let clip;
    // (Not read: nothing is copied, and a cut deletes nothing.)
    try { clip = await p; } catch (e) { toast(`Couldn't copy it: ${e.message}`, { error: true }); throw e; } finally { if (E.copying === p) E.copying = null; }
    if (cut) clip.cut = true;
    E.clip = clip;
    let here = "";
    try { localStorage.setItem("oa-clip", JSON.stringify(clip)); }
    catch { try { localStorage.removeItem("oa-clip"); } catch {} here = ", to paste in this tab"; }    // too big to travel: no older copy pastes elsewhere
    const nb = clip.boards.length, nn = clip.notes.length;
    toast(`${verb} ${[nb ? `${nb} artboard${nb === 1 ? "" : "s"}` : "", nn ? `${nn} item${nn === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}${here}`);
  }
  // ⌘V: the paste event that follows says whether the clipboard holds a picture (pictures.js takes that one); without one
  // in a moment (a page the browser gives none), our own copy is pasted.
  function pasteKey() {
    clearTimeout(pasteDue);
    pasteDue = setTimeout(() => { pasteDue = null; pasteWhenCopied(); }, 250);
  }
  let pasteDue = null;
  document.addEventListener("paste", () => { if (pasteDue) { clearTimeout(pasteDue); pasteDue = null; setTimeout(() => D.pictures?.took() || pasteWhenCopied()); } }, true);
  async function pasteWhenCopied() {
    if (E.copying) { try { await E.copying; } catch {} }
    // An element copied inside an artboard since: that is what was meant, not an older copy from the design.
    let el = null;
    try { el = JSON.parse(localStorage.getItem("oa-element-clip") || "null"); } catch {}
    const clip = readClip();
    if (el?.at && (!clip || el.at > clip.at)) { toast("Select an element inside an artboard to paste it there"); return; }
    paste();
  }

  function readClip() {
    let ls = null;
    try { ls = JSON.parse(localStorage.getItem("oa-clip") || "null"); } catch {}
    if (ls?.kind !== CLIP) ls = null;
    if (E.clip && (!ls || ls.at <= E.clip.at)) return E.clip;
    return ls;
  }
  const hasClip = () => !!readClip();

  function copyName(file, used) {
    const base = file.replace(/\.dc\.html$/, "").replace(/-copy(-\d+)?$/, "").slice(0, 70);
    let f = `${base}-copy.dc.html`, n = 1;
    while (used.has(f)) f = `${base}-copy-${++n}.dc.html`;
    used.add(f);
    return f;
  }

  function clipBounds(clip) {
    const boxes = clip.boards.map((b) => ({ x: b.entry.x, y: b.entry.y, w: b.entry.w, h: b.entry.h }))
      .concat(clip.notes.map(({ note, box }) => box || noteBox(note, null)));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // Where a group u of boards may land on a page without covering what is there: where it is when that is clear,
  // else the nearest clear spot to its right or below (board-edits.js, duplicateSpot). skip: keys not counted.
  function roomOn(pageId, u, skip = new Set()) {
    const c = S.data, others = [];
    for (const [f, b] of Object.entries(c.boards)) if (D.pageOf(b) === pageId && !skip.has("b:" + f)) others.push({ x: b.x, y: b.y, w: b.w, h: b.h });
    for (const [id, n] of Object.entries(c.notes)) {
      if (D.pageOf(n) !== pageId || skip.has("n:" + id)) continue;
      const b = noteBox(n, D.pageOf(n) === S.pageId ? D.noteEl(id) : null);
      if (b && b.w > 0 && b.h > 0) others.push(b);
    }
    const gap = 40;
    const clear = others.every((o) => u.x + u.w + gap <= o.x || o.x + o.w + gap <= u.x || u.y + u.h + gap <= o.y || o.y + o.h + gap <= u.y);
    return clear ? { dx: 0, dy: 0 } : duplicateSpot(u, others, 80);
  }

  // at: a canvas point to paste at (the canvas menu's place), else the view's middle or beside the original.
  function paste(clip = readClip(), offset = null, at = null) {
    if (D.readOnly || !clip || (!clip.boards.length && !clip.notes.length)) return;
    const u = clipBounds(clip);
    let dx, dy;
    if (offset) ({ dx, dy } = offset);
    else {
      const vw = stage.clientWidth, vh = stage.clientHeight;
      const view = { x: -S.tx / S.z, y: -S.ty / S.z, w: vw / S.z, h: vh / S.z };
      if (at) {
        E.pasteN = 0;
        dx = round(at.x - u.x);
        dy = round(at.y - u.y);
      } else if (clip.from === S.a.id && clip.page === S.pageId && intersects(u, view)) {
        E.pasteN = E.pasteAt === clip.at ? E.pasteN + 1 : 1;
        dx = dy = 24 * E.pasteN;
      } else {
        E.pasteN = 0;
        dx = round(view.x + view.w / 2 - (u.x + u.w / 2));
        dy = round(view.y + view.h / 2 - (u.y + u.h / 2));
      }
      E.pasteAt = clip.at;
      // Boards land in free space, not on top of what is there.
      if (clip.boards.length) {
        const r = roomOn(S.pageId, { x: u.x + dx, y: u.y + dy, w: u.w, h: u.h });
        dx += r.dx; dy += r.dy;
      }
    }
    const used = new Set(Object.keys(S.data.boards));
    const ops = [], keys = [];
    // A copied arrow sticks to the copies of what it stuck to, and lets go of the rest.
    const keyMap = new Map(), ids = new Map();
    // A cut from this design pasted the first time: its own names back where they are free.
    const own = clip.cut && clip.from === S.a.id;
    for (const { id } of clip.notes) { ids.set(id, own && !S.data.notes[id] ? id : newNoteId()); keyMap.set("n:" + id, "n:" + ids.get(id)); }
    // A pasted or duplicated group is a new group of its own.
    const groups = new Map();
    const regroup = (it) => { if (it.group) { if (!groups.has(it.group)) groups.set(it.group, "g" + randomId(8)); it.group = groups.get(it.group); } };
    // Boards copied together keep linking to each other: their links follow the copies.
    const renamed = new Map(clip.boards.map(({ file }) => [file, own && !used.has(file) ? (used.add(file), file) : copyName(file, used)]));
    for (const [file, f] of renamed) { used.add(f); keyMap.set("b:" + file, "b:" + f); }
    for (const { file, entry, html } of clip.boards) {
      const f = renamed.get(file);
      const e = { ...clone(entry), x: round(entry.x + dx), y: round(entry.y + dy), page: S.pageId };
      if (e.title == null) e.title = file.replace(/\.dc\.html$/, "");    // keeps the name it showed (see duplicatePageOps)
      delete e.locked;
      regroup(e);
      ops.push({ op: "board.add", file: f, entry: e, html: typeof html === "string" ? relinkNames(html, renamed) : BLANK_BOARD });
      keys.push("b:" + f);
    }
    for (const { id: was, note } of clip.notes) {
      const id = ids.get(was);
      const n = { ...rebind(clone(note), keyMap), x: round(note.x + dx), y: round(note.y + dy), page: S.pageId };
      if (typeof n.x2 === "number") n.x2 = round(note.x2 + dx);
      if (typeof n.y2 === "number") n.y2 = round(note.y2 + dy);
      delete n.locked;
      regroup(n);
      ops.push({ op: "note.add", id, note: n });
      keys.push("n:" + id);
    }
    if (D.commit(ops, { label: offset ? "Duplicate" : "Paste" })) {
      setSel(keys);
      // Moved into free space out of sight: the view follows, at the same zoom.
      const nb = { x: u.x + dx, y: u.y + dy, w: u.w, h: u.h }, vw = stage.clientWidth, vh = stage.clientHeight;
      const view = { x: -S.tx / S.z, y: -S.ty / S.z, w: vw / S.z, h: vh / S.z };
      const inView = nb.x >= view.x && nb.y >= view.y && nb.x + nb.w <= view.x + view.w && nb.y + nb.h <= view.y + view.h;
      if (!inView) D.setView(S.z, vw / 2 - (nb.x + nb.w / 2) * S.z, vh / 2 - (nb.y + nb.h / 2) * S.z);
    }
  }

  async function duplicate() {
    if (D.readOnly) return;
    const keys = [...E.sel];
    if (!keys.length) return;
    let clip;
    try { clip = await clipOf(keys); } catch (e) { toast(`Not duplicated: ${e.message}`, { error: true }); return; }
    if (!clip.boards.length && !clip.notes.length) return;
    const u = clipBounds(clip);
    // Boards: in free space, right of the original when that is clear (board-edits.js, duplicateSpot).
    const others = Object.values(S.data.boards).filter((b) => D.pageOf(b) === S.pageId).map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
    paste(clip, clip.boards.length ? duplicateSpot(u, others, 80) : { dx: 24, dy: 24 });
  }

  // A board on the clipboard: as a picture the server's Chrome takes, or as its HTML file.
  async function copyBoardPng(file) {
    const info = await (await fetch("/api/info").catch(() => null))?.json().catch(() => null);
    if (!info?.export) { toast("Copy as PNG needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
    const busy = toast("Taking the picture…", { ms: 60000 });
    const png = fetch(`/api/artifacts/${encodeURIComponent(D.id)}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: file }) })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || "something went wrong"); return r.blob(); });
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); busy.remove(); toast("Copied as PNG"); }
    catch (e) { busy.remove(); png.then(() => toast("This browser didn't let the picture onto the clipboard. Use Export instead.", { error: true }), (er) => toast(`Couldn't copy it: ${er.message}`, { error: true })); }
  }
  async function copyBoardHtml(file) {
    try {
      const r = await fetch(D.boardUrl(file), { cache: "no-store" });
      const text = await r.text();
      await navigator.clipboard.writeText(text);
      toast("Copied as HTML");
    } catch (e) { toast(`Couldn't copy it: ${e.message}`, { error: true }); }
  }

  function copyLink(file) {
    const url = `${location.origin}${location.pathname}#artboard-${encodeURIComponent(file)}`;
    const done = () => toast("Link to the artboard copied");
    try { navigator.clipboard.writeText(url).then(done, () => toast(url, { ms: 6000 })); } catch { toast(url, { ms: 6000 }); }
  }

  function rename(file) {
    if (D.readOnly) return;
    const it = D.item(file);
    if (!it) return;
    if (!it.label || it.label.style.display === "none") {
      D.showBoard(file);
      requestAnimationFrame(() => requestAnimationFrame(() => rename(file)));
      return;
    }
    setSel(["b:" + file]);
    const label = it.label, name = label.querySelector(".name");
    if (!name) return;
    const input = document.createElement("input");
    input.className = "label-input";
    const was = input.value = it.b.title || file.replace(/\.dc\.html$/, "");
    input.setAttribute("aria-label", "Artboard name");
    name.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = input.value.replace(/\s+/g, " ").trim();
      if (input.isConnected) input.replaceWith(name);
      if (save && v && v !== was) D.commit([{ op: "board.update", file, set: { title: v } }], { label: "Rename" });
      stage.focus({ preventScroll: true });
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    if (lastPointer === "touch") keepInSight(input, () => !done);
  }

  // ---------- menus: a board's, a note's, the canvas's

  // Comment on it, and ask the agent about it, first in the menu of what is selected.
  const askItems = () => [
    ...(E.sel.size === 1 && D.hooks.comment ? [{ label: "Comment", icon: "comment", onSelect: () => D.hooks.comment([...E.sel][0]) }] : []),
    ...(D.hooks.ask && !D.readOnly ? [{ label: "Ask agent", icon: "sparkle", onSelect: () => askAgent() }] : []), "-",
  ];
  function boardItems(file) {
    const ro = D.readOnly;
    const b = cur().boards[file];
    const locked = [...E.sel].every(isLocked);
    const many = E.sel.size > 1;
    const items = [
      ...askItems(),
      { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: copy },
      { label: "Copy link to artboard", icon: "link", hint: K("⌥⌘L"), disabled: many, onSelect: () => copyLink(file) },
    ];
    const copyAs = { label: "Copy as", icon: "image", disabled: many, items: [
      { label: "PNG", hint: K("⇧⌘C"), onSelect: () => copyBoardPng(file) },
      { label: "HTML", onSelect: () => copyBoardHtml(file) },
    ] };
    if (!ro) {
      items.push(
        { label: "Paste", icon: "page", hint: K("⌘V"), disabled: !hasClip(), onSelect: () => pasteWhenCopied() },
        { label: "Duplicate", icon: "copy", hint: K("⌘D"), onSelect: duplicate },
        { label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", hint: K("⇧⌘L"), onSelect: toggleLock },
        groupItem(),
        "-",
        copyAs,
        "-",
        { label: "Move to page", icon: "layers", items: pageItems() },
        "-",
        { label: "Rename", icon: "rename", hint: "F2", disabled: many, onSelect: () => rename(file) },
        ...(D.hooks.openPanel ? [{ label: "Size and background…", icon: "sliders", disabled: many, onSelect: () => D.hooks.openPanel("properties") }] : []),
        { label: "Set as thumbnail", icon: "image", disabled: many, onSelect: () => D.hooks.setThumbnail?.(file) },
      );
    } else items.push("-", copyAs, "-");
    // Play on canvas only for a board that does something when clicked (a prototype, or one with scripts).
    if (b && (b.is_interactive || S.scripted?.[file])) items.push({ label: "Play here", icon: "play", disabled: many, onSelect: () => D.playOnCanvas(file) });
    items.push({ label: "Open full window", icon: "open", disabled: many, onSelect: () => D.openFocus(file, { fill: true }) });
    if (!ro) items.push("-", { label: "Delete", icon: "trash", hint: K("⌫"), danger: true, disabled: locked, onSelect: del });
    return items;
  }

  // Group or Ungroup, for a menu: Ungroup when what is selected is grouped, Group for two or more things.
  function groupItem() {
    const keys = [...E.sel];
    if (keys.some(groupOf)) return { label: "Ungroup", icon: "ungroup", hint: K("⇧⌘G"), onSelect: ungroup };
    return { label: "Group", icon: "group", hint: K("⌘G"), disabled: keys.length < 2, onSelect: group };
  }

  // A sticky, a text, a rectangle or an oval turned into another in place: its comments and arrows stay on it.
  function turnItem() {
    const notes = [...E.sel].filter((k) => keyType(k) === "note").map((k) => [keyName(k), S.data.notes[keyName(k)]]).filter(([, n]) => n);
    if (!notes.length || notes.length !== E.sel.size || !notes.every(([, n]) => BOX_KINDS.includes(kindOf(n)) && !n.locked)) return null;
    const turn = (to) => {
      const ops = notes.filter(([, n]) => kindOf(n) !== to).map(([id, n]) => ({ op: "note.update", id, set: retype(n, to, noteBox(n, D.noteEl(id))?.h) }));
      // A text has no colour of its own: its colour goes, and is said (Undo brings it back).
      if (ops.length && D.commit(ops, { label: "Turn into" }) && to === "title1" && notes.some(([, n]) => n.fill && n.fill !== "yellow" && n.fill !== "transparent"))
        toast(`A text has no colour of its own, so the colour went. ${K("⌘Z")} brings it back.`, { ms: 6000 });
    };
    return { label: "Turn into", icon: "shape", items: [["Sticky", "sticky"], ["Text", "title1"], ["Rectangle", "rect"], ["Oval", "oval"]]
      .map(([label, to]) => ({ label, disabled: notes.every(([, n]) => kindOf(n) === to), onSelect: () => turn(to) })) };
  }

  function noteItems() {
    if (D.readOnly) return [{ label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: copy }];
    const locked = [...E.sel].every(isLocked), turn = turnItem();
    return [
      ...askItems(),
      { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: copy },
      { label: "Paste", icon: "page", hint: K("⌘V"), disabled: !hasClip(), onSelect: () => pasteWhenCopied() },
      { label: "Duplicate", icon: "copy", hint: K("⌘D"), onSelect: duplicate },
      { label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", hint: K("⇧⌘L"), onSelect: toggleLock },
      groupItem(),
      ...(turn ? [turn] : []),
      "-",
      { label: "Move to page", icon: "layers", items: pageItems() },
      { label: "Bring to front", icon: "bringFront", onSelect: () => reorder(true) },
      { label: "Send to back", icon: "sendBack", onSelect: () => reorder(false) },
      "-",
      { label: "Delete", icon: "trash", hint: K("⌫"), danger: true, disabled: locked, onSelect: del },
    ];
  }

  // at: where the menu was opened, in canvas pixels (Paste puts things there).
  function canvasItems(at = null) {
    return [
      { label: "Paste", icon: "page", hint: K("⌘V"), disabled: D.readOnly || !hasClip(), onSelect: () => paste(readClip(), null, at) },
      ...(D.readOnly || !D.pictures ? [] : [{ label: "Add picture…", icon: "image", onSelect: () => D.pictures.pick(at) }]),
      { label: "Select all", icon: "cursor", hint: K("⌘A"), onSelect: () => setSel(allKeysOnPage()) },
      "-",
      ...(at && D.hooks.commentAt ? [{ label: "Comment here", icon: "comment", hint: K("C"), onSelect: () => D.hooks.commentAt(at) }] : []),
      { label: "Fit artboards", icon: "search", hint: K("⇧1"), onSelect: () => D.fit() },
    ];
  }

  function menuFor(k, at = null) {
    if (!k) return canvasItems(at);
    return keyType(k) === "board" && [...E.sel].every((s) => keyType(s) === "board") ? boardItems(keyName(k)) : noteItems();
  }

  function contextMenu(e, { board } = {}) {
    if (E.editing) finishEdit();
    // Inside a board: the menu of the element there.
    if (!board && D.inside?.active) {
      const w = D.toWorld(e.clientX, e.clientY);
      const hit = hitTest(w);
      if (hit?.content && hit.content === D.inside.state.file) { D.inside.menu(e, hit.content, w); return; }
    }
    let k = board ? "b:" + board : null;
    if (!k) { const hit = hitTest(D.toWorld(e.clientX, e.clientY)); k = hit?.key || (hit?.content ? "b:" + hit.content : null); }
    if (k && !E.sel.has(k)) setSel(withGroups([k]));
    if (!k && E.sel.size) setSel([]);
    openMenu(null, menuFor(k, D.toWorld(e.clientX, e.clientY)), { x: e.clientX, y: e.clientY });
  }
  stage.addEventListener("contextmenu", (e) => {
    if (e.target.closest("#float-bar, .note-edit, .label-input, .board-label")) return;
    e.preventDefault();
    if (E.act && lastPointer === "touch" && E.tool !== "select" && E.tool !== "hand") return;      // a finger drawing holds still
    if (E.act) E.menued = true;      // a long press: the lift that follows mustn't narrow what the menu acts on
    // From a finger, the press is the menu's now: its lift is no tap (which typed in the note behind the menu).
    if (E.act && lastPointer === "touch" && !E.act.right) { const a = E.act; E.act = null; try { stage.releasePointerCapture(a.id); } catch {} a.cancel?.(); }
    panner.menu(e, E.act?.menu || undefined);
  });

  function boardMenu(file, anchor) {
    const k = "b:" + file;
    if (!E.sel.has(k)) setSel(withGroups([k]));
    openMenu(anchor, menuFor(k), { align: "right" });
  }

  // ---------- keys

  document.addEventListener("keydown", (e) => {
    // ⌘[ and ⌘] never leave the design for the browser's Back and Forward, a menu or Play open or not.
    if (mod(e) && !e.shiftKey && bracketOf(e)) e.preventDefault();
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || menuOpen() || document.body.classList.contains("play-open")) return;
    // An old version shown over the design: the design under it, out of sight, takes no keys.
    if (document.body.classList.contains("vh-viewing")) return;
    // Keys typed while words of a board are opening for typing go in after the first (inspect.js).
    if (D.inside?.takeKey(e)) return;
    const key = e.key, is = keysOf("design", e);
    // Space and Enter on a focused button press it (Share, Play, a tool): they are not the design's keys then.
    if ((key === " " || key === "Enter") && e.target.closest?.("button, a[href], [role=option], [role=menuitem]")) return;
    if (is.has("pan")) {
      e.preventDefault();
      if (!E.space) { E.space = true; stage.classList.add("space"); }
      return;
    }
    // Z held: click or drag to zoom.
    if (is.has("zoomHold")) {
      if (!E.zoomKey) { E.zoomKey = true; stage.classList.add("zooming"); }
      return;
    }
    // A drag, a resize or a drawing under way: its thing isn't deleted, nudged, copied or undone from under the pointer.
    // Escape calls the drag off (below).
    if (E.act && key !== "Escape") {
      if (key === "Backspace" || key === "Delete" || key.startsWith("Arrow") || (mod(e) && "zydgaxcvl".includes(key.toLowerCase()) && !(key.toLowerCase() === "l" && !e.shiftKey && !e.altKey))) e.preventDefault();
      return;
    }
    // Typing on a selected text of a board: the words go in it, the first key replacing them. On a drawn shape the
    // letters stay the tools' keys (R, T, P ...); Enter or a double-click labels it.
    // [ and ] stay the element's front and back keys (no one starts a text with a bracket).
    if (D.inside?.typable && !D.inside.shape && !E.editing && !D.readOnly && !e.metaKey && !e.ctrlKey && !e.altKey && key.length === 1 && key !== "[" && key !== "]") {
      e.preventDefault();
      D.inside.editText(key, performance.timeOrigin + e.timeStamp);
      return;
    }
    // An element of a board selected: its own shortcuts first (inspect-more.js).
    if (D.inside?.active && !E.editing && D.inside.onKey(e)) return;
    // Read-only: a key that would change what is selected says why nothing happens (once in a while, not per key).
    if (D.readOnly && E.sel.size && (key === "Delete" || key === "Backspace" || key.startsWith("Arrow")
      || (mod(e) && !e.altKey && (["d", "g", "x"].includes(key.toLowerCase()) || (key.toLowerCase() === "l" && e.shiftKey))))) {
      if (!(E.roToldAt > performance.now() - 4000)) { E.roToldAt = performance.now(); toast("Read-only. Choose “Duplicate to edit” in the ⋯ menu to make your own copy."); }
    }
    const boards = () => [...E.sel].filter((s) => keyType(s) === "board");
    const take = (fn) => { e.preventDefault(); fn?.(); };
    // Text shortcuts on a selected sticky or text: bold, italic, bigger and smaller.
    const one = E.sel.size === 1 ? [...E.sel][0] : null;
    const note = one && keyType(one) === "note" ? itemOf(one) : null;
    if (note && !D.readOnly && (["sticky", "title1"].includes(kindOf(note)) || (isBox(note) && note.text))) {
      const sticky = kindOf(note) !== "title1";
      if (is.has("bold")) return take(() => setNotes({ bold: sticky ? (note.bold ? null : true) : note.bold === false }, "Bold"));
      if (is.has("italic")) return take(() => setNotes({ italic: note.italic ? null : true }, "Italic"));
      if (is.has("bigger") || is.has("smaller")) {
        e.preventDefault();
        const sizes = (sticky ? STICKY_SIZES : TEXT_SIZES).map((s) => s[1]), up = is.has("bigger");
        const size = Number(note.size) || (sticky ? 20 : 75);
        const next = up ? sizes.find((s) => s > size) ?? size : [...sizes].reverse().find((s) => s < size) ?? size;
        if (next !== size) setNotes({ size: next }, up ? "Bigger text" : "Smaller text");
        return;
      }
    }
    if (is.has("undo")) return take(D.undo);
    if (is.has("redo")) return take(D.redo);
    if (is.has("copyPng")) return take(() => { const b = boards(); if (b.length === 1) copyBoardPng(keyName(b[0])); else toast("Select one artboard to copy it as PNG"); });
    if (is.has("copy")) return take(copy);
    if (is.has("cut")) {
      if (!E.sel.size || D.readOnly) return;
      e.preventDefault();
      // Locked ones stay where they are, and out of the copy (it would paste a second of them).
      const keys = [...E.sel].filter((x) => !isLocked(x));
      if (!keys.length) { toast("Locked: unlock it to cut it"); return; }
      // A paste pressed meanwhile waits for the delete too, so the cut's own names are free for it.
      const p = copy("Cut", keys, { cut: true }).then(() => del(keys, "Cut"));
      E.copying = p;
      p.finally(() => { if (E.copying === p) E.copying = null; });
      return;
    }
    if (is.has("paste")) { pasteKey(); return; }
    if (is.has("duplicate")) return take(duplicate);
    if (is.has("all")) return take(() => setSel(allKeysOnPage()));
    if (is.has("copyLink")) return take(() => { const b = boards(); if (b.length === 1) copyLink(keyName(b[0])); else toast("Select one artboard to copy its link"); });
    // ⇧⌘L, as in Figma; ⌘L alone stays the browser's (the address bar).
    if (is.has("lock")) return take(toggleLock);
    if (is.has("ungroup")) return take(ungroup);
    if (is.has("group")) return take(group);
    // ⌘] and ⌘[ one step forward or back, ] and [ (or with Option) all the way; never the browser's Back and Forward here.
    const way = ["front", "back", "forward", "backward"].find((w) => is.has(w));
    if (way && (E.sel.size || mod(e))) return take(() => { if (E.sel.size && !D.readOnly) reorder(way === "front" || way === "forward", way.endsWith("ward")); });
    // ⇧⌥H, ⇧⌥V: space what is selected out evenly, across or down.
    if (is.has("spaceAcross") || is.has("spaceDown")) { if (!D.readOnly) take(() => distributeSel(is.has("spaceAcross") ? "x" : "y")); return; }
    // ⌥A, ⌥H, ⌥D, ⌥W, ⌥V, ⌥S: line up what is selected.
    const line = ["Left", "Center", "Right", "Top", "Middle", "Bottom"].find((w) => is.has("align" + w));
    if (line) { if (!D.readOnly && E.sel.size) take(() => alignSel(line.toLowerCase())); return; }
    if (key === "Escape" && (E.act || is.has("up"))) {
      if (E.act) { const a = E.act; E.act = null; try { stage.releasePointerCapture(a.id); } catch {} a.cancel?.(); renderOverlay(); return; }
      if (D.playing()) { D.stopPlay(); return; }
      if (E.pop) { closePop(); return; }
      if (D.inside?.active) { D.inside.escape(); return; }
      if (E.tool !== "select") { setTool("select"); return; }
      walk.up();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (D.inside?.active) {
      if (is.has("in")) { e.preventDefault(); D.inside.editText(); }
      if (is.has("delete") || key.startsWith("Arrow")) e.preventDefault();
      if (is.has("in") || is.has("delete") || key.startsWith("Arrow")) return;      // (tool keys below)
    }
    if (is.has("delete")) return take(() => del());
    if ((is.has("nudge") || is.has("nudgeMore")) && E.sel.size) {
      e.preventDefault();
      if (D.readOnly) return;
      const step = is.has("nudgeMore") ? 10 : 1;
      nudge(key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0, key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0);
      return;
    }
    // Nothing selected: the arrows move the view, a tenth of the window a press (with Shift half of it), as a scroll does.
    if (is.has("nudge") || is.has("nudgeMore")) {
      e.preventDefault();
      const f = is.has("nudgeMore") ? 0.5 : 0.1, sx = stage.clientWidth * f, sy = stage.clientHeight * f;
      D.setView(S.z, S.tx + (key === "ArrowLeft" ? sx : key === "ArrowRight" ? -sx : 0), S.ty + (key === "ArrowUp" ? sy : key === "ArrowDown" ? -sy : 0));
      return;
    }
    if (is.has("rename")) { const b = boards(); if (b.length === 1) take(() => rename(keyName(b[0]))); return; }
    if (is.has("in")) { if (note && !D.readOnly && (["sticky", "title1"].includes(kindOf(note)) || isBox(note))) take(() => walk.into()); return; }
    const tool = Object.keys(TOOLS).concat(Object.keys(SHAPES)).find((t) => is.has(t));
    if (tool) setTool(tool);
  });
  document.addEventListener("keyup", (e) => {
    if (e.key === " ") { E.space = false; stage.classList.remove("space"); }
    if (e.key === "z" || e.key === "Z") { E.zoomKey = false; stage.classList.remove("zooming"); }
  });
  window.addEventListener("blur", () => { E.space = false; E.zoomKey = false; stage.classList.remove("space", "zooming"); });

  // Line up the selected boards and notes by their boxes.
  // Lining things up leaves the lines stuck to them out: they follow their ends (followOps), not a box of their own.
  const unstuckLines = (keys) => keys.filter((k) => {
    const n = keyType(k) === "note" ? S.data.notes[keyName(k)] : null;
    return !(n && isLine(n) && [n.from, n.to].some((e) => e && keys.includes(e)));
  });
  // A group selected with other things moves as one (its bounds), so aligning or spacing out keeps its layout; with
  // only the group selected, its members line up among themselves.
  function unitsOf(keys) {
    const by = new Map(), out = [];
    for (const k of keys) {
      const g = groupOf(k);
      if (g) { if (!by.has(g)) { by.set(g, []); out.push({ g }); } by.get(g).push(k); } else out.push({ keys: [k] });
    }
    let units = out.map((u) => (u.g ? { keys: by.get(u.g) } : u));
    if (units.length < 2) units = keys.map((k) => ({ keys: [k] }));
    return units.map((u) => ({ ...u, b: union(u.keys) })).filter((u) => u.b);
  }

  function alignSel(which) {
    const keys = unstuckLines([...E.sel].filter((k) => !isLocked(k)));
    const u = union(keys);
    if (!u || keys.length < 2) { if (E.sel.size < 2) toast("Select two or more to line them up"); else if ([...E.sel].some(isLocked)) toast("Locked ones stay where they are"); return; }
    const ops = [];
    for (const { keys: ks, b } of unitsOf(keys)) {
      let dx = 0, dy = 0;
      if (which === "left") dx = u.x - b.x;
      if (which === "center") dx = u.x + u.w / 2 - (b.x + b.w / 2);
      if (which === "right") dx = u.x + u.w - (b.x + b.w);
      if (which === "top") dy = u.y - b.y;
      if (which === "middle") dy = u.y + u.h / 2 - (b.y + b.h / 2);
      if (which === "bottom") dy = u.y + u.h - (b.y + b.h);
      if (Math.round(dx) || Math.round(dy)) ops.push(...moveOps(ks, dx, dy));
    }
    if (ops.length) D.commit(ops, { label: "Align" });
  }

  // Space the selected boards and notes out evenly along an axis: the first and the last stay, the gaps between
  // them become equal.
  function distributeSel(axis) {
    const keys = unstuckLines([...E.sel].filter((k) => !isLocked(k)));
    // What sits on another selected item (a sticky on a board) goes with it, not spaced out on its own.
    const units = unitsOf(keys);
    const items = units.map((u, i) => ({ k: i, b: u.b }));
    const inside = (a, c) => a.x >= c.x && a.y >= c.y && a.x + a.w <= c.x + c.w && a.y + a.h <= c.y + c.h && (a.w < c.w || a.h < c.h);
    const holder = new Map();
    // On one of a unit's members, not merely within a group's overall box.
    const on = (x, y) => units[y.k].keys.some((k) => { const b = boundsOf(k); return b && inside(x.b, b); });
    for (const x of items) {
      const c = items.filter((y) => y !== x && on(x, y)).sort((p, q) => p.b.w * p.b.h - q.b.w * q.b.h)[0];
      if (c) holder.set(x.k, c.k);
    }
    const topOf = (k) => { let t = k; while (holder.has(t)) t = holder.get(t); return t; };
    const tops = items.filter((x) => !holder.has(x.k));
    if (tops.length < 3) { toast("Select three or more to space them out"); return; }
    const ops = distributeMoves(tops, axis)
      .flatMap(({ k, d }) => moveOps(items.filter((x) => topOf(x.k) === k).flatMap((x) => units[x.k].keys), axis === "x" ? d : 0, axis === "y" ? d : 0));
    if (ops.length) D.commit(ops, { label: "Space out" });
  }

  // ---------- along the artboards, notes and shapes by keyboard (keyboard.js)

  // What Tab goes along: in reading order, a group as one. Inside a group, its own things.
  const GROUP_WORD = "Group", NOTE_WORDS = { sticky: "Sticky note", title1: "Text", rect: "Rectangle", oval: "Ellipse", line: "Line", arrow: "Arrow", pen: "Drawing", image: "Picture" };
  function unitsOnPage() {
    const by = new Map();
    for (const k of allKeysOnPage()) { const id = groupOf(k) || k; if (!by.has(id)) by.set(id, []); by.get(id).push(k); }
    return inRows([...by.values()].map((keys) => ({ keys, b: union(keys) })).filter((u) => u.b), (u) => u.b);
  }
  const inGroup = () => { const k = [...E.sel][0]; return E.sel.size === 1 && withGroups([k]).length > 1 ? inRows(withGroups([k]).map((m) => ({ keys: [m], b: boundsOf(m) })).filter((u) => u.b), (u) => u.b) : null; };
  function nameOf(k) {
    const it = itemOf(k);
    if (keyType(k) === "board") return `Artboard “${it.title || keyName(k).replace(/\.dc\.html$/, "")}”`;
    const word = NOTE_WORDS[kindOf(it)] || "Note", ends = isLine(it) && [it.from, it.to].some((e) => e && itemOf(e));
    const words = String(it.text || it.alt || "").replace(/\s+/g, " ").trim();
    const end = (e) => (e && itemOf(e) ? nameOf(e) : "nothing");
    return ends ? `${word} from ${end(it.from)} to ${end(it.to)}` : words ? `${word} “${words.length > 60 ? words.slice(0, 59) + "…" : words}”` : word;
  }
  // In sight: as little of a move as shows all of it, smaller only when it doesn't fit.
  function bringIntoView(b) {
    const W = stage.clientWidth, H = stage.clientHeight, pad = 48, p = D.toScreen(b.x, b.y), w = b.w * S.z, h = b.h * S.z;
    if (p.x >= 0 && p.y >= 0 && p.x + w <= W && p.y + h <= H) return;
    if (w > W - 2 * pad || h > H - 2 * pad) { D.zoomToBox(b, pad, S.z); return; }
    const dx = p.x < pad ? pad - p.x : Math.min(0, W - pad - p.x - w), dy = p.y < pad ? pad - p.y : Math.min(0, H - pad - p.y - h);
    D.setView(S.z, S.tx + dx, S.ty + dy);
  }
  const walk = {
    level() {
      const items = inGroup() || unitsOnPage();
      return { items, at: items.findIndex((u) => u.keys.some((k) => E.sel.has(k))), round: !!inGroup() };
    },
    pick(u) { setSel(u.keys); bringIntoView(u.b); },
    into() {
      const keys = [...E.sel], k = keys[0];
      if (!keys.length) { const u = unitsOnPage()[0]; if (u) walk.pick(u); return !!u; }
      if (keys.length > 1) { if (!isOneGroup(keys)) return false; const u = inRows(keys.map((m) => ({ keys: [m], b: boundsOf(m) })).filter((x) => x.b), (x) => x.b)[0]; walk.pick(u); return true; }
      if (keyType(k) === "board") return D.inside ? D.inside.enterFirst(keyName(k)) : false;
      const n = itemOf(k);
      if (D.readOnly || n.locked || !(["sticky", "title1"].includes(kindOf(n)) || isBox(n))) return false;
      startEdit({ id: keyName(k), note: S.data.notes[keyName(k)] });
      return true;
    },
    up() {
      const k = [...E.sel][0], whole = k && E.sel.size === 1 ? withGroups([k]) : [];
      if (!k) return false;
      setSel(whole.length > 1 ? whole : []);
      return true;
    },
    menu() {
      const k = [...E.sel][0], r = stage.getBoundingClientRect(), b = k && union([...E.sel]);
      const p = b ? D.toScreen(b.x + Math.min(24 / S.z, b.w / 2), b.y + Math.min(24 / S.z, b.h / 2)) : { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
      const x = r.left + Math.max(8, Math.min(stage.clientWidth - 8, p.x)), y = r.top + Math.max(8, Math.min(stage.clientHeight - 8, p.y));
      openMenu(null, menuFor(k, k ? null : D.toWorld(x, y)), { x, y, keys: true, label: k ? (E.sel.size > 1 ? `${E.sel.size} selected` : nameOf(k)) : "The page" });
    },
    // A sticky or a shape: one step over or under the others. An artboard: its place with the one beside it in reading order.
    order(d) {
      const keys = [...E.sel];
      if (!keys.length || D.readOnly) return;
      if (keys.every((k) => keyType(k) === "note")) { reorder(d > 0, true); return; }
      if (keys.some(isLocked)) { toast("Locked: unlock it to move it"); return; }
      const units = unitsOnPage().filter((u) => u.keys.some((k) => keyType(k) === "board")), i = units.findIndex((u) => u.keys.includes(keys[0]));
      const a = units[Math.min(i, i + d)], b = units[Math.max(i, i + d)];
      if (i < 0 || !a || !b) return;
      if (a.keys.concat(b.keys).some(isLocked)) { toast("Locked ones stay where they are"); return; }
      // In one row the gap between them stays; else they take each other's place.
      const row = b.b.x >= a.b.x + a.b.w, dx = row ? b.b.x + b.b.w - a.b.w - a.b.x : b.b.x - a.b.x;
      if (D.commit([...moveOps(a.keys, dx, b.b.y - a.b.y), ...moveOps(b.keys, a.b.x - b.b.x, a.b.y - b.b.y)], { label: "Change the order" })) bringIntoView(union(keys));
    },
    comment() { const k = [...E.sel][0]; if (!k || !D.hooks.comment) return false; D.hooks.comment(k); return true; },
    tell() {
      const keys = [...E.sel];
      if (!keys.length) return null;
      const l = walk.level(), one = isOneGroup(keys), many = keys.length > 1;
      return {
        key: keys.join("\n"), box: union(keys), nth: many && !one ? "" : `${l.at + 1} of ${l.items.length}`, more: keys.every(isLocked) ? "locked" : "",
        name: one ? `${GROUP_WORD} of ${keys.length}` : many ? `${keys.length} selected` : nameOf(keys[0]),
      };
    },
  };

  // ---------- the tool pill

  function buildToolbar() {
    const ro = D.readOnly;
    const btn = (t, spec, extra = "") => {
      const draws = t !== "select" && t !== "hand";
      const tip = ro && draws ? RO_TIP : `${spec.label}  ${K(spec.key)}`;
      return `<button type="button" class="icon-btn" data-tool="${t}" aria-pressed="false" aria-label="${spec.label}" data-tip="${tip}" data-tip-pos="top"${ro && draws ? ' aria-disabled="true"' : ""}${extra}>${icon(spec.icon, 17)}</button>`;
    };
    const sh = SHAPES[E.shape];
    bar.innerHTML = btn("select", TOOLS.select) + btn("hand", TOOLS.hand) + '<span class="sep" aria-hidden="true"></span>'
      + btn("text", TOOLS.text) + btn("artboard", TOOLS.artboard) + btn("sticky", TOOLS.sticky) + btn("pen", TOOLS.pen)
      + `<span class="shape-group">${btn("shape", sh)}<button type="button" class="icon-btn shape-more" aria-label="Shapes" aria-haspopup="menu" aria-expanded="false"${ro ? ' aria-disabled="true"' : ""}>${icon("down", 12)}</button></span>`
      + '<span class="sep" aria-hidden="true"></span>'
      + `<button type="button" class="text-btn ask" data-tip="Ask your agent about this design" data-tip-pos="top">${icon("sparkle", 15)}Ask agent</button>`;
    if (!ro) addToolsToggle(bar);
    if (D.pictures) { const s = bar.querySelector('[data-tool="sticky"]'); s.parentNode.insertBefore(D.pictures.button(), s.nextSibling); }
    bar.hidden = false;
    bar.classList.add("design-tools");
    for (const b of bar.querySelectorAll("[data-tool]")) {
      const t = () => (b.dataset.tool === "shape" ? E.shape : b.dataset.tool);
      // Clicked with a pointer, the keyboard goes back to the design: Space pans and Enter edits there, not on the button.
      b.addEventListener("click", (e) => {
        if (b.getAttribute("aria-disabled") === "true") return;
        if (e.detail) stage.focus({ preventScroll: true });
        // On a phone the bar has no Select button (a finger pans and taps anyway): a tool tapped again puts it down.
        if (E.tool === t() && b.getAttribute("aria-pressed") === "true" && matchMedia("(hover: none) and (pointer: coarse)").matches) { setTool("select"); return; }
        setTool(t(), false);
      });
      b.addEventListener("dblclick", () => { if (b.getAttribute("aria-disabled") !== "true") setTool(t(), true); });
    }
    bar.querySelector(".ask").addEventListener("click", () => askAgent());
    bar.querySelector(".shape-more").addEventListener("click", (e) => {
      if (ro) return;
      openMenu(e.currentTarget, Object.entries(SHAPES).map(([k, s]) => ({
        label: s.label, icon: s.icon, hint: K(s.key), checked: k === E.shape, onSelect: () => setTool(k),
      })), { align: "left" });
    });
    setTool("select");
  }

  // A phone turned back upright hides the drawing tools (artifact.css): one picked while it lay on its side goes too,
  // or a finger would draw with a tool that can't be seen.
  const phoneTools = window.matchMedia?.("(max-width: 640px) and (hover: none)");
  phoneTools?.addEventListener?.("change", (m) => { if (m.matches && !E.editing && E.tool !== "select" && E.tool !== "hand") setTool("select"); });
  function setTool(t, held = false) {
    const draws = t !== "select" && t !== "hand";
    if (D.readOnly && draws) { toast(RO_TIP); return; }
    if (E.editing) finishEdit();
    if (SHAPES[t]) { E.shape = t; store("oa-shape", t); }
    E.tool = t;
    E.held = held && draws;
    for (const b of bar.querySelectorAll("[data-tool]")) {
      const on = b.dataset.tool === t || (b.dataset.tool === "shape" && !!SHAPES[t]);
      b.setAttribute("aria-pressed", String(on));
      b.classList.toggle("held", on && E.held);
    }
    const sb = bar.querySelector('[data-tool="shape"]');
    if (sb) {
      const s = SHAPES[E.shape];
      sb.innerHTML = icon(s.icon, 17);
      sb.setAttribute("aria-label", s.label);
      if (!D.readOnly) sb.dataset.tip = `${s.label}  ${K(s.key)}`;
    }
    stage.dataset.tool = t;
    stage.classList.toggle("hand", t === "hand");
  }

  D.pictures = D.exporting ? null : initPictures(D, { boardAt, select: setSel, boxes: () => allKeysOnPage().filter((k) => !/^(line|arrow)$/.test(itemOf(k)?.kind || "")).map(boundsOf).filter(Boolean) });
  buildToolbar();

  return {
    labelDown, boardMenu, rename, walk, typing: () => !!E.editing,
    // A contextmenu on a board's name: through the pan gesture, so a right-drag from there opens no menu.
    contextMenu: (e, opts) => panner.menu(e, opts),
    framePointer,
    // The wheel moved the view: a right press held meanwhile (a two-finger press on a trackpad) has panned.
    scrolled: () => panner.scrolled(),
    // What is under a canvas point: {board} (its edge or inside), {note}, or null.
    hit(w) {
      const h = hitTest(w);
      if (!h) return null;
      if (h.content) return { board: h.content };
      return keyType(h.key) === "board" ? { board: keyName(h.key) } : { note: keyName(h.key) };
    },
    // A finger in comment mode: it pans when it moves, and onTap() runs when it lifts where it was.
    panTap(e, onTap) {
      touchPan(e, onTap);
    },
    rendered() { renderOverlay(); },
    dragging: () => !!E.act,
    insideReady,
    finishTyping() { if (E.editing) finishEdit(); },
    // What finishing would save of the words being typed, with the typing left open.
    typedOps() {
      const ed = E.editing, text = ed?.ta.value.replace(/\s+$/, "");
      if (!text?.trim()) return null;
      if (ed.isNew) return [{ op: "note.add", id: (ed.newId ||= newNoteId()), note: { ...ed.note, text } }];
      return S.data.notes[ed.id] && text !== (ed.note.text || "").replace(/\s+$/, "") ? [{ op: "note.update", id: ed.id, set: { text }, was: { text: ed.note.text || "" } }] : null;
    },
    viewChanged() { if (E.sel.size) renderOverlay(false); },
    pageChanged() {
      if (E.editing) finishEdit();
      if (E.act) { const a = E.act; E.act = null; a.cancel?.(); }
      E.sel = new Set();
      hideBar();
      marks.replaceChildren();
    },
    cancel() { if (E.act) { const a = E.act; E.act = null; try { stage.releasePointerCapture(a.id); } catch {} } },
    selection: () => [...E.sel],
    select: (keys) => { if (keys.length) D.inside?.exit(); setSel(keys); },
    firstBoard,
    boundsOf,
  };
}
