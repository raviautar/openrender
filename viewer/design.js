// OpenRender design canvas: reads a design's canvas.json and its board files and draws one page at a time,
// with its boards at their places, its notes, titles and arrows, and pan and zoom. It stays live: when the
// canvas changes it draws what changed (keeping the view), and a changed board reloads only its frame.
// People edit it too (edit.js): every edit is a list of canvas ops (canvas-ops.js), shown at once and sent to
// the server, which applies them to the latest canvas.json, so an agent's edits and theirs both land.
//
// canvas.json, as this canvas reads it:
//   pages      [{id, name}]                              in order; the first is where a board without a page sits
//   boards     {"<file>.dc.html": {page, x, y, w, h, radius, title, is_interactive?, locked?, handmade?}}
//   order      ["<file>.dc.html", ...]                   stacking order of the boards
//   notes      {"<id>": note}                             see notes.js for the kinds
//   noteOrder  ["<id>", ...]                              stacking order of the notes
//   launch     {page}                                     the page to open first
//   title      the canvas's name
//
// Speed: only boards in or near the view keep a live frame, nearest first and a few at a time. A board smaller
// than that shows its thumbnail (taken by the server, lib/thumbs.mjs) or, before there is one, a plain box in its
// background colour. Without a browser on the server to take thumbnails, boards in view get live frames a few at
// a time once the canvas rests. Pan and zoom move two layers (the canvas and the board names) and do the rest
// once per frame. ?perf shows the numbers.

import { icon, typeMark, esc, decoded, toast, confirmDialog, openMenu, menuOpen, SHOWN_VERSION, artifactFileUrl, artifactReadUrl, fontsIn } from "./ui.js";
import { statusOf } from "./threads.js";
import { applyOps, invertOps, normalize, randomId, pageOfItem, duplicatePageOps, changedBy, withWas, shownOn } from "./canvas-ops.js";
import { initPageList } from "./page-list.js";
import { textHash } from "./board-source.js";
import { drawNote, place, noteBox, kindOf } from "./notes.js";
import { initEdit } from "./edit.js";
import { followOps, isLine, shownEnds } from "./connectors.js";
import { applyEdits, followsOn, undoOp, withoutGone } from "./canvas-undo.js";
import { rightPress } from "./pan.js";
import { wheelZoom, zoomFor, recentred } from "./view.js";
import { pinchGesture, noPageZoom } from "./pinch.js";
import { textFrom, isLater } from "./save-wait.js";
import { initInspect } from "./inspect.js";
import { pressed, guidesOn, setGuides, K } from "./keys.js";
import { initKeyboard } from "./keyboard.js";
import { inRows } from "./walk.js";
import { createDesignSave } from "./design-save.js";
import { bindSaveQueue, saveNotice } from "./save-queue.js";
import { initPlay, playTarget as playTargetOf, playMenuItems, boardNamed, readingOrder } from "./play.js";
import { initLinkArrows } from "./link-arrows.js";
import { tellWhere, boardsInView } from "./design-where.js";
import { initMinimap } from "./minimap.js";
import { later } from "./later.js";

// What of the page comes after its first look (viewer/later.js).
export const parts = { comments: later("./comments.js"), panel: later("./panel.js"), versions: later("./versions.js"), find: later("./find-design.js") };

const $ = (s) => document.querySelector(s);
const stage = $("#stage"), world = $("#world"), labelsEl = $("#labels");

const MIN_Z = 0.01, MAX_Z = 8;
// Boards that load at the same time: Chrome keeps 6 connections per host, so 4 leaves room. The hosted site answers over
// one connection (h2) and each board is a trip there and back: eight in view go together, not in two rounds.
const LOAD_AT_ONCE = /^h[23]/.test(performance.getEntriesByType("navigation")[0]?.nextHopProtocol || "") ? 8 : 4;
const NOTE_Z = 100000;          // notes stack above every board
const LIVE_PX = 20;             // a board narrower than this on screen gets no live frame...
const DROP_PX = 12;             // ...and one narrower than this loses it
const THUMB_LIVE_PX = 160;      // the same for a board with a thumbnail: the picture is enough below this
const THUMB_DROP_PX = 120;
const IDLE_PX = 3;              // a board in view without a picture, this wide, gets a frame once the canvas rests
const IDLE_MAX = 60;            // ...up to this many live frames
const IDLE_MS = 600;
const THUMBS_SLOW_MS = 1500;    // the pictures not answered by then (a hosted site's first open): fill without them
const NEAR = 0.5, FAR = 1.5;    // load within half a view of the edges, unload beyond one and a half
const CLIENT = "tab-" + randomId(8);
// ?export: the page as a picture for lib/export.mjs: every board live, no bars, fitted to the window.
const EXPORTING = new URLSearchParams(location.search).has("export");
// ?export=<w>x<h>: the size of the picture. Chrome opens the page in a lower window than it was asked for and makes it that
// size only for the picture, when the page has been fitted already.
const [EXPORT_W, EXPORT_H] = (new URLSearchParams(location.search).get("export") || "").split("x").map(Number);

const S = {
  a: null, readOnly: true, index: "", boardDir: "",
  server: null,                 // the canvas as last read from the server
  data: null,                   // that, plus the edits sent and not yet answered
  shown: null,                  // what is drawn: data, or data plus an edit in progress (a drag)
  previewOps: null,
  rev: null, ackSeq: 0,
  pending: [],                  // edit batches not yet answered by the server, oldest first (design-save.js)
  waiting: new Set(),           // board files written by an unanswered batch: not loaded until it lands
  undo: [], redo: [],
  pageId: null,
  z: 1, tx: 0, ty: 0, lz: null, // lz: the zoom the board names were laid out for
  views: {},                    // the view per page, kept while the page is open
  items: new Map(),             // file -> {file, b, key, el, label, frame, loading, playing}
  boardsOnPage: [],             // the items, in stacking order
  notes: new Map(),             // id -> {el, key}
  hideNote: null,               // a note being edited (its text field stands in for it)
  frames: new Map(),            // frame window -> item, for the board's "ready"
  queue: [], active: 0, loadToken: 0,
  bg: {},                       // board file -> background colour: read by the server, then from the board itself
  thumbs: {},                   // board file -> thumbnail url
  thumbsAvailable: null,        // whether the server takes thumbnails (null: not asked yet)
  idle: false,                  // the view has rested for IDLE_MS
  openPics: null,               // the view a first open on a row put (viewOn): its boards with a picture stay pictures until he moves
  thumbsFor: null,              // the page whose pictures the server last answered
  thumbsSlow: false,            // this page's pictures were asked for THUMBS_SLOW_MS ago and haven't come
  scripted: {},                 // board file -> true: it runs code of its own (its name strip gets ↻)
};

// What comments.js and artifact.js plug in: hooks.ask(keys, or the words to start with), hooks.comment(key); and listeners for the view
// and for each render.
export const hooks = {};
const listeners = { view: [], render: [], frame: [], undo: [], tweaks: [] };
export function on(name, fn) { (listeners[name] ||= []).push(fn); }
const fire = (name, ...args) => { for (const fn of listeners[name] || []) { try { fn(...args); } catch (e) { console.error(e); } } };

let E = null;                   // the editor
let arrows = null;              // the links between artboards, drawn (link-arrows.js)
let P = null;                   // play mode (play.js)
let save = null;                // edits on their way (design-save.js)
let where = null;               // the page and the boards he has in view, told to the server for his agent (design-where.js)
let mini = null;                // the page's boards small, and the view as a frame, in the corner (minimap.js)

// ---------- start

export async function startDesign(artifact, { hosted = false } = {}) {
  noPageZoom();   // first, so a pinch while it loads doesn't zoom the page (pinch.js)
  S.a = artifact;
  S.readOnly = !!artifact.readOnly;
  stage.classList.toggle("ro", S.readOnly);      // (no grip on the names: nothing moves)
  S.index = artifact.index || "project/canvas.json";
  S.boardDir = S.index.includes("/") ? S.index.slice(0, S.index.lastIndexOf("/") + 1) : "";
  $("#zoom").hidden = false;
  $("#pages").hidden = false;
  $("#play-btn").hidden = false;
  // A version shown read-only: its boards live, no pictures (those are of the boards as they are now).
  if (EXPORTING || SHOWN_VERSION) S.thumbsAvailable = false;
  let back = null;
  if (!S.readOnly && !EXPORTING && !SHOWN_VERSION) {
    const notice = saveNotice(toast, () => save.Q);
    save = createDesignSave({
      S, id: S.a.id, client: CLIENT, toast, commit, dropped: (meta) => { dropBatch(meta); fire("undo"); }, onState: notice,
      reload: async () => { if (S.data) await reloadData(); },
      read: async (file, ms) => (await boardHtmls([file], { there: true, ms }))[file] ?? null,
      saved(files) { keepHistory(); for (const f of files) boardAsSaved(f); if (S.data) scheduleLive(); },
      asks: (f) => (api.frameReady(f) ? frameAsks(f) : NaN), wrote: ownBoards,
    });
    Object.defineProperty(S, "pending", { get: () => save.Q.pending, configurable: true });
    Object.assign(api, { writeBoard: save.writeBoard, boardText: save.boardText, keepWords: save.keepWords });
    on("select", save.selected);
    back = await save.start();
    where = tellWhere({ id: S.a.id, now: () => (S.pageId ? { page: S.pageId, ...boardsInView(S.boardsOnPage.filter(Boolean).map((it) => ({ file: it.file, x: it.b.x, y: it.b.y, w: it.b.w, h: it.b.h })), { z: S.z, tx: S.tx, ty: S.ty, w: stage.clientWidth, h: stage.clientHeight }) } : null) });
  }
  const waits = EXPORTING || SHOWN_VERSION ? null : waitsFor(S.a);
  // What its artboards hold as it opens, asked for before any is drawn: one written later is drawn again.
  if (hosted) boardsWritten(); else notRead = true;
  // (Said also when the design can't be read now: what was refused isn't kept any more.)
  try { await Promise.all([loadData(), loadBackgrounds()]); } catch (e) { if (back) save.say(back); throw e; }
  S.openAt = waitingSpot(await waits, S.a.openedAt);
  if (S.openAt) setTimeout(() => { S.openAt = null; }, 8000);      // (the fonts' second look keeps it; later opens don't)
  E = initEdit(api);
  api.inside = initInspect(api, { readOnly: S.readOnly });
  E.insideReady();
  arrows = initLinkArrows(api, on);
  api.E = E;
  // After the editor's own (inspect.js): the words being typed in an artboard are in the queue by then.
  if (save) bindSaveQueue(save.Q, { before: () => { E.finishTyping(); PL?.finishTyping(); }, draft: () => [...(E.typedOps() || []), ...(PL?.typedOps() || [])] });
  if (!EXPORTING) keyboard();
  if (!S.readOnly && !EXPORTING) restoreHistory().catch(() => {});
  bindUi();
  P = initPlay(api);
  if (new URLSearchParams(location.search).has("perf")) startPerf();
  window.addEventListener("hashchange", () => fromHash(false));
  if (!EXPORTING && !SHOWN_VERSION) restoreViews();
  if (SHOWN_VERSION) viewFromAddress();
  fromHash(true);
  if (back) save.say(back);
}

async function fetchCanvas() {
  const res = await fetch(artifactReadUrl(S.a.id, "canvas"));
  if (!res.ok) throw new Error("OpenRender couldn't read the design. Reload the page to try again.");
  return res.json();
}

async function loadData() {
  let j = await fetchCanvas();
  for (let i = 0; i < 5 && j.seq < S.ackSeq; i++) j = await fetchCanvas();      // (read before an edit of ours that is in by now)
  S.server = normalize(j.canvas);
  S.rev = j.rev;
  rebuildData();
}

function fileUrl(rel) {
  return artifactFileUrl(S.a.id, rel);
}

function boardUrl(file) {
  return fileUrl(S.boardDir + file);
}

// Each board's background colour, for the plain box that stands in for a board too small to draw.
async function loadBackgrounds() {
  if (SHOWN_VERSION) return;
  try {
    const res = await fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/canvas/backgrounds`);
    if (!res.ok) return;
    Object.assign(S.bg, await res.json());
    for (const f of Object.keys(S.shown?.boards || {})) if (!(f in S.bg)) S.bg[f] = "#fff";
    for (const it of S.items.values()) it.el.style.background = S.bg[it.file] || "#fff";
  } catch {}
}

// #page-<id> opens a page; #artboard-<file> opens the page a board is on and centres it.
function fromHash(first) {
  const h = decoded(location.hash || "");
  const played = P && playTargetOf(location.hash, S.shown.boards);
  if (played) {
    if (S.pageId !== pageOf(S.shown.boards[played]) || first) go(pageOf(S.shown.boards[played]), false, true);
    P.show(played);
    return;
  }
  P?.close();
  let m = h.match(/^#page-(.+)$/);
  if (m) return go(m[1], false);
  // A comment or the chat: comments.js and chat.js open them; the canvas shows the first page meanwhile.
  if (/^#(comment-.+|chat)$/.test(h)) { if (first || !S.pageId) go(null, false, true); return; }
  m = h.match(/^#artboard-(.+)$/);
  if (m) {
    const boards = S.shown.boards;
    const file = boards[m[1]] ? m[1] : boards[m[1] + ".dc.html"] ? m[1] + ".dc.html" : null;
    if (file) {
      go(pageOf(boards[file]), false, true);
      showBoard(file);
      return;
    }
  }
  if (first || !S.pageId) go(first && S.openAt ? S.openAt.page : null, false);
}

// The page a design opens on: its launch page, unless nothing is on it and another page has something (an agent
// that drew on pages of its own leaves the first, empty page as the launch page).
function firstPage(pages) {
  const launch = pages.find((p) => p.id === S.shown.launch?.page) || pages[0];
  const filled = (p) => boardsFor(p.id).length > 0 || Object.values(S.shown.notes || {}).some((n) => pageOf(n) === p.id);
  return !launch || filled(launch) ? launch : pages.find(filled) || launch;
}

function go(pageId, push = true, keepHash = false) {
  const pages = S.shown.pages;
  const page = pages.find((p) => p.id === pageId) || firstPage(pages);
  if (!page) { showPage(null); return; }
  if (!keepHash) {
    const hash = `#page-${page.id}`;
    if (location.hash !== hash) {
      if (push) history.pushState(null, "", hash); else history.replaceState(null, "", hash);
    }
  }
  if (S.pageId !== page.id) showPage(page);
}

