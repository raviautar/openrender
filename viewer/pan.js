// Panning a canvas by dragging, shared by the design (edit.js) and the whiteboard (wb-edit.js): with the middle
// button, with Space held, with the Hand tool, and with the right button.
//
// A right press pans once the pointer has moved RIGHT_SLOP px; one that doesn't move is a right-click and opens the
// canvas menu where it was pressed. Browsers send contextmenu on the press (macOS, Linux) or after the release
// (Windows), so a menu asked for while the right button is down waits for the release and opens only when the
// pointer stayed put, and one that comes right after a right-drag is dropped.

export const RIGHT_SLOP = 4;
const LATE_MENU_MS = 1000;

// stage: the element that gets the "panning" class (the grabbing cursor). view(): {tx, ty} now; setView(tx, ty).
// openMenu(e, ...args): what a contextmenu at e opens (the editor's own menu).
export function panGesture({ stage, view, setView, openMenu, now = () => performance.now() }) {
  let press = null;     // the right press under way: {moved, menu}
  let lateUntil = 0;    // after a right-drag, a contextmenu until then belongs to it and is dropped

  // The act for a pan that starts with the press e (the editor begins it and calls move, up and cancel).
  function act(e) {
    const right = e.button === 2;
    const x0 = e.clientX, y0 = e.clientY, { tx, ty } = view();
    const p = right ? { moved: false, menu: null } : null;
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
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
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

  return { act, menu };
}
