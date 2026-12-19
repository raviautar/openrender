// What a phone's browser leaves to the page, set up once for every page (ui.js).
//
// longPress(): iOS Safari never sends contextmenu, so a held finger opened no menu there. A finger held still for half
// a second sends one to what it is on, as Android does by itself: whoever opens a menu on a right-click opens it for
// that too. When one did, the finger's lift is not a tap. Text being read or typed, links and pictures of their own
// keep what iOS does with a long press.
//
// menuTakesPress(): a menu opened under a finger still down (on Android too): what that press had started on the page (a
// tap, a move, a narrowed selection) is called off, so the lift does nothing behind the menu.
//
// composedKeys(): while a word is being composed (Japanese, Chinese, Korean, a phone's keyboard), Enter, Escape, Tab
// and the arrows belong to the keyboard's own list of words, so no field, menu or shortcut of the page hears them.

export const HOLD = 500, STILL = 10;

const isIOS = () => typeof navigator !== "undefined"
  && (/iPhone|iPad|iPod/.test(navigator.userAgent || "") || (/Mac/.test(navigator.platform || "") && navigator.maxTouchPoints > 1));

const OWN = "input, textarea, select, a[href], [contenteditable]:not([contenteditable=false]), iframe, video";

const FIELD = "input, textarea, [contenteditable]:not([contenteditable=false])", JUST_OPENED = 1500;

export function longPress(win = window, { ios = isIOS(), hold = HOLD } = {}) {
  if (!ios) return;
  let press = null, opened = false;      // opened: this touch opened a menu; what its lift would do is off
  // A double-tap on a sticky opens its words with the first tap. With its keyboard coming up, iOS may never tell the
  // page that the second finger lifted: no menu out of that, it would end the typing.
  let typing = -Infinity;
  win.addEventListener("focusin", (e) => { if (e.target?.closest?.(FIELD)) typing = Date.now(); }, true);
  const drop = () => { if (press) win.clearTimeout(press.timer); press = null; };
  const fire = () => {
    const { target, x, y } = press;
    press = null;
    if (!target.isConnected || Date.now() - typing < JUST_OPENED) return;
    const e = new win.MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true, view: win, button: 2, clientX: x, clientY: y, screenX: x, screenY: y });
    e.held = true;      // from a finger, as Android's says by its pointerType
    target.dispatchEvent(e);
    opened = e.defaultPrevented;
  };
  win.addEventListener("touchstart", (e) => {
    drop();
    if (e.touches.length !== 1) return;
    opened = false;
    const t = e.touches[0], target = e.target;
    if (!target?.closest || target.closest(OWN)) return;
    press = { target, x: t.clientX, y: t.clientY, timer: win.setTimeout(fire, hold) };
  }, { capture: true, passive: true });
  win.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (press && (!t || Math.hypot(t.clientX - press.x, t.clientY - press.y) > STILL)) drop();
  }, { capture: true, passive: true });
  win.addEventListener("touchend", (e) => {
    drop();
    // No click (and no mouse press) after it: the finger may be over the menu it opened.
    if (opened && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  win.addEventListener("touchcancel", drop, { capture: true, passive: true });
}

export function menuTakesPress(win = window, { open = () => !!win.document.querySelector(".menu") } = {}) {
  let down = null;
  win.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") down = { id: e.pointerId, target: e.target, x: e.clientX, y: e.clientY }; }, true);
  for (const t of ["pointerup", "pointercancel"]) win.addEventListener(t, (e) => { if (down?.id === e.pointerId) down = null; }, true);
  win.addEventListener("contextmenu", (e) => {
    const d = down;
    if (d) win.setTimeout(() => {
      if (down !== d || !e.defaultPrevented || !open()) return;
      const target = d.target?.isConnected ? d.target : win.document.body;
      target.dispatchEvent(new win.PointerEvent("pointercancel", { pointerId: d.id, pointerType: "touch", isPrimary: true, bubbles: true, clientX: d.x, clientY: d.y }));
    }, 0);
  }, true);
}

const KEYBOARDS = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "]);
// The old key code tells: 229 is the keyboard's own key, also for the Enter that ends a word, which Safari sends after
// the word has ended. A 13 is a real Enter, also when a phone's keyboard still has the word underlined (Go, Done).
export const composedKey = (e) => (e.keyCode === 229 || (!!e.isComposing && e.keyCode !== 13)) && KEYBOARDS.has(e.key);

export function composedKeys(win = window) {
  win.addEventListener("keydown", (e) => {
    // (A doc's own text is its editor's, which follows a composition itself.)
    if (composedKey(e) && !e.target?.closest?.(".doc-blocks")) e.stopImmediatePropagation();
  }, true);
}
