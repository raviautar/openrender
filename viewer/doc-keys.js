// A doc's own keys, next to the editor's (undo, bold, lists, headings): fold a section, F6 and Shift+F6 round the parts of
// the page, the last row or column change again, the keyboard shortcuts list, and a few more ways to write. keys.js holds
// the list people see.

import { openShortcuts, singleKeys } from "./keys.js";
import { closeMenu, menuOpen } from "./ui.js";
import { shown, canFocus } from "./keyboard.js";
import { TEXT_TYPES, LIST_TYPES } from "./doc-md.js";
import { onMac } from "./doc-editor.js";

const levelOf = (b) => (/^h[1-6]$/.test(b?.type || "") ? Number(b.type[1]) : 0);

// The heading whose section holds block i: the block itself when it is one, else the nearest above it.
export function headingOver(blocks, i) {
  while (i >= 0 && !levelOf(blocks[i])) i--;
  return i;
}
// Whether a heading has anything under it to fold away.
export function hasSection(blocks, i) {
  const next = blocks[i + 1];
  return !!next && !(levelOf(next) && levelOf(next) <= levelOf(blocks[i]));
}

// The parts of the page F6 goes round, in the order they are in.
const AREAS = [".topbar", ".subbar", ".outline-card, .doc-outline-pinned", ".doc-page", ".doc-textbar", ".doc-margin", ".doc-panel", "#chat-panel", ".doc-dock"];
const TEXT = 3;