// Centre a board, at a zoom that shows it whole, and mark it for a moment.
function showBoard(file) {
  const it = S.items.get(file);
  if (!it) return;
  const { b } = it;
  const vw = stage.clientWidth, vh = stage.clientHeight;
  const z = zoomFor(b.w, b.h, vw, vh, 80, 1, MIN_Z);
  setView(z, vw / 2 - (b.x + b.w / 2) * z, vh / 2 - (b.y + b.h / 2) * z);
  it.el.classList.remove("flash");
  void it.el.offsetWidth;
  it.el.classList.add("flash");
}

// ---------- a page

const pageOf = (item) => pageOfItem(S.shown, item);

function boardsFor(pageId, c = S.shown) {
  const boards = c.boards;
  const order = c.order.filter((f) => boards[f]);
  const seen = new Set(order);
  return order.concat(Object.keys(boards).filter((f) => !seen.has(f)))
    .filter((f) => pageOfItem(c, boards[f]) === pageId)
    .map((file) => ({ file, b: boards[file] }));
}

function showPage(page) {
  if (S.pageId) S.views[S.pageId] = { z: S.z, tx: S.tx, ty: S.ty, ...sizeNow() };
  S.pageId = page?.id ?? null;
  S.openPics = null;
  world.replaceChildren();
  labelsEl.replaceChildren();
  S.frames.clear();
  S.items.clear();
  S.notes.clear();
  S.boardsOnPage = [];
  S.queue = [];
  S.active = 0;
  S.loadToken++;
  S.lz = null;
  E?.pageChanged();
  fire("page");
  render();
  if (!page) return;

  const saved = S.views[page.id] && recentred(S.views[page.id], sizeNow());
  if (saved) setView(saved.z, saved.tx, saved.ty, true);
  // A view kept from before, on a spot where nothing is any more (moved meanwhile, another window size): fitted.
  if (saved && !somethingInView()) openView();
  else if (!saved) {
    openView();
    // Text sizes the notes, so fit again once the note font is in, unless the view was moved meanwhile.
    const first = { z: S.z, tx: S.tx, ty: S.ty };
    fontsIn().then(() => {
      if (S.pageId === page.id && S.z === first.z && S.tx === first.tx && S.ty === first.ty) openView();
    });
  }
  // Board names are cut to fit by measuring them, so measure again once the font is in.
  fontsIn().then(() => {
    if (S.pageId !== page.id) return;
    for (const { label } of S.boardsOnPage) label._room = label._iconW = undefined;
    S.lz = null;
    frame();
  });
  scheduleLive(0);
  loadThumbs(page.id);
  performance.mark?.("oa-page-shown");
}

// Draw what S.shown holds for the current page: boards, notes, names, the page list, the editor's marks.
function render() {
  const page = S.shown.pages.find((p) => p.id === S.pageId);
  // Where the open page sits in the list, so a page that goes (deleted, undone) gives way to its neighbour.
  if (page) S.pageAt = S.shown.pages.indexOf(page);
  // A drag, resize or drawing shows on every pointer move: only what moves is drawn then; the page list, the
  // empty state and Play's target catch up when it lands (commit or cancel render again without it).
  const moving = !!S.previewOps;
  $("#page-name").textContent = page ? page.name : "No pages";
  if (!moving) renderPageList();
  if (page) {
    syncBoards();
    syncNotes();
  }
  S.lz = null;
  frame(true);
  scheduleLive(0);
  if (!moving) { updateEmpty(); syncPlay(); }
  E?.rendered();
  fire("render", { moving });
}

// Boards on the current page: new ones are made, moved ones are moved, gone ones are removed. A board
// that stays keeps its frame (moving a frame in the page would reload it), so stacking is by z-index.
function syncBoards() {
  const want = boardsFor(S.pageId);
  const keep = new Set();
  want.forEach(({ file, b }, i) => {
    keep.add(file);
    const key = JSON.stringify(b);
    let it = S.items.get(file);
    if (!it) {
      const el = document.createElement("div");
      el.className = "board";
      el.dataset.file = file;
      world.append(el);
      it = { file, b, key: null, el, label: null, frame: null, loading: false };
      S.items.set(file, it);
    }
    if (it.key !== key) {
      if (it.frame && (it.b.w !== b.w || it.b.h !== b.h)) {
        it.frame.width = b.w;
        it.frame.height = b.h;
      }
      const labelChanged = !it.label || it.b.title !== b.title || !!it.b.is_interactive !== !!b.is_interactive || !!it.b.locked !== !!b.locked;
      it.b = b;
      it.key = key;
      place(it.el, b.x, b.y, b.w, b.h);
      it.el.style.borderRadius = (b.radius ?? 0) + "px";
      it.el.style.background = S.bg[file] || "#fff";
      if (labelChanged) {
        const label = makeLabel(file, b);
        if (it.label) it.label.replaceWith(label); else labelsEl.append(label);
        it.label = label;
      }
      if (it.frame) it.frame.title = b.title || file;
      showThumb(it);
    }
    it.el.style.zIndex = String(i + 1);
  });
  for (const [file, it] of S.items) {
    if (keep.has(file)) continue;
    unload(it);
    it.el.remove();
    it.label?.remove();
    S.items.delete(file);
  }
  S.boardsOnPage = want.map((w) => S.items.get(w.file));
  mini?.draw();
}

// Notes on the current page, redrawn only when they change.
function syncNotes() {
  const notes = S.shown.notes;
  const nOrder = S.shown.noteOrder.filter((k) => notes[k]);
  const nSeen = new Set(nOrder);
  const keep = new Set();
  // A stuck line is drawn after the notes, so its ends can stop at the edges of what they stick to.
  const ids = nOrder.concat(Object.keys(notes).filter((k) => !nSeen.has(k)));
  const stuck = (n) => isLine(n) && (n.from || n.to);
  const boxOf = (k) => {
    if (k.startsWith("b:")) { const b = S.shown.boards[k.slice(2)]; return b && pageOf(b) === S.pageId ? b : null; }
    const m = notes[k.slice(2)];
    return m && pageOf(m) === S.pageId ? noteBox(m, S.notes.get(k.slice(2))?.el || null) : null;
  };
  const z = new Map(ids.map((id, j) => [id, j]));
  for (const id of ids.filter((k) => !stuck(notes[k])).concat(ids.filter((k) => stuck(notes[k])))) {
    const n0 = notes[id];
    if (!n0 || pageOf(n0) !== S.pageId) continue;
    const n = stuck(n0) ? { ...n0, ...shownEnds(n0, boxOf) } : n0;
    const key = JSON.stringify(n);
    let d = S.notes.get(id);
    if (!d || d.key !== key) {
      const el = drawNote(id, n, (src) => artifactFileUrl(S.a.id, src));
      if (!el) { d?.el.remove(); S.notes.delete(id); continue; }
      el.dataset.note = id;
      if (d) d.el.replaceWith(el); else world.append(el);
      d = { el, key };
      S.notes.set(id, d);
    }
    d.el.style.zIndex = String(NOTE_Z + z.get(id));
    d.el.style.visibility = id === S.hideNote ? "hidden" : "";
    keep.add(id);
  }
  for (const [id, d] of S.notes) if (!keep.has(id)) { d.el.remove(); S.notes.delete(id); }
}

// ---------- empty states

function updateEmpty() {
  const el = $("#empty");
  const nothingHere = !S.boardsOnPage.length && !S.notes.size && !!S.pageId;
  el.hidden = !nothingHere;
  if (!nothingHere) return;
  const anything = Object.keys(S.shown.boards).length || Object.keys(S.shown.notes).length;
  el.classList.toggle("plain", !!anything);
  const draw = S.readOnly ? "" : "<p>Draw with the tools below, or ask your agent to build it.</p>";
  // A first artboard in one click, typing in its heading at once.
  const first = S.readOnly || !E ? "" : `<div class="first-boards" role="group" aria-label="Start with an artboard">${FIRST_BOARDS.map((f, i) => {
    const k = 22 / Math.max(f.w, f.h);
    return `<button type="button" data-i="${i}"><span class="fb-shape" style="width:${Math.round(f.w * k)}px;height:${Math.round(f.h * k)}px"></span><span class="fb-name">${f.title}</span><span class="fb-size">${f.w} × ${f.h}</span></button>`;
  }).join("")}</div>`;
  el.innerHTML = anything
    ? `<div class="card"><p>Nothing on this page yet.</p>${draw}</div>`
    : `<div class="card">${typeMark("design", 40, 22)}<h2>This design is empty</h2>${first}${draw}
        <p class="how-connect">No agent connected yet? Claude Code has an OpenRender plugin. Any other agent can start with <code>openrender help</code> in a terminal.</p></div>`;
  for (const btn of el.querySelectorAll(".first-boards button")) btn.addEventListener("click", (e) => E?.firstBoard(FIRST_BOARDS[btn.dataset.i], e));
  if (!anything) onHosted.then((h) => { if (h) connectHere(el); });
}
// (A4 at 96 px to the inch, as a doc's page)
const FIRST_BOARDS = [
  { title: "Desktop", w: 1440, h: 1024 }, { title: "Phone", w: 390, h: 844 }, { title: "Square", w: 1080, h: 1080 }, { title: "A4", w: 794, h: 1123 },
];

// On the hosted site there's no shell or plugin to point at: the agent connects with a token from Connect your agent.
const onHosted = fetch("/api/info").then((r) => r.json()).then((i) => !!i.hosted).catch(() => false);
function connectHere(el) {
  const how = el.querySelector(".card code")?.closest("p");
  if (how) how.innerHTML = `No agent connected yet? <a href="/connect">Connect your agent</a> and it builds right here.`;
}

// ---------- board names: the board's title above it, at a size that does not change with the zoom

function makeLabel(file, b) {
  const el = document.createElement("div");
  el.className = "board-label" + (b.locked ? " locked" : "");
  el.dataset.file = file;
  el.title = b.title || file;
  // As on Claude: a prototype (is_interactive) shows download, reload, play and full window; a static board expand
  // and download (and reload when it runs code of its own). Our board menu comes last.
  const btn = (act, ic, label) => `<button type="button" class="dl" data-act="${act}" aria-label="${label}" title="${label}" tabindex="-1">${icon(ic, 14)}</button>`;
  el.innerHTML = '<span class="name"></span><span class="icon">'
    + (b.locked ? `<span class="lock" title="Locked">${icon("lock", 12)}</span>` : "")
    + (b.is_interactive
      ? btn("export", "download", "Download as PNG") + btn("reload", "refresh", "Restart") + btn("play", "play", "Play") + btn("open", "expand", "Open full window")
      : btn("open", "expand", "Open full window") + btn("export", "download", "Download as PNG") + (S.scripted[file] ? btn("reload", "refresh", "Restart") : ""))
    + `<button type="button" class="more" data-act="menu" aria-label="Artboard options" tabindex="-1">${icon("more", 15)}</button></span>`;
  el._name = el.firstChild.textContent = b.title || file.replace(/\.dc\.html$/, "");
  el.addEventListener("pointerdown", (e) => {
    // A right press pans from the name's buttons too; a left one is theirs.
    if (e.target.closest("input") || (e.target.closest("button") && !rightPress(e))) return;
    E.labelDown(e, file);
  });
  el.addEventListener("click", (e) => {
    const act = e.target.closest("button")?.dataset.act;
    if (act === "play") P.open(file, { fill: false });
    else if (act === "open") P.open(file, { fill: true });
    else if (act === "menu") E.boardMenu(file, e.target.closest("button"));
    else if (act === "export") hooks.exportBoard?.(file);
    else if (act === "reload") { const it = S.items.get(file); if (it) { if (it.frame) reloadFrame(it); else { comeBack(it); load(it, S.loadToken); } toast("Restarted"); } }
  });
  el.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) E.rename(file); });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); E.contextMenu(e, { board: file }); });
  return el;
}

// The names layer moves with the view as a whole; each name is placed again only when the zoom changes.
function placeLabels() {
  const shown = [];
  // Zoomed out, a name grows taller than the gap above its board and runs into a title sitting there: the title
  // says what is where, so the name gives way (at 100% and closer they don't meet).
  const titles = S.z < 1 ? Object.entries(S.shown?.notes || {})
    .filter(([, n]) => n && kindOf(n) === "title1" && pageOf(n) === S.pageId)
    .map(([id, n]) => noteBox(n, S.notes.get(id)?.el || null)) : [];
  const underTitle = (b) => {
    const top = b.y - 27 / S.z;
    return titles.some((t) => t.x < b.x + b.w && t.x + t.w > b.x && t.y < b.y && t.y + t.h > top);
  };
  for (const { b, label } of S.boardsOnPage) {
    const w = b.w * S.z;
    // Too narrow on screen for even the start of a name: none (zoomed far out, the page's titles say what is where).
    // From about 44 px a name shows cut short ("3.11 De…"), so at fit over a row or two of phones each still says which.
    if (w < LABEL_MIN_W || underTitle(b)) { if (label.style.display !== "none") label.style.display = "none"; continue; }
    label.style.display = "";
    label.style.transform = `translate(${b.x * S.z}px, ${b.y * S.z - 27}px)`;
    label.style.width = w + "px";
    shown.push([label, w]);
  }
  // Icons to measure (a page just opened, fonts loaded, a board got its reload icon): all written, then all read, so
  // the page is laid out once, not once per board.
  const fresh = shown.filter(([l]) => l._iconW == null || l._iconN !== l.lastChild.childElementCount);
  for (const [l] of fresh) l.classList.remove("tight");
  for (const [l] of fresh) { l._iconW = l.lastChild.getBoundingClientRect().width; l._iconN = l.lastChild.childElementCount; l._room = null; }
  for (const [l, w] of shown) fitName(l, w);
}

