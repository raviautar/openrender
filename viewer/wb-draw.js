// OpenRender whiteboard drawing: one DOM element per item (board-ops.js lists the kinds), in canvas pixels
// inside the page's world layer. whiteboard.js places them and keeps them in step with the data.

import { FILLS, INKS, SHAPES, tableGrid } from "./board-ops.js";
import { roundedPath, midpoint, boundsOfPoints } from "./board-geom.js";
import { stickerSvg } from "./stickers.js";
import { icon } from "./ui.js";
import { safeHref } from "./links.js";
import { fillRich, hasRefs } from "./wb-refs.js";
import { DELETED } from "./page-refs.js";
import { shapePath } from "./wb-shapes.js";

export { shapePath };

export const TEXT_SIZES = [["Small", 14], ["Medium", 16], ["Large", 28], ["Title", 48], ["Huge", 96]];
export const PEN = { pen: { width: 2.5, opacity: 1 }, marker: { width: 7, opacity: 0.92 }, highlighter: { width: 20, opacity: 0.34 } };
export const SHAPE_LABELS = {
  rect: "Rectangle", ellipse: "Ellipse", pill: "Pill", diamond: "Diamond", hexagon: "Hexagon", parallelogram: "Parallelogram",
  cylinder: "Database", queue: "Queue", document: "Document", cloud: "Cloud", person: "Person",
};

export const fillOf = (v, d = FILLS.yellow) => (v == null ? d : FILLS[v] || v);
// "ink" follows the theme: dark on a light board, light on a dark one, and always dark on a sticky or a shape
// (onFill), whose colours stay the same in both.
export const inkOf = (v, d = "var(--wb-ink)", onFill = false) =>
  (v == null || v === "" ? d : v === "ink" ? (onFill ? "var(--wb-note-ink)" : "var(--wb-ink)") : INKS[v] || v);

const SVGNS = "http://www.w3.org/2000/svg";
export function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function box(el, x, y, w, h) {
  el.style.left = x + "px";
  el.style.top = y + "px";
  if (w != null) el.style.width = w + "px";
  if (h != null) el.style.height = h + "px";
}

function textStyle(el, it, defSize, onFill = false) {
  const s = el.style;
  s.fontSize = (it.size || it.textSize || defSize) + "px";
  s.fontWeight = it.bold ? "650" : "";
  s.fontStyle = it.italic ? "italic" : "";
  s.textDecoration = it.underline ? "underline" : "";
  if (it.color) s.color = inkOf(it.color, undefined, onFill);
  if (it.align) s.textAlign = it.align;
}

// A sticky's words get smaller until they fit it, down to 10 px (its own size, when set, stays as it is). The
// box must be on the page to be measured; a box not yet there is left as it is.
export function fitText(t, max = 16, min = 10) {
  fitAll([t], max, min);
}

// Many at once: their sizes are written together and read together, so the page is laid out once per step down (at
// most seven times) instead of once per sticky, which took 7 s for a board of 1,800 stickies.
export function fitAll(list, max = 16, min = 10) {
  let left = list.filter((t) => t.isConnected);
  for (const t of left) t.style.fontSize = max + "px";
  for (let size = max; left.length && size > min;) {
    left = left.filter((t) => t.scrollHeight > t.clientHeight + 1);
    size -= 1;
    for (const t of left) t.style.fontSize = size + "px";
  }
}

// The stickies drawn before the next frame, fitted together on it.
const toFit = new Set();
let fitting = 0;
function fitSoon(t) {
  toFit.add(t);
  fitting ||= requestAnimationFrame(() => {
    fitting = 0;
    const list = [...toFit];
    toFit.clear();
    fitAll(list);
  });
}

