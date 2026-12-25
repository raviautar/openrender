// One bar on a phone. A laptop's page has two bars at the top: the render's name over a row of buttons. On a phone they
// took an eighth of the screen, so the second one's buttons join the first: Back to Home, the name (over the page it
// shows, on kinds with pages), then the few a phone is used for (Play, Comment, Share) and ···, which also holds the
// rest (Search, Properties, Sources, the timer, the chat, all comments). A sheet keeps its cell and formula row under the bar.
//
// The elements themselves move, so whoever made a button still has it, and they move back when the window stops being
// a phone's (a tablet's split view). The sizes and what hides are in phone-bar.css, under html.one-bar.

import { setMenuExtras } from "./ui.js";

export const PHONE = "(pointer: coarse) and (max-width: 640px), (pointer: coarse) and (max-height: 500px)";

// What waits under ··· on a phone, in this order: [button, words, icon]. A button that opens a menu of its own
// (el.menuItems, ui.js menuButton) gives its rows instead of itself.
const FOLDED = [
  ["#jump-btn", "Search every render", "search"],          // the bar has no room for it (artifact.css); ⌘K has no key here
  ["#panel-btn, #dx-props", "Properties", "sliders"],
  ["#dx-sources", "Sources", "layers"],
  ["#timer-btn", "Timer", "clock"],
  ["#cv-copy", "Copy the code", "copy"],
  ["#cv-full", "Full screen", "fullscreen"],
  ["#comments-more, #dx-comments-more, #ds-comments-more"],
  ["#chat-btn", "Chat with your agent", "sparkle"],
];

// The rows ··· starts with. shown: whether a button is there for this render at all (its own hidden attribute).
export function foldedItems(doc = document, history = null) {
  const out = [];
  // No ⌘Z on a phone, and Edit › Undo is a menu in a menu: with something to undo, it's the first row.
  if (history?.canUndo) out.push({ label: "Undo", icon: "undo", onSelect: () => history.undo() });
  if (history?.canRedo) out.push({ label: "Redo", icon: "redo", onSelect: () => history.redo() });
  if (out.length) out.push("-");
  const app = doc.documentElement.classList.contains("in-app");      // the app has its own comments list
  for (const [sel, label, icon] of FOLDED) {
    if (app && sel.includes("comments")) continue;
    const b = [...doc.querySelectorAll(sel)].find((x) => !x.hidden && !x.closest("[hidden]"));
    if (!b) continue;
    if (!label) { if (b.menuItems) out.push(...b.menuItems().map((r) => (r.checked === false ? { ...r, checked: undefined } : r))); continue; }      // no room kept for a tick that isn't there
    out.push({ label: b.dataset.folded || label, icon, onSelect: () => b.click() });      // (a deck's names what is in it: artifact.js)
  }
  return out;
}

export function initPhoneBar({ win = window, doc = document, sheet = false, history = () => null } = {}) {
  const top = doc.querySelector(".topbar"), sub = doc.querySelector(".subbar");
  if (!top || !sub || !win.matchMedia) return null;
  const q = win.matchMedia(PHONE), root = doc.documentElement;
  const right = sub.querySelector(".right"), pages = sub.querySelector("#pages");
  const name = top.querySelector(".title-wrap"), more = top.querySelector("#more-btn");
  const place = { more: more.nextSibling, sub: sub.nextSibling, pages: pages.parentNode };

  function apply() {
    const on = q.matches;
    if (on === root.classList.contains("one-bar")) return;
    root.classList.toggle("one-bar", on);
    if (on) {
      top.append(sheet ? right : sub, more);
      name.append(pages);
    } else {
      if (sheet) sub.append(right); else top.parentNode.insertBefore(sub, place.sub?.parentNode === top.parentNode ? place.sub : top.nextSibling);
      top.insertBefore(more, place.more?.parentNode === top ? place.more : null);
      place.pages.insertBefore(pages, place.pages.firstChild);
    }
  }
  // On a kind with pages a tap on the name shows them (renaming is under ···).
  name.addEventListener("click", (e) => {
    if (!root.classList.contains("one-bar") || pages.hidden || e.target.closest("#pages, input")) return;
    e.preventDefault();
    e.stopPropagation();
    pages.querySelector("#page-button").click();
  }, true);
  q.addEventListener?.("change", apply);
  apply();
  // On a phone the folded buttons; in any window too narrow for the search button (a phone held with a mouse, a
  // narrow window: artifact.css hides it), still Search every render, first under ···
  setMenuExtras((anchor) => {
    if (anchor?.id !== "more-btn") return null;
    if (root.classList.contains("one-bar")) return foldedItems(doc, history());
    const jump = doc.querySelector("#jump-btn");
    return jump && !jump.hidden && !jump.getClientRects().length ? [{ label: "Search every render", icon: "search", onSelect: () => jump.click() }] : null;
  });
  return { apply };
}
