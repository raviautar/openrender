// OpenRender whiteboard: words typed on a phone stay above its keyboard. When the keyboard comes up over the item being
// typed in, the view moves so the item shows, or the caret when the item is taller than what is left; typing on past the
// edge moves it again. In between the view is the person's: their own pan is never taken back, nor is this one.

import { shownBottom } from "./ui.js";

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

// From the focus on until open() says no. stage: the board's element; item: the element to show; pan(dy) moves the view.
export function keepAboveKeyboard({ stage, item, target, open, pan }) {
  const vv = window.visualViewport;
  if (!vv) return;
  let full = innerHeight, last = Infinity;
  const check = (typing) => {
    if (!open()) { vv.removeEventListener("resize", resized); return; }
    full = Math.max(full, innerHeight);
    const bottom = shownBottom(), came = bottom < last - 1;
    last = bottom;
    if (bottom > full - 100 || !(typing || came)) return;      // no keyboard, or it only stays up
    const top = Math.max(stage.getBoundingClientRect().top, vv.offsetTop);
    const dy = sightShift({ top, bottom, box: item.getBoundingClientRect(), caret: caretLine(target), typing });
    if (dy) pan(Math.round(dy));
  };
  const resized = () => check(false);
  vv.addEventListener("resize", resized);
  target.addEventListener("input", () => check(true));
  setTimeout(resized, 600);      // a keyboard that was up already
}
