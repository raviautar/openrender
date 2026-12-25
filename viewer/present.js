// OpenRender presenting: the slides on black, as large as they fit, with a pill (‹ n / N ›, notes, full screen,
// ×) that fades when the pointer rests. Arrows, Space, Page Up and Down, Home and End, a number then Enter (or 1-9)
// and Esc; a finger taps a side of the slide or swipes. Skipped slides and empty placeholders are left out. Transitions: Fade, Push, and Magic move (the
// elements two slides share, matched by id or the same words, move and resize; the rest fade in).
//
// New window: the presenter view (viewer/presenter.html: this slide, the next one, the notes and the time) opens
// in a window of its own and drives this one, over a BroadcastChannel named for the deck.

import { icon, esc } from "./ui.js";
import { pairUp, walker, onSwipe, linkGoal, canFullScreen, canPresenterView } from "./present-parts.js";
import { rehearsal, plan, fmt, overBy, keep, lastRuns, savedLength, overruns } from "./rehearse.js";

export { pairUp, walker, onSwipe, linkGoal, canFullScreen, canPresenterView };

const enc = encodeURIComponent;
const MS = 520;
// Keys of a word being composed (Japanese, Chinese, Korean) are the keyboard's: its Enter ends the word and nothing else.
export const composing = (e) => !!e.isComposing || e.keyCode === 229;

// A slide's frame, loaded ?present (placeholders hidden), and a promise that it is drawn.
function slideFrame(id, file, w, h, after = null) {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts");
  // a film on the slide plays from the show's own clicks, with its sound
  f.setAttribute("allow", "autoplay; fullscreen");
  f.setAttribute("scrolling", "no");
  f.setAttribute("tabindex", "-1");
  f.width = w;
  f.height = h;
  f.title = "Slide";
  const load = () => { f.src = `/a/${enc(id)}/files/project/${enc(file)}?present=1`; setTimeout(() => { removeEventListener("message", on); done(false); }, 5000); };
  let done;
  f.ready = new Promise((r) => { done = r; });
  // loaded and still not drawn a moment later: maybe the browser's own page for a connection gone (show() asks)
  f.stuck = new Promise((r) => f.addEventListener("load", () => setTimeout(() => { if (!f.ok) r(); }, 1200)));
  const on = (ev) => {
    if (ev.source !== f.contentWindow || ev.data?.source !== "oa-board" || ev.data.type !== "ready") return;
    removeEventListener("message", on);
    f.ok = true;
    done(true);
  };
  addEventListener("message", on);
  if (after) after.then(load); else load();
  return f;
}

// Lines drawn on a slide (the pen, in the room and in the presenter window): [[x, y], ...] each, in the slide's pixels.
function drawLines(ink, w, h, lines) {
  if (!ink) return;
  ink.clearRect(0, 0, w, h);
  ink.lineCap = ink.lineJoin = "round";
  ink.strokeStyle = "#e5262d";
  ink.lineWidth = Math.max(4, Math.round(w / 300));
  for (const l of lines || []) {
    if (!Array.isArray(l) || !l.length) continue;
    ink.beginPath();
    l.forEach(([x, y], i) => (i ? ink.lineTo(x, y) : ink.moveTo(x, y)));
    if (l.length === 1) ink.lineTo(l[0][0] + 0.5, l[0][1]);
    ink.stroke();
  }
}
// The pen on a canvas over a slide: lines as the pointer goes, said (said(lines)) as they grow, at most every 40 ms.
function pen(canvas, w, h, { on, lines, said }) {
  let line = null, t = 0, wait = null;
  const at = (e) => { const b = canvas.getBoundingClientRect(), z = b.width / w || 1; return [Math.round((e.clientX - b.left) / z), Math.round((e.clientY - b.top) / z)]; };
  const say = () => { clearTimeout(wait); const n = Date.now(); if (n - t >= 40) { t = n; said(); } else wait = setTimeout(() => { t = Date.now(); said(); }, 40 - (n - t)); };
  canvas.addEventListener("pointerdown", (e) => {
    if (!on()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    line = [at(e)];
    lines(true).push(line);
    say();
  });
  canvas.addEventListener("pointermove", (e) => { if (line) { line.push(at(e)); say(); } });
  for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, () => { if (line) { line = null; clearTimeout(wait); said(); } });
  return { stop() { line = null; } };
}

// Ask a frame's shim, and wait for its answer.
let reqN = 0;
function ask(frame, type, data = {}, ms = 1500) {
  return new Promise((resolve) => {
    const req = "p" + ++reqN;
    const t = setTimeout(() => { removeEventListener("message", h); resolve(null); }, ms);
    const h = (ev) => {
      if (ev.data?.source !== "oa-board" || ev.data.type !== "reply" || ev.data.req !== req) return;
      clearTimeout(t); removeEventListener("message", h); resolve(ev.data.data);
    };
    addEventListener("message", h);
    try { frame.contentWindow.postMessage({ source: "oa-host", type, req, ...data }, "*"); } catch { clearTimeout(t); resolve(null); }
  });
}

// The slides shown when presenting: not the skipped ones.
const shownOf = (deck) => deck.slides.filter((s) => !s.skip);

