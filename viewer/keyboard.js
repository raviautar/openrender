// Designs, slides, whiteboards and animations by keyboard alone: one model for the four.
//
// F6 and Shift+F6 go round the areas of the page (the top bar, the slides, the stage, the bar of what is selected, the
// notes, the panel, the tools, comments, chat), each time back to where you were in it; Escape in a bar goes to the stage.
// On the stage, Tab and Shift+Tab go along what is there in reading order, Return goes in, Shift+Return (or Escape, which
// the page handles) goes out, Shift+F10 opens the menu of what is selected and Option+arrow changes its order. Past the
// last thing Tab leaves the stage, and inside a slide or an artboard Escape does, so nobody is held anywhere.
// Keys typed into words are never taken, only F6 is.
//
// host: {
//   kind, stage, off()                  true while the page isn't the editor (playing, presenting, an old version)
//   typing()                            words are being typed inside a board
//   level() -> {items, at, round}       the things Tab goes along, which is selected (-1: none), and whether the end
//                                       leads back to the start; null: Tab isn't the stage's. These may be promises:
//   pick(item), into(), up()            up() and into() say whether there was anywhere to go
//   menu(), order(dir), comment()       dir: -1 for left and up, 1 for right and down; comment() on what is selected
//   strip?() -> bool                    the focus is on a slide in the strip
//   holds()                             something is selected
//   tell(), quiet()                     see createSpeaker in walk.js
// }

import { say, openDialogOrMenu } from "./ui.js";
import { pressed } from "./keys.js";
import { createSpeaker } from "./walk.js";

const AREAS = [".topbar, .subbar", "#slide-strip", "#stage, .mo-view", "#float-bar, #el-bar", "#slide-notes, .mo-time", "#side-panel, .mo-props", "#toolbar, #zoom, .wb-pop, .mo-bar", ".c-card", "#comments-panel", "#chat-panel", "#slide-grid", ".deck-imported, .deck-from-doc"];
const OWN = [3, AREAS.length - 1];      // areas that stand on the stage and are areas of their own: the bars, a deck's import line
const POPS = ".pop, .wb-pop, .layout-pop, #zoom-menu";
const BARS = "#toolbar, #float-bar, #el-bar";
const CONTROL = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";

export const shown = (el) => !!el?.isConnected && !el.closest("[hidden]") && (!el.getClientRects || el.getClientRects().length > 0);
export const canFocus = (el) => shown(el) && !el.disabled && el.getAttribute("type") !== "hidden" && el.getAttribute("contenteditable") !== "false";
const tabbable = (el) => canFocus(el) && el.getAttribute("tabindex") !== "-1";
const inText = (t) => !!t?.closest?.("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select, [contenteditable]:not([contenteditable=false])");