// A name too long for its board is cut to the longest start that fits, followed by "..."; one that fits is
// shown whole. A board too narrow on screen for its icons and a readable name (zoomed out) shows the name alone: the
// icons would cover the titles above and squeeze the name to "...". Its menu is still on a right-click.
const MIN_NAME = 72, LABEL_MIN_W = 44;
const measure = document.createElement("canvas").getContext("2d");
const LABEL_FONT = '400 13px "Public Sans", system-ui, sans-serif';
const LABEL_GAP = 8, LABEL_PAD = 4, LABEL_SPACING = "0.2px";   // keep in step with .board-label in artifact.css
function fitName(label, w) {
  // Measured again when its icons change (a board gets its reload icon once it has loaded).
  const n = label.lastChild.childElementCount;
  if (label._iconW == null || label._iconN !== n) {
    label.classList.remove("tight");
    label._iconW = label.lastChild.getBoundingClientRect().width;
    label._iconN = n;
    label._room = null;
  }
  const tight = w < label._iconW + LABEL_GAP + LABEL_PAD + MIN_NAME;
  label.classList.toggle("tight", tight);
  const icn = tight ? 0 : label._iconW;
  const room = Math.round((w - icn - LABEL_GAP - LABEL_PAD) * 10) / 10;
  if (label._room === room) return;
  label._room = room;
  const full = label._name;
  measure.font = LABEL_FONT;
  measure.letterSpacing = LABEL_SPACING;
  let text = full;
  if (measure.measureText(full).width > room) {
    let lo = 0, hi = full.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (measure.measureText(full.slice(0, mid) + "...").width <= room) lo = mid; else hi = mid - 1;
    }
    text = full.slice(0, lo) + "...";
  }
  label.firstChild.textContent = text;
}

// ---------- live frames: boards in or near the view, nearest the middle first

function screenBox(b) {
  return { l: b.x * S.z + S.tx, t: b.y * S.z + S.ty, r: (b.x + b.w) * S.z + S.tx, btm: (b.y + b.h) * S.z + S.ty };
}

// The stage's size, read once for a whole pass over the boards (updateLive, pump): read between the frames they add
// and remove, it would lay the page out again for each board.
let stageWH = null;
function within(b, margin) {
  const vw = stageWH ? stageWH.w : stage.clientWidth, vh = stageWH ? stageWH.h : stage.clientHeight, r = screenBox(b);
  return r.r > -vw * margin && r.l < vw * (1 + margin) && r.btm > -vh * margin && r.t < vh * (1 + margin);
}

// A board without a picture (none taken yet, or no browser to take them), once the view rests, gets a frame however
// small it is (up to IDLE_MAX, the middle of the view first), so a page whose pictures are still being taken shows its
// boards instead of empty boxes. Not before the pictures were answered or are slow to come: then most have one.
// The frame goes again once its picture is in and drawn.
const noPicture = (it) => !S.thumbs[it.file] && (S.thumbsAvailable === false || S.thumbsFor === S.pageId || S.thumbsSlow);
const idleFill = (it) => S.idle && noPicture(it);
const pictureIn = (it) => !!S.thumbs[it.file] && !!it.img?.complete && it.img.naturalWidth > 0;
const liveAt = (it) => (S.thumbs[it.file] ? THUMB_LIVE_PX : LIVE_PX);
const dropAt = (it) => (it.idleFrame && !pictureIn(it) ? IDLE_PX - 1 : S.thumbs[it.file] ? THUMB_DROP_PX : DROP_PX);
// Right after a first open on a row (viewOn), a board with a picture shows the picture until he has moved the view and it
// rests (or goes into it, which pins it): live frames there made the browser paint them again at his first pan or Fit,
// a stall of 0.1 to 0.6 s while the Mac is busy (round 22); a page opened whole has none live, as before.
// (Its picture may still be on its way then: held too, until the pictures are answered.)
const heldPicture = (it) => !!S.openPics && (!!S.thumbs[it.file] || !(S.thumbsAvailable === false || S.thumbsFor === S.pageId || S.thumbsSlow));
const wantsFrame = (it) => !it.away && (EXPORTING || it.playing || it.pinned || (it.b.w * S.z >= liveAt(it) && within(it.b, NEAR) && !heldPicture(it))
  || (idleFill(it) && it.b.w * S.z >= IDLE_PX && within(it.b, 0)));

function updateLive() {
  if (!S.pageId) return;
  stageWH = { w: stage.clientWidth, h: stage.clientHeight };
  try { updateLiveNow(); } finally { stageWH = null; }
}
function updateLiveNow() {
  const want = [];
  let live = 0;
  for (const it of S.boardsOnPage) {
    if (it.playing || it.pinned || EXPORTING) { if (!it.frame && !S.waiting.has(it.file)) want.push(it); if (it.frame) live++; continue; }
    const tiny = it.b.w * S.z < dropAt(it);
    if (it.frame && (tiny || !within(it.b, FAR) || (heldPicture(it) && pictureIn(it)))) unload(it);
    else if (!it.frame && wantsFrame(it) && !S.waiting.has(it.file)) want.push(it);
    if (it.frame) live++;
  }
  // Frames that only the resting canvas asked for: no more than IDLE_MAX in all.
  const small = (it) => !EXPORTING && !it.pinned && !it.playing && it.b.w * S.z < liveAt(it);
  let room = IDLE_MAX - live;
  for (let i = want.length - 1; i >= 0; i--) if (small(want[i]) && room-- <= 0) want.splice(i, 1);
  const cx = (stageWH.w / 2 - S.tx) / S.z, cy = (stageWH.h / 2 - S.ty) / S.z;
  // Those in view first, the middle before the edges; then those just around it.
  const d = (it) => Math.hypot(it.b.x + it.b.w / 2 - cx, it.b.y + it.b.h / 2 - cy) + (within(it.b, 0) ? 0 : 1e9);
  S.queue = want.sort((a, b) => d(a) - d(b));
  pump();
}

function pump() {
  const outer = !stageWH;
  if (outer) stageWH = { w: stage.clientWidth, h: stage.clientHeight };
  try { pumpNow(); } finally { if (outer) stageWH = null; }
}
function pumpNow() {
  const token = S.loadToken;
  while (S.active < (EXPORTING ? 64 : LOAD_AT_ONCE) && S.queue.length) {
    const it = S.queue.shift();
    if (S.items.get(it.file) !== it || it.frame || !wantsFrame(it) || S.waiting.has(it.file)) continue;
    load(it, token);
  }
}

const asks = new Map();        // file -> how often its frame was asked to load (inspect.js shownWhile)
const frameAsks = (file) => asks.get(file) || 0;
function load(it, token) {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("scrolling", "no");
  frame.setAttribute("tabindex", "-1");
  frame.title = it.b.title || it.file;
  frame.width = it.b.w;
  frame.height = it.b.h;
  S.active++;
  it.loading = true;
  it.el.classList.add("loading");
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    it.loading = false;
    if (token !== S.loadToken) return;
    S.active--;
    setTimeout(() => { it.el.classList.remove("loading"); if (it.frame === frame && it.img) it.img.hidden = true; }, 120);
    pump();
  };
  it.finish = finish;
  it.idleFrame = it.b.w * S.z < liveAt(it);
  frame.addEventListener("load", () => setTimeout(finish, 400), { once: true });
  frame.addEventListener("load", () => leftHome(it, frame));
  setTimeout(finish, 8000);
  frame.ours = true;
  asks.set(it.file, frameAsks(it.file) + 1);
  frame.src = boardUrl(it.file);
  it.el.append(frame);
  it.frame = frame;
  S.frames.set(frame.contentWindow, it);
  onItsWay(it);
}
// Its page didn't come: the artboard's picture shows until it does, where there is one.
const FRAMES = later("./frame-in.js", { first: true, plain: true });
function onItsWay(it) {
  const { frame } = it;
  it.coming = true;
  if (!EXPORTING) FRAMES().then((m) => m.askedFor(frame, () => it.frame === frame && it.coming, () => reloadFrame(it), () => {
    frame.ours = true;
    if (it.img) { it.img.hidden = false; frame.style.visibility = "hidden"; }
    return !!it.img;
  }), () => {});
}

function unload(it) {
  if (!it.frame) return;
  S.frames.delete(it.frame.contentWindow);
  it.frame.remove();
  it.frame = null;
  it.idleFrame = false;
  it.el.classList.remove("loading");
  if (it.img) it.img.hidden = false;
  if (it.loading) it.finish?.();
}

// ---------- thumbnails: a picture of the board, shown while it has no live frame

// Only the boards in view and just around it (NEAR) are asked for: the others when somebody gets there (thumbsNear), and
// once the page is left alone a few more at a time (MORE_THUMBS, from anywhere in the design), so a big design's other
// pages have theirs by the time he goes there. A big design's pictures are many and the hosted site fetches each.
const MORE_THUMBS = 3, MORE_THUMBS_MS = 6000;
let thumbTimer = null, moreTimer = null, thumbsAsk = 0, thumbsFailed = 0;
const thumbsWanted = () => S.boardsOnPage.filter((it) => (!S.thumbs[it.file] || it.oldPicture !== undefined) && within(it.b, NEAR)).map((it) => it.file);
async function loadThumbs(pageId = S.pageId, { more = 0 } = {}) {
  if (!pageId || S.thumbsAvailable === false) return;
  const ask = ++thumbsAsk;
  clearTimeout(moreTimer);
  if (S.thumbsFor !== pageId) { S.thumbsSlow = false; S.thumbsAsked = new Set(); }
  const slow = setTimeout(() => { if (ask === thumbsAsk && pageId === S.pageId && !S.thumbsSlow) { S.thumbsSlow = true; scheduleLive(0); } }, THUMBS_SLOW_MS);
  try {
    const near = pageId === S.pageId ? thumbsWanted() : [];
    for (const f of near) S.thumbsAsked.add(f);
    const res = await fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/thumbs?page=${encodeURIComponent(pageId)}&boards=${near.map(encodeURIComponent).join(",")}${more ? `&more=${more}` : ""}`);
    // The site couldn't answer just now (a 502 or 503 says so): ask again, a few times, a little later each time.
    if (!res.ok) { if (res.status >= 500 && thumbsFailed < 4 && pageId === S.pageId) thumbsSoon(2000 * 2 ** thumbsFailed++); return; }
    thumbsFailed = 0;
    const j = await res.json();
    const was = S.thumbsAvailable;
    S.thumbsAvailable = j.available;
    Object.assign(S.thumbs, j.thumbs);
    for (const it of S.items.values()) showThumb(it);
    if (pageId === S.pageId) S.thumbsFor = pageId;
    if (was !== j.available || Object.keys(j.thumbs).length) scheduleLive();
    // Pictures still being taken: ask again in a while (the hosted site has no live events to say they're done).
    if (j.pending > 0 && pageId === S.pageId) thumbsSoon(4000);
    // This page's all there: the next page's next (aheadNext), then a few more at a time.
    else if (j.left > 0 && pageId === S.pageId) moreTimer = setTimeout(aheadNext() ? thumbsAhead : thumbsMore, aheadNext() ? AHEAD_MS : MORE_THUMBS_MS);
  } catch {} finally { clearTimeout(slow); }
}

// The pages next to this one, all their pictures taken while this one is left alone (the next before the one before),
// so going on finds them there: shown at once, and no live frames loaded for boards that small. The server is only
// asked once this page's own pictures are all in and the view rests, so this page doesn't wait on them. Their
// addresses come with a look (peek, which takes nothing), and the pictures are fetched ahead into the browser's cache.
const AHEAD_MS = 1000, AHEAD_MAX = 24;
const aheadDone = new Set();      // pages whose pictures are all there (seen with a look)
function aheadNext() {
  const pages = S.shown?.pages || [], i = pages.findIndex((p) => p.id === S.pageId);
  if (i < 0) return null;
  return [pages[i + 1], pages[i - 1]].find((p) => p && !aheadDone.has(p.id) && boardsFor(p.id).length) || null;
}
let aheadFor = null;
async function thumbsAhead() {
  if (!S.pageId || S.thumbsFor !== S.pageId || S.thumbsAvailable === false) return;
  if (!S.idle || S.active > 0 || document.visibilityState === "hidden") { moreTimer = setTimeout(thumbsAhead, AHEAD_MS); return; }
  const page = aheadNext(), here = S.pageId;
  if (!page) { moreTimer = setTimeout(thumbsMore, MORE_THUMBS_MS); return; }
  const n = Math.min(AHEAD_MAX, boardsFor(page.id).length), base = `/api/artifacts/${encodeURIComponent(S.a.id)}/thumbs`;
  try {
    // From this page (its own are there): the extras are the next page's first (lib/thumbs.mjs forPage).
    if (aheadFor !== page.id) { aheadFor = page.id; await fetch(`${base}?page=${encodeURIComponent(here)}&boards=&more=${n}`); }
    const j = await (await fetch(`${base}?page=${encodeURIComponent(page.id)}&peek=1`)).json();
    if (S.pageId !== here) return;
    for (const [f, url] of Object.entries(j.thumbs || {})) if (S.thumbs[f] !== url) { S.thumbs[f] = url; const im = new Image(); im.decoding = "async"; im.src = url; }
    if (!(j.pending > 0)) { aheadDone.add(page.id); aheadFor = null; }
    moreTimer = setTimeout(aheadNext() ? thumbsAhead : thumbsMore, j.pending > 0 ? 2000 : aheadNext() ? AHEAD_MS : MORE_THUMBS_MS);
  } catch { moreTimer = setTimeout(thumbsMore, MORE_THUMBS_MS); }
}
// A few more pictures while the page is left alone: not while the view moves, frames load or the tab is hidden.
function thumbsMore() {
  if (!S.pageId || S.thumbsFor !== S.pageId) return;
  if (!S.idle || S.active > 0 || document.visibilityState === "hidden") { moreTimer = setTimeout(thumbsMore, MORE_THUMBS_MS); return; }
  loadThumbs(S.pageId, { more: MORE_THUMBS });
}
// The view came to rest: boards now in view or just around it that were never asked for are asked for.
function thumbsNear() {
  if (!S.pageId || S.thumbsFor !== S.pageId || S.thumbsAvailable === false || !S.thumbsAsked) return;
  if (thumbsWanted().some((f) => !S.thumbsAsked.has(f))) thumbsSoon(300);
}
function thumbsSoon(ms = 1200) {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => loadThumbs(), ms);
}

function showThumb(it) {
  const url = S.thumbs[it.file];
  if (!url) return;
  if (!it.img) {
    const img = document.createElement("img");
    img.className = "thumb";
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.addEventListener("load", () => { if (it.idleFrame) scheduleLive(); });   // its idle frame can go now
    it.el.prepend(img);
    it.img = img;
  }
  if (it.img.getAttribute("src") !== url) it.img.src = url;
  if (it.oldPicture !== undefined && it.oldPicture !== url) delete it.oldPicture;
  it.img.hidden = !!(it.frame && !it.loading);
  it.el.classList.add("has-thumb");
}

// A thumbnail the server just took.
export function onThumb(evt) {
  if (evt.id !== S.a?.id || !evt.file) return;
  S.thumbs[evt.file] = evt.url;
  const it = S.items.get(evt.file);
  if (it) { showThumb(it); scheduleLive(); }
}

// The artboard as its file is now. The one that shows stays until the new one is in, but nothing can be typed in it any
// more (frameReady): the words would go with it. One that is being typed in loads again after that.
const typedIn = (file) => !!api.inside?.typingIn?.(file);
function reloadFrame(it) {
  if (it.frame && !it.coming && typedIn(it.file)) { S.reloadAfterEdit = it.file; return; }
  comeBack(it);
  if (!it.frame) { scheduleLive(); return; }
  it.frame.ours = true;
  asks.set(it.file, frameAsks(it.file) + 1);
  it.frame.src = boardUrl(it.file) + "?r=" + Date.now();
  onItsWay(it);
}

function comeBack(it) {
  it.left = 0;
  if (!it.away) return;
  it.away = false;
  it.el.querySelector(".board-away")?.remove();
}

// A board's frame loads only what the page gives it; links are the shim's (dc-shim.js), and the sandbox has no forms.
// So a load the page didn't ask for is the board sending itself to another address (a meta refresh, a script): it's
// put back on its own file, and when it goes again it isn't shown until its file changes.
function leftHome(it, frame) {
  if (frame.ours) { frame.ours = false; return; }
  if (it.frame !== frame) return;
  it.left = (it.left || 0) + 1;
  if (it.left > 1) {
    it.away = true;
    unload(it);
    if (it.img) it.img.hidden = true;
    if (!it.el.querySelector(".board-away")) it.el.insertAdjacentHTML("beforeend", `<div class="board-away"><p>This board sends itself to another address, so it isn't shown here.</p><p>Its file is as it was: change it, or Restart the board.</p></div>`);
    return;
  }
  frame.ours = true;
  frame.src = boardUrl(it.file) + "?r=" + Date.now();
}

