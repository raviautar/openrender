// OpenRender whiteboard page links, in the page: mentions and links drawn in an item's words, the words read
// back from what was typed, and the "@" popover that puts them in (page-refs.js has the stored forms).
//
// Typing "@" in a text, a sticky, a shape or a table cell opens a popover: three tabs, Link, Mention and Card (the
// last one used is remembered), and the pages with their parents, filtered as you type; arrows and Return pick.
// Mention puts a chip in the words, Link the page's name as a link, Card a page card on the board under the item.

import { icon, esc, store, shownBottom } from "./ui.js";
import { parseRefs, hasRefs, mention, pageLink, DELETED } from "./page-refs.js";

const TAB_KEY = "oa-wb-at-tab";
const TABS = [["link", "Link"], ["mention", "Mention"], ["card", "Card"]];
const HEAD = { link: "Link a page", mention: "Mention a page", card: "Add a page card" };

// One ref as an element: a chip (mention) or a link, that a click opens. pageOf(id) -> {name} or null.
export function refEl(seg, pageOf) {
  const p = pageOf(seg.id);
  const el = document.createElement("span");
  el.className = seg.ref === "mention" ? "wb-pref wb-mention" : "wb-pref wb-plink";
  if (!p) el.classList.add("wb-gone");
  el.dataset.pref = seg.id;
  el.dataset.md = seg.ref === "mention" ? mention({ id: seg.id, name: p ? p.name : seg.name }) : pageLink({ id: seg.id, name: p ? p.name : seg.name });
  el.contentEditable = "false";
  el.title = p ? `Open ${p.name}` : "This page was deleted";
  if (seg.ref === "mention") el.innerHTML = `${icon("pages", 13)}<span>${esc(p ? p.name : DELETED)}</span>`;
  else el.textContent = p ? p.name : DELETED;
  return el;
}

// The words into host: text and refs.
export function fillRich(host, text, pageOf) {
  for (const seg of parseRefs(text)) {
    if (seg.ref) host.append(refEl(seg, pageOf));
    else if (seg.text) host.append(document.createTextNode(seg.text));
  }
}

export { hasRefs };

// The words typed in el, with its refs in their stored form; el stays as it is, so typing can go on.
export function readRich(el) {
  let words = "";
  const read = (n) => {
    for (const ch of n.childNodes) {
      if (ch.nodeType === 3) words += ch.data;
      else if (ch.dataset?.md) words += ch.dataset.md;
      else if (ch.tagName === "BR") words += "\n";
      else if (ch.childNodes) read(ch);
    }
  };
  if (el.querySelector("[data-md]")) read(el); else words = el.innerText;
  // The space put after a page picked last is not kept at the end.
  return words.replace(/(\]\(page:[A-Za-z0-9_.-]+\))[ \u00a0]$/, "$1");
}

// A key that is part of a word being composed (Japanese, Chinese, Korean) is the keyboard's: its Enter ends the word,
// not the typing. Safari sends that Enter after the composition ended, as key code 229.
export const composing = (e) => e.isComposing || e.keyCode === 229;

