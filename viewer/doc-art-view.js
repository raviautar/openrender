// Chart and diagram blocks as the doc page shows them (doc-editor.js draws every block; these two are drawn here).
// A chart is SVG in the page's own colours at the width it has; a diagram is an image from the sandbox (doc-diagram.js),
// fetched once there is one. Editing them is doc-art-panel.js.

import { readArt, artAlt, artTable, artProblem, chartPicture, chartNumbers, svgUrl, THEMED } from "./doc-art.js";
import { icon } from "./ui.js";
import { later, whenIn, lineBack } from "./later.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sys = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
export const isDark = () => { const t = document.documentElement.dataset.theme; return t === "dark" || (t !== "light" && !!sys?.matches); };

const WARN = '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16v.2"/></svg>';

const DRAWS = later("./doc-diagram.js", { rare: true });
let D = null;                         // doc-diagram.js, once a doc has a diagram
const codes = new Map();              // a number an element carries -> the code it shows
const numbers = new Map();
const last = new Map();               // block id -> its last good picture, shown while the next one is drawn or the code is wrong
const watchers = new Set();
export const onDiagram = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
export const diagramOf = (code) => D?.drawn(code, isDark()) || null;
export async function drawLight(code) { D ||= await DRAWS(); return D.drawDiagram(code, false); }

function numberOf(code) {
  if (!numbers.has(code)) { const n = String(numbers.size + 1); numbers.set(code, n); codes.set(n, code); }
  return numbers.get(code);
}

const picture = (p, alt) => `<img src="${svgUrl(p.svg)}" width="${Math.round(p.w)}" height="${Math.round(p.h)}" style="--w:${Math.round(p.w)}px" alt="${esc(alt)}" draggable="false">`;