// Frames are loaded and dropped once the view rests, so a pan or a zoom never waits on a board loading.
let liveTimer = null;
function scheduleLive(rest = 150) {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(updateLive, rest);
}

// ---------- live: what changed on disk or through the API

let dataTimer = null;
export function onChange(path, evt = {}) {
  if (!S.data) return;
  if (path === S.boardDir + "tweaks.json") { fire("tweaks", evt); tweaksChanged(); return; }
  if (path === S.index || path === "" || path === S.boardDir.replace(/\/$/, "")) {
    // Our own edits are drawn already; the files they wrote reload when the server answers (a board changed from
    // inside, by inspect.js, is drawn already too).
    if (evt.client === CLIENT) { if (evt.files?.length) { thumbsSoon(); for (const f of evt.files) { pictureOld(f); if (f.startsWith(S.boardDir)) boardTimesRead?.then((t) => t.set(f.slice(S.boardDir.length), Date.now())); } } return; }
    // A version restored: the steps before it don't apply to what is there now.
    if (evt.restored) { S.undo = []; S.redo = []; fire("undo"); keepHistory(); }
    clearTimeout(dataTimer);
    dataTimer = setTimeout(reloadData, 40);
    for (const f of evt.files || []) boardFileChanged(f);
    KB?.speaker.because("Changed by someone else");
    return;
  }
  boardFileChanged(path);
}

// The tweaks changed: a picture of a board shows the old ones, so it goes (its box shows the board's colour as
// the tweaks make it now) until the new picture is in; live boards read the new ones themselves.
// The design system changed, or another was picked: live boards swap its tokens themselves (the "ds" message from
// artifact.js); pictures of boards go the same way as for tweaks.
export function systemChanged() { tweaksChanged(); }

function tweaksChanged() {
  for (const it of S.items.values()) {
    if (it.img) { it.img.remove(); it.img = null; it.el.classList.remove("has-thumb"); }
  }
  S.thumbs = {};
  loadBackgrounds();
  thumbsSoon(400);
  scheduleLive();
}

// Each artboard's file and when it was last written (GET files?times=1), read once; a board written since is now.
let boardTimesRead = null;
function boardTimes() {
  boardTimesRead ??= fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/files?times=1`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => [])
    .then((list) => new Map((Array.isArray(list) ? list : []).filter((f) => f?.path?.startsWith(S.boardDir) && Number.isFinite(f.at)).map((f) => [f.path.slice(S.boardDir.length), f.at])));
  return boardTimesRead;
}
function boardFileChanged(path) {
  if (!path.startsWith(S.boardDir) || !path.endsWith(".dc.html")) return;
  const file = path.slice(S.boardDir.length);
  boardTimesRead?.then((t) => t.set(file, Date.now()));
  thumbsSoon();          // its picture is taken again; the old one shows until the new one is in
  pictureOld(path);
  fire("boardfile", file);
  const it = S.items.get(file);
  // Words being typed in it would go with a reload: it waits until they are written (on the board as it is now).
  if (it?.frame && typedIn(file)) S.reloadAfterEdit = file;
  // (Typed or changed in it and still on its way: once that is in, so it doesn't go from the screen and come back.)
  else if (it?.frame && api.inside?.writing?.(file)) asks.set(file, frameAsks(file) + 1);
  else if (it?.frame) reloadFrame(it);
  if (P?.file === file) P.reload();
}
// An artboard this page wrote is on the server: drawn from there, after the words being typed in it, if any.
function boardAsSaved(file) {
  const it = S.items.get(file);
  if (it) reloadFrame(it);
}
// A board's file changed: its picture shows what it was until the new one is in, so a zoom keeps its live frame.
function pictureOld(path) {
  if (!path.startsWith(S.boardDir)) return;
  const it = S.items.get(path.slice(S.boardDir.length));
  if (it) it.oldPicture = S.thumbs[it.file] ?? null;
}
// The typing in an artboard is written: a reload it held back now happens (inspect.js edited).
function editWritten(file) {
  if (S.reloadAfterEdit !== file) return;
  S.reloadAfterEdit = null;
  const it = S.items.get(file);
  if (it?.frame) reloadFrame(it);
}

let reloading = false, reloadAgain = false;
async function reloadData() {
  if (reloading) { reloadAgain = true; return; }
  reloading = true;
  try {
    let tries = 0;
    do {
      reloadAgain = false;
      let j;
      try { j = await fetchCanvas(); } catch { return; }   // half written: the next change event reads it again
      // Older than an edit of ours the server has answered: read again.
      if (j.seq < S.ackSeq && tries++ < 5) { reloadAgain = true; continue; }
      // An empty page someone else fills (an agent's first board) opens on what came, unless the view was moved.
      const waiting = emptyAndUntouched();
      S.server = normalize(j.canvas);
      S.rev = j.rev;
      rebuildData();
      afterData();
      if (waiting && (S.boardsOnPage.length || S.notes.size) && !S.pending.length && !S.previewOps) openView();
      if (Object.keys(S.shown.boards).some((f) => !(f in S.bg))) loadBackgrounds();
      if (S.boardsOnPage.some((it) => !S.thumbs[it.file])) thumbsSoon();
    } while (reloadAgain);
  } finally {
    reloading = false;
  }
}

// data = what the server has, plus our edits on their way.
let lastShown = null;      // the canvas as it was before the last change: what a page or artboard that went was called
function rebuildData() {
  let d = S.server;
  for (const batch of S.pending) {
    // What of it can't land is gone from the server's copy too: the rest shows, and is saved.
    const left = batch.meta.undoing ? batch.ops : withoutGone(d, batch.ops);
    if (left.length) try { d = applyEdits(d, left, { defaultPage: S.pageId }).canvas; } catch { /* the server will say no to it too */ }
  }
  S.data = d;
  if (S.shown) lastShown = S.shown;
  S.shown = d;
}

// Something in data changed: redraw, keeping an edit in progress on top if it still applies.
// The page or the artboard he is on, deleted in another window or by an agent: said, with the way back, as docs and
// slides do. (One deleted here is still in the server's copy when the screen changes; one deleted elsewhere is gone
// from it already.)
function goneElsewhere(what) {
  toast(`${what} was deleted somewhere else. Version history has it.`, { ms: 10000, action: { label: "Version history", onClick: () => document.dispatchEvent(new CustomEvent("oa-versions")) } });
}
function afterData() {
  const before = lastShown;
  if (S.previewOps) {
    const left = withoutGone(S.data, S.previewOps);      // one of several things being dragged was deleted: the rest go on
    if (left.length) S.previewOps = left;
    try { S.shown = applyOps(S.data, S.previewOps, { defaultPage: S.pageId }).canvas; } catch { S.previewOps = null; S.shown = S.data; E?.cancel(); }
  } else S.shown = S.data;
  const elsewhere = (has) => !SHOWN_VERSION && before && !has(S.server || {});
  if (S.pageId && !S.shown.pages.some((p) => p.id === S.pageId)) {
    const gone = S.pageId, name = before?.pages?.find((p) => p.id === gone)?.name;
    S.pageId = null;
    const left = S.shown.pages;
    // The board being played went with its page: Play closes (no hash change would tell it).
    if (P?.file && !S.shown.boards[P.file]) P.close();
    go(left[Math.min(Math.max(S.pageAt ?? 0, 0), left.length - 1)]?.id ?? null, false);
    if (elsewhere((c) => c.pages?.some((p) => p.id === gone))) goneElsewhere(`“${name || "The page"}”`);
    lastShown = S.shown;
    return;
  }
  lastShown = S.shown;
  render();
  // The artboard being played, or typed or picked in, gone
  const inside = api.inside?.active ? api.inside.state?.file : null;
  for (const f of new Set([P?.file, inside].filter(Boolean))) {
    if (!S.shown.boards[f] && elsewhere((c) => !!c.boards?.[f])) { goneElsewhere(`“${before?.boards?.[f]?.title || f.replace(/\.dc\.html$/, "")}”`); break; }
  }
  if (P?.file && !S.shown.boards[P.file]) P.back();
}

// Refresh: read everything again and reload every board on the page.
// The hosted site reconnects every few seconds to catch edits made elsewhere. Redraw only when the server's copy has
// moved on, and never under an edit in progress (a sticky being typed, ours still on its way).
const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
// at: the render's updatedAt (artifact.js), when known: the canvas isn't read again while that is the one it was last
// found up to date at. A check skipped because of an edit in progress is made at the next one.
let seenAt = null;
export async function refreshIfChanged(at) {
  const busy = () => S.pending.length || S.previewOps || typing() || api.inside?.state?.dragging || api.inside?.state?.editing;
  if (busy()) return;
  if (at != null && at === seenAt) return;
  let j;
  try { j = await fetchCanvas(); } catch { return; }
  if (busy()) return;
  // The canvas changed (boards or notes added or moved by someone else): drawn as a change event would, what changed only;
  // refresh() would load every board's frame again, a flicker on all of them and what he was typing gone (round 27).
  if (j.rev !== S.rev) await reloadData();
  // A board's file written (edit_file, write_file, board.html, a reply's change) moves the render's time, not the canvas:
  // the boards whose file is another now are drawn again, each as an event would have it.
  // Not read through (a write of this page in between): the next check reads again.
  if (await boardsWritten()) seenAt = at ?? null;
}
// Each artboard's file by a hash of what it holds (files?times=1), as last read: the first read, as the design opens
// (startDesign), only learns them, and draws again those that were asked for before its answer was there: they may be
// from before what it says. What this page wrote itself is drawn already: a file that holds its own last write is never
// drawn again. notRead: they couldn't be read as the design opened, so what was written since isn't known: the first read
// that goes through draws them all again.
let boardHashes = null, ownSeq = 0, notRead = false;
export async function boardsWritten() {
  let list = null;
  const seq = ownSeq, there = new Set(asks.keys());
  try { list = await fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/files?times=1`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)); } catch {}
  // A write of this page on its way, or answered while this was read: what was read may be from before it. The next check reads again.
  if (!Array.isArray(list) || seq !== ownSeq || S.pending.length) { notRead ||= !boardHashes; return false; }
  const was = boardHashes;
  boardHashes = new Map(list.filter((f) => f?.hash).map((f) => [f.path, f.hash]));
  // (one that is new since the read before, but was asked for before this one, may have been written since)
  for (const [p, h] of boardHashes) if (was?.has(p) ? was.get(p) !== h : was ? there.has(p.slice(S.boardDir.length)) : notRead || asks.has(p.slice(S.boardDir.length))) boardFileChanged(p);
  notRead = false;
  return true;
}

// This page wrote these artboards whole (the server's answer, {path, was, hash}): each that was what the page knew it to
// hold is known as what it holds now. One someone else wrote meanwhile isn't, so the next check draws it again with both.
function ownBoards(list) {
  ownSeq++;
  for (const b of list) if (b?.path && b.hash && boardHashes && (boardHashes.get(b.path) ?? null) === (b.was ?? null)) boardHashes.set(b.path, b.hash);
}

export async function refresh() {
  const waiting = emptyAndUntouched();   // as in reloadData: an empty page someone else fills opens on what came
  S.ackSeq = 0;
  S.thumbsAvailable = null;      // the server may have been restarted with or without a browser
  S.thumbsFor = null;
  await loadData();
  const view = { z: S.z, tx: S.tx, ty: S.ty, ...sizeNow() };
  const id = S.pageId;
  S.pageId = null;
  S.views = { ...S.views, [id]: view };
  go(id, false);
  if (waiting && S.pageId === id && (S.boardsOnPage.length || S.notes.size)) openView();
}

// ---------- edits: shown at once, sent in order, undone by their inverse