// The audience view. mode: "full" (full screen), "window" (this window), "presenter" (this window, driven by a
// presenter window opened for it). saved: a promise that the words just typed on a slide are written; the slides load
// after it, or after 2 s.
// While the room's window presents, this tab keeps that (sessionStorage): a reload of it, by mistake or a hiccup, goes back
// to the slides (presentingAfterReload), not to the editor and its notes in front of the room. rejoin: such a return, in
// "presenter" mode: no new presenter window, the one that is there is told and drives this one again.
export const PRESENTING = (id) => `oa-presenting-${id}`;
export function presentingAfterReload(id) {
  try { const v = JSON.parse(sessionStorage.getItem(PRESENTING(id)) || "null"); return v && typeof v.slide === "string" ? v : null; } catch { return null; }
}
export function openPlayer({ id, deck, w, h, start, mode = "full", notes = false, saved = null, onExit = () => {}, rejoin = false, talk = null, rehearse = false }) {
  const after = saved && Promise.race([saved.catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
  const list = shownOf(deck).length ? shownOf(deck) : deck.slides;
  let at = Math.max(0, list.findIndex((s) => s.id === start));
  if (start && at === 0 && list[0]?.id !== start) {
    // Presenting from a skipped slide: the next one shown.
    const i = deck.slides.findIndex((s) => s.id === start);
    at = Math.max(0, list.findIndex((s) => deck.slides.indexOf(s) > i));
  }
  const root = document.createElement("div");
  root.className = "player" + (notes ? " with-notes" : "");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Presenting");
  root.tabIndex = -1;
  root.innerHTML = `<div class="pl-stage"><div class="pl-box"><canvas class="pl-ink" width="${w}" height="${h}"></canvas></div></div><div class="pl-blank" hidden></div><div class="pl-notes" hidden></div>
    <div class="pl-pill" role="toolbar" aria-label="Presenting">
      <button type="button" class="pl-btn" data-a="prev" aria-label="Previous slide">${icon("left", 18)}</button>
      <span class="pl-count"></span>
      <button type="button" class="pl-btn" data-a="next" aria-label="Next slide">${icon("right", 18)}</button>
      <span class="pl-sep"></span>
      <button type="button" class="pl-btn" data-a="notes" aria-label="Speaker notes" aria-pressed="${notes}">${icon("notes", 17)}</button>
      <button type="button" class="pl-btn" data-a="draw" aria-label="Draw on the slide (D)" aria-pressed="false">${icon("draw", 17)}</button>
      ${canFullScreen() ? `<button type="button" class="pl-btn" data-a="full" aria-label="Full screen">${icon("fullscreen", 17)}</button>` : ""}
      <button type="button" class="pl-btn" data-a="exit" aria-label="Stop presenting">${icon("x", 17)}</button>
    </div>`;
  document.body.append(root);
  document.body.classList.add("presenting");
  const stageEl = root.querySelector(".pl-stage"), boxEl = root.querySelector(".pl-box"), notesEl = root.querySelector(".pl-notes");
  boxEl.style.width = w + "px";
  boxEl.style.height = h + "px";
  const frames = new Map();       // slide id -> iframe
  let shown = null, typed = "", typedT = null, closed = false;
  let heard = 0;                  // the number of the presenter window's last word
  const chan = "BroadcastChannel" in window ? new BroadcastChannel(`oa-present-${id}`) : null;

  function frameOf(s) {
    let f = frames.get(s.id);
    if (!f) { f = slideFrame(id, s.file, w, h, after); f.className = "pl-frame"; boxEl.append(f); frames.set(s.id, f); }
    return f;
  }
  // Keep this slide and its neighbours loaded, and the slides around them that are there already, up to KEEP; the
  // next ones load one by one meanwhile. So when the connection goes in the middle of a talk, it goes on: a deck of
  // up to KEEP slides is all there, a longer one for the slides near where it is.
  const KEEP = 12;
  const near = (sid) => Math.abs(list.findIndex((s) => s.id === sid) - at);
  function keep() {
    const want = new Set([at - 1, at, at + 1].map((i) => list[i]?.id).filter(Boolean));
    const far = [...frames].filter(([sid, f]) => !want.has(sid) && f !== shown && !f.ok && f !== loading).map(([sid]) => sid);
    const spare = [...frames.keys()].filter((sid) => !want.has(sid) && frames.get(sid) !== shown && !far.includes(sid)).sort((a, b) => near(b) - near(a));
    for (const sid of [...far, ...spare.slice(0, Math.max(0, frames.size - far.length - KEEP))]) { frames.get(sid).remove(); frames.delete(sid); }
    for (const sid of want) frameOf(list.find((s) => s.id === sid));
  }
  let loading = null;
  function ahead() {
    if (closed || loading || frames.size >= KEEP) return;
    const s = [...list.slice(at + 2, at + KEEP), ...list.slice(Math.max(0, at - KEEP / 2), Math.max(0, at - 1)).reverse()].find((x) => !frames.has(x.id));
    if (!s) return;
    loading = frameOf(s);
    loading.ready.then((ok) => { const f = loading; loading = null; if (!ok && frames.get(s.id) === f) { f.remove(); frames.delete(s.id); return; } setTimeout(ahead, 50); });
  }
  // A slide's file was written during the show: the frames loaded beforehand have it as it was, so they load again
  // (not the one on the room's screen, which goes when it is left).
  const old = new Set();
  function changed(file) {
    if (closed) return;
    for (const [sid, f] of frames) if (!file || list.find((s) => s.id === sid)?.file === file) old.add(f);
    fresh();
    if (shown) { keep(); ahead(); }
  }
  function fresh() {
    for (const [sid, f] of frames) if (old.has(f) && f !== shown) { old.delete(f); f.remove(); frames.delete(sid); }
  }
  // Can this slide's file be had now? (A frame that never says it is drawn: a slow slide, or the connection gone.)
  const reachable = (s) => Promise.race([fetch(`/a/${enc(id)}/files/project/${enc(s.file)}?present=1`, { method: "HEAD", cache: "no-store" }).then((r) => r.ok, () => false), new Promise((r) => setTimeout(() => r(false), 3000))]);
  let cantSay = null;
  function cant(s) {
    cantSay?.remove();
    cantSay = document.createElement("div");
    cantSay.className = "pl-say";
    cantSay.setAttribute("role", "status");
    cantSay.textContent = `Slide ${list.indexOf(s) + 1} can't load: the connection is gone. The show stays here, and goes on once it is back.`;
    chan?.postMessage({ type: "cant", text: cantSay.textContent });
    root.append(cantSay);
    const it = cantSay;
    setTimeout(() => it.remove(), 6000);
  }

  function size() {
    const W = stageEl.clientWidth, H = stageEl.clientHeight;
    const z = Math.min(W / w, H / h);
    boxEl.style.transform = `translate(${(W - w * z) / 2}px, ${(H - h * z) / 2}px) scale(${z})`;
  }
  const ro = new ResizeObserver(size);
  ro.observe(stageEl);

  async function show(i, dir) {
    const s = list[i];
    const f = frameOf(s);
    const was = shown, from = at;
    at = i;
    keep();
    // A slide that can't load (the connection gone): not the browser's error page on the room's screen, the slide
    // that was there stays, and says why.
    const first = await Promise.race([f.ready, f.stuck.then(() => "stuck")]);
    if (first !== true && was && !closed && !(await reachable(s))) {
      if (frames.get(s.id) === f) { f.remove(); frames.delete(s.id); }
      at = from;
      cant(s);
      render();
      return false;
    }
    if (first === "stuck") await f.ready;
    if (closed) return;
    let t = was && was !== f ? (dir > 0 ? s.transition : list[i + 1]?.transition) : null;
    // Less motion asked for: a slide that would push in or move its parts fades in.
    if ((t === "push" || t === "magic") && matchMedia("(prefers-reduced-motion: reduce)").matches) t = "fade";
    // Magic move: the elements both slides show, paired, and the slide coming in told to move them from where
    // they were, before it shows (so nothing is seen in its new place first).
    if (t === "magic") {
      const [from, to] = await Promise.all([ask(was, "magic"), ask(f, "magic")]);
      await ask(f, "flip", { items: pairUp(from, to), ms: MS + 180 });   // answered once the moves have started
      if (closed) return;
    }
    for (const x of boxEl.querySelectorAll(".pl-frame")) if (x !== f && x !== was) x.classList.remove("on");
    f.classList.add("on");
    f.style.zIndex = "2";
    if (was && was !== f) was.style.zIndex = "1";
    if (t === "fade") {
      await f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS, easing: "ease" }).finished.catch(() => {});
    } else if (t === "push") {
      const d = dir > 0 ? 1 : -1;
      const a = f.animate([{ transform: `translateX(${d * 100}%)` }, { transform: "none" }], { duration: MS, easing: "cubic-bezier(.4,0,.2,1)" });
      was.animate([{ transform: "none" }, { transform: `translateX(${-d * 100}%)` }], { duration: MS, easing: "cubic-bezier(.4,0,.2,1)" });
      await a.finished.catch(() => {});
    } else if (t === "magic") {
      // What only the slide going out had fades away under the slide coming in.
      f.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 120 });
      await new Promise((r) => setTimeout(r, MS + 200));
    }
    if (shown && shown !== f) { shown.classList.remove("on"); ask(shown, "shown", { on: false }).catch(() => {}); }
    shown = f;
    fresh();
    paintInk();
    links = [];
    films = [];
    ask(f, "links").then((l) => { if (shown === f && Array.isArray(l)) links = l.slice(0, 300); });
    ask(f, "films").then((l) => { if (shown === f && Array.isArray(l)) films = l.slice(0, 20); }).catch(() => {});
    ask(f, "shown", { on: true }).catch(() => {});
    keep();
    render();
    ahead();
  }

  // The link under the pointer, if any: the slide's own frame takes no clicks.
  let links = [], films = [];
  // A film under the pointer: a click plays or pauses it, and doesn't go on
  function filmAt(e) {
    const b = boxEl.getBoundingClientRect(), z = b.width / w || 1, x = (e.clientX - b.left) / z, y = (e.clientY - b.top) / z;
    return films.findLast?.((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
  }
  function linkAt(e) {
    const b = boxEl.getBoundingClientRect(), z = b.width / w || 1, x = (e.clientX - b.left) / z, y = (e.clientY - b.top) / z;
    const l = links.findLast?.((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    return l ? linkGoal(l.href, list) : null;
  }
  function follow(to) {
    if (to.open) window.open(to.open, "_blank", "noopener,noreferrer"); else goTo(to.slide);
  }

  function render() {
    root.querySelector(".pl-count").textContent = `${at + 1} / ${list.length}`;
    root.querySelector('[data-a="prev"]').disabled = at === 0;
    root.querySelector('[data-a="next"]').disabled = at >= list.length - 1;
    const n = list[at]?.notes || "";
    notesEl.textContent = n || "No notes for this slide.";
    notesEl.classList.toggle("empty", !n);
    notesEl.hidden = !root.classList.contains("with-notes");
    size();
    // Where the show is, for the presenter window: not while it is still on its way somewhere else.
    if (walk.settled) { chan?.postMessage({ type: "at", slide: list[at]?.id, n: heard }); sayAt(); }
    try { sessionStorage.setItem(PRESENTING(id), JSON.stringify({ mode, slide: list[at]?.id, notes: root.classList.contains("with-notes") })); } catch {}
  }

  const walk = walker({ count: list.length, at, show });
  const step = (d) => walk.step(d), goTo = (i) => walk.to(i);

  function showNotes(on) {
    root.classList.toggle("with-notes", on);
    root.querySelector('[data-a="notes"]').setAttribute("aria-pressed", String(on));
    render();
  }

  // The pill fades while the pointer rests.
  let fade = null;
  const wake = () => { root.classList.remove("idle"); clearTimeout(fade); fade = setTimeout(() => root.classList.add("idle"), matchMedia("(hover: none)").matches ? 4000 : 2200); };
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    wake();
    const to = e.target.closest(".pl-stage") && linkAt(e);
    stageEl.style.cursor = to ? "pointer" : "";
    stageEl.title = to?.open || "";
  });
  wake();

  let swiped = -Infinity;
  onSwipe(stageEl, (d, e) => { if (drawing) return; swiped = e.timeStamp; step(d); });
  root.addEventListener("click", (e) => {
    if (e.timeStamp - swiped < 400) return;      // the click some browsers send after a swipe
    if (drawing && e.target === inkEl) return;   // a line drawn, not a way on
    // A finger has no hover: a tap brings the pill (and its Stop) back. On the click, not the touch: iPhone Safari drops
    // a tap's click when the touch itself changes what shows.
    const asleep = root.classList.contains("idle");
    wake();
    const b = e.target.closest("[data-a]");
    // A click on the slide goes on. A finger: the right third goes on, the left third back, the middle only brings
    // the controls.
    if (!b) {
      if (!e.target.closest(".pl-stage")) return;
      // Where the faded pill is, the first tap brings it back: it was meant for a button.
      const p = root.querySelector(".pl-pill").getBoundingClientRect();
      if (asleep && e.clientX >= p.left - 6 && e.clientX <= p.right + 6 && e.clientY >= p.top - 6 && e.clientY <= p.bottom + 6) return;
      const film = filmAt(e);
      if (film && shown) { ask(shown, "film", { i: film.i, act: "toggle" }).catch(() => {}); return; }
      const to = linkAt(e);
      if (to) return follow(to);
      if (e.pointerType ? e.pointerType !== "touch" : !matchMedia("(hover: none)").matches) { step(1); return; }
      const third = e.clientX < innerWidth / 3 ? -1 : e.clientX > (innerWidth * 2) / 3 ? 1 : 0;
      if (third) step(third);
      return;
    }
    const a = b.dataset.a;
    if (a === "prev") step(-1);
    else if (a === "next") step(1);
    else if (a === "notes") showNotes(!root.classList.contains("with-notes"));
    else if (a === "full") toggleFull();
    else if (a === "draw") setDrawing(!drawing);
    else if (a === "exit") close();
  });

  // Drawing on the slide, as with PowerPoint's pen: D or the pen button, E wipes this slide's lines, Esc stops drawing.
  // The lines are in the slide's own pixels, over it, and stay with their slide until the show ends.
  const inkEl = root.querySelector(".pl-ink"), ink = inkEl.getContext?.("2d") || null;
  const inks = new Map();         // slide id -> lines [[x, y], ...]
  let drawing = false;
  function setDrawing(on) {
    drawing = !!on;
    root.classList.toggle("drawing", drawing);
    root.querySelector('[data-a="draw"]').setAttribute("aria-pressed", String(drawing));
  }
  const paintInk = () => drawLines(ink, w, h, inks.get(list[at]?.id));
  // the presenter window sees the lines drawn here, and draws its own here (viewer/presenter.html)
  const sayInk = (sid = list[at]?.id) => chan?.postMessage({ type: "ink", slide: sid, lines: inks.get(sid) || [] });
  const inkPen = pen(inkEl, w, h, { on: () => drawing, lines: (make) => { const sid = list[at]?.id; if (make && !inks.has(sid)) inks.set(sid, []); return inks.get(sid) || []; }, said: () => { paintInk(); sayInk(); } });

  // A black or a white screen (B or ., W or ,, as in PowerPoint and Keynote, and from the presenter window): the room
  // sees nothing of the slide; the same key, or any way on, brings it back where it was.
  const blankEl = root.querySelector(".pl-blank");
  let blank = null;
  function setBlank(v) {
    blank = v || null;
    blankEl.hidden = !blank;
    blankEl.className = `pl-blank${blank ? ` is-${blank}` : ""}`;
    chan?.postMessage({ type: "blank", v: blank });
  }
  function onKey(e) {
    if (closed || composing(e)) return;
    const k = e.key;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const shade = { b: "black", B: "black", ".": "black", w: "white", W: "white", ",": "white" }[k];
    if (shade) { e.preventDefault(); setBlank(blank === shade ? null : shade); return; }
    if ((k === "d" || k === "D") && !blank) { e.preventDefault(); setDrawing(!drawing); return; }
    if ((k === "e" || k === "E") && !blank) { e.preventDefault(); inks.delete(list[at]?.id); inkPen.stop(); paintInk(); sayInk(); return; }
    if (k === "Escape" && drawing && !document.fullscreenElement) { e.preventDefault(); setDrawing(false); return; }
    if (blank && !["Shift", "Control", "Alt", "Meta"].includes(k)) { e.preventDefault(); if (k !== "Escape" || !document.fullscreenElement) setBlank(null); if (k !== "Escape") return; }
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "n"].includes(k)) { e.preventDefault(); step(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(k)) { e.preventDefault(); step(-1); }
    else if (k === "Home") { e.preventDefault(); goTo(0); }
    else if (k === "End") { e.preventDefault(); goTo(list.length - 1); }
    else if (k === "Escape") { e.preventDefault(); if (!document.fullscreenElement) close(); }
    else if (/^[0-9]$/.test(k)) {
      e.preventDefault();
      typed += k;
      clearTimeout(typedT);
      // One digit goes at once unless another follows; Enter goes to a number typed.
      typedT = setTimeout(() => { const n = Number(typed); typed = ""; if (n >= 1) goTo(n - 1); }, 450);
    } else if (k === "Enter" && typed) { e.preventDefault(); clearTimeout(typedT); const n = Number(typed); typed = ""; if (n >= 1) goTo(n - 1); }
    else if (k === "f") { e.preventDefault(); toggleFull(); }
    else if (k === "s") { e.preventDefault(); root.querySelector('[data-a="notes"]').click(); }
  }
  document.addEventListener("keydown", onKey, true);

  // The button and F leave full screen and go on in the window; the browser's own way out (Esc) ends a presentation
  // that started in full screen.
  let wasFull = false, leaving = false;
  function toggleFull() {
    if (document.fullscreenElement) { leaving = true; document.exitFullscreen?.().catch(() => { leaving = false; }); }
    else if (canFullScreen()) root.requestFullscreen().catch(() => {});
  }
  const onFs = () => {
    const full = !!document.fullscreenElement;
    root.querySelector('[data-a="full"]')?.setAttribute("aria-label", full ? "Leave full screen" : "Full screen");
    if (wasFull && !full && !leaving && mode === "full") close();
    wasFull = full;
    leaving = false;
  };
  document.addEventListener("fullscreenchange", onFs);

  // The presenter window drives this one. Its words are numbered, and the answer says which was the last one heard.
  chan?.addEventListener("message", (ev) => {
    const m = ev.data || {};
    if (m.type === "go") { heard = m.n; if (blank) setBlank(null); const i = list.findIndex((s) => s.id === m.slide); if (i >= 0) goTo(i); if (walk.settled) render(); }
    else if (m.type === "hello") { heard = 0; chan.postMessage({ type: "slides", slides: list }); render(); }
    else if (m.type === "end") close();
    else if (m.type === "blank") { if ((m.v || null) !== blank) setBlank(m.v); }
    else if (m.type === "ink" && typeof m.slide === "string" && Array.isArray(m.lines)) { inks.set(m.slide, m.lines.slice(0, 500)); if (m.slide === list[at]?.id) paintInk(); }
  });

  // The same person's phone in this deck is the talk's remote (viewer/talk.js): it hears where the talk is, and says
  // where to go.
  let link = null;
  const sayAt = () => link?.send({ type: "at", slide: list[at]?.id, i: at, total: list.length });
  Promise.resolve(talk).then((l) => {
    if (!l) return;
    if (closed) { l.close(); return; }
    link = l;
    l.on((m) => {
      if (closed) return;
      if (m.type === "go") { const i = list.findIndex((s) => s.id === m.slide); if (i >= 0) goTo(i); }
      else if (m.type === "hello") sayAt();
    });
    sayAt();
  }, () => {});

  function close() {
    if (closed) return;
    closed = true;
    link?.send({ type: "end" });
    link?.close();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("fullscreenchange", onFs);
    ro.disconnect();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    chan?.postMessage({ type: "closed" });
    chan?.close();
    try { sessionStorage.removeItem(PRESENTING(id)); } catch {}
    root.remove();
    document.body.classList.remove("presenting");
    onExit(list[at]?.id);
  }

  if (mode === "full" && canFullScreen()) root.requestFullscreen().catch(() => {});
  if (mode === "presenter" && rejoin) chan?.postMessage({ type: "back" });
  else if (mode === "presenter") {
    const win = window.open(`/viewer/presenter.html?id=${enc(id)}&slide=${enc(list[at]?.id || "")}${rehearse ? "&rehearse=1" : ""}`, `oa-presenter-${id}`, "popup,width=1100,height=720");
    if (!win || win.closed) {
      showNotes(true);
      const say = document.createElement("div");
      say.className = "pl-say";
      say.setAttribute("role", "status");
      say.textContent = "Your browser blocked the presenter window, so the notes are here. Allow pop-ups to get it.";
      root.append(say);
      setTimeout(() => say.remove(), 10000);
    }
  }
  root.focus({ preventScroll: true });
  walk.start();
  return { close, go: goTo, changed, get index() { return at; } };
}

