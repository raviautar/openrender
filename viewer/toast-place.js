// Where a message at the bottom of a page stands (viewer/ui.js toast): off what is being typed or pressed.
//
//   keepClear(box)   box: the one that holds the messages (.toasts); looked at until the last of them is gone
import { shownBottom, shownTop } from "./ui.js";

// Where he types, in the window's pixels: the line with the caret over the whole width of what he writes, or the field with
// the card it is in (its buttons are pressed next). Null when he doesn't type.
const TYPED = "textarea, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=color], [type=file])";
function typedAt() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  // the words of a slide or an artboard are typed in a frame of their own: the page draws the box round them
  if (a.tagName === "IFRAME") return document.querySelector(".in-box:not(.also)")?.getBoundingClientRect() || null;
  if (a.isContentEditable) {
    const g = getSelection(), at = g?.focusNode;
    if (!at || !a.contains(at)) return null;
    const r = document.createRange();
    r.setStart(at, g.focusOffset);
    const line = r.getClientRects()[0] || (at.nodeType === 1 ? at.childNodes[g.focusOffset]?.getBoundingClientRect?.() || at.getBoundingClientRect() : at.parentElement.getBoundingClientRect());
    const all = a.getBoundingClientRect();
    return line.height < innerHeight / 4 ? { left: all.left, right: all.right, top: line.top - 6, bottom: line.bottom + 6 } : null;
  }
  if (!a.matches(TYPED)) return null;
  let q = a.getBoundingClientRect();
  for (let el = a; el && el !== document.body; el = el.offsetParent) { const r = el.getBoundingClientRect(); if (r.height > innerHeight * 0.45) break; q = r; }
  return q;
}
// A message never lies on what is being typed, nor on an agent's card or the bar of what is selected: there it goes to the
// top, under the page's own bars and what else stands there, and stays there till it is gone, so it doesn't hop about.
// Looked at for as long as one shows, as the caret moves and the page scrolls. (What each kind of page always has at the
// bottom is in its styles: .toasts.)
const CARDS = ".al-card, #float-bar, #el-bar, .pop, .doc-textbar", LINES = ".deck-imported, .deck-from-doc, .mo-note, .doc-version-bar";
let clearing = null;
export function keepClear(box) {
  const over = (r, q) => q && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 0 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 0;
  const boxes = (sel) => [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
  const look = () => {
    if (!box.childElementCount) { box.classList.remove("up"); clearInterval(clearing); clearing = null; return; }
    if (box.querySelector(".toast.held")) return;      // about to be pressed
    const typed = typedAt(), cards = boxes(CARDS);
    if (box.classList.contains("up") && !over(box.getBoundingClientRect(), typed)) return;
    box.classList.remove("up");
    const low = box.getBoundingClientRect();
    const onTyped = over(low, typed);
    if (!onTyped && !cards.some((r) => over(low, r))) return;
    const there = [...cards, ...boxes(LINES)];
    let top = Math.round(Math.max(shownTop(), ...boxes(".topbar, .subbar").map((r) => r.bottom))) + 12;
    box.classList.add("up");
    for (let i = 0; i < 5; i++) {
      box.style.setProperty("--up", `${top}px`);
      const high = box.getBoundingClientRect(), on = there.find((r) => over(high, r));
      if (on) { top = Math.ceil(on.bottom) + 8; continue; }
      if (high.bottom < shownBottom() * 0.6 && !over(high, typed)) return;
      break;
    }
    if (!onTyped) box.classList.remove("up");
    else box.style.setProperty("--up", `${Math.round(shownTop()) + 12}px`);
  };
  look();
  if (!clearing) { clearing = setInterval(look, 200); clearing.unref?.(); }      // (in a test's pretend page it holds nothing up)
}