// Apply ops here and send them. Returns false (and says why) when they don't apply.
// merge: a key; a commit with the same key as the last undo step, within MERGE_MS of it, joins that step (a run of
// nudges is one undo).
const MERGE_MS = 1000;
// step: the undo step an undo or redo is taking (ops are its undo.step, canvas-undo.js): its refusal says nothing here.
function commit(ops, { record = true, html = {}, label, merge = null, step = null } = {}) {
  if (S.readOnly || !ops.length) return false;
  if (!step) ops = ops.map((o) => withWas(S.data, o));       // (canvas-ops.js: words someone wrote meanwhile stay)
  let out, inverse = null;
  try {
    out = applyEdits(S.data, ops, { defaultPage: S.pageId });      // arrows keep hold of what they stick to (connectors.js)
    if (!step) ops = out.ops;
    if (record) inverse = invertOps(S.data, ops, (f) => html[f]);
  } catch (e) {
    if (!step) toast(e.message.replace(/^op \d+ \([^)]*\): /, ""), { error: true });
    if (S.previewOps) { S.previewOps = null; afterData(); }     // a drag that can't land: back to how it was, drawn whole
    return false;
  }
  S.data = out.canvas;
  const batch = { files: [...out.files.write.keys()], entry: step, undoing: !!step, kept: out.kept };
  for (const f of batch.files) S.waiting.add(f);
  save.Q.add(ops, batch);
  if (record) {
    const last = S.undo.at(-1), now = performance.now();
    // Capped well under applyOps' limit, so the whole run can be undone in one go.
    if (merge && last && !last.custom && last.merge === merge && followsOn(last.ops, inverse) && now - last.at < MERGE_MS && !S.redo.length
      && last.ops.length + ops.length <= 1000 && last.inverse.length + inverse.length <= 1000) {
      // Each part is its own save: one the server refuses leaves the step, the others can still be undone.
      batch.part = { ops, inverse };
      last.parts = [...(last.parts || [{ ops: last.ops, inverse: last.inverse }]), batch.part];
      joinParts(last);
      last.at = now;
      batch.entry = last;
    } else {
      batch.entry = { ops, inverse, label, merge, at: now, from: S.pageId };
      if (merge) batch.entry.parts = [batch.part = { ops, inverse }];
      S.undo.push(batch.entry);
      if (S.undo.length > 200) S.undo.shift();
    }
    S.redo.length = 0;
  }
  S.previewOps = null;
  afterData();
  return out;
}

function joinParts(e) {
  e.ops = e.parts.flatMap((p) => p.ops);
  e.inverse = [...e.parts].reverse().flatMap((p) => p.inverse);
}
// A save the server refused: its step leaves the undo list, or only its part of a run of nudges.
function dropBatch(batch) {
  const e = batch.entry;
  if (!e) return;
  if (batch.part && e.parts?.length > 1) { e.parts = e.parts.filter((p) => p !== batch.part); joinParts(e); return; }
  S.undo = S.undo.filter((x) => x !== e);
  S.redo = S.redo.filter((x) => x !== e);
}

// Only what the step itself did is taken back: what an agent or another tab changed since stays (canvas-undo.js).
const KEPT = "What was changed since stays as it is";
// An entry is canvas ops and their inverse, or an edit inside a board (inspect.js), which brings its own
// undo() and redo().
// Steps go one after another. A step that removes or adds a board waits for the edits inside boards being taken back
// just before it: the board's file has to be as the step left it.
let steps = Promise.resolve(), insideWrites = Promise.resolve();
const undo = () => (steps = steps.then(undoNow, undoNow));
const redo = () => (steps = steps.then(redoNow, redoNow));
const ready = (e) => (e && !e.custom && e.ops?.some((o) => /^(board|page)\./.test(o.op)) ? insideWrites : null);
async function undoNow() {
  // An edit inside an artboard still being written joins the list in a moment: it is the step to take back.
  if (api.inside?.settled) await api.inside.settled();
  await ready(S.undo.at(-1));
  const e = S.undo.pop();
  if (!e) return;
  fire("undid");      // inspect-more.js: a nudge goes on from where the board says it is
  // An edit inside a board shows its own selection there: what was selected on the design lets go.
  KB?.speaker.note(said("Undid", e.label));
  if (e.custom) { S.redo.push(e); E?.select([]); showBoardOf(e, "Undid"); dropIfRefused(e.custom.undo(), S.redo, e, S.undo); fire("undo"); keepHistory(); return; }
  const before = S.data, was = S.pageId;
  const out = !!e.inverse?.length && commit([undoOp(e.inverse, e.ops, S.pageId)], { record: false, step: e });
  if (!out) { toast("Can't undo that: it was changed since", { error: true }); fire("undo"); keepHistory(); return; }
  S.redo.push(e);
  fire("undo");
  if (out.kept.length) toast(KEPT);
  // Undoing a new or duplicated page while on it goes back to the page it was made from, not the next one along.
  const gone = !S.shown.pages.some((p) => p.id === was);
  if (gone && e.from && e.from !== was && S.shown.pages.some((p) => p.id === e.from)) go(e.from, false);
  revealChange(out.ops, before, "Undid", e.label);
}

async function redoNow() {
  if (api.inside?.settled) await api.inside.settled();
  await ready(S.redo.at(-1));
  const e = S.redo.pop();
  if (!e) return;
  fire("undid");      // inspect-more.js: a nudge goes on from where the board says it is
  KB?.speaker.note(said("Redid", e.label));
  if (e.custom) { S.undo.push(e); E?.select([]); showBoardOf(e, "Redid"); dropIfRefused(e.custom.redo(), S.undo, e, S.redo); fire("undo"); keepHistory(); return; }
  const before = S.data;
  const out = !!e.ops?.length && commit([undoOp(e.ops, e.inverse, S.pageId)], { record: false, step: e });
  if (!out) { toast("Can't redo that: it was changed since", { error: true }); fire("undo"); keepHistory(); return; }
  S.undo.push(e);
  fire("undo");
  if (out.kept.length) toast(KEPT);
  revealChange(out.ops, before, "Redid", e.label);
}

const said = (verb, label) => `${verb} ${label ? `“${label}”` : "a change"}`;

// An undo or redo inside a board that was refused (what it would change was changed since): the step goes, so the
// next Cmd+Z takes back the one before it instead of failing on this one again. One that couldn't be read or written
// right now ("kept") goes back where it was (from).
function dropIfRefused(p, list, e, from) {
  insideWrites = Promise.resolve(p).then((ok) => {
    if (ok !== false && ok !== "kept") return;
    const i = list.lastIndexOf(e);
    if (i >= 0) { list.splice(i, 1); if (ok) from.push(e); fire("undo"); keepHistory(); }
  }, () => {});
}

// An edit inside a board on another page: that page opens and says what was undone or redone.
function showBoardOf(e, verb) {
  const f = e.custom?.data?.board, b = f && S.shown.boards[f];
  if (!b || pageOf(b) === S.pageId) return;
  go(pageOf(b), true);
  const name = S.shown.pages.find((p) => p.id === pageOf(b))?.name;
  toast(`${verb} ${e.label ? `“${e.label}”` : "a change"}${name ? ` on ${name}` : ""}`);
}

// What an undo or redo changed must be seen: when it was on another page, that page opens and says what was
// undone; what it brought back or moved is selected, and brought into view when it is outside it.
function revealChange(ops, before, verb, label) {
  const changed = changedBy(ops, before, S.data), keys = changed.keys;
  // Only pages still there: undoing a duplicate removes the copy, which is no page to show.
  const pages = changed.pages.filter((id) => S.shown.pages.some((p) => p.id === id));
  // A page moved in the list or renamed: the list shows it; the page shown stays.
  const listOnly = ops.every((o) => o.op === "page.move" || (o.op === "page.update" && Object.keys(o.set || {}).every((k) => k === "name")));
  if (listOnly) { toast(`${verb} ${label ? `“${label}”` : "a change"}`); return; }
  if (!pages.length) { if (changed.pages.length) toast(`${verb} ${label ? `“${label}”` : "a change"}`); return; }
  const away = !pages.includes(S.pageId);
  if (away) {
    go(pages[0], true);
    const name = S.shown.pages.find((p) => p.id === pages[0])?.name;
    toast(`${verb} ${label ? `“${label}”` : "a change"}${name ? ` on ${name}` : ""}`);
  }
  const here = keys.filter((k) => {
    const it = k.startsWith("b:") ? S.shown.boards[k.slice(2)] : S.shown.notes[k.slice(2)];
    return it && pageOf(it) === S.pageId;
  });
  // A line that only followed what it is stuck to isn't what was changed: the thing it followed is selected.
  const followed = (k) => {
    const n = k.startsWith("n:") ? S.shown.notes[k.slice(2)] : null;
    return !!n && isLine(n) && [n.from, n.to].some((e) => e && here.includes(e));
  };
  const pick = here.filter((k) => !followed(k));
  if (here.length) E?.select(pick.length ? pick : here);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of here) { const b = E?.boundsOf(k); if (!b) continue; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  if (!Number.isFinite(x0)) return;
  const box = { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  if (!within(box, -0.02)) zoomToBox(box, 80, Math.max(S.z, 0.05));
}

// An edit made elsewhere (inside a board) joins the undo list.
// merge: as commit's, for a step inside an artboard (a run of nudges there is one undo); custom.join(last) gives
// the two as one.
function record(custom, label, merge = null) {
  if (S.readOnly) return;
  const last = S.undo.at(-1), now = performance.now();
  const joined = merge && last?.custom && last.merge === merge && now - last.at < MERGE_MS && !S.redo.length
    && (last.custom.data?.undo?.length || 0) < 1000 ? custom.join?.(last.custom) : null;
  if (joined) {
    last.custom = joined;
    last.at = now;
    fire("undo");
    keepHistory();
    return;
  }
  S.undo.push({ custom, label, merge, at: now });
  if (S.undo.length > 200) S.undo.shift();
  S.redo.length = 0;
  fire("undo");
  keepHistory();
}

// ---------- the undo list kept over a reload: the last 100 steps per artifact, in this tab's session storage,
// with the canvas's revision and the text hash of each board they touch. Read back only while all of those are
// as they were (a change made meanwhile, by an agent say, drops the list).

const HISTORY = 100;
const histKey = () => `oa-undo:${S.a.id}`;
const histHashes = {};
let histTimer = null;
function keepHistory() {
  if (S.readOnly || !S.a) return;
  clearTimeout(histTimer);
  histTimer = setTimeout(saveHistory, 250);
}
function saveHistory(force = false) {
  if (S.pending.length && !force) { keepHistory(); return; }
  const boards = {};
  const pack = (e) => {
    if (e.custom) {
      const d = e.custom.data;
      if (!d) return null;
      for (const f of [d.board, ...(d.also || []).map((x) => x.board)]) boards[f] = api.inside?.hashOf(f) || histHashes[f] || null;
      return { board: d, label: e.label };
    }
    return { ops: e.ops, inverse: e.inverse, label: e.label, ...(e.from ? { from: e.from } : {}) };
  };
  // Each step is written out once (a deleted page's step carries every board's HTML, megabytes), and the list is
  // cut from its oldest end to stay well inside the browser's storage.
  const packed = (e) => {
    if (e.custom) { const p = pack(e); return p && JSON.stringify(p); }
    const hit = packedSteps.get(e);
    if (hit && hit.n === e.ops.length) return hit.s;
    const str = JSON.stringify(pack(e));
    packedSteps.set(e, { n: e.ops.length, s: str });
    return str;
  };
  const list = (steps) => {
    const out = [];
    let size = 0;
    for (let i = steps.length - 1; i >= 0 && out.length < HISTORY; i--) {
      const str = packed(steps[i]);
      if (!str) continue;
      if ((size += str.length) > HISTORY_CHARS) break;
      out.unshift(str);
    }
    return out;
  };
  const undo = list(S.undo), redo = list(S.redo);
  try {
    if (!undo.length && !redo.length) sessionStorage.removeItem(histKey());
    else sessionStorage.setItem(histKey(), `{"rev":${JSON.stringify(S.rev)},"boards":${JSON.stringify(boards)},"undo":[${undo.join(",")}],"redo":[${redo.join(",")}]}`);
  } catch { /* too big or not allowed: the list lives as long as the page */ }
}
const packedSteps = new WeakMap();      // undo step -> {n: its ops when packed, s: its JSON}
const HISTORY_CHARS = 1_500_000;        // per list: sessionStorage holds about 5 MB
async function restoreHistory() {
  let h = null;
  try { h = JSON.parse(sessionStorage.getItem(histKey()) || "null"); } catch {}
  if (!h || h.rev !== S.rev) { try { sessionStorage.removeItem(histKey()); } catch {} return; }
  for (const [file, hash] of Object.entries(h.boards || {})) {
    let text = null;
    try { const r = await fetch(boardUrl(file), { cache: "no-store" }); text = r.ok ? await r.text() : null; } catch {}
    if (text == null || !hash || textHash(text) !== hash) { try { sessionStorage.removeItem(histKey()); } catch {} return; }
    histHashes[file] = hash;
  }
  const unpack = (e) => (e.board ? { custom: { ...api.inside.restore(e.board), data: e.board }, label: e.label } : { ops: e.ops, inverse: e.inverse, label: e.label, from: e.from });
  S.undo = (h.undo || []).map(unpack);
  S.redo = (h.redo || []).map(unpack);
  fire("undo");
}
addEventListener("pagehide", () => { if (S.a && !S.readOnly) { clearTimeout(histTimer); saveHistory(true); } });

// An earlier version opens where the design was being looked at (versions.js: &view=z,tx,ty,w,h with #page-<id>), so
// going between it and the current one shows what differs in place, not the whole page fitted.
function viewFromAddress() {
  const v = (new URLSearchParams(location.search).get("view") || "").split(",").map(Number), page = /^#page-(.+)$/.exec(decoded(location.hash || ""))?.[1];
  if (page && v.length === 5 && v.every(Number.isFinite) && v[0] > 0) S.views[page] = { z: v[0], tx: v[1], ty: v[2], w: v[3], h: v[4] };
}

// Where each page was looked at, kept over a reload in this tab as the undo list is: a reload opens the page where
// it was, not fitted again.
const viewKey = () => `oa-view:${S.a.id}`;
function restoreViews() {
  try {
    const v = JSON.parse(sessionStorage.getItem(viewKey()) || "null");
    if (v && typeof v === "object") for (const [id, w] of Object.entries(v)) {
      if (w && [w.z, w.tx, w.ty].every(Number.isFinite) && !S.views[id]) S.views[id] = { z: w.z, tx: w.tx, ty: w.ty, w: w.w, h: w.h };
    }
  } catch {}
}
addEventListener("pagehide", () => {
  if (!S.a || EXPORTING || SHOWN_VERSION) return;
  const views = { ...S.views };
  if (S.pageId) views[S.pageId] = { z: S.z, tx: S.tx, ty: S.ty, ...sizeNow() };
  try { sessionStorage.setItem(viewKey(), JSON.stringify(views)); } catch {}
});
const editHistory = { undo: () => undo(), redo: () => redo(), get canUndo() { return S.undo.length > 0 && !S.readOnly; }, get canRedo() { return S.redo.length > 0 && !S.readOnly; } };

// Show ops on top of data without sending them (an edit in progress); null stops.
function preview(ops) {
  S.previewOps = ops && ops.length ? followOps(S.data, ops) : null;
  afterData();
}

// ---------- view: pan and zoom

// The two layers move at once; names, the zoom figure, the editor's marks and the live frames follow once
// per frame.
let idleTimer = null;
function setView(z, tx, ty, now = false) {
  z = Math.min(MAX_Z, Math.max(MIN_Z, z));
  if (z !== S.z) zoomMoving();
  S.z = z;
  S.tx = tx;
  S.ty = ty;
  S.idle = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    S.idle = true;
    where?.say();
    thumbsNear();
    const o = S.openPics, moved = o && (o.z !== S.z || o.tx !== S.tx || o.ty !== S.ty);
    if (moved) S.openPics = null;
    if (moved || S.boardsOnPage.some(noPicture)) updateLive();
  }, IDLE_MS);
  world.style.transform = `translate(${S.tx}px, ${S.ty}px) scale(${S.z})`;
  labelsEl.style.transform = `translate(${S.tx}px, ${S.ty}px)`;
  frame(now);
}

