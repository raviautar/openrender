// Editing the chart and diagram blocks of a doc, right under the block: a chart's kind, words and table of numbers, a
// diagram's code. Also picking a block (a click, the arrow keys), what the keys do to it, its size and its menu.
//
// The panel stands over the page, not in the doc's editable words; the block keeps room for it. Everything typed goes
// into the block at once (one undo step for each pause, as with words), and what an agent changes in the block while it
// is open shows here too.
//
// For someone who can't see it: a chart, a diagram or a picture the arrows come to is said, with what Return does. In a doc that
// can only be read, and while suggesting, Return on a chart shows its numbers as a plain table.

import { icon, esc, toast, openMenu, glide, say } from "./ui.js";
import { readArt, writeArt, csvOf, isArt, artAlt, columnNumbers, readChart, newArtId, setArt, freshArt, START, EXAMPLES, CHART_KINDS, KIND_LABELS, chartPicture, artName, artTable, tableHtml } from "./doc-art.js";
import { paperNow } from "./doc-send.js";
import { onDiagram, diagramOf, drawLight } from "./doc-art-view.js";
import { sheetCharts, sheetChartNow, sameRows, fromOf } from "./doc-sheet-chart.js";
import { docHtml, serializeDoc, TEXT_TYPES, plainOf } from "./doc-md.js";
import { picksWhole } from "./chart-cells.js";