// An icon of a shape for the picker and the bar (24 × 24, stroked).
export function shapeIcon(shape, size = 18) {
  const flat = ["rect", "parallelogram", "document", "cylinder", "hexagon", "pill", "queue"].includes(shape);
  const p = shape === "person" ? shapePath(shape, 14, 18) : shapePath(shape, 18, flat ? 13 : 15);
  const dx = shape === "person" ? 5 : 3, dy = shape === "person" ? 2.5 : flat ? 5.5 : 4.5;
  return `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(${dx} ${dy})"><path d="${p.d}"/>${p.extra ? `<path d="${p.extra}"/>` : ""}</g></svg>`;
}

// The words of a sticky, a shape or a text: plain, a list (each line an item) and/or a link, with mentions of and
// links to pages (page-refs.js) drawn as chips and links.
function textDiv(text, it = {}, ctx = {}) {
  const t = document.createElement("div");
  t.className = "wb-txt";
  const lines = String(text || "").split("\n");
  const pageOf = ctx.page || (() => null);
  const href = safeHref(it.link);
  const words = (s, host) => {
    if (hasRefs(s)) {
      const h = href ? Object.assign(document.createElement("a"), { className: "wb-link", href, target: "_blank", rel: "noopener noreferrer" }) : host;
      fillRich(h, s, pageOf);
      if (h !== host) host.append(h);
    } else if (href) {
      const a = document.createElement("a");
      a.className = "wb-link";
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = s;
      host.append(a);
    } else host.append(document.createTextNode(s));
  };
  if ((it.list === "bullet" || it.list === "number") && text) {
    const l = document.createElement(it.list === "number" ? "ol" : "ul");
    l.className = "wb-list";
    for (const line of lines) { const li = document.createElement("li"); words(line, li); l.append(li); }
    t.append(l);
  } else if ((href || hasRefs(text)) && text) words(text, t);
  else t.textContent = text || "";
  return t;
}

// A page card: a small picture of the page's items, then the pages icon, its name and its parent. ctx.page(id)
// gives {name, parentName} (null for a page that is gone) and ctx.preview(id) the picture as SVG markup.
function drawPageCard(el, it, ctx) {
  const p = ctx.page?.(it.target) || null;
  el.dataset.pref = it.target;
  if (!p) el.classList.add("wb-gone");
  const prev = document.createElement("div");
  prev.className = "pc-prev";
  if (p) prev.innerHTML = ctx.preview?.(it.target) || "";
  const foot = document.createElement("div");
  foot.className = "pc-foot";
  foot.innerHTML = `${icon("pages", 18)}<span class="pc-words"><b></b><span class="pc-par"></span></span>`;
  foot.querySelector("b").textContent = p ? p.name : DELETED;
  foot.querySelector(".pc-par").textContent = p ? p.parentName || "" : "";
  el.title = p ? `Open ${p.name}` : "This page was deleted";
  el.append(prev, foot);
}

// The colour of a heat map cell: from the lightest to the strongest blue as its number goes from the column's
// lowest to its highest.
function heatOf(v, min, max) {
  const f = max > min ? (v - min) / (max - min) : 1;
  const a = [234, 241, 255], b = [61, 109, 242];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * (0.12 + f * 0.75)));
  return { bg: `rgb(${c.join(",")})`, ink: f > 0.55 ? "#ffffff" : "" };
}
const numOf = (s) => {
  const m = /^\s*[-+]?[$€£]?\s*(-?\d[\d,]*(?:\.\d+)?)\s*%?\s*$/.exec(String(s || ""));
  return m ? Number(m[1].replace(/,/g, "")) : null;
};

