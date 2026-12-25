// OpenRender slides: the deck page. A strip of slides on the left, the slide large in the middle with its
// speaker notes under it, a toolbar to add text, pictures, tables and shapes, and the grid of every slide.
//
// The deck is project/deck.json and one HTML file per slide (viewer/slide-layouts.js). Changes to the deck go as
// small operations (viewer/deck-ops.js) to POST /api/artifacts/<id>/deck/ops, one after another through a queue that
// keeps them until the server has them (save-queue.js); each answer brings the ops that undo it (deck-undo.js), and an
// agent's operations arrive on the event stream. Editing on a slide is the design editor's (inspect.js and
// inspect-more.js): the slide is a board to it, and its writes go as slide.html. Presenting is present.js.

import { icon, typeMark, esc, decoded, openMenu, toast, promptDialog, use, whenUsed, SHOWN_VERSION, artifactFileUrl, artifactReadUrl, shownBottom, addToolsToggle, touchOnly } from "./ui.js";
import { wheelZoom, recentred } from "./view.js";
import { initInspect } from "./inspect.js";
import * as B from "./board-source.js";
import { said as here } from "./said.js";
import { applyDeckOps, undoOf, normalizeDeck, sectionRuns, MAX_NOTES } from "./deck-ops.js";
import { withoutOwn, systemUsed } from "./system-use.js";
import { LAYOUTS, layoutOf, FIRST_LAYOUTS, SWITCH_LAYOUTS, TEXT_STYLES, styleOfClass, withStyleClass, SIZES, sizeOf, untouched, decorOf, themeCss } from "./slide-layouts.js";
import { LOOKS, withLook, lookOf as deckLookOf } from "./deck-looks.js";
import { randomId } from "./canvas-ops.js";
import { pressed, K } from "./keys.js";
import { isPaletteKey } from "./palette-key.js";
import { initKeyboard } from "./keyboard.js";
import { cutTo } from "./comment-area.js";
import { composing, canFullScreen, canPresenterView, presentingAfterReload } from "./present-parts.js";
import { pinchGesture, noPageZoom, touchKeyboard } from "./pinch.js";
import { createSaveQueue, bindSaveQueue, saveNotice } from "./save-queue.js";
import { textFrom } from "./save-wait.js";
import { mostFor, fitsHere } from "./import-kinds.js";
import { notesChanged, takeNewWords, keepNotes } from "./slide-said.js";
import { notesOp, notesAgain, unseenChange } from "./deck-notes.js";
import { later } from "./later.js";

// What of the page comes after its first look (viewer/later.js).
export const parts = { comments: later("./comments.js"), panel: later("./panel.js"), versions: later("./versions.js") };
const MORE = later("./slides-more.js", { next: true });       // presenting, charts, files in, and the lines about a doc, a sheet or a file

const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const CLIENT = "page-" + randomId(8);
const PAD = 36;
const CLIP = "oa-slide-clip";
const STRIP_LIVE = 10;           // live mini frames in the strip at most, when there is no picture yet
const GRID_LIVE = 12;            // live frames in the grid at most
const SLOW = 4000;               // a write the server has not answered by then goes on by itself: the page doesn't wait
const READ_MS = 8000;            // nothing of a slide's text for that long: it can't be read now
const READ_AGAIN_MS = 2500;      // the same, when this page knows the text from before

export const hooks = { parts: MORE };

