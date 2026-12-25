// OpenRender find (⌘F): a small bar that finds words on every page, in a design's titles, notes and boards
// (their files, read as text) or in a whiteboard's items, steps through what it found and shows each one, on its
// page; the count says which page a match is on.
//
// source: {search(q, opts) -> Promise<[{label, pageName?, go()}]>, replace?(q, words, all, hit, opts) -> how many,
// opened?(): the bar is about to show (a sheet keeps the cells selected then, for "Selection"), placeholder?,
// after?(h, hit): whether a match comes after the one just replaced (a match may have box(): where it is on the screen), setup?: {scopes: [[key, label]], toggles: [[key,
// label]]}: where to look and how, in a row of their own (opts: {scope, <toggle>: true})}
// open(q, {score?, tries?}): opened for words already known (a search that led here): they're typed in, and the match
// shown is the one score(hit) rates highest. tries: look again this often, for a page still drawing its words.

import { icon } from "./ui.js";
import { K } from "./keys.js";

export function initFind(source) {
  const F = { el: null, hits: [], i: -1, q: "", seq: 0, opts: { scope: source.setup?.scopes?.[0]?.[0] } };

  // A phone's keyboard stays down until the box is tapped, when the words came with the link.
  const quiet = () => F.led && matchMedia("(hover: none) and (pointer: coarse)").matches;

  async function open(q = null, { score = null, tries = 1, replace = false } = {}) {
    F.led = q != null;
    if (!F.el) { source.opened?.(); build(); }
    else if (q == null) { F.el.querySelector("input").select(); F.el.querySelector("input").focus(); }
    if (replace && source.replace) { toggleReplace(true); F.el.querySelector("input").focus(); }
    if (q == null) return;
    F.el.querySelector("input").value = q;
    for (let i = 0; i < tries; i++) {
      await run(q, false, 0, true);
      if (F.hits.length || !F.el || F.q !== q) break;
      if (i + 1 < tries) await new Promise((r) => setTimeout(r, 400));
    }
    if (!F.el || F.q !== q) return;
    // Words this page has but can't show (a file behind a dashboard): no bar that says there are none.
    if (!F.hits.length) { close(); return; }
    let best = 0;
    if (score) F.hits.forEach((h, i) => { if (score(h) > score(F.hits[best])) best = i; });
    F.i = best - 1;
    step(1);
  }

  function build() {
    const el = document.createElement("div");
    el.id = "find-bar";
    el.setAttribute("role", "search");
    el.innerHTML = `<span class="fic">${icon("search", 15)}</span><input type="search" placeholder="${source.placeholder || "Find on every page"}" aria-label="${source.placeholder || "Find on every page"}" spellcheck="false">
      <span class="count" aria-live="polite"></span>
      <button type="button" class="icon-btn" data-f="prev" aria-label="Previous" data-tip="Previous  ${K("⇧↵")}">${icon("up", 15)}</button>
      <button type="button" class="icon-btn" data-f="next" aria-label="Next" data-tip="Next  ↵">${icon("down", 15)}</button>
      ${source.replace ? `<button type="button" class="icon-btn" data-f="more" aria-label="Replace" aria-expanded="false" data-tip="Replace">${icon("edit", 15)}</button>` : ""}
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
      // ⌘G and ⇧⌘G step through the matches, as Enter and ⇧Enter do (Google Docs, Word, every Mac app).
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") { e.preventDefault(); if (F.q !== input.value) run(input.value, true); else step(e.shiftKey ? -1 : 1); }
      // With Replace open, Tab goes from what to find to what to put instead, as in every find and replace.
      const with_ = F.el?.classList.contains("with-replace") && F.el.querySelector(".rrow input");
      if (e.key === "Tab" && !e.shiftKey && with_) { e.preventDefault(); with_.focus(); with_.select(); }
    });
    el.addEventListener("click", (e) => {
      const f = e.target.closest("[data-f]")?.dataset.f;
      if (f === "prev") step(-1);
      if (f === "next") step(1);
      if (f === "close") close();
      if (f === "more") toggleReplace();
      if (f === "one") replace(false);
      if (f === "all") replace(true);
    });
    if (source.setup) {
      const row = document.createElement("div");
      row.className = "orow";
      // (no choice of where to look when there's one place: only the toggles)
      row.innerHTML = (source.setup.scopes?.length ? `<select aria-label="Where to look">${source.setup.scopes.map(([k, t]) => `<option value="${k}"${k === F.opts.scope ? " selected" : ""}>${t}</option>`).join("")}</select>` : "")
        + (source.setup.toggles || []).map(([k, t]) => `<button type="button" class="otog" data-o="${k}" aria-pressed="${!!F.opts[k]}">${t}</button>`).join("");
      el.append(row);
      const again = () => run(input.value);
      row.querySelector("select")?.addEventListener("change", (e) => { F.opts.scope = e.target.value; again(); });
      row.addEventListener("click", (e) => { const b = e.target.closest("[data-o]"); if (!b) return; F.opts[b.dataset.o] = !F.opts[b.dataset.o]; b.setAttribute("aria-pressed", String(F.opts[b.dataset.o])); again(); });
      row.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } });
      el.classList.add("with-options");
    }
    input.addEventListener("pointerdown", () => { F.led = false; });
    room();
    if (!quiet()) input.focus();
  }
  // How high the bar is, for a sheet on a phone to begin under it (sheet.css): it lay over the first rows, and a small
  // list was all under it.
  const room = () => document.body.style.setProperty("--find-room", F.el ? `${(F.el.offsetHeight || 0) + 14}px` : "0px");
  // And elsewhere the bar steps aside when it lies over what was found (box(): where a sheet's cell is on the screen).
  function aside(hit) {
    F.el?.classList.remove("aside");
    const at = hit?.box?.(), b = at && F.el?.getBoundingClientRect();
    if (b && at.left < b.right && at.right > b.left && at.top < b.bottom && at.bottom > b.top) F.el.classList.add("aside");
  }

  // Replace (a doc's words): a second row under the find box. Replace changes the match shown and goes to the next;
  // All changes every match at once (one Undo).
  function toggleReplace(show = !F.el.classList.contains("with-replace")) {
    F.el.classList.toggle("with-replace", show);
    F.el.querySelector('[data-f="more"]').setAttribute("aria-expanded", String(show));
    let row = F.el.querySelector(".rrow");
    if (show && !row) {
      row = document.createElement("div");
      row.className = "rrow";
      row.innerHTML = `<span class="fic"></span><input type="text" placeholder="Replace with" aria-label="Replace with" spellcheck="false">
        <button type="button" class="rbtn" data-f="one" data-tip="Replace this one  ↵">Replace</button><button type="button" class="rbtn" data-f="all" data-tip="Replace every match">All</button>`;
      F.el.append(row);
      row.querySelector("input").addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); replace(e.metaKey || e.ctrlKey); }
        if (e.key === "Escape") { e.preventDefault(); close(); }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); F.el.querySelector("input").select(); F.el.querySelector("input").focus(); }
        if (e.key === "Tab" && e.shiftKey && F.el) { e.preventDefault(); F.el.querySelector("input").focus(); }
      });
    }
    if (row) row.hidden = !show;
    room();
    if (show) row.querySelector("input").focus();
  }

  async function replace(all) {
    // What's typed, spaces and all ("very " then nothing takes the word and its space).
    const q = F.el?.querySelector("input")?.value ?? "";
    const w = F.el?.querySelector(".rrow input")?.value ?? "";
    if (!q.trim()) return;
    if (q.trim() !== F.q.trim()) { await run(q); if (!all) return; }
    const hit = F.hits[F.i];
    // (After All nothing is shown: Replace first goes to the next match left.)
    if (!all && !hit) { if (F.hits.length) step(1); return; }
    let n = 0;
    try { n = await source.replace(q, w, all, hit, F.opts); } catch (e) { console.error(e); }
    // Refused (read-only, suggesting): the matches stay as they were.
    if (n == null) return;
    if (all) {
      // Every match on screen changed: stay here (the ones left are in other tabs), say how many.
      await run(q, false, 0, true);
      count(n ? `Replaced ${n}` : "No matches here");
    } else if (!n) {
      // Can't be replaced where it is (a table, a picture's words): on to the next one.
      step(1);
    } else {
      // On to the next match after the new words, in the same place in the doc (not the same number in the list:
      // the new words may match too, and another tab's matches come first once it's open).
      await run(q, false, 0, true);
      const end = hit.at + w.length;
      let k = source.after ? F.hits.findIndex((h) => source.after(h, hit)) : F.hits.findIndex((h) => h.tab === hit.tab && (h.bi > hit.bi || (h.bi === hit.bi && h.at >= end)));
      if (k < 0 && !source.after) k = F.hits.findIndex((h) => h.tab !== hit.tab);
      if (k < 0) k = F.hits.length ? 0 : -1;
      if (k >= 0) { F.i = k - 1; step(1); }
    }
    F.el?.querySelector(".rrow input")?.focus({ preventScroll: true });
  }

  function close() {
    // A doc puts its caret on the match it was showing, so writing goes on there.
    const hit = F.hits[F.i];
    if (hit?.land) hit.land(); else { hit?.clear?.(); source.closed?.(); }
    F.el?.remove();
    F.el = null;
    room();
    F.hits = [];
    F.i = -1;
    F.q = "";
  }

  async function run(q, go = false, from = 0, quiet = false) {
    F.q = q;
    F.hits[F.i]?.clear?.();
    const seq = ++F.seq;
    if (!q.trim()) { F.hits = []; F.i = -1; count(); return; }
    count("…");
    let hits = [];
    try { hits = await source.search(source.setup ? q : q.trim(), F.opts); } catch {}
    if (seq !== F.seq || !F.el) return;
    F.hits = hits;
    F.i = -1;
    count();
    if (hits.length && !quiet) { F.i = Math.min(from, hits.length) - 1; step(1); }
  }

  function step(d) {
    if (!F.hits.length) return;
    F.i = (F.i + d + F.hits.length) % F.hits.length;
    count();
    try { F.hits[F.i].go(); aside(F.hits[F.i]); } catch (e) { console.error(e); }
    if (!quiet()) F.el?.querySelector("input")?.focus({ preventScroll: true });
    // On a phone, showing the match (words selected in a doc) mustn't leave the focus there: that raises the keyboard
    // over the match. It stays marked.
    else { const a = document.activeElement; if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))) a.blur(); }
  }

  function count(text) {
    const c = F.el?.querySelector(".count");
    if (!c) return;
    const hit = F.hits[F.i];
    c.textContent = text ?? (F.q.trim() ? (F.hits.length ? `${(F.i + 1).toLocaleString("en-US")} of ${(F.hits.total || F.hits.length).toLocaleString("en-US")}${hit?.pageName ? ` · ${hit.pageName}` : ""}` : "No matches") : "");
    c.title = hit ? `${hit.pageName ? `${hit.pageName}: ` : ""}${hit.label || ""}` : "";
  }

  return { open, close, get isOpen() { return !!F.el; } };
}

export { boardWords } from "./board-source.js";