// A table item's element: rows of short words, the first one bold, cells filled or coloured by a heat map. Its columns
// and rows are as tableGrid (board-ops.js) has them.
export function drawTable(it, ctx = {}) {
  const t = document.createElement("table");
  const grid = tableGrid(it);
  t.className = grid.wraps ? "wb-tbl wraps" : "wb-tbl";
  if (it.size > 0) t.style.fontSize = it.size + "px";
  const rows = Array.isArray(it.rows) ? it.rows : [[""]];
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const head = it.header !== false;
  const heat = new Map();
  for (const c of Array.isArray(it.heat) ? it.heat : []) {
    const vals = rows.slice(head ? 1 : 0).map((r) => numOf(r[c])).filter((v) => v != null);
    if (vals.length) heat.set(c, { min: Math.min(...vals), max: Math.max(...vals) });
  }
  const cg = document.createElement("colgroup");
  for (let c = 0; c < cols; c++) { const col = document.createElement("col"); col.style.width = grid.wraps ? (100 * grid.cols[c]) / it.w + "%" : 100 / cols + "%"; cg.append(col); }
  t.append(cg);
  const body = document.createElement("tbody");
  rows.forEach((r, ri) => {
    const tr = document.createElement("tr");
    if (grid.wraps) tr.style.height = grid.rows[ri] + "px";
    for (let c = 0; c < cols; c++) {
      const td = document.createElement(ri === 0 && head ? "th" : "td");
      td.dataset.r = ri;
      td.dataset.c = c;
      if (hasRefs(r[c])) fillRich(td, r[c], ctx.page || (() => null));
      else td.textContent = r[c] ?? "";
      const fill = it.fills?.[`${ri},${c}`];
      const h = heat.get(c), v = !(ri === 0 && head) && h ? numOf(r[c]) : null;
      if (fill) td.style.background = fillOf(fill);
      else if (v != null) { const hc = heatOf(v, h.min, h.max); td.style.background = hc.bg; if (hc.ink) td.style.color = hc.ink; }
      tr.append(td);
    }
    body.append(tr);
  });
  t.append(body);
  return t;
}

