// OpenRender find (⌘F): a small bar that finds words on every page, in a design's titles, notes and boards
// (their files, read as text) or in a whiteboard's items, steps through what it found and shows each one, on its
// page; the count says which page a match is on.
//
// source: {search(q) -> Promise<[{label, pageName?, go()}]>}

import { icon } from "./ui.js";
import * as B from "./board-source.js";

export function initFind(source) {
  const F = { el: null, hits: [], i: -1, q: "", seq: 0 };

  function open() {
    if (F.el) { F.el.querySelector("input").select(); F.el.querySelector("input").focus(); return; }
    const el = document.createElement("div");
    el.id = "find-bar";
    el.setAttribute("role", "search");
    el.innerHTML = `<span class="fic">${icon("search", 15)}</span><input type="search" placeholder="Find on every page" aria-label="Find on every page" spellcheck="false">
      <span class="count" aria-live="polite"></span>
      <button type="button" class="icon-btn" data-f="prev" aria-label="Previous" data-tip="Previous  ⇧↵">${icon("up", 15)}</button>
      <button type="button" class="icon-btn" data-f="next" aria-label="Next" data-tip="Next  ↵">${icon("down", 15)}</button>
      <button type="button" class="icon-btn" data-f="close" aria-label="Close find" data-tip="Close  Esc">${icon("x", 15)}</button>`;
    document.body.append(el);
    F.el = el;
    const input = el.querySelector("input");
    let timer = null;
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => run(input.value), 160); });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); if (F.q !== input.value) run(input.value, true); else step(e.shiftKey ? -1 : 1); }
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); input.select(); }
    });
    el.addEventListener("click", (e) => {
      const f = e.target.closest("[data-f]")?.dataset.f;
      if (f === "prev") step(-1);
      if (f === "next") step(1);
      if (f === "close") close();
    });
    input.focus();
  }

  function close() {
    // A doc puts its caret on the match it was showing, so writing goes on there.
    const hit = F.hits[F.i];
    if (hit?.land) hit.land(); else hit?.clear?.();
    F.el?.remove();
    F.el = null;
    F.hits = [];
    F.i = -1;
    F.q = "";
  }

  async function run(q, go = false) {
    F.q = q;
    F.hits[F.i]?.clear?.();
    const seq = ++F.seq;
    if (!q.trim()) { F.hits = []; F.i = -1; count(); return; }
    count("…");
    let hits = [];
    try { hits = await source.search(q.trim()); } catch {}
    if (seq !== F.seq || !F.el) return;
    F.hits = hits;
    F.i = -1;
    count();
    if (hits.length && go) step(1);
    else if (hits.length) step(1);
  }

  function step(d) {
    if (!F.hits.length) return;
    F.i = (F.i + d + F.hits.length) % F.hits.length;
    count();
    try { F.hits[F.i].go(); } catch (e) { console.error(e); }
    F.el?.querySelector("input")?.focus({ preventScroll: true });
  }

  function count(text) {
    const c = F.el?.querySelector(".count");
    if (!c) return;
    const hit = F.hits[F.i];
    c.textContent = text ?? (F.q.trim() ? (F.hits.length ? `${F.i + 1} of ${F.hits.length}${hit?.pageName ? ` · ${hit.pageName}` : ""}` : "No matches") : "");
    c.title = hit ? `${hit.pageName ? `${hit.pageName}: ` : ""}${hit.label || ""}` : "";
  }

  return { open, close, get isOpen() { return !!F.el; } };
}

// The words of a board file, element by element: [{src: path, words}] for each element with words of its own.
export function boardWords(text) {
  const root = B.parse(text);
  const out = [];
  const walk = (n, path) => {
    B.kids(n).forEach((k, i) => {
      const p = path.concat(i);
      if (k.tag === "svg") return;
      let own = "";
      for (const c of k.children) if (c.text && !c.raw) own += B.decode(text.slice(c.start, c.end));
      own = own.replace(/\s+/g, " ").trim();
      if (own) out.push({ src: p, words: B.isLeaf(k) ? B.textOf(k, text) : own, tag: k.tag });
      walk(k, p);
    });
  };
  walk(B.bodyOf(root), []);
  return out;
}