// ---------- the presenter window: this slide, the next, the notes, the time; it drives the audience window

export async function startPresenter() {
  // a file let go on the presenter view does nothing: never the browser opening it in place of the talk
  for (const t of ["dragover", "drop"]) document.addEventListener(t, (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
  const q = new URLSearchParams(location.search);
  const id = q.get("id") || "";
  const res = await fetch(`/api/artifacts/${enc(id)}/deck`).catch(() => null);
  const d = res?.ok ? await res.json() : null;
  const app = document.querySelector("#presenter");
  if (!d) { app.innerHTML = `<p class="pr-gone">Couldn't open this deck. Close this window and present it again.</p>`; return; }
  const { w, h } = d;
  let list = shownOf(d.deck).length ? shownOf(d.deck) : d.deck.slides;
  let at = Math.max(0, list.findIndex((s) => s.id === q.get("slide")));
  const t0 = Date.now();
  document.title = "Presenter view";
  app.innerHTML = `<header class="pr-bar"><span class="pr-time" aria-label="Time presenting">0:00</span><span class="pr-count"></span><span class="grow"></span>
      <button type="button" class="pr-btn quiet" data-a="rehearse" aria-pressed="false" title="Time each slide and the whole talk, and keep the run">Rehearse</button>
      <button type="button" class="pr-btn quiet" data-a="pen" aria-pressed="false" title="Draw on the slide; the room sees it (D; E wipes)">${icon("draw", 16)}Pen</button>
      <button type="button" class="pr-btn" data-a="prev">${icon("left", 16)}Previous</button><button type="button" class="pr-btn primary" data-a="next">Next${icon("right", 16)}</button>
      <button type="button" class="pr-btn" data-a="end">End</button></header>
    <div class="pr-rh" hidden></div><p class="pr-blank" role="status" hidden></p>
    <main class="pr-main"><section class="pr-cur"><div class="pr-label">This slide</div><div class="pr-frame" data-k="cur"></div></section>
      <aside class="pr-side"><div class="pr-label">Next</div><div class="pr-frame small" data-k="next"></div><div class="pr-label">Notes</div><div class="pr-notes"></div></aside></main>`;
  const chan = new BroadcastChannel(`oa-present-${id}`);
  const boxes = { cur: app.querySelector('[data-k="cur"]'), next: app.querySelector('[data-k="next"]') };
  const put = (k, s) => {
    const b = boxes[k];
    if (!s) { b.innerHTML = `<div class="pr-end">End of the slides</div>`; b.dataset.sid = ""; return; }
    if (b.dataset.sid === s.id) return;
    b.dataset.sid = s.id;
    const f = slideFrame(id, s.file, w, h);
    b.replaceChildren(f, ...(k === "cur" ? [inkEl] : []));
    fitFrame(b, f);
    if (k === "cur") paintInk();
  };
  // The pen: lines drawn over this slide show on the room's screen as they are drawn, and the room's here.
  const inkEl = document.createElement("canvas");
  inkEl.className = "pr-ink";
  inkEl.width = w;
  inkEl.height = h;
  const ink = inkEl.getContext?.("2d") || null, inks = new Map();
  let drawing = false;
  const paintInk = () => drawLines(ink, w, h, inks.get(list[at]?.id));
  const sayInk = (sid = list[at]?.id) => chan.postMessage({ type: "ink", slide: sid, lines: inks.get(sid) || [] });
  const setDrawing = (on) => { drawing = !!on; inkEl.classList.toggle("on", drawing); app.querySelector('[data-a="pen"]')?.setAttribute("aria-pressed", String(drawing)); };
  const inkPen = pen(inkEl, w, h, { on: () => drawing, lines: (make) => { const sid = list[at]?.id; if (make && !inks.has(sid)) inks.set(sid, []); return inks.get(sid) || []; }, said: () => { paintInk(); sayInk(); } });
  // The slide in its box at the deck's shape: as wide as the box, unless the box is too short for that (a 4:3
  // deck in a wide window): then as tall as the room it has, centred.
  const fitFrame = (b, f) => {
    const p = b.parentElement;
    // One column (a narrow window): the page scrolls, so the width alone counts.
    const room = b.dataset.k === "cur" && !matchMedia("(max-width: 720px)").matches ? p.getBoundingClientRect().bottom - b.getBoundingClientRect().top : Infinity;
    const z = Math.max(0.05, Math.min(p.clientWidth / w, room / h));
    f.style.transform = `scale(${z})`;
    b.style.width = w * z + "px";
    b.style.height = h * z + "px";
  };
  function render() {
    put("cur", list[at]);
    put("next", list[at + 1]);
    app.querySelector(".pr-count").textContent = `Slide ${at + 1} of ${list.length}`;
    const n = list[at]?.notes || "";
    app.querySelector(".pr-notes").innerHTML = n ? esc(n).replace(/\n/g, "<br>") : '<span class="faint">No notes for this slide.</span>';
  }
  addEventListener("resize", () => { for (const b of Object.values(boxes)) { const f = b.querySelector("iframe"); if (f) fitFrame(b, f); } });
  let sent = 0, heardAt = 0, lost = null;
  // The room's window answers every move; when it doesn't, it is said here (it was closed, or reloaded and not back).
  const lostLine = document.createElement("p");
  lostLine.className = "pr-lost";
  lostLine.setAttribute("role", "alert");
  lostLine.hidden = true;
  lostLine.textContent = "The room's window isn't following. Look at it: if it shows the editor, press Present there again.";
  app.querySelector(".pr-bar").after(lostLine);
  const cantLine = document.createElement("p");
  cantLine.className = "pr-lost";
  cantLine.setAttribute("role", "status");
  cantLine.hidden = true;
  lostLine.after(cantLine);
  const watch = () => { clearTimeout(lost); const n = sent; lost = setTimeout(() => { if (heardAt < n) lostLine.hidden = false; }, 3000); };
  const go = (i) => { at = Math.max(0, Math.min(list.length - 1, i)); render(); rh?.at(list[at]?.id); paintRh(); chan.postMessage({ type: "go", slide: list[at]?.id, n: ++sent }); watch(); };

  // ---------- rehearsing (viewer/rehearse.js): off until asked for; each run kept in this browser
  const store = (() => { try { return localStorage; } catch { return { getItem: () => null, setItem() {} }; } })();
  const strip = app.querySelector(".pr-rh"), rhBtn = app.querySelector('[data-a="rehearse"]');
  let rh = null, rhTimer = null, saved = 0, showTimes = false;
  const lengthNow = () => savedLength(store, id) ?? plan(list).total;
  const last = () => lastRuns(store, id).find((r) => r.at !== rh?.run().at && r.total > 10000) || null;
  const save = () => { if (rh) { const r = rh.run(); if (r.total > 10000) keep(store, id, r); saved = Date.now(); } };
  function startRh() {
    rh = rehearsal({ length: lengthNow() });
    rh.at(list[at]?.id);
    rhBtn.setAttribute("aria-pressed", "true");
    const len = lengthNow();
    strip.innerHTML = `<span class="pr-rh-slide">This slide <b data-k="slide">0:00</b><span data-k="aim"></span><em data-k="sover"></em><span class="faint" data-k="last"></span></span>
      <span class="pr-rh-total">Total <b data-k="total">0:00</b> of <input type="number" min="1" max="240" step="1" value="${len ? Math.round(len / 60000) : ""}" placeholder="?" aria-label="How long the talk should be, in minutes"> min<em data-k="tover"></em></span>
      <span class="grow"></span><button type="button" class="pr-btn quiet" data-a="times" aria-expanded="false">Times</button><button type="button" class="pr-btn quiet" data-a="again">Start over</button>
      <div class="pr-rh-times" hidden></div>`;
    strip.querySelector("input").addEventListener("change", (e) => { const m = Number(e.target.value); rh.setLength(m > 0 ? Math.round(m * 60000) : null); save(); paintRh(); });
    strip.querySelector("input").addEventListener("keydown", (e) => e.stopPropagation());
    strip.hidden = false;
    rhTimer = setInterval(() => { paintRh(); if (Date.now() - saved > 5000) save(); }, 1000);
    paintRh();
    fitAll();
  }
  function stopRh() {
    save();
    clearInterval(rhTimer);
    rh = null;
    rhBtn.setAttribute("aria-pressed", "false");
    strip.hidden = true;
    strip.innerHTML = "";
    fitAll();
  }
  function paintRh() {
    if (!rh || strip.hidden) return;
    const r = rh.run(), length = r.length, { aims } = plan(list, length), sid = list[at]?.id, prev = last();
    const q = (k) => strip.querySelector(`[data-k="${k}"]`);
    q("slide").textContent = fmt(rh.spent(sid));
    q("aim").textContent = aims[sid] != null ? ` of ${fmt(aims[sid])}` : "";
    q("sover").textContent = overBy(rh.spent(sid), aims[sid]) ? ` ${overBy(rh.spent(sid), aims[sid])}` : "";
    q("last").textContent = prev?.slides?.[sid] ? ` · last time ${fmt(prev.slides[sid])}` : "";
    q("total").textContent = fmt(rh.total());
    q("tover").textContent = overBy(rh.total(), length) ? ` ${overBy(rh.total(), length)}` : "";
    const t = strip.querySelector(".pr-rh-times");
    t.hidden = !showTimes;
    if (showTimes) {
      const over = new Set(overruns(r, aims, list.map((s) => s.id)).map((x) => x.id)), wasOver = new Set(prev ? overruns(prev, aims, list.map((s) => s.id)).map((x) => x.id) : []);
      t.innerHTML = `<table><tr><th>Slide</th><th>Aim</th><th>Now</th>${prev ? "<th>Last time</th>" : ""}</tr>${list.map((s, i) => `<tr${i === at ? ' class="at"' : ""}><td>${i + 1}</td><td>${aims[s.id] != null ? fmt(aims[s.id]) : "–"}</td><td${over.has(s.id) ? ' class="over"' : ""}>${r.slides[s.id] || (i === at) ? fmt(i === at ? rh.spent(s.id) : r.slides[s.id]) : "–"}</td>${prev ? `<td${wasOver.has(s.id) ? ' class="over"' : ""}>${prev.slides[s.id] ? fmt(prev.slides[s.id]) : "–"}</td>` : ""}</tr>`).join("")}
        <tr class="sum"><td>All</td><td>${length != null ? fmt(length) : "–"}</td><td>${fmt(rh.total())}</td>${prev ? `<td>${fmt(prev.total)}</td>` : ""}</tr></table>`;
    }
  }
  const fitAll = () => { for (const b of Object.values(boxes)) { const f = b.querySelector("iframe"); if (f) fitFrame(b, f); } };
  addEventListener("pagehide", save);

  app.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "prev") go(at - 1); else if (a === "next") go(at + 1); else if (a === "end") { save(); chan.postMessage({ type: "end" }); window.close(); }
    else if (a === "rehearse") (rh ? stopRh() : startRh());
    else if (a === "pen") setDrawing(!drawing);
    else if (a === "again") { save(); stopRh(); startRh(); }
    else if (a === "times") { showTimes = !showTimes; e.target.closest("[data-a]").setAttribute("aria-expanded", String(showTimes)); paintRh(); }
  });
  addEventListener("keydown", (e) => {
    if (composing(e)) return;
    if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); go(at + 1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); go(at - 1); }
    else if (e.key === "Home") go(0); else if (e.key === "End") go(list.length - 1);
    else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      // black or white in the room, from here; the room says what it shows
      const shade = { b: "black", B: "black", ".": "black", w: "white", W: "white", ",": "white" }[e.key];
      if (shade) { e.preventDefault(); chan.postMessage({ type: "blank", v: blanked === shade ? null : shade }); blanked = blanked === shade ? null : shade; paintBlank(); }
      else if (e.key === "d" || e.key === "D") { e.preventDefault(); setDrawing(!drawing); }
      else if (e.key === "e" || e.key === "E") { e.preventDefault(); inks.delete(list[at]?.id); inkPen.stop(); paintInk(); sayInk(); }
      else if (e.key === "Escape" && drawing) { e.preventDefault(); setDrawing(false); }
    }
  });
  let blanked = null;
  function paintBlank() { const b = app.querySelector(".pr-blank"); if (b) { b.hidden = !blanked; b.textContent = blanked ? `The room sees a ${blanked} screen. ${blanked === "black" ? "B" : "W"} brings the slide back.` : ""; } }
  chan.addEventListener("message", (ev) => {
    const m = ev.data || {};
    // The slides the room goes through, its notes too: the deck may have changed since it began.
    if (m.type === "slides" && m.slides?.length) { const id = list[at]?.id; list = m.slides; at = Math.max(0, list.findIndex((s) => s.id === id)); render(); }
    if (m.type === "at") { heardAt = Math.max(heardAt, m.n || 0); if (m.n >= sent) lostLine.hidden = true; }
    // The room couldn't go on (the slide can't load): said here too, for a while.
    if (m.type === "cant") { cantLine.textContent = String(m.text || ""); cantLine.hidden = false; clearTimeout(cantLine.t); cantLine.t = setTimeout(() => { cantLine.hidden = true; }, 6000); }
    // The room's window came back after a reload: it goes where this one is.
    if (m.type === "back") { lostLine.hidden = true; chan.postMessage({ type: "go", slide: list[at]?.id, n: ++sent }); watch(); }
    // Said before it heard the last press here: not where it is going.
    const i = m.type === "at" && m.n >= sent ? list.findIndex((s) => s.id === m.slide) : -1;
    if (i >= 0 && i !== at) { at = i; render(); }
    if (m.type === "closed") window.close();
    if (m.type === "blank") { blanked = m.v || null; paintBlank(); }
    if (m.type === "ink" && typeof m.slide === "string" && Array.isArray(m.lines)) { inks.set(m.slide, m.lines.slice(0, 500)); if (m.slide === list[at]?.id) paintInk(); }
  });
  setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    app.querySelector(".pr-time").textContent = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ":" : ""}${String(Math.floor(s / 60) % 60).padStart(Math.floor(s / 3600) ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);
  render();
  // Rehearse, from the deck's Present menu: the timing runs from the first slide shown.
  if (q.get("rehearse") === "1") startRh();
  chan.postMessage({ type: "hello" });
}