export async function startSlides(A, { readOnly = !!A.readOnly } = {}) {
  // Reloaded while it presented: black over the page until the slides are back, so the room never sees the editor.
  const cover = presentingAfterReload(A.id) ? document.body.appendChild(Object.assign(document.createElement("div"), { className: "player pl-cover" })) : null;
  if (cover) setTimeout(() => cover.remove(), 8000);
  noPageZoom();   // first, so a pinch while it loads doesn't zoom the page (pinch.js)
  const older = SHOWN_VERSION ? await import("./deck-versions.js") : null;
  const stage = $("#stage"), world = $("#world"), overlay = $("#overlay");
  document.body.classList.add("slides-mode");
  const S = {
    a: A, deck: normalizeDeck({}), hashes: {}, w: 1920, h: 1080, cur: 0, z: 1, tx: 0, ty: 0, fit: true,
    view: pref("oa-slides-view", "one"), strip: pref("oa-slides-strip", "on") === "on", notes: pref("oa-slides-notes", "on") === "on",
    frames: new Map(), texts: new Map(), known: new Map(), reads: 0, answers: 0, thumbs: {}, dirty: new Set(), undo: [], redo: [], tool: null, presenting: false,
    loaded: false,
  };
  let compared = null;              // an older version: its marks against another (deck-versions.js)
  const listeners = new Map();
  const on = (evt, fn) => { if (!listeners.has(evt)) listeners.set(evt, new Set()); listeners.get(evt).add(fn); return () => listeners.get(evt).delete(fn); };
  const fire = (evt, ...a) => { for (const fn of listeners.get(evt) || []) { try { fn(...a); } catch (e) { console.error(e); } } };

  const slides = () => S.deck.slides;
  const current = () => slides()[S.cur] || null;
  const curFile = () => current()?.file || null;
  const fileUrl = (file) => artifactFileUrl(A.id, `project/${file}`);
  const indexOf = (ref) => slides().findIndex((s) => s.id === ref || s.file === ref);

  // ---------- saving: every write to the deck goes through one queue, in order

  const notice = saveNotice(toast, () => Q);
  const away = new Set();          // called when the server can't be reached
  let said = 0, saidNotes = null;  // the status of its last answer, and the notes the server has, when it refused ours
  const Q = createSaveQueue({
    url: `/api/artifacts/${enc(A.id)}/deck/ops`, client: CLIENT, storeKey: `oa-unsaved:${A.id}`,
    fetch: async (url, init) => {
      const res = await fetch(url, init);
      said = res.status;
      saidNotes = said === 409 ? (await res.clone().json().catch(() => null))?.notes ?? null : null;
      return res;
    },
    // Left from an earlier visit, and in now: the deck shown was read before that, and may not have it as the server does.
    onSaved: (j, [b]) => { if (b.meta.recovered) reload(); },
    onRefused: (message, [b]) => {
      b.meta.refused = { message: plain(message), status: said, notes: saidNotes };
      if (b.meta.late || b.meta.recovered) lose(b.ops, b.meta.from);
      if (b.meta.recovered) { saysLost(b.ops, message); reload(); }          // (the deck shown had them in)
    },
    onState: (st, was) => { notice(st, was); if (st.state === "waiting") { for (const fn of [...away]) fn(); away.clear(); } },
  });
  // Without the op it names ("op 1 (slide.move): ...").
  const plain = (message) => String(message || "OpenRender didn't accept it").replace(/^op \d+ \([^)]*\): /, "");
  // Changes of an earlier visit the server refused, other than words on a slide (lose): said, the notes in full.
  function saysLost(ops, why) {
    const rest = ops.filter((o) => o.op !== "slide.html"), notes = rest.map((o) => (o.op === "slide.update" && typeof o.notes === "string" ? o.notes.trim() : "")).filter(Boolean).join(" / ");
    if (!rest.length) return;
    toast(notes ? `Speaker notes from your last visit weren't saved, as they or the slide changed since. You wrote: “${notes.length > 300 ? notes.slice(0, 299) + "…" : notes}”` : `Some changes from your last visit couldn't be saved: ${plain(why)}`, { error: true, ms: notes ? 20000 : 8000 });
  }
  const removedHere = new Set();     // slides deleted from this window: nothing more is said when they go
  function send(ops, meta = {}) {
    for (const o of ops) if (o?.op === "slide.remove") removedHere.add(o.slide);
    const b = Q.add(ops, meta);
    if (document.visibilityState === "hidden") Q.keep();   // a page put away may be closed without a word
    return b;
  }
  // The answer to a batch, or LATE when the server can't be reached or takes too long: the queue goes on with it.
  const LATE = Symbol("late");
  async function answerTo(b) {
    if (Q.state.state === "waiting") return LATE;
    let late, t;
    const gone = new Promise((res) => { late = () => res(LATE); away.add(late); t = setTimeout(late, SLOW); });
    try { return await Promise.race([b.done, gone]); } finally { away.delete(late); clearTimeout(t); }
  }

  // A slide's text on its way, after the page went on without the answer: slide file -> batch. What is changed next
  // is made from it.
  const onTheWay = new Map();
  function goesOn(b) {
    const { file, html } = b.meta;
    b.meta.late = true;
    onTheWay.set(file, b);
    S.known.set(file, html);
    b.done.then((j) => {
      if (onTheWay.get(file) === b) onTheWay.delete(file);
      if (!j) return;
      wrote(file, html, j, b.meta.base);
      if (S.frames.get(file)) loadFrame(S.frames.get(file));      // (one made meanwhile has the slide without them)
    });
  }
  // base: the text it was made from, by its hash. Another than this page last had: someone else's change is under it.
  function wrote(file, html, j, base) {
    const behind = S.hashes?.[file] != null && S.hashes[file] !== base;
    S.texts.set(file, html);
    S.known.set(file, html);
    newHashes(j, [file]);
    markDirty(file);
    if (behind && S.frames.get(file)) loadFrame(S.frames.get(file));
    queueMicrotask(() => { renderLayoutBar(); renderStripItem(file); });
  }
  // The slides' hashes, as the answer to a write of ours has them, or the deck read again. ours: the files that write was about. Others that are
  // new to this page were written by someone else a moment before: they load again. On the hosted site nothing else
  // would say so: its next look (refreshIfChanged) finds the deck as this answer had it.
  function newHashes(j, ours = (j.files || []).map((f) => f.replace(/^project\//, ""))) {
    if (!j.hashes) return;
    const was = S.hashes || {};
    S.hashes = j.hashes;
    for (const { file } of slides()) {
      if (was[file] == null || j.hashes[file] == null || was[file] === j.hashes[file] || ours.includes(file)) continue;
      forget(file);
      markDirty(file);
      if (S.frames.get(file)) loadFrame(S.frames.get(file));
      fire("boardfile", file);
    }
  }
  // Words the page went on with and the server then refused (someone changed or deleted the slide meanwhile): both
  // changes on the slide when they are in different places, else these words on a slide of their own, after it.
  // from: the text the first of them was made from, when this page knows it.
  const lost = new Map();          // slide file or id -> {html: the newest, from}
  const htmlOps = (ops) => ops.filter((o) => o.op === "slide.html");
  const refOf = (o) => o.slide ?? o.file;
  function lose(ops, from = null) {
    const refs = new Set();
    for (const o of htmlOps(ops)) { refs.add(refOf(o)); lost.set(refOf(o), { html: o.html, from: lost.get(refOf(o))?.from ?? from }); }
    for (const ref of refs) if (!Q.pending.some((b) => htmlOps(b.ops).some((o) => refOf(o) === ref))) rescue(ref);
  }
  async function rescue(ref, tries = 0) {
    const { html, from } = lost.get(ref);
    lost.delete(ref);
    let say = null, need = true;
    const j = await run(async () => {
      const s = slides()[indexOf(ref)];
      // Gone, also when this page hasn't heard of it yet.
      const now = s ? await textOf(s.file, { fresh: true, there: true }).catch((e) => { if (e.status === 404) return null; throw e; }) : null;
      if (now == null) { say = "The slide you wrote on was deleted meanwhile. Your words are on a new slide."; return [{ op: "slide.add", html }]; }
      if (now === html) { need = false; return null; }
      const f = S.frames.get(s.file);
      if (f) loadFrame(f);
      const both = from != null && tries < 3 ? B.bothChanges(from, now, html) : null;
      if (both) return [{ op: "slide.html", slide: s.id, html: both, base: B.textHash(now) }];
      say = "Someone changed this slide while you wrote. Your words are on the slide after it.";
      return [{ op: "slide.add", html, after: s.id }];
    }, "Your words", { refused: "Your words aren't on the slide yet" });
    if (j) { if (say) toast(say, { ms: 12000 }); return; }
    if (!need || lost.has(ref)) return;
    // The slide changed again, or can't be read now: once more in a moment.
    lost.set(ref, { html, from });
    setTimeout(() => { if (lost.has(ref)) rescue(ref, tries + 1); }, 1000 * Math.min(15, 2 ** tries));
  }

  // ---------- the bars

  const left = $(".subbar .left");
  const viewBtn = el("button", { type: "button", class: "text-btn", id: "view-btn", "aria-haspopup": "menu" }, `View${icon("down", 13)}`);
  const addBtn = el("button", { type: "button", class: "text-btn", id: "add-slide-btn", "aria-haspopup": "dialog" }, `${icon("plus", 15)}Add slide`);
  left.append(viewBtn, addBtn);
  viewBtn.addEventListener("click", () => openMenu(viewBtn, viewItems()));
  addBtn.addEventListener("click", () => layoutPicker(addBtn, (l) => addSlide(l, { after: current()?.id })));
  if (readOnly) addBtn.hidden = true;
  // Play ▶ and its ▾.
  const play = $("#play-btn");
  play.hidden = false;
  play.dataset.tip = `Present  ${K("⌘↵")}`;
  play.setAttribute("aria-label", "Present");
  const playMore = el("button", { type: "button", class: "icon-btn caret", id: "play-more", "aria-label": "Present options", "aria-haspopup": "menu" }, icon("down", 12));
  const split = el("span", { class: "split", id: "play-split" });
  play.replaceWith(split);
  split.append(play, playMore);
  play.addEventListener("click", () => present({ mode: "full" }));
  playMore.addEventListener("click", () => openMenu(playMore, [
    { head: "Present" },
    ...(canFullScreen() ? [{ label: "Full screen", icon: "fullscreen", hint: K("⌘↵"), onSelect: () => present({ mode: "full" }) }] : []),
    { label: "This window", icon: "play", onSelect: () => present({ mode: "window" }) },
    // The presenter view: this slide, the next, the notes and the time, in a window of its own that drives the slides.
    ...(canPresenterView() ? [{ label: "Presenter view", icon: "monitor", hint: "Notes, next slide", onSelect: () => present({ mode: "presenter" }) }] : []),
    { label: "From the beginning", icon: "reset", hint: K("⇧⌘↵"), onSelect: () => present({ mode: "full", from: 0 }) },
    // A run of the talk timed slide by slide, in the presenter view, from the first slide.
    ...(canPresenterView() ? [{ label: "Rehearse", icon: "clock", hint: "Time each slide", onSelect: () => present({ mode: "presenter", from: 0, rehearse: true }) }] : []),
    "-",
    // Notes printed under the slide for the audience too (a rehearsal on one screen).
    { label: "Show notes to everyone", icon: "notes", checked: pref("oa-present-notes", "off") === "on", onSelect: () => setPref("oa-present-notes", pref("oa-present-notes", "off") === "on" ? "off" : "on") },
  ], { align: "right" }));

  // ---------- the strip, the notes, the grid

  const strip = el("aside", { id: "slide-strip", "aria-label": "Slides" });
  const stripList = el("ol", { class: "strip-list" });
  strip.append(stripList);
  const notesBox = el("div", { id: "slide-notes" });
  const notesTa = el("textarea", { "aria-label": "Speaker notes", placeholder: "Speaker notes. Never shown on the slide.", spellcheck: "true", maxlength: MAX_NOTES });
  // A quiet line over the notes when the slide's words changed since they were made (viewer/slide-said.js).
  const notesSaid = el("div", { class: "notes-changed", role: "status", hidden: "" });
  notesBox.append(notesSaid, notesTa);
  const grid = el("div", { id: "slide-grid", hidden: "" });
  const layoutBar = el("div", { id: "layout-bar", hidden: "" });
  // In the page as it reads: the strip, the slide, its notes.
  stage.before(strip);
  stage.after(grid, notesBox);
  stage.append(layoutBar);
  // Which slide he has in view, and what he did last, told to the server (/viewing): an agent asked "too much text" or "more
  // like this" then knows where he is. Said when the slide changes, after each of his steps, and once a minute while the page
  // is in front.
  const where = (() => {
    let said = "", at = 0, timer = 0;
    // keep: only that this page is still open on that slide; another window of the deck where he did something since
    // stays the one in view (two windows: "this one" is where he works, not whichever spoke last)
    const send = (did, keep = false) => {
      const s = current();
      if (readOnly || !s || document.hidden || S.presenting) return;
      said = s.id; at = Date.now();
      here.viewing = { slide: s.id, at, did: did || (here.viewing?.slide === s.id ? here.viewing.did : null), didAt: did ? at : here.viewing?.didAt };
      fetch(`/api/artifacts/${enc(A.id)}/viewing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slide: s.id, ...(did ? { did } : {}), ...(keep ? { keep: true } : {}) }) }).catch(() => {});
    };
    setInterval(() => { if (Date.now() - at > 55000) send(null, true); }, 60000)?.unref?.();     // (in a test's node, it keeps nothing running)
    document.addEventListener?.("visibilitychange", () => { if (!document.hidden) send(); });
    globalThis.addEventListener?.("focus", () => send());
    return {
      say() { const s = current(); if (s && s.id !== said) { clearTimeout(timer); timer = setTimeout(() => send(), 700); } },
      did(label) { if (label) { clearTimeout(timer); send(label); } },
    };
  })();
  // The lines over the slide come with MORE, which looks for what they say then.
  const none = () => {};
  let fromDoc = { onOther: none }, fromPptx = { check: none, paint: none, onChange: none }, behind = { check: none, onOther: none }, imported = { update: none, el: null };
  // Each has its own place at the top, one under the other, and the slide and a selected text's bar keep off them.
  const linesUp = () => [...stage.querySelectorAll(":scope > .deck-imported, :scope > .deck-from-doc")].filter((el) => !el.hidden);
  function stackLines() {
    let y = 10;
    for (const el of linesUp()) { el.style.top = `${y}px`; y += el.offsetHeight + 6; }
    return y > 10 ? y - 12 : 0;      // how much of the stage's top they take
  }
  function linesShown() { stackLines(); if (S.view === "one") requestAnimationFrame(() => (S.fit ? fit() : fire("view"))); }
  function startLines(m) {
    // A deck made from a doc says when the doc changed since, with one click to take it in (deck-follow.js).
    fromDoc = m.docLine({ stage, id: A.id, docId: A.basedOn?.id || A.origin?.duplicatedFrom || null, readOnly, run: (ops, label) => run(ops, label), shown: linesShown });
    // A PowerPoint of this deck come back from someone: what they changed in the slide in view's words, to take or leave.
    fromPptx = m.backLine({ stage, id: A.id, readOnly, slide: () => (S.view === "grid" || !current() ? null : current()), slides: () => slides(), commit: (file, fn, label) => inside.commitEdits(file, fn, label), go: (i) => go(i), undo: () => undo(), shown: linesShown });
    // A chart or a number from a sheet says when the sheet no longer has it, with one click to take it in; slides other than
    // the shown one too: once for the whole deck, one click takes them all (chart-line.js).
    behind = m.chartLine({ stage, id: A.id, readOnly, slide: () => (S.view === "grid" || !current() ? null : { ...current(), hash: S.hashes?.[current().file] ?? null }), slides: () => slides().map((x) => { const hash = S.hashes?.[x.file] ?? null; return { ...x, hash, plain: hash != null && S.plain?.get(x.file) === hash }; }), run: (ops, label) => run(ops, label), look: () => chartLook(), slideW: () => S.w, shown: linesShown });
    // what differs from the PowerPoint file it came from, in one line, until its ×
    imported = m.importedLine({ stage, id: A.id, deck: () => S.deck, shown: linesShown, go: (sid) => { const i = indexOf(sid); if (i < 0) return; if (S.view === "grid") setView_("one"); go(i); } });
    fromPptx.check();
    render();
  }
  const box = el("div", { class: "slide-box board" });
  world.append(box);
  if (readOnly) notesTa.readOnly = true;

  // ---------- the toolbar under the slide

  const toolbar = $("#toolbar");
  toolbar.hidden = readOnly;
  toolbar.innerHTML = `
    <button type="button" class="icon-btn" data-tool="text" aria-label="Text" data-tip="Text  T">${icon("text", 17)}</button>
    <span class="shape-group"><button type="button" class="icon-btn" data-act="media" aria-label="Picture or video" data-tip="Picture, video or a video link">${icon("image", 17)}</button><button type="button" class="icon-btn shape-more" data-act="media" aria-label="Media options" aria-haspopup="menu">${icon("down", 11)}</button></span>
    <button type="button" class="icon-btn" data-tool="table" aria-label="Table" data-tip="Table">${icon("table", 17)}</button>
    <button type="button" class="icon-btn" data-tool="chart" aria-label="Chart" data-tip="Chart">${icon("chart", 17)}</button>
    <span class="shape-group"><button type="button" class="icon-btn shape-btn" data-tool="rect" aria-label="Rectangle" data-tip="Shapes  R">${icon("rect", 17)}</button><button type="button" class="icon-btn shape-more" data-act="shapes" aria-label="Shapes" aria-haspopup="menu">${icon("down", 11)}</button></span>
    <span class="sep"></span>
    <button type="button" class="text-btn ask" data-act="ask">${icon("sparkle", 15)}Ask agent</button>`;
  if (!readOnly) addToolsToggle(toolbar, () => { if (S.tool) setTool(null); });      // a phone: + and Ask agent, as on a design
  const SHAPES = [["rect", "Rectangle", "rect", "R"], ["rounded", "Rounded rectangle", "roundRect", "⇧R"], ["ellipse", "Ellipse", "ellipse", "O"], ["diamond", "Diamond", "diamond", "D"],
    ["arrow-right", "Arrow right", "blockArrow"], ["arrow-left", "Arrow left", "blockArrow"], ["arrow-up", "Arrow up", "blockArrow"], ["arrow-down", "Arrow down", "blockArrow"],
    ["line", "Line", "line", "L"], ["arrow", "Arrow", "arrow", "⇧L"]];
  toolbar.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tool]"), a = e.target.closest("[data-act]");
    // A chart or a table goes on the slide at once, in the room the words leave, as in Keynote and Google Slides.
    if (t && (t.dataset.tool === "chart" || t.dataset.tool === "table") && current() && !readOnly && S.view === "one") {
      setTool(null);
      const file = curFile(), big = t.dataset.tool === "chart" ? { w: 1100, h: 605 } : { w: 960, h: 240 };
      pictureSpot(file, big).then((r) => insertThing(t.dataset.tool, r, { x: r.x, y: r.y + 20 }));
    } else if (t) setTool(S.tool === t.dataset.tool ? null : t.dataset.tool);
    else if (a?.dataset.act === "media") openMenu(a, [
      { label: "Picture from a file", icon: "image", onSelect: () => pickFile("image") },
      { label: "Video from a file", icon: "video", onSelect: () => pickFile("video") },
      { label: "Embed a video link", icon: "link", onSelect: embedLink },
    ]);
    else if (a?.dataset.act === "shapes") openMenu(a, SHAPES.map(([k, label, ic, key]) => ({ label, icon: ic, hint: key, checked: S.tool === k, onSelect: () => setTool(k) })));
    else if (a?.dataset.act === "ask") askAgent();
  });
  // About what is picked on the slide, else about the slide (i: another one than the one in view).
  function askAgent(i = null) {
    if (i == null && inside.active && inside.askAgent()) return;
    hooks.ask?.(current() ? `About slide ${(i ?? S.cur) + 1}: ` : "");
  }
  function setTool(t) {
    S.tool = t;
    stage.dataset.tool = t || "";
    for (const b of toolbar.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === t));
    const rb = toolbar.querySelector(".shape-btn");
    const sh = SHAPES.find(([k]) => k === t);
    if (sh) { rb.dataset.tool = sh[0]; rb.innerHTML = icon(sh[2], 17); rb.setAttribute("aria-pressed", "true"); }
    else if (!t) { rb.dataset.tool = "rect"; rb.innerHTML = icon("rect", 17); }
    if (t) inside.exit();
  }

  // ---------- what the editor (inspect.js) works with: the slide as a board

  const D = {
    kind: "slides", S, stage, CLIENT, hooks, on, fire,
    get readOnly() { return readOnly; },
    get id() { return A.id; },
    get z() { return S.z; },
    get pageId() { return current()?.id ?? null; },
    canvas: { boards: {} },
    pageOf: (b) => b.page,
    toWorld(cx, cy) { const r = stage.getBoundingClientRect(); return { x: (cx - r.left - S.tx) / S.z, y: (cy - r.top - S.ty) / S.z }; },
    toScreen(x, y) { return { x: x * S.z + S.tx, y: y * S.z + S.ty }; },
    boardUrl: fileUrl,
    item(file) { const f = S.frames.get(file); return f ? { el: box, frame: f.frame } : null; },
    frameWindow: (file) => S.frames.get(file)?.frame?.contentWindow || null,
    frameReady: (file) => !!S.frames.get(file)?.ready,
    pinFrame(file, pin) { if (file && pin && !S.frames.get(file)) frameFor(file); return D.item(file); },
    reloadFrame(file) { const f = S.frames.get(file); if (f) loadFrameNow(f); },
    frameAsks: (file) => asks.get(file) || 0,
    drawAgain(file) { const f = S.frames.get(file); if (f) loadFrame(f); },
    addPicture: () => pickFile("image", { replace: true }),
    editChart: () => editChart(),
    // where a selected text's bar may go besides over or under it: above the slide, and under it (inspect.js)
    barSpots: (h) => [S.ty - h - 6, S.ty + S.h * S.z + 6],
    barAvoid: () => [...linesUp(), layoutBar, toolbar].filter((el) => el && !el.hidden),
    showBoard(file) { const i = indexOf(file); if (i >= 0 && i !== S.cur) go(i); },
    boardsFor: () => (curFile() ? [{ file: curFile(), b: D.canvas.boards[curFile()] }] : []),
    record(entry, label) { push({ label, undo: entry.undo, redo: entry.redo, file: entry.data?.board }); },
    // A slide is written with a slide.html op, refused (409) when it changed since the text it was made from. When the
    // server can't be reached, hangs or breaks, the queue keeps it and the page goes on as if it were written.
    // keepalive: the page is going, and these are the words being typed. undoing: nothing to keep when the slide is gone.
    async writeBoard(file, html, base, { keepalive = false, undoing = false, typed = null } = {}) {
      const ok = (j) => ({ ok: true, status: 200, json: async () => j });
      const from = S.known.has(file) && B.textHash(S.known.get(file)) === base ? S.known.get(file) : null;
      if (keepalive) {
        const w = Q.pending.filter((b) => b.meta.file === file).pop();
        if (w?.meta.html === html) return ok({});
        // Made from the same text as a write still on its way: both changes in one, on top of that one.
        const both = w?.meta.base === base && typed ? B.typedOnTop(typed, w.meta.html, html) : null;
        if (both) { html = both; base = B.textHash(w.meta.html); }
      }
      const b = send([{ op: "slide.html", slide: file, html, base }], { file, html, base, from });
      const j = keepalive ? LATE : await answerTo(b);
      if (j === LATE && !b.meta.refused) { goesOn(b); return ok({}); }
      if (j && j !== LATE) { wrote(file, html, j, base); return ok(j); }
      // Someone deleted the slide meanwhile: the words go on a new one.
      if (!undoing && /^no slide /.test(b.meta.refused.message)) { lose(b.ops, from); return ok({}); }
      return { ok: false, status: b.meta.refused.status, json: async () => ({ error: b.meta.refused.message }) };
    },
    // The text a change is made on: as the server has it, or, when it can't say, as this page last knew it. A write
    // made from an old one is refused (its base), never put over someone's change.
    async boardText(file, { undoing = false } = {}) {
      const b = onTheWay.get(file);
      if (b) return b.meta.html;
      if (Q.state.state === "waiting" && S.known.has(file)) return S.known.get(file);
      try { return await textOf(file, { fresh: true, ms: S.known.has(file) ? READ_AGAIN_MS : READ_MS }); } catch (e) {
        if (e.status === 404 && undoing) e.message = "That slide was deleted.";
        if ((e.status >= 400 && e.status < 500 && (undoing || e.status !== 404)) || !S.known.has(file)) throw e;
        return S.known.get(file);
      }
    },
    // The deck's text styles: classes in theme.css (slide-layouts.js).
    textStyleNow(info) {
      const st = styleOfClass(info?.attrs?.class);
      const size = Math.round(parseFloat(info?.cs?.["font-size"]) || 32);
      const own = Object.fromEntries(B.parseStyle(info?.style || ""));
      const custom = own["font-size"] || own["font-weight"] || own["font-family"];
      return { name: st && !custom ? st.name : "Custom", size };
    },
    withoutTextStyle: (cls) => withStyleClass(cls, null),
    textStylePop(pop, { info, commit, closePop, ownStyles }) { stylePop(pop, info, commit, closePop, ownStyles); },
    // What a comment on an element tells the agent (inspect.js, and describeAt below).
    describeEl: (info) => describeSlideEl(info),
    whereOf: (file) => `on slide ${indexOf(file) + 1}`,
  };
  const inside = initInspect(D, { readOnly });
  // An older version in the version history: marked against the one before, now, or another (deck-versions.js).
  compared = older ? older.initDeckCompare({ A, slides, current, overlay, toScreen: (x, y) => D.toScreen(x, y), zoom: () => S.z, layers: (f) => inside.layers(f), rects: (f, paths) => inside.ask(f, "rects", { paths }), render: () => render() }) : null;
  if (compared) { on("view", () => compared.draw()); on("frame", (file) => { if (file === curFile()) compared.shown(); }); }
  D.inside = inside;

  // The Styles and Custom tabs of the text bar's style menu.
  function stylePop(pop, info, commit, closePop, ownStyles) {
    pop.classList.add("slide-styles");
    const now = styleOfClass(info?.attrs?.class);
    const cs = info?.cs || {};
    const tab = (name) => {
      pop.querySelector(".st-tabs").innerHTML = ["Styles", "Custom"].map((t) => `<button type="button" role="tab" aria-selected="${t === name}" data-t="${t}">${t}</button>`).join("");
      const body = pop.querySelector(".st-body");
      body.replaceChildren();
      if (name === "Styles") {
        // Each style in its own look, scaled down to fit the menu: 24 slide pixels are 12 here, 128 are 22.
        const fam = String(cs["font-family"] || "").replace(/"/g, "'");
        ownStyles?.(body);
        for (const s of TEXT_STYLES) {
          const look = `font-size:${Math.round((12 + (s.size - 24) * (10 / 104)) * 10) / 10}px;font-weight:${s.weight};line-height:1.2;${fam ? `font-family:${fam};` : ""}${s.upper ? "font-variant-caps:all-small-caps;letter-spacing:0.06em;color:var(--accent);" : ""}${s.id === "caption" || s.id === "lead" ? "color:var(--ink-2);" : ""}${parseFloat(s.ls) < 0 ? `letter-spacing:${s.ls};` : ""}`;
          const b = el("button", { type: "button", role: "menuitemradio", "aria-checked": String(now?.id === s.id), class: "st-item" },
            `<span class="check">${now?.id === s.id ? icon("check", 14) : ""}</span><span class="st-name" style="${look}">${esc(s.name)}</span><span class="num">${s.size}</span>`);
          b.addEventListener("click", () => {
            closePop();
            commit({ attrs: { class: withStyleClass(withoutOwn(info?.attrs?.class), s.id) }, style: { "font-size": null, "font-weight": null, "line-height": null, "letter-spacing": null, "font-family": null } }, "Text style");
          });
          body.append(b);
        }
      } else {
        const fam = String(cs["font-family"] || "").split(",")[0].replace(/["']/g, "").trim();
        const FONTS = ["Public Sans", "Inter", "Helvetica Neue", "Arial", "Georgia", "Times New Roman", "Menlo"];
        const fonts = [...new Set([fam, ...FONTS].filter(Boolean))];
        const lh = (() => { const v = cs["line-height"]; const px = parseFloat(v), fs = parseFloat(cs["font-size"]); return /px$/.test(v || "") && fs ? String(Math.round((px / fs) * 100) / 100) : v || "normal"; })();
        body.innerHTML = `<label class="st-row"><span>Font</span><select class="sp-select" data-k="font-family">${fonts.map((f) => `<option${f === fam ? " selected" : ""}>${esc(f)}</option>`).join("")}</select></label>
          <label class="st-row"><span>Weight</span><select class="sp-select" data-k="font-weight">${[[300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Semibold"], [700, "Bold"], [800, "Extra bold"]].map(([w, n]) => `<option value="${w}"${Math.round((Number(cs["font-weight"]) || 400) / 100) * 100 === w ? " selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="st-row"><span>Size</span><span class="sp-num"><input data-k="font-size" value="${Math.round(parseFloat(cs["font-size"]) || 32)}" inputmode="decimal"><span class="unit">px</span></span></label>
          <label class="st-row"><span>Line height</span><span class="sp-num"><input data-k="line-height" value="${esc(lh)}"></span></label>
          <label class="st-row"><span>Letter spacing</span><span class="sp-num"><input data-k="letter-spacing" value="${Math.round((parseFloat(cs["letter-spacing"]) || 0) * 10) / 10}" inputmode="decimal"><span class="unit">px</span></span></label>`;
        const set = (k, v) => {
          if (k === "font-family") v = /\s/.test(v) ? `"${v}", sans-serif` : `${v}, sans-serif`;
          if ((k === "font-size" || k === "letter-spacing") && /^-?[\d.]+$/.test(v)) v += "px";
          commit({ style: { [k]: v || null } }, k === "font-family" ? "Font" : k === "font-weight" ? "Weight" : k === "font-size" ? "Text size" : k === "line-height" ? "Line height" : "Letter spacing");
        };
        for (const s of body.querySelectorAll("select")) s.addEventListener("change", () => set(s.dataset.k, s.value));
        for (const i of body.querySelectorAll("input")) i.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && !composing(e)) set(i.dataset.k, i.value.trim()); });
      }
    };
    pop.innerHTML = `<div class="st-tabs" role="tablist"></div><div class="st-body"></div>`;
    pop.querySelector(".st-tabs").addEventListener("click", (e) => { const t = e.target.closest("[data-t]"); if (t) tab(t.dataset.t); });
    tab("Styles");
  }

  // ---------- frames: the slide shown, and its neighbours ready

  window.addEventListener("message", (ev) => {
    const m = ev.data;
    if (!m || m.source !== "oa-board") return;
    for (const f of S.frames.values()) {
      if (f.frame.contentWindow !== ev.source) continue;
      // The words being typed, until they come back whole: the layouts go at once, and the frame stays.
      if (m.type === "typing") { typing.add(f.file); if (f.file === curFile()) layoutBar.hidden = true; }
      // Typing done: a new slide whose layouts went with its first words fills the stage again.
      if (m.type === "edited") { typing.delete(f.file); if (S.typingZoom) { S.typingZoom = false; fit(); } if (f.file === curFile() && S.padFor === current()?.id) S.padFor = null; inside.settled().then(() => { syncFrames(); renderLayoutBar(); }); }
      if (m.type === "ready") { f.ready = true; typing.delete(f.file); f.frame.classList.add("ready"); fire("frame", f.file); if (f.file === curFile()) { fire("render"); } }
      if (m.type === "key" && !inside.state.editing) onFrameKey(m);
      if (m.type === "files" && f.file === curFile() && !readOnly) droppedInFrame([...(m.files || [])].filter((x) => x instanceof File).slice(0, 10), { x: Number(m.x) || 0, y: Number(m.y) || 0 });
    }
  });
  // Slides with words typed that have not come back from their frame yet.
  const typing = new Set();
  // Typing ends, and its words are written (or on their way): what comes next finds them on the slide.
  async function finishTyping() {
    const files = new Set(typing);
    if (inside.state.editing && inside.state.file) files.add(inside.state.file);
    await Promise.all([...files].map(async (file) => {
      if (S.frames.get(file)?.ready) await inside.ask(file, "stop-edit", { keep: true }, 1500);
      typing.delete(file);
    }));
    await inside.settled();
  }
  // Words of this page that a slide's frame shows and its file does not have yet.
  const wordsIn = (file) => typing.has(file) || inside.typingIn(file) || inside.state.busy > 0
    || onTheWay.has(file) || Q.pending.some((b) => b.meta.file === file);
  function frameFor(file) {
    let f = S.frames.get(file);
    if (f) return f;
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("scrolling", "no");
    frame.setAttribute("tabindex", "-1");
    frame.title = "Slide";
    f = { file, frame, ready: false, v: 0, used: Date.now() };
    S.frames.set(file, f);
    box.append(frame);
    loadFrame(f);
    return f;
  }
  // A frame loads its slide again once the words typed in it are written: a reload would drop them.
  function loadFrame(f) {
    clearTimeout(f.later);
    if (f.v && wordsIn(f.file)) { f.later = setTimeout(() => { if (S.frames.get(f.file) === f) loadFrame(f); }, 200); return; }
    loadFrameNow(f);
  }
  const FRAMES = later("./frame-in.js", { first: true, plain: true });
  const asks = new Map();          // file -> how often it was loaded in a frame (inspect.js shownWhile)
  function loadFrameNow(f) {
    asks.set(f.file, (asks.get(f.file) || 0) + 1);
    f.ready = false;
    f.frame.classList.remove("ready");
    f.frame.width = S.w;
    f.frame.height = S.h;
    f.frame.src = `${fileUrl(f.file)}?v=${++f.v}`;
    FRAMES().then((m) => m.askedFor(f.frame, () => !f.ready, () => loadFrameNow(f)), () => {});
  }
  function dropFrame(file) {
    const f = S.frames.get(file);
    if (!f) return;
    clearTimeout(f.later);
    f.frame.remove();
    S.frames.delete(file);
  }
  // Keep the shown slide, the one before and after it; others go.
  function syncFrames() {
    const keep = new Set([S.cur - 1, S.cur, S.cur + 1].map((i) => slides()[i]?.file).filter(Boolean));
    for (const file of [...S.frames.keys()]) if (!keep.has(file) && file !== inside.state.file && !typing.has(file)) dropFrame(file);
    for (const file of keep) frameFor(file);
    for (const f of S.frames.values()) f.frame.classList.toggle("on", f.file === curFile());
    box.classList.toggle("unsent", unsent.has(curFile()));
    // Known here, so a slide can be deleted or duplicated (and come back) while the server is away.
    if (!readOnly) for (const file of keep) if (!S.known.has(file)) textOf(file).catch(() => {});
  }

  // ---------- the view: the slide fitted in the stage

  function fit() {
    const W = stage.clientWidth, H = stage.clientHeight;
    // Little height (a phone held sideways): the slide takes nearly all of it, with the toolbar just under it.
    const pad = H < 320 ? 8 : PAD, bar = S.toolbarPad || 56;
    // the lines about the file it came from, or one that came back, take their room above the slide
    const top = stackLines();
    const z = Math.max(0.05, Math.min((W - 2 * pad) / S.w, (H - 2 * pad - bar - top) / S.h));
    S.fit = true;
    setView(z, (W - S.w * z) / 2, top + Math.max(pad, (H - top - bar - S.h * z) / 2));
  }
  function zoomTo(z) {
    z = Math.max(0.05, Math.min(4, z));
    const W = stage.clientWidth, H = stage.clientHeight;
    const cx = (W / 2 - S.tx) / S.z, cy = (H / 2 - S.ty) / S.z;
    S.fit = false;
    setView(z, W / 2 - cx * z, H / 2 - cy * z);
  }
  function zoomToSelection() {
    if (!inside.active) { fit(); return; }
    const r = inside.state.info.rect, W = stage.clientWidth, H = stage.clientHeight;
    const z = Math.max(0.05, Math.min(4, (W - 160) / Math.max(40, r.w), (H - 200) / Math.max(40, r.h)));
    S.fit = false;
    setView(z, W / 2 - (r.x + r.w / 2) * z, H / 2 - (r.y + r.h / 2) * z);
  }
  // A phone: a slide's words are a few pixels high when the whole slide shows. Typing in them, the box comes up close,
  // its words at about 16 px and near the top (the keyboard covers the rest); the whole slide again once it is done.
  const fingers = typeof matchMedia === "function" ? matchMedia("(hover: none) and (pointer: coarse)") : null;
  function zoomForTyping() {
    const info = inside.state.info, r = info?.rect;
    if (!fingers?.matches || !r || !S.fit) return;
    const font = parseFloat(info.cs?.["font-size"]) || 32;
    if (font * S.z >= 14) return;
    const W = stage.clientWidth, z = Math.min(4, 16 / font);
    const tx = r.w * z <= W - 32 ? W / 2 - (r.x + r.w / 2) * z : 16 - r.x * z;
    S.typingZoom = true;
    S.fit = false;
    setView(z, tx, 40 - r.y * z);
  }
  let wasEditing = false;
  inside.onChange(() => {
    const now = !!inside.state.editing && inside.state.file === curFile();
    if (now && !wasEditing) zoomForTyping();
    wasEditing = now;
  });
  function setView(z, tx, ty) {
    S.z = z; S.tx = tx; S.ty = ty;
    world.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    placeLayoutBar();
    fire("view");
  }
  // Fitted, the slide fits again; zoomed in (an iPad turned, a window made wider), what was in the middle stays there.
  let shownAt = null;
  new ResizeObserver(() => {
    const was = shownAt, now = shownAt = { w: stage.clientWidth, h: stage.clientHeight };
    if (S.fit) { fit(); return; }
    if (was?.w && now.w && was.w !== now.w) { const v = recentred({ z: S.z, tx: S.tx, ty: S.ty, ...was }, now); setView(v.z, v.tx, v.ty); }
    else fire("view");
  }).observe(stage);
  // Two fingers on a touch screen zoom around the point between them and pan as it moves (pinch.js).
  function zoomAt(px, py, factor) {
    const z = Math.max(0.05, Math.min(4, S.z * factor));
    const wx = (px - S.tx) / S.z, wy = (py - S.ty) / S.z;
    S.fit = false;
    setView(z, px - wx * z, py - wy * z);
  }
  pinchGesture({
    stage, view: () => S, setView: (z, tx, ty) => { S.fit = false; setView(z, tx, ty); }, zoomAt, min: 0.05, max: 4,
    skip: "#el-bar, .pop, .menu, #layout-bar, .deck-imported, .deck-from-doc, input, textarea, [contenteditable]",
  });
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = stage.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, wheelZoom(e, stage.clientHeight));
    } else if (!S.fit) {
      setView(S.z, S.tx - e.deltaX, S.ty - e.deltaY);
    }
  }, { passive: false });

  // ---------- rendering

  function layoutChanged() {
    const { w, h } = sizeOf(S.deck.size);
    const resized = w !== S.w || h !== S.h;
    S.w = w; S.h = h;
    box.style.width = w + "px";
    box.style.height = h + "px";
    D.canvas.boards = Object.fromEntries(slides().map((s, i) => [s.file, { x: 0, y: 0, w, h, title: `Slide ${i + 1}`, page: s.id }]));
    if (resized) { for (const f of S.frames.values()) loadFrame(f); fit(); }
    document.documentElement.style.setProperty("--slide-ratio", `${w} / ${h}`);
    box.style.background = S.deck.background;
  }

  function render() {
    if (S.cur >= slides().length) S.cur = Math.max(0, slides().length - 1);
    behind.check();             // the shown slide's charts against their sheets (asked again only now and then)
    fromPptx.paint();
    where.say();
    layoutChanged();
    document.body.classList.toggle("strip-off", !S.strip || S.view === "grid");
    document.body.classList.toggle("notes-off", !S.notes || S.view === "grid" || !slides().length);
    // (no slide has notes: on a phone the notes take one line; once one has, every slide keeps the same room, so the slide doesn't jump)
    document.body.classList.toggle("no-notes", !slides().some((s) => String(s.notes || "").trim()));
    document.body.classList.toggle("slides-grid", S.view === "grid");
    grid.hidden = S.view !== "grid";
    renderStrip();
    renderEmpty();
    syncFrames();
    renderNotes();
    renderLayoutBar();
    imported.update();
    if (S.view === "grid") renderGrid();
    else if (grid.firstChild) grid.replaceChildren();
    if (location.hash !== (current() ? `#slide-${current().id}` : "") && current() && !/^#comment-/.test(location.hash)) {
      history.replaceState(null, "", `#slide-${current().id}`);
    }
    fire("render");
    compared?.shown();
  }

  function renderEmpty() {
    const empty = $("#empty");
    if (slides().length || !S.loaded) { toolbar.hidden = readOnly; if (empty.dataset.slides) { empty.hidden = true; delete empty.dataset.slides; empty.replaceChildren(); } box.hidden = !slides().length; return; }
    box.hidden = true;
    toolbar.hidden = true;
    empty.hidden = false;
    empty.dataset.slides = "1";
    empty.classList.add("slides-empty");
    empty.innerHTML = `<div class="card">${typeMark("slides", 40, 22)}<h2>This deck is empty</h2><p>${readOnly ? "No slides yet." : "Pick a first slide."}</p><div class="first-layouts">${FIRST_LAYOUTS.map((id) => layoutCard(layoutOf(id))).join("")}</div></div>`;
    for (const b of empty.querySelectorAll("[data-layout]")) b.addEventListener("click", () => addSlide(b.dataset.layout));
    if (readOnly) for (const b of empty.querySelectorAll("[data-layout]")) b.disabled = true;
  }

  // A layout as a small drawing of its parts.
  function layoutCard(l, { small = false } = {}) {
    const bars = {
      blank: "",
      title: '<i class="b xl c"></i><i class="b s c"></i>',
      section: '<i class="b xs"></i><i class="b l"></i>',
      "title-body": '<i class="b m top"></i><i class="b s"></i><i class="b s w8"></i>',
      bullets: '<i class="b m top"></i><i class="b s dot"></i><i class="b s dot"></i><i class="b s dot"></i>',
      "two-columns": '<i class="b m top"></i><span class="cols"><span><i class="b s"></i><i class="b s w8"></i></span><span><i class="b s"></i><i class="b s w8"></i></span></span>',
      table: '<i class="b m top"></i><span class="tbl"></span>',
      numbers: '<i class="b m top"></i><span class="cols stats"><span><i class="b l"></i><i class="b xs"></i></span><span><i class="b l"></i><i class="b xs"></i></span></span><span class="cols stats"><span><i class="b l"></i><i class="b xs"></i></span><span><i class="b l"></i><i class="b xs"></i></span></span>',
      quote: '<i class="b l c q"></i><i class="b xs"></i>',
      "image-caption": '<span class="pic-side"><span class="img"></span><span><i class="b s"></i><i class="b xs"></i><i class="b xs w8"></i></span></span>',
      closing: '<i class="b xl c"></i><i class="b s c"></i>',
    }[l.id];
    return `<button type="button" class="layout-card${small ? " small" : ""}" data-layout="${l.id}"><span class="mini mini-${l.id}">${bars}</span><span class="name">${esc(l.name)}</span></button>`;
  }

  // The Add slide grid: every layout.
  function layoutPicker(anchor, onPick) {
    document.querySelector(".layout-pop")?.remove();
    const pop = el("div", { class: "layout-pop", role: "dialog", "aria-label": "Add slide" });
    pop.innerHTML = `<div class="lp-head">Add slide</div><div class="lp-grid">${LAYOUTS.map((l) => layoutCard(l)).join("")}</div>`;
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + "px";
    pop.style.top = Math.max(8, Math.min(shownBottom() - pop.offsetHeight - 8, r.bottom + 6)) + "px";
    const close = () => { pop.remove(); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc_, true); };
    const away = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const esc_ = (e) => { if (e.key === "Escape" && !composing(e)) { e.stopPropagation(); close(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc_, true);
    pop.addEventListener("click", (e) => { const b = e.target.closest("[data-layout]"); if (b) { close(); onPick(b.dataset.layout); } });
    pop.querySelector("[data-layout]")?.focus();
  }

  // ---------- the strip

  let stripObs = null;
  function renderStrip() {
    const list = slides();
    const want = list.map((s) => s.file);
    const have = [...stripList.querySelectorAll(".strip-item")].map((li) => li.dataset.file);
    const held = inStrip();
    if (want.join("|") !== have.join("|") || !stripList.childElementCount) {
      stripList.replaceChildren(...list.map((s) => stripItem(s)));
      if (!readOnly) {
        const plus = el("li", { class: "strip-add" }, `<button type="button" class="icon-btn" aria-label="Add slide" data-tip="Add slide  ${K("⌃M")}">${icon("plus", 16)}</button>`);
        plus.querySelector("button").addEventListener("click", (e) => layoutPicker(e.currentTarget, (l) => addSlide(l, { after: list[list.length - 1]?.id })));
        stripList.append(plus);
      }
      observeStrip();
    }
    for (const li of stripList.querySelectorAll(".strip-item")) updateStripItem(li);
    stripList.querySelector(".strip-item.on")?.scrollIntoView({ block: "nearest" });
    if (held) toStrip();
  }
  // The keyboard on a slide in the strip, and put there: it goes along with the slide shown.
  const inStrip = () => !!document.activeElement?.closest?.("#slide-strip .thumb");
  function toStrip() {
    const th = stripList.querySelector(".strip-item.on .thumb");
    if (!th || !S.strip || S.view === "grid") return false;
    if (document.activeElement !== th) th.focus({ preventScroll: true });
    return true;
  }
  function stripItem(s) {
    const li = el("li", { class: "strip-item", "data-file": s.file, draggable: readOnly ? "false" : "true" });
    li.innerHTML = `<span class="num"></span><div class="thumb" role="button" tabindex="-1"><div class="thumb-in"></div></div><button type="button" class="icon-btn strip-more" tabindex="-1" aria-label="Slide actions" aria-haspopup="menu">${icon("more", 15)}</button>`;
    li.querySelector(".thumb").addEventListener("click", (e) => { const i = indexOf(s.file); if (i >= 0) pickIn(i, e); });
    li.querySelector(".strip-more").addEventListener("click", (e) => { e.stopPropagation(); const i = indexOf(s.file); if (i >= 0) { go(i); openMenu(e.currentTarget, slideMenu(i)); } });
    li.addEventListener("contextmenu", (e) => { e.preventDefault(); const i = indexOf(s.file); if (i >= 0) { go(i); openMenu(null, slideMenu(i), { x: e.clientX, y: e.clientY }); } });
    // Drag to reorder.
    li.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/x-oa-slide", s.file); e.dataTransfer.effectAllowed = "move"; li.classList.add("dragging"); });
    li.addEventListener("dragend", () => { li.classList.remove("dragging"); clearDrop(); });
    return li;
  }
  // Several slides picked in the strip (Shift: from the one shown to this one; ⌘: this one too), for ⌘C, ⌘V, Delete
  // and dragging them, as in Keynote and Google Slides. The slide shown is one of them.
  const picked = new Set();
  function pickIn(i, e) {
    const id = slides()[i]?.id;
    if (e.shiftKey && slides()[S.cur]) {
      const [a, b] = [Math.min(S.cur, i), Math.max(S.cur, i)];
      picked.clear();
      for (let k = a; k <= b; k++) picked.add(slides()[k].id);
      paintPicked();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && slides()[S.cur]) {
      if (!picked.size) picked.add(slides()[S.cur].id);
      if (picked.has(id) && i !== S.cur) { picked.delete(id); paintPicked(); return; }
      picked.add(id);
      go(i);
      paintPicked();
      return;
    }
    if (picked.size) { picked.clear(); paintPicked(); }
    go(i);
  }
  // the picked ones that are still there, in the deck's order; none when only the one shown is
  const pickedIds = () => { const l = slides().filter((x) => picked.has(x.id)).map((x) => x.id); return l.length > 1 ? l : []; };
  function paintPicked() {
    const on = new Set(pickedIds());
    for (const li of stripList.querySelectorAll(".strip-item")) li.classList.toggle("picked", on.has(slides()[indexOf(li.dataset.file)]?.id));
  }
  function updateStripItem(li) {
    const i = indexOf(li.dataset.file);
    const s = slides()[i];
    if (!s) return;
    li.classList.toggle("on", i === S.cur);
    li.classList.toggle("picked", picked.has(s.id) && pickedIds().length > 1);
    li.classList.toggle("skip", !!s.skip);
    li.querySelector(".num").textContent = String(i + 1);
    // the first slide of a section has the section's name over it
    const sec = s.section && s.section !== slides()[i - 1]?.section ? S.deck.sections.find((x) => x.id === s.section) : null;
    let head = li.querySelector(".strip-sec");
    if (sec && !head) { head = el("div", { class: "strip-sec" }); li.prepend(head); }
    if (head) { if (sec) { head.textContent = sec.name || "Untitled section"; head.title = sec.name || ""; } else head.remove(); }
    li.classList.toggle("sec-start", !!sec);
    const th = li.querySelector(".thumb"), on = i === S.cur;
    th.setAttribute("aria-label", `Slide ${i + 1} of ${slides().length}${s.skip ? ", skipped" : ""}`);
    // The strip is one stop for Tab, on the slide shown, and its ⋯; the arrows go along it.
    if (on) th.setAttribute("aria-current", "true"); else th.removeAttribute("aria-current");
    for (const b of [th, li.querySelector(".strip-more")]) b.setAttribute("tabindex", on ? "0" : "-1");
    fillThumb(li.querySelector(".thumb-in"), s.file, li._visible);
    compared?.markItem(li, s.file, i);
  }
  function renderStripItem(file) {
    const li = stripList.querySelector(`.strip-item[data-file="${CSS.escape(file)}"]`);
    if (li) updateStripItem(li);
    const g = grid.querySelector(`.grid-slide[data-file="${CSS.escape(file)}"] .thumb-in`);
    if (g) fillThumb(g, file, true, { big: true });
  }
  // A slide's picture: the server's when it is up to date, else the slide itself, scaled, while it is in view. The
  // grid's slides are larger than the server's pictures: its first ones are the slides themselves, so they are sharp.
  function fillThumb(inner, file, visible, { big = false } = {}) {
    const url = !S.dirty.has(file) && S.thumbs[file];
    const key = `live:${file}:${S.liveV?.[file] || 0}:${S.w}x${S.h}`;
    const gridRoom = () => document.querySelectorAll("#slide-grid .thumb-in iframe").length - (inner.querySelector("iframe") ? 1 : 0) < GRID_LIVE;
    if (url && !(big && visible && gridRoom())) {
      if (inner.dataset.src !== url) { inner.dataset.src = url; inner.innerHTML = `<img src="${esc(url)}" alt="" draggable="false">`; }
      return;
    }
    if (!visible) { if (inner.dataset.src) { delete inner.dataset.src; inner.replaceChildren(); } return; }
    const live = document.querySelectorAll(big ? "#slide-grid .thumb-in iframe" : "#slide-strip .thumb-in iframe").length;
    if (inner.dataset.src === key) return;
    if (live >= (big ? GRID_LIVE : STRIP_LIVE) && !inner.querySelector("iframe")) return;
    inner.dataset.src = key;
    const scale = (inner.clientWidth || 160) / S.w;
    inner.innerHTML = `<iframe src="${esc(fileUrl(file))}?t=${S.liveV?.[file] || 0}" sandbox="allow-scripts" scrolling="no" tabindex="-1" aria-hidden="true" width="${S.w}" height="${S.h}" style="transform:scale(${scale})"></iframe>`;
  }
  function observeStrip() {
    stripObs?.disconnect();
    stripObs = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const li = en.target;
        li._visible = en.isIntersecting;
        updateStripItem(li);
      }
    }, { root: strip, rootMargin: "200px" });   // the strip runs down, or across on a phone
    for (const li of stripList.querySelectorAll(".strip-item")) stripObs.observe(li);
  }
  // Drop on the strip: before or after the slide under the pointer.
  let dropAt = null;
  stripList.addEventListener("dragover", (e) => {
    if (!e.dataTransfer.types.includes("text/x-oa-slide")) return;
    e.preventDefault();
    const items = [...stripList.querySelectorAll(".strip-item")];
    let at = items.length;
    const across = getComputedStyle(stripList).flexDirection === "row";   // a phone shows the strip as a row
    for (let i = 0; i < items.length; i++) { const r = items[i].getBoundingClientRect(); if (across ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2) { at = i; break; } }
    if (dropAt !== at) {
      clearDrop();
      dropAt = at;
      (items[at] || stripList.querySelector(".strip-add") || items[items.length - 1])?.classList.add(items[at] ? "drop-before" : "drop-after");
    }
  });
  stripList.addEventListener("drop", (e) => {
    const file = e.dataTransfer.getData("text/x-oa-slide");
    e.preventDefault();
    const at = dropAt;
    clearDrop();
    if (!file || at == null) return;
    const from = indexOf(file);
    if (from < 0) return;
    // The picked slides go together when one of them is dragged, in their order, as one Undo.
    const many = pickedIds(), group = many.includes(slides()[from].id) ? many : [slides()[from].id];
    if (group.length === 1 && (at === from || at === from + 1)) return;
    // Before the first slide from the one dropped on that isn't going along, wherever that is by the time they move.
    let k = at;
    while (slides()[k] && group.includes(slides()[k].id)) k++;
    moveGroup(group, slides()[k]?.id || null).then(() => { go(indexOf(file)); paintPicked(); });
  });
  // Slides moved before the slide next (null: to the end), in the deck's order, in one step.
  function moveGroup(group, next) {
    return run(() => {
      const ids = group.filter((id) => slides().some((x) => x.id === id));
      if (next && !slides().some((x) => x.id === next)) next = null;
      let prev = next ? null : slides().filter((x) => !ids.includes(x.id)).pop()?.id;
      return ids.map((id) => { const op = { op: "slide.move", slide: id, ...(next ? { before: next } : prev ? { after: prev } : { index: 0 }) }; prev = id; return op; });
    }, group.length > 1 ? `Move ${group.length} slides` : "Move slide");
  }
  function clearDrop() { dropAt = null; for (const x of stripList.querySelectorAll(".drop-before, .drop-after")) x.classList.remove("drop-before", "drop-after"); }

  function slideMenu(i) {
    const s = slides()[i];
    const ro = readOnly;
    return [
      ...(ro || !hooks.ask ? [] : [{ label: "Ask agent", icon: "sparkle", onSelect: () => askAgent(i) }, "-"]),
      { label: "Duplicate slide", icon: "copy", hint: K("⌘D"), disabled: ro, onSelect: () => duplicateSlide(i) },
      { label: "Copy slide", icon: "copy", hint: K("⌘C"), onSelect: () => copySlide(i) },
      { label: "Paste slide", icon: "copy", hint: K("⌘V"), disabled: ro || !readClip(), onSelect: () => pasteSlide(i) },
      { label: "Copy link to slide", icon: "link", hint: K("⌥⌘L"), onSelect: () => copyLink(i) },
      { label: "Copy link to present from here", icon: "play", onSelect: () => copyLink(i, true) },
      "-",
      { label: s.skip ? "Show slide" : "Skip slide", icon: "eyeOff", disabled: ro, onSelect: () => run([{ op: "slide.update", slide: s.id, skip: !s.skip }], s.skip ? "Show slide" : "Skip slide") },
      { label: "Set as thumbnail", icon: "image", disabled: ro, onSelect: () => hooks.setThumbnail?.(s.file) },
      { label: "Add slide after", icon: "plus", disabled: ro, onSelect: () => addSlide("blank", { after: s.id }) },
      "-",
      { label: "Move", icon: "up", disabled: ro, items: [
        { label: "Move up", icon: "up", disabled: i === 0, onSelect: () => moveSlide(s.id, -1) },
        { label: "Move down", icon: "down", disabled: i === slides().length - 1, onSelect: () => moveSlide(s.id, 1) },
        { label: pickedIds().includes(s.id) ? `Move ${pickedIds().length} slides to…` : "Move to…", icon: "hash", disabled: slides().length < 2, onSelect: () => moveSlideTo(s.id) },
      ] },
      "-",
      { label: "Delete slide", icon: "trash", hint: "⌫", danger: true, disabled: ro, onSelect: () => deleteSlide(i) },
    ];
  }

  function moveSlide(id, by) {
    return run(() => [{ op: "slide.move", slide: id, index: Math.max(0, indexOf(id) + by) }], "Move slide").then(() => go(indexOf(id)));
  }
  // Far in one go: the number the slide will have.
  async function moveSlideTo(id) {
    const many = pickedIds();
    if (many.includes(id)) return movePickedTo(many);
    const n = slides().length, now = indexOf(id) + 1;
    const said = await promptDialog({ title: `Move slide ${now}`, label: `To slide number (1 to ${n})`, placeholder: String(now), confirm: "Move" });
    if (said == null || indexOf(id) < 0) return;
    const to = Number(said.replace(/^slide\s*/i, ""));
    if (!Number.isInteger(to) || to < 1 || to > slides().length) { toast(`A slide number from 1 to ${slides().length}`); return; }
    if (to === indexOf(id) + 1) return;
    return run(() => [{ op: "slide.move", slide: id, index: to - 1 }], "Move slide").then(() => go(indexOf(id)));
  }

  // The picked slides, the first of them to the number said, the rest after it in their order.
  async function movePickedTo(ids) {
    const rest = slides().filter((x) => !ids.includes(x.id)), now = indexOf(ids[0]) + 1, n = rest.length + 1;
    const said = await promptDialog({ title: `Move ${ids.length} slides`, label: `The first of them to slide number (1 to ${n})`, placeholder: String(now), confirm: "Move" });
    if (said == null) return;
    const to = Number(said.replace(/^slide\s*/i, ""));
    if (!Number.isInteger(to) || to < 1 || to > n) { toast(`A slide number from 1 to ${n}`); return; }
    const next = slides().filter((x) => !ids.includes(x.id))[to - 1]?.id || null;
    return moveGroup(ids, next).then((j) => { if (j) { go(indexOf(ids[0])); paintPicked(); } });
  }

  // ---------- speaker notes: saved a moment after the typing stops, and at once when anything else is done. Until the
  // server has them they are what the deck says here, whatever it is read again for.

  const NOTES_MS = 500;
  // base: the notes as the server had them when the typing began, so notes someone else wrote meanwhile are merged in,
  // not written over (deck-notes.js). sent: what this page sent since and has no answer for: the next ones go on top of
  // that, or the page would be refused for its own.
  const typedNotes = new Map();    // slide id -> {value, base, sent, timer, batch}
  const myNotes = new Map();       // slide id -> the notes this page saved last
  function typeNotes(id, value) {
    const n = typedNotes.get(id) || {};
    clearTimeout(n.timer);
    const s = slides().find((x) => x.id === id);
    typedNotes.set(id, { ...n, base: "base" in n ? n.base : s?.notes || "", value, timer: setTimeout(() => saveNotes(id), NOTES_MS) });
    if (s) s.notes = value;
  }
  function saveNotes(only = null) {
    for (const [id, n] of typedNotes) {
      if ((only != null && id !== only) || n.timer == null) continue;
      clearTimeout(n.timer);
      n.timer = null;
      myNotes.set(id, n.value);
      const sent = n.value, b = n.batch = send([notesOp(id, n.sent ?? n.base, sent)]);
      n.sent = sent;
      b.done.then(async (j) => {
        const now = typedNotes.get(id);
        if (j) {
          if (now) now.base = sent;
          if (now?.batch === b && now.timer == null) typedNotes.delete(id);
          newHashes(j); took(j); render(); return;
        }
        // (Typed on since, before the answer: the newer ones hold these too, and say what comes of them.)
        if (now && now.batch !== b) return;
        if (now) now.sent = null;
        // Someone wrote this slide's notes meanwhile: both, on top of theirs. They come with the answer, so ours are
        // never in the page alone, to go with it when it is closed.
        if (b.meta.refused.status === 409 && now?.batch === b) {
          const theirs = b.meta.refused.notes ?? await fetch(`/api/artifacts/${encodeURIComponent(A.id)}/deck`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d?.deck.slides.find((x) => x.id === id)?.notes ?? null, () => null);
          if (theirs != null && typedNotes.get(id) === now) {
            const m = notesAgain(now.base, now.timer == null ? sent : now.value, theirs);
            if (m.clash) toast(`Someone changed these notes while you typed; yours are kept in place of “${m.clash.length > 60 ? m.clash.slice(0, 59) + "…" : m.clash}”`, { ms: 12000 });
            clearTimeout(now.timer);
            if (current()?.id === id && notesTa.value === (now.timer == null ? sent : now.value)) notesTa.value = m.notes;
            const s = slides().find((x) => x.id === id);
            if (s) s.notes = m.notes;
            typedNotes.set(id, { ...now, base: theirs, value: m.notes, timer: 0 });    // (0: to be saved now)
            saveNotes(id);
            return;
          }
        }
        if (now?.batch === b && now.timer == null) typedNotes.delete(id);
        toast(`Notes not saved: ${b.meta.refused.message}`, { error: true }); reload();
      });
    }
  }
  let notesFor = null;
  function renderNotes() {
    const s = current();
    if (document.activeElement === notesTa && notesFor === s?.id) return;
    notesFor = s?.id ?? null;
    notesTa.value = s?.notes || "";
    sayChanged(s);
  }
  // Notes made from a doc that no longer say what the slide says: told, quietly, with one click to take the new words
  // in. Notes somebody typed in are never written over: the new words go at their end.
  let saidFor = null;
  async function sayChanged(s) {
    const ask = saidFor = {};
    const html = s?.notesFrom && !readOnly ? await textOf(s.file).catch(() => null) : null;
    if (ask !== saidFor) return;
    const c = s && html != null && current()?.id === s.id ? notesChanged(s, html) : null;
    notesSaid.hidden = !c;
    if (!c) { notesSaid.replaceChildren(); return; }
    const q = (t) => `“${t.length > 60 ? t.slice(0, 59).trimEnd() + "…" : t}”`;
    const more = (n) => (n > 1 ? ` and ${n - 1} more` : "");
    const line = !c.typed ? "The slide changed since these notes were made."
      : c.added.length ? `New on the slide since these notes: ${q(c.added[0])}${more(c.added.length)}.`
      : `${q(c.gone[0])}${more(c.gone.length)} ${c.gone.length > 1 ? "aren't" : "isn't"} on the slide any more.`;
    const take = !c.typed ? "Take the new words in" : c.added.length ? "Add to the notes" : null;
    notesSaid.innerHTML = `<span>${esc(line)}</span>${take ? `<button type="button" class="text-btn" data-do="take">${esc(take)}</button>` : ""}<button type="button" class="text-btn" data-do="keep">Keep the notes</button>`;
    notesSaid.dataset.slide = s.id;
  }
  notesSaid.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-do]");
    const s = b && slides().find((x) => x.id === notesSaid.dataset.slide);
    if (!s) return;
    const take = b.dataset.do === "take";
    await run(async () => {
      const html = await textOf(s.file, { fresh: true });
      if (!notesChanged(s, html)) return [];
      return [{ op: "slide.update", slide: s.id, ...(take ? takeNewWords(s, html) : keepNotes(s, html)) }];
    }, take ? "Take the new words in" : "Keep the notes");
    notesFor = null;
    renderNotes();
  });
  notesTa.addEventListener("input", () => {
    const s = current();
    if (!s || readOnly) return;
    notesFor = s.id;
    typeNotes(s.id, notesTa.value);
  });
  notesTa.addEventListener("blur", () => saveNotes(notesFor));
  notesTa.addEventListener("keydown", (e) => e.stopPropagation());

  // ---------- the layout strip under a slide nobody has typed on yet

  // A slide's text. Only a text that was read is kept; one that can't be read throws, and what needed it is not done.
  // fresh: as the server has it now. there: never as this page knows it, which may be with words the server refused.
  async function textOf(file, { fresh = false, there = false, ms = READ_MS } = {}) {
    if (onTheWay.has(file)) return onTheWay.get(file).meta.html;
    if (!fresh && S.texts.has(file)) return S.texts.get(file);
    if (!there && Q.state.state === "waiting" && S.known.has(file)) return S.known.get(file);
    const n = S.reads;
    let t, status = 0;
    try { t = await textFrom(fileUrl(file), file, { limit: ms, silent: ms }); } catch (e) { status = e.status || 0; /* t stays undefined */ }
    if (t === undefined) throw Object.assign(new Error(status === 401 ? "You're signed out. Sign in again to save your changes." : "the slide can't be read right now. Try again in a moment."), { status });
    if (n === S.reads) { S.texts.set(file, t); S.known.set(file, t); }
    return t;
  }
  // The same for Delete, Duplicate and Copy: as the server has it, or, when it can't be reached at all, as this page knows it.
  async function textNow(file) {
    try { return await textOf(file, { fresh: true, ms: S.known.has(file) ? READ_AGAIN_MS : READ_MS }); } catch (e) {
      if (e.status || !S.known.has(file)) throw e;
      return S.known.get(file);
    }
  }
  function forget(file) { S.reads++; if (file) S.texts.delete(file); else S.texts.clear(); }
  // Every slide's words in one request, for Find and Replace: on the site each request takes its turn after the one
  // before, so 120 slides read one by one took 7 s on a busy server. One whose words came while it was read, or that
  // aren't the deck's own, is left out and read as before.
  async function readAll() {
    if (slides().filter((s) => !S.texts.has(s.file) && !onTheWay.has(s.file)).length < 4) return;
    const n = S.reads;
    try {
      const res = await fetch(artifactReadUrl(A.id, "deck") + "?texts=1", { cache: "no-store", signal: AbortSignal.timeout?.(READ_MS * 2) });
      const j = res.ok ? await res.json() : null;
      if (!j?.texts || n !== S.reads) return;
      for (const [f, t] of Object.entries(j.texts)) if (typeof t === "string" && !S.texts.has(f) && j.hashes?.[f] === B.textHash(t)) { S.texts.set(f, t); S.known.set(f, t); }
    } catch { /* read one by one */ }
  }
  async function renderLayoutBar() {
    const s = current();
    if (!s || readOnly || S.view === "grid" || !s.layout) { layoutBar.hidden = true; if (s?.id !== S.padFor) S.padFor = null; if (S.toolbarPad !== 56 && !S.padFor) { S.toolbarPad = 56; if (S.fit) fit(); } return; }
    const t = await textOf(s.file).catch(() => null);
    if (current()?.id !== s.id) return;
    const show = t != null && !typing.has(s.file) && untouched(t, current().layout, decorOf(S.deck, current().layout));
    layoutBar.hidden = !show;
    // Room under the slide for the layouts and the toolbar. Once typing starts the layouts go, but the slide keeps
    // its size while it is being typed in, so it doesn't jump under the pointer; when the typing ends it fills the stage.
    if (show) S.padFor = s.id;
    else if (S.padFor !== s.id) S.padFor = null;
    const pad = show || S.padFor === s.id ? 150 : 56;
    if (S.toolbarPad !== pad) { S.toolbarPad = pad; if (S.fit) fit(); }
    if (!show) return;
    if (layoutBar.dataset.for !== s.id + s.layout) {
      layoutBar.dataset.for = s.id + s.layout;
      layoutBar.innerHTML = SWITCH_LAYOUTS.map((id) => layoutCard(layoutOf(id), { small: true }).replace('class="layout-card small"', `class="layout-card small${id === s.layout ? " on" : ""}"`)).join("");
    }
    placeLayoutBar();
  }
  layoutBar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-layout]");
    const s = current();
    if (!b || !s || b.dataset.layout === s.layout) return;
    // Another layout for a slide nobody has written on. Words just typed are written first, and the server has the say:
    // it looks at the slide as it is then, an agent's words too.
    run([{ op: "slide.layout", slide: s.id, layout: b.dataset.layout, fresh: true }], "Layout", { refused: "Couldn't change the layout" })
      .then((j) => { if (j) selectFirstText(s.file); else { forget(s.file); renderLayoutBar(); } });
  });
  layoutBar.addEventListener("pointerdown", (e) => e.stopPropagation());
  function placeLayoutBar() {
    if (layoutBar.hidden) return;
    const p = D.toScreen(0, S.h);
    const W = layoutBar.offsetWidth;
    layoutBar.style.transform = `translate(${Math.round(Math.max(8, S.tx + (S.w * S.z - W) / 2))}px, ${Math.round(p.y + 14)}px)`;
  }

  // ---------- the grid: the slides in rows that fill the width, each with its number above it and its notes under
  // it, every run of slides under its section's line ("Name this section" until it is named)

  function renderGrid() {
    // Typing in a note or a section's name: the grid stays as it is (it is drawn again when that is left).
    const ae = document.activeElement;
    if (grid.contains(ae) && ae.matches("input, textarea")) {
      for (const g of grid.querySelectorAll(".grid-slide")) g.classList.toggle("on", indexOf(g.dataset.file) === S.cur);
      return;
    }
    const ro = readOnly ? " readonly" : "";
    const parts = [];
    for (const r of sectionRuns(S.deck)) {
      const sec = r.section;
      parts.push(`<section class="grid-run"${sec ? ` data-sec="${esc(sec.id)}"` : ""} data-slides="${esc(r.slides.map((s) => s.id).join(" "))}">
        <div class="grid-sec"><input class="sec-name" value="${esc(sec?.name || "")}" placeholder="Name this section" aria-label="Section name" spellcheck="false"${ro}><span class="sec-line"></span>${sec && !readOnly ? `<button type="button" class="icon-btn sec-x" aria-label="Remove section" data-tip="Remove section">${icon("x", 14)}</button>` : ""}</div>
        <div class="grid-rows">`);
      r.slides.forEach((s, k) => {
        const i = slides().indexOf(s);
        parts.push(`<div class="grid-slide${i === S.cur ? " on" : ""}${s.skip ? " skip" : ""}" data-file="${esc(s.file)}" data-id="${esc(s.id)}">
          <div class="grid-head"><span class="num">${i + 1}</span>${readOnly || k === 0 ? "" : `<button type="button" class="text-btn sec-add" data-tip="Start a new section at this slide">${icon("plus", 12)}New section</button>`}</div>
          <div class="thumb" role="button" tabindex="0" aria-label="Slide ${i + 1}"><div class="thumb-in"></div></div>
          <textarea class="grid-notes" rows="1" aria-label="Speaker notes for slide ${i + 1}" placeholder="Speaker notes. Never shown on the slide." maxlength="${MAX_NOTES}"${ro}>${esc(s.notes || "")}</textarea></div>`);
      });
      parts.push(`</div></section>`);
    }
    grid.innerHTML = `<div class="grid-in">${parts.join("") || '<p class="faint">No slides yet.</p>'}</div>`;
    for (const g of grid.querySelectorAll(".grid-slide")) { fillThumb(g.querySelector(".thumb-in"), g.dataset.file, true, { big: true }); compared?.markItem(g, g.dataset.file, indexOf(g.dataset.file)); }
    for (const t of grid.querySelectorAll(".grid-notes")) growNote(t);
  }
  // A note as tall as its words (where field-sizing is not there to do it).
  function growNote(t) { if (CSS.supports?.("field-sizing", "content")) return; t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }
  // The live slides in the grid follow its width.
  new ResizeObserver(() => {
    if (grid.hidden) return;
    for (const f of grid.querySelectorAll(".thumb-in iframe")) f.style.transform = `scale(${(f.parentElement.clientWidth || 160) / S.w})`;
  }).observe(grid);
  grid.addEventListener("click", (e) => {
    const add = e.target.closest(".sec-add");
    if (add) {
      // A section from this slide to the end of the run it is in; its line takes the name.
      const i = indexOf(add.closest(".grid-slide").dataset.id);
      const s = slides()[i];
      const ids = [];
      for (let j = i; j < slides().length && (slides()[j].section ?? null) === (s.section ?? null); j++) ids.push(slides()[j].id);
      const id = "sec-" + randomId(6);
      run([{ op: "section.add", id, name: "", slides: ids }], "New section").then(() => grid.querySelector(`.grid-run[data-sec="${id}"] .sec-name`)?.focus());
      return;
    }
    const x = e.target.closest(".sec-x");
    if (x) { run([{ op: "section.remove", id: x.closest(".grid-run").dataset.sec }], "Remove section"); return; }
    const t = e.target.closest(".grid-slide .thumb");
    if (t) { const i = indexOf(t.closest(".grid-slide").dataset.file); setView_("one"); go(i); }
  });
  grid.addEventListener("keydown", (e) => {
    const inp = e.target.closest(".sec-name, .grid-notes");
    if (!inp) return;
    e.stopPropagation();
    if (composing(e)) return;
    if (e.key === "Enter" && inp.matches(".sec-name")) inp.blur();
    if (e.key === "Escape") inp.blur();
  });
  // A section's name: a run without a section becomes one when it is named.
  grid.addEventListener("change", (e) => {
    const inp = e.target.closest(".sec-name");
    if (!inp || readOnly) return;
    const ops = nameOps(inp);
    if (ops) run(ops, "Name section");
  });
  function nameOps(inp) {
    const runEl = inp.closest(".grid-run"), name = inp.value.replace(/\s+/g, " ").trim(), sec = runEl.dataset.sec;
    if (sec) return name === (S.deck.sections.find((x) => x.id === sec)?.name ?? name) ? null : [{ op: "section.update", id: sec, name }];
    if (!name) return null;
    runEl.dataset.sec = "sec-" + randomId(6);
    return [{ op: "section.add", id: runEl.dataset.sec, name, slides: runEl.dataset.slides.split(" ").filter((id) => indexOf(id) >= 0) }];
  }
  // Notes typed under a slide.
  grid.addEventListener("input", (e) => {
    const t = e.target.closest(".grid-notes");
    if (!t || readOnly) return;
    growNote(t);
    typeNotes(t.closest(".grid-slide").dataset.id, t.value);
  });
  grid.addEventListener("focusout", (e) => {
    const t = e.target.closest?.(".grid-notes");
    if (t) saveNotes(t.closest(".grid-slide").dataset.id);
    // Left the grid's fields: drawn again with what changed meanwhile.
    setTimeout(() => { if (S.view === "grid" && !grid.contains(document.activeElement)) renderGrid(); }, 0);
  });

  // ---------- going between slides

  function go(i, { focus = false } = {}) {
    if (!slides().length) return;
    i = Math.max(0, Math.min(slides().length - 1, i));
    const changed = i !== S.cur;
    if (changed) { inside.exit(); fire("page"); }
    S.cur = i;
    render();
    if (changed) fire("page");
    if (focus) stage.focus({ preventScroll: true });
  }
  function fromHash() {
    const m = /^#slide-(.+)$/.exec(decoded(location.hash || ""));
    if (!m) return;
    const i = indexOf(m[1]);
    if (i >= 0 && i !== S.cur) go(i);
  }
  window.addEventListener("hashchange", fromHash);

  // ---------- deck operations: one after another, each undoable

  let chain = Promise.resolve();
  function inOrder(fn) {
    const p = chain.then(fn);
    chain = p.catch((e) => console.error(e));
    return p;
  }
  // ops: a list, or what makes one when its turn comes, from the deck as it is then (null: nothing to do). Words being
  // typed are written first. -> the server's answer, or null when nothing was done.
  function run(ops, label, { refused = "Not saved" } = {}) {
    if (readOnly) { toast("Read-only. Duplicate to edit."); return Promise.resolve(null); }
    return inOrder(async () => {
      await finishTyping();
      saveNotes();
      let list = ops;
      if (typeof ops === "function") try { list = await ops(); } catch (e) { toast(`${refused}: ${e.message}`, { error: true }); return null; }
      if (!list?.length) return null;
      const j = await apply(list, refused);
      if (j?.undo.length) push((j.entry = { label, ops: j.undo }));
      return j;
    });
  }
  async function apply(ops, refused) {
    // Ids made here: what is added is known also when the answer never came.
    ops = ops.map((o) => ({ ...o, undo: true, ...(o.id ? {} : o.op === "slide.add" ? { id: randomId(8) } : o.op === "section.add" ? { id: "sec-" + randomId(6) } : {}) }));
    const before = S.deck;
    const b = send(ops);
    let j = await answerTo(b);
    if (j === LATE && !b.meta.refused) j = goAhead(b, ops, refused) || await b.done;
    if (j?.ahead) return j;
    if (!j || j === LATE) { toast(`${refused}: ${b.meta.refused.message}`, { error: true }); await reload(); return null; }
    // Applied, and the answer that said how was lost: the same ops on the deck as this page had it.
    if (j.repeated) {
      try {
        const g = applyDeckOps(before, ops, { read: (f) => S.known.get(f) ?? null });
        j = { ...j, results: g.results, files: [...g.files.write.keys(), ...g.files.remove] };
      } catch { j = { ...j, results: [], files: slides().map((s) => s.file) }; }
    }
    j = { ...j, undo: undoOf(j.results) };
    newHashes(j);
    took(j);
    freshen(j.files);
    return j;
  }
  function freshen(files) {
    for (const p of files || []) {
      const file = p.replace(/^project\//, "");
      forget(file);
      markDirty(file);
      const f = S.frames.get(file);
      if (f) loadFrame(f);
    }
    render();
  }
  // The server can't be reached, and has the ops when it is back: the deck shows them now. A slide whose file isn't
  // there yet shows when it is. -> what the server would answer, or null when only it can say.
  const unsent = new Set();        // files of slides added meanwhile
  function goAhead(b, ops, refused) {
    let g;
    try { g = applyDeckOps(S.deck, ops, { read: (f) => S.known.get(f) ?? null }); } catch { return null; }
    const j = { deck: g.deck, results: g.results, undo: undoOf(g.results), files: [...g.files.write.keys(), ...g.files.remove], ahead: true };
    for (const [f, html] of g.files.write) { S.texts.set(f, html); S.known.set(f, html); unsent.add(f); }
    took(j, (d) => d);           // made on what already went ahead
    b.meta.ahead = true;
    render();
    b.done.then((r) => {
      for (const f of g.files.write.keys()) unsent.delete(f);
      if (r) {
        // What the server took out is what Undo puts back: someone may have written on it meanwhile.
        if (j.entry && r.results && !r.repeated) j.entry.ops = undoOf(r.results);
        if (r.results && !r.repeated) j.landed?.(r.results);
        newHashes(r, j.files.map((f) => f.replace(/^project\//, ""))); took(r); freshen(j.files); return;
      }
      S.undo = S.undo.filter((e) => e !== j.entry);
      S.redo = S.redo.filter((e) => e !== j.entry);
      toast(`${refused}: ${b.meta.refused.message}`, { error: true, ms: 15000 });
      reload();
    });
    return j;
  }
  // The deck as the server has it, with what went ahead of it on top.
  function withAhead(deck) {
    for (const b of Q.pending) if (b.meta.ahead) try { deck = applyDeckOps(deck, b.ops, { read: (f) => S.known.get(f) ?? null }).deck; } catch {}
    return deck;
  }
  function took(j, all = withAhead) {
    const id = current()?.id, n = S.cur + 1;
    const bg = S.deck?.background;
    S.answers++;
    S.deck = all(normalizeDeck(j.deck));
    for (const s of slides()) if (typedNotes.has(s.id)) s.notes = typedNotes.get(s.id).value;
    // A new background (here, by undo, or from someone else): every slide loads again with it, and the light or
    // dark text that goes with it; the thumbnails follow.
    if (bg && bg !== S.deck.background) {
      for (const f of S.frames.values()) loadFrame(f);
      for (const s of slides()) markDirty(s.file);
    }
    if (j.hashes) S.hashes = j.hashes;
    // the slides with nothing from a sheet, by the hash they had when the server said so
    if (j.hashes && j.fromSheets) S.plain = new Map(Object.entries(j.hashes).filter(([f]) => !j.fromSheets.includes(f)));
    if (j.theme !== undefined) S.theme = j.theme;
    if (j.rev) S.deckRev = j.rev;
    const i = id ? indexOf(id) : -1;
    if (i >= 0) S.cur = i;
    // the slide shown here is gone: deleted in another window, or by an agent. Said, with the way back.
    else if (id && !removedHere.has(id)) toast(`Slide ${n} was deleted somewhere else. Version history has it.`, { ms: 10000, action: { label: "Version history", onClick: () => document.dispatchEvent(new CustomEvent("oa-versions")) } });
  }

  function push(entry) {
    where.did(entry.label);
    S.undo.push(entry);
    if (S.undo.length > 200) S.undo.shift();
    S.redo = [];
  }
  // Undo and redo wait their turn: what is under way is done, and is the one taken back. only: that step, if it is
  // still the last one.
  function step(from, to, verb, only = null) {
    return inOrder(async () => {
      await finishTyping();
      saveNotes();
      const e = S[from].at(-1);
      if (only && e !== only) return;
      if (!e) { toast(`Nothing to ${verb}`); return; }
      S[from].pop();
      KB.speaker.note(`${verb === "undo" ? "Undid" : "Redid"} ${e.label ? `“${e.label}”` : "a change"}`);
      e.toast?.remove();
      // A change on another slide is taken back where it can be seen: that slide comes up first.
      const there = (id) => { const i = id ? indexOf(id) : -1; if (i >= 0 && i !== S.cur) go(i); };
      there(e.file || e.ops?.find((o) => typeof o.slide === "string" && o.op !== "undo.added")?.slide);
      if (e.ops) {
        // Notes typed here on a slide just added go with it, and come back with it.
        const j = await apply(e.ops.map((o) => (o.op === "undo.added" && myNotes.has(o.slide) ? { ...o, notes: myNotes.get(o.slide) } : o)), `Can't ${verb} that`);
        if (j?.undo.length) S[to].push((j.entry = { label: e.label, ops: j.undo }));
        const back = j && e.ops.find((o) => o.op === "undo.removed");
        if (back) go(indexOf(back.slide.id));
      } else {
        const ok = await e[verb]();
        if (ok === "kept") S[from].push(e); else if (ok !== false && ok !== null) S[to].push(e);
      }
      fire("undid");
    });
  }
  const undo = () => step("undo", "redo", "undo");
  const redo = () => step("redo", "undo", "redo");

  // ---------- slides

  async function addSlide(layout, { after = null, html = null, notes, select = true } = {}) {
    const at = after != null ? { after } : {};
    const op = { op: "slide.add", ...(html ? { html, ...(layout ? { layout } : {}) } : { layout }), ...at };
    if (notes) op.notes = notes;
    op.id = randomId(8);
    const j = await run([op], "Add slide", { refused: "Couldn't add the slide" });
    const i = j ? indexOf(op.id) : -1;
    if (i < 0) return;
    go(i);
    if (select && !html) selectFirstText(slides()[i].file);
  }
  // A new slide from a layout: its first words selected, ready to type.
  async function selectFirstText(file) {
    const f = frameFor(file);
    for (let n = 0; n < 60 && !f.ready; n++) await new Promise((r) => setTimeout(r, 50));
    if (!f.ready || curFile() !== file) return;
    const layers = await inside.layers(file);
    // The heading first (a section's title, not its eyebrow), else the first words.
    const find = (list, roles) => { for (const n of list) { if (roles.includes(n.role)) return n; const k = find(n.kids || [], roles); if (k) return k; } return null; };
    const first = find(layers, ["Heading"]) || find(layers, ["Text"]);
    if (!first || curFile() !== file || inside.state.editing) return;
    await inside.select(file, first.run);
    // (a phone raises its keyboard only in a tap: the words are picked, and a tap on them types)
    if (curFile() === file && !touchOnly()) inside.editText();
  }
  async function duplicateSlide(i) {
    const id = randomId(8), from = slides()[i].id;
    const j = await run(async () => {
      const s = slides()[indexOf(from)];
      if (!s) return null;
      const html = await textNow(s.file);
      return [{ op: "slide.add", id, html, after: s.id, notes: s.notes, ...(s.notesFrom ? { notesFrom: s.notesFrom } : {}), ...(s.layout ? { layout: s.layout } : {}), ...(s.pptxLayout ? { pptxLayout: s.pptxLayout } : {}), ...(s.transition ? { transition: s.transition } : {}), ...(s.section ? { section: s.section } : {}) }];
    }, "Duplicate slide", { refused: "Couldn't duplicate the slide" });
    if (j) go(indexOf(id));
  }
  // What this page shows of a slide it deletes, and what went with the deleted ones (results) that someone changed since
  // (deck-notes.js unseenChange), by what the server took out: Undo brings that back too.
  const shownOf = (s) => ({ text: S.known.get(s.file) ?? S.texts.get(s.file) ?? null, hash: S.hashes?.[s.file] ?? null, notes: s.notes || "" });
  function unseenIn(seen, results) {
    const out = [];
    for (const o of (results || []).flatMap((r) => r?.undo || [])) {
      const was = o.op === "undo.removed" ? seen.get(o.slide?.id) : null;
      const what = was && unseenChange({ text: was.text ?? was.hash, notes: was.notes }, { text: was.text != null ? o.html : B.textHash(o.html), notes: o.slide.notes || "" });
      if (what) out.push(what);
    }
    return out.length > 1 ? `words or notes of ${out.length} of them` : out[0] || null;
  }
  // Deleted while the server was away, and it had more on it than this page knew: said once it is known.
  const saysLater = (j, seen) => { if (j.ahead) j.landed = (results) => { const what = unseenIn(seen, results); if (what) toast(`What you deleted while OpenRender couldn't be reached went with ${what} as someone changed them since you saw it. Undo brings it back`, { ms: 15000 }); }; };
  // The slides picked in the strip, in one step that one Undo brings back.
  async function deletePicked() {
    const ids = pickedIds();
    if (!ids.length) return;
    if (ids.length >= slides().length) { toast("A deck keeps at least one slide"); return; }
    const first = Math.min(...ids.map((id) => slides().findIndex((x) => x.id === id)));
    const seen = new Map();
    const j = await run(() => slides().filter((x) => ids.includes(x.id)).map((s) => { seen.set(s.id, shownOf(s)); return { op: "slide.remove", slide: s.id }; }), `Delete ${ids.length} slides`, { refused: "Couldn't delete the slides" });
    if (!j) return;
    saysLater(j, seen);
    picked.clear();
    go(Math.min(first, slides().length - 1));
    const what = unseenIn(seen, j.results), entry = j.entry, said = `${ids.length} slides deleted${what ? `, with ${what} as someone changed them since you saw them` : ""}`;
    if (entry && S.undo.includes(entry)) entry.toast = toast(said, { action: { label: "Undo", onClick: () => step("undo", "redo", "undo", entry) } });
    else toast(said);
  }
  async function deleteSlide(i) {
    const id = slides()[i]?.id;
    if (!id) return;
    let n = i + 1;
    const seen = new Map();
    const j = await run(async () => {
      const k = indexOf(id), s = slides()[k];
      if (!s) return null;
      n = k + 1;
      seen.set(id, shownOf(s));
      // Deleted only when its words are known, for Undo. A slide whose file is gone has none.
      try { await textNow(s.file); } catch (e) { if (e.status !== 404) throw e; }
      return [{ op: "slide.remove", slide: id }];
    }, "Delete slide", { refused: "Couldn't delete the slide" });
    if (!j) return;
    saysLater(j, seen);
    const what = unseenIn(seen, j.results);
    const said = what ? `Slide ${n} deleted, with ${what} as someone changed them since you saw it` : `Slide ${n} deleted`;
    // The toast's Undo undoes this delete only, and goes once it is undone (⌘Z); the slide back is the one shown.
    const entry = j.entry;
    if (!entry) { toast(said, what ? { ms: 12000 } : {}); return; }
    if (S.undo.includes(entry)) entry.toast = toast(said, { action: { label: "Undo", onClick: () => step("undo", "redo", "undo", entry) }, ...(what ? { ms: 12000 } : {}) });
  }
  // The layout of the deck's PowerPoint file a slide goes out on, by its name, so a slide pasted into a deck from the same
  // file (or another with a layout of that name) goes out on it too.
  const fileLayoutOf = (x) => { const l = x.pptxLayout && (S.deck?.pptxLayouts || []).find((y) => y?.part === x.pptxLayout); return l ? { pptxName: l.name } : {}; };
  const pasteFileLayout = (x) => { const l = x.pptxName && (S.deck?.pptxLayouts || []).find((y) => y?.name === x.pptxName); return l ? { pptxLayout: l.part } : {}; };
  function readClip() { try { return JSON.parse(localStorage.getItem(CLIP) || "null"); } catch { return null; } }
  async function copySlide(i) {
    const many = pickedIds();
    if (many.length) {
      await finishTyping();
      const list = [];
      for (const id of many) {
        const x = slides().find((y) => y.id === id);
        if (!x) continue;
        try { list.push({ html: await textNow(x.file), notes: x.notes, layout: x.layout || null, ...fileLayoutOf(x) }); } catch (e) { toast(`Couldn't copy the slides: ${e.message}`, { error: true }); return; }
      }
      try { localStorage.setItem(CLIP, JSON.stringify({ ...list[0], list })); } catch {}
      try { await navigator.clipboard.writeText(list.map((x) => x.html).join("\n")); } catch {}
      toast(`${list.length} slides copied`);
      return;
    }
    const s = slides()[i];
    let html;
    await finishTyping();
    try { html = await textNow(s.file); } catch (e) { toast(`Couldn't copy the slide: ${e.message}`, { error: true }); return; }
    try { localStorage.setItem(CLIP, JSON.stringify({ html, notes: s.notes, layout: s.layout || null, ...fileLayoutOf(s) })); } catch {}
    try { await navigator.clipboard.writeText(html); } catch {}
    toast(`Slide ${i + 1} copied`);
  }
  function pasteSlide(i = S.cur) {
    const c = readClip();
    if (!c?.html) { toast("Copy a slide first"); return; }
    const list = Array.isArray(c.list) && c.list.length ? c.list : [c];
    let after = slides()[i]?.id;
    const ops = list.map((x) => { const id = randomId(8), op = { op: "slide.add", id, html: x.html, ...(x.layout ? { layout: x.layout } : {}), ...pasteFileLayout(x), notes: x.notes || "", ...(after ? { after } : {}) }; after = id; return op; });
    run(ops, list.length > 1 ? `Paste ${list.length} slides` : "Paste slide", { refused: list.length > 1 ? "Couldn't paste the slides" : "Couldn't paste the slide" }).then((j) => { if (j) { picked.clear(); for (const o of ops) picked.add(o.id); go(indexOf(ops.at(-1).id)); paintPicked(); } });
  }
  function copyLink(i, presents = false) {
    const s = slides()[i];
    const url = `${location.origin}/a/${enc(A.id)}${presents ? "?present" : ""}#slide-${s.id}`;
    navigator.clipboard?.writeText(url).then(() => toast(presents ? "Link copied: it opens the show at this slide" : "Link to the slide copied"), () => toast(url, { ms: 6000 }));
  }

  // ---------- adding things from the toolbar, where they are dropped

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || S.presenting || !current()) return;
    if (stage.classList.contains("commenting")) return;
    if (e.target.closest("#el-bar, .pop, #layout-bar, .deck-imported, .deck-from-doc, .in-handle, .tbl-btn")) return;
    const w = D.toWorld(e.clientX, e.clientY);
    const onSlide = w.x >= 0 && w.y >= 0 && w.x <= S.w && w.y <= S.h;
    if (S.tool) { if (onSlide) placeTool(e, w); else setTool(null); return; }
    if (S.space) { pan(e); return; }
    const file = curFile();
    // A finger on a slide zoomed in, with nothing selected: a drag moves around the slide (on it or on the grey round
    // it), and a tap does what a click does once the finger lifts.
    if (e.pointerType === "touch" && !S.fit && !inside.active) { fingerPan(e, () => { if (!onSlide) inside.exit(); else if (curFile() === file) holdKeysFor(inside.enter(file, w)); }); return; }
    if (!onSlide) { inside.exit(); return; }
    // Shift-click: one more picked, or one taken out of what is picked (⌘G groups them, ⌫ deletes them)
    if (e.shiftKey && inside.active && inside.state.file === file && !inside.state.editing) { inside.togglePick(file, w); return; }
    if (inside.active && inside.state.file === file) {
      if (inside.down(e, file, w)) { if (inside.state.picking) holdKeysFor(inside.state.picking); return; }
    }
    holdKeysFor(inside.enter(file, w));
  });
  // Typing by a phone's keyboard (the page's, pinch.js): a tap in the words moves the caret there and the typing goes
  // on. The slide's frame doesn't take that tap (it would take the keyboard and end the typing).
  let caretTap = null;
  stage.addEventListener("pointerdown", (e) => {
    caretTap = null;
    if (e.pointerType !== "touch" || !inside.state.editing || inside.state.file !== curFile() || !touchKeyboard.holding()) return;
    const r = inside.screenRect(), b = stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (!r || x < r.x - 8 || y < r.y - 8 || x > r.x + r.w + 8 || y > r.y + r.h + 8) return;
    caretTap = { x: e.clientX, y: e.clientY };
    touchKeyboard.keep();
    e.stopImmediatePropagation();
  }, true);
  stage.addEventListener("pointerup", (e) => {
    const t = caretTap;
    caretTap = null;
    if (!t) return;
    e.stopImmediatePropagation();
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 10) inside.caretAt(D.toWorld(e.clientX, e.clientY));
  }, true);
  // A finger's tap on the words already selected types in them: the phone's keyboard is raised in the tap itself
  // (pinch.js), since the slide's frame only starts typing after it. What counts is what was selected when the finger
  // came down (the press itself may select other words by the time it lifts).
  let touchAt = null;
  stage.addEventListener("pointerdown", (e) => {
    touchAt = null;
    if (e.pointerType !== "touch" || readOnly || S.tool || S.presenting || !inside.typable || stage.classList.contains("commenting")) return;
    if (e.target.closest?.("#el-bar, .pop, #layout-bar, .deck-imported, .deck-from-doc, .in-handle, .tbl-btn, .handle")) return;
    const r = inside.screenRect(), b = stage.getBoundingClientRect();
    if (!r || inside.state.file !== curFile()) return;
    const x = e.clientX - b.left, y = e.clientY - b.top;
    if (x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) return;
    touchAt = { x: e.clientX, y: e.clientY, run: String(inside.state.run), file: inside.state.file };
  }, true);
  stage.addEventListener("pointerup", (e) => {
    const t = touchAt;
    touchAt = null;
    if (!t || e.pointerType !== "touch" || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
    if (!inside.typable || inside.state.file !== t.file || String(inside.state.run) !== t.run) return;
    touchKeyboard.raise(e.clientX, e.clientY);
    inside.typeAt(D.toWorld(e.clientX, e.clientY));
  });
  function holdKeysFor(entering) {
    // Keys still held for an earlier click stay: they are pressed again once this one's selection is there.
    S.entering = entering;
    S.heldKeys ||= [];
    entering.finally(() => { if (S.entering === entering) { S.entering = null; replayHeldKeys(); } });
  }
  // Keys typed while a click's selection is still on its way are held, then pressed again once it is there: on a
  // text they go into its words, else they act as they would have.
  function replayHeldKeys() {
    const keys = S.heldKeys || [];
    S.heldKeys = [];
    for (const m of keys) {
      // Up and down are the caret's in the words, which can't be given them now: never the next slide instead.
      if (inside.state.editing && /^(ArrowUp|ArrowDown|PageUp|PageDown)$/.test(m.key)) continue;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code, shiftKey: m.shift, bubbles: true, cancelable: true }));
    }
  }
  // Double-click: the words of the text (or the table cell) there, typed in with the caret where it was clicked.
  // The first click's selection may still be on its way: it is waited for.
  stage.addEventListener("dblclick", async (e) => {
    const w = D.toWorld(e.clientX, e.clientY);
    if (!current() || S.tool || S.presenting || w.x < 0 || w.y < 0 || w.x > S.w || w.y > S.h) return;
    if (e.target.closest("#el-bar, .pop, #layout-bar, .deck-imported, .deck-from-doc")) return;
    // Keys pressed from here until the words have the caret are held (End is the caret's, not the last slide's;
    // Return and a letter go into these words, not into whatever the deck's own keys would open), then typed in.
    const file = curFile(), first = S.entering;
    const going = (async () => {
      await first?.catch(() => {});
      if (inside.state.editing || curFile() !== file) return false;
      return inside.editAt(file, w);
    })();
    holdKeysFor(going);
    const typing = await going.catch(() => false);
    // A layout's empty picture: pick one from the computer to fill it.
    const st = inside.state;
    if (!typing && !readOnly && inside.active && st.file === curFile() && st.info?.attrs?.["data-oa-image"] != null) pickFile("image");
    else if (!typing && !readOnly && inside.active && st.file === curFile() && st.info?.attrs?.["data-oa-chart"] != null) editChart();
  });
  stage.addEventListener("pointercancel", () => { touchAt = null; });
  stage.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (S.tool && (e.held || e.pointerType === "touch")) return;      // a finger placing something holds still
    touchAt = null;      // a held finger's lift types nothing behind the menu
    const w = D.toWorld(e.clientX, e.clientY);
    if (current() && w.x >= 0 && w.y >= 0 && w.x <= S.w && w.y <= S.h) inside.menu(e, curFile(), w);
  });
  function fingerPan(e, tap) {
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY, tx = S.tx, ty = S.ty;
    let moved = false;
    const mv = (ev) => {
      if (ev.pointerId !== id || (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8)) return;
      moved = true;
      setView(S.z, tx + ev.clientX - x0, ty + ev.clientY - y0);
    };
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      removeEventListener("pointermove", mv); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      if (ev.type === "pointerup" && !moved) tap();
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  }
  function pan(e) {
    const x0 = e.clientX, y0 = e.clientY, tx = S.tx, ty = S.ty;
    S.fit = false;
    const mv = (ev) => setView(S.z, tx + ev.clientX - x0, ty + ev.clientY - y0);
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  // Press, drag to size (or just click), and the thing goes there.
  function placeTool(e, w0) {
    const tool = S.tool;
    const ghost = el("div", { class: "place-ghost" });
    overlay.append(ghost);
    let w1 = w0;
    const draw = () => {
      const a = D.toScreen(Math.min(w0.x, w1.x), Math.min(w0.y, w1.y));
      Object.assign(ghost.style, { left: a.x + "px", top: a.y + "px", width: Math.abs(w1.x - w0.x) * S.z + "px", height: Math.abs(w1.y - w0.y) * S.z + "px" });
    };
    const mv = (ev) => { w1 = D.toWorld(ev.clientX, ev.clientY); draw(); };
    const up = (ev) => {
      removeEventListener("pointermove", mv);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      ghost.remove();
      if (ev.type === "pointercancel") return;
      let x = Math.min(w0.x, w1.x), y = Math.min(w0.y, w1.y), w = Math.abs(w1.x - w0.x), h = Math.abs(w1.y - w0.y);
      const small = w < 12 && h < 12;
      setTool(null);
      insertThing(tool, small ? null : { x, y, w, h }, w0);
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  const px = (n) => `${Math.round(n)}px`;
  function insertThing(tool, r, at) {
    const file = curFile();
    if (!file) return;
    // A click: text and tables start at the point, shapes sit around it.
    const pos = (w, h, corner = false) => {
      const R = r || (corner ? { x: at.x, y: at.y - 20, w, h } : { x: at.x - w / 2, y: at.y - h / 2, w, h });
      const x = Math.max(0, Math.min(S.w - 20, R.x)), y = Math.max(0, Math.min(S.h - 10, R.y));
      return { x, y, w: R.w, h: R.h, css: `position: absolute; left: ${px(x)}; top: ${px(y)}; width: ${px(R.w)}` };
    };
    let html, edit = false, label = "Add";
    if (tool === "chart") {
      // The numbers first: Cancel leaves nothing on the slide.
      const w = Math.min(1200, Math.max(480, r?.w || 1100)), h = Math.min(S.h - 40, Math.max(300, r?.h || Math.round(w * 0.55)));
      const p = pos(w, h, true);
      use(MORE, (m) => chartLook().then((look) => m.openChartEditor({ rows: m.START_ROWS, look, sheets: chartSheets, done: (spec) => addToSlide(file, m.chartHtml({ ...spec, deck: true }, { x: Math.min(p.x, S.w - w), y: Math.min(p.y, S.h - h), w, h }, look), "Add chart").then(() => spec.from && behind.check(true)) })));
      return;
    }
    if (tool === "text") {
      const p = pos(Math.min(720, S.w - at.x - 40), 60, true);
      html = `<p class="t-body" data-oa-placeholder="Text" style="${p.css}; margin: 0"></p>`;
      edit = true; label = "Add text";
    } else if (tool === "table") {
      const p = pos(Math.min(960, Math.max(320, S.w - at.x - 40)), 240, true);
      html = `<table class="oa-table" style="${p.css}"><tbody><tr><th>Column</th><th>Column</th><th>Column</th></tr><tr><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td></tr></tbody></table>`;
      label = "Add table";
    } else {
      const line = tool === "line" || tool === "arrow";
      const p = pos(line ? 480 : 360, line ? (tool === "arrow" ? 32 : 6) : 240);
      const h = line ? (tool === "arrow" ? 32 : 6) : Math.max(8, Math.round(p.h));
      const fill = line ? "" : "; background: #c9d6f7";
      html = `<div data-oa-shape="${tool}" style="${p.css}; height: ${px(h)}${fill}"></div>`;
      label = "Add shape";
    }
    addToSlide(file, html, label, { edit: edit || tool === "table", cell: tool === "table" });
  }
  // The deck's colours and font for a chart (theme.css), on this deck's background.
  async function chartLook(sy = null) {
    const { systemLook, lookOf } = await whenUsed(MORE());
    let css = "";
    try { const r = await fetch(fileUrl("theme.css")); if (r.ok) css = await r.text(); } catch {}
    return systemLook({ ...lookOf(css, S.deck.background), slideW: S.w }, sy || { kit: systemUsed() });
  }
  // The charts that don't follow the deck's design system (deck-look-charts.js). chartsOff() -> how many, or null
  // while that isn't known yet. recolour(sy) draws them in the colours the system has now, one Undo; sy: what the server
  // says of the system, when it was just asked -> {n, undo()}, n 0 when there were none, or null when it wasn't saved.
  async function chartsOff(ms = 700) {
    if (readOnly || !systemUsed() || systemUsed().before) return 0;
    const look = await chartLook(), { chartsOnSystem } = MORE.now(), all = Promise.all(slides().map(async (s) => chartsOnSystem(await textOf(s.file), look).n)).then((n) => n.reduce((x, y) => x + y, 0), () => null);
    return Promise.race([all, new Promise((r) => setTimeout(r, ms, null))]);
  }
  async function recolour(sy = null) {
    let n = 0;
    const j = await run(async () => {
      const look = await chartLook(sy), { chartsOnSystem } = MORE.now(), list = slides(), texts = await Promise.all(list.map((s) => textOf(s.file))), ops = [];
      for (const [i, s] of list.entries()) if (/data-oa-chart/.test(texts[i])) {
        const t = await textNow(s.file), r = chartsOnSystem(t, look);
        if (r.n) { ops.push({ op: "slide.html", slide: s.id, html: r.html, base: B.textHash(t) }); n += r.n; }
      }
      return ops;
    }, "Recolour the charts");
    return j ? { n, undo: () => step("undo", "redo", "undo", j.entry) } : n ? null : { n: 0 };
  }
  // The selected chart, in the editor; Done draws it again in its place, the same size.
  // His sheets for a chart's From a sheet (slide-chart.js): the link is the one an agent's chart from a sheet has.
  const chartSheets = readOnly ? null : {
    list: async () => (await (await fetch("/api/artifacts")).json()).filter((x) => x.type === "sheet").map((x) => ({ id: x.id, title: x.title || x.name || "Sheet" })),
    tabs: async (sid) => (await (await fetch(`/api/artifacts/${encodeURIComponent(sid)}/sheet/info`)).json()).sheets || [],
    link: (sheet, tab, range) => MORE().then((m) => m.readFrom({ sheet, ...(tab ? { tab } : {}), range }, (t, r, at) => m.sheetRows(sheet, t, r, at))),
  };
  const editChart = () => use(MORE, editChartWith);
  async function editChartWith({ specOf, openChartEditor, chartHtml }) {
    const st = inside.state, file = st.file, at = st.src, attrs = st.info?.attrs || {};
    if (readOnly || !file || !at || attrs["data-oa-chart"] == null) return;
    const now = specOf(attrs["data-oa-chart"]);
    if (!now) { toast("This chart's numbers can't be read here; ask your agent to change it."); return; }
    const style = String(attrs.style || st.info?.style || ""), num = (k) => Number(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*(-?[\\d.]+)px`).exec(style)?.[1]);
    const r = st.info?.rect, z = S.z || 1;
    const box = { x: num("left") || 0, y: num("top") || 0, w: num("width") || (r ? r.w / z : 960), h: num("height") || (r ? r.h / z : 540) };
    const look = await chartLook();
    const was = attrs["data-oa-chart"];
    openChartEditor({ type: now.type, title: now.title, values: now.values, rows: now.rows, look, sheets: chartSheets, from: now.kept.from || null, keep: { ...(now.kept.colours ? { colours: now.kept.colours } : {}), ...(now.kept.deck ? { deck: true } : {}), ...(now.kept.legend != null ? { legend: now.kept.legend } : {}) }, done: (spec) => addToSlide(file, chartHtml({ ...spec, ...(now.kept.colours ? { colours: now.kept.colours } : {}), ...(now.kept.deck ? { deck: true } : {}), ...(now.kept.legend != null ? { legend: now.kept.legend } : {}) }, box, look), "Edit chart", { replace: { path: at, is: (n) => B.attrOf(n, "data-oa-chart") === was } }).then(() => behind.check(true)) });
  }
  // As the slide's last element: on top of the others. replace: {path, is(node)}, in the place of that element while it
  // is still the one there (the picture took a while to arrive, and the slide may have changed).
  function addToSlide(file, html, label, { edit = false, replace = null, cell = false } = {}) {
    return inside.commitEdits(file, (text) => {
      const root = B.parse(text), body = B.bodyOf(root);
      const there = replace && B.nodeAt(root, replace.path);
      if (there && replace.is(there)) return { edits: [{ op: "replace", path: replace.path, html }], select: replace.path };
      const index = B.kids(body).length;
      // A new table: its first cell, ready to type.
      return { edits: [{ op: "insert", parent: [], index, html }], select: cell ? [index, 0, 0, 0] : [index] };
    }, label, { edit });
  }

  // Image or video from a file, into the artifact's assets.
  function pickFile(kind, opts = {}) {
    const input = el("input", { type: "file", accept: kind === "image" ? "image/*" : "video/*", hidden: "" });
    document.body.append(input);
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      input.remove();
      if (f) await addMedia(f, kind, opts);
    });
    input.click();
  }
  async function addMedia(f, kind, opts = {}) {
    const file = curFile();
    if (!file) return;
    // What is selected now, before the file is sent. An empty picture of a layout: the picture goes there.
    const st = inside.state;
    const ph = inside.active && st.file === file && st.info?.attrs?.["data-oa-image"] != null ? st.src : null;
    const wasAt = st.src, empty = { path: ph, is: (n) => B.attrOf(n, "data-oa-image") != null };
    // Replace picture (only that button): the new one in the selected one's place, with its class and its place on
    // the slide. A picture added any other way (a file, a drop, a paste) is a new one, even with a picture selected.
    const was = opts.replace && inside.active && st.file === file && st.info?.tag === "img" && st.src ? { ...(st.info.attrs || {}), style: st.info.style || null } : null;
    const busy = toast("Adding…", { ms: 30000 });
    let name;
    try {
      f = await (await whenUsed(MORE())).webPicture(f, { most: await mostFor(f) });
      await fitsHere(f);
      name = `${kind}-${randomId(8)}.${(/\.([a-z0-9]{1,5})$/i.exec(f.name)?.[1] || (kind === "image" ? "png" : "mp4")).toLowerCase()}`;
      const res = await fetch(`/api/artifacts/${enc(A.id)}/files/assets/${enc(name)}`, { method: "PUT", body: f, headers: { "content-type": f.type || "application/octet-stream" } });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
    } catch (e) { busy.remove(); toast(`Couldn't add it: ${e.message}`, { error: true }); return; }
    busy.remove();
    const src = `../assets/${name}`;
    if (kind === "image") {
      if (was) {
        const keep = ["class", "style", "alt"].filter((k) => was[k] != null && was[k] !== "").map((k) => ` ${k}="${esc(was[k])}"`).join("");
        addToSlide(file, `<img src="${esc(src)}"${keep.includes(" alt=") ? keep : keep + ' alt=""'}>`, "Replace picture", { replace: { path: wasAt, is: (n) => n.tag === "img" && B.attrOf(n, "src") === was.src } });
        return;
      }
      const dims = await new Promise((resolve) => { const im = new Image(); im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => resolve({ w: 800, h: 600 }); im.src = URL.createObjectURL(f); });
      if (ph) { addToSlide(file, `<img class="oa-image" src="${esc(src)}" alt="">`, "Add picture", { replace: empty }); return; }
      const spot = await pictureSpot(file, dims, opts.at);
      addToSlide(file, `<img src="${esc(src)}" alt="" style="position: absolute; left: ${px(spot.x)}; top: ${px(spot.y)}; width: ${px(spot.w)}; height: ${px(spot.h)}; object-fit: cover">`, "Add picture");
    } else {
      const w = Math.round(S.w * 0.5), h = Math.round(w * 9 / 16);
      if (ph) { addToSlide(file, `<video class="oa-image" src="${esc(src)}" controls playsinline></video>`, "Add video", { replace: empty }); return; }
      addToSlide(file, `<video src="${esc(src)}" controls playsinline style="position: absolute; left: ${px((S.w - w) / 2)}; top: ${px((S.h - h) / 2)}; width: ${px(w)}; height: ${px(h)}; background: #000"></video>`, "Add video");
    }
  }
  // Where a new picture goes: where it was dropped (at, on the slide), else in the room the words leave, beside them or
  // under them, as big as fits there; on a full slide, in the middle as before. {x, y, w, h} on the slide.
  async function pictureSpot(file, dims, at = null) {
    const fit = (W, H) => { const k = Math.min(1, W / dims.w, H / dims.h); return { w: Math.round(dims.w * k), h: Math.round(dims.h * k) }; };
    if (at) {
      const { w, h } = fit(S.w * 0.5, S.h * 0.6);
      return { x: Math.round(Math.min(Math.max(0, at.x - w / 2), S.w - w)), y: Math.round(Math.min(Math.max(0, at.y - h / 2), S.h - h)), w, h };
    }
    const middle = () => { const { w, h } = fit(S.w * 0.5, S.h * 0.6); return { x: Math.round((S.w - w) / 2), y: Math.round((S.h - h) / 2), w, h }; };
    let boxes = [];
    try { boxes = ((await inside.ask(file, "ink", {})) || []).filter((r) => r && r.w > 0 && r.h > 0 && !(r.w > S.w * 0.9 && r.h > S.h * 0.9)); } catch {}
    if (!boxes.length) return middle();
    const m = Math.round(S.w * 0.05), gap = Math.round(S.w * 0.03);
    const right = Math.max(...boxes.map((r) => r.x + r.w)), bottom = Math.max(...boxes.map((r) => r.y + r.h)), top = Math.min(...boxes.map((r) => r.y));
    const side = { x: right + gap, y: top, W: S.w - m - right - gap, H: S.h - m - top };
    const under = { x: m, y: bottom + gap, W: S.w - 2 * m, H: S.h - m - bottom - gap };
    const best = [side, under].map((a) => ({ ...a, ...(a.W > S.w * 0.2 && a.H > S.h * 0.2 ? fit(a.W, a.H) : { w: 0, h: 0 }) })).sort((p, q) => q.w * q.h - p.w * p.h)[0];
    if (!best.w || best.w * best.h < S.w * S.h * 0.08) return middle();
    return { x: Math.round(best.x + (best.W - best.w) / 2), y: Math.round(best === side ? best.y : best.y), w: best.w, h: best.h };
  }
  async function embedLink() {
    const url = await promptDialog({ title: "Embed a video", label: "A link to the video", placeholder: "https://www.youtube.com/watch?v=…", confirm: "Embed" });
    if (!url) return;
    const file = curFile();
    if (!file) return;
    let src = url.trim();
    const yt = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/.exec(src);
    const vm = /vimeo\.com\/(?:video\/)?(\d+)/.exec(src);
    if (yt) src = `https://www.youtube.com/embed/${yt[1]}`;
    else if (vm) src = `https://player.vimeo.com/video/${vm[1]}`;
    if (!/^https?:\/\//i.test(src)) { toast("That isn't a web address. Paste the whole link.", { error: true }); return; }
    const w = Math.round(S.w * 0.5), h = Math.round(w * 9 / 16);
    const pos = `position: absolute; left: ${px((S.w - w) / 2)}; top: ${px((S.h - h) / 2)}; width: ${px(w)}; height: ${px(h)}; border: 0`;
    const html = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) ? `<video src="${esc(src)}" controls playsinline style="${pos}; background: #000"></video>`
      : `<iframe src="${esc(src)}" style="${pos}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    addToSlide(file, html, "Embed video");
  }

  // A file let go anywhere on the page (the bar above, beside the slide, the strip, the slide itself, its words while
  // they are typed: dc-shim.js sends those) is taken here, never opened by the browser in place of the deck. A picture or
  // a video goes on the slide in view, where it was let go (on a picture it takes that one's place); a PowerPoint, Word,
  // Excel or CSV file is a render of its own and one line says so, with Open (keepAside, as docs and sheets do); one that
  // can't come in (a PDF) says why in one line. Presenting: nothing.
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const dropOff = () => S.presenting || !!document.querySelector("dialog[open]");
  document.addEventListener("dragover", (e) => { if (e.defaultPrevented || !hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = dropOff() ? "none" : "copy"; });
  document.addEventListener("drop", (e) => {
    if (e.defaultPrevented || !hasFiles(e)) return;
    e.preventDefault();
    if (dropOff() || e.target.closest?.("input, textarea")) return;
    // where it was let go, on the slide (off it: null, the picture goes where there is room)
    const r = stage.getBoundingClientRect(), o = D.toScreen(0, 0);
    takeFiles([...(e.dataTransfer.files || [])], stage.contains(e.target) ? { x: (e.clientX - r.left - o.x) / S.z, y: (e.clientY - r.top - o.y) / S.z } : null);
  });
  const isMedia = (f) => /^(image|video)\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg|avif|bmp|mp4|webm|mov|m4v)$/i.test(f.name);
  // Files the slide's frame says were let go on it. The slide's own script can say that too, with files it made up,
  // so one line asks first: nothing goes on the slide or into your files until you say so.
  function droppedInFrame(files, at) {
    if (!files.length || S.presenting || document.querySelector("dialog[open]")) return;
    const what = files.length === 1 ? `“${files[0].name.slice(0, 60)}”` : `${files.length} files`;
    const label = files.every(isMedia) ? (files.length === 1 ? "Put it on the slide" : "Put them on the slide") : files.length === 1 ? "Bring it in" : "Bring them in";
    toast(`Dropped on the slide: ${what}`, { ms: 10000, action: { label, onClick: () => takeFiles(files, at) } });
  }
  async function takeFiles(files, at) {
    if (!files.length || S.presenting) return;
    const on = at && at.x >= 0 && at.y >= 0 && at.x <= S.w && at.y <= S.h ? at : null;
    let first = true;
    for (const f of files) {
      if (!isMedia(f) || readOnly) { try { await (await whenUsed(MORE())).keepAside(f); } catch (e) { toast(e.message, { error: true }); } continue; }
      if (!current()) { toast("Add a slide first, then drop the picture on it"); return; }
      const image = /^image\//.test(f.type) || !/\.(mp4|webm|mov|m4v)$/i.test(f.name);
      // Let go on a picture (or a layout's empty one): the new one takes its place, its size and look, as Replace picture.
      if (image && on && first && files.length === 1) {
        const file = curFile(), run = await inside.ask(file, "hit", { x: on.x, y: on.y }).catch(() => null);
        const info = run && (await inside.ask(file, "info", { path: run }).catch(() => null));
        if (info && (info.tag === "img" || info.attrs?.["data-oa-image"] != null) && (await inside.take(file, run))) { await addMedia(f, "image", { replace: true }); return; }
      }
      await addMedia(f, image ? "image" : "video", { at: first ? on : null });
      first = false;
    }
  }

  // A picture pasted (a screenshot, a chart copied from a sheet): onto the slide, as one dropped. Before the board's
  // own paste, which takes markup and words.
  document.addEventListener("paste", (e) => {
    if (readOnly || S.presenting || !current() || e.target.closest?.("input, textarea, [contenteditable]")) return;
    const d = e.clipboardData;
    const f = [...(d?.files || [])].find((x) => /^(image|video)\//.test(x.type));
    if (!f) return;
    // Excel, Word or Keynote put a picture next to the words copied: the words win, unless all there is is a picture.
    const html = d.getData("text/html") || "", plain = (d.getData("text/plain") || "").trim();
    const onlyImg = !html || /^\s*(<meta[^>]*>\s*)?<img\b[^>]*>\s*$/i.test(html.replace(/<!--[\s\S]*?-->/g, "").replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/gi, ""));
    if (!onlyImg || (plain && !html)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    addMedia(f, f.type.startsWith("video/") ? "video" : "image");
  }, true);

  // ---------- keys

  // By keyboard (keyboard.js): the slide is one thing on the stage; Return goes into it.
  const KB = D.keyboard = initKeyboard({
    kind: "slides", stage, strip: inStrip,
    off: () => S.presenting || document.body.classList.contains("vh-viewing"),
    typing: () => !!inside.state.editing || !!S.entering,
    holds: () => inside.active,
    async level() {
      if (inside.active) return { ...((await inside.level()) || { items: [], at: -1 }), round: true };
      return stage.classList.contains("commenting") && current() ? { items: [{}], at: -1 } : null;
    },
    pick: (it) => (it.run ? inside.select(inside.state.file, it.run) : KB.into()),
    into: () => KB.into(),
    async up() {
      if (inside.active) return inside.levelUp();
      if (S.all) { clearAll(); return true; }
      return toStrip();
    },
    menu() {
      if (inside.active) return inside.menuHere();
      if (!current()) return null;
      const on = stripList.querySelector(".strip-item.on .thumb"), r = (S.strip && S.view === "one" && on ? on : stage).getBoundingClientRect();
      return openMenu(null, slideMenu(S.cur), { x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(40, r.height / 2), keys: true, label: `Slide ${S.cur + 1}` });
    },
    order(d) {
      if (inside.active) return inside.order(d);
      const s = current(), to = S.cur + d;
      return s && !readOnly && to >= 0 && to < slides().length ? moveSlide(s.id, d) : null;
    },
    comment() {
      if (inside.active) return inside.comment();
      if (!current() || !hooks.commentElement) return false;
      hooks.commentElement(curFile(), S.w / 2, 60, null);
      return true;
    },
    tell() {
      const here = inside.tell();
      if (here || !current()) return here;
      return { key: current().id, name: `Slide ${S.cur + 1} of ${slides().length}`, more: current().skip ? "skipped" : "", mute: inStrip() };
    },
    quiet: () => !!inside.state.editing || !!inside.state.dragging || S.presenting,
  });
  KB.into = async () => {
    if (inside.active) return inside.into();
    if (!current() || S.view !== "one") return false;
    clearAll();
    const at = document.activeElement?.closest?.(".strip-item"), n = at ? indexOf(at.dataset.file) : -1;
    if (n >= 0 && n !== S.cur) go(n);
    stage.focus({ preventScroll: true });
    return inside.enterFirst(curFile());
  };
  inside.onChange(KB.speaker.update);
  on("render", KB.speaker.update);
  on("area", (d) => KB.nextArea(d));

  const mods = (e) => e.metaKey || e.ctrlKey || e.altKey || e.shiftKey;
  // Keys held while a click's selection (or a double-click's typing) is on its way. The moving ones too: they are
  // for what was clicked, never a move to another slide.
  const HELD = /^(Backspace|Delete|Enter|Home|End|Arrow(Left|Right|Up|Down)|Page(Up|Down))$/;
  function menuOpen() { return !!document.querySelector(".menu, .layout-pop"); }
  function onFrameKey(m) {
    // A key pressed with the slide's frame focused (it has the keyboard after typing).
    document.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code, metaKey: m.meta, ctrlKey: m.ctrl, shiftKey: m.shift, altKey: m.alt, bubbles: true }));
  }
  document.addEventListener("keydown", (e) => {
    if (S.presenting || composing(e)) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || menuOpen()) return;
    if (document.querySelector("#find-bar:not([hidden]) input") === document.activeElement) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key, is = pressed("slides", e);
    const take = (fn) => { e.preventDefault(); fn(); };
    // Typing in a text that is not ready yet (or has not got the keyboard yet): the key is kept for it.
    if (inside.takeKey(e)) return;
    // A click's selection still on its way: the key waits for it.
    if (S.entering && !mod && !e.altKey && (k.length === 1 || HELD.test(k)) && !readOnly) {
      return take(() => (S.heldKeys ||= []).push({ key: k, code: e.code, shift: e.shiftKey }));
    }
    // ⌘A: every element of the slide, never the page's own words.
    if (is.has("all")) return take(() => { if (S.view === "one" && current()) selectAll(); });
    if (S.all && !mod) {
      if (k === "Escape") return take(clearAll);
      if (is.has("delete") && !readOnly) return take(deleteAll);
    }
    if (is.has("pan")) return take(() => { S.space = true; stage.classList.add("space"); });
    if (is.has("presentFirst")) return take(() => present({ mode: "full", from: 0 }));
    if (is.has("present")) return take(() => present({ mode: "full", from: S.cur }));
    if (is.has("fit")) return take(fit);
    if (is.has("zoom100")) return take(() => zoomTo(1));
    if (is.has("zoomSel")) return take(zoomToSelection);
    if (is.has("zoomIn")) return take(() => zoomTo(S.z * 1.25));
    if (is.has("zoomOut")) return take(() => zoomTo(S.z / 1.25));
    if (is.has("undo")) return take(undo);
    if (is.has("redo")) return take(redo);
    if (is.has("addSlide")) return take(() => { if (!readOnly) addSlide("title-body", { after: current()?.id }); });
    if (is.has("copyLink")) return take(() => { if (current()) copyLink(S.cur); });
    if (is.has("ask")) return take(() => askAgent());
    if (is.has("strip")) return take(() => { S.strip = !S.strip; setPref("oa-slides-strip", S.strip ? "on" : "off"); render(); });
    // A text element selected: a key typed goes into its words (the first one replaces them), before any shortcut.
    if (inside.typable && !mod && !e.altKey && k.length === 1 && !readOnly) return take(() => inside.editText(k, performance.timeOrigin + e.timeStamp));
    // An element selected: its own keys (inspect-more.js). Tab, Return and Shift+Return are keyboard.js's.
    if (inside.active) {
      if (inside.onKey(e)) return;
      if (is.has("up") && k === "Escape") return take(() => inside.escape());
      const ae = document.activeElement;
      if (is.has("in") && (!ae || ae === document.body || ae === stage)) return take(() => inside.into());
      if (mod) return;
    }
    if (k === "Escape") { if (S.tool) setTool(null); return; }
    if (is.has("duplicate") && current()) return take(() => { if (!readOnly) duplicateSlide(S.cur); });
    if (is.has("copy") && current()) return take(() => copySlide(S.cur));
    if (is.has("paste")) { if (readClip()) take(() => pasteSlide(S.cur)); return; }
    if (mod) return;
    if (is.has("nextSlide")) return take(() => go(S.cur + 1));
    if (is.has("prevSlide")) return take(() => go(S.cur - 1));
    if (is.has("first")) return take(() => go(0));
    if (is.has("last")) return take(() => go(slides().length - 1));
    if (is.has("delete") && current() && !readOnly && document.activeElement?.closest?.("#slide-strip")) return take(() => (pickedIds().length ? deletePicked() : deleteSlide(S.cur)));
    if (k === "Escape" && picked.size) { picked.clear(); paintPicked(); return; }
    if (e.altKey || readOnly || !current()) return;
    const t = ["text", "rect", "rounded", "ellipse", "diamond", "line", "arrow"].find((x) => is.has(x));
    if (t) take(() => setTool(S.tool === t ? null : t));
  });
  document.addEventListener("keyup", (e) => { if (e.key === " ") { S.space = false; stage.classList.remove("space"); } });
  // ⌘K with a text selected on the slide: Link, before the search (palette-key.js) takes the key.
  document.addEventListener("keydown", (e) => {
    if (S.presenting || readOnly || !inside.active || inside.state.editing || !isPaletteKey(e) || e.shiftKey) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || menuOpen()) return;
    if (!pressed("slides", e).has("link")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    inside.onKey(e);
  }, true);
  // Space and Return on a slide in the strip or the grid: that slide. (Return on the one shown goes into it: keyboard.js.)
  for (const box_ of [strip, grid]) box_.addEventListener("keydown", (e) => {
    if ((e.key !== " " && e.key !== "Enter") || mods(e) || !e.target.matches?.(".thumb")) return;
    if (e.key === " " && !document.body.classList.contains("by-keys")) return;      // (clicked: Space pans)
    e.preventDefault();
    e.stopPropagation();
    e.target.click();
  });
  // Focus stays on the page after a click on the strip (so ⌫ deletes the slide there).
  strip.addEventListener("pointerdown", () => { if (inside.active) inside.exit(); });
  // A double-click between two slides in the strip, or under the last: a new slide there, as in Keynote.
  strip.addEventListener("dblclick", (e) => {
    if (readOnly || e.target.closest(".strip-item, .strip-add, button, input")) return;
    let after = null;
    for (const it of strip.querySelectorAll(".strip-item")) { const r = it.getBoundingClientRect(); if (r.top + r.height / 2 < e.clientY) after = it; }
    const s = after && slides().find((x) => x.file === after.dataset.file);
    if (!s) return;
    e.preventDefault();
    addSlide("title-body", { after: s.id });
  });

  // ---------- ⌘A: every element of the slide selected, outlined; Delete removes them (one undo step), Escape or a
  // click lets go

  const allMarks = el("div", { class: "slide-all-marks" });
  overlay.append(allMarks);
  async function selectAll() {
    const file = curFile();
    if (inside.state.editing) return;
    inside.exit();
    const nodes = (await inside.layers(file)).filter((n) => n.run);
    if (!nodes.length || curFile() !== file) return;
    const rects = await inside.ask(file, "rects", { paths: nodes.map((n) => n.run) });
    if (!rects || curFile() !== file) return;
    S.all = { file, nodes: nodes.map((n, i) => ({ ...n, rect: rects[i] })).filter((n) => n.rect && (n.rect.w || n.rect.h)) };
    drawAll();
  }
  function drawAll() {
    allMarks.replaceChildren();
    if (!S.all) return;
    if (S.all.file !== curFile() || S.view !== "one" || inside.active) { S.all = null; return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of S.all.nodes) {
      const a = D.toScreen(n.rect.x, n.rect.y);
      const b = el("div", { class: "in-box all-box" });
      Object.assign(b.style, { left: a.x + "px", top: a.y + "px", width: n.rect.w * S.z + "px", height: n.rect.h * S.z + "px" });
      allMarks.append(b);
      x0 = Math.min(x0, a.x); y0 = Math.min(y0, a.y); x1 = Math.max(x1, a.x + n.rect.w * S.z); y1 = Math.max(y1, a.y + n.rect.h * S.z);
    }
    const tag = el("div", { class: "all-count" }, `${S.all.nodes.length} selected`);
    tag.style.transform = `translate(${Math.round(x0)}px, ${Math.round(Math.max(4, y0 - 28))}px)`;
    allMarks.append(tag);
  }
  function clearAll() { if (!S.all) return; S.all = null; allMarks.replaceChildren(); }
  function deleteAll() {
    const { file, nodes } = S.all;
    clearAll();
    const gone = nodes.filter((n) => n.src && !n.locked).map((n) => n.src);
    if (!gone.length) { toast("Locked: unlock them to delete them"); return; }
    // From the last to the first, so each path still names its element when it is removed.
    gone.sort((a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (b[i] ?? -1) - (a[i] ?? -1); if (d) return d; } return 0; });
    inside.commitEdits(file, { edits: gone.map((path) => ({ op: "remove", path })), select: null }, gone.length === 1 ? "Delete" : `Delete ${gone.length} elements`);
  }
  on("view", drawAll);
  on("render", drawAll);
  on("page", clearAll);
  stage.addEventListener("pointerdown", clearAll, true);
  inside.onChange(() => { if (inside.active) clearAll(); });

  // ---------- the View menu

  function setView_(v) {
    S.view = v;
    setPref("oa-slides-view", v);
    inside.exit();
    render();
    if (v === "one") requestAnimationFrame(fit);
  }
  function viewItems() {
    const pct = () => `${Math.round(S.z * 100)}%`;
    const row = () => {
      const r = document.createElement("div");
      r.className = "menu-zoom";
      r.innerHTML = `<span class="label">Zoom</span><button type="button" class="icon-btn" data-z="out" aria-label="Zoom out">${icon("minus", 14)}</button><span class="val">${pct()}</span><button type="button" class="icon-btn" data-z="in" aria-label="Zoom in">${icon("plus", 14)}</button>`;
      r.addEventListener("click", (e) => {
        e.stopPropagation();
        const b = e.target.closest("[data-z]");
        if (!b) return;
        zoomTo(b.dataset.z === "in" ? S.z * 1.25 : S.z / 1.25);
        r.querySelector(".val").textContent = pct();
      });
      return r;
    };
    return [
      { label: "One slide", checked: S.view === "one", onSelect: () => setView_("one") },
      { label: "Grid", checked: S.view === "grid", onSelect: () => setView_("grid") },
      "-",
      { label: "Slide thumbnails", checked: S.strip, onSelect: () => { S.strip = !S.strip; setPref("oa-slides-strip", S.strip ? "on" : "off"); render(); } },
      { label: "Speaker notes", checked: S.notes, onSelect: () => { S.notes = !S.notes; setPref("oa-slides-notes", S.notes ? "on" : "off"); render(); } },
      "-",
      { el: row },
      { label: "Fit the slide", hint: K("⌘0"), onSelect: fit },
      { label: "Zoom to selection", hint: K("⇧2"), disabled: !inside.active, onSelect: zoomToSelection },
      { label: "100%", hint: K("⇧0"), onSelect: () => zoomTo(1) },
      ...(touchOnly() ? [] : ["-", { label: "Keyboard shortcuts", hint: K("⌘/"), onSelect: () => import("./keys.js").then((m) => m.openShortcuts("slides", { readOnly })) }]),
    ];
  }

  // ---------- presenting

  let room = null;                 // the show, while there is one: told which slides were written meanwhile
  function present({ mode = "full", from = S.cur, rejoin = false, rehearse = false } = {}) {
    if (!slides().length) { toast("Add a slide first"); return; }
    return use(MORE, (m) => show(m, { mode, from, rejoin, rehearse }));
  }
  function show({ openPlayer, talkLink }, { mode, from, rejoin, rehearse }) {
    if (S.presenting) return;
    // The words just typed on a slide are written first; the show opens at once (full screen needs the click).
    const saved = finishTyping();
    saveNotes();
    inside.exit();
    S.presenting = true;
    room = openPlayer({
      saved,
      id: A.id, deck: S.deck, w: S.w, h: S.h, start: slides()[from]?.id, mode,
      notes: pref("oa-present-notes", "off") === "on", rejoin, rehearse, talk: talkLink(A.id, { present: true }),
      onExit: (lastId) => { S.presenting = false; room = null; const i = indexOf(lastId); if (i >= 0) go(i); stage.focus({ preventScroll: true }); sayBlank(); },
    });
  }
  // A show of slides nobody wrote on yet is blank: said once it is over.
  async function sayBlank() {
    const shown = slides().filter((s) => !s.skip), texts = await Promise.all(shown.map((s) => textOf(s.file).catch(() => null)));
    if (shown.length && texts.every((t, i) => t != null && untouched(t, shown[i].layout, decorOf(S.deck, shown[i].layout)))) toast("These slides are still blank. Their grey words don't show while presenting.", { ms: 9000 });
  }

  // ---------- thumbnails from the server

  let thumbTimer = null;
  function markDirty(file) {
    S.dirty.add(file);
    S.liveV = S.liveV || {};
    S.liveV[file] = (S.liveV[file] || 0) + 1;
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(loadThumbs, 1500);
    renderStripItem(file);
  }
  async function loadThumbs() {
    if (SHOWN_VERSION) return;   // pictures are of the slides as they are now
    try {
      const r = await (await fetch(`/api/artifacts/${enc(A.id)}/thumbs`)).json();
      S.thumbs = { ...S.thumbs, ...(r.thumbs || {}) };
      for (const f of Object.keys(r.thumbs || {})) if (!r.pending || !S.dirty.has(f)) { /* a picture of the latest text */ }
      // A picture the server has now is of the file as it is now (pictures are named by the text's hash).
      for (const f of Object.keys(r.thumbs || {})) S.dirty.delete(f);
      for (const li of stripList.querySelectorAll(".strip-item")) updateStripItem(li);
      if (S.view === "grid") for (const g of grid.querySelectorAll(".grid-slide")) fillThumb(g.querySelector(".thumb-in"), g.dataset.file, true, { big: true });
    } catch {}
  }

  // ---------- live: what others change

  async function readDeck() {
    const res = await fetch(artifactReadUrl(A.id, "deck"), { cache: "no-store" });
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.deck) throw new Error(d?.error || `${res.status} ${res.statusText}`.trim());
    return d;
  }
  // One read at a time. An answer to a write that came while it was read is newer: the deck is read again. What can't
  // be read now is read a little later, and the deck stays as it is meanwhile.
  let reading = null, readAgain = false;
  const heard = new Set();         // slides an event said were written, loaded again for it since the deck was last read
  function reload() {
    readAgain = true;
    reading ||= (async () => {
      while (readAgain) {
        readAgain = false;
        const n = S.answers;
        try {
          const d = await readDeck();
          if (n !== S.answers) { readAgain = true; continue; }
          newHashes(d, [...heard]);
          heard.clear();
          took(d);
        } catch { clearTimeout(reloadTimer); reloadTimer = setTimeout(reload, 4000); break; }
        if (!S.loaded) opened();
      }
    })().finally(() => { reading = null; render(); });
    return reading;
  }
  let reloadTimer = null;
  // The hosted site reconnects every few seconds to catch edits made elsewhere: only the slides whose file changed load
  // again, and nothing while something of ours is on its way. Pictures still being taken are asked for.
  // at: the render's updatedAt (artifact.js), when known: the deck isn't read again while that is the one it was read for.
  let backAt = A.updatedAt ?? null, seenAt = null;
  async function refreshIfChanged(at) {
    // a PowerPoint come back elsewhere (Your renders, an agent): no event says so here, the render's time moving does
    if (at != null && at !== backAt) { backAt = at; fromPptx.check(); }
    if (Q.pending.length) return;
    if (at != null && at === seenAt) { if (S.dirty.size) loadThumbs(); return; }
    const n = S.answers;
    let d;
    try { d = await readDeck(); } catch { return; }
    if (n !== S.answers || Q.pending.length) return;       // ours went in meanwhile: the next time
    const all = S.theme !== undefined && (d.theme ?? null) !== S.theme, was = S.hashes || {}, known = new Set(slides().map((s) => s.file));
    const files = normalizeDeck(d.deck).slides.map((s) => s.file).filter((f) => known.has(f) && (all || was[f] !== d.hashes?.[f]));
    seenAt = at ?? null;
    if (!files.length && !all && d.rev === S.deckRev) { if (S.dirty.size) loadThumbs(); return; }
    if (all) { forget(); room?.changed(); }
    for (const file of files) {
      forget(file);
      room?.changed(file);
      markDirty(file);
      const f = S.frames.get(file);
      if (f) loadFrame(f);
      fire("boardfile", file);
    }
    took(d);
    render();
  }
  function onChange(p, evt) {
    fromPptx.onChange(p);
    if (evt?.client === CLIENT) return;
    KB.speaker.because("Changed by someone else");
    const files = [...new Set([p, ...(evt?.files || [])])].map((x) => String(x || "").replace(/^project\//, ""));
    let deckChanged = files.includes("deck.json");
    for (const file of files) {
      if (file === "theme.css") { room?.changed(); for (const f of S.frames.values()) loadFrame(f); forget(); for (const s of slides()) markDirty(s.file); continue; }
      if (!/\.html$/.test(file)) continue;
      forget(file);
      room?.changed(file);
      markDirty(file);
      heard.add(file);
      const f = S.frames.get(file);
      if (f) loadFrame(f);
      fire("boardfile", file);
    }
    if (deckChanged || !files.length) { clearTimeout(reloadTimer); reloadTimer = setTimeout(reload, 60); }
    else render();
  }

  // ---------- start

  if (!readOnly) bindSaveQueue(Q, {
    // After the editor's own (inspect.js): the words being typed on a slide are in the queue by then.
    before() {
      const inp = document.activeElement;
      const ops = grid.contains(inp) && inp.matches(".sec-name") ? nameOps(inp) : null;
      if (ops) send(ops);
      saveNotes();
    },
    draft() { saveNotes(); return null; },
  });
  // What an earlier visit could not send goes first, so the deck read now has it.
  const back = readOnly ? { saved: 0, refused: [], waiting: [] } : await Q.recover();
  const refusedOps = (back.refusedOps || []).flat();
  function opened() {
    S.loaded = true;
    for (const b of back.waiting) {
      if (b.meta.refused) continue;
      try { S.deck = applyDeckOps(S.deck, b.ops).deck; } catch {}
      for (const o of htmlOps(b.ops)) { Object.assign(b.meta, { file: slides()[indexOf(o.slide ?? o.file)]?.file, html: o.html }); if (b.meta.file) goesOn(b); }
    }
    const m = /^#slide-(.+)$/.exec(decoded(location.hash || ""));
    const i = m ? indexOf(m[1]) : -1;
    if (i >= 0) S.cur = i;
    if (back.saved) toast("Saved what was left from your last visit");
    // This tab was presenting when it reloaded: back to the slides, not the editor (full screen needs a press: the pill has it).
    const was = presentingAfterReload(A.id);
    if (was && indexOf(was.slide) >= 0) setTimeout(() => Promise.resolve(present({ mode: was.mode === "presenter" ? "presenter" : "window", from: indexOf(was.slide), rejoin: was.mode === "presenter" })).finally(() => cover?.remove()), 0);
    // A link that presents (?present, from Copy link to present from here): the show opens at its slide, in the window
    // (full screen needs a press: the pill has it); the link stays the slide's
    else if (new URLSearchParams(location.search).has("present")) {
      history.replaceState(null, "", location.pathname + location.hash);
      setTimeout(() => Promise.resolve(present({ mode: "window", from: S.cur })).finally(() => cover?.remove()), 0);
    } else cover?.remove();
    // A phone (or a tablet) in a deck that is being presented on another screen: it can be the talk's notes and clicker.
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) MORE.when(({ talkLink, phoneRemote }) => talkLink(A.id).then((l) => { if (l) phoneRemote({ deck: () => S.deck, link: l, title: async (s) => { const [{ slideTitle }, t] = await Promise.all([import("./deck-compare.js"), textOf(s.file)]); return slideTitle(t) || null; } }); }));
    lose(refusedOps);
    saysLost(refusedOps, back.refused.at(-1));
  }
  try {
    took(await readDeck());
    opened();
  } catch (e) {
    toast(`Couldn't open the deck: ${e.message}. Trying again.`, { error: true });
    reloadTimer = setTimeout(reload, 4000);
  }
  render();
  fit();
  loadThumbs();
  MORE.when(startLines);
  // (a version in the history's frame: not from under a name being typed in the page around it)
  if (!(SHOWN_VERSION && parent !== window && (() => { try { return parent.document.querySelector("dialog[open]"); } catch { return null; } })())) stage.focus({ preventScroll: true });

  // ---------- what the page around it uses

  // A question to a slide's frame (dc-shim.js), its answer or null after two seconds.
  function askFrame(file, type, data) {
    const win = D.frameWindow(file);
    if (!win) return Promise.resolve(null);
    return new Promise((resolve) => {
      const req = "d" + randomId(6);
      const t = setTimeout(() => { removeEventListener("message", h); resolve(null); }, 2000);
      const h = (ev) => { if (ev.data?.source === "oa-board" && ev.data.type === "reply" && ev.data.req === req) { clearTimeout(t); removeEventListener("message", h); resolve(ev.data.data); } };
      addEventListener("message", h);
      win.postMessage({ source: "oa-host", type, req, ...data }, "*");
    });
  }
  async function infoAt(file, x, y) {
    const path = await askFrame(file, "hit", { x, y });
    return path ? askFrame(file, "info", { path }) : null;
  }

  const host = {
    kind: "slides", stage,
    get readOnly() { return readOnly; },
    toWorld: (cx, cy) => D.toWorld(cx, cy),
    toScreen: (x, y) => D.toScreen(x, y),
    z: () => S.z,
    pageId: () => current()?.id ?? null,
    pages: () => slides().map((s, i) => ({ id: s.id, name: `Slide ${i + 1}` })),
    go: (pid) => { const i = indexOf(pid); if (i >= 0) go(i); },
    centerOn() { if (S.view !== "one") setView_("one"); fit(); },
    board(file) {
      const i = indexOf(file);
      return i >= 0 ? { x: 0, y: 0, w: S.w, h: S.h, title: `Slide ${i + 1}`, page: slides()[i].id } : null;
    },
    note: () => null,
    item: () => null,
    hit: (w) => (current() && S.view === "one" && w.x >= 0 && w.y >= 0 && w.x <= S.w && w.y <= S.h ? { board: curFile() } : null),
    // The element at a point of a slide, in words: Heading "Q3 in one line".
    async describeAt(file, x, y) {
      const info = await infoAt(file, x, y);
      return info ? describeSlideEl(info) : null;
    },
    // The words a comment at a point is on, and where on them: {words, ex, ey} from the element's top left, so the
    // comment follows them (findWords).
    async wordsAt(file, x, y) {
      const info = await infoAt(file, x, y);
      const words = String(info?.text || "").replace(/\s+/g, " ").trim().slice(0, 300);
      return words && info.rect ? { words, ex: Math.round((x - info.rect.x) * 10) / 10, ey: Math.round((y - info.rect.y) * 10) / 10 } : null;
    },
    // Where those words are on the slide shown now: {x, y, w, h}, null when they're gone, undefined when it can't be
    // told (another slide, a frame not drawn yet).
    async findWords(file, words, x, y) {
      if (file !== curFile() || S.view !== "one" || !D.frameWindow(file)) return undefined;
      const r = await askFrame(file, "find", { words, x, y });
      return r ? r.found : undefined;
    },
    // A comment's area is on the slide shown: what of the rectangle lies beside it doesn't count (comment-area.js).
    areas: () => (current() && S.view === "one" ? [{ board: curFile(), box: { x: 0, y: 0, w: S.w, h: S.h } }] : []),
    cutArea: (r) => (current() && S.view === "one" ? cutTo(r, { x: 0, y: 0, w: S.w, h: S.h }) : null),
    describeArea: (file, area) => inside.inArea?.(file, area) ?? Promise.resolve(null),
    // A comment moved: a step of the deck's undo list.
    recordUndo: (step, label) => { if (!readOnly) push({ label, undo: step.undo, redo: step.redo }); },
    onView: (fn) => on("view", fn),
    onRender: (fn) => on("render", fn),
    focusOpen: () => S.presenting,
  };

  return {
    onOther: (evt) => { fromDoc.onOther(evt); behind.onOther(evt); },
    hooks, editorApi: D, onChange, onThumb: (evt) => { if (evt.url && evt.file) { S.thumbs[evt.file] = evt.url; S.dirty.delete(evt.file); renderStripItem(evt.file); } },
    refresh: async () => { forget(); for (const f of S.frames.values()) { heard.add(f.file); loadFrame(f); } await reload(); loadThumbs(); },
    refreshIfChanged,
    // the design system changed: live slides swap its tokens themselves; pictures of slides are taken again
    systemChanged: () => { S.thumbs = {}; for (const li of stripList.querySelectorAll(".strip-item")) updateStripItem(li); clearTimeout(thumbTimer); thumbTimer = setTimeout(loadThumbs, 800); },
    commentHost: () => host,
    // The slide on show, for the panel of one whose script threw (broken.js).
    broken: () => {
      const area = () => { const r = stage.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
      return {
        area,
        parts() {
          const f = S.view === "one" && !S.presenting && S.frames.get(curFile()), r = area();
          return f ? [{ key: f.file, noun: "slide", name: `Slide ${S.cur + 1}`, where: f.file, window: f.frame.contentWindow, ready: f.ready, box: { x: r.x + S.tx, y: r.y + S.ty, w: S.w * S.z, h: S.h * S.z } }] : [];
        },
        follow(p) { on("view", p.move); for (const e of ["render", "frame", "page"]) on(e, p.draw); },
      };
    },
    history: { get canUndo() { return S.undo.length > 0; }, get canRedo() { return S.redo.length > 0; }, undo, redo },
    viewItems, chartsOff, recolour,
    present,
    current: () => current(),
    saving: () => Q.size > 0,
    // What was just typed is saved: turn-menu.js waits for it.
    settled: () => { saveNotes(); return Q.settled(); },
    get deck() { return S.deck; },
    // The side panel: the slide's elements, and with nothing selected the deck's size, the slide's transition and
    // the background.
    // What is picked on the slide in view, for his agent (artifact.js): {inside, n, id}, or null
    pickedOn: () => (inside.active && !readOnly && S.view === "one" && current() ? { inside, n: S.cur + 1, id: current().id } : null),
    panelHost: () => ({
      kind: "slides", D, file: () => curFile(),
      textStyle(info) {
        const now = styleOfClass(info?.attrs?.class);
        return [[...TEXT_STYLES.map((s) => [`${s.name}  ${s.size}`, s.id]), ...(now ? [] : [["Custom", ""]])], now?.id || "",
          (v) => inside.commit({ attrs: { class: withStyleClass(withoutOwn(info?.attrs?.class), v) }, style: { "font-size": null, "font-weight": null, "line-height": null, "letter-spacing": null, "font-family": null } }, "Text style")];
      },
      nothing(body, ui) {
        const s = current();
        const p = ui.section("Deck");
        p.append(ui.field("Size", ui.select([["Widescreen 16:9", "16:9"], ["Standard 4:3", "4:3"], ...(Object.hasOwn(SIZES, S.deck.size) ? [] : [[`Custom ${S.w} × ${S.h}`, S.deck.size]])], S.deck.size, (v) => run([{ op: "deck.update", size: v }], "Slide size"), readOnly)));
        // A ready look for the whole deck: its font and colours (theme.css) and its background, one Undo.
        const lk = ui.select([["Its own", ""], ...LOOKS.map((l) => [l.name, l.id])], "", async (v) => {
          const look = LOOKS.find((l) => l.id === v);
          if (!look) return;
          let css = "";
          try { const r = await fetch(fileUrl("theme.css"), { cache: "no-store" }); if (r.ok) css = await r.text(); } catch {}
          const next = withLook(css || themeCss(), look), ops = [{ op: "deck.theme", css: next }, { op: "deck.update", background: look.bg }];
          // The charts too: their words and lines are drawn in the old colours.
          const m = await whenUsed(MORE()), inLook = { ...m.lookOf(next, look.bg), slideW: S.w };
          for (const x of slides()) {
            let t = "";
            try { t = await textNow(x.file); } catch { continue; }
            if (!/data-oa-chart/.test(t)) continue;
            const now = m.chartsInLook(t, inLook);
            if (now !== t) ops.push({ op: "slide.html", slide: x.id, html: now });
          }
          run(ops, `Look: ${look.name}`);
        }, readOnly);
        p.append(ui.field("Look", lk));
        fetch(fileUrl("theme.css"), { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).then((css) => { const l = deckLookOf(css, S.deck.background); const sel = lk.tagName === "SELECT" ? lk : lk.querySelector?.("select"); if (sel) sel.value = l ? l.id : ""; }).catch(() => {});
        if (s) {
          const t = ui.section("Slide");
          // Another layout, also once it has words: they go to their places in it, nothing lost, one Undo.
          t.append(ui.field("Layout", ui.select([...(s.layout ? [] : [["Its own", ""]]), ...LAYOUTS.map((l) => [l.name, l.id])], s.layout || "", (v) => {
            if (v && v !== s.layout) run([{ op: "slide.layout", slide: s.id, layout: v }], `Layout: ${layoutOf(v)?.name || v}`, { refused: "Couldn't change the layout" });
          }, readOnly)));
          t.append(ui.field("Transition", ui.select([["None", "none"], ["Fade", "fade"], ["Push", "push"], ["Magic move", "magic"]], s.transition || "none", (v) => run([{ op: "slide.update", slide: s.id, transition: v }], "Transition"), readOnly)));
        }
        const a = ui.section("Appearance");
        a.append(ui.field("Background", ui.colorIn(S.deck.background, (v) => run([{ op: "deck.update", background: v || "#ffffff" }], "Background"), readOnly)));
      },
    }),
    // Find: every slide's words and notes.
    async findIn(q) {
      const needle = q.toLowerCase();
      const out = [];
      await readAll();
      await Promise.allSettled(slides().map((s) => textOf(s.file)));
      const { slideParts } = await import("./slide-layouts.js");
      slides().forEach((s, i) => {
        // one hit for each match, so Replace knows which (part: its place among the parts with words, k: in it)
        let part = 0;
        for (const p of slideParts(S.texts.get(s.file) || "")) {
          if (!p.words) continue;
          const low = p.words.toLowerCase();
          for (let at = low.indexOf(needle), k = 0; needle && at >= 0; at = low.indexOf(needle, at + needle.length), k++) out.push({ label: p.words, slide: s.id, part, k, pageName: `Slide ${i + 1}`, go: () => { if (S.view !== "one") setView_("one"); go(i); } });
          part++;
        }
        const low = (s.notes || "").toLowerCase();
        for (let at = low.indexOf(needle), k = 0; needle && at >= 0; at = low.indexOf(needle, at + needle.length), k++) out.push({ label: `Notes: ${s.notes}`, slide: s.id, notes: true, k, pageName: `Slide ${i + 1}`, go: () => { if (S.view !== "one") setView_("one"); go(i); notesTa.focus(); } });
      });
      return out;
    },
    // Replace: in the words a slide shows and in its notes, as find matched them; every slide in one step, one Undo.
    // One match: the k-th in its slide, known by the matches in the parts before it; where the slide's words and its
    // parts don't count alike (a word split by a bold letter), none, and find goes on to the next.
    async replaceIn(q, w, all, hit) {
      if (readOnly) return null;
      const { replaceWords, replaceText, countWords } = await import("./slide-replace.js");
      const { slideParts } = await import("./slide-layouts.js");
      const needle = q.toLowerCase(), many = (t) => { let n = 0; for (let i = String(t).toLowerCase().indexOf(needle); i >= 0; i = String(t).toLowerCase().indexOf(needle, i + needle.length)) n++; return n; };
      let n = 0;
      const j = await run(async () => {
        const ops = [], these = all ? slides() : slides().filter((x) => x.id === hit?.slide);
        // every slide's words as they are now: what this page read (for Find) when it is what the server last said the slide
        // holds, else asked for, all together. Read anew, 120 slides took 6 s on the site; one changed meanwhile and not
        // heard of yet is refused by its base, and the next try reads it.
        if (all) await readAll();
        const held = (f) => { const t = S.texts.get(f); return t != null && S.hashes?.[f] != null && B.textHash(t) === S.hashes[f] ? t : null; };
        const now = new Map(await Promise.all(these.filter(() => all || !hit.notes).map(async (s) => [s.file, held(s.file) ?? await textNow(s.file)])));
        for (const s of these) {
          if (!all && hit.notes) {
            const r = replaceText(s.notes || "", q, w, { only: hit.k });
            if (r.n) { ops.push({ op: "slide.update", slide: s.id, notes: r.text }); n += r.n; }
            continue;
          }
          const t = now.get(s.file);
          let only = null;
          if (!all) {
            const parts = slideParts(t).filter((p) => p.words);
            only = parts.slice(0, hit.part).reduce((a, p) => a + many(p.words), 0) + hit.k;
            if (countWords(t, q) !== parts.reduce((a, p) => a + many(p.words), 0)) continue;
          }
          const r = replaceWords(t, q, w, { only });
          if (r.n && r.html !== t) { ops.push({ op: "slide.html", slide: s.id, html: r.html, base: B.textHash(t) }); n += r.n; }
          if (all && s.notes) {
            const rn = replaceText(s.notes, q, w);
            if (rn.n) { ops.push({ op: "slide.update", slide: s.id, notes: rn.text }); n += rn.n; }
          }
        }
        return ops;
      }, all ? `Replace “${q}”` : "Replace", { refused: "Couldn't replace" });
      return j ? n : 0;
    },
    closePanels() {},
  };
}

// ---------- small things

// An element of a slide in words, for a comment on it: a shape by its kind (Ellipse, Arrow right), Picture, Video,
// Table, a table's cell, or a text by its role and words as on designs (Heading "Three things went well"); an empty
// placeholder by its hint.
const SHAPE_NAMES = { rect: "Rectangle", rounded: "Rounded rectangle", ellipse: "Ellipse", diamond: "Diamond", "arrow-right": "Arrow right",
  "arrow-left": "Arrow left", "arrow-up": "Arrow up", "arrow-down": "Arrow down", line: "Line", arrow: "Arrow" };
export function describeSlideEl(info) {
  const a = info?.attrs || {}, tag = info?.tag || "";
  const words = String(info?.text || "").replace(/\s+/g, " ").trim();
  const said = (w, n = 60) => `"${w.length > n ? w.slice(0, n - 1) + "…" : w}"`;
  const shape = a["data-oa-shape"];
  if (shape != null) { const n = SHAPE_NAMES[shape] || "Shape"; return words ? `${n} ${said(words)}` : n; }
  if (tag === "img" || a["data-oa-image"] != null) return "Picture";
  if (tag === "video" || tag === "iframe") return "Video";
  if (tag === "table") return "Table";
  if (tag === "td" || tag === "th") return words ? `Table cell ${said(words)}` : "Table cell";
  const role = B.roleOf({ tag, kids: info?.leaf ? 0 : 1, text: !!words, attrs: a });
  if (words) return `${role} ${said(words)}`;
  if (a["data-oa-placeholder"] != null) return `${role} [placeholder: ${a["data-oa-placeholder"]}]`;
  return `${role} <${tag}>`;
}

function el(tag, attrs = {}, html = "") {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (html) e.innerHTML = html;
  return e;
}
function pref(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } }
function setPref(k, v) { try { localStorage.setItem(k, v); } catch {} }