// The "@" popover on an element being typed in. opts: {pages() -> [{id, name, parentName}], onCard(pageId)}.
// Returns {keydown(e) -> true when it took the key, close()}.
export function atMenu(el, opts) {
  let pop = null, at = null, list = [], idx = 0;
  let tab = TABS.some(([k]) => k === store(TAB_KEY)) ? store(TAB_KEY) : "mention";

  // The "@" the caret is after, in the text node it is in, and what was typed since.
  function query() {
    const s = getSelection();
    if (!s.rangeCount || !s.isCollapsed) return null;
    const node = s.anchorNode, off = s.anchorOffset;
    if (!node || node.nodeType !== 3 || !el.contains(node)) return null;
    const before = node.data.slice(0, off);
    const i = before.lastIndexOf("@");
    if (i < 0) return null;
    if (i > 0 && !/\s/.test(before[i - 1])) return null;
    const q = before.slice(i + 1);
    if (q.length > 40 || /\n|\s\s/.test(q)) return null;
    return { node, start: i, end: off, q };
  }

  function update() {
    const found = query();
    if (!found) { close(); return; }
    at = found;
    const needle = at.q.trim().toLowerCase();
    list = opts.pages().filter((p) => !needle || p.name.toLowerCase().includes(needle));
    idx = Math.min(idx, Math.max(0, list.length - 1));
    draw();
  }

  function draw() {
    if (!pop) {
      pop = document.createElement("div");
      pop.className = "wb-pop wb-at";
      pop.setAttribute("role", "dialog");
      pop.setAttribute("aria-label", "Link a page");
      // The words keep the focus: a press here must not end the typing.
      pop.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
      pop.addEventListener("mousedown", (e) => e.preventDefault());
      pop.addEventListener("click", (e) => {
        e.stopPropagation();
        const t = e.target.closest("[data-tab]");
        if (t) { tab = t.dataset.tab; store(TAB_KEY, tab); draw(); return; }
        const r = e.target.closest("[data-i]");
        if (r) pick(Number(r.dataset.i));
      });
      document.body.append(pop);
    }
    pop.innerHTML = `<div class="wb-at-tabs" role="tablist">${TABS.map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${label}</button>`).join("")}</div>
      <div class="wb-at-head">${HEAD[tab]}</div>
      <div class="wb-at-list" role="listbox">${list.length ? list.map((p, i) => `<div class="wb-at-row" role="option" data-i="${i}" aria-selected="${i === idx}">${icon("pages", 15)}<span class="nm"><span>${esc(p.name)}</span>${p.parentName ? `<span class="par">${esc(p.parentName)}</span>` : ""}</span></div>`).join("") : '<div class="wb-at-none">No pages match</div>'}</div>`;
    place();
  }

  function place() {
    if (!pop) return;
    const s = getSelection();
    let r = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
    if (!r || (!r.width && !r.height && !r.left)) r = el.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let x = Math.max(8, Math.min(innerWidth - w - 8, r.left - 12));
    let y = r.top - h - 8;
    if (y < 8 + (window.visualViewport?.offsetTop || 0)) y = r.bottom + 8;
    y = Math.max(8, Math.min(y, shownBottom() - h - 8));      // a phone's keyboard is up
    pop.style.left = x + "px";
    pop.style.top = y + "px";
  }

  function pick(i) {
    const p = list[i];
    if (!p || !at) return;
    const { node, start, end } = at;
    // Take "@words" out; the caret stands where it was.
    const after = node.splitText(end);
    node.data = node.data.slice(0, start);
    const range = document.createRange();
    if (tab === "card") {
      range.setStart(after, 0);
      close();
      setCaret(range);
      opts.onCard?.(p.id);
      return;
    }
    const chip = refEl({ ref: tab === "mention" ? "mention" : "link", id: p.id, name: p.name }, (id) => (id === p.id ? p : null));
    const space = document.createTextNode(after.data.startsWith(" ") ? "" : " ");
    node.parentNode.insertBefore(chip, after);
    node.parentNode.insertBefore(space, after);
    range.setStart(space, space.data.length);
    close();
    setCaret(range);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function setCaret(range) {
    range.collapse(true);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
  }

  function close() {
    pop?.remove();
    pop = null;
    at = null;
  }

  el.addEventListener("input", update);
  el.addEventListener("keyup", (e) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update(); });
  el.addEventListener("blur", () => close());

  return {
    get open() { return !!pop; },
    keydown(e) {
      if (!pop || composing(e)) return false;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (list.length) idx = (idx + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length;
        draw();
      } else if (e.key === "Enter" || e.key === "Tab") {
        if (!list.length) { close(); return e.key === "Enter" ? false : true; }
        pick(idx);
      } else if (e.key === "Escape") close();
      else return false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return true;
    },
    close,
  };
}

// The pages as the popover lists them: every page but `except`, each with its parent's name.
export function pagesForAt(pages, except) {
  const byId = new Map(pages.map((p) => [p.id, p]));
  return pages.filter((p) => p.id !== except).map((p) => ({ id: p.id, name: p.name, parentName: byId.get(p.parent)?.name || "" }));
}