const svg = (d) => `<svg class="i" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const KIND_ICONS = {
  bar: svg('<path d="M4 20h16M7 20v-7M12 20V6M17 20v-10" stroke-width="2.6"/>'),
  stacked: svg('<path d="M4 20h16"/><path d="M8 20v-6M16 20v-8" stroke-width="3.4"/><path d="M8 13V8M16 11V5" stroke-width="3.4" opacity=".4"/>'),
  column: svg('<path d="M4 4v16M4 7h9M4 12h14M4 17h7" stroke-width="2.4"/>'),
  line: svg('<path d="M4 4v16h16"/><path d="m7 15 4-5 3.5 3L20 6"/>'),
  area: svg('<path d="M4 4v16h16"/><path d="M6 18v-4l5-5 3.5 3L20 7v11z" fill="currentColor" fill-opacity=".3"/>'),
  pie: svg('<circle cx="12" cy="12" r="8"/><path d="M12 12V4M12 12l6.5 4.5"/>'),
  scatter: svg('<path d="M4 4v16h16"/><circle cx="9" cy="14" r="1.3" fill="currentColor"/><circle cx="13" cy="9" r="1.3" fill="currentColor"/><circle cx="17.5" cy="12" r="1.3" fill="currentColor"/><circle cx="17" cy="6" r="1.3" fill="currentColor"/>'),
};
const KIND_NAMES = { ...KIND_LABELS };
export const kindName = (k) => KIND_NAMES[k] || k;
const SIZES = [[0, "Full width"], [75, "Large"], [50, "Medium"], [33, "Small"]];
const MAX_ROWS = 200;
const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// ctx: {E, stage, page: {readOnly(), suggesting(), comment(bid), menu(bid, anchor), describe(bid): a picture's description}}
export function initDocArt(ctx) {
  const { E, stage, page } = ctx;
  const root = E.root;
  const phone = matchMedia("(max-width: 640px)"), touch = matchMedia("(hover: none)");
  let P = null;                // the open panel: {id, type, el, text (the block's as the panel shows it), off}
  let tapped = null;           // the block picked by a finger (no selection: it would bring the keyboard up)

  const artEl = (t) => { const el = t?.closest?.(".blk"); return el && el.parentNode === root && isArt(E.byId(el.dataset.bid)) ? el : null; };
  // A picture (not a video, whose own buttons take the clicks).
  const picEl = (t) => { const el = t?.closest?.(".blk"); const b = el && el.parentNode === root && E.byId(el.dataset.bid); return b?.type === "image" && !b.video ? el : null; };

  // ---------- picking a block

  const isPic = (b) => b?.type === "image", pickable = (b) => isArt(b) || isPic(b);
  // The chart or diagram that is selected on its own, by its id; null when the caret is anywhere else. any: or a picture.
  function picked(any = false) {
    const ok = (b) => isArt(b) || (any && isPic(b));
    if (tapped) return ok(E.byId(tapped)) ? tapped : null;
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return null;
    const sel = E.getSel();
    if (!sel || !ok(E.byId(sel.a.bid))) return null;
    const i = E.indexOf(sel.a.bid), j = E.indexOf(sel.f.bid);
    return j === i || (j === i + 1 && sel.f.off === 0 && !sel.f.cell) ? sel.a.bid : null;
  }
  function mark() {
    const id = P?.id || picked(true);
    for (const el of root.querySelectorAll(":scope > .blk.picked")) if (el.dataset.bid !== id) el.classList.remove("picked");
    if (id) E.els.get(id)?.classList.add("picked");
  }
  function pick(id, { finger = false } = {}) {
    if (finger) { tapped = id; if (root.contains(document.activeElement)) document.activeElement.blur(); getSelection().removeAllRanges(); }
    else { tapped = null; if (!E.readOnly) root.focus({ preventScroll: true }); E.setSel({ bid: id, off: 0 }); }
    mark();
  }
  // The arrows came to it: what it is, and what can be done with it.
  function come(b) {
    pick(b.id);
    E.els.get(b.id)?.scrollIntoView({ block: "nearest" });
    const has = (s) => !!E.els.get(b.id)?.querySelector(`.art-mark[data-${s}]`), marks = (has("thread") ? " It has a comment." : "") + (has("sg") ? " A change to it is suggested." : "");
    const locked = E.readOnly || page.readOnly?.() || page.suggesting?.(), what = isPic(b) ? `${b.video ? "Video" : "Picture"}${b.alt && b.alt !== "video" ? `: ${b.alt}` : " without a description"}` : artAlt(b);
    say(`${what.replace(/([^.!?…])$/, "$1.")}${marks}${!locked ? ` Return to ${isPic(b) ? "describe it" : "change it"}.` : artTable(b) ? " Return for its numbers." : ""}`);
  }
  document.addEventListener("selectionchange", () => { if (tapped && getSelection().rangeCount && root.contains(getSelection().anchorNode)) tapped = null; mark(); });

  let finger = false;
  root.addEventListener("pointerdown", (e) => { finger = e.pointerType === "touch"; if (tapped && !e.target.closest(`.blk[data-bid="${CSS.escape(tapped)}"]`)) { tapped = null; mark(); } }, true);
  // A click picks a chart, a diagram or a picture whole (a right click too, for its menu).
  root.addEventListener("mousedown", (e) => {
    const el = artEl(e.target) || picEl(e.target);
    if (!el) return;
    e.preventDefault();
    if (e.button > 2 || e.button === 1 || e.target.closest("[data-x], .art-mark, .art-grip")) return;
    if (e.button === 2 && picked(true) === el.dataset.bid) return;
    const byFinger = finger || touch.matches;
    pick(el.dataset.bid, { finger: byFinger });
    // A picture tapped on a phone or a tablet: its menu (describe it, its size, delete it), as a right click gives; with
    // no right click and no keys, nothing else would offer them.
    // (opened on the click that ends the tap: one opened now would be closed by it)
    menuFor = byFinger && picEl(e.target) && !E.readOnly && !page.readOnly?.() && !page.suggesting?.() ? el.dataset.bid : null;
  }, true);
  let menuFor = null;
  // A right click on one: its menu, where the click was. (Suggesting or read only: what the selection's bar offers.)
  root.addEventListener("contextmenu", (e) => {
    const el = artEl(e.target) || picEl(e.target);
    if (!el || E.readOnly || page.readOnly?.() || page.suggesting?.()) return;
    e.preventDefault();
    const x = e.clientX, y = e.clientY;
    page.menu(el.dataset.bid, { getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y - 4, width: 0, height: 0 }) });
  });
  root.addEventListener("click", (e) => {
    const pic = picEl(e.target);
    if (pic && menuFor === pic.dataset.bid) { menuFor = null; e.preventDefault(); e.stopPropagation(); page.menu(pic.dataset.bid, pic.querySelector("img") || pic); return; }
    const el = artEl(e.target), x = e.target.closest?.("[data-x]")?.dataset.x;
    if (!el || !x) return;
    e.preventDefault(); e.stopPropagation();
    if (x === "edit") open(el.dataset.bid);
    if (x === "numbers") numbers(el.dataset.bid, e.target.closest("[data-x]"));
    if (x === "sheet") updateFromSheet(el.dataset.bid);
    if (x === "more") { tapped = touch.matches ? el.dataset.bid : tapped; page.menu(el.dataset.bid, e.target.closest("[data-x]")); }
  }, true);
  root.addEventListener("dblclick", (e) => {
    const pic = picEl(e.target);
    if (pic && !e.target.closest(".art-mark")) { e.preventDefault(); if (!E.readOnly && !page.readOnly?.()) enter(pic.dataset.bid); return; }
    const el = artEl(e.target);
    if (!el || e.target.closest("[data-x], .art-mark")) return;
    e.preventDefault();
    open(el.dataset.bid, e.target.closest("figcaption") ? "caption" : null);
  });

  const shown = (b) => b && !E.els.get(b.id)?.classList.contains("hidden");
  const words = (b) => b && (TEXT_TYPES.includes(b.type) || b.type === "code");
  // To the block before or after it; with edge, to the doc's first or last (⌘↑ and ⌘↓), its start or end.
  function step(id, d, edge = false) {
    let i = edge ? (d < 0 ? 0 : E.blocks.length - 1) : E.indexOf(id) + d;
    while (E.blocks[i] && !shown(E.blocks[i])) i += edge ? -d : d;
    const b = E.blocks[i];
    if (!b) return false;
    const end = edge ? d > 0 : d < 0;
    if (words(b)) E.caret(b.id, end ? plainOf(b).length : 0);
    else if (b.type === "table") E.caret(b.id, 0, end ? [b.rows.length - 1, 0] : [0, 0]);
    else if (pickable(b)) come(b);
    else E.setSel({ bid: b.id, off: 0 });
    return true;
  }
  // The keys on a picked block, and the arrows that go to one. True: done here (the editor asks first).
  function key(e) {
    if (e.isComposing || e.keyCode === 229) return false;
    const id = picked(true), mod = e.metaKey || e.ctrlKey || e.altKey;
    if (id) {
      if ((e.key === "Enter" && !mod && !e.shiftKey) || e.key === "F2") { e.preventDefault(); enter(id); return true; }
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); E.removeBlock(id); return true; }
      if (!mod && !e.shiftKey && /^Arrow/.test(e.key)) { e.preventDefault(); step(id, /Up|Left/.test(e.key) ? -1 : 1); return true; }
      if (e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); step(id, e.key === "ArrowUp" ? -1 : 1, true); return true; }
      if (e.key === "Escape") { e.preventDefault(); if (!step(id, 1)) step(id, -1); return true; }
      // A letter typed over a chart must not take it away; on a picture it starts a line under it.
      if (!mod && e.key.length === 1) { e.preventDefault(); if (isPic(E.byId(id))) typeUnder(id, e.key); return true; }
      return false;
    }
    if (mod || e.shiftKey || !/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return false;
    const s = E.getSel();
    if (!s?.collapsed || s.a.cell) return false;
    const b = E.byId(s.a.bid), d = /Up|Left/.test(e.key) ? -1 : 1;
    if (!words(b)) return false;
    let i = E.indexOf(b.id) + d;
    while (E.blocks[i] && !shown(E.blocks[i])) i += d;
    if (!pickable(E.blocks[i])) return false;
    if (/Left|Right/.test(e.key)) { if (s.a.off !== (d < 0 ? 0 : plainOf(b).length)) return false; }
    else {
      const tx = E.els.get(b.id)?.querySelector(":scope > .tx"), cr = E.caretRect(), box = tx?.getBoundingClientRect();
      const lh = tx && parseFloat(getComputedStyle(tx).lineHeight) || 20;
      if (!cr || !box || (d < 0 ? cr.top - box.top >= lh * 0.9 : box.bottom - cr.bottom >= lh * 0.9)) return false;
    }
    e.preventDefault();
    come(E.blocks[i]);
    return true;
  }
  // What is typed on a picked picture goes on a line of its own under it: the empty one there, else a new one. (Not into
  // the paragraph after it, where a caption typed would join the words that follow.)
  function typeUnder(id, text) {
    if (!text || E.readOnly || page.readOnly?.() || page.suggesting?.()) return;
    const nx = E.blocks[E.indexOf(id) + 1];
    if (nx && nx.type === "p" && !plainOf(nx).length && !nx.indent) { E.caret(nx.id, 0); E.insertInline([{ text }]); return; }
    E.insertBlocks([{ type: "p", inl: [{ text }], indent: 0, attrs: {} }]);
  }
  function enter(id) {
    const b = E.byId(id);
    if (isPic(b)) { if (!E.held("describe the picture")) page.describe?.(id); }
    else if (page.suggesting?.() && artTable(b)) numbers(id);
    else open(id);
  }
  // The same from a keyboard that sends no keys (a phone's), and the clipboard.
  root.addEventListener("beforeinput", (e) => {
    const id = picked(true);
    if (!id || e.inputType === "historyUndo" || e.inputType === "historyRedo") return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (/^delete/.test(e.inputType)) E.removeBlock(id);
    else if (e.inputType === "insertText" && isPic(E.byId(id))) typeUnder(id, e.data);
  }, true);
  for (const type of ["copy", "cut"]) {
    root.addEventListener(type, (e) => {
      const b = E.byId(picked());
      if (!b) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const md = serializeDoc([{ ...b, indent: 0, raw: null }]);
      e.clipboardData.setData("text/plain", md.trimEnd());
      e.clipboardData.setData("text/html", docHtml([b], { art: { as: "words" } }));
      e.clipboardData.setData("application/x-oa-doc", md);
      if (type === "cut") E.removeBlock(b.id);
    }, true);
  }

  // Its numbers as a plain table, to go through cell by cell. back: the button it was opened with.
  function numbers(id, back = null) {
    const b = E.byId(id), t = isArt(b) && artTable(b);
    if (!t) return;
    const d = document.createElement("dialog");
    d.className = "oa-dialog art-numbers";
    d.setAttribute("aria-labelledby", "art-numbers-title");
    d.innerHTML = `<div class="sh-head"><h2 id="art-numbers-title">${esc(artName(b))}: the numbers</h2><button type="button" class="icon-btn sh-close" aria-label="Close">${icon("x", 16)}</button></div><div class="an-table" tabindex="0" role="region" aria-label="The numbers">${tableHtml(t)}</div>`;
    document.body.append(d);
    d.addEventListener("click", (e) => { if (e.target === d || e.target.closest(".sh-close")) d.close(); });
    d.addEventListener("close", () => { d.remove(); if (back?.isConnected) back.focus(); else if (isArt(E.byId(id))) pick(id); });
    d.showModal();
    d.querySelector(".an-table").focus();
  }

  // ---------- changing it

  function edit(fn, { now = false, id = P?.id } = {}) {
    const b = E.byId(id);
    if (!isArt(b)) { close(); return false; }
    if (E.readOnly || E.held(`change the ${b.type}`)) { sync(true); return false; }
    const a = readArt(b);
    fn(a);
    const text = writeArt(b.type, a);
    if (text === b.text) return false;
    E.remember(now);
    b.text = text; b.raw = null; b.dirty = true;
    if (P?.id === id) P.text = text;
    E.draw(b);
    E.changed(now ? "shape" : "type");
    mark(); place(); status();
    return true;
  }
  const setKind = (a, k) => { a.type = k; delete a.kind; delete a.problem; };

  // ---------- the panel

  const room = document.createElement("style");
  document.head.append(room);
  const rows = (b) => readChart(b.text).rows;

  function open(id, focus = null) {
    const b = E.byId(id);
    if (!isArt(b) || E.readOnly || page.readOnly?.() || E.held(`change the ${b.type}`)) return;
    if (P?.id === id) { first(focus); return; }
    close({ back: false });
    const el = document.createElement("section");
    el.className = `art-panel ${b.type}`;
    el.setAttribute("aria-label", b.type === "chart" ? "Edit the chart" : "Edit the diagram");
    P = { id, type: b.type, el, text: b.text };
    const a = readArt(b);
    const fields = (title) => `<div class="ap-fields">${title ? field("title", "Title", a.title, "Name it") : ""}${field("caption", "Caption", a.caption, "Words under it")}
      ${field("alt", "Description", a.alt, artAlt({ type: b.type, text: setArt(b, { alt: "" }) }).slice(0, 120), "Read aloud to people who can't see it, and in Word and PDF. Leave it empty to have one made.")}</div>`;
    const done = `<button type="button" class="btn primary ap-done">Done</button>`;
    if (b.type === "chart") {
      el.innerHTML = `<div class="ap-head"><div class="ap-kinds" role="radiogroup" aria-label="Kind of chart">${CHART_KINDS.map((k) => `<button type="button" role="radio" data-kind="${k}" aria-label="${kindName(k)}" data-tip="${kindName(k)}" title="${kindName(k)}">${KIND_ICONS[k]}</button>`).join("")}</div><span class="grow"></span>${done}</div>
        <div class="ap-data"></div><p class="ap-note" role="status" hidden></p><label class="ap-check"><input type="checkbox" data-check="values"${a.values ? " checked" : ""}> Values on the chart</label>${fields(true)}`;
    } else {
      el.innerHTML = `<div class="ap-head"><span class="ap-title">Mermaid code</span><button type="button" class="text-btn ap-ex" aria-haspopup="menu">Examples${icon("down", 12)}</button><span class="grow"></span>${done}</div>
        <textarea class="ap-code" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="The diagram's code"></textarea><p class="ap-note" role="status" hidden></p>${fields(false)}`;
      el.querySelector(".ap-code").value = a.code;
    }
    stage.append(el);
    wire(el);
    if (b.type === "chart") { grid(); kinds(); }
    document.body.classList.add("doc-art-open");
    sizes.observe(el); sizes.observe(root);
    mark(); status(); place();
    first(focus);
    inView();
  }
  const field = (k, label, v, ph, tip = "") => `<label class="ap-field"${tip ? ` title="${esc(tip)}"` : ""}><span>${label}</span><input type="text" data-f="${k}" value="${esc(v)}" placeholder="${esc(ph)}" autocomplete="off"></label>`;
  function first(focus) {
    const el = focus ? P.el.querySelector(`[data-f="${focus}"]`) : P.type === "chart" ? P.el.querySelector('.ap-grid input[data-r="1"][data-c="1"]') || P.el.querySelector(".ap-data textarea, .ap-grid input") : P.el.querySelector(".ap-code");
    if (!el) return;
    el.focus({ preventScroll: true });
    if (el.tagName === "INPUT") el.select();
  }
  function close({ back = true } = {}) {
    if (!P) return;
    const { id, el } = P, had = el.contains(document.activeElement);
    P = null;
    sizes.disconnect();
    el.remove();
    room.textContent = "";
    document.body.classList.remove("doc-art-open");
    if (back && had && isArt(E.byId(id))) pick(id, { finger: touch.matches }); else mark();
  }

  // Under its block, as wide as the page's words; the block keeps the room. On a phone it is a sheet (doc-art.css).
  let placing = 0;
  function place() {
    cancelAnimationFrame(placing);
    placing = requestAnimationFrame(() => {
      const el = P && E.els.get(P.id);
      if (!el) return;
      if (phone.matches) { P.el.style.cssText = ""; room.textContent = ""; return; }
      const r = el.getBoundingClientRect(), R = root.getBoundingClientRect(), s = stage.getBoundingClientRect();
      P.el.style.left = `${R.left - s.left + stage.scrollLeft}px`;
      P.el.style.width = `${R.width}px`;
      P.el.style.top = `${r.bottom - s.top + stage.scrollTop + 4}px`;
      const css = `.doc-blocks > .blk[data-bid="${P.id}"] { margin-bottom: ${Math.ceil(P.el.offsetHeight) + 18}px !important; }`;
      if (room.textContent !== css) room.textContent = css;
    });
  }
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => place()) : { observe() {}, disconnect() {} };
  window.addEventListener("resize", () => place());
  // The block and what edits it both in view, the block first.
  function inView() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = P && E.els.get(P.id);
      if (!el) return;
      const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect(), dock = document.querySelector(".doc-dock");
      const end = phone.matches ? P.el.getBoundingClientRect().top : (dock?.getClientRects().length ? dock.getBoundingClientRect().top : s.bottom) - 12;
      const low = phone.matches ? r.bottom : P.el.getBoundingClientRect().bottom;
      const dy = r.top < s.top + 8 ? r.top - s.top - 16 : low > end ? Math.min(low - end, r.top - s.top - 16) : 0;
      if (dy) stage.scrollBy({ top: dy, behavior: glide() });
    }));
  }

  // ---------- a chart's table

  function grid(at = null) {
    const box = P.el.querySelector(".ap-data"), b = E.byId(P.id);
    let data = rows(b);
    if (!data.length) data = [["", ""], ["", ""]];
    P.big = data.length > MAX_ROWS;
    if (P.big) {
      // A long table is quicker as text, and the page stays quick.
      const csv = csvOf(data).join("\n");
      box.innerHTML = `<textarea class="ap-csv" spellcheck="false" aria-label="The numbers, as comma-separated text">${esc(csv)}</textarea><p class="ap-hint">${data.length - 1} rows, as comma-separated text.</p>`;
      return;
    }
    const xy = readArt(b).type === "scatter";
    box.innerHTML = `<div class="ap-grid"><table><tbody>${data.map((r, i) => `<tr>${r.map((v, k) => `<${i && k ? "td" : "th"}><input type="text" data-r="${i}" data-c="${k}" value="${esc(v)}" aria-label="${esc(i ? (k ? `${r[0] || `Row ${i}`}, ${data[0][k] || `column ${k + 1}`}` : `Name of row ${i}`) : k ? `Name of column ${k + 1}` : "Corner")}"${!i && !k ? ` placeholder="${xy ? "x" : ""}"` : !i ? ' placeholder="Name"' : !k ? ` placeholder="${xy ? "0" : "Label"}"` : ""} inputmode="${i && k ? "decimal" : "text"}" autocomplete="off"></${i && k ? "td" : "th"}>`).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="ap-tools"><button type="button" class="text-btn" data-t="row+">${icon("plus", 13)}Row</button><button type="button" class="text-btn" data-t="col+">${icon("plus", 13)}Column</button><span class="sep"></span>
        <button type="button" class="text-btn" data-t="row-" ${data.length < 3 ? "disabled" : ""}>Remove row</button><button type="button" class="text-btn" data-t="col-" ${data[0].length < 3 ? "disabled" : ""}>Remove column</button></div>`;
    fit();
    if (at) cell(at[0], at[1])?.focus();
  }
  const cell = (r, c) => P.el.querySelector(`.ap-grid input[data-r="${r}"][data-c="${c}"]`);
  // Columns as wide as their words; a value that is no number says so.
  function fit() {
    const all = [...P.el.querySelectorAll(".ap-grid input")], wide = [];
    for (const i of all) wide[i.dataset.c] = Math.max(wide[i.dataset.c] || 6, Math.min(26, i.value.length + 1));
    // (A column is read as one, as the drawing reads it.)
    const cols = wide.map((_, c) => columnNumbers(all.filter((i) => i.dataset.c === String(c) && i.dataset.r > 0).map((i) => i.value)));
    for (const i of all) {
      i.style.width = `${wide[i.dataset.c]}ch`;
      const bad = i.dataset.r > 0 && i.dataset.c > 0 && one(i.value) && !cols[i.dataset.c][i.dataset.r - 1];
      i.classList.toggle("nan", !!bad);
      i.title = bad ? "Not a number, so it isn't drawn" : "";
    }
  }
  function kinds() {
    const a = readArt(E.byId(P.id));
    for (const b of P.el.querySelectorAll("[data-kind]")) { const on = !a.kind && b.dataset.kind === a.type; b.setAttribute("aria-checked", String(on)); b.tabIndex = on || (a.kind && b.dataset.kind === "bar") ? 0 : -1; }
  }
  const shape = (fn, at) => { edit((a) => { if (!a.rows.length) a.rows = [["", ""], ["", ""]]; fn(a); }, { now: true }); grid(at); };
  const here = () => { const i = P.lastCell || [1, 1]; return i; };

  function wire(el) {
    picksWhole(el);
    el.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.f) edit((a) => { a[t.dataset.f] = t.value; });
      else if (t.dataset.check) edit((a) => { a[t.dataset.check] = t.checked; }, { now: true });
      else if (t.matches(".ap-code")) edit((a) => { a.code = t.value; });
      else if (t.matches(".ap-csv")) edit((a) => { a.rows = readChart(`type: bar\n\n${t.value}`).rows; });
      else if (t.dataset.r) { edit((a) => { if (!a.rows.length) a.rows = [["", ""], ["", ""]]; a.rows[t.dataset.r][t.dataset.c] = t.value; }); fit(); }
    });
    el.addEventListener("focusin", (e) => { if (e.target.dataset.r) { P.lastCell = [Number(e.target.dataset.r), Number(e.target.dataset.c)]; } });
    el.addEventListener("click", (e) => {
      if (e.target.closest(".ap-done")) { close(); return; }
      const k = e.target.closest("[data-kind]")?.dataset.kind;
      if (k) { edit((a) => setKind(a, k), { now: true }); kinds(); return; }
      const t = e.target.closest("[data-t]")?.dataset.t;
      if (t) {
        const [r, c] = here(), n = rows(E.byId(P.id)).length || 2;
        if (t === "row+") { const i = Math.min(r || n - 1, n - 1) + 1; shape((a) => a.rows.splice(i, 0, a.rows[0].map(() => "")), [i, 0]); }
        if (t === "col+") { const i = Math.max(1, c) + 1; shape((a) => { for (const x of a.rows) x.splice(i, 0, ""); }, [0, i]); }
        if (t === "row-") shape((a) => { a.rows.splice(Math.min(Math.max(1, r), a.rows.length - 1), 1); }, [Math.max(1, Math.min(r, n - 2)), c]);
        if (t === "col-") shape((a) => { const i = Math.min(Math.max(1, c), a.rows[0].length - 1); for (const x of a.rows) x.splice(i, 1); }, [r, Math.max(1, c - 1)]);
        return;
      }
      if (e.target.closest(".ap-ex")) {
        const ta = el.querySelector(".ap-code");
        openMenu(e.target.closest(".ap-ex"), EXAMPLES.map(([name, code]) => ({ label: name, onSelect: () => { ta.value = code; edit((a) => { a.code = code; }, { now: true }); ta.focus(); } })));
      }
    });
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), t = e.target;
      if (e.isComposing || e.keyCode === 229) return;
      if (mod && !e.altKey && (k === "z" || k === "y")) {
        e.preventDefault();
        if (k === "y" || e.shiftKey) E.redo(); else E.undo();
        if (P) { sync(); if (t.isConnected) t.focus({ preventScroll: true }); else first(); }
        return;
      }
      if (e.key === "Escape" || (mod && e.key === "Enter")) { e.preventDefault(); close(); return; }
      if (t.dataset.kind && /^Arrow/.test(e.key)) {
        e.preventDefault();
        const i = CHART_KINDS.indexOf(t.dataset.kind), to = CHART_KINDS[(i + (/Right|Down/.test(e.key) ? 1 : CHART_KINDS.length - 1)) % CHART_KINDS.length];
        edit((a) => setKind(a, to), { now: true }); kinds();
        el.querySelector(`[data-kind="${to}"]`).focus();
        return;
      }
      if (t.dataset.r && !mod && !e.altKey) {
        const r = Number(t.dataset.r), c = Number(t.dataset.c);
        if (e.key === "Enter" && !e.shiftKey || e.key === "ArrowDown") {
          e.preventDefault();
          const below = cell(r + 1, c);
          if (below) { below.focus(); below.select(); } else if (e.key === "Enter") shape((a) => a.rows.push(a.rows[0].map(() => "")), [r + 1, e.shiftKey ? c : 0]);
        } else if (e.key === "ArrowUp" || e.key === "Enter") { e.preventDefault(); const up = cell(r - 1, c); up?.focus(); up?.select(); }
        else if ((e.key === "ArrowLeft" && !t.selectionEnd || e.key === "ArrowRight" && t.selectionStart === t.value.length) && !e.shiftKey) {
          const to = cell(r, c + (e.key === "ArrowLeft" ? -1 : 1));
          if (to) { e.preventDefault(); to.focus(); to.select(); }
        }
      }
    });
    // A table copied from a sheet or a page goes in from the cell on, making the rows and columns it needs.
    el.addEventListener("paste", (e) => {
      const t = e.target, v = e.clipboardData?.getData("text/plain") || "";
      if (!t.dataset.r || !/[\t\n]/.test(v.trim())) return;
      e.preventDefault();
      const got = readChart(`type: bar\n\n${v.replace(/\r/g, "").replace(/^\n+/, "")}`).rows, r0 = Number(t.dataset.r), c0 = Number(t.dataset.c);
      if (!got.length) return;
      shape((a) => {
        const w = Math.max(a.rows[0].length, c0 + got[0].length);
        while (a.rows.length < r0 + got.length) a.rows.push([]);
        for (const x of a.rows) while (x.length < w) x.push("");
        got.forEach((x, i) => x.forEach((y, k) => { a.rows[r0 + i][c0 + k] = y; }));
      }, [r0, c0]);
    });
  }

  // What is wrong, under the code or the table, in words.
  function status() {
    if (!P) return;
    const b = E.byId(P.id), note = P.el.querySelector(".ap-note");
    if (!b || !note) return;
    let said = "";
    if (b.type === "chart") said = readChart(b.text).problem || "";
    else { const { code } = readArt(b), r = diagramOf(code); said = !code.trim() ? "Write the diagram's code here, or start from an example." : r?.error ? r.error.message : ""; if (!said && !r) return; }
    if (note.textContent !== said) note.textContent = said;
    note.hidden = !said;
  }
  onDiagram((code) => { if (P?.type === "diagram") { status(); place(); } });

  // The block changed outside the panel (Undo, an agent, another window), or is gone.
  function sync(force = false) {
    if (!P) return;
    const b = E.byId(P.id);
    if (!isArt(b) || b.type !== P.type) { close({ back: false }); return; }
    if (b.text === P.text && !force) return;
    P.text = b.text;
    const a = readArt(b), set = (i, v) => { if (i && one(i.value) !== one(v)) { const at = i.selectionStart; i.value = v; if (document.activeElement === i) try { i.setSelectionRange(Math.min(at, v.length), Math.min(at, v.length)); } catch {} } };
    for (const i of P.el.querySelectorAll("[data-f]")) set(i, a[i.dataset.f] || "");
    if (P.type === "diagram") { const ta = P.el.querySelector(".ap-code"); if (ta.value !== a.code) { const at = ta.selectionStart; ta.value = a.code; if (document.activeElement === ta) ta.setSelectionRange(Math.min(at, a.code.length), Math.min(at, a.code.length)); } }
    else {
      kinds();
      const data = a.rows, inputs = [...P.el.querySelectorAll(".ap-grid input")], last = inputs.at(-1);
      if (!P.big && last && Number(last.dataset.r) === data.length - 1 && Number(last.dataset.c) === data[0]?.length - 1) { for (const i of inputs) set(i, data[i.dataset.r][i.dataset.c]); fit(); }
      else { const had = P.el.querySelector(".ap-data").contains(document.activeElement); grid(had ? P.lastCell : null); }
    }
    status(); place();
  }
  // Called after the editor drew a block again. The open panel follows at once; which block is picked is looked at once
  // for a run of draws, when they are all done: reading the selection makes the browser lay the page out, and once per
  // block that was a layout per block (opening a doc of 1,400 blocks with 200 comments took 2.5 s of it).
  let soon = false;
  function drawn() {
    sync();
    checkSheets();
    sheetNotices();
    if (P) place();
    if (soon) return;
    soon = true;
    queueMicrotask(() => { soon = false; mark(); });
  }

  document.addEventListener("pointerdown", (e) => {
    if (!P || P.el.contains(e.target) || e.target.closest?.(".menu, .toast, dialog, .mcard, .doc-dock")) return;
    if (E.els.get(P.id)?.contains(e.target)) return;
    close({ back: false });
  }, true);

  // ---------- its size: dragged at its right edge, or from its menu

  function setWidth(id, w) { edit((a) => { a.width = w >= 97 ? 0 : w; }, { id, now: true }); }
  root.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest?.(".art-grip"), el = grip && artEl(grip);
    if (!el || e.button) return;
    e.preventDefault(); e.stopPropagation();
    const id = el.dataset.bid;
    if (E.held("change its size")) return;
    const fig = el.querySelector("figure"), full = el.getBoundingClientRect().width, w0 = fig.getBoundingClientRect().width, x0 = e.clientX;
    let w = 0;
    const tag = document.createElement("span");
    tag.className = "art-size";
    fig.append(tag);
    fig.classList.add("sizing");
    const move = (ev) => {
      // (It stands in the middle: the other edge goes as far the other way.)
      let pct = ((w0 + 2 * (ev.clientX - x0)) / full) * 100;
      for (const snap of [25, 33, 50, 67, 75, 100]) if (Math.abs(pct - snap) < 2) pct = snap;
      w = Math.round(Math.max(20, Math.min(100, pct)));
      fig.classList.add("sized");
      fig.style.setProperty("--art-w", `${w}%`); fig.style.setProperty("--w", w / 100);
      tag.textContent = w === 100 ? "Full width" : `${w}%`;
      place();
    };
    const end = (ev) => {
      grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", end); grip.removeEventListener("pointercancel", end);
      tag.remove(); fig.classList.remove("sizing");
      if (ev.type === "pointerup" && w) setWidth(id, w); else { const b = E.byId(id); if (b) E.draw(b); }
      mark();
    };
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  }, true);

  // ---------- its menu, and putting one in

  // What the block's menu (doc-bars.js) lists for a chart or a diagram.
  function menuItems(id) {
    const b = E.byId(id), a = readArt(b), ro = E.readOnly || page.readOnly?.();
    const table = artTable(b) ? [{ label: "Show the numbers", icon: "list", onSelect: () => numbers(id) }] : [];
    if (ro) return [...table, { label: "Copy as picture", icon: "image", onSelect: () => copyPicture(id) }];
    return [
      { label: b.type === "chart" ? "Edit data" : "Edit code", icon: "edit", onSelect: () => open(id) },
      ...(b.type === "chart" && a.from ? [{ label: "Update from the sheet", icon: "refresh", onSelect: () => updateFromSheet(id) }] : []),
      ...(b.type === "chart" ? [{ label: "Kind of chart", iconHtml: KIND_ICONS[a.type], items: CHART_KINDS.map((k) => ({ label: kindName(k), iconHtml: KIND_ICONS[k], checked: !a.kind && a.type === k, onSelect: () => { if (edit((x) => setKind(x, k), { id, now: true }) && P) kinds(); } })) }] : []),
      { label: "Size", icon: "expand", items: SIZES.map(([w, label]) => ({ label, checked: a.width === w, onSelect: () => setWidth(id, w || 100) })) },
      { label: a.caption ? "Edit caption" : "Add a caption", icon: "text", onSelect: () => open(id, "caption") },
      ...table,
      { label: "Copy as picture", icon: "image", onSelect: () => copyPicture(id) },
    ];
  }
  async function copyPicture(id) {
    const b = E.byId(id), a = readArt(b);
    const png = (async () => {
      const p = b.type === "chart" ? chartPicture(a, { w: 800, theme: paperNow() }) : await drawLight(a.code);
      if (!p?.svg) throw new Error(b.type === "chart" ? "it has no numbers yet" : "its code has a mistake");
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.svg)}`;
      await img.decode();
      const c = document.createElement("canvas"), k = Math.min(2, 6000 / Math.max(p.w, p.h));
      c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("the browser couldn't make the picture"))), "image/png"));
    })();
    png.catch(() => {});
    // (The promise goes in at once: Safari wants the copy to start in the click.)
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); toast("Picture copied"); }
    catch (e) { const why = await png.then(() => null, (x) => x.message); toast(`Couldn't copy it${why ? `: ${why}` : ". Try again."}`, { error: true }); }
  }
  // ---------- a sheet's chart (doc-sheet-chart.js)

  const sheetNow = new Map();    // from -> the chart as the sheet has it now: {rows, title, type} or {error}
  const asked = new Set();       // the sheets' charts read since the doc opened
  const editable = () => !E.readOnly && !page.readOnly?.();
  // Each sheet's chart in the doc read once (again: once more, as when the doc comes back from elsewhere).
  function checkSheets(again = false) {
    if (!editable()) return;
    for (const b of E.blocks) {
      const from = b.type === "chart" && readChart(b.text).from;
      if (!from || (!again && asked.has(from))) continue;
      asked.add(from);
      sheetChartNow(from).then((now) => sheetNow.set(from, now), (e) => sheetNow.set(from, { error: e.message })).then(sheetNotices);
    }
  }
  // The numbers the sheet has now, when they are not the ones the chart shows.
  function staleOf(b) {
    const a = readChart(b.text), now = a.from && sheetNow.get(a.from);
    if (!now || now.error) return null;
    return sameRows(readChart(writeArt("chart", { ...a, rows: now.rows })).rows, a.rows) ? null : now;
  }
  function sheetNotices() {
    for (const el of root.querySelectorAll(":scope > .blk")) {
      const b = E.byId(el.dataset.bid), fig = el.querySelector("figure.art");
      if (b?.type !== "chart" || !fig) continue;
      const want = editable() && !page.suggesting?.() && staleOf(b), had = fig.querySelector(".art-sheet");
      if (want && !had) fig.querySelector(".art-pic")?.insertAdjacentHTML("afterend", `<div class="art-sheet" role="status"><span>The sheet has changed since.</span><button type="button" data-x="sheet" tabindex="-1">${icon("refresh", 14)}Update</button></div>`);
      if (!want && had) had.remove();
    }
  }
  async function updateFromSheet(id) {
    const b = E.byId(id), from = b && readChart(b.text).from;
    if (!from || E.held("change the chart")) return;
    let now;
    try { now = await sheetChartNow(from); } catch (e) { toast(`Couldn't read the sheet: ${e.message}`, { error: true }); return; }
    sheetNow.set(from, now);
    if (edit((a) => { a.rows = now.rows; }, { id, now: true })) toast("Updated from the sheet");
    else toast("It already has the sheet's numbers");
    sheetNotices();
  }
  // Before the doc goes out (Word, PDF, the other files, print): its sheets' charts read again, and those older than their
  // sheet said with one press to take the sheet's numbers first (viewer/old-figures.js, the words a deck has).
  // -> false when he would rather not go on.
  async function beforeOut() {
    if (!editable()) return true;
    const charts = E.blocks.filter((b) => b.type === "chart" && readChart(b.text).from);
    if (!charts.length) return true;
    await Promise.all(charts.map(async (b) => { const from = readChart(b.text).from; try { sheetNow.set(from, await sheetChartNow(from)); asked.add(from); } catch {} }));
    const old = charts.filter((b) => staleOf(b));
    sheetNotices();
    if (!old.length) return true;
    const rids = [...new Set(old.map((b) => fromOf(readChart(b.text).from)?.rid).filter(Boolean))];
    const said = old.map((b) => { const t = readChart(b.text).title; return t ? `the chart “${t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t}”` : "a chart"; });
    let sheet = null;
    if (rids.length === 1) try { sheet = (await (await fetch(`/api/artifacts/${encodeURIComponent(rids[0])}`)).json())?.title || null; } catch {}
    const { oldWords, askOld } = await import("./old-figures.js");     // (only when something goes out: not in the doc's first load)
    return askOld({ ...oldWords({ charts: old.length, where: "in this doc", sheets: rids.length, said }), sheet }, async () => {
      if (E.held("change the chart")) return;
      for (const b of old) { const now = staleOf(b); if (now) edit((a) => { a.rows = now.rows; }, { id: b.id, now: true }); }
      sheetNotices();
    });
  }
  // A menu of the sheets' charts, at the button (or the caret); the one picked goes in with its numbers.
  async function fromSheet(anchor = null) {
    if (!editable() || E.held("add a chart")) return;
    let list;
    try { list = await sheetCharts(); } catch (e) { toast(`Couldn't list the sheets: ${e.message}`, { error: true }); return; }
    if (!list.length) { toast("No sheet has a chart yet. Make one in a sheet, then pick it here."); return; }
    const pick = (c) => ({ label: `${c.title || kindName(c.type)}${c.tab ? ` · ${c.tab}` : ""}`, iconHtml: KIND_ICONS[c.type] || KIND_ICONS.bar, onSelect: () => insertFromSheet(c) });
    const names = [...new Set(list.map((c) => c.rid))];
    const items = names.length === 1 ? list.map(pick) : names.map((rid) => ({ label: list.find((c) => c.rid === rid).name, icon: "grid", items: list.filter((c) => c.rid === rid).map(pick) }));
    let at = anchor;
    if (!at) { const r = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : null; at = { getBoundingClientRect: () => r || { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 3, bottom: innerHeight / 3, width: 0, height: 0 } }; }
    openMenu(at, [{ head: "A chart from a sheet" }, ...items], { label: "Charts in your sheets" });
  }
  async function insertFromSheet(c) {
    const from = `${c.rid}/${c.sid}/${c.cid}`;
    let now;
    try { now = await sheetChartNow(from); } catch (e) { toast(`Couldn't read the sheet: ${e.message}`, { error: true }); return; }
    if (E.held("add a chart")) return;
    const k = readChart(`type: ${now.type}`), type = k.problem ? "bar" : k.type;
    sheetNow.set(from, now); asked.add(from);
    E.insertBlocks([{ type: "chart", text: writeArt("chart", { ...readChart(""), type, title: now.title, values: now.values, id: newArtId(), from, rows: now.rows }), indent: 0, dirty: true }]);
    toast(`Chart from ${c.name}: when the sheet changes, Update takes the new numbers`);
  }

  // kind: chart, diagram or timeline. The new block's panel opens on it.
  function insert(kind) {
    if (E.held("add or change blocks")) return;
    const b = { type: kind === "chart" ? "chart" : "diagram", text: START[kind](), indent: 0, dirty: true };
    E.insertBlocks([b]);
    if (b.id) open(b.id, null);
  }
  function duplicate(id) {
    if (E.held("duplicate it")) return;
    const i = E.indexOf(id), b = E.blocks[i], c = { type: b.type, text: setArt(b, { id: newArtId() }), indent: b.indent || 0, dirty: true };
    E.remember(true);
    E.blocks.splice(i + 1, 0, c);
    E.reconcile();
    E.changed("shape");
  }

  // (picked again once its description is saved or left: the next keys go on from it, not from the line above)
  return { key, picked, pickAgain: (id) => { if (E.byId(id)) pick(id); }, drawn, open, close, insert, duplicate, menuItems, fromSheet, checkSheets, beforeOut, get openId() { return P?.id || null; }, fresh: freshArt, name: (id) => artName(E.byId(id)) };
}
