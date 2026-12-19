// A doc's own keys, next to the editor's (undo, bold, lists, headings): fold a section, F6 to the toolbar and back,
// the keyboard shortcuts list, and a few more ways to write. keys.js holds the list people see.

import { openShortcuts, singleKeys } from "./keys.js";
import { TEXT_TYPES, LIST_TYPES } from "./doc-md.js";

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

export function initDocKeys({ E, bars, page }) {
  const shown = (el) => !!el && !el.hidden && getComputedStyle(el).display !== "none";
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

  // F6: the text bar when words are picked; what can be done with the table or the chart the caret is on; else the bar at
  // the bottom.
  function toToolbar() {
    if (shown(bars.bar)) { enter(bars.bar); return; }
    const sel = E.getSel(), on = page.art?.picked?.() || (sel?.a.cell ? sel.a.bid : null);
    if (on && !page.readOnly()) {
      bars.blockMenu(on, E.els.get(on));
      document.querySelector(".menu button")?.focus();
      menu = true;
      return;
    }
    if (shown(bars.dock)) { bars.dock.classList.remove("tucked"); enter(bars.dock); }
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
    if ((e.key === "F6" && !e.shiftKey && !e.altKey) || (e.key === "F10" && e.altKey && !mod)) {
      if (typing(t) && !E.root.contains(t)) return;       // a comment or the title being written
      e.preventDefault();
      if (toolbars().some((b) => b.contains(document.activeElement))) back(); else if (!document.querySelector(".menu")) toToolbar();
      return;
    }
    if (menu && (e.key === "Escape" || e.key === "Enter")) { menu = false; if (e.key === "Escape") setTimeout(back); return; }
    if (document.querySelector(".menu")) return;           // the open menu has the keys
    const bar = toolbars().find((b) => b.contains(t));
    if (bar) onBar(e, bar);
  }
  document.addEventListener("keydown", onDown, true);

  // While the caret is in the text (the editor asks before its own keys).
  function key(e) {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    const take = () => { e.preventDefault(); return true; };
    if (mod && e.altKey && e.key === "Enter") { fold(); return take(); }
    if (e.altKey && !mod && !e.shiftKey && e.key === "Enter") {
      const link = E.state()?.link;
      if (!link) return false;
      bars.openLink(link);
      return take();
    }
    const edit = (what, fn) => { if (page.suggesting()) page.toast(`Switch to Editing to ${what}`); else fn(); return take(); };
    if (mod && e.shiftKey && !e.altKey && k === "s") return edit("change the style", () => E.toggleMark("s"));
    if (mod && e.shiftKey && !e.altKey && k === "b") return edit("change the kind of line", () => E.setType("quote"));
    if (mod && e.altKey && !e.shiftKey && e.code === "KeyC") return edit("add or change blocks", () => bars.run("code"));
    if (mod && !e.shiftKey && !e.altKey && (k === "]" || k === "[")) {
      const sel = E.getSel(), b = sel && E.byId(sel.a.bid);
      // Never the browser's Back while writing.
      if (!b || !TEXT_TYPES.includes(b.type)) return take();
      return edit("indent", () => { if (LIST_TYPES.includes(b.type) || b.indent) E.indent(k === "]" ? 1 : -1); });
    }
    return false;
  }

  return { key, list, fold, toToolbar, destroy() { document.removeEventListener("keydown", onDown, true); } };
}
