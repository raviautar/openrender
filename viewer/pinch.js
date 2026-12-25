// Pinch to zoom on a touch screen, shared by the design (design.js), the whiteboard (whiteboard.js) and slides
// (slides.js); docs zoom their words the same way (doc.js).
//
// Two fingers on the canvas zoom the view around the point between them and pan it as that point moves: what is under
// the fingers stays under them, so a pinch and a two-finger drag are one gesture.
//
// Two fingers seldom land at once, so a lone finger's press is held back a moment (HOLD_MS, or until it moves or
// lifts): when a second finger lands meanwhile, the page never sees the first one (no board selected on the way into a
// pinch); otherwise the press, and its moves so far, go on to the page as they came. A second finger that lands later
// still pinches, and what the first one started (select, move, draw) is cancelled: the page gets a pointercancel for
// it, as when the browser takes a touch over. After a pinch, a finger still down does nothing until it lifts. A third
// finger is ignored.
//
// The browser's own page zoom is turned off on these views (noPageZoom), so a pinch never zooms the bars. On a Mac,
// Safari's trackpad pinch comes as gesture events, not as a wheel with Ctrl: those zoom the view around the pointer.
// On a phone, Safari sends the same gesture events for two fingers anywhere (on the bars too): those zoom nothing.

export const HOLD_MS = 90, HOLD_SLOP = 8;
// How long a finger was down (e) at a later event of its (ev), by the times the events have themselves: while a page is
// busy a timer comes after the moves that waited too, and a finger that held still would count as one that didn't.
export const heldMs = (e, ev) => (ev.at ?? ev.timeStamp) - (e.at ?? e.timeStamp);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// The view {z, tx, ty} (screen = world × z + t) after two fingers moved from a0, b0 to a1, b1, from the view v0 they
// started on: the scale follows the distance between them, and the world point under their midpoint stays under it.
export function pinchView(v0, a0, b0, a1, b1, min = 0, max = Infinity) {
  const d0 = dist(a0, b0), d1 = dist(a1, b1);
  const z = clamp(v0.z * (d0 > 0 && d1 > 0 ? d1 / d0 : 1), min, max);
  const m0 = mid(a0, b0), m1 = mid(a1, b1);
  const wx = (m0.x - v0.tx) / v0.z, wy = (m0.y - v0.ty) / v0.z;
  return { z, tx: m1.x - wx * z, ty: m1.y - wy * z };
}