// A phone turned, or a window made wider or narrower: what was in the middle stays in the middle.
const sizeNow = () => ({ w: stage.clientWidth, h: stage.clientHeight });
let shownAt = null;      // the stage's size the view was last placed for
function keepCentre() {
  const was = shownAt, now = shownAt = sizeNow();
  if (!was || !was.w || !now.w || was.w === now.w) return;      // (only the height: a phone's bars or keyboard)
  const v = recentred({ z: S.z, tx: S.tx, ty: S.ty, ...was }, now);
  setView(v.z, v.tx, v.ty, true);
}
// While the zoom changes, a board that has a picture shows the picture instead of its live frame: the browser draws
// every live frame anew at each new scale, which is most of the time a zoom took (5 live boards at 100%: 4 frames in
// 10 over 17 ms, against 1 in 100 with the pictures). The frames come back once the zoom rests. A board being played
// or with something selected inside stays live, and so does one without a picture or changed since its picture was
// taken: a zoom never shows an empty board or one as it was before.
const ZOOM_REST_MS = 200;
const stillBoards = new Set();
let stillTimer = null;
function zoomMoving() {
  clearTimeout(stillTimer);
  stillTimer = setTimeout(zoomRested, ZOOM_REST_MS);
  if (EXPORTING) return;
  for (const it of S.boardsOnPage) {
    if (stillBoards.has(it) || !it.frame || it.loading || it.playing || it.pinned || !it.img?.complete || !it.img.naturalWidth) continue;
    if (it.oldPicture !== undefined && it.oldPicture === S.thumbs[it.file]) continue;      // changed since its picture
    it.el.classList.add("still");
    stillBoards.add(it);
  }
}
// The frames come back one per frame, the middle of the view first: all at once, the browser draws them all anew at
// the new scale in one frame (5 at 100%: 50 to 67 ms, a stutter when the zoom buttons are pressed again). A zoom that
// starts again on the way leaves the rest as pictures.
function zoomRested() {
  stillTimer = null;
  const cx = (stage.clientWidth / 2 - S.tx) / S.z, cy = (stage.clientHeight / 2 - S.ty) / S.z;
  const far = (it) => (it.b ? Math.hypot(it.b.x + it.b.w / 2 - cx, it.b.y + it.b.h / 2 - cy) : Infinity);
  const order = [...stillBoards].sort((p, q) => far(p) - far(q));
  const next = () => {
    if (stillTimer) return;
    const it = order.shift();
    if (!it) return;
    it.el.classList.remove("still");
    stillBoards.delete(it);
    if (order.length) requestAnimationFrame(next);
  };
  next();
}

let frameReq = 0;
function frame(now = false) {
  if (now) { cancelAnimationFrame(frameReq); frameReq = 0; onFrame(); return; }
  if (!frameReq) frameReq = requestAnimationFrame(onFrame);
}

function onFrame() {
  frameReq = 0;
  if (S.lz !== S.z) {
    S.lz = S.z;
    placeLabels();
    const pct = S.z * 100;
    $("#zoom-value").textContent = (pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)) + "%";
  }
  E?.viewChanged();
  fire("view");
  mini?.draw();
  scheduleLive();
}

function zoomAt(sx, sy, factor) {
  const z = Math.min(MAX_Z, Math.max(MIN_Z, S.z * factor));
  const wx = (sx - S.tx) / S.z, wy = (sy - S.ty) / S.z;
  setView(z, sx - wx * z, sy - wy * z);
}

function zoomTo(z) {
  zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, z / S.z);
}

// The page's extent: boards from the data, notes from their drawn elements (offsets are in canvas units).
function somethingInView() {
  if (!S.boardsOnPage.length && !S.notes.size) return true;
  if (S.boardsOnPage.some(({ b }) => b && within(b, 0))) return true;
  for (const { el } of S.notes.values()) {
    const box = el instanceof SVGElement
      ? { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: parseFloat(el.getAttribute("width")) || 0, h: parseFloat(el.getAttribute("height")) || 0 }
      : { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    if ([box.x, box.y, box.w, box.h].every(Number.isFinite) && within(box, 0)) return true;
  }
  return false;
}

function pageBounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, w, h) => {
    if (![x, y, w, h].every(Number.isFinite)) return;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
  };
  for (const { b } of S.boardsOnPage) add(b.x, b.y, b.w, b.h);
  for (const { el } of S.notes.values()) {
    if (el instanceof SVGElement) {
      add(parseFloat(el.style.left), parseFloat(el.style.top), parseFloat(el.getAttribute("width")) || 0, parseFloat(el.getAttribute("height")) || 0);
    } else add(el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight);
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 1000, y1: 1000 };
}

// Show a box (canvas pixels) whole, centred, at most at 100% (more when asked).
function zoomToBox(b, pad = 80, max = 1) {
  if (!b || !(b.w > 0) || !(b.h > 0)) return;
  const vw = stage.clientWidth, vh = stage.clientHeight;
  const z = zoomFor(b.w, b.h, vw, vh, pad, pad ? max : MAX_Z, MIN_Z);
  setView(z, vw / 2 - (b.x + b.w / 2) * z, vh / 2 - (b.y + b.h / 2) * z, true);
}

// ⇧2: the selection, or the element selected inside a board.
function zoomToSelection() {
  const I = api.inside;
  if (I?.active) {
    const b = S.shown.boards[I.state.file], r = I.state.info?.rect;
    if (b && r) return zoomToBox({ x: b.x + r.x, y: b.y + r.y, w: r.w, h: r.h }, 80, 4);
  }
  const keys = E?.selection() || [];
  if (!keys.length) { fit(); return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of keys) { const b = E.boundsOf(k); if (!b) continue; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  if (Number.isFinite(x0)) zoomToBox({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, 80, 4);
}

// N and ⇧N (Page Down and Page Up): the next or the previous board on the page, in reading order.
const boardsInOrder = () => inRows(S.boardsOnPage.map((it) => it.b && { file: it.file, b: it.b }).filter(Boolean), (x) => x.b);

function stepBoard(d) {
  const list = boardsInOrder();
  if (!list.length) return;
  const sel = (E?.selection() || []).find((k) => k.startsWith("b:"))?.slice(2) || (api.inside?.active ? api.inside.state.file : null);
  let i = list.findIndex((x) => x.file === sel);
  if (i < 0) {
    // None selected: the first one in sight (back: the last), else the one nearest the middle of the view.
    const seen = list.filter((x) => within(x.b, -0.02));
    let best = list.indexOf(d > 0 ? seen[0] : seen.at(-1)), bd = Infinity;
    const cx = (stage.clientWidth / 2 - S.tx) / S.z, cy = (stage.clientHeight / 2 - S.ty) / S.z;
    if (best < 0) list.forEach((x, j) => { const dd = Math.hypot(x.b.x + x.b.w / 2 - cx, x.b.y + x.b.h / 2 - cy); if (dd < bd) { bd = dd; best = j; } });
    i = best - (d > 0 ? 1 : -1);
  }
  const next = list[(i + d + list.length) % list.length];
  api.inside?.exit();
  E?.select(["b:" + next.file]);
  showBoard(next.file);
}

// ---------- by keyboard (keyboard.js): the artboards and notes of the page (edit.js), and the elements inside an artboard
// (inspect.js)

let KB = null;
function keyboard() {
  const I = api.inside, w = E.walk;
  const inOr = (inner, outer) => (...a) => (I.active ? inner : outer)(...a);
  api.leftBoard = (file) => { if (S.shown.boards[file]) E.select(["b:" + file]); };
  KB = api.keyboard = initKeyboard({
    kind: "design", stage,
    off: () => !!P?.file || E.dragging() || document.body.classList.contains("vh-viewing"),
    typing: () => I.state.editing || E.typing(),
    level: async () => (I.active ? { ...((await I.level()) || { items: [], at: -1 }), round: true } : w.level()),
    pick: (it) => (it.run ? I.select(I.state.file, it.run) : w.pick(it)),
    into: inOr(I.into, w.into), up: inOr(I.levelUp, w.up), menu: inOr(I.menuHere, w.menu), order: inOr(I.order, w.order), comment: inOr(I.comment, w.comment),
    holds: () => I.active || E.selection().length > 0,
    tell: () => I.tell() || w.tell(),
    quiet: () => !!S.previewOps || E.dragging() || !!I.state.editing || !!I.state.dragging || E.typing(),
  });
  I.onChange(KB.speaker.update);
  on("select", KB.speaker.update);
  on("render", ({ moving } = {}) => { if (!moving) KB.speaker.update(); });
  on("area", (d) => KB.nextArea(d));
}

// On a phone the whole page shrinks to a few per cent, so it opens on its first board instead (the top row's
// leftmost), fitted to the screen with a small margin; pinch or Fit in the zoom menu show the rest.
const NARROW = 640;
function firstBoard() {
  const list = S.boardsOnPage.filter((it) => it.b && [it.b.x, it.b.y, it.b.w, it.b.h].every(Number.isFinite) && it.b.w > 0 && it.b.h > 0);
  if (!list.length) return null;
  const top = list.reduce((a, c) => (c.b.y < a.b.y ? c : a));
  const row = list.filter((it) => it.b.y < top.b.y + Math.min(top.b.h, it.b.h) / 2);   // starts beside the top one
  return row.reduce((a, c) => (c.b.x < a.b.x ? c : a));
}
// The first open in this tab of a design (no view kept): what waits for him opens first, an agent's question, else the
// boards an agent added since he last opened it (S.openAt, from waitsFor). A page that fitted whole would be under
// READ_FIT opens on its first row instead, at a size its names read and its screens show; Fit shows the rest.
const READ_FIT = 0.2, READ_PX = 140;      // the smallest board of the row at least this wide on the screen
function openView() {
  const vw = stage.clientWidth, vh = stage.clientHeight;
  const phone = !EXPORTING && vw < NARROW && vh > 240 && matchMedia("(pointer: coarse)").matches;
  if (!EXPORTING && S.openAt && S.openAt.page === S.pageId) return viewOn(S.openAt.rect, S.openAt.minW, phone);
  // A phone opens on its first board; a narrow desktop window (split screen, devtools) still fits the page.
  const it = phone ? firstBoard() : null;
  if (!it) {
    const row = !EXPORTING && fitZoom() < READ_FIT ? firstRow() : null;
    return row ? viewOn(row.rect, row.minW, false) : fit();
  }
  const { b } = it, pad = 12, top = 56;   // room for the board's name above it
  const z = Math.min(1, Math.max(MIN_Z, Math.min((vw - 2 * pad) / b.w, (vh - top - 96) / b.h)));
  setView(z, vw / 2 - (b.x + b.w / 2) * z, top - b.y * z, true);
}

// Nothing on the page, and the view still where fit() put it for that: not moved by hand.
function emptyAndUntouched() {
  return !!S.pageId && !S.boardsOnPage.length && !S.notes.size && !S.pending.length && !S.previewOps
    && S.z === 1 && S.tx === stage.clientWidth / 2 && S.ty === stage.clientHeight / 2;
}
// The view that shows the whole page: {z, tx, ty}.
function fitted() {
  const { x0, y0, x1, y1 } = pageBounds();
  // The page in the room the bars leave: a narrow window pads less, and the bottom tool bar's strip is not room.
  const pad = EXPORTING ? 40 : Math.min(80, Math.max(24, Math.round(stage.clientWidth * 0.06)));
  const tb = $("#toolbar"), below = !EXPORTING && tb && !tb.hidden && tb.offsetHeight ? 56 : 0;
  const vw = EXPORT_H ? EXPORT_W : stage.clientWidth, vh = EXPORT_H || stage.clientHeight - below;
  const z = zoomFor(Math.max(1, x1 - x0), Math.max(1, y1 - y0), vw, vh, pad, 1, MIN_Z);
  return { z, tx: (vw - (x1 - x0) * z) / 2 - x0 * z, ty: (vh - (y1 - y0) * z) / 2 - y0 * z };
}
const fitZoom = () => (S.boardsOnPage.length || S.notes.size ? fitted().z : 1);
function fit() {
  if (!S.boardsOnPage.length && !S.notes.size) { setView(1, stage.clientWidth / 2, stage.clientHeight / 2, true); return; }
  const { z, tx, ty } = fitted();
  setView(z, tx, ty, true);
}

// A box of the canvas whole when it reads so (at most 100%); else from its top left at the size where a board minW
// wide is READ_PX on the screen.
function viewOn(r, minW = 390, phone = false) {
  const tb = $("#toolbar"), below = tb && !tb.hidden && tb.offsetHeight ? 56 : 0;
  const vw = stage.clientWidth, vh = stage.clientHeight - below, pad = phone ? 12 : 48, top = 56;   // room for the names above
  const read = Math.max(MIN_Z, Math.min(1, READ_PX / Math.max(1, minW)));
  const z = Math.min(1, zoomFor(Math.max(1, r.w), Math.max(1, r.h), vw, vh - top, pad, 1, MIN_Z));
  if (z >= read) setView(z, (vw - r.w * z) / 2 - r.x * z, top + (vh - top - r.h * z) / 2 - r.y * z, true);
  else setView(read, pad - r.x * read, top - r.y * read, true);
  S.openPics = EXPORTING ? null : { z: S.z, tx: S.tx, ty: S.ty };
  updateLive();
}

// The page's first row: its top boards, with what stands in that band (its title above, its cards, the notes under
// the screens). -> {rect, minW} or null.
function firstRow() {
  const list = S.boardsOnPage.filter((it) => it.b && [it.b.x, it.b.y, it.b.w, it.b.h].every(Number.isFinite) && it.b.w > 0 && it.b.h > 0);
  if (!list.length) return null;
  const top = list.reduce((a, c) => (c.b.y < a.b.y ? c : a));
  const row = list.filter((it) => it.b.y < top.b.y + Math.min(top.b.h, it.b.h) / 2);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, w, h) => { if ([x, y, w, h].every(Number.isFinite)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); } };
  for (const { b } of row) add(b.x, b.y, b.w, b.h);
  const band0 = y0 - 400, band1 = y1 + 200;
  for (const { el } of S.notes.values()) {
    const box = el instanceof SVGElement ? [parseFloat(el.style.left), parseFloat(el.style.top), parseFloat(el.getAttribute("width")) || 0, parseFloat(el.getAttribute("height")) || 0] : [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight];
    if (box[1] >= band0 && box[1] + box[3] <= band1) add(...box);
  }
  return { rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, minW: Math.min(...row.map((it) => it.b.w)) };
}

