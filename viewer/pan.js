// Panning a canvas by dragging, shared by the design (edit.js) and the whiteboard (wb-edit.js): with the middle
// button, with Space held, with the Hand tool, and with the right button.
//
// A right press pans once the pointer has moved RIGHT_SLOP px; one that doesn't move is a right-click and opens the
// canvas menu where it was pressed. Browsers send contextmenu on the press (macOS, Linux) or after the release
// (Windows), so a menu asked for while the right button is down waits for the release and opens only when the
// pointer stayed put, and one that comes right after a right-drag is dropped.
//
// On a Mac a Ctrl+click is a right-click, so a Ctrl+press pans and opens the menu the same way. A two-finger press on
// a trackpad that scrolls while it is held has panned by the scroll (the wheel), so it opens no menu either.

import { later } from "./later.js";

const EDGE = later("./edge-pan.js", { next: true });

export const RIGHT_SLOP = 4;
const LATE_MENU_MS = 1000;

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");

// A press that is a right-click: the right button, or on a Mac the left one with Ctrl held.
export function rightPress(e, mac = isMac()) {
  return e.button === 2 || (mac && e.button === 0 && !!e.ctrlKey);
}

// stage: the element that gets the "panning" class (the grabbing cursor). view(): {tx, ty} now; setView(tx, ty).
// openMenu(e, ...args): what a contextmenu at e opens (the editor's own menu).
export function panGesture({ stage, view, setView, openMenu, now = () => performance.now() }) {
  let press = null;     // the right press under way: {moved, menu}
  let lateUntil = 0;    // after a right-drag, a contextmenu until then belongs to it and is dropped

  // The act for a pan that starts with the press e (the editor begins it and calls move, up and cancel).
  // right: the press is a right-click (rightPress), when the caller already knows.
  function act(e, right = rightPress(e)) {
    let x0 = e.clientX, y0 = e.clientY, { tx, ty } = view(), lx = x0, ly = y0;
    const p = right ? { moved: false, menu: null, rebase() { ({ tx, ty } = view()); x0 = lx; y0 = ly; } } : null;
    if (right) { press = p; lateUntil = 0; } else stage.classList.add("panning");
    const end = (cancel) => {
      stage.classList.remove("panning");
      if (!p) return;
      if (press === p) press = null;
      if (p.moved) { if (!p.menu) lateUntil = now() + LATE_MENU_MS; return; }
      if (p.menu && !cancel) openMenu(...p.menu);
    };
    return {
      right,
      move(ev) {
        lx = ev.clientX; ly = ev.clientY;
        const dx = lx - x0, dy = ly - y0;
        if (p && !p.moved) {
          if (Math.hypot(dx, dy) < RIGHT_SLOP) return;
          p.moved = true;
          stage.classList.add("panning");
        }
        setView(tx + dx, ty + dy);
      },
      up() { end(false); },
      cancel() { end(true); },
    };
  }

  // A contextmenu event (already prevented by the caller): held while the right button is down, dropped right after
  // a right-drag, otherwise opened now.
  function menu(e, ...args) {
    if (press) { if (!press.moved) press.menu = [e, ...args]; return; }
    if (lateUntil && now() < lateUntil) { lateUntil = 0; return; }
    lateUntil = 0;
    openMenu(e, ...args);
  }

  // The view scrolled (the wheel) during a right press: that press has panned, so it opens no menu, and a drag
  // after it goes on from where the scroll left the view.
  function scrolled() {
    if (!press) return;
    press.moved = true;
    press.rebase();
  }

  return { act, menu, scrolled };
}

// Whether Space or Return on the button that has the keyboard presses it: Return always, Space when the button was reached
// by keys or lies in something open over the canvas. After a mere click on one Space is the canvas's: held, a drag pans.
export const pressesIt = (e) => !!e.target.closest?.("button, a[href], [role=option], [role=menuitem]")
  && (e.key === "Enter" || (e.key === " " && !!(document.body.classList.contains("by-keys") || e.target.closest(".pop, .wb-pop, .layout-pop, #zoom-menu, .menu, .c-card, aside"))));

// The moves of what a press started on a canvas (act(): it, or null). One that drags things (goes) and is held at the
// window's edge moves the view on (edge-pan.js), and what is dragged stays under the pointer then. -> scrolled(): the same
// when the wheel moved the view under it.
export function actMoves({ stage, act, panBy }) {
  let of = null, last = null;
  stage.addEventListener("pointermove", (e) => {
    const a = act();
    if (!a || e.pointerId !== a.id) return;
    of = a;
    a.move(last = e);
    if (a.goes && act() === a) EDGE.now()?.edgePan(e, a, { stage, on: () => act() === a, pan: panBy, again: () => a.move(last) });
  });
  return () => { const a = act(); if (a?.goes && a === of) a.move(last); };
}