export function initDocKeys({ E, bars, page }) {
  const typing = (t) => t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])");
  const toolbars = () => [bars.bar, bars.dock];
  let menu = false;                 // a block's menu opened from the keys: Escape goes back to the text

  // Back in the text, where the caret was.
  function back() {
    const sel = E.getSel();
    E.root.focus({ preventScroll: true });
    if (sel) E.setSel(sel.a, sel.f); else if (!E.restoreSel() && E.blocks[0]) E.caret(E.blocks[0].id, 0);
  }

  // Fold or open the section the caret is in. From inside it the caret goes to the heading, which stays in sight.
  function fold() {
    const at = E.getSel(), i = at ? E.indexOf(at.a.bid) : -1, here = E.blocks[i];
    if (!here) return;
    if (here.type === "toggle") { E.setOpen(here, !E.els.get(here.id)?.classList.contains("open")); return; }
    const h = headingOver(E.blocks, i), b = E.blocks[h];
    if (!b || !hasSection(E.blocks, h)) return;
    if (h !== i) E.caret(b.id, (b.inl || []).reduce((n, r) => n + (r.atom ? 1 : (r.text || "").length), 0));
    E.fold(b);
  }

  // What can be done with the chart or the picture that is picked, or with the table the caret is in. Says whether it opened.
  function ownMenu() {
    const sel = E.getSel(), on = page.art?.picked?.(true) || (sel?.a.cell && !shown(bars.bar) ? sel.a.bid : null);
    if (!on || page.readOnly()) return false;
    bars.blockMenu(on, E.els.get(on));
    document.querySelector(".menu button")?.focus();
    return menu = true;
  }
  // Option+F10: that menu, the text bar when words are picked, else the bar at the bottom.
  function toToolbar() { if (!ownMenu()) enterArea(AREAS.indexOf(".doc-textbar")) || enterArea(AREAS.indexOf(".doc-dock")); }

  // F6 comes back to where you were in each part; in the text that is the caret.
  const been = new Map(), areaOf = (el) => AREAS.findIndex((s) => el?.closest?.(s));
  const onFocus = (e) => { const i = areaOf(e.target); if (i >= 0) been.set(i, e.target); };
  document.addEventListener("focusin", onFocus);
  function enterArea(i) {
    const old = document.querySelector(".doc-version");
    if (i === TEXT) { if (shown(old)) old.focus(); else back(); return true; }
    const list = [...document.querySelectorAll(AREAS[i])].filter(shown).flatMap((r) => [...r.querySelectorAll("a[href], button, input, textarea, select, [tabindex]")]).filter(canFocus);
    const to = [been.get(i), list.find((x) => x.matches(".mcard.on, [aria-selected=true]")), list.find((x) => x.getAttribute("tabindex") !== "-1"), list[0]].find((x) => list.includes(x));
    if (!to) return false;
    const bar = toolbars().find((b) => b.contains(to));
    if (bar) { bar.classList.remove("tucked"); enter(bar, Math.max(0, buttons(bar).indexOf(to))); } else to.focus();
    return true;
  }
  function round(d) {
    const here = areaOf(document.activeElement), n = AREAS.length, from = here < 0 ? TEXT : here;
    for (let k = 1; k < n; k++) if (enterArea((from + d * k + n * k) % n)) return;
  }
  const buttons = (bar) => [...bar.querySelectorAll("button")].filter((b) => shown(b) && !b.disabled);
  function enter(bar, k = 0) {
    const list = buttons(bar);
    list.forEach((b, i) => b.setAttribute("tabindex", i === k ? "0" : "-1"));
    list[k]?.focus();
  }

  function onBar(e, bar) {
    const list = buttons(bar), i = list.indexOf(document.activeElement);
    const to = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to != null) { e.preventDefault(); enter(bar, to); return; }
    if (e.key === "ArrowDown" && list[i]?.hasAttribute("aria-haspopup")) { e.preventDefault(); list[i].click(); return; }
    if (e.key === "Escape" || (e.key === "Tab" && bar === bars.bar)) { e.preventDefault(); e.stopPropagation(); back(); }
  }

  const list = () => {
    const was = document.activeElement, d = openShortcuts("doc", { readOnly: page.readOnly() });
    // Back to the words being written, with the caret where it was.
    d.addEventListener("close", () => { if (was === E.root) back(); });
  };

  function onDown(e) {
    if (e.isComposing || document.querySelector("dialog[open]")) return;
    const mod = e.metaKey || e.ctrlKey, t = e.target;
    if (mod && !e.altKey && (e.key === "/" || (e.code === "Slash" && !e.shiftKey))) { e.preventDefault(); e.stopPropagation(); list(); return; }
    if (e.key === "?" && !mod && !e.altKey && singleKeys() && !typing(t)) { e.preventDefault(); list(); return; }
    if (mod && e.altKey && e.shiftKey && e.code === "KeyM") { e.preventDefault(); e.stopPropagation(); page.hideComments?.(); return; }
    if (e.key === "F6" && !e.altKey) {
      const own = menu && menuOpen();              // pressed again in the menu it opened: on to the next part
      if (menuOpen() && !own) return;
      e.preventDefault();
      if (own) { menu = false; closeMenu(true); } else if (!e.shiftKey && (E.root.contains(document.activeElement) || document.activeElement === document.body) && ownMenu()) return;
      round(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === "F10" && e.altKey && !mod) {
      if (menuOpen() || (typing(t) && !E.root.contains(t))) return;       // a comment or the title being written
      e.preventDefault();
      if (toolbars().some((b) => b.contains(document.activeElement))) back(); else toToolbar();
      return;
    }
    if (menu && (e.key === "Escape" || e.key === "Enter")) { menu = false; if (e.key === "Escape") setTimeout(back); return; }
    if (document.querySelector(".menu")) return;           // the open menu has the keys
    const bar = toolbars().find((b) => b.contains(t));
    if (bar) onBar(e, bar);
    else if (e.key === "Escape" && t.closest?.(".topbar, .subbar, .doc-outline-pinned") && !typing(t)) { e.preventDefault(); back(); }
  }
  document.addEventListener("keydown", onDown, true);

  // The last row or column change once more, where the caret is.
  function again() {
    const at = E.getSel()?.a;
    if (!at?.cell) page.toast("Put the caret in a table to do that again");
    else if (!E.lastTable) page.toast("Add or delete a row or a column first, then this does it again");
    else E.tableAct(at.bid, E.lastTable, at.cell);
  }
  // The date, the dropdown or the footnote mark the caret is next to.
  function chipHere() {
    const sel = E.getSel(), b = sel?.collapsed && !sel.a.cell && E.byId(sel.a.bid);
    let at = 0, n = 0;
    for (const r of b?.inl || []) {
      if (r.atom && (at === sel.a.off || at + 1 === sel.a.off)) return E.els.get(b.id).querySelectorAll(".tx .atom")[n];
      if (r.atom) n++;
      at += r.atom ? 1 : r.text.length;
    }
    return null;
  }

  // While the caret is in the text (the editor asks before its own keys).
  function key(e) {
    const mod = onMac() ? e.metaKey : e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const take = () => { e.preventDefault(); return true; };
    if (mod && e.altKey && e.key === "Enter") { fold(); return take(); }
    if (e.altKey && !mod && !e.shiftKey && e.key === "Enter") {
      const link = E.state()?.link, chip = link ? null : chipHere();
      if (link) bars.openLink(link);
      else if (chip) { chip.click(); document.querySelector(".menu button, .doc-card input")?.focus(); }
      else return false;
      return take();
    }
    if ((e.key === "F4" && !mod && !e.altKey && !e.shiftKey) || (mod && e.altKey && !e.shiftKey && e.code === "KeyY")) { again(); return take(); }
    const edit = (what, fn) => { if (page.suggesting()) page.toast(`Switch to Editing to ${what}`); else fn(); return take(); };
    if (mod && e.shiftKey && !e.altKey && k === "s") return edit("change the style", () => E.toggleMark("s"));
    if (mod && e.shiftKey && !e.altKey && k === "b") return edit("change the kind of line", () => E.setType("quote"));
    if (mod && e.altKey && !e.shiftKey && e.code === "KeyC") return edit("add or change blocks", () => bars.run("code"));
    // ⌘↵ outside a checklist, a toggle and a table: a page break; ⌥⌘F: a footnote at the caret. As in Google Docs and Word.
    if (mod && !e.altKey && !e.shiftKey && e.key === "Enter") {
      const sel = E.getSel(), b = sel && E.byId(sel.a.bid);
      if (b && !sel.a.cell && b.type !== "check" && b.type !== "toggle" && TEXT_TYPES.includes(b.type)) return edit("add or change blocks", () => bars.run("pagebreak"));
    }
    if (mod && e.altKey && !e.shiftKey && e.code === "KeyF") return edit("add or change blocks", () => bars.run("footnote"));
    if (mod && !e.shiftKey && !e.altKey && (k === "]" || k === "[")) {
      const sel = E.getSel(), b = sel && E.byId(sel.a.bid);
      // Never the browser's Back while writing.
      if (!b || !TEXT_TYPES.includes(b.type)) return take();
      return edit("indent", () => { if (LIST_TYPES.includes(b.type) || b.indent) E.indent(k === "]" ? 1 : -1); });
    }
    return false;
  }

  return { key, list, fold, toToolbar, destroy() { document.removeEventListener("keydown", onDown, true); document.removeEventListener("focusin", onFocus); } };
}
