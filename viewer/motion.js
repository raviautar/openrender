// OpenRender motion: an animation's page: the stage, playing it, the timeline (motion-timeline.js), the fields of what is
// selected (motion-props.js), editing a text where it stands, full screen, undo, comments at a time and a place, what goes
// out (motion-out.js). The picture is drawn in a sandboxed frame (motion-frame.js), which is sent the file, its pictures
// and the time; the edits and how they are saved are motion-sync.js's, what a drag means motion-edit.js's.

import { icon, esc, toast, openMenu, openDialogOrMenu, artifactFileUrl, relTime, store, promptDialog } from "./ui.js";
import { K, pressed, openShortcuts } from "./keys.js";
import { errorBox, copyErrors, fixText } from "./broken.js";
import { initKeyboard } from "./keyboard.js";
import { keepTouchFocus } from "./pinch.js";
import { bindSaveQueue, saveNotice } from "./save-queue.js";
import { detailsItems, handoffItem } from "./details.js";
import { createMotionSync } from "./motion-sync.js";
import { createTimeline } from "./motion-timeline.js";
import { createProps } from "./motion-props.js";
import { createSound } from "./motion-sound.js";
import { layoutOf, momentAt, timeOf, spanOf, windows, placed, anchorOf, soundsOf } from "./motion-time.js";
import { findEl, placeOf, nameOf, saysOf, readCaptions, resolve, THEME_DEFAULT, LAYERS } from "./motion-ops.js";
import { againSpan, splitSpan, setProps, moveOps, toggleKey, newElement, duplicateScene, duplicateElement, copyElements, pasteElements, splitScene, captionOps, saidOps, freshId, snapFrame, clock, readClock, recordedOps, voicesThere, besideVoice, onlyOps, screenPlaces, clearOf } from "./motion-edit.js";
import { decodeText } from "./dash-page.js";
import { storeMedia, ACCEPT_PICTURES, ACCEPT_SOUNDS, mimeOf } from "./motion-media.js";
import { openExport, makeMp4, makeGif, makeFrames, makePng, saveBlob, safeName } from "./motion-out.js";
import { createRecorder } from "./motion-record.js";
import { openMusic, makeIt, soundFile } from "./motion-music.js";
import { openCaptions } from "./motion-captions.js";
import { talk, voicesOf, heardIn, captionLines, fitTo } from "./motion-say.js";
import { recipeOf, EFFECTS, MOODS } from "./motion-synth.js";
import { later } from "./later.js";

// What of the page comes after its first look (viewer/later.js).
export const parts = { comments: later("./comments.js"), versions: later("./versions.js") };

const enc = encodeURIComponent, $ = (s, root = document) => root.querySelector(s);
const PHONE = matchMedia("(max-width: 640px)");
const MAX_PIXELS = 3.2e6;                 // the stage's canvas at most: a big screen is drawn a little softer, not slower
const inv = ([a, b, c, d, e, f]) => { const k = a * d - b * c; return Math.abs(k) < 1e-9 ? null : [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]; };
const at = (M, x, y) => ({ x: M[0] * x + M[2] * y + M[4], y: M[1] * x + M[3] * y + M[5] });
const typingIn = (t) => !!t?.closest?.("input, textarea, select, [contenteditable]");