// The element for any item but a connector. ctx: {assetUrl(src)}.
export function drawItem(id, it, ctx) {
  let el;
  switch (it.kind) {
    case "sticky": {
      el = document.createElement("div");
      el.className = "wb-item wb-sticky";
      box(el, it.x, it.y, it.w, it.h);
      el.style.background = fillOf(it.fill);
      if (it.rot) el.style.transform = `rotate(${it.rot}deg)`;
      const t = textDiv(it.text, it, ctx);
      textStyle(t, it, 16, true);
      el.append(t);
      if (!it.size && !it.textSize && it.text) fitSoon(t);
      if (it.author) {
        const a = document.createElement("div");
        a.className = "wb-author";
        a.textContent = it.author;
        el.append(a);
      }
      break;
    }
    case "shape": {
      el = document.createElement("div");
      el.className = "wb-item wb-shape";
      box(el, it.x, it.y, it.w, it.h);
      const p = shapePath(SHAPES.includes(it.shape) ? it.shape : "rect", it.w, it.h);
      const bw = it.border ?? 0;
      const svg = svgEl("svg", { width: it.w, height: it.h, viewBox: `0 0 ${it.w} ${it.h}` });
      const fill = fillOf(it.fill, FILLS.grey);
      // A white shape with no border would vanish into the board: it keeps a hairline, as a section does.
      const hair = !bw && String(fill).toLowerCase() === FILLS.white;
      const stroke = bw ? inkOf(it.borderColor) : hair ? "#c9cfdb" : "none";
      svg.append(svgEl("path", { d: p.d, fill, stroke, "stroke-width": bw || (hair ? 1 : 0), "vector-effect": "non-scaling-stroke" }));
      if (p.extra) svg.append(svgEl("path", { d: p.extra, fill: "none", stroke: bw ? stroke : "rgba(31,36,51,0.28)", "stroke-width": bw || 1.2 }));
      el.append(svg);
      const t = textDiv(it.text, it, ctx);
      Object.assign(t.style, { left: p.inset[0] * 100 + "%", right: p.inset[0] * 100 + "%", top: p.inset[1] * 100 + "%", bottom: (it.shape === "cylinder" ? 0.06 : p.inset[1]) * 100 + "%" });
      textStyle(t, it, 16, true);
      el.append(t);
      break;
    }
    case "text": {
      el = document.createElement("div");
      el.className = "wb-item wb-text";
      box(el, it.x, it.y);
      // As wide as its words, up to w; centred or to the right it takes all of w, or there is nothing to align in.
      if (it.w) el.style[it.align === "center" || it.align === "right" ? "width" : "maxWidth"] = it.w + "px";
      const t = textDiv(it.text, it, ctx);
      textStyle(t, it, 16);
      el.append(t);
      break;
    }
    case "section": {
      el = document.createElement("div");
      el.className = "wb-item wb-section" + (it.locked ? " locked" : "");
      box(el, it.x, it.y, it.w, it.h);
      // a white section is the board's section colour, so it turns dark with the board and what's on it stays readable
      if (it.fill) el.style.background = it.fill === "white" ? "var(--wb-section-white)" : fillOf(it.fill);
      const t = document.createElement("div");
      t.className = "wb-sec-title";
      t.textContent = it.title || "";
      if (it.size > 0) { t.style.fontSize = it.size + "px"; t.style.lineHeight = "1.3"; }
      if (!it.title) t.dataset.empty = "Title";
      el.append(t);
      break;
    }
    case "stroke": {
      const pen = PEN[it.tool] || PEN.pen;
      const sw = it.width || pen.width;
      el = svgEl("svg", { class: "wb-item wb-stroke", width: Math.max(1, it.w || 1), height: Math.max(1, it.h || 1) });
      box(el, it.x, it.y);
      const p = svgEl("path", { d: it.d, fill: "none", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round" });
      // A highlighter multiplies, so it keeps the dark ink; a light pen line gets a dark halo on a dark board, so it
      // still reads where it crosses a sticky, a shape or a picture.
      p.style.stroke = inkOf(it.color, undefined, it.tool === "highlighter");
      if (it.tool !== "highlighter" && (it.color == null || it.color === "" || it.color === "ink")) el.classList.add("ink-halo");
      if (pen.opacity < 1) p.style.opacity = pen.opacity;
      if (it.tool === "highlighter") el.style.mixBlendMode = "multiply";
      el.append(p);
      break;
    }
    case "sticker": {
      el = document.createElement("div");
      el.className = "wb-item wb-sticker";
      const s = it.size || 64;
      box(el, it.x, it.y, s, s);
      el.innerHTML = stickerSvg(it.name, it.initial, it.author);
      break;
    }
    case "image": {
      el = document.createElement("div");
      el.className = "wb-item wb-image";
      box(el, it.x, it.y, it.w, it.h);
      const img = document.createElement("img");
      img.alt = it.alt || "";
      img.draggable = false;
      img.decoding = "async";
      img.src = ctx.assetUrl(it.src);
      el.append(img);
      break;
    }
    case "table": {
      el = document.createElement("div");
      el.className = "wb-item wb-table";
      box(el, it.x, it.y, it.w, it.h);
      el.append(drawTable(it, ctx));
      break;
    }
    case "pagecard": {
      el = document.createElement("div");
      el.className = "wb-item wb-pagecard wb-pref";
      box(el, it.x, it.y, it.w, it.h);
      drawPageCard(el, it, ctx);
      break;
    }
    // A video: its poster (or first frame) with a play button; it plays where it is.
    case "video": {
      el = document.createElement("div");
      el.className = "wb-item wb-video";
      box(el, it.x, it.y, it.w, it.h);
      const v = document.createElement("video");
      v.preload = "metadata";
      v.playsInline = true;
      v.src = ctx.assetUrl(it.src);
      if (it.poster) v.poster = ctx.assetUrl(it.poster);
      const play = document.createElement("button");
      play.type = "button";
      play.className = "wb-play";
      play.setAttribute("aria-label", "Play the video");
      play.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
      play.addEventListener("pointerdown", (e) => { if (e.button !== 2) e.stopPropagation(); });
      play.addEventListener("click", (e) => {
        e.stopPropagation();
        el.classList.add("playing");
        v.controls = true;
        v.play().catch(() => {});
      });
      v.addEventListener("pointerdown", (e) => { if (v.controls && e.button !== 2) e.stopPropagation(); });
      v.addEventListener("ended", () => { el.classList.remove("playing"); v.controls = false; });
      el.append(v, play);
      break;
    }
    default:
      el = document.createElement("div");
      el.className = "wb-item";
  }
  if (id) el.dataset.item = id;
  return el;
}

// A connector through the points: the line, its heads, and its label (size: board-geom's labelSize) halfway or at pts.label.
export function drawConnector(id, it, pts, size) {
  const el = document.createElement("div");
  el.className = "wb-item wb-conn";
  if (id) el.dataset.item = id;
  if (!pts || pts.length < 2) return el;
  const sw = it.width || 2;
  const color = inkOf(it.color, "var(--wb-line)");
  if (color.startsWith("var(")) el.classList.add("ink-halo");
  const pad = 14 + sw * 2;
  const bb = boundsOfPoints(pts);
  const x0 = bb.x - pad, y0 = bb.y - pad;
  box(el, x0, y0, bb.w + pad * 2, bb.h + pad * 2);
  const svg = svgEl("svg", { width: bb.w + pad * 2, height: bb.h + pad * 2 });
  const local = pts.map((p) => ({ x: p.x - x0, y: p.y - y0 }));
  const head = it.head || "end";
  const hl = 9 + sw * 1.5, hw = 8 + sw * 1.5;
  // The line stops a little short of a head, so its end does not poke through the tip.
  const trimmed = local.map((p) => ({ ...p }));
  const trim = (a, b) => { const l = Math.hypot(a.x - b.x, a.y - b.y) || 1; const t = Math.min(hl * 0.7, l * 0.5); a.x += (b.x - a.x) / l * t; a.y += (b.y - a.y) / l * t; };
  if (head === "end" || head === "both") trim(trimmed[trimmed.length - 1], trimmed[trimmed.length - 2]);
  if (head === "both") trim(trimmed[0], trimmed[1]);
  const d = roundedPath(trimmed);
  svg.append(svgEl("path", { class: "hit", d: roundedPath(local), fill: "none", stroke: "transparent", "stroke-width": 14 }));
  const line = svgEl("path", { class: "line", d, fill: "none", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round" });
  line.style.stroke = color;
  if (it.dash) line.setAttribute("stroke-dasharray", `${sw * 3} ${sw * 2.6}`);
  svg.append(line);
  const arrow = (tip, from) => {
    const l = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
    const ux = (tip.x - from.x) / l, uy = (tip.y - from.y) / l;
    const bx = tip.x - ux * hl, by = tip.y - uy * hl;
    const p = svgEl("path", { class: "head", d: `M${tip.x} ${tip.y}L${bx - uy * hw / 2} ${by + ux * hw / 2}L${bx + uy * hw / 2} ${by - ux * hw / 2}Z`, "stroke-linejoin": "round", "stroke-width": 1 });
    p.style.fill = color;
    p.style.stroke = color;
    svg.append(p);
  };
  if (head === "end" || head === "both") arrow(local[local.length - 1], local[local.length - 2]);
  if (head === "both") arrow(local[0], local[1]);
  el.append(svg);
  if (it.label) {
    const m = pts.label ? { x: pts.label.x - x0, y: pts.label.y - y0 } : midpoint(local);
    const lab = document.createElement("div");
    lab.className = "wb-label";
    lab.textContent = it.label;
    if (size > 13) lab.style.fontSize = size + "px";
    lab.style.left = m.x + "px";
    lab.style.top = m.y + "px";
    el.append(lab);
  }
  return el;
}