export function initKeyboard(host) {
  const { stage, kind } = host;
  stage.setAttribute("role", "application");
  // What a screen reader says after the stage's name, so landing on it with Tab says how to get about in it.
  const HOW = { design: "artboard or note", whiteboard: "section or item" };
  if (HOW[kind] && !stage.hasAttribute("aria-description")) stage.setAttribute("aria-description", `Tab goes from one ${HOW[kind]} to the next, Return goes into it, Shift+Return comes back out. Question mark lists every key.`);
  const all = (root, s) => [...root.querySelectorAll(s)];

  // ---------- areas

  const areaOf = (el) => {
    const own = OWN.find((i) => el?.closest?.(AREAS[i]));
    return own ?? AREAS.findIndex((s) => el?.closest?.(s));
  };
  const controls = (i) => (i === 2 ? [stage] : all(document, AREAS[i]).filter(shown).flatMap((r) => all(r, CONTROL)).filter(canFocus));
  const been = new Map();          // area -> where the focus was in it
  const opener = new WeakMap();    // a panel, a card, a pop-over -> what had the focus when it was entered
  const holder = (el) => el?.closest?.(`.menu, ${POPS}, .c-card, aside`) || null;
  let last = null, keyed = false;

  document.addEventListener("focusin", (e) => {
    const el = e.target, i = areaOf(el);
    if (i >= 0) been.set(i, el);
    const h = holder(el);
    if (h && last && !h.contains(last)) opener.set(h, last);
    const bar = el.closest?.(BARS);
    if (bar && el.matches("button")) rove(bar, el);
    last = el;
  });
  document.addEventListener("pointerdown", () => { keyed = false; document.body.classList.remove("by-keys"); stage.removeAttribute("data-ring"); keyFrom = null; }, true);
  // The stage's ring says where Tab or F6 landed: it shows when a key brings the focus to the stage from somewhere
  // else, and goes once a key is pressed on the stage (Tab there goes from sticky to sticky, the focus staying or
  // coming back), so nobody who only works the canvas sees a blue edge.
  let keyFrom = null;
  (document.defaultView || document).addEventListener("keydown", () => {
    keyFrom = document.activeElement;
    if (keyFrom === stage) stage.removeAttribute("data-ring");
  }, true);
  stage.addEventListener("focusin", (e) => {
    if (e.target === stage && document.body.classList.contains("by-keys") && keyFrom && !stage.contains(keyFrom) && !stage.contains(e.relatedTarget)) stage.setAttribute("data-ring", "");
  });
  stage.addEventListener("focusout", (e) => { if (e.target === stage) stage.removeAttribute("data-ring"); });

  function enterArea(i) {
    const list = controls(i), was = been.get(i);
    const first = i === 1 ? list.find((x) => x.closest(".strip-item.on")) : list.find((x) => x.matches('[aria-selected="true"], [aria-pressed="true"][data-tool]'));
    const to = (was && list.includes(was) ? was : null) || (i === 1 || i === 5 || i === 6 ? first : null) || list.find(tabbable) || list[0];
    to?.focus({ preventScroll: i === 2 });
    if (i === 2) speaker.update();
    return !!to;
  }
  function nextArea(d) {
    const here = areaOf(document.activeElement), from = here < 0 ? 2 : here;
    for (let n = 1; n <= AREAS.length; n++) {
      const i = (from + d * n + AREAS.length * n) % AREAS.length;
      if (i === from) return;
      if ((i !== 2 || shown(stage)) && controls(i).length && enterArea(i)) return;
    }
  }

  // Tab from the stage, when there is nothing more to go along on it: the bar of what is selected, then what comes after
  // the stage on the page; back, what comes before it.
  function leave(d) {
    const list = all(document, CONTROL).filter((el) => tabbable(el) && el !== stage && !el.closest("#labels, #world"));
    const bar = list.filter((el) => stage.contains(el));
    const after = (el) => !stage.contains(el) && !!(stage.compareDocumentPosition(el) & 4);
    const to = d > 0 ? bar[0] || list.find(after) || list[0] : list.filter((el) => !stage.contains(el) && !after(el)).at(-1) || list.at(-1);
    to?.focus();
  }

  // ---------- a bar of buttons is one stop for Tab; the arrows go along it

  function rove(bar, on) { for (const b of all(bar, "button")) b.setAttribute("tabindex", b === on ? "0" : "-1"); }
  function along(list, e, across = true) {
    const i = list.indexOf(document.activeElement), n = list.length;
    const d = { ArrowRight: across ? 1 : 0, ArrowDown: 1, ArrowLeft: across ? -1 : 0, ArrowUp: -1 }[e.key];
    const to = d ? (i + d + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0 || !n) return false;
    list[to].focus();
    return true;
  }

  // ---------- the focus comes back

  // What had the focus went away (a card closed, a menu's row was chosen, the bar was drawn again): back to where it was
  // opened from, else to the stage, never to nowhere. Only for someone on the keyboard; a mouse's focus is the page's.
  function back() {
    if (!keyed || !last || document.activeElement !== document.body || (shown(last) && last !== document.body)) return;
    if (openDialogOrMenu()) return;
    const gone = last, i = areaOf(gone);
    last = null;
    const from = opener.get(holder(gone));
    // The bar over a selection is drawn anew after each change: the same button of the new one.
    const again = i === 3 && gone.dataset?.b ? all(document, AREAS[3]).filter(shown).flatMap((b) => all(b, "button")).find((b) => b.dataset.b === gone.dataset.b) : null;
    // So is the panel: the same layer of the new list.
    const row = from && !from.isConnected && from.dataset?.key ? all(document, '[role="treeitem"]').find((x) => x.dataset.key === from.dataset.key) : null;
    const to = again || row || (shown(from) && canFocus(from) ? from : shown(stage) ? stage : null);
    to?.focus({ preventScroll: true });
  }
  if (typeof MutationObserver === "function") new MutationObserver(back).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });

  // ---------- along the things on the stage, one press after another

  const speaker = createSpeaker({ tell: host.tell, say, quiet: host.quiet });
  let line = Promise.resolve(), waiting = 0, clicks = 0;
  document.addEventListener("pointerdown", () => { clicks++; }, true);
  const inTurn = (fn) => {
    waiting++;
    line = line.then(() => (host.off() || host.typing() ? null : fn())).catch((e) => console.error(e)).finally(() => { waiting--; speaker.update(); });
    return line;
  };
  async function step(d) {
    const was = clicks, l = await host.level();
    if (was !== clicks) return;       // someone clicked meanwhile: what they clicked stays
    if (!l?.items.length) { leave(d); return; }
    let to = l.at < 0 ? (d > 0 ? 0 : -1) : l.at + d;
    if (l.round) to = (to + l.items.length) % l.items.length;
    if (to < 0 && l.at >= 0) { await host.up(); return; }        // before the first: nothing selected, and from there out
    if (to < 0 || to >= l.items.length) { leave(d); return; }
    await host.pick(l.items[to]);
  }

  const again = new WeakSet();      // presses that waited their turn

  async function chosen(key) {
    const row = () => all(document, '[role="tree"] [role="treeitem"]').find((x) => x.dataset.key === key);
    const on = () => row()?.getAttribute("aria-selected") === "true";
    if (!on()) row()?.click();
    for (let n = 0; n < 40 && !on(); n++) await new Promise((r) => setTimeout(r, 25));
    return on();
  }

  document.addEventListener("keydown", (e) => {
    keyed = true;
    if (e.key === "Tab" || e.key === "F6") document.body.classList.add("by-keys");
    if (e.isComposing || host.off() || openDialogOrMenu()) return;
    const t = e.target, ae = document.activeElement, is = pressed(kind, e);
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const pop = ae?.closest?.(POPS);
    if (is.has("area") || is.has("areaBack")) {
      if (pop && !pop.matches(".wb-pop")) return;       // Escape closes it first
      take();
      nextArea(is.has("area") ? 1 : -1);
      return;
    }
    if (inText(t)) return;
    if (pop) {
      const list = all(pop, CONTROL).filter(canFocus);
      if (e.key === "Tab") { take(); list[(list.indexOf(ae) + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus(); return; }
      if (ae.matches("input, select")) return;
      if (along(list, e)) { take(); return; }
      // The design behind it doesn't get the rest (Delete, a letter).
      if (!["Escape", "Enter", " "].includes(e.key) && !e.metaKey && !e.ctrlKey) e.stopImmediatePropagation();
      return;
    }
    const bar = ae?.closest?.(BARS);
    const byKeys = document.body.classList.contains("by-keys");     // not someone who clicked that button and goes on
    if (bar && byKeys && ae.matches("button") && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      if (e.key === "ArrowDown" && ae.hasAttribute("aria-haspopup")) { take(); ae.click(); return; }
      if (along(all(bar, "button").filter(canFocus), e)) { take(); return; }
    }
    const i = areaOf(ae), strip = !!host.strip?.();
    const commenting = stage.classList.contains("commenting");
    if (e.key === "Escape" && byKeys && !commenting && !document.querySelector(".c-card") && (i === 0 || i === 1 || i === 3 || i === 6) && !document.querySelector("#page-list:not([hidden])")) {
      take();
      stage.focus({ preventScroll: true });
      return;
    }
    // A layer of the panel: its menu, and its order. It is selected first, when it isn't what is selected.
    const layer = ae?.closest?.('[role="tree"] [role="treeitem"]');
    if (layer && (is.has("menu") || e.key === "ContextMenu" || is.has("order"))) {
      const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1, menu = !is.has("order");
      take();
      menuKey = e.key === "ContextMenu";
      inTurn(async () => { if (await chosen(layer.dataset.key)) await (menu ? host.menu() : host.order(d)); });
      return;
    }
    const onStage = ae === stage, nowhere = !ae || ae === document.body || (!!layer && !byKeys);      // (a clicked layer)
    if (!onStage && !nowhere && !strip) return;
    if (host.typing()) return;
    // Right after a Tab that an artboard still has to answer: a Delete, an arrow or a letter is for what Tab goes to.
    if (waiting && !again.has(e) && !e.metaKey && !e.ctrlKey && (/^(Delete|Backspace|Arrow)/.test(e.key) || (e.key.length === 1 && e.key !== " ")) && !is.has("order")) {
      take();
      const { key, code, shiftKey, altKey } = e;
      line = line.then(() => {
        const ev = new KeyboardEvent("keydown", { key, code, shiftKey, altKey, bubbles: true, cancelable: true });
        again.add(ev);
        (document.activeElement || document.body).dispatchEvent(ev);
      }).catch((x) => console.error(x));
      return;
    }
    speaker.update();             // (what the page's own keys change of the selection: ⌘A, a nudge, Delete)
    if (is.has("menu") || e.key === "ContextMenu") { take(); menuKey = e.key === "ContextMenu"; inTurn(host.menu); return; }
    if (is.has("order")) { take(); inTurn(() => host.order(e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1)); return; }
    if (is.has("next") || is.has("prev")) {
      // In the strip, and before anything on the page has been gone to, Tab is the browser's.
      if (strip || (nowhere && !waiting && !host.holds())) return;
      take();
      inTurn(() => step(is.has("next") ? 1 : -1));
      return;
    }
    if (is.has("in") && !strip) { take(); inTurn(async () => { if (commenting && await host.comment()) return; if (!(await host.into())) speaker.note("Nothing to go into"); }); return; }
    if (is.has("in")) { take(); inTurn(host.into); return; }
    if (is.has("up") && e.key === "Enter") { take(); inTurn(host.up); }
  }, true);
  // The Menu key of a Windows keyboard also sends its own event when it is let go.
  let menuKey = false;
  document.addEventListener("contextmenu", (e) => { if (menuKey) { menuKey = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener("pointerdown", () => { menuKey = false; }, true);

  return { speaker, nextArea, leave, idle: () => line };
}