export async function startMotion(A, ctx = {}) {
  const base = `/api/artifacts/${enc(A.id)}/motion`, version = ctx.version || null, CLIENT = `mo-${Math.random().toString(36).slice(2, 12)}`;
  const body = document.body, threads = ctx.threads || null;
  body.classList.add("is-motion");
  for (const s of ["#stage", "#zoom", "#empty", "#toolbar"]) { const el = $(s); if (el) el.hidden = true; }
  const ro = () => !!(A.readOnly || version), small = () => PHONE.matches;
  const readNow = async () => { const r = await fetch(version ? `${base}?version=${enc(version)}` : base), j = await r.json().catch(() => null); if (!r.ok || !j) throw new Error(j?.error || `${r.status} ${r.statusText}`); return j; };

  const S = { t: 0, playing: false, sel: null, key: null, open: null, boxes: [], drawn: 0, problems: {}, loop: store("oa-motion-loop") === "on", muted: store("oa-motion-muted") === "on", full: false, text: null, z: 1, paper: { x: 0, y: 0 }, n: 0, ready: false, bad: {}, pictures: new Map(), fonts: [], closed: "" };
  let KB = null;
  const on = { view: new Set(), render: new Set() };
  const fire = (what) => { for (const fn of on[what]) fn(); };

  let notice = null;
  const sync = createMotionSync({ id: A.id, client: CLIENT, read: readNow, toast, changed: () => changed(), onState: (s, was) => { saying(); notice?.(s, was); } });
  await sync.load({ recover: !ro() });
  if (!ro()) { notice = saveNotice(toast, () => sync.queue); bindSaveQueue(sync.queue, { before: () => S.text?.done(true) }); }
  let L = layoutOf(sync.m);
  const m = () => sync.m, vars = () => ({ ...THEME_DEFAULT, ...(sync.info.vars || {}), ...(m().theme || {}) });

  // ---------- the page's parts

  const root = document.createElement("main");
  root.id = "motion-stage";
  root.innerHTML = `<div class="mo-main"><div class="mo-view" tabindex="0" role="group" aria-label="Animation">
      <div class="mo-paper"></div><div class="mo-over"></div><div class="mo-note" role="status" hidden></div><section class="broken mo-problem" role="alert" hidden></section>
    </div><aside class="mo-props" aria-label="Properties" hidden></aside></div>
    <div class="mo-bar" role="toolbar" aria-label="Playback"></div><section class="mo-time" aria-label="Timeline"></section>`;
  body.insertBefore(root, $("#toolbar"));
  // The frame around the picture or the timeline is for somebody going by keys: a press puts the focus there too.
  document.addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key === "F6") root.classList.add("by-keys"); }, true);
  document.addEventListener("pointerdown", () => root.classList.remove("by-keys"), true);
  const view = $(".mo-view", root), paper = $(".mo-paper", root), over = $(".mo-over", root), bar = $(".mo-bar", root), note = $(".mo-note", root), problem = $(".mo-problem", root), propsEl = $(".mo-props", root);
  propsEl.hidden = small() || !!version || store("oa-motion-props") === "off";

  const b = (id, ic, label, tip = label, more = "") => `<button type="button" class="icon-btn" data-b="${id}" aria-label="${esc(label)}" data-tip="${esc(tip)}" ${more}>${icon(ic, 16)}</button>`;
  bar.innerHTML = `${b("start", "toStart", "To the start", "To the start  Home")}<button type="button" class="icon-btn mo-play" data-b="play" aria-label="Play" data-tip="Play or pause  Space">${icon("play", 18)}</button>
    <label class="mo-clock"><input type="text" aria-label="Time" inputmode="decimal" autocomplete="off" value="0:00.00"><span></span></label>
    <input class="mo-seek" type="range" min="0" max="1" step="0.01" value="0" aria-label="Time">
    ${ro() ? "" : `<button type="button" class="text-btn mo-add" data-b="add" aria-haspopup="menu">${icon("plus", 15)}<span>Add</span></button><button type="button" class="text-btn mo-words" data-b="words" hidden>${icon("edit", 15)}<span>Edit text</span></button><button type="button" class="icon-btn mo-more" data-b="more" aria-haspopup="menu" aria-label="More with what is selected" data-tip="More" hidden>${icon("more", 16)}</button>`}
    <span class="mo-gap"></span><span class="mo-state" role="status"></span>
    ${b("out", "minus", "Zoom out", "Zoom out  -", 'data-wide')}${b("fit", "fit", "Whole timeline in view", "Whole timeline in view  0", 'data-wide')}${b("in", "plus", "Zoom in", "Zoom in  +", 'data-wide')}
    ${b("loop", "loop", "Loop", "Loop  L", `aria-pressed="${S.loop}"`)}${b("mute", S.muted ? "soundOff" : "sound", "Sound", "Sound on or off  M", `aria-pressed="${!S.muted}"`)}${b("full", "fullscreen", "Full screen", "Full screen  F")}`;
  if (!version) {
    const right = $(".subbar .right");
    if (!ro()) right.insertAdjacentHTML("afterbegin", `<button type="button" class="icon-btn" id="mo-undo" aria-label="Undo" data-tip="Undo  ${K("⌘Z")}" data-tip-pos="left">${icon("undo", 16)}</button><button type="button" class="icon-btn" id="mo-redo" aria-label="Redo" data-tip="Redo  ${K("⇧⌘Z")}" data-tip-pos="left">${icon("redo", 16)}</button>`);
    right.insertAdjacentHTML("afterbegin", `<button type="button" class="icon-btn" id="mo-panel" aria-pressed="${!propsEl.hidden}" aria-label="Properties" data-tip="Properties" data-tip-pos="left">${icon("sliders", 16)}</button>`);
    $("#mo-undo")?.addEventListener("click", undo);
    $("#mo-redo")?.addEventListener("click", redo);
    $("#mo-panel").addEventListener("click", () => showProps(propsEl.hidden));
    $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);
    $("#new-btn").addEventListener("click", (e) => ctx.newMenu?.(e.currentTarget));
  }
  S.built = true;
  const clockIn = $(".mo-clock input", bar), seekEl = $(".mo-seek", bar);
  function showProps(yes) { propsEl.hidden = !yes; store("oa-motion-props", yes ? "on" : "off"); $("#mo-panel")?.setAttribute("aria-pressed", String(yes)); size(); props.render(); }

  // ---------- the frame the picture is drawn in

  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.title = "The animation";
  frame.tabIndex = -1;
  frame.src = `/a/${enc(A.id)}/run/`;
  // While something goes out the frame keeps what it was given then: no edit, time or size reaches it.
  let held = false;
  const post = (d) => { if (!held || d.type === "picture" || d.type === "file" || d.out) frame.contentWindow?.postMessage({ source: "oa-motion", ...d }, "*"); };
  function hold(yes) { held = yes; if (!yes) { load(); draw(); size(); } }
  // The files it may ask for: the ones it names. Its own code could ask for anything else.
  const named = () => new Set([...(m().under || []), ...m().scenes.flatMap((s) => s.elements), ...(m().over || []), ...(m().fonts || [])].map((x) => x.src).filter(Boolean));
  const files = new Map();                          // src -> a promise of its Blob, or of null
  const fileOf = (src) => { if (!files.has(src)) files.set(src, fetch(artifactFileUrl(A.id, src)).then(async (r) => (r.ok ? new Blob([await r.arrayBuffer()], { type: mimeOf(src) }) : null)).catch(() => null)); return files.get(src); };
  const send = async (src) => post({ type: "file", src, file: await fileOf(src) });
  let fontsFor = null;
  const toPage = async (f, file) => { try { const face = new FontFace(f.name, await file.arrayBuffer(), { ...(f.weight ? { weight: String(f.weight) } : {}), ...(f.style || f.italic ? { style: f.style || "italic" } : {}) }); document.fonts.add(await face.load()); } catch {} };
  function load() {
    if (!S.ready) return;
    post({ type: "load", motion: m(), vars: sync.info.vars || {}, fonts: S.fonts, k: scale() });
    // The design system's fonts, once for each system.
    const list = sync.info.fonts || [], key = JSON.stringify([list, m().fonts]);
    if (key === fontsFor) return;
    fontsFor = key;
    // Its own fonts reach the frame as files; the page needs them too, for a text being edited.
    for (const f of m().fonts || []) fileOf(f.src).then((file) => file && toPage(f, file));
    S.fontsIn = Promise.all(list.map(async (f) => { try { const r = await fetch(f.src); if (!r.ok) return null; const file = await r.blob(); await toPage(f, file); return { ...f, file }; } catch { return null; } }))
      .then((got) => { S.fonts = got.filter(Boolean); if (S.fonts.length) { post({ type: "load", motion: m(), vars: sync.info.vars || {}, fonts: S.fonts, k: scale() }); draw(); } });
  }
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || e.data?.source !== "oa-motion-frame") return;
    const d = e.data;
    if (d.type === "ready") { S.ready = true; load(); draw(); }
    if (d.type === "need" && named().has(d.src)) send(d.src);
    if (d.type === "drawn") { S.boxes = Array.isArray(d.boxes) ? d.boxes : []; S.drawn = d.n; if (!S.playing) { drawOver(); fire("render"); } body.dataset.drawn = "1"; }
    if (d.type === "failed") console.error("motion:", d.message);
    if (d.type === "problems") { S.problems = d.problems && typeof d.problems === "object" ? d.problems : {}; showProblem(); }
    if (d.type === "picture") { const p = S.pictures.get(d.n); S.pictures.delete(d.n); if (!p) d.bitmap?.close?.(); else if (d.bitmap) p.resolve(d.bitmap); else p.reject(new Error(String(d.error || "that frame couldn't be drawn").slice(0, 300))); }
  });
  paper.append(frame);
  // A frame as a picture, for what goes out.
  const picture = (t, { w, h }) => new Promise((resolve, reject) => { const n = ++S.n; S.pictures.set(n, { resolve, reject }); post({ type: "picture", n, t, w, h }); setTimeout(() => { if (S.pictures.delete(n)) reject(new Error("a frame took too long to draw")); }, 90000); });

  const shownT = () => Math.min(S.t, Math.max(0, L.total - 1 / m().fps));      // at the very end: its last frame
  function draw() { if (S.ready) post({ type: "draw", n: ++S.n, t: shownT(), playing: S.playing, skip: S.text?.id ?? null }); }

  function scale() { const [W, H] = m().size; return Math.min((S.z * (devicePixelRatio || 1)), Math.sqrt(MAX_PIXELS / (W * H)), 2); }
  function size() {
    const [W, H] = m().size, r = view.getBoundingClientRect(), pad = S.full || small() ? 0 : 20, z = Math.max(0.02, Math.min((r.width - 2 * pad) / W, (r.height - 2 * pad) / H));
    S.z = z;
    S.paper = { x: Math.round((r.width - W * z) / 2), y: Math.round((r.height - H * z) / 2) };
    Object.assign(paper.style, { left: `${S.paper.x}px`, top: `${S.paper.y}px`, width: `${Math.round(W * z)}px`, height: `${Math.round(H * z)}px` });       // whole pixels: the frame in it has no others
    post({ type: "size", k: scale() });
    drawOver();
    fire("view");
  }
  new ResizeObserver(() => size()).observe(view);
  PHONE.addEventListener?.("change", () => { propsEl.hidden = small() || store("oa-motion-props") === "off"; size(); tl.render(); props.render(); });

  // ---------- time

  const now = () => momentAt(m(), shownT(), L).at;                  // the scene shown, and how far into it
  const openScene = () => (S.open && L.scenes.some((s) => s.scene.id === S.open) ? S.open : now()?.scene.id ?? null);
  // Seconds into the place of what is selected (a scene, or the whole for what is over or under them all).
  function ltOf(sel = S.sel) {
    if (sel?.kind === "el") { const f = findEl(m(), sel.id); return f ? S.t - placeOf(m(), f.place).start : 0; }
    if (sel?.kind === "scene") return S.t - placeOf(m(), sel.id).start;
    return S.t;
  }
  function seek(t) {
    const was = now()?.scene.id;
    S.t = Math.min(L.total, Math.max(0, snapFrame(Number.isFinite(t) ? t : 0, m().fps)));
    if (S.text) S.text.done(true);
    if (S.playing) { S.clock = { at: performance.now(), t: S.t }; if (sound.now() != null) sound.play(m(), S.t).catch(() => {}); }
    S.open = now()?.scene.id ?? null;
    showTime();
    draw();
    if (was !== S.open) { tl.render(); fire("render"); }
    if (S.sel) props.render();
  }
  function showTime() {
    if (document.activeElement !== clockIn) clockIn.value = clock(S.t, { part: true });
    $(".mo-clock span", bar).textContent = `/ ${clock(L.total, { part: L.total % 1 > 0.004 })}`;
    seekEl.max = String(L.total);
    seekEl.value = String(S.t);
    seekEl.setAttribute("aria-valuetext", `${Math.round(S.t * 10) / 10} of ${L.total} seconds`);
    tl.time(S.t, { follow: S.playing });
  }
  clockIn.addEventListener("focus", () => clockIn.select());
  clockIn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { const t = readClock(clockIn.value); clockIn.blur(); if (t != null) seek(t); } if (e.key === "Escape") clockIn.blur(); });
  clockIn.addEventListener("blur", () => showTime());
  seekEl.addEventListener("input", () => seek(Number(seekEl.value)));

  const sound = createSound({ bytes: async (src) => (await (await fileOf(src))?.arrayBuffer()) ?? null });
  async function hear() { if (soundsOf(m()).length) { S.bad = await sound.load(m()); tl.render(); } }

  let run = 0;
  // record: no sound of its own and not round again, as somebody talks over it.
  async function play({ record = false } = {}) {
    if (S.playing) return;
    S.text?.done(true);
    if (S.t >= L.total - 1.5 / m().fps) S.t = 0;
    S.playing = true;
    const me = ++run;
    playing();
    if (!record && !S.muted && soundsOf(m()).length) {
      sound.unlock();
      // The sound and the picture start together, if its files come soon.
      await Promise.race([sound.load(m()).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
      if (me !== run || !S.playing) return;
      try { await sound.play(m(), S.t); } catch {}
      if (me !== run || !S.playing) return;
    }
    S.clock = { at: performance.now(), t: S.t };
    let last = -1;
    const step = () => {
      if (me !== run || !S.playing) return;
      let t = sound.now() ?? S.clock.t + (performance.now() - S.clock.at) / 1000;
      if (t >= L.total) {
        if (!S.loop || record) { S.t = L.total; pause({ end: true }); return; }
        t = 0;
        S.clock = { at: performance.now(), t: 0 };
        if (sound.now() != null) sound.play(m(), 0).catch(() => {});
      }
      const n = Math.floor(t * m().fps + 1e-4);
      if (n !== last) { last = n; const was = S.open; S.t = n / m().fps; S.open = now()?.scene.id ?? null; showTime(); draw(); if (was !== S.open) tl.render(); }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // While a recording goes on, whatever stops the picture pauses the recording too; at its end somebody may talk on.
  function pause({ end = false } = {}) {
    if (!S.playing) return;
    if (!end && recorder.rolling() && !recorder.held()) { recorder.hold(); return; }
    S.playing = false;
    run++;
    sound.stop();
    playing();
    showTime();
    draw();
    fire("render");
    if (S.sel) props.render();
  }
  function playing() {
    const el = $(".mo-play", bar);
    el.innerHTML = icon(S.playing ? "pause" : "play", 18);
    el.setAttribute("aria-label", S.playing ? "Pause" : "Play");
    root.classList.toggle("playing", S.playing);
    body.classList.toggle("motion-playing", S.playing);      // the pins wait until it stands still
    over.innerHTML = "";
  }
  const toggle = () => (recorder.rolling() ? recorder.hold() : S.playing ? pause() : play());
  function mute(yes = !S.muted) { S.muted = yes; store("oa-motion-muted", yes ? "on" : "off"); const el = $('[data-b="mute"]', bar); el.innerHTML = icon(yes ? "soundOff" : "sound", 16); el.setAttribute("aria-pressed", String(!yes)); if (yes) { if (sound.now() != null) { S.clock = { at: performance.now(), t: sound.now() }; sound.stop(); } } else if (S.playing) { pause(); play(); } }
  function setLoop(yes = !S.loop) { S.loop = yes; store("oa-motion-loop", yes ? "on" : "off"); $('[data-b="loop"]', bar).setAttribute("aria-pressed", String(yes)); }
  const still = (dir) => { const i = L.scenes.findIndex((s) => s.scene.id === openScene()), s = dir < 0 && S.t - L.scenes[i].start > 0.5 ? L.scenes[i] : L.scenes[i + dir]; if (s) seek(s.start + (dir > 0 || s.into ? Math.min(s.into, s.length / 2) : 0)); };
  function full(yes = !S.full) {
    S.full = yes;
    body.classList.toggle("mo-filled", yes);
    if (yes) { document.documentElement.requestFullscreen?.().catch(() => {}); select(null); } else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    $('[data-b="full"]', bar).setAttribute("aria-pressed", String(yes));
    size();
    tl.render();
  }
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && S.full) full(false); });

  // ---------- what changed

  let total = null;
  function changed() {
    L = layoutOf(m());
    if (S.sel && !thing(S.sel)) { S.sel = null; S.key = null; }
    if (S.t > L.total) S.t = L.total;
    S.open = now()?.scene.id ?? null;
    load();
    if (total !== m().size.join()) { total = m().size.join(); size(); }
    draw();
    showTime();
    tl.render();
    props.render();
    buttons();
    const heard = JSON.stringify([m().sounds, L.scenes.map((s) => s.start), soundsOf(m()).filter((s) => s.video)]);
    if (heard !== S.heard) { S.heard = heard; if (!sync.dragging) hear().then(() => { if (S.playing && !S.muted) sound.play(m(), S.t).catch(() => {}); }); }
    fire("render");
    fire("view");
  }
  const thing = (sel) => (sel.kind === "el" ? findEl(m(), sel.id)?.el : m()[`${sel.kind}s`].find((x) => x.id === sel.id)) || null;
  function buttons() {
    const u = $("#mo-undo"), r = $("#mo-redo");
    if (u) { u.disabled = !sync.canUndo; r.disabled = !sync.canRedo; }
    const w = $(".mo-words", bar);
    if (w) w.hidden = !(S.sel && (S.sel.kind === "caption" || thing(S.sel)?.type === "text"));
    const more = $(".mo-more", bar);
    if (more) { more.hidden = !S.sel; bar.classList.toggle("with-sel", !!S.sel); }
    emptyNote();
  }
  // An animation with nothing in it says how to start.
  function emptyNote() {
    if (ro() || sync.info.broken) return;
    const x = m(), none = !x.scenes.some((s) => s.elements.length) && !x.under?.length && !x.over?.length && !x.captions.length && !x.sounds.length;
    note.hidden = !none;
    if (none && !note.firstChild) {
      note.innerHTML = '<span>This animation is empty. Add a text or a picture, or ask your agent to build it.</span><button type="button" class="btn small">Add</button>';
      $("button", note).addEventListener("click", (e) => openMenu(e.currentTarget, addItems()));
    }
  }
  function saying() { if (!S.built) return; const s = sync.state.state, el = $(".mo-state", bar); if (el) el.textContent = s === "waiting" ? "Not saved yet" : s === "saving" ? "Saving…" : ""; }
  // what a recording said goes with the next change: its Undo is for that one alone
  let recordSaid = null;
  const edit = (ops, o) => { if (ro() || !ops?.length) return false; recordSaid?.remove(); recordSaid = null; return sync.edit(ops, o); };
  function undo() { S.text?.done(false); if (sync.undo()) KB?.speaker.note("Undid a change"); buttons(); }
  function redo() { if (sync.redo()) KB?.speaker.note("Redid a change"); buttons(); }

  // ---------- what is selected

  // at: "in": the time goes to where the thing has arrived, when it isn't in the picture now; "key": to the key.
  function select(sel, { key = null, at: where = null, still: quiet = false } = {}) {
    if (S.text && S.text.id !== sel?.id) S.text.done(true);
    // What is being typed in a field belongs to what was selected: it is taken in first.
    if (propsEl.contains(document.activeElement) && typingIn(document.activeElement)) document.activeElement.blur();
    const t = sel && thing(sel);
    S.sel = t ? sel : null;
    S.key = t ? key : null;
    if (t && where && !S.playing) {
      if (where === "key" && key) seek(placeOf(m(), sel.kind === "scene" ? sel.id : findEl(m(), sel.id).place).start + key.t);
      else {
        const span = spanOfSel(sel);
        if (span && (S.t < span[0] - 1e-6 || S.t >= span[1] - 1e-6)) seek(span[2]);
      }
    }
    if (!quiet || t) { tl.render(); props.render(); drawOver(); }
    buttons();
    if (t && !quiet) setTimeout(() => tl.reveal(), 40);
    KB?.speaker.update();
  }
  // [from, to, when it is there whole], from the start of the animation.
  function spanOfSel(sel) {
    if (sel.kind === "scene") { const s = placeOf(m(), sel.id); return [s.start, s.start + s.length, s.start + Math.min(s.into, s.length)]; }
    if (sel.kind === "el") { const f = findEl(m(), sel.id), s = placeOf(m(), f.place), sp = spanOf(f.el, { scene: s }), w = windows(f.el, sp, 1); return [s.start + sp.from, s.start + sp.leave, s.start + Math.min(Math.max(w.in.end, s.into), Math.max(sp.from, sp.leave - 1 / m().fps))]; }
    const x = thing(sel), from = placed(x, L, sel.kind === "sound" ? "at" : "from");
    return sel.kind === "sound" ? null : [from, placed(x, L, "to"), from];
  }

  // What is selected, outlined on the stage with its handles.
  function drawOver() {
    if (S.playing || S.text) { if (!S.text) over.innerHTML = ""; return; }
    const box = S.sel?.kind === "el" ? S.boxes.find((x) => x.id === S.sel.id) : null;
    if (!box || S.full) { over.innerHTML = ""; return; }
    const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => toView(at(box.m, box.x + i * box.w, box.y + j * box.h))), e = thing(S.sel);
    const [ax, ay] = anchorOf(e?.anchor), hs = [];
    if (!ro() && !small() && e && e.type !== "group" && box.w > 0) {
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) if (Math.abs(i - ax) > 0.1 || Math.abs(j - ay) > 0.1) hs.push([i, j]);
      if (e.type !== "text" || e.w) for (const [i, j] of [[0, 0.5], [1, 0.5]]) if (Math.abs(i - ax) > 0.1) hs.push([i, j]);
      if (e.type !== "text" && e.shape !== "line") for (const [i, j] of [[0.5, 0], [0.5, 1]]) if (Math.abs(j - ay) > 0.1) hs.push([i, j]);
    }
    const spot = ([i, j]) => toView(at(box.m, box.x + i * box.w, box.y + j * box.h));
    over.innerHTML = `<svg aria-hidden="true"><path d="M${c.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z"/></svg>${hs.map((h) => { const p = spot(h); return `<i class="mo-h" data-h="${h.join()}" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px"></i>`; }).join("")}`;
  }
  const toView = (p) => ({ x: S.paper.x + p.x * S.z, y: S.paper.y + p.y * S.z });
  const toFrame = (x, y) => { const r = view.getBoundingClientRect(); return { x: (x - r.left - S.paper.x) / S.z, y: (y - r.top - S.paper.y) / S.z }; };
  // The topmost thing at a point of the frame; what is as good as invisible isn't there.
  function hit(p, { deep = true } = {}) {
    const slack = 5 / S.z;
    for (const x of [...S.boxes].reverse()) {
      if (x.o < 0.03 || x.type === "group") continue;
      const i = inv(x.m);
      if (!i) continue;
      const q = at(i, p.x, p.y), sx = slack / Math.max(0.001, Math.hypot(x.m[0], x.m[1])), thin = Math.min(x.w, x.h) < 4 * sx ? sx : 0;
      if (q.x >= x.x - thin && q.x <= x.x + x.w + thin && q.y >= x.y - thin && q.y <= x.y + x.h + thin) {
        // A backdrop that fills the frame is picked on the timeline, not by a click that meant the empty stage.
        if (!deep && x.w * x.h * Math.abs(x.m[0] * x.m[3] - x.m[1] * x.m[2]) > 0.95 * m().size[0] * m().size[1] && x.type !== "text") continue;
        return x;
      }
    }
    return null;
  }

  // ---------- the pointer on the stage

  let drag = null, tapped = null, again = null;
  view.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || S.text?.el.contains(e.target) || e.target.closest(".mo-problem, .mo-note button")) return;
    if (S.full || version || recorder.rolling()) { tapped = { x: e.clientX, y: e.clientY }; return; }
    if (S.text) { S.text.done(true); return; }
    if (S.playing) { pause(); return; }
    const h = e.target.closest(".mo-h"), p = toFrame(e.clientX, e.clientY), b0 = h ? S.boxes.find((x) => x.id === S.sel.id) : hit(p, { deep: false }) ;
    const keep = S.sel?.kind === "el" && b0?.id === S.sel.id;
    if (!h && b0) select({ kind: "el", id: b0.id }, { key: keep ? S.key : null });
    if (!b0) { select(null); return; }
    if (ro() || small()) { if (keep && small()) again = { x: e.clientX, y: e.clientY }; return; }
    e.preventDefault();
    view.focus({ preventScroll: true });
    view.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, p, box: b0, lt: ltOf(), h: h?.dataset.h.split(",").map(Number) || null, moved: false, ops: [] };
  });
  view.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) { hoverAt(e); return; }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
    drag.moved = true;
    const p = toFrame(e.clientX, e.clientY), was = drag.from ||= m(), id = drag.box.id;
    drag.ops = drag.h ? sized(was, id, drag, p, e.shiftKey) : moved(was, id, drag, p, e);
    sync.preview(drag.ops.length ? drag.ops : null);
  });
  function dropped(e, keep) {
    if (tapped && keep && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 10) { tapped = null; toggle(); return; }
    tapped = null;
    // A finger on the text selected already: its words, opened in the tap itself, or a phone shows no keyboard.
    const two = again;
    again = null;
    if (two) { if (keep && Math.hypot(e.clientX - two.x, e.clientY - two.y) < 10) words(S.sel, { touch: true }); return; }
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    guides();
    if (!d.moved) return;
    sync.preview(null);
    if (keep) edit(d.ops);
  }
  view.addEventListener("pointerup", (e) => dropped(e, true));
  view.addEventListener("pointercancel", (e) => dropped(e, false));
  view.addEventListener("dblclick", (e) => { if (S.full || version || S.playing) return; const h = hit(toFrame(e.clientX, e.clientY)); if (h?.type === "text") words({ kind: "el", id: h.id }); });
  view.addEventListener("contextmenu", (e) => { if (S.full || ro()) return; e.preventDefault(); const h = hit(toFrame(e.clientX, e.clientY)); if (h) select({ kind: "el", id: h.id }); menu(h ? S.sel : null, e.clientX, e.clientY); });
  function hoverAt(e) { if (e.pointerType !== "mouse" || S.full) return; view.style.cursor = !S.playing && !S.text && !ro() && hit(toFrame(e.clientX, e.clientY), { deep: false }) ? "move" : ""; }

  // Moved: in the space its x and y count in. It holds on to the middle of the frame and its margins.
  function moved(was, id, d, p, e) {
    const i = inv(d.box.up);
    if (!i) return [];
    let dx = p.x - d.p.x, dy = p.y - d.p.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const [W, H] = was.size, cs = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => at(d.box.m, d.box.x + x * d.box.w, d.box.y + y * d.box.h)), lines = [];
    const edges = (k) => { const v = cs.map((c) => c[k]), a = Math.min(...v), z = Math.max(...v); return [a, (a + z) / 2, z]; };
    const hold = (k, delta, marks) => { let best = null; for (const v of edges(k)) for (const q of marks) { const off = q - (v + delta); if (Math.abs(off) < 6 / S.z && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, q }; } if (best) lines.push([k, best.q]); return delta + (best?.off || 0); };
    if (!e.metaKey && !e.ctrlKey) { if (dx || !e.shiftKey) dx = hold("x", dx, [W / 2, W * 0.06, W * 0.94]); if (dy || !e.shiftKey) dy = hold("y", dy, [H / 2, H * 0.06, H * 0.94]); }
    guides(lines);
    return moveOps(was, id, Math.round(i[0] * dx + i[2] * dy), Math.round(i[1] * dx + i[3] * dy), d.lt);
  }
  function guides(lines = []) {
    over.querySelectorAll(".mo-line").forEach((x) => x.remove());
    const [W, H] = m().size;
    S.lines = lines;
    for (const [k, v] of lines) { const i = document.createElement("i"), a = toView(k === "x" ? { x: v, y: 0 } : { x: 0, y: v }); i.className = `mo-line ${k}`; Object.assign(i.style, k === "x" ? { left: `${a.x}px`, top: `${a.y}px`, height: `${H * S.z}px` } : { left: `${a.x}px`, top: `${a.y}px`, width: `${W * S.z}px` }); over.append(i); }
  }
  // Sized from a handle: away from where the thing holds. A text's corner sets its letters, its side where it wraps.
  function sized(was, id, d, p, shift) {
    const { el } = findEl(was, id), i = inv(d.box.m);
    if (!i) return [];
    const q = at(i, p.x, p.y), [hx, hy] = d.h, start = { x: d.box.x + hx * d.box.w, y: d.box.y + hy * d.box.h }, f = (k) => (Math.abs(start[k]) > 1 ? Math.max(0.02, q[k] / start[k]) : 1);
    let fx = hx === 0.5 ? 1 : f("x"), fy = hy === 0.5 ? 1 : f("y");
    const corner = hx !== 0.5 && hy !== 0.5, set = (props) => setProps(was, id, props, d.lt);
    if (el.type === "text") {
      if (!corner) return set({ w: Math.max(20, Math.round(d.box.w * fx)) });
      const k = Math.abs(start.x) > Math.abs(start.y) ? fx : fy, px = Math.max(4, Math.round((d.size ||= d.box.size || el.size || 64) * k));
      return set({ size: px, ...(el.w ? { w: Math.max(20, Math.round(el.w * (px / d.size))) } : {}) });
    }
    if (corner && (["image", "video", "svg"].includes(el.type) ? !shift : shift)) fx = fy = Math.abs(start.x) > Math.abs(start.y) ? fx : fy;
    return set({ ...(fx !== 1 ? { w: Math.max(1, Math.round(d.box.w * fx)) } : {}), ...(fy !== 1 && el.shape !== "line" ? { h: Math.max(1, Math.round(d.box.h * fy)) } : {}) });
  }

  // ---------- a text edited where it stands

  function words(sel, { touch = matchMedia("(pointer: coarse)").matches } = {}) {
    if (ro() || !sel) return;
    if (sel.kind === "caption") { const c = thing(sel); promptDialog({ title: "Caption", label: "What it says", value: c.text, confirm: "Save" }).then((v) => v && edit([{ op: "caption.set", caption: c.id, set: { text: v } }])); return; }
    if (sel.kind === "scene" || sel.kind === "sound") { const x = thing(sel); promptDialog({ title: sel.kind === "scene" ? "Name of the scene" : "Name of the sound", value: x.name || "", confirm: "Save" }).then((v) => v && edit([{ op: `${sel.kind}.set`, [sel.kind]: x.id, set: { name: v } }])); return; }
    const e = thing(sel);
    if (e?.type !== "text") return;
    pause();
    // Its arrival isn't in the way: the words are edited once they are all there.
    const span = spanOfSel(sel);
    if (S.t < span[2] || S.t >= span[1]) seek(span[2]);
    select(sel);
    if (S.boxes.some((x) => x.id === sel.id) && (touch || S.drawn === S.n)) openText(sel.id); else setTimeout(() => openText(sel.id), 120);
    if (touch && S.text) keepTouchFocus(S.text.el);
  }
  // A phone's keyboard comes up over the lower half: the whole page goes up until the words are in sight.
  function liftText() {
    const vv = globalThis.visualViewport, t = S.text?.el;
    root.style.transform = "";
    if (!t || !vv || vv.height > innerHeight - 120) return;
    const r = t.getBoundingClientRect(), under = r.bottom + 16 - (vv.offsetTop + vv.height);
    if (under > 0) root.style.transform = `translateY(${-Math.round(Math.min(under, Math.max(0, r.top - vv.offsetTop - 8)))}px)`;
  }
  globalThis.visualViewport?.addEventListener("resize", liftText);
  function openText(id, tries = 8) {
    const box = S.boxes.find((x) => x.id === id), e = findEl(m(), id)?.el;
    if (!e || S.text) return;
    if (!box) { if (tries) setTimeout(() => openText(id, tries - 1), 80); return; }
    const ta = document.createElement("textarea"), v = vars(), px = box.size || e.size || 64, [ax, ay] = anchorOf(e.anchor), font = ["heading", "body", "mono"].includes(e.font ?? "body") ? v[e.font ?? "body"] || "system-ui" : resolve(e.font, v);
    ta.className = "mo-text";
    ta.value = e.text;
    ta.setAttribute("aria-label", "Words");
    ta.spellcheck = true;
    const M = box.m.map((x, i) => (i < 4 ? x * S.z : x * S.z + (i === 4 ? S.paper.x : S.paper.y)));
    const grow = () => {
      ta.style.width = "0px"; ta.style.height = "0px";
      const w = e.w ? box.w : Math.max(px, ta.scrollWidth + px * 0.1), h = (ta.style.width = `${w}px`, ta.scrollHeight);
      ta.style.height = `${h}px`;
      ta.style.transform = `matrix(${M.join(",")}) translate(${-ax * w}px, ${-ay * h}px)`;
    };
    Object.assign(ta.style, { fontFamily: `${/,/.test(font) ? font : `"${font.replace(/["\\]/g, "")}"`}, system-ui, sans-serif`, fontSize: `${px}px`, fontWeight: String(e.weight ?? 600), fontStyle: e.italic ? "italic" : "", lineHeight: String(e.lineHeight ?? 1.15), letterSpacing: `${e.tracking ?? 0}em`, color: resolve(e.color ?? "var(--ink)", v), textAlign: e.align || ["left", "center", "right"][ax * 2], whiteSpace: e.w ? "pre-wrap" : "pre" });
    const done = (keep) => {
      if (!S.text) return;
      S.text = null;
      const text = ta.value.replace(/\s+$/, "");
      ta.remove();
      liftText();
      root.classList.remove("writing");
      if (keep && text.trim() && text !== e.text) edit([{ op: "el.set", el: id, set: { text } }]); else draw();
      drawOver();
    };
    S.text = { id, el: ta, done };
    over.innerHTML = "";
    over.append(ta);
    root.classList.add("writing");
    draw();
    grow();
    ta.focus({ preventScroll: true });
    ta.select();
    ta.addEventListener("input", () => { grow(); liftText(); });
    ta.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape" || (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); done(true); view.focus({ preventScroll: true }); } });
    ta.addEventListener("blur", () => setTimeout(() => S.text?.el === ta && done(true)));
    ta.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  }

  // ---------- the timeline and the fields

  const tl = createTimeline({
    root: $(".mo-time", root),
    get: () => ({ m: m(), L, t: S.t, open: openScene(), sel: S.sel, key: S.key, readOnly: ro(), small: small(), marks: marks(), bad: S.bad, peaks: sound.peaks, lasts: sound.lasts }),
    act: {
      seek: (t) => { if (S.playing) pause(); seek(t); }, select, preview: (ops) => sync.preview(ops), commit: (ops) => edit(ops), words, menu,
      hide: (id) => edit([{ op: "el.set", el: id, set: { hidden: findEl(m(), id).el.hidden ? null : true } }]),
      mark: (id) => ctx.comments?.()?.focusThread(id),
      keyAt: (t) => { if (S.key) S.key = { ...S.key, t: typeof t === "number" ? t : S.key.t }; },
    },
  });
  const props = createProps({
    root: propsEl,
    get: () => ({ m: m(), L, lt: ltOf(), sel: S.sel, key: S.key, made: madeFrom, vars: { ...(sync.info.vars || {}), ...(m().theme || {}) }, readOnly: ro() }),
    act: { edit, set: (id, p, o) => edit(setProps(m(), id, p, ltOf({ kind: "el", id })), o), toggle: (id, p) => edit(toggleKey(m(), id, p, ltOf({ kind: "el", id }))), do: (what) => act(what), remake },
  });

  // What a sound made here by code was made from (it is in the file): undefined until that is known, null when it wasn't.
  const recipes = new Map();
  function madeFrom(src) {
    if (!/\.wav$/i.test(src || "")) return null;
    if (!recipes.has(src)) { recipes.set(src, undefined); fileOf(src).then(async (f) => { recipes.set(src, f ? recipeOf(new Uint8Array(await f.slice(0, 1 << 17).arrayBuffer())) : null); if (S.sel?.kind === "sound") props.render(); }).catch(() => recipes.set(src, null)); }
    return recipes.get(src);
  }
  // The same sound made anew with something else in it: a file of its own, one step for Undo. A name nobody gave it goes along.
  let making = 0;
  async function remake(id, change) {
    const x = m().sounds.find((s) => s.id === id), was = x && madeFrom(x.src), me = ++making;
    if (!was || ro()) return;
    const busy = toast("Making it…", { ms: 60000 }), at = placed(x, L, "at") ?? 0;
    try {
      const next = { ...was, ...(change === "tune" ? { seed: (was.seed || 1) + 1 } : change === "fit" ? { length: Math.max(1, Math.round((L.total - at) * 1000) / 1000) } : change) }, made = await makeIt(next);
      if (me !== making) return;
      const r = await storeMedia(A.id, soundFile(made), { sound: true }), now = m().sounds.find((s) => s.id === id);
      files.delete(r.src);
      if (!now || now.src !== x.src) return;
      const own = [EFFECTS[was.effect], was.mood && `Music, ${MOODS[was.mood].toLowerCase()}`, "Music"].includes(x.name), named = own && made.name !== x.name ? { name: made.name } : {};
      edit([{ op: "sound.set", sound: id, set: { src: r.src, ...named, ...(change === "fit" && x.length != null ? { length: null } : {}), ...(change === "fit" && x.loop ? { loop: null } : {}) } }]);
    } catch (e) { toast(e.message, { error: true, ms: 6000 }); } finally { busy?.remove?.(); }
  }

  // Everything that can be done with what is selected, by its name.
  function act(what) {
    const sel = S.sel, x = sel && thing(sel);
    if (what === "allCaptions") return allCaptions();
    if (what === "removeCaptions") return edit(captionOps(m(), []));
    if (!x || ro()) return;
    if (what === "remove") {
      if (sel.kind === "scene" && m().scenes.length < 2) return toast("An animation has at least one scene");
      if (edit([{ op: `${sel.kind}.remove`, [sel.kind]: sel.id }])) select(null);
    }
    if (what === "removeKey" && S.key) { const s = placeOf(m(), sel.kind === "scene" ? sel.id : findEl(m(), sel.id).place), on = sel.kind === "scene" ? x.camera : x, t = S.key.t, ops = S.key.props.map((p) => ({ p, k: on.keys?.[p]?.find((k) => Math.abs(timeOf(k[0], s) - t) < 0.5 / m().fps) })).filter((q) => q.k).map((q) => ({ op: "key.remove", [sel.kind]: sel.id, prop: q.p, t: q.k[0] })); S.key = null; edit(ops); }
    if (what === "duplicate") {
      if (sel.kind === "scene") { const d = duplicateScene(m(), sel.id); if (edit(d.ops)) select({ kind: "scene", id: d.id }, { at: "in" }); }
      else if (sel.kind === "el") { const d = duplicateElement(m(), sel.id); if (edit(d.ops)) select({ kind: "el", id: d.id }); }
      else if (sel.kind === "caption") onceMore("caption", x, placed(x, L, "to"));
      else known(x, (y) => onceMore("sound", y, (placed(y, L, "at") ?? 0) + lastsOf(y)));
    }
    if (what === "split") { if (sel.kind === "sound" || sel.kind === "caption") known(x, (y) => splitThing(sel, y)); else split(sel.kind === "scene" ? sel.id : openScene()); }
    if (sel.kind === "el" && (what === "front" || what === "back")) { const f = findEl(m(), sel.id); edit([{ op: "el.move", el: sel.id, to: what === "front" ? f.list.length : 0 }]); }
  }
  // A caption or a sound once more: ⌘D puts it right after itself, a paste where the time stands. S cuts it there.
  const lastsOf = (x) => { const whole = sound.lasts(x.src); return x.length ?? (whole == null ? 0 : Math.max(0, whole - (x.start ?? 0))); };
  // A sound just added is still being read: what needs its length waits for it, and takes the sound as it is then.
  function known(x, then) {
    if (!x.src || x.length != null || S.bad?.[x.src] || sound.lasts(x.src) != null) return then(x);
    hear().catch(() => {}).then(() => { const y = m().sounds.find((s) => s.id === x.id); if (y) then(y); });
  }
  function onceMore(kind, x, at) { const d = againSpan(m(), kind, x, at, L, kind === "sound" ? lastsOf(x) : null); if (edit(d.ops)) select({ kind, id: d.id }); }
  function splitThing(sel, x) {
    const d = splitSpan(m(), sel.kind, x, S.t, L, sel.kind === "sound" ? sound.lasts(x.src) : null);
    if (!d) return toast(`Put the time somewhere inside the ${sel.kind} first`);
    if (edit(d.ops)) select({ kind: sel.kind, id: d.id });
  }
  function copySpan(kind, x) {
    const clip = S.sceneClip = { kind, thing: x, at: Date.now(), text: kind === "caption" ? x.text : x.name || "Sound" };
    Promise.resolve(navigator.clipboard?.writeText(clip.text)).catch(() => { clip.text = null; });
    toast("Copied");
  }
  // ⌘C on a thing: kept here and for other tabs, its words (or what it is) on the system clipboard, so a paste knows
  // its own copy from words copied elsewhere since. ⌘V (the paste event above) puts it in the scene shown.
  const CLIP = "oa-motion-clip";
  function copyThing(id) {
    const c = copyElements(m(), id), t = thing({ kind: "el", id });
    const clip = { ...c, at: Date.now(), text: (typeof t?.text === "string" && t.text.trim()) || WORDS[t?.type] || "Thing" };
    S.clip = clip;
    const keep = () => { try { localStorage.setItem(CLIP, JSON.stringify(clip)); } catch {} };
    keep();
    Promise.resolve(navigator.clipboard?.writeText(clip.text)).catch(() => { clip.text = null; keep(); });
    toast("Copied");
  }
  function readClip() {
    let ls = null;
    try { ls = JSON.parse(localStorage.getItem(CLIP) || "null"); } catch {}
    if (!ls?.items?.length) ls = null;
    return S.clip && (!ls || ls.at <= S.clip.at) ? S.clip : ls;
  }
  // ⌘C on a scene, ⌘V: a copy of it right after the scene shown, as a slide copied in Keynote (⌘D puts it after itself)
  function copyScene(id) {
    const s = m().scenes.find((x) => x.id === id);
    if (!s) return;
    const clip = S.sceneClip = { id, at: Date.now(), text: s.name || "Scene" };
    Promise.resolve(navigator.clipboard?.writeText(clip.text)).catch(() => { clip.text = null; });
    toast("Copied");
  }
  function pasteScene(clip) {
    if (clip.thing) return onceMore(clip.kind, clip.thing, S.t);
    if (!m().scenes.some((x) => x.id === clip.id)) { toast("That scene was deleted since it was copied"); return; }
    const d = duplicateScene(m(), clip.id), after = m().scenes.findIndex((x) => x.id === openScene());
    if (after >= 0) d.ops[0].at = after + 1;
    if (edit(d.ops)) select({ kind: "scene", id: d.id });
  }
  function pasteOwn(clip) {
    const place = (S.sel?.kind === "el" && findEl(m(), S.sel.id)?.place) || openScene();
    const d = pasteElements(m(), clip, place);
    if (edit(d.ops)) select({ kind: "el", id: d.id });
  }
  function split(id) {
    const d = splitScene(m(), id, S.t - placeOf(m(), id).start);
    if (!d) return toast("Put the time somewhere inside the scene first");
    if (edit(d.ops)) select({ kind: "scene", id: d.id });
  }
  function menu(sel, x, y) {
    if (ro()) return;
    if (!sel) return openMenu(null, addItems(), { x, y });
    const t = thing(sel), it = (label, ic, what, more = {}) => ({ label, icon: ic, onSelect: () => act(what), ...more });
    const items = S.key ? [it("Delete this key", "trash", "removeKey"), "-"] : [];
    if (sel.kind === "el") items.push(...(t.type === "text" ? [{ label: "Edit the words", icon: "edit", hint: "↵", onSelect: () => words(sel) }] : []), it("Duplicate", "copy", "duplicate", { hint: K("⌘D") }), it("To the front", "up", "front", { hint: "]" }), it("To the back", "down", "back", { hint: "[" }), { label: "Comment on it", icon: "comment", onSelect: () => commentOn(sel) });
    if (sel.kind === "scene") items.push({ label: "Rename", icon: "edit", onSelect: () => words(sel) }, it("Duplicate", "copy", "duplicate", { hint: K("⌘D") }), it("Split here", "split", "split", { hint: "S" }));
    if (sel.kind === "caption" || sel.kind === "sound") items.push({ label: sel.kind === "caption" ? "Edit the words" : "Rename", icon: "edit", onSelect: () => words(sel) }, it("Duplicate", "copy", "duplicate", { hint: K("⌘D") }), it("Split here", "split", "split", { hint: "S" }));
    if (sel.kind === "sound" && besideVoice(m(), sel.id, sound.lasts).length) items.push({ label: "Keep only this voice", icon: "mic", desc: "The other one there goes", onSelect: () => onlyVoice(sel.id) });
    if (ctx.chat) items.push({ label: "Ask agent", icon: "sparkle", onSelect: () => askAgent(sel) });
    openMenu(null, [...items, "-", it("Delete", "trash", "remove", { danger: true, hint: "⌫" })], { x, y });
  }

  // ---------- adding

  const here = () => { const s = now(); return s ? s.scene.id : m().scenes[0].id; };
  function add(kind, media = null, at = null) {
    const place = here(), lt = S.t - placeOf(m(), place).start, el = newElement(m(), kind, { lt, media, at });
    if (!edit([{ op: "el.add", scene: place, el }])) return;
    select({ kind: "el", id: el.id }, { at: "in" });
    const w = spanOfSel(S.sel);
    if (S.t < w[2]) seek(w[2]);
    if (kind === "text") setTimeout(() => words({ kind: "el", id: el.id }), 150);
  }
  function addScene() {
    const i = m().scenes.findIndex((s) => s.id === openScene()), id = freshId(m(), "scene");
    if (edit([{ op: "scene.add", at: i + 1, scene: { id, name: `Scene ${m().scenes.length + 1}`, length: 4, transition: { type: "fade" }, elements: [] } }])) select({ kind: "scene", id }, { at: "in" });
  }
  function addCaption() {
    const s = now(), lt = snapFrame(S.t - s.start, m().fps), id = freshId(m(), "c1");
    promptDialog({ title: "Caption", label: "What it says", confirm: "Add" }).then((text) => text && edit([{ op: "caption.add", caption: { id, scene: s.scene.id, from: Math.min(lt, s.length - 0.2), to: Math.min(s.length, lt + Math.max(1.5, text.length * 0.07)), text } }]) && select({ kind: "caption", id }));
  }
  const addItems = () => [
    { label: "Text", icon: "text", hint: "T", onSelect: () => add("text") }, { label: "Rectangle", icon: "rect", onSelect: () => add("rect") }, { label: "Ellipse", icon: "ellipse", onSelect: () => add("ellipse") }, { label: "Line", icon: "line", onSelect: () => add("line") },
    { label: "Picture or video…", icon: "image", onSelect: () => pick(ACCEPT_PICTURES, (f) => bring(f)) }, { label: "Sound…", icon: "sound", onSelect: () => pick(ACCEPT_SOUNDS, (f) => bring(f, { sound: true })) }, { label: "Music and effects…", icon: "music", onSelect: music }, ...recorder.items(), "-",
    { label: "Scene", icon: "plus", onSelect: addScene }, { label: "Caption", icon: "caption", onSelect: addCaption }, { label: "All captions…", icon: "caption", onSelect: allCaptions },
  ];
  function pick(accept, then) { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.className = "mp-hidden"; document.body.append(i); i.addEventListener("change", () => { const f = i.files[0]; i.remove(); if (f) then(f); }); i.addEventListener("cancel", () => i.remove()); i.click(); }
  async function bring(file, { sound: asSound = false, at = null } = {}) {
    const busy = toast(`Adding ${file.name ? `“${file.name.slice(0, 40)}”` : "it"}…`, { ms: 120000 });
    try {
      const r = await storeMedia(A.id, file, { sound: asSound });
      files.delete(r.src);
      if (r.kind !== "sound") { add(r.kind, r, at); return; }
      const id = freshId(m(), "sound"), room = L.total - (r.seconds || 0);
      if (edit([{ op: "sound.add", sound: { id, name: r.name || "Sound", src: r.src, at: 0, ...(room < 0 ? { fadeOut: 1 } : {}) } }])) { select({ kind: "sound", id }); if (room < -0.5) toast(`It is ${Math.round(-room)} s longer than the animation, so it fades out at the end`); }
    } catch (e) { toast(e.message, { error: true, ms: 6000 }); } finally { busy?.remove?.(); }
  }
  // Music and effects made by code: a piece from the start (or from where the time stands) to the end, an effect where
  // the time stands. Music is put under a voice that is there.
  function music() {
    pause();
    const from = S.t >= L.total - 0.2 ? 0 : S.t;
    openMusic({ root: view, from, total: L.total, low: m().captionStyle?.position === "top", add: async (made) => {
      const r = await storeMedia(A.id, soundFile(made), { sound: true }), id = freshId(m(), made.recipe.effect || "music"), voice = made.recipe.mood && m().sounds.find((s) => /voice/i.test(s.name || s.id));
      files.delete(r.src);
      if (!edit([{ op: "sound.add", sound: { id, name: made.name, src: r.src, at: snapFrame(from, m().fps), ...(made.recipe.mood ? { volume: 0.6 } : {}), ...(voice ? { duck: { under: voice.id, to: 0.3 } } : {}) } }])) throw new Error("the animation can't be changed just now");
      select({ kind: "sound", id });
      toast(voice ? `${made.name} added, quieter under “${(voice.name || voice.id).slice(0, 30)}”` : `${made.name} added`);
    } });
  }
  const recorder = createRecorder({ before: bar, stage: { time: () => S.t, total: () => L.total, play: () => play({ record: true }), pause: () => pause({ end: true }), seek, size: () => m().size, paper,
    voice: () => voicesThere(m(), S.t >= L.total - 0.05 ? 0 : S.t, L.total, sound.lasts).length > 0,
    places: () => screenPlaces(m(), here(), sound.lasts),
    locked: (yes) => { for (const x of [$(".mo-time", root), propsEl, ...bar.querySelectorAll(":scope > :not(.mo-play)")]) x.inert = yes; root.classList.toggle("recording", yes); } }, put: recorded });
  async function recorded({ kind, file, at, seconds, corner, place }) {
    const r = await storeMedia(A.id, file, { sound: kind === "voice", seconds });
    files.delete(r.src);
    const { ops, sel, over: longer, under, first, where } = recordedOps(m(), { kind, src: r.src, w: r.w, h: r.h, at, seconds, scene: here(), corner, place, lasts: sound.lasts });
    if (!ops.length) throw new Error("the animation is 5 minutes long, the most it can be");
    if (!edit(ops)) throw new Error("this animation can't be changed now");
    select(sel, { at: "in" });
    const what = { voice: "Your voice is in", camera: "Your camera is in", screen: `Your screen is in, as a scene ${where}` }[kind], last = m().scenes.at(-1);
    // A voice said once more, one longer than the picture, captions written before it was said, music over it: what most
    // people do next, one press away.
    const more = first.length ? { label: "Keep only this one", onClick: () => onlyVoice(sel.id) }
      : kind !== "screen" && longer > 0.3 && L.total + longer <= 300 ? { label: "Make the last scene longer", onClick: () => edit([{ op: "scene.set", scene: last.id, set: { length: snapFrame(last.length + longer, m().fps) } }]) }
      : kind === "voice" && m().captions.length ? { label: "Fit the captions to it", onClick: () => fitCaptions(r.src) }
      : under.length ? { label: "Other sound softer under it", onClick: () => edit(under.map((id) => ({ op: "sound.set", sound: id, set: { duck: { under: sel.id, to: 0.25 } } }))) } : { label: "Undo", onClick: undo };
    const how = longer > 0.3 ? `, ${Math.max(1, Math.round(longer))} s longer than ${kind === "screen" ? "there was room for" : "the animation"}` : kind === "screen" ? "" : `, from ${clock(at)}${first.length ? ", over the one that was there" : ""}`;
    // Back to where it began, to hear it; which of two voices stays is asked for as long as that takes.
    if (kind === "voice") seek(at);
    recordSaid = toast(`${what}${how}`, { ms: first.length ? Math.min(40, seconds + 12) * 1000 : 9000, action: more });
  }
  function onlyVoice(id) { const others = besideVoice(m(), id, sound.lasts).map((s) => s.id); if (others.length) edit(onlyOps(m(), id, others)); }
  // All captions at once, as a text. A voice is any sound that isn't music made here; where it speaks is worked out once.
  const spoken = new Map();
  async function speechOf(v) {
    if (!spoken.has(v.src)) { if (sound.lasts(v.src) == null) await hear(); const w = sound.samples(v.src); if (!w) return []; spoken.set(v.src, talk(w.data, w.rate)); }
    return heardIn(v, spoken.get(v.src));
  }
  const voices = () => voicesOf(m(), L, (src) => !!recipes.get(src));
  const saidNow = () => m().captions.map((c) => ({ id: c.id, from: placed(c, L), to: placed(c, L, "to"), text: c.text })).filter((c) => c.from != null).sort((a, b) => a.from - b.from);
  async function allCaptions() {
    pause();
    await Promise.all(m().sounds.map((s) => s.src).filter((src) => /\.wav$/i.test(src) && recipes.get(src) === undefined).map((src) => fileOf(src).then(async (f) => recipes.set(src, f ? recipeOf(new Uint8Array(await f.slice(0, 1 << 17).arrayBuffer())) : null)).catch(() => {})));
    openCaptions({ root: view, low: m().captionStyle?.position === "top", now: () => ({ captions: saidNow(), total: L.total }), voices: voices(), spans: speechOf, from: S.t >= L.total - 0.5 ? 0 : S.t, file: pickCaptions, save: ({ list, keep, voice }) => {
      const ops = keep ? saidOps(m(), list, L) : captionOps(m(), list);
      if (!ops.length) return true;
      if (!edit(ops)) return false;
      select(null);
      toast(!list.length ? "Captions removed" : `${list.length} caption${list.length === 1 ? "" : "s"}${voice ? `, timed to “${voice.slice(0, 30)}”` : " saved"}`);
      return true;
    } });
  }
  // The captions that are there, put to a voice just recorded.
  async function fitCaptions(src) {
    const v = voices().find((x) => x.src === src), spans = v ? await speechOf(v) : [], now = saidNow();      // (as they are once it is heard)
    if (!spans.length) return toast("Nobody is heard in it, so the captions stay as they are");
    const list = fitTo(now.map((c) => c.text), spans, { total: L.total }).map((c, i) => ({ ...c, id: now[i].id }));
    if (edit(saidOps(m(), list, L))) toast(`${list.length} caption${list.length === 1 ? "" : "s"}, timed to the voice`);
  }
  const pickCaptions = () => pick(".srt,.vtt,text/vtt,application/x-subrip", captionsFrom);
  // A file's captions in place of the ones there are, picked or dropped. One with none in it changes nothing.
  async function captionsFrom(f) {
    const list = f.size < 4e6 ? readCaptions(decodeText(await f.arrayBuffer())) : [], fits = list.filter((c) => c.from < L.total);
    if (!fits.length) return toast(list.length ? `Every caption in ${f.name} is after the animation's end, so nothing changed` : `There are no captions in ${f.name}. Use an SRT or a VTT file`, { error: true });
    if (edit(captionOps(m(), fits))) toast(`${fits.length} caption${fits.length === 1 ? "" : "s"} in${fits.length < list.length ? `; ${list.length - fits.length} after the end left out` : ""}`);
  }
  if (!ro()) {
    // anywhere on the page, the bar above included: a file let go there isn't opened by the browser in place of the page
    document.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); root.classList.toggle("drop", root.contains(e.target)); } });
    root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("drop"); });
    // a picture dropped on the frame lands where it was let go, the next ones a step down and right of it
    document.addEventListener("drop", async (e) => {
      if (!e.dataTransfer?.files.length) return; e.preventDefault(); root.classList.remove("drop");
      const p = view.contains(e.target) ? toFrame(e.clientX, e.clientY) : null, [W, H] = m().size, on = p && p.x >= 0 && p.y >= 0 && p.x <= W && p.y <= H, step = Math.round(Math.min(W, H) * 0.03);
      let n = 0;
      for (const f of [...e.dataTransfer.files].slice(0, 10)) await (/\.(srt|vtt)$/i.test(f.name) ? captionsFrom(f) : bring(f, { at: on ? { x: p.x + step * n, y: p.y + step * n++ } : null }));
    });
    addEventListener("paste", (e) => {
      if (typingIn(e.target)) return;
      const f = [...(e.clipboardData?.files || [])][0];
      if (f) { e.preventDefault(); bring(f); return; }
      // a thing copied here (in this tab or another), unless other words were copied since
      const own = readClip(), plain = e.clipboardData?.getData("text/plain") || "", sc = S.sceneClip;
      if (sc && !ro() && (!own || own.at < sc.at) && (sc.text == null || !plain || own?.text === plain || sc.text === plain)) { e.preventDefault(); pasteScene(sc); return; }
      if (own && !ro() && (own.text == null || !plain || own.text === plain)) { e.preventDefault(); pasteOwn(own); }
    });
  }

  // ---------- the bar and the keys

  bar.addEventListener("click", (e) => {
    const what = e.target.closest("[data-b]")?.dataset.b;
    ({ play: toggle, start: () => seek(0), loop: () => setLoop(), mute: () => mute(), full: () => full(), in: () => tl.zoom(1.5), out: () => tl.zoom(1 / 1.5), fit: () => tl.zoom("fit"), add: () => openMenu(e.target.closest("[data-b]"), addItems()), words: () => words(S.sel), more: () => { const r = e.target.closest("[data-b]").getBoundingClientRect(); menu(S.sel, r.left, r.top); } })[what]?.();
  });
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || openDialogOrMenu() || (S.text && !S.full)) return;
    if (typingIn(e.target) && e.target !== seekEl) return;
    if (recorder.rolling()) { if (pressed("motion", e).has("play") && !e.target.closest?.("button, a")) { e.preventDefault(); toggle(); } return; }
    const is = pressed("motion", e), go = (fn) => { e.preventDefault(); fn(); }, way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (is.has("play")) { if (e.target.closest?.("button, a")) return; return go(toggle); }
    if (is.has("frameBack")) return go(() => { pause(); seek(S.t - 1 / m().fps); });
    if (is.has("frameOn")) return go(() => { pause(); seek(S.t + 1 / m().fps); });
    if (is.has("step") || is.has("stepMore")) {
      const far = is.has("stepMore"), inPage = e.target === document.body || root.contains(e.target);
      if (!inPage || e.target === seekEl) return;
      if (S.key && way[0] && !ro() && S.sel) return go(() => { const d = { what: "key", id: S.sel.id, camera: S.sel.kind === "scene", props: S.key.props, t: S.key.t }; const by = (way[0] * (far ? 10 : 1)) / m().fps; nudgeKey(d, by); });
      if (S.sel?.kind === "el" && !ro()) return go(() => edit(moveOps(m(), S.sel.id, way[0] * (far ? 10 : 1), way[1] * (far ? 10 : 1), ltOf()), { join: `nudge-${S.sel.id}` }));
      if (way[0]) return go(() => { pause(); seek(S.t + way[0] * (far ? 1 : 1 / m().fps)); });
      return;
    }
    if (is.has("start")) return go(() => seek(0));
    if (is.has("end")) return go(() => seek(L.total));
    if (is.has("prevScene")) return go(() => still(-1));
    if (is.has("nextScene")) return go(() => still(1));
    if (is.has("full")) return go(() => full());
    if (is.has("mute")) return go(() => mute());
    if (is.has("loop")) return go(() => setLoop());
    if (is.has("zoomIn")) return go(() => tl.zoom(1.5));
    if (is.has("zoomOut")) return go(() => tl.zoom(1 / 1.5));
    if (is.has("fit")) return go(() => tl.zoom("fit"));
    if (is.has("print")) return go(() => printScenes());
    if (is.has("cancel")) { if (S.full) return go(() => full(false)); if (S.key) return go(() => select(S.sel)); if (S.sel) return go(() => { const p = S.sel.kind === "el" && thing(S.sel)?.parent; select(p ? { kind: "el", id: p } : null); }); return; }
    if (ro()) return;
    if (is.has("undo")) return go(undo);
    if (is.has("redo")) return go(redo);
    if (is.has("text")) return go(() => add("text"));
    if (is.has("split")) return go(() => (["sound", "caption"].includes(S.sel?.kind) ? act("split") : split(openScene())));
    if (!S.sel) return;
    if (is.has("delete")) return go(() => act(S.key ? "removeKey" : "remove"));
    if (is.has("duplicate")) return go(() => act("duplicate"));
    if (is.has("copy") && S.sel.kind === "el") return go(() => copyThing(S.sel.id));
    if (is.has("copy") && S.sel.kind === "scene") return go(() => copyScene(S.sel.id));
    if (is.has("copy") && ["caption", "sound"].includes(S.sel.kind)) return go(() => copySpan(S.sel.kind, thing(S.sel)));
    if (is.has("front")) return go(() => act("front"));
    if (is.has("back")) return go(() => act("back"));
    // Return: its words open, from the stage, or from its name on the timeline once that is the one picked (a click on
    // the name picks it; Return there picked it again, and the words never opened)
    const named = e.target.closest?.(".mt-el");
    if (is.has("in") && (!e.target.closest?.("button, a") || (named && S.sel.kind === "el" && named.dataset.el === S.sel.id))) return go(() => words(S.sel));
  });
  // "Text “Hello” in the scene “Opening”": what is picked, for the chat and for his agent. ids: with its id after it.
  function saidOf(sel, { ids = false } = {}) {
    const x = sel && thing(sel);
    if (!x) return "";
    const id = ids ? ` (${x.id})` : "", cut = (w) => { const t = String(w || "").replace(/\s+/g, " ").trim(); return t.length > 60 ? `${t.slice(0, 59)}…` : t; };
    if (sel.kind !== "el") return `the ${sel.kind} “${cut(sel.kind === "caption" ? x.text : x.name || x.id)}”${id}`;
    const at = placeOf(m(), findEl(m(), x.id).place).scene;
    return `${x.type === "text" ? `the text “${cut(nameOf(x))}”` : `the ${WORDS[x.type]?.toLowerCase() || "thing"} “${cut(x.name || nameOf(x))}”`}${id}${at ? ` in the scene “${cut(at.name || at.id)}”` : ""}`;
  }
  const askAgent = (sel) => { const w = saidOf(sel); ctx.chat?.()?.open(w ? `About ${w}: ` : ""); };
  // By keyboard (keyboard.js): Tab goes along the things of the scene in the order they come in, with what is over and
  // under them all; one that isn't in the picture yet is gone to in time.
  const WORDS = { text: "Text", shape: "Shape", image: "Picture", video: "Video", svg: "Drawing", group: "Group", code: "Code" };
  function level() {
    const s = placeOf(m(), openScene()), list = [...(s.scene?.elements || []).map((e) => [e, spanOf(e, { scene: s }).from]), ...[...(m().under || []), ...(m().over || [])].map((e) => [e, 1e6])].filter(([e]) => e.type !== "group" && !e.hidden);
    const items = list.map(([e, t], i) => [e.id, t, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([id]) => id);
    return { items, at: S.sel?.kind === "el" ? items.indexOf(S.sel.id) : -1 };
  }
  const selBox = () => { const x = S.sel?.kind === "el" && S.boxes.find((q) => q.id === S.sel.id); if (!x) return null; const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => at(x.m, x.x + i * x.w, x.y + j * x.h)), l = Math.min(...c.map((p) => p.x)), t = Math.min(...c.map((p) => p.y)); return { x: l, y: t, w: Math.max(...c.map((p) => p.x)) - l, h: Math.max(...c.map((p) => p.y)) - t }; };
  KB = initKeyboard({
    kind: "motion", stage: view, level, pick: (id) => { pause(); select({ kind: "el", id }, { at: "in" }); },
    off: () => S.full || !!version || body.classList.contains("vh-viewing"), typing: () => !!S.text, holds: () => !!S.sel,
    into() { if (!S.sel) { const id = level().items[0]; if (id) select({ kind: "el", id }, { at: "in" }); return !!id; } if (ro() || (S.sel.kind === "el" && thing(S.sel).type !== "text")) return false; words(S.sel, { touch: false }); return true; },
    up() { if (!S.sel) return false; const p = S.sel.kind === "el" && thing(S.sel).parent; select(p ? { kind: "el", id: p } : null); return true; },
    menu() { const r = view.getBoundingClientRect(), b0 = selBox(), p = b0 ? toView({ x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 }) : { x: r.width / 2, y: r.height / 2 }; menu(S.sel, r.left + Math.max(8, Math.min(r.width - 8, p.x)), r.top + Math.max(8, Math.min(r.height - 8, p.y))); },
    order(dir) { if (ro() || S.sel?.kind !== "el") return; const f = findEl(m(), S.sel.id); edit([{ op: "el.move", el: S.sel.id, to: Math.max(0, f.at + dir) }]); },
    comment() { if (S.sel?.kind !== "el") return false; commentOn(S.sel); return true; },
    tell() {
      const x = S.sel && thing(S.sel);
      if (!x) return null;
      if (S.sel.kind !== "el") return { key: `${S.sel.kind} ${S.sel.id}`, name: S.sel.kind === "scene" ? `Scene “${x.name || x.id}”` : S.sel.kind === "caption" ? `Caption “${x.text}”` : `Sound “${x.name || x.id}”`, nth: S.sel.kind === "scene" ? `${m().scenes.indexOf(x) + 1} of ${m().scenes.length}` : "", more: S.sel.kind === "scene" ? `${x.length} seconds` : "" };
      const l = level(), f = findEl(m(), x.id), s = placeOf(m(), f.place), sp = spanOf(x, { scene: s }), r1 = (v) => Math.round((s.start + v) * 10) / 10;
      return { key: `el ${x.id}`, box: selBox(), name: x.type === "text" ? `Text “${nameOf(x)}”` : x.name ? `${WORDS[x.type]} “${x.name}”` : nameOf(x), nth: l.at < 0 ? "" : `${l.at + 1} of ${l.items.length}`, more: [`from ${r1(sp.from)} to ${r1(sp.leave)} seconds`, x.hidden && "hidden"].filter(Boolean).join(", ") };
    },
    quiet: () => S.playing || sync.dragging || !!S.text,
  });
  on.render.add(KB.speaker.update);
  function nudgeKey(d, by) {
    const t = Math.max(0, snapFrame(d.t + by, m().fps)), s = d.camera ? m().scenes.find((x) => x.id === d.id).camera : findEl(m(), d.id).el, place = placeOf(m(), d.camera ? d.id : findEl(m(), d.id).place);
    const ops = d.props.map((p) => { const k = s.keys?.[p]?.find((q) => Math.abs(timeOf(q[0], place) - d.t) < 0.5 / m().fps); return k && { op: "key.move", [d.camera ? "scene" : "el"]: d.id, prop: p, t: k[0], to: t }; }).filter(Boolean);
    S.key = { ...S.key, t };
    if (!edit(ops, { join: `key-${d.id}-${d.props.join()}` })) S.key = { ...S.key, t: d.t };
    else seek(place.start + t);
  }

  // ---------- comments: at a place of the frame, at a time of the scene

  const sceneBoard = (id) => { const s = m().scenes.find((x) => x.id === id); return s ? { x: 0, y: 0, w: m().size[0], h: m().size[1], title: s.name || s.id, page: s.id } : null; };
  const marks = () => (threads?.state.loaded ? threads.comments() : []).filter((t) => !t.resolved && t.anchor?.board).map((t) => { const s = L.scenes.find((x) => x.scene.id === t.anchor.board); return s && { id: t.id, t: s.start + Math.min(t.anchor.t ?? 0, s.length), label: `${t.messages[0]?.author?.name || "Comment"}: ${(t.messages[0]?.text || "").slice(0, 60)}` }; }).filter(Boolean);
  threads?.subscribe?.(() => tl.render());
  function commentOn(sel) { const x = S.boxes.find((q) => q.id === sel.id); if (!x) return; const p = at(x.m, x.x + x.w / 2, x.y + x.h / 2); ctx.comments?.()?.commentAt?.(p); }
  const host = {
    stage: view, get readOnly() { return A.readOnly; }, kind: "motion",
    toWorld: (x, y) => toFrame(x, y), toScreen: (x, y) => toView({ x, y }), z: () => S.z,
    pageId: () => openScene(), pages: () => m().scenes.map((s) => ({ id: s.id, name: s.name || s.id })),
    go: (id) => { const s = L.scenes.find((x) => x.scene.id === id); if (s) { pause(); seek(s.start + Math.min(s.into, s.length / 2)); } },
    centerOn() {}, board: sceneBoard, note: () => null, item: () => null,
    hit: (p) => { const x = hit(p), e = x && findEl(m(), x.id)?.el; return { board: openScene(), ...(e ? { element: nameOf(e) } : {}) }; },
    areas: () => [{ board: openScene(), box: { x: 0, y: 0, w: m().size[0], h: m().size[1] } }],
    async describeArea(_, r) { return S.boxes.filter((x) => x.o > 0.03 && x.type !== "group").filter((x) => { const c = at(x.m, x.x + x.w / 2, x.y + x.h / 2); return c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h; }).slice(0, 12).map((x) => nameOf(findEl(m(), x.id)?.el || { type: x.type })); },
    // When a comment is made, and back to that moment when it is opened.
    time: (id) => { const s = L.scenes.find((x) => x.scene.id === id); return s ? Math.max(0, Math.round((Math.min(S.t, s.start + s.length) - s.start) * 1000) / 1000) : null; },
    toThread: (t) => { const s = L.scenes.find((x) => x.scene.id === t.anchor?.board); if (s) { pause(); seek(s.start + Math.min(t.anchor.t ?? 0, s.length - 1 / m().fps)); } },
    // A finger's tap (comments.js leaves a moving finger to the page; here nothing moves under it).
    panTap(e, onTap) {
      const up = (x) => { if (x.pointerId !== e.pointerId) return; for (const k of ["pointerup", "pointercancel"]) document.removeEventListener(k, up, true); if (x.type === "pointerup" && Math.hypot(x.clientX - e.clientX, x.clientY - e.clientY) < 10) onTap(); };
      for (const k of ["pointerup", "pointercancel"]) document.addEventListener(k, up, true);
    },
    onView: (fn) => on.view.add(fn), onRender: (fn) => on.render.add(fn),
    focusOpen: () => S.full, leaveFocus: () => full(false), clearSelection: () => { S.text?.done(true); pause(); select(null); },
  };

  // For an agent's export the server opens the bare page and asks it for the file a person would get (lib/page-file.mjs).
  if (ctx.bare) {
    let film = null;
    window.openRenderSlice = (a, b) => new Promise((done) => { const f = new FileReader(); f.onload = () => done(String(f.result).split(",")[1] || ""); f.readAsDataURL(film.slice(a, b)); });
    window.openRenderFile = async (as, src = null) => {
      try {
        if (as === "speech") {
          const bad = await sound.load({ ...m(), sounds: [{ id: "voice", src, at: 0 }] }), w = sound.samples(src);
          return w ? { text: JSON.stringify({ spans: talk(w.data, w.rate), seconds: w.data.length / w.rate }) } : { error: bad[src] || "its sound can't be read" };
        }
        const x = m(), [W, H] = x.size, w = as === "gif" ? Math.min(W, 480) : W, h = 2 * Math.round((w * H) / W / 2), o = { m: x, from: 0, to: L.total, w, h, picture, sound };
        // Not before the page has loaded and drawn it once, with its fonts: that would load it again over this.
        for (const end = Date.now() + 20000; !S.drawn && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
        if (!S.drawn) return { error: "the page didn't draw it in 20 seconds" };
        await S.fontsIn;
        hold(true);
        if (as === "zip") post({ type: "load", motion: clearOf(x), vars: sync.info.vars || {}, fonts: S.fonts, k: scale(), out: true });
        const r = await (as === "gif" ? makeGif({ ...o, fps: 12.5 }) : as === "zip" ? makeFrames({ ...o, name: safeName(A.title) }) : makeMp4({ ...o, mov: as === "mov" }));
        film = r.blob;
        return { size: film.size, left: as === "zip" ? r.notes.slice(1) : r.notes, ...(as === "zip" ? { fps: x.fps } : {}) };
      } catch (e) { return { error: String(e?.message || e).slice(0, 300) }; }
    };
  }

  // ---------- what went wrong in it

  function showProblem() {
    const list = Object.entries(S.problems || {}).map(([id, message]) => ({ id, message: String(message).slice(0, 400), where: findEl(m(), id) ? nameOf(findEl(m(), id).el) : id })), key = JSON.stringify(list);
    if (!list.length || version || S.full || key === S.closed) { problem.hidden = true; return; }
    problem.hidden = false;
    problem.innerHTML = errorBox({ title: "Part of this animation stopped with an error", errors: list, say: !A.readOnly && !!ctx.chat });
    problem.onclick = (e) => {
      const what = e.target.closest("[data-p]")?.dataset.p;
      if (what === "x") { S.closed = key; problem.hidden = true; }
      if (what === "fix") ctx.chat?.()?.open(fixText({ noun: "animation", errors: list }));
      if (what === "copy") copyErrors(list);
    };
  }
  if (sync.info.broken) { note.hidden = false; note.innerHTML = `<span>Its file isn't valid JSON, so nothing of it shows. An earlier version can be brought back.</span><button type="button" class="btn small">Version history</button>`; $("button", note).addEventListener("click", () => ctx.versions?.()?.open()); }

  // ---------- what goes out, and the title's menu

  const shownScene = () => { const s = L.scenes.find((x) => x.scene.id === openScene()); return s ? { id: s.scene.id, name: s.scene.name || s.scene.id, start: s.start, length: s.length } : null; };
  async function take(format) {
    try {
      await sync.settled();
      const r = await fetch(`${base}/export?format=${format}${version ? `&version=${enc(version)}` : ""}`);
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `${r.status}`);
      let left = [];
      try { left = JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out") || "[]")); } catch {}
      saveBlob(await r.blob(), `${safeName(A.title)}.${format}`);
      toast(left.length ? `Saved, without this: ${left[0]}${left.length > 1 ? ` (and ${left.length - 1} more)` : ""}` : `${safeName(A.title)}.${format}`, { ms: left.length ? 8000 : 2600 });
    } catch (e) { toast(`That didn't work: ${e.message}`, { error: true }); }
  }
  const video = (kind) => { pause(); const was = m(); hold(true); openExport({ kind, m: was, name: A.title, scene: shownScene(), picture, sound, show: async (x) => { await stand(); post({ type: "load", motion: x, vars: sync.info.vars || {}, fonts: S.fonts, k: scale(), out: true }); } }).addEventListener("close", () => { hold(false); picture(shownT(), { w: 16, h: 16 }).catch(() => {}).finally(() => paper.querySelector(".mo-still")?.remove()); }); };
  // The picture as it stands, over the frame while an export draws in it (one without its ground, one scene by itself).
  async function stand() {
    if (paper.querySelector(".mo-still")) return;
    const k = devicePixelRatio || 1, w = Math.round(paper.clientWidth * k), h = Math.round(paper.clientHeight * k), c = Object.assign(document.createElement("canvas"), { className: "mo-still", width: w, height: h });
    try { c.getContext("2d").drawImage(await picture(shownT(), { w, h }), 0, 0, w, h); paper.append(c); } catch {}
  }
  // ⌘P, or Export > Print the scenes: a page with a picture of each scene once its things have come in (the frame at
  // the start is often still empty: Chrome printed a black box), its name and when it plays; the print takes only that.
  let printing = false;
  async function printScenes() {
    if (printing || !L.scenes.length) return;
    printing = true; pause();
    const busy = toast("Getting the scenes ready to print…", { ms: 60000 }), sheet = document.createElement("div");
    sheet.className = "mo-print";
    try {
      const [W, H] = m().size, w = Math.min(1200, W), h = Math.round((w * H) / W);
      sheet.innerHTML = `<h1>${esc(A.title || "Animation")}</h1>`;
      for (const s of L.scenes) {
        const t = s.start + Math.max(0, Math.min(s.length * 0.7, s.length - 0.3)), bmp = await picture(t, { w, h }), c = document.createElement("canvas");
        c.width = w; c.height = h; c.getContext("2d").drawImage(bmp, 0, 0, w, h); bmp.close?.();
        const name = s.scene.name || `Scene ${s.i + 1}`, fig = document.createElement("figure");
        fig.innerHTML = `<img alt="${esc(name)}" src="${c.toDataURL("image/png")}"><figcaption>${esc(name)} · ${clock(s.start)} to ${clock(s.start + s.length)}</figcaption>`;
        sheet.append(fig);
      }
      document.body.append(sheet);
      document.body.classList.add("mo-printing");
      await Promise.race([Promise.all([...sheet.querySelectorAll("img")].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r; }))), new Promise((r) => setTimeout(r, 3000))]);
      busy.remove();
      addEventListener("afterprint", () => { sheet.remove(); document.body.classList.remove("mo-printing"); }, { once: true });
      window.print();
    } catch (e) { busy.remove(); sheet.remove(); document.body.classList.remove("mo-printing"); toast(`That didn't work: ${e.message}`, { error: true }); } finally { printing = false; }
  }
  const exportItems = () => [
    { label: "Video (MP4)", icon: "video", onSelect: () => video("mp4") }, { label: "Video (MOV)", icon: "video", onSelect: () => video("mov") }, { label: "GIF", icon: "image", onSelect: () => video("gif") },
    { label: "Clear background (PNG frames)", icon: "layers", desc: "For DaVinci Resolve, Premiere, After Effects", onSelect: () => video("frames") },
    { label: "This frame (PNG)", icon: "image", onSelect: async () => { pause(); try { saveBlob(await makePng({ m: m(), t: shownT(), picture }), `${safeName(A.title)} ${clock(S.t, { part: true }).replace(/[:.]/g, "-")}.png`); } catch (e) { toast(`That didn't work: ${e.message}`, { error: true }); } } },
    { label: "Web page that plays by itself (HTML)", icon: "globe", onSelect: () => take("html") },
    ...(m().captions.length ? [{ label: "Captions (SRT)", icon: "caption", onSelect: () => take("srt") }, { label: "Captions (VTT)", icon: "caption", onSelect: () => take("vtt") }] : []),
    { label: "Its file (JSON)", icon: "code", onSelect: () => take("json") }, "-",
    { label: "Print the scenes", icon: "image", hint: K("⌘P"), onSelect: () => printScenes() },
  ];
  function moreMenu(anchor, H) {
    const when = relTime(A.updatedAt);
    openMenu(anchor, [{ head: `Animation · Edited ${when === "now" ? "just now" : when}` },
      { label: "Version history", icon: "history", onSelect: () => ctx.versions?.()?.open() },
      ...(H.agentChanges ? [{ label: "What agents changed", icon: "sparkle", onSelect: () => H.agentChanges() }] : []), "-",
      { label: "Export", icon: "download", items: exportItems() }, handoffItem(A), "-",
      ...(ro() ? [] : [{ label: "Edit", icon: "undo", items: [{ label: "Undo", hint: K("⌘Z"), disabled: !sync.canUndo, onSelect: undo }, { label: "Redo", hint: K("⇧⌘Z"), disabled: !sync.canRedo, onSelect: redo }, { label: "Find", hint: K("⌘F"), onSelect: () => H.find() }] }]),
      { label: "Full screen", icon: "fullscreen", hint: "F", onSelect: () => full(true) }, "-",
      { label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: () => H.togglePin() },
      ...(A.readOnly ? [] : [{ label: "Rename", icon: "edit", onSelect: () => $("#title-btn")?.click() }]), ...(A.iconItem?.() || []),
      { label: "Duplicate", icon: "copy", onSelect: () => H.duplicate() },
      ...(H.systemItems || []),
      { label: "Details", icon: "layers", items: detailsItems(A, {
        pins: { hidden: () => body.classList.contains("hide-pins"), set: (v) => body.classList.toggle("hide-pins", v) },
        extra: [{ label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${enc(A.id)}`).then(() => toast("Link copied")) }, { label: "Open chat", icon: "chat", onSelect: () => ctx.chat?.()?.open("") }, ...(small() ? [] : [{ label: "Keyboard shortcuts", hint: K("⌘/"), onSelect: () => openShortcuts("motion", { readOnly: ro() }) }])],
      }) },
      ...(A.readOnly ? [] : ["-", { label: "Delete", icon: "trash", danger: true, onSelect: () => H.remove() }]),
    ].filter(Boolean));
  }

  // ---------- find: words in the texts, the captions and the names of scenes

  async function findIn(q) {
    const low = q.toLowerCase(), out = [], go = (sel) => () => { pause(); select(sel, { at: "in" }); };
    for (const s of L.scenes) {
      if ((s.scene.name || "").toLowerCase().includes(low)) out.push({ label: s.scene.name, pageName: "Scene", go: go({ kind: "scene", id: s.scene.id }) });
      for (const e of s.scene.elements) if ([e.type === "text" ? saysOf(e) : "", e.name].some((t) => t?.toLowerCase().includes(low))) out.push({ label: e.type === "text" ? saysOf(e) : e.name, pageName: s.scene.name || s.scene.id, go: go({ kind: "el", id: e.id }) });
    }
    for (const p of LAYERS) for (const e of m()[p] || []) if ([e.type === "text" ? saysOf(e) : "", e.name].some((t) => t?.toLowerCase().includes(low))) out.push({ label: e.type === "text" ? saysOf(e) : e.name, pageName: p === "over" ? "Over every scene" : "Under every scene", go: go({ kind: "el", id: e.id }) });
    for (const c of m().captions) if (c.text.toLowerCase().includes(low)) out.push({ label: c.text, pageName: "Caption", go: go({ kind: "caption", id: c.id }) });
    return out;
  }

  // ---------- live

  let soon = null;
  function onChange(path, evt = {}) {
    if (version || evt.client === CLIENT) return;
    if (/^assets\//.test(path || "")) { files.delete(path); if (JSON.stringify(m()).includes(path)) { sound.forget(path); send(path); hear(); } return; }
    if (!/^project\/motion\.json$/.test(path || "")) return;
    clearTimeout(soon);
    soon = setTimeout(() => sync.pull().catch(() => {}), 40);
  }

  // ---------- start

  function fromHash() {
    const h = /^#scene-(.+)$/.exec(location.hash), t = /^#t=([\d.]+)$/.exec(location.hash), s = h && L.scenes.find((x) => enc(x.scene.id) === h[1] || x.scene.id === h[1]);
    if (s) seek(s.start + Math.min(s.into, s.length / 2)); else if (t) seek(Number(t[1]));
    return !!(s || t);
  }
  addEventListener("hashchange", fromHash);
  total = m().size.join();
  S.heard = JSON.stringify([m().sounds, L.scenes.map((s) => s.start), soundsOf(m()).filter((s) => s.video)]);
  size();
  if (!fromHash()) showTime();
  S.open = now()?.scene.id ?? null;
  tl.draw(); props.render(); buttons(); showTime();
  hear().catch(() => {});
  // Edits of an earlier visit that still can't be sent.
  saying(); if (sync.state.state === "waiting") notice?.(sync.state, {});

  return {
    selectedWords: () => { const w = !ro() && S.sel && saidOf(S.sel, { ids: true }); return w ? [w] : []; },
    onChange, refresh: () => sync.pull(), moreMenu, exportItems, commentHost: () => host, findIn,
    closePanels() {}, refocus: () => view.focus({ preventScroll: true }), systemChanged: () => sync.pull(),
    flush: () => sync.settled(), unsaved: () => sync.queue.size > 0, settled: () => sync.settled(),
    history: { get canUndo() { return sync.canUndo; }, get canRedo() { return sync.canRedo; }, undo, redo },
    at: () => { const s = openScene(); return s ? `#scene-${enc(s)}` : ""; },
    show(p) { const id = p.el || p.scene || p.id; const sel = findEl(m(), id) ? { kind: "el", id } : m().scenes.some((s) => s.id === id) ? { kind: "scene", id } : m().captions.some((c) => c.id === id) ? { kind: "caption", id } : m().sounds.some((c) => c.id === id) ? { kind: "sound", id } : null; if (sel) { pause(); select(sel, { at: "in" }); } return !!sel; },
    el: { view, root }, _state: S, _sync: sync,
  };
}