// What the diagram's box holds now: its picture, or that it is being drawn, or what is wrong with it and its code.
function diagramInner(code, alt, bid) {
  const r = diagramOf(code), was = last.get(bid);
  if (r?.svg) { if (bid) last.set(bid, r); return picture(r, alt); }
  if (r?.error) return `${was ? `<div class="art-stale">${picture(was, alt)}</div>` : ""}<div class="art-bad" role="status">${WARN}<span>${esc(r.error.message)}</span></div>${was ? "" : `<pre class="art-code">${esc(code.trim())}</pre>`}`;
  return was ? `<div class="art-stale">${picture(was, alt)}</div>` : `<div class="art-wait">Drawing the diagram…</div>`;
}
function fill(box) {
  const code = codes.get(box.dataset.dg), fig = box.closest(".art"), bid = box.closest(".blk")?.dataset.bid;
  if (code == null) return;
  box.innerHTML = diagramInner(code, box.getAttribute("aria-label") || "", bid);
  fig?.classList.toggle("wrong", !!diagramOf(code)?.error);
}
async function want(code) {
  D ||= await whenIn(DRAWS);
  let r = null;
  try { r = await D.drawDiagram(code, isDark()); } catch { return; }
  const n = numbers.get(code), boxes = () => document.querySelectorAll(`.art-pic[data-dg="${n}"]`);
  for (const box of boxes()) fill(box);
  for (const fn of watchers) fn(code);
  // (what draws it didn't come: the line is down)
  if (r?.again) { await lineBack(); if (boxes().length) want(code); }
}
// Another theme: every diagram on the page in its colours. (A chart's colours are the page's: nothing to do.)
function again() { for (const box of document.querySelectorAll(".art-pic[data-dg]")) { const code = codes.get(box.dataset.dg); if (code != null) { fill(box); want(code); } } }
if (typeof document === "object" && typeof MutationObserver === "function") {
  sys?.addEventListener?.("change", again);
  new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

// On a phone a wide diagram scrolls sideways (doc-art.css): its box fades out on the side where more of it is, so it
// reads as cut on purpose, not cut off.
function edges(box) {
  const rest = box.scrollWidth - box.clientWidth - box.scrollLeft;
  box.classList.toggle("more-r", rest > 2);
  box.classList.toggle("more-l", box.scrollLeft > 2);
}
if (typeof document === "object" && typeof addEventListener === "function") {
  document.addEventListener("scroll", (e) => { if (e.target?.classList?.contains("art-pic")) edges(e.target); }, true);
  document.addEventListener("load", (e) => { const box = e.target?.closest?.(".art.diagram .art-pic"); if (box) edges(box); }, true);
  addEventListener("resize", () => { for (const box of document.querySelectorAll(".art.diagram .art-pic")) edges(box); });
}

// A chart is drawn again when its box gets wider or narrower, so its words stay the size of the page's.
const FONT = "var(--doc-chart-font, var(--sans))";      // (its design system's: artifact.js docSystem)
const chartAt = (c, w) => chartPicture(c, { w, theme: THEMED, font: FONT })?.svg || "";
const sized = typeof ResizeObserver === "function" ? new ResizeObserver((es) => {
  for (const { target: box, contentRect: r } of es) {
    const w = Math.round(r.width);
    if (!box.isConnected || w < 40 || Math.abs(w - (box._w || 0)) < 2) continue;
    box._w = w;
    box.innerHTML = chartAt(box._c, w);
  }
}) : null;

// Fills el, the block's element (.blk), for block b. deco: the comments and suggestions on it (doc-side.js). still: only a
// picture of it, nothing to press (a version, a suggestion); readOnly: a chart's numbers can be asked for.
export function drawArt(el, b, { deco = null, readOnly = false, still = false } = {}) {
  const a = readArt(b), alt = artAlt(b), chart = b.type === "chart", what = chart ? "chart" : "diagram";
  const empty = !chart && !a.code.trim();
  const problem = chart ? (chartNumbers(a).ys.length ? a.problem : a.problem || artProblem(b)) : empty ? artProblem(b) : null;
  const marks = (deco?.marks || []).map((m) => `<button type="button" tabindex="-1" class="dm ${esc(m.cls || "")} art-mark" ${Object.entries(m.data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")} aria-label="${m.data?.thread ? "Open the comment" : "Open the suggestion"}">${icon(m.data?.thread ? "comment" : "edit", 13)}</button>`).join("");
  const inner = chart ? chartAt(a, 640) : empty ? "" : diagramInner(a.code, alt, b.id);
  const n = chart || empty ? "" : numberOf(a.code);
  el.contentEditable = "false";
  el.innerHTML = `<figure class="art ${what}${a.width ? " sized" : ""}${marks ? " marked" : ""}${!chart && diagramOf(a.code)?.error ? " wrong" : ""}"${a.width ? ` style="--art-w:${a.width}%;--w:${a.width / 100}"` : ""}>
    <div class="art-pic"${n ? ` data-dg="${n}"` : ""}${inner || n ? ` role="img" aria-label="${esc(alt)}"` : ""}>${inner}</div>
    ${problem ? `<div class="art-bad" role="status">${WARN}<span>${esc(problem)}</span></div>` : ""}
    ${a.caption ? `<figcaption>${esc(a.caption)}</figcaption>` : ""}
    ${marks ? `<div class="art-marks">${marks}</div>` : ""}
    ${still ? "" : readOnly ? (artTable(b) ? `<div class="art-bar"><button type="button" data-x="numbers">${icon("list", 14)}Numbers</button></div>` : "") : `<div class="art-bar"><button type="button" data-x="edit" tabindex="-1">${icon("edit", 14)}${chart ? "Edit data" : "Edit code"}</button><button type="button" class="icon-btn" data-x="more" tabindex="-1" aria-label="More for this ${what}" aria-haspopup="menu">${icon("more", 15)}</button></div><span class="art-grip" aria-hidden="true"></span>`}
  </figure>`;
  if (chart && inner) { const box = el.querySelector(".art-pic"); box._c = a; box._w = 640; sized?.observe(box); }
  if (n && !diagramOf(a.code)) want(a.code);
}
