// The keyboard on a dashboard's page, around its frame (the frame's own part is dash-read.js): F6 goes round the areas, and
// what had the focus has it again after a panel was drawn anew or closed.

import { openDialogOrMenu } from "./ui.js";
import { pressed, keyList, readKey, singleKeys, IS_MAC } from "./keys.js";
import { shown, canFocus } from "./keyboard.js";

const CONTROL = "a[href], button, input, select, textarea, [tabindex], [contenteditable]";
const all = (root, s) => [...root.querySelectorAll(s)];

// The dashboard's list as the frame reads it, so that a press in there does what it does out here, and the browser's own
// use of it is kept from happening too.
export const frameKeys = (readOnly) => ({ mac: IS_MAC, list: keyList("data", { readOnly }).flatMap(([, rows]) => rows.map(([id, , ...keys]) => [id, ...keys.map(readKey).filter((k) => singleKeys() || !k.single)])) });

// frame(): the frame on show. into(): puts the focus in it, where it was. Returns next(1 | -1).
export function initAreas({ frame, into }) {
  const AREAS = [".topbar, .subbar", ".dx-version", "#dash-stage iframe", ".dx-panel", ".dx-card", "#toolbar", "#chat-panel"], FRAME = 2;
  const been = new Map();          // area -> where the focus was in it
  const areaOf = (el) => AREAS.findIndex((s) => el?.closest?.(s));
  const controls = (i) => all(document, AREAS[i]).filter(shown).flatMap((r) => [...(r.getAttribute("tabindex") === "-1" ? [r] : []), ...all(r, CONTROL)]).filter(canFocus);
  document.addEventListener("focusin", (e) => { const i = areaOf(e.target); if (i >= 0) been.set(i, e.target); });
  function enter(i) {
    if (i === FRAME) { if (!frame()) return false; into(); return true; }
    const list = controls(i), to = list.includes(been.get(i)) ? been.get(i) : list.find((x) => x.getAttribute("tabindex") !== "-1") || list[0];
    to?.focus();
    return !!to;
  }
  function next(d) {
    const here = areaOf(document.activeElement), from = here < 0 ? FRAME : here;
    for (let n = here < 0 && d > 0 ? 0 : 1; n <= AREAS.length; n++) if (enter((from + d * n + AREAS.length * n) % AREAS.length)) return;
  }
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || openDialogOrMenu()) return;
    const is = pressed("data", e);
    if (!is.has("area") && !is.has("areaBack")) return;
    e.preventDefault();
    next(is.has("area") ? 1 : -1);
  }, true);       // (a card and a field keep their keys to themselves; F6 leaves them all the same)
  return next;
}

// draw() writes root's markup again: the control that had the focus has it after, by what it does (its data-…, its name),
// else the one before() names, else root itself.
const NAMES = ["data-id", "data-a", "data-f", "data-k", "data-go", "data-look", "data-ap", "data-tw", "data-format", "data-ver", "aria-label"];
export function keepFocus(root, draw, before = () => null) {
  const el = root.contains(document.activeElement) ? document.activeElement : null;
  const key = el && el !== root ? NAMES.filter((n) => el.hasAttribute(n)).map((n) => [n, el.getAttribute(n)]) : [];
  const list = root.querySelector(".dp-list"), top = list?.scrollTop;
  const at = el ? all(root, el.localName).indexOf(el) : -1, start = el?.selectionStart, end = el?.selectionEnd;
  draw();
  const now = root.querySelector(".dp-list");
  if (top && now && now !== list) now.scrollTop = top;
  if (!el || (el.isConnected && root.contains(el))) return;
  const same = all(root, el.localName).filter((x) => key.length && !x.disabled && x.getAttribute(key[0][0]) === key[0][1]);
  const to = before() || same.find((x) => key.every(([n, v]) => x.getAttribute(n) === v)) || same[0] || (key.length || at < 0 ? null : all(root, el.localName)[at]) || root;
  to.focus({ preventScroll: true });
  if (to !== root && typeof start === "number") try { to.setSelectionRange(start, end); } catch {}
}

// The arrows go along a row of choices (radios, tabs); the one that is picked is the stop.
export function alongChoices(root) {
  root.addEventListener("keydown", (e) => {
    const on = e.target.closest?.("[role=radio], [role=tab]"), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!on || !d) return;
    const list = all(on.parentElement, "[role=radio], [role=tab]"), to = list[(list.indexOf(on) + d + list.length) % list.length];
    e.preventDefault();
    to.focus();
    to.click();
  });
}