// What waits for him, the first time this tab opens the design: the comments and, if he opened it before, what agents
// changed. At most a second and a half; null when a view is kept or nothing came. (opening: the hosted page brings this
// answer along, host.mjs FIRST; who is at work now is asked without it.)
async function waitsFor(a) {
  try { if (sessionStorage.getItem(viewKey())) return null; } catch {}
  const get = (p) => fetch(`/api/artifacts/${encodeURIComponent(a.id)}/${p}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const both = Promise.all([get("comments"), a.openedAt ? get("agent?opening=1") : null]).then(([c, g]) => ({ threads: c?.threads || [], changes: g?.changes || [] }));
  return Promise.race([both, new Promise((r) => setTimeout(() => r(null), 1500))]);
}
// -> {page, rect, minW}: an agent's newest question on this design, else the boards of the newest change that added
// some since he last opened it; null for none.
function waitingSpot(w, openedAt) {
  if (!w) return null;
  const boards = S.shown.boards, box = (f) => ({ x: boards[f].x, y: boards[f].y, w: boards[f].w, h: boards[f].h });
  const asks = w.threads.filter((t) => statusOf(t) === "asks").sort((a, b) => String(b.messages?.at(-1)?.at || "").localeCompare(String(a.messages?.at(-1)?.at || "")));
  for (const t of asks) {
    const an = t.anchor || {};
    if (an.board && boards[an.board]) return { page: pageOf(boards[an.board]), rect: box(an.board), minW: boards[an.board].w };
    const x = Number(an.cx ?? an.x), y = Number(an.cy ?? an.y);
    if (Number.isFinite(x) && Number.isFinite(y) && t.page && S.shown.pages.some((p) => p.id === t.page)) return { page: t.page, rect: { x: x - 300, y: y - 200, w: 600, h: 400 }, minW: 390 };
  }
  const since = Date.parse(openedAt || "");
  if (!Number.isFinite(since)) return null;
  for (const c of w.changes) {
    if (c.undone || !(Date.parse(c.at) > since)) continue;
    const files = (c.places || []).filter((p) => p.what === "added" && p.board && boards[p.board]).map((p) => p.board);
    if (!files.length) continue;
    const page = pageOf(boards[files[0]]), on = files.filter((f) => pageOf(boards[f]) === page);
    const x0 = Math.min(...on.map((f) => boards[f].x)), y0 = Math.min(...on.map((f) => boards[f].y));
    const x1 = Math.max(...on.map((f) => boards[f].x + boards[f].w)), y1 = Math.max(...on.map((f) => boards[f].y + boards[f].h));
    return { page, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, minW: Math.min(...on.map((f) => boards[f].w)) };
  }
  return null;
}

// The board's pixels at x, y in this page, then the pointer's movement on the screen from where it was pressed.
let framePress = null;   // {file, x, y, sx, sy}
function framePan(it, m) {
  const at = () => {
    const r = it.frame.getBoundingClientRect(), k = r.width / (it.frame.offsetWidth || r.width || 1);
    return { x: r.left + m.x * k, y: r.top + m.y * k };
  };
  let p;
  if (m.kind === "down") { p = at(); framePress = { file: it.file, x: p.x, y: p.y, sx: m.sx, sy: m.sy }; }
  else if (framePress?.file === it.file) p = { x: framePress.x + m.sx - framePress.sx, y: framePress.y + m.sy - framePress.sy };
  else p = at();
  if (m.kind === "up" || m.kind === "cancel") framePress = null;
  E.framePointer(m.kind, p.x, p.y, it.file);
}

// ---------- play mode (play.js): openFocus is its old name, kept for edit.js

export function openFocus(file, opts) { P?.open(file, opts); }

window.addEventListener("message", (ev) => {
  const m = ev.data;
  if (!m || m.source !== "oa-board") return;
  // The board's background after the tweaks changed it.
  if (m.type === "bg") {
    const it = S.frames.get(ev.source);
    if (it && typeof m.bg === "string" && m.bg) { S.bg[it.file] = m.bg; it.el.style.background = m.bg; }
    return;
  }
  // A right press inside a board that takes the pointer (edited, or played in place): it pans the design (edit.js).
  if (m.type === "pan") {
    const it = S.frames.get(ev.source);
    if (it?.frame && E) framePan(it, m);
    return;
  }
  // The board played full window: it passes Escape, the arrows and Page Up or Down it doesn't use itself (play.js).
  if (P?.frame && ev.source === P.frame.contentWindow) {
    if (m.type === "ready") { P.coming = false; try { ev.source.postMessage({ source: "oa-host", type: "keys", on: true }, "*"); } catch {} }
    if (m.type === "key") P.key(String(m.key), !!m.shift);
  }
  // A board played in place passes Escape up too, so Escape stops it even after a click inside it took the keyboard.
  if (m.type === "key" && m.key === "Escape" && S.frames.get(ev.source)?.playing) { stopPlay(); stage.focus?.({ preventScroll: true }); return; }
  if (m.type === "ready") {
    const it = S.frames.get(ev.source);
    if (!it) return;
    try { ev.source.postMessage({ source: "oa-host", type: "pan", on: true }, "*"); } catch {}
    if (it.playing) playKeys(it, true);
    if (typeof m.bg === "string" && m.bg && S.bg[it.file] !== m.bg) {
      S.bg[it.file] = m.bg;
      it.el.style.background = m.bg;
    }
    if (m.scripts > 0 && !S.scripted[it.file]) {
      S.scripted[it.file] = true;
      if (it.label && !it.b.is_interactive) {
        const label = makeLabel(it.file, it.b);
        it.label.replaceWith(label);
        it.label = label;
        S.lz = null;
        frame();
      }
    }
    it.coming = false;
    it.frame.style.visibility = "";
    it.finish?.();
    fire("frame", it.file);
    if (EXPORTING && S.boardsOnPage.every((x) => x.frame && !x.loading)) document.body.dataset.exported = "ready";
  }
  if (m.type === "navigate") {
    if (P?.navigate(ev.source, String(m.href))) return;
    let target = String(m.href);
    target = decoded(target.split("/").pop());
    // A board on this page first: a duplicated page's boards keep the titles of the ones they copy.
    const here = Object.fromEntries(Object.entries(S.shown.boards).filter(([, b]) => pageOf(b) === S.pageId));
    target = boardNamed(target, here) || boardNamed(target, S.shown.boards) || target;
    if (S.frames.get(ev.source)?.playing && S.items.has(target)) {
      playOnCanvas(target);
      showBoard(target);
    }
  }
});

// Play on canvas: the board takes clicks right where it is, until Escape or a click outside it.
// A letter goes into a selected text of an artboard (edit.js types it there), not to a shortcut. Read-only: nothing is
// typed, so the keys stay shortcuts (C to comment, the view keys).
const typingInto = () => !S.readOnly && !!(api.inside?.typable && !api.inside.shape);

function playOnCanvas(file) {
  stopPlay();
  const it = S.items.get(file);
  if (!it) return;
  it.playing = true;
  it.el.classList.add("playing");
  it.label?.classList.add("playing");
  if (!it.frame) load(it, S.loadToken);
  else playKeys(it, true);
}
const playKeys = (it, on) => { try { it.frame?.contentWindow?.postMessage({ source: "oa-host", type: "keys", on, only: ["Escape"] }, "*"); } catch {} };

function stopPlay() {
  for (const it of S.items.values()) {
    if (!it.playing) continue;
    it.playing = false;
    playKeys(it, false);
    it.el.classList.remove("playing");
    it.label?.classList.remove("playing");
  }
  scheduleLive();
}
const playing = () => [...S.items.values()].find((it) => it.playing)?.file || null;

// Play: the first interactive board on this page, else on any page, else the first board on this page.
function playTarget() {
  const here = boardsFor(S.pageId);
  const hit = here.find(({ b }) => b.is_interactive)
    || S.shown.pages.flatMap((p) => boardsFor(p.id)).find(({ b }) => b.is_interactive)
    || here[0];
  return hit ? hit.file : Object.keys(S.shown.boards)[0] || null;
}

function syncPlay() {
  const b = $("#play-btn");
  const t = playTarget();
  b.setAttribute("aria-disabled", String(!t));
  b.dataset.tip = t ? `Play  ${K("⌘↵")}` : "Nothing to play yet";
}

// Every board, page by page in order, for Play ▾.
const allBoards = () => S.shown.pages.flatMap((p) => readingOrder(boardsFor(p.id)).map((x) => ({ ...x, page: p.id })));
const pageName = (id) => S.shown.pages.find((p) => p.id === id)?.name || "";

// Play and ⌘↩: the board that is selected, else the usual one (playTarget).
function playStart() {
  const sel = (E?.selection() || []).filter((k) => k.startsWith("b:")).map((k) => k.slice(2));
  const inside = api.inside?.active ? api.inside.state.file : null;
  const pick = (sel.length === 1 ? sel[0] : null) || inside;
  return pick && S.shown.boards[pick] ? pick : playTarget();
}

// ---------- the page list (page-list.js): switch, add, rename, duplicate, move and delete pages

let PL = null;
function pageList() {
  PL ||= initPageList({
    kind: "design", id: S.a.id, nested: false,
    pages: () => S.shown.pages, current: () => S.pageId, readOnly: () => S.readOnly,
    counts() {
      const counts = {};
      for (const b of Object.values(S.shown.boards)) counts[pageOf(b)] = (counts[pageOf(b)] || 0) + 1;
      return Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, `${n} artboard${n === 1 ? "" : "s"}`]));
    },
    held(ids) {
      const set = new Set(ids);
      return {
        boards: Object.values(S.shown.boards).filter((b) => set.has(pageOf(b))).length,
        notes: Object.values(S.shown.notes).filter((n) => n && set.has(pageOf(n))).length,
      };
    },
    commit: (ops, opts) => commit(ops, opts),
    go: (id) => go(id),
    // On a phone the page's boards are in the list too, by name, in the order they stand.
    boards: (pid) => boardsFor(pid).map(({ file, b }) => ({ id: file, name: b.title || file.replace(/\.dc\.html$/, "") })),
    goBoard: (file) => { if (S.shown.boards[file]) { go(pageOf(S.shown.boards[file])); showBoard(file); } },
    // The copy's boards are copies of the files, read now.
    async duplicate(id) {
      const html = await boardHtmls(boardsFor(id).map(({ file }) => file));
      return duplicatePageOps(S.data, id, html);
    },
    async removeOpts(ids) {
      return { html: await boardHtmls(ids.flatMap((pid) => boardsFor(pid).map(({ file }) => file))) };
    },
    saw: ([id], { html }) => shownOn(S.data, id, Object.fromEntries(Object.entries(html).map(([f, t]) => [f, textHash(t)]))),
  });
  return PL;
}
function renderPageList() { pageList().render(); }
function togglePages(open) { pageList().toggle(open); }

// The board files, for undoing their removal.
// there: as the server has them, without words this page wrote that are still on their way.
async function boardHtmls(files, { there = false, ms = 8000 } = {}) {
  const out = {};
  // One that can't be read (the server away, or silent for ms) stops it: undone, the artboard would come back empty.
  const mine = (f) => (there ? null : save?.unsent(f) ?? null);
  const read = async (f, again = false) => {
    let text;
    try { text = await textFrom(boardUrl(f), "an artboard couldn't be read", { limit: ms, silent: ms }); } catch (e) {
      if (!e.status) { if (mine(f) == null) throw new Error("OpenRender can't be reached"); out[f] = mine(f); return; }
      if (e.status !== 404 || isLater(e.status, e.message)) throw e;
      // Added a moment ago: its save is still on its way, or got there since this was asked.
      if (mine(f) != null) out[f] = mine(f); else if (!there && !again && S.data?.boards[f]) await read(f, true);
      return;
    }
    out[f] = mine(f) ?? text;
  };
  await Promise.all(files.map((f) => read(f)));
  return out;
}

function toggleZoomMenu(open) {
  const m = $("#zoom-menu");
  open = open ?? m.hidden;
  const mm = m.querySelector('[data-zoom="map"]');
  if (mm) mm.setAttribute("aria-checked", String(!!mini?.shown()));
  m.hidden = !open;
  $("#zoom-button").setAttribute("aria-expanded", String(open));
  if (open && $("#zoom-button").matches(":focus-visible")) m.querySelector("button")?.focus();
}

function bindUi() {
  $("#page-button").addEventListener("click", (e) => { e.stopPropagation(); togglePages(); });
  $("#zoom-button").addEventListener("click", (e) => { e.stopPropagation(); toggleZoomMenu(); });
  // The menu's keys as this computer writes them (Ctrl+ and Shift+ off a Mac).
  for (const k of document.querySelectorAll("#zoom-menu kbd")) k.textContent = K(k.textContent);
  // The minimap, on or off (on a page of many boards it shows by itself until then).
  if (!EXPORTING) {
    mini = initMinimap({
      boards: () => S.boardsOnPage.filter(Boolean).map((it) => ({ x: it.b.x, y: it.b.y, w: it.b.w, h: it.b.h, fill: S.bg[it.file] })),
      view: () => ({ z: S.z, tx: S.tx, ty: S.ty, w: stage.clientWidth, h: stage.clientHeight }),
      moveTo: (wx, wy) => setView(S.z, stage.clientWidth / 2 - wx * S.z, stage.clientHeight / 2 - wy * S.z, true),
    });
    $("#zoom-menu").insertAdjacentHTML("beforeend", `<hr><button type="button" data-zoom="map" role="menuitemcheckbox" aria-checked="false">Minimap</button>`);
  }
  $("#zoom-menu").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.zoom;
    if (!v) return;
    toggleZoomMenu(false);
    if (v === "in") zoomTo(S.z * 1.25);
    else if (v === "out") zoomTo(S.z / 1.25);
    else if (v === "fit") fit();
    else if (v === "sel") zoomToSelection();
    else if (v === "map") mini?.set(!mini.shown());
    else zoomTo(Number(v));
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("#page-list, .menu, dialog")) togglePages(false);
    if (!e.target.closest?.("#zoom-menu")) toggleZoomMenu(false);
  });
  // Play ▷ and its ▾: the prototypes and the static artboards.
  const play = $("#play-btn");
  const playMore = document.createElement("button");
  playMore.type = "button";
  playMore.className = "icon-btn caret";
  playMore.id = "play-more";
  playMore.setAttribute("aria-label", "Play options");
  playMore.setAttribute("aria-haspopup", "menu");
  playMore.innerHTML = icon("down", 12);
  const split = document.createElement("span");
  split.className = "split";
  split.id = "play-split";
  play.replaceWith(split);
  split.append(play, playMore);
  play.addEventListener("click", () => {
    const t = playStart();
    if (t) P.open(t);
  });
  playMore.addEventListener("click", () => openMenu(playMore, playMenuItems(allBoards(), (f) => P.open(f), pageName), { align: "right" }));

  const resized = () => { keepCentre(); S.lz = null; frame(); };
  window.addEventListener("resize", resized);
  if (typeof ResizeObserver === "function") new ResizeObserver(resized).observe(stage);
  keepCentre();

  // Two fingers on a touch screen zoom around the point between them and pan as it moves (pinch.js).
  pinchGesture({
    stage, view: () => S, setView: (z, tx, ty) => setView(z, tx, ty), zoomAt, min: MIN_Z, max: MAX_Z,
    // (Not the note being typed in: one finger there is the text's, its press goes on to it; two zoom.)
    skip: ".pop, .menu, input, textarea:not(.note-edit), [contenteditable]",
  });

  // Wheel: scroll pans; pinch, or ctrl or cmd with the wheel, zooms around the pointer.
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1;
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, wheelZoom(e, stage.clientHeight));
    else setView(S.z, S.tx - e.deltaX * unit, S.ty - e.deltaY * unit);
    E?.scrolled?.();
  }, { passive: false });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (P?.file) return;
      togglePages(false); toggleZoomMenu(false);
    }
    if (P?.file && (e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); return; }
    if (P?.file || e.target.closest?.("input, select, textarea, [contenteditable], .menu, dialog")) return;
    if (document.body.classList.contains("vh-viewing")) return;     // an old version over the design: hands off it
    // Something is being dragged or drawn: the view stays still under it (only the browser's own zoom is kept off).
    if (E?.dragging()) { if ((e.metaKey || e.ctrlKey) && /^[0=+\-_]$/.test(e.key)) e.preventDefault(); return; }
    // A right-click menu open: keys that move the view or the selection would leave it acting on something else.
    if (menuOpen()) { if ((e.metaKey || e.ctrlKey) && /^[0=+\-_]$/.test(e.key)) e.preventDefault(); return; }    // not the browser's zoom either
    // A letter typed on a selected text of an artboard goes into it (edit.js), and is no shortcut here as well.
    // (edit.js may have taken it already: it is editing by now, and said so with preventDefault.)
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1 && (e.defaultPrevented || typingInto())) return;
    const is = pressed("design", e), take = (fn) => { e.preventDefault(); fn(); };
    if (is.has("zoom100")) take(() => zoomTo(1));
    else if (is.has("zoomIn")) take(() => zoomTo(S.z * 1.25));
    else if (is.has("zoomOut")) take(() => zoomTo(S.z / 1.25));
    else if (is.has("fit")) take(fit);
    else if (is.has("zoomSel")) take(zoomToSelection);
    else if (is.has("play")) take(() => { const t = playStart(); if (t) P.open(t); });
    else if (is.has("panels")) take(() => { document.body.classList.toggle("panels-hidden"); S.lz = null; frame(); });
    else if (is.has("nextBoard") || is.has("prevBoard")) {
      // (N inside an artboard is nothing; Page Up and Down go on to the next one from there too.)
      if (e.key.length > 1 || !api.inside?.active) take(() => stepBoard(is.has("nextBoard") ? 1 : -1));
    } else if (is.has("guides")) take(() => { setGuides(!guidesOn()); toast(guidesOn() ? "Layout guides on" : "Layout guides off"); fire("view"); });
    else if (is.has("links") && arrows) take(() => toast(arrows.toggleAll() ? "Every link between artboards shows" : "Links show for what is picked"));
  });
}

// ---------- ?perf: frames per second, live board frames, notes drawn

function startPerf() {
  const box = document.createElement("div");
  box.id = "perf";
  document.body.append(box);
  let frames = 0, t0 = performance.now();
  const tick = (t) => {
    frames++;
    if (t - t0 >= 500) {
      const fps = Math.round(frames * 1000 / (t - t0));
      frames = 0; t0 = t;
      const st = stats();
      box.textContent = `${fps} fps · ${st.live} live frame${st.live === 1 ? "" : "s"} (${st.loading} loading) of ${st.boards} boards · ${st.notes} notes drawn · ${Math.round(S.z * 1000) / 10}%`;
      box.classList.toggle("slow", fps < 50);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function stats() {
  let live = 0, loading = 0;
  for (const it of S.boardsOnPage) { if (it.frame) live++; if (it.loading) loading++; }
  return { boards: S.boardsOnPage.length, live, loading, notes: S.notes.size, z: S.z };
}

// ---------- what the editor works with

const api = {
  kind: "design",
  S, stage, world, labelsEl, CLIENT, hooks,
  get readOnly() { return S.readOnly; },
  toWorld(cx, cy) {
    const r = stage.getBoundingClientRect();
    return { x: (cx - r.left - S.tx) / S.z, y: (cy - r.top - S.ty) / S.z };
  },
  toScreen(x, y) { return { x: x * S.z + S.tx, y: y * S.z + S.ty }; },
  lastStep: () => S.undo.at(-1) || null,      // the step an Undo now takes back
  setView, zoomAt, zoomTo, zoomToBox, zoomToSelection, stepBoard, fit, render, commit, preview, undo, redo, boardsFor, pageOf, boardUrl, boardHtmls,
  openFocus, showBoard, go, playOnCanvas, stopPlay, playing,
  get play() { return P; },
  editWritten, frameAsks, drawAgain: boardAsSaved,
  noteEl: (id) => S.notes.get(id)?.el || null,
  item: (file) => S.items.get(file) || null,
  hideNote(id) { S.hideNote = id; syncNotes(); },
  record, on, fire,
  // Keep a board's frame loaded (true) while something inside it is selected; load it now if it has none.
  pinFrame(file, pin) {
    const it = S.items.get(file);
    for (const x of S.items.values()) if (x.pinned && x !== it) { x.pinned = false; }
    if (!it) { scheduleLive(); return null; }
    it.pinned = !!pin;
    if (pin && !it.frame) load(it, S.loadToken);
    scheduleLive();
    return it;
  },
  frameWindow: (file) => S.items.get(file)?.frame?.contentWindow || null,
  frameReady: (file) => { const it = S.items.get(file); return !!(it?.frame && !it.loading && !it.coming); },
  reloadFrame: (file) => { const it = S.items.get(file); if (it) reloadFrame(it); },
  get z() { return S.z; },
  get pageId() { return S.pageId; },
  get canvas() { return S.shown; },
  get id() { return S.a.id; },
  get boardDir() { return S.boardDir; },
  exporting: EXPORTING,
  addPicture: () => api.pictures?.replaceSelected(),
};
export const editorApi = api;

// ---------- what broken.js works with: the live artboards on this page, where they are in the window

export function broken() {
  const area = () => { const r = stage.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  return {
    area,
    parts() {
      const r = area();
      return S.boardsOnPage.filter((it) => it.frame && !it.playing).map((it) => ({
        key: it.file, noun: "artboard", name: it.b.title || it.file.replace(/\.dc\.html$/, ""), where: it.file, window: it.frame.contentWindow, ready: !it.loading,
        box: { x: r.x + it.b.x * S.z + S.tx, y: r.y + it.b.y * S.z + S.ty, w: it.b.w * S.z, h: it.b.h * S.z },
      }));
    },
    follow(p) { on("view", p.move); on("render", p.draw); on("frame", p.draw); },
  };
}

// ---------- what comments.js works with

export function commentHost() {
  const r = () => stage.getBoundingClientRect();
  return {
    kind: "design", stage, get readOnly() { return S.readOnly; },
    toWorld: (cx, cy) => api.toWorld(cx, cy),
    toScreen: (x, y) => api.toScreen(x, y),
    z: () => S.z,
    pageId: () => S.pageId,
    pages: () => S.shown.pages,
    // A comment opened from a link (#comment-…) keeps that address; one opened from the list or a pin on another
    // page moves the address to that page, so a reload or a copied link lands there.
    go: (pageId) => go(pageId, true, /^#(comment-|chat$)/.test(decoded(location.hash || ""))),
    centerOn(x, y, z = S.z) { setView(z, r().width / 2 - x * z, r().height / 2 - y * z, true); },
    board(file) {
      const b = S.shown.boards[file];
      return b ? { x: b.x, y: b.y, w: b.w, h: b.h, title: b.title || file.replace(/\.dc\.html$/, ""), page: pageOf(b) } : null;
    },
    note(id) {
      const n = S.shown.notes[id];
      if (!n) return null;
      return { x: n.x, y: n.y, box: noteBox(n, S.notes.get(id)?.el || null), kind: kindOf(n), text: n.text || "", page: pageOf(n) };
    },
    hit: (w) => E?.hit(w) ?? null,
    // What a comment's area can sit on, from back to front: this page's boards, then its notes (not an outline round boards).
    areas() {
      const out = [];
      for (const [file, b] of Object.entries(S.shown.boards)) if (pageOf(b) === S.pageId) out.push({ board: file, box: { x: b.x, y: b.y, w: b.w, h: b.h } });
      for (const [id, n] of Object.entries(S.shown.notes)) if (pageOf(n) === S.pageId && !E?.roundBoards(id)) out.push({ note: id, box: noteBox(n, S.notes.get(id)?.el || null) });
      return out;
    },
    describeArea: (file, area) => api.inside?.inArea(file, area) ?? Promise.resolve(null),
    // The element a comment at a point of an artboard is on, in words, for the agent.
    describeAt: (file, x, y) => api.inside?.elementAt(file, x, y) ?? Promise.resolve(null),
    // ...and the words it is on, so the comment follows them when an agent moves or rewrites them (as on a slide).
    wordsAt: (file, x, y, o) => api.inside?.wordsAt(file, x, y, o) ?? Promise.resolve(null),
    // When an artboard's file was last written (ms), or null when it isn't known: a comment from before words were kept
    // with it takes them only from a board not written since (comments.js adopt).
    boardWrittenAt: (file) => boardTimes().then((t) => t.get(file) ?? null),
    findWords: (file, words, x, y) => api.inside?.findWords(file, words, x, y) ?? Promise.resolve(undefined),
    onFrame: (fn) => on("frame", fn),
    // ...and its box on the artboard with that name, to outline it ({ rect, name } or null).
    elementBox: (file, x, y, o) => api.inside?.elementBoxAt(file, x, y, o) ?? Promise.resolve(null),
    // A comment moved: a step of this page's undo list. step: {undo(), redo()}, each resolving false when it couldn't.
    recordUndo: (step, label) => record(step, label),
    endPan: () => E?.cancel(),
    onView: (fn) => on("view", fn),
    onRender: (fn) => on("render", fn),
    focusOpen: () => !!P?.file,
    leaveFocus: () => P?.back(),
    typingInto,
    dragging: () => !!E?.dragging(),
    panTap: (e, onTap) => E?.panTap(e, onTap),
    clearSelection: () => { api.inside?.exit(); E?.select([]); },
  };
}

// For checks from the console or a test: the view and the page.
window.openRender = {
  get view() { return { z: S.z, tx: S.tx, ty: S.ty, page: S.pageId }; },
  setView: (z, tx, ty) => setView(z, tx, ty, true), fit, zoomTo, bounds: pageBounds, refresh, refreshIfChanged, stats,
  centerOn(x, y, z = S.z) { setView(z, stage.clientWidth / 2 - x * z, stage.clientHeight / 2 - y * z, true); },
  get canvas() { return S.shown; },
  get selection() { return E ? E.selection() : []; },
};

// Edits of this page on their way to the server (agent-live.js waits for them before it undoes anything).
export const saving = () => S.pending.length > 0 || S.sending;

export { editHistory as history };