// stage: the canvas element (its box is the view's origin). view(): {z, tx, ty}; setView(z, tx, ty).
// start(): a pinch begins; end(): it ended.
// skip: a selector for places a finger is its own (a text field, a menu).
// zoomAt(x, y, factor): Safari's trackpad pinch on a Mac, in stage coordinates.
// win: the window the pointers come through (a test passes its own).
export function pinchGesture({ stage, view, setView, min = 0.02, max = 64, start, end, skip, zoomAt, win = window }) {
  // touch pointers down on the stage: id → {x, y} (stage coordinates)
  const touches = new Map();
  // touches a pinch has had: theirs until they lift
  const owned = new Set();
  // {a, b, v0, a0, b0}: the two fingers and where they and the view started
  let pinch = null;
  // a lone finger's press held back: {id, target, x, y, events, timer}
  let held = null;
  // the first finger's press, which went on to the page
  let firstDown = null;
  // events of ours under way to the page (held ones, or a pointercancel)
  let replaying = false;
  let lastCtrlWheel = -Infinity;
  // touches down anywhere: gesture events then come from them, not a trackpad
  let fingers = 0;

  const local = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const swallow = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };

  function begin() {
    const [a, b] = [...touches.keys()];
    const v = view();
    pinch = { a, b, v0: { z: v.z, tx: v.tx, ty: v.ty }, a0: touches.get(a), b0: touches.get(b) };
    owned.add(a); owned.add(b);
  }

  // What the first finger started on the page (a move, a box, a stroke, a drag) is called off.
  function handOff() {
    const f = firstDown;
    firstDown = null;
    if (!f || typeof PointerEvent === "undefined") return;
    const target = f.target?.isConnected ? f.target : stage;
    replaying = true;
    try {
      target.dispatchEvent(new PointerEvent("pointercancel", {
        pointerId: f.id, pointerType: "touch", isPrimary: true, bubbles: true, clientX: f.x, clientY: f.y,
      }));
    } finally { replaying = false; }
  }

  // A held press (and its moves so far) goes on to the page, as it came.
  const init = (e) => ({
    pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, button: e.button, buttons: e.buttons,
    clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, width: e.width, height: e.height,
    pressure: e.pressure, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
    bubbles: true, cancelable: true, composed: true,
  });
  function release() {
    const h = held;
    if (!h) return;
    held = null;
    clearTimeout(h.timer);
    firstDown = { id: h.id, target: h.target, x: h.x, y: h.y };
    replaying = true;
    try {
      for (const ev of h.events) (ev.target?.isConnected ? ev.target : stage).dispatchEvent(Object.assign(new PointerEvent(ev.type, ev.init), { at: ev.at }));
    } finally { replaying = false; }
  }

  function down(e) {
    // (A finger already followed here, handed on to the canvas by a comment pin it started on, stays as it is.)
    if (replaying || e.pointerType !== "touch" || touches.has(e.pointerId)) return;
    const first = touches.size === 0;
    // A finger on a bar or a button is that one's; on a comment pin, which sits over the canvas, it pinches like one on
    // the canvas: a pinch that starts on a pin zooms, and the pin never hears of it.
    if (!stage.contains(e.target) && !e.target.closest?.(".pin")) return;
    if (first && skip && e.target.closest?.(skip)) return;
    touches.set(e.pointerId, local(e));
    if (first) {
      if (typeof PointerEvent === "undefined") { firstDown = { id: e.pointerId, target: e.target, x: e.clientX, y: e.clientY }; return; }
      held = { id: e.pointerId, target: e.target, x: e.clientX, y: e.clientY, events: [{ type: e.type, init: init(e), target: e.target, at: e.timeStamp }] };
      held.timer = setTimeout(release, HOLD_MS);
      e.stopImmediatePropagation();
      return;
    }
    if (pinch || touches.size > 2) { owned.add(e.pointerId); swallow(e); return; }
    swallow(e);
    // The first finger is still held: the page never hears of it. Else what it started is called off.
    if (held) { clearTimeout(held.timer); held = null; } else handOff();
    begin();
    start?.();
  }

  function move(e) {
    if (replaying || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, local(e));
    if (held?.id === e.pointerId) {
      held.events.push({ type: e.type, init: init(e), target: e.target, at: e.timeStamp });
      e.stopImmediatePropagation();
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > HOLD_SLOP) release();
      return;
    }
    if (!owned.has(e.pointerId)) return;
    swallow(e);
    if (!pinch || (e.pointerId !== pinch.a && e.pointerId !== pinch.b)) return;
    const v = pinchView(pinch.v0, pinch.a0, pinch.b0, touches.get(pinch.a), touches.get(pinch.b), min, max);
    setView(v.z, v.tx, v.ty);
  }

  function up(e) {
    if (replaying || !touches.has(e.pointerId)) return;
    touches.delete(e.pointerId);
    if (held?.id === e.pointerId) {
      // A tap, or a cancel before anything went on: the press goes on first, then this lift as it came. A cancel the
      // page never needs to hear of.
      if (e.type === "pointercancel") { clearTimeout(held.timer); held = null; e.stopImmediatePropagation(); return; }
      release();
    }
    if (firstDown?.id === e.pointerId) firstDown = null;
    if (!owned.has(e.pointerId)) return;
    owned.delete(e.pointerId);
    swallow(e);
    if (!pinch || (e.pointerId !== pinch.a && e.pointerId !== pinch.b)) return;
    // A third finger was down: the pinch carries on with the two left, from where the view is now.
    const left = [...touches.keys()].filter((id) => owned.has(id));
    if (left.length >= 2) { begin(); return; }
    pinch = null;
    end?.();
  }

  // Safari on a Mac: a trackpad pinch. On a phone the same events come with the touches, which already zoom.
  let g = null;
  function gesture(e) {
    if (!stage.isConnected || stage.hidden) return;
    e.preventDefault();
    if (fingers || touches.size || !zoomAt || performance.now() - lastCtrlWheel < 200) return;
    if (e.type === "gesturestart") { g = { scale: 1 }; return; }
    if (e.type === "gestureend") { g = null; return; }
    if (!g || !(e.scale > 0)) return;
    const r = stage.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, e.scale / g.scale);
    g.scale = e.scale;
  }

  const opts = { capture: true, passive: false };
  win.addEventListener("pointerdown", down, opts);
  win.addEventListener("pointermove", move, opts);
  win.addEventListener("pointerup", up, opts);
  win.addEventListener("pointercancel", up, opts);
  win.addEventListener("wheel", (e) => { if (e.ctrlKey) lastCtrlWheel = performance.now(); }, { capture: true, passive: true });
  for (const t of ["gesturestart", "gesturechange", "gestureend"]) win.addEventListener(t, gesture, opts);
  for (const t of ["touchstart", "touchend", "touchcancel"]) win.addEventListener(t, (e) => { fingers = e.touches.length; }, { capture: true, passive: true });

  return { get active() { return !!pinch; }, get touches() { return touches.size; } };
}

