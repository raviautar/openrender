// OpenRender sheet page: a guided tour of the sheet, given by the person's agent. A chat message carries it (lib/sheet-tour.mjs
// says what a step is and holds it against the sheet); here it goes over the cells step by step: the step's cells lit up and
// the rest pale, the cells to type in and the ones the figures come from in colours of their own, and a card with the words,
// Back and Next. Nothing is written and nothing is selected; the sheet under it scrolls and takes typing as ever.
//
//   createTour(X, {threads, chat, onDraw, chart, known}) -> {start(thread, message?), cells(places, about), news(), stop(), on()}
//     cells("s1!E2:E13,E20", {value, of, more}): these cells lit up, as the ones a number on a dashboard comes from
//     onDraw(fn): fn runs with every drawing of the grid; chart(id): {box(), bring()} of a chart on this tab;
//     known: the messages that were there when the page opened (a later one with a tour starts by itself)
//   regionOf(place) -> {r1, c1, r2, c2}; placeName(place, book, here) -> "Rates · A1:B9"      pure, tested alone

import { parseAddr, parseRange, addr } from "./sheet-formula.js";
import { HW, HH, chartZoom } from "./sheet-grid.js";
import { esc, icon, toast } from "./ui.js";

export const regionOf = (p) => { const a = parseAddr(p.cell), b = parseAddr(p.to || p.cell); return { r1: a.r, c1: a.c, r2: b.r, c2: b.c }; };
// What a place is called on the card: its tab too, when that isn't the one the step is on.
export function placeName(p, model, here = null) {
  const s = model.book.sheets.find((x) => x.id === p.sheet), ch = p.chart && model.sheets[p.sheet]?.charts?.find((c) => c.id === p.chart);
  const what = p.chart ? `chart${ch?.title ? ` “${ch.title}”` : ""}` : `${p.cell}${p.to ? `:${p.to}` : ""}`;
  return p.sheet === here || !s ? what : `${s.name}${s.hidden ? " (hidden)" : ""} · ${what}`;
}
// Why a place can't be lit up, or null.
export function whyNot(p, model) {
  const s = model.book.sheets.find((x) => x.id === p.sheet);
  if (!s || !model.sheets[p.sheet]) return "The tab of this step was deleted.";
  if (p.gone && !p.chart) return "The cells of this step were deleted.";      // (a chart stays when the row its corner is on goes)
  if (p.chart && !(model.sheets[p.sheet].charts || []).some((c) => c.id === p.chart)) return "The chart of this step was deleted.";
  return null;
}

const NS = "http://www.w3.org/2000/svg", GAP = 12;
const phone = () => matchMedia("(max-width: 640px)").matches;

