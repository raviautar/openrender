// Full screen for a render's page: a button in the page bar, ⇧⌘F and the ··· menu. The two bars go, the render and its
// tools stay (a sheet keeps its formula bar), and the whole page goes full screen, so menus, dialogs and messages still show
// over it. Where a page can't go full screen (Safari on an iPhone, or a browser that refuses), it fills the window.
// Escape, the key again or the small button at the top ends it, at the place in the render where it began unless the
// person moved on meanwhile. Code renders, animations and decks have their own: the render alone, and Present.

import { icon } from "./ui.js";
import { K, pressed } from "./keys.js";

const SCROLLERS = "#doc-stage, .ds-scroll, .sg-scroll";
const OPEN = ".menu, .sx-pop, .c-card, dialog[open]";      // Escape closes one of these first

export const canFill = (type) => !["slides", "code", "motion"].includes(type);

export function initFullScreen(type) {
  const root = document.documentElement, body = document.body;
  let on = false, filled = false, back = null, places = [], before = null, size = "", exit = null;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "full-btn";
  btn.className = "icon-btn";
  btn.dataset.tipPos = "left";
  btn.innerHTML = icon("fullscreen", 16);
  btn.addEventListener("click", () => toggle());
  document.querySelector("#share-btn").before(btn);
  label();

  function label() {
    const name = on ? "Leave full screen" : "Full screen";
    btn.setAttribute("aria-label", name);
    btn.setAttribute("aria-pressed", String(on));
    btn.dataset.tip = `${name}  ${K("⇧⌘F")}`;
  }

  // Where the render is read now, and back there when nobody scrolled in between: full screen can be wider, and wraps anew.
  // (The browser gives the page its new size before it says so: the places are taken before it is asked, and one that
  // moved with the size alone is no scroll of theirs.)
  const place = () => [...document.querySelectorAll(SCROLLERS)].map((el) => ({ el, top: el.scrollTop, left: el.scrollLeft }));
  const sized = () => `${innerWidth} ${innerHeight}`;
  document.addEventListener("scroll", (e) => {
    const p = on && size === sized() && places.find((x) => x.el === e.target);
    if (p && (p.el.scrollTop !== p.then.top || p.el.scrollLeft !== p.then.left)) p.moved = true;
  }, true);
  function show(want) {
    if (want === on) return;
    on = want;
    if (on) {
      const was = before || place();
      before = null;
      back = document.activeElement;
      body.classList.add("oa-full");
      exit = document.createElement("button");
      exit.type = "button";
      exit.className = "oa-unfull";
      exit.setAttribute("aria-label", "Leave full screen");
      exit.dataset.tip = "Leave full screen  Esc";
      exit.innerHTML = icon("down", 15);
      exit.addEventListener("click", () => leave());
      body.append(exit);
      settled(() => { const now = place(); size = sized(); places = was.map((p) => ({ ...p, then: now.find((n) => n.el === p.el) })).filter((p) => p.then); });
    } else {
      const still = places.filter((p) => !p.moved);
      places = [];
      filled = false;
      body.classList.remove("oa-full");
      exit?.remove();
      exit = null;
      settled(() => { for (const p of still) { p.el.scrollTop = p.top; p.el.scrollLeft = p.left; } });
      // (the button that had it may be gone by now)
      if (back?.isConnected && (!document.activeElement || document.activeElement === body)) back.focus?.({ preventScroll: true });
      back = null;
    }
    label();
    window.dispatchEvent(new Event("resize"));
  }
  // Once the page has its new size.
  function settled(fn) { const was = on; requestAnimationFrame(() => requestAnimationFrame(() => { if (on === was) fn(); })); }

  async function enter() {
    if (on) return;
    before = place();
    if (root.requestFullscreen && document.fullscreenEnabled !== false) {
      try { await root.requestFullscreen(); if (document.fullscreenElement === root) show(true); return; } catch { /* refused: the window, then */ }
    }
    filled = true;
    show(true);
  }
  function leave() {
    if (!on) return;
    if (!filled && document.fullscreenElement) document.exitFullscreen().catch(() => show(false));
    else show(false);
  }
  function toggle() { if (on) leave(); else enter(); }

  // The browser's own Escape ends it too, and a design's Play goes full screen on top of this and comes back to it.
  document.addEventListener("fullscreenchange", () => { if (!filled) show(document.fullscreenElement === root); });
  document.addEventListener("keydown", (e) => {
    if (!pressed(type, e).has("full") || body.classList.contains("vh-viewing")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) toggle();
  }, true);
  // Filling the window, Escape is ours, after whatever it closes first.
  let first = false;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") first = !!document.querySelector(OPEN); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && on && filled && !first && !e.defaultPrevented && !e.isComposing) { e.preventDefault(); leave(); } });
  addEventListener("oa-escape", () => { if (on && filled) leave(); });       // pressed in a dashboard's frame

  return {
    get on() { return on; },
    toggle, enter, leave,
    item: () => ({ label: on ? "Leave full screen" : "Full screen", icon: "fullscreen", hint: K("⇧⌘F"), onSelect: toggle }),
  };
}