// The browser's page zoom off, for a view that zooms itself: no pinch zoom of the whole page (bars and all), no
// double-tap zoom. Touches still scroll whatever scrolls.
export function noPageZoom(doc = document) {
  doc.documentElement.classList.add("no-page-zoom");
  // iOS zooms in on a field under 16px and, with page zoom off, never back: no zooming in at all on these views.
  const m = doc.querySelector('meta[name="viewport"]');
  if (m && !/maximum-scale/.test(m.content)) m.content += ", maximum-scale=1";
  for (const t of ["gesturestart", "gesturechange"]) doc.addEventListener(t, (e) => e.preventDefault(), { passive: false });
}

// Docs: two fingers make the words bigger or smaller (the page's CSS zoom, so the lines wrap again to fit the
// screen), and scroll the page as they move; the line under them stays under them. Two fingers on an image zoom
// into it while they are down, over the page, and it eases back when they lift.
// scroller: the element that scrolls; page: the one that zooms; image: what counts as an image.
export function pinchPage({ scroller, page, min = 0.8, max = 2.5, image = ".blk img", win = window }) {
  const doc = scroller.ownerDocument;
  // the gesture: {img, ...} or {anchor, f, z0, d0}
  let g = null;
  // the latest two points, drawn once per frame
  let raf = 0, last = null;
  let z = 1;

  const pts = (t) => [{ x: t[0].clientX, y: t[0].clientY }, { x: t[1].clientX, y: t[1].clientY }];

  function start(e) {
    const [a, b] = pts(e.touches);
    const m = mid(a, b), d0 = dist(a, b) || 1;
    const hit = doc.elementFromPoint(m.x, m.y);
    const img = hit?.closest?.(image);
    if (img) {
      const r = img.getBoundingClientRect(), k = r.width / (img.offsetWidth || r.width) || 1;
      img.style.transition = "none";
      img.style.transformOrigin = `${(m.x - r.left) / k}px ${(m.y - r.top) / k}px`;
      img.style.position = "relative";
      img.style.zIndex = "60";
      g = { img, m0: m, d0, k };
      return;
    }
    const anchor = hit?.closest?.(".blk, .doc-title, h1") || null;
    const r = anchor?.getBoundingClientRect();
    g = { anchor, f: r && r.height ? (m.y - r.top) / r.height : 0, z0: z, d0 };
  }

  function draw() {
    raf = 0;
    if (!g || !last) return;
    const [a, b] = last;
    const m = mid(a, b), s = (dist(a, b) || 1) / g.d0;
    if (g.img) {
      const k = g.k;
      g.img.style.transform = `translate(${(m.x - g.m0.x) / k}px, ${(m.y - g.m0.y) / k}px) scale(${clamp(s, 1, 6)})`;
      return;
    }
    const nz = clamp(g.z0 * s, min, max);
    if (Math.abs(nz - z) > 0.002) { z = nz; page.style.zoom = z === 1 ? "" : String(z); }
    if (g.anchor?.isConnected) {
      const r = g.anchor.getBoundingClientRect();
      scroller.scrollTop += r.top + g.f * r.height - m.y;
    }
  }

  function finish() {
    if (!g) return;
    const img = g.img;
    g = null; last = null;
    if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
    if (!img) { if (Math.abs(z - 1) < 0.06) { z = 1; page.style.zoom = ""; } return; }
    img.style.transition = "transform 0.22s ease";
    img.style.transform = "";
    // (Not when a new pinch already holds this picture again: its lift-and-place stays until that one ends.)
    const done = () => { if (g?.img === img) return; img.style.transition = img.style.transformOrigin = img.style.position = img.style.zIndex = ""; };
    img.addEventListener("transitionend", done, { once: true });
    setTimeout(done, 300);
  }

  scroller.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) { if (e.cancelable) e.preventDefault(); start(e); }
  }, { passive: false });
  scroller.addEventListener("touchmove", (e) => {
    if (!g || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    last = pts(e.touches);
    if (!raf) raf = win.requestAnimationFrame(draw);
  }, { passive: false });
  const end = (e) => { if (g && e.touches.length < 2) finish(); };
  scroller.addEventListener("touchend", end);
  scroller.addEventListener("touchcancel", end);

  return { get zoom() { return z; }, set zoom(v) { z = clamp(v, min, max); page.style.zoom = z === 1 ? "" : String(z); } };
}