export function createTour(X, { threads, chat = () => null, onDraw, chart, known = new Set() }) {
  const { G, grid } = X, stage = document.querySelector("#sheet-stage");
  let on = null;         // {tid, mid, i, k: which of its other places is shown (others), null for the step's own, zoom, home: the tab it began on, tab: the one it shows}
  let card = null, svg = null, spot = "br", said = "";

  const all = () => threads.chats().flatMap((t) => t.messages.filter((m) => m.tour?.steps?.length).map((m) => ({ tid: t.id, mid: m.id, tour: m.tour, by: m.author?.name })));
  // The tour as it is now: its cells go along when rows and columns move.
  const now = () => on?.own || on && all().find((x) => x.tid === on.tid && x.mid === on.mid)?.tour;
  const step = () => now()?.steps[on.i];
  // The other places of a step, the cells to change first, and the one of them that is shown.
  const others = (s) => [...(s.change || []), ...(s.from || [])], shown = (s) => (on.k == null ? null : others(s)[on.k] || null);

  function start(tid, mid = null, { quiet = false } = {}) {
    const list = all().filter((x) => x.tid === tid && (!mid || x.mid === mid)), x = list.at(-1);
    if (!x) return toast("That tour isn't in the chat any more.");
    if (G.viewing) X.closeVersion();
    if (G.editing) X.commitEdit();
    if (phone()) chat()?.close();
    known.add(x.mid);
    if (!on) on = { zoom: grid.zoom(), home: G.sid };
    Object.assign(on, { own: null, tid: x.tid, mid: x.mid, i: 0, k: null });
    build();
    show();
    if (!quiet) card.querySelector("[data-t=next]").focus({ preventScroll: true });
  }

  // The cells a number on a dashboard comes from: one step, and no tour.
  function cells(places, { value = "", of = "", more = 0 } = {}) {
    const k = places.indexOf("!"), sheet = places.slice(0, k), list = places.slice(k + 1).split(",").map(parseRange).filter(Boolean).slice(0, 100);
    if (!G.model.sheets[sheet] || !list.length) return toast("The cells of that number aren't in this sheet any more.");
    if (G.viewing) X.closeVersion();
    const at = list.map((g) => ({ sheet, cell: addr(g.r1, g.c1), ...(g.r2 > g.r1 || g.c2 > g.c1 ? { to: addr(g.r2, g.c2) } : {}) })), n = list.reduce((s, g) => s + (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1), 0);
    const title = value ? `${value} comes from here` : "It comes from here", text = `${of ? `“${of}” on the dashboard. ` : ""}${n.toLocaleString("en-US")} ${n === 1 ? "cell" : "cells"}${at.length > 1 ? ` in ${at.length} places` : ""}${more ? `, and ${more.toLocaleString("en-US")} more places further down` : ""}.`;
    if (!on) on = { zoom: grid.zoom(), home: G.sid };
    Object.assign(on, { own: { steps: [{ title, text, at: at[0], also: at.slice(1) }] }, i: 0, k: null });
    build();
    show();
  }

  function build() {
    if (card) return;
    document.body.classList.add("sx-touring");
    svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "sx-tour-lit");
    svg.setAttribute("aria-hidden", "true");
    grid.over.append(svg);
    card = document.createElement("section");
    card.className = "sx-tour";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Tour of this sheet");
    card.innerHTML = `<div class="to-head"><span class="to-n"></span><span class="grow"></span><button type="button" class="icon-btn" data-t="close" aria-label="Close the tour" data-tip="Close">${icon("x", 15)}</button></div>
      <div class="to-body" aria-live="polite"></div>
      <div class="to-foot"><span class="to-more"></span><button type="button" class="btn" data-t="back">Back</button><button type="button" class="btn primary" data-t="next">Next</button></div>`;
    stage.append(card);
    for (const t of ["pointerdown", "wheel"]) card.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    card.addEventListener("click", (e) => {
      const b = e.target.closest("[data-t]"), s = step();
      if (!b || !s) return;
      if (b.dataset.t === "close") stop();
      if (b.dataset.t === "back") go(-1);
      if (b.dataset.t === "next") go(1);
      if (b.dataset.t === "at") { on.k = null; show(); }
      if (b.dataset.t === "to") { on.k = Number(b.dataset.k); show(); }
    });
    card.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.key === "Escape") stop(); else if (k) go(k, true); else return;
      e.preventDefault(); e.stopPropagation();
    });
  }

  function go(by, stay = false) {
    const n = now()?.steps.length || 0;
    if (on.i + by >= n) { if (!stay) stop(); return; }
    if (on.i + by < 0) return;
    on.i += by; on.k = null;
    show();
  }

  function stop() {
    if (!on) return;
    const had = card.contains(document.activeElement), { zoom, home } = on, hid = (sid) => G.model.book.sheets.find((x) => x.id === sid)?.hidden, peek = hid(on.tab);
    on = null; said = "";
    if (/^#(tour|cells)=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);      // (its link works again, and a reload doesn't start it)
    card.remove(); svg.remove(); card = svg = null;
    document.body.classList.remove("sx-touring");
    if (grid.zoom() !== zoom) grid.zoomTo(zoom, 0, 0);
    // a hidden tab was shown for a step only
    if (peek) X.switchSheet(!hid(G.sid) ? G.sid : G.model.sheets[home] && !hid(home) ? home : G.model.book.sheets.find((x) => !x.hidden).id, { keepSel: !hid(G.sid) });
    grid.schedule();
    if (had && !G.readOnly) X.focusSink?.();
  }

  // The card's words, and the sheet brought to where they are about.
  function show() {
    draw();
    const s = step(), p = s && (shown(s) || s.at);
    if (!p || whyNot(p, G.model)) { place(); return; }
    on.tab = p.sheet;
    if (p.sheet !== G.sid) X.switchSheet(p.sheet);
    bring(p);
    grid.draw();
    settle();
    place();
  }

  // On this tab, and no row or column of it shows.
  const unseen = (p) => p.sheet === G.sid && !p.chart && !!grid.L && regionOf(p).r1 < grid.L.nRows && grid.boxesOf(regionOf(p)).every((b) => b.w < 1 || b.h < 1);
  function draw() {
    const s = step();
    if (!s) return;
    const n = now().steps.length, no = whyNot(s.at, G.model) || (unseen(s.at) ? "These cells are hidden now, by a filter or by hand." : null), last = on.i === n - 1, name = (p, here = s.at.sheet) => esc(placeName(p, G.model, here));
    // (a mark in the colour of the outline, where there is one on this tab)
    const line = (k, what, list, from) => (list?.length ? `<div class="to-line ${k}">${list.some((p) => p.sheet === s.at.sheet) ? "<i></i>" : ""}<span>${what}</span> ${list.map((p, i) => { const why = whyNot(p, G.model); return `<button type="button" class="linkish" data-t="to" data-k="${from + i}"${why ? " disabled" : ""}${on.k === from + i ? ' aria-current="true"' : ""}>${name(p)}</button>`; }).join(" ")}</div>` : "");
    const html = `<button type="button" class="to-at" data-t="at"${whyNot(s.at, G.model) ? " disabled" : ""}><i></i><span>${name(s.at, null)}</span></button>
      <h2>${esc(s.title)}</h2><p>${esc(s.text)}</p>${no ? `<p class="to-no">${no}</p>` : ""}
      ${line("change", "Yours to change", s.change, 0)}${line("from", "Comes from", s.from, s.change?.length || 0)}`;
    if (said !== html) { card.querySelector(".to-body").innerHTML = said = html; card.querySelector(".to-body").scrollTop = 0; }
    card.querySelector(".to-n").textContent = on.own ? "From a dashboard" : `Tour · ${on.i + 1} of ${n}`;
    card.querySelector(".to-more").textContent = last && !on.own ? "The tour stays in the chat." : "";
    card.querySelector("[data-t=back]").hidden = !!on.own;
    card.querySelector("[data-t=back]").disabled = on.i === 0;
    card.querySelector("[data-t=next]").textContent = last ? "Done" : "Next";
  }

  // ---------- where things are

  // How far the screen goes before the card covers it (on a phone it lies along the bottom).
  const room = () => { const v = grid.viewSize(); return { w: v.w, h: phone() && card ? v.h - card.offsetHeight - GAP * 2 : v.h }; };
  function boxes(p) {
    if (!p || p.sheet !== G.sid || whyNot(p, G.model)) return [];
    if (p.chart) { const b = chart(p.chart).box(); return b ? [b] : []; }
    const L = grid.L, z = grid.zoom(), g = regionOf(p), top = (HH + (g.r1 >= L.fr ? L.frH : 0)) * z, left = (HW + (g.c1 >= L.fc ? L.fcW : 0)) * z;
    if (g.r1 >= L.nRows || g.c1 >= L.nCols) return [];
    // under the frozen rows and columns it isn't seen
    return grid.boxesOf(g).map((b) => { const x = Math.max(b.x, left), y = Math.max(b.y, top); return { x, y, w: b.x + b.w - x, h: b.y + b.h - y }; }).filter((b) => b.w > 1 && b.h > 1);
  }
  // The block into view: whole when it fits, else its top left; on a phone the sheet zooms out for one that is wider.
  function bring(p) {
    if (p.chart) return chart(p.chart).bring();
    const g = regionOf(p);
    if (on.own && g.r1 < 12) g.r1 = 0;       // the names of the columns with them
    if (g.r2 >= grid.L.nRows || g.c2 >= grid.L.nCols) grid.layout();
    const L = grid.L, sc = grid.scroller, left = HW + (g.c1 >= L.fc ? L.fcW : 0), top = HH + (g.r1 >= L.fr ? L.frH : 0);
    const raw = () => { const l = grid.boxesOf(g), x = Math.min(...l.map((b) => b.x)), y = Math.min(...l.map((b) => b.y)); return { x, y, w: Math.max(...l.map((b) => b.x + b.w)) - x, h: Math.max(...l.map((b) => b.y + b.h)) - y }; };
    if (phone()) { const z = grid.zoom(), b = raw(), want = Math.min(on.zoom, Math.max(0.6, chartZoom({ w: room().w, h: 1e6 }, left, top, b.w / z, 1))); if (z !== want) grid.zoomTo(want, 0, 0); }
    const z = grid.zoom(), v = room(), b = raw();
    if (g.c1 < L.fc && g.c2 >= L.fc) sc.scrollLeft = 0;
    else if (g.c1 >= L.fc && (b.x < left * z || b.x + b.w > v.w - 24)) sc.scrollLeft += b.w <= v.w - left * z - 24 && b.x >= left * z ? b.x + b.w - v.w + 24 : b.x - left * z - (b.w <= v.w - left * z - 24 ? 8 : 0);
    if (g.r1 < L.fr && g.r2 >= L.fr) sc.scrollTop = 0;
    else if (g.r1 >= L.fr && (b.y < top * z || b.y + b.h > v.h - 24)) { const fits = b.h <= v.h - top * z - 24; sc.scrollTop += b.y - top * z - (fits ? Math.min(60, (v.h - top * z - b.h) / 2) : 0); }
  }
  // The card in the corner where it covers least of what is lit, the one it is in first.
  function settle() {
    if (phone()) { card.dataset.spot = "phone"; return; }
    const v = grid.viewSize(), w = card.offsetWidth, h = card.offsetHeight, s = step(), lit = (shown(s) ? [shown(s)] : [s.at, ...(s.also || []), ...(s.change || [])]).flatMap(boxes);
    const at = { br: [v.w - w - 24, v.h - h - 20], bl: [HW + GAP, v.h - h - 20], tr: [v.w - w - 24, HH + GAP], tl: [HW + GAP, HH + GAP] };
    const over = ([x, y]) => lit.reduce((n, b) => n + Math.max(0, Math.min(b.x + b.w, x + w) - Math.max(b.x, x)) * Math.max(0, Math.min(b.y + b.h, y + h) - Math.max(b.y, y)), 0);
    spot = [spot, "br", "tr", "bl", "tl"].reduce((best, k) => (over(at[k]) < over(at[best]) ? k : best));
    card.dataset.spot = spot;
  }

  // With every drawing: what is lit where the cells are now.
  function place() {
    if (!on) return;
    if (G.viewing || !step()) return stop();
    // the window got wider or narrower, a phone was turned: the card and the cells find their places again
    const size = grid.viewSize(), was = on.size;
    on.size = size;
    if (was && size.w > 0 && was.w !== size.w) return show();
    if (was && was.h !== size.h) settle();
    draw();
    const s = step(), v = size, one = shown(s), main = one ? boxes(one) : [s.at, ...(s.also || [])].flatMap(boxes), ours = one && on.k < (s.change?.length || 0);
    const change = one ? (ours ? main : []) : (s.change || []).flatMap(boxes), from = one ? (ours ? [] : main) : (s.from || []).flatMap(boxes);
    const rect = (b, cls, grow = 0) => `<rect class="${cls}" x="${(b.x - grow).toFixed(1)}" y="${(b.y - grow).toFixed(1)}" width="${Math.max(0, b.w + 2 * grow).toFixed(1)}" height="${Math.max(0, b.h + 2 * grow).toFixed(1)}" rx="3"/>`;
    const lit = [...main, ...change, ...from], elsewhere = !lit.length;
    svg.innerHTML = elsewhere ? "" : `<mask id="sx-tour-m"><rect width="${v.w}" height="${v.h}" fill="#fff"/>${lit.map((b) => rect(b, "hole", 1)).join("")}</mask>
      <rect class="pale" width="${v.w}" height="${v.h}" mask="url(#sx-tour-m)"/>${one ? "" : main.map((b) => rect(b, "at", 1)).join("")}${from.map((b) => rect(b, "from")).join("")}${change.map((b) => rect(b, "change")).join("")}`;
  }
  onDraw(place);

  // Tours that came in since the page opened. The last one starts by itself, unless the person is in the middle of something.
  function news() {
    if (on) { if (!now()) stop(); else place(); }
    const fresh = all().filter((x) => !known.has(x.mid)), x = fresh.at(-1);
    for (const y of fresh) known.add(y.mid);
    if (!x) return;
    const el = document.activeElement, typing = G.editing || (el && !stage.contains(el) && el.matches?.("input, textarea, select, [contenteditable]")) || document.querySelector("dialog[open]");
    if (on || G.viewing || typing) toast("Your agent made a tour of this sheet.", { ms: 15000, action: { label: "Start", onClick: () => start(x.tid, x.mid) } });
    else start(x.tid, x.mid, { quiet: true });
  }

  Object.assign(X.tour, { on: () => !!on, stop, tab: () => on?.tab });
  return { start, cells, stop, news, on: () => !!on };
}
