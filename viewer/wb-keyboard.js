// OpenRender whiteboard: words typed on a phone stay above its keyboard. When the keyboard comes up over the item being
// typed in, the view moves so the item shows, or the caret when the item is taller than what is left; typing on past the
// edge moves it again. Once the keyboard goes, the view goes back to where it was, unless the person moved it since:
// their own pan is never taken back.

import { shownBottom, shownTop } from "./ui.js";

const PAD = 8, GAP = 16;

// How far the view moves down (minus: up) so the words show between top and bottom. box: the item; caret: the line
// being typed, both {top, bottom} on the screen. typing: a key changed the words, so only the caret has to show.
export function sightShift({ top, bottom, box, caret, typing = false }) {
  const room = bottom - top, fits = box.bottom - box.top + 2 * GAP <= room;
  const inSight = (b) => b.top >= top + PAD && b.bottom <= bottom - PAD;
  const part = fits ? box : caret;
  if (inSight(typing ? caret : part)) return 0;
  // A third down what shows, or higher when it would hang over the end.
  return top + Math.max(GAP, Math.min(room / 3, room - (part.bottom - part.top) - GAP)) - part.top;
}

// The line the caret is on. An empty line has no box of its own: the first or the last of the words' box then.
function caretLine(target) {
  const s = getSelection();
  const c = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
  if (c?.height) return { top: c.top, bottom: c.bottom };
  const r = target.getBoundingClientRect(), h = Math.min(24, r.height);
  return target.textContent ? { top: r.bottom - h, bottom: r.bottom } : { top: r.top, bottom: r.top + h };
}

// From the focus on until open() says no. stage: the board's element; item: the element to show; pan(dy) moves the
// view; at(): where the view is, to tell whether the person moved it.
export function keepAboveKeyboard({ stage, item, target, open, pan, at = null }) {
  const vv = window.visualViewport;
  if (!vv) return;
  let full = innerHeight, last = Infinity, moved = 0, left = null;
  const here = () => JSON.stringify(at());
  const back = () => { if (moved && at && here() === left) pan(-moved); moved = 0; };
  const check = (typing) => {
    if (!open()) {
      vv.removeEventListener("resize", resized);
      back();
      return;
    }
    full = Math.max(full, innerHeight);
    const bottom = shownBottom(), came = bottom < last - 1;
    last = bottom;
    if (bottom > full - 100) { if (!typing) back(); return; }      // no keyboard
    if (!(typing || came)) return;      // it only stays up
    const top = Math.max(stage.getBoundingClientRect().top, shownTop());
    const dy = sightShift({ top, bottom, box: item.getBoundingClientRect(), caret: caretLine(target), typing });
    if (!dy) return;
    if (at && left != null && here() !== left) moved = 0;      // the person's own pan in between: from there
    pan(Math.round(dy));
    moved += Math.round(dy);
    if (at) left = here();
  };
  const resized = () => check(false);
  vv.addEventListener("resize", resized);
  target.addEventListener("input", () => check(true));
  setTimeout(resized, 600);      // a keyboard that was up already
}