// A text put into typing by a finger keeps its focus. After a tap, iOS sends the page a mouse press of its own (a
// quarter second later, from the same touch), which moves the focus to the board behind the text and ends the typing
// (and with it the keyboard). For a moment after focusing `el` from a touch, that press doesn't move the focus (one
// on a button or a bar still does).
export function keepTouchFocus(el, win = el?.ownerDocument?.defaultView || window, ms = 800) {
  if (!el || !win) return;
  const until = performance.now() + ms;
  const stop = (e) => {
    if (performance.now() > until) { off(); return; }
    if (el.contains(e.target) || !el.isConnected) return;
    // Only the first press, and only one that isn't on a button or a bar (a quick tap on those still works).
    off();
    if (e.target.closest?.("button, input, select, textarea, [role='toolbar'], [role='menu'], .menu, .pop")) return;
    if (e.cancelable) e.preventDefault();
  };
  const types = ["mousedown"];
  const off = () => { for (const t of types) win.removeEventListener(t, stop, true); };
  for (const t of types) win.addEventListener(t, stop, { capture: true, passive: false });
  win.setTimeout(off, ms);
}

// The phone's keyboard for words typed in a board's frame. iOS raises its keyboard only for a focus made during a
// tap, and a slide's or a design board's words sit in a sandboxed frame that is only asked to type by a message,
// after the tap is over. So during the tap a small text box of the page's own takes the focus (the keyboard comes
// up), and the frame takes it over once it types: iOS keeps the keyboard up when the focus goes from one text to
// another. raise(x, y) during the tap; holding() while that box has the focus; drop() when nothing came of it.
let catcher = null;
export const touchKeyboard = {
  raise(x, y, doc = document) {
    if (!catcher || !catcher.isConnected) {
      catcher = doc.createElement("textarea");
      catcher.className = "kb-catcher";
      catcher.setAttribute("aria-hidden", "true");
      catcher.tabIndex = -1;
      catcher.autocomplete = "off";
      catcher.setAttribute("autocorrect", "off");
      // The catcher holds only spaces: words typed on go on after the words already there, in lower case.
      catcher.setAttribute("autocapitalize", "none");
      catcher.spellcheck = false;
      // 16 px: Safari zooms the page into any smaller text box it focuses.
      catcher.style.cssText = "position:fixed;width:2px;height:20px;opacity:0;font-size:16px;padding:0;border:0;"
        + "pointer-events:none;caret-color:transparent;color:transparent;background:transparent;resize:none;z-index:-1";
      doc.body.append(catcher);
    }
    catcher.style.left = Math.max(0, Math.round(x)) + "px";
    catcher.style.top = Math.max(0, Math.round(y)) + "px";
    catcher.oaForward = null;
    // (nothing came to type in, the slide was left meanwhile: the keyboard goes again)
    clearTimeout(catcher.oaWaits);
    catcher.oaWaits = setTimeout(() => { if (!catcher.oaForward) touchKeyboard.drop(doc); }, 5000);
    catcher.focus({ preventScroll: true });
    reset();
    keepTouchFocus(catcher);
    return catcher;
  },
  holding(doc = document) { return !!catcher && doc.activeElement === catcher; },
  // Another tap while typing (in the words, to move the caret): the press iOS sends after it doesn't take the focus.
  keep() { if (catcher) keepTouchFocus(catcher); },
  drop(doc = document) { if (catcher && doc.activeElement === catcher) catcher.blur(); },
  // The frame can't take the focus from the page (Safari keeps a sandboxed frame from taking it by script), so what
  // is typed in the catcher goes on to it as keys: keys(list) for each one, done() once the keyboard goes (Done).
  forward(keys, done) {
    if (!catcher) return;
    catcher.oaForward = { keys, done };
    // (typed while the words were still on their way to being open: they go in now)
    if (catcher.value !== catcher.oaSent) setTimeout(() => catcher.dispatchEvent(new Event("input")));
    if (catcher.oaWired) return;
    catcher.oaWired = true;
    // What changed in the catcher goes on as Backspaces for what went and the letters that came: so a word the
    // keyboard is still composing (Android), an autocorrection or a dictation arrives as it shows in the catcher.
    catcher.addEventListener("input", () => {
      const f = catcher.oaForward, cur = catcher.value, was = catcher.oaSent ?? PAD;
      if (!f) return;
      let p = 0;
      while (p < cur.length && p < was.length && cur[p] === was[p]) p++;
      const keys = [];
      for (let i = p; i < was.length; i++) keys.push("Backspace");
      for (const ch of cur.slice(p)) keys.push(ch === "\n" ? "Enter" : ch);
      catcher.oaSent = cur;
      if (keys.length) f.keys(keys);
      // Kept short, and never empty (a Backspace needs something to delete), between words.
      if (!catcher.oaComposing && (cur.length < PAD.length || (cur.length > 40 && cur.endsWith(" ")) || cur.length > 200 || cur.includes("\n"))) reset();
    });
    catcher.addEventListener("compositionstart", () => { catcher.oaComposing = true; });
    catcher.addEventListener("compositionend", () => { catcher.oaComposing = false; });
    // A hardware keyboard's Enter, Escape and arrows (the soft keyboard's come as input above).
    catcher.addEventListener("keydown", (e) => {
      const f = catcher.oaForward;
      if (!f || e.isComposing) return;
      e.stopPropagation();
      if (["Escape", "Enter", "Tab", "ArrowLeft", "ArrowRight"].includes(e.key)) { e.preventDefault(); f.keys([e.key === "Tab" && e.shiftKey ? "BackTab" : e.key]); }
    });
    catcher.addEventListener("blur", () => { const f = catcher.oaForward; catcher.oaForward = null; f?.done?.(); });
  },
};
function reset() {
  catcher.value = catcher.oaSent = PAD;
  catcher.setSelectionRange(PAD.length, PAD.length);
}
// The catcher holds two spaces, so a Backspace always has something to delete (and comes as an input).
const PAD = "  ";
