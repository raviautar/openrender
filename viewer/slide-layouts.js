// OpenRender slides: the slide file, the deck's theme and the eleven layouts. Plain JavaScript, no DOM: the page,
// the server, the MCP tools and the tests share it.
//
// A deck is project/deck.json (viewer/deck-ops.js) and one HTML file per slide in project/, 1920 × 1080 (16:9),
// 1440 × 1080 (4:3) or another size whose short side is 1080. Each slide loads ./theme.css (the deck's fonts, colours and eight text styles, as classes) and
// ./support.js (the board shim, so every tool inside a board works on a slide too):
//
//   <!doctype html>
//   <html lang="en"><head><meta charset="utf-8">
//   <link rel="stylesheet" href="./theme.css">
//   <script src="./support.js"></script>
//   </head>
//   <body class="slide layout-title">
//     <h1 class="t-display" data-oa-placeholder="Presentation title"></h1>
//     <p class="t-lead" data-oa-placeholder="A one-line subtitle for the presentation."></p>
//   </body></html>
//
// The body is a column (flex): layouts flow inside it. Things added from the toolbar are placed absolutely, where
// they are dropped. An element with data-oa-placeholder shows that text in grey while it is empty, and is hidden
// when presenting and exporting. data-oa-image marks the empty picture of a layout; data-oa-shape names a shape.

import { SKIP, parse, bodyOf, kids, attrOf, textOf, textHash, styleOf, patchStyle, restyled, styleText } from "./board-source.js";
import { dict } from "./own.js";

export const SIZES = dict({
  "16:9": { w: 1920, h: 1080, name: "Widescreen" },
  "4:3": { w: 1440, h: 1080, name: "Standard" },
});
// Any other size, as an imported deck may have: "1728x1080", its short side 1080.
export function customSize(s) {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(String(s ?? "")), w = Number(m?.[1]), h = Number(m?.[2]);
  return m && Math.min(w, h) === 1080 && Math.max(w, h) <= 4320 ? { w, h, name: "Custom" } : null;
}
export const sizeOf = (s) => (Object.hasOwn(SIZES, s) ? SIZES[s] : customSize(s) || SIZES["16:9"]);
export const isSize = (s) => Object.hasOwn(SIZES, s) || !!customSize(s);

// The eight text styles, as classes in theme.css. size in slide pixels.
export const TEXT_STYLES = [
  { id: "display", name: "Display", cls: "t-display", size: 128, weight: 700, lh: "1.05", ls: "-0.02em" },
  { id: "h1", name: "Heading 1", cls: "t-h1", size: 96, weight: 700, lh: "1.1", ls: "-0.015em" },
  { id: "h2", name: "Heading 2", cls: "t-h2", size: 64, weight: 700, lh: "1.15", ls: "-0.01em" },
  { id: "h3", name: "Heading 3", cls: "t-h3", size: 44, weight: 600, lh: "1.2", ls: "0" },
  { id: "lead", name: "Lead", cls: "t-lead", size: 40, weight: 400, lh: "1.35", ls: "0" },
  { id: "eyebrow", name: "Eyebrow", cls: "t-eyebrow", size: 24, weight: 700, lh: "1.3", ls: "0.12em", upper: true },
  { id: "body", name: "Body", cls: "t-body", size: 32, weight: 400, lh: "1.45", ls: "0" },
  { id: "caption", name: "Caption", cls: "t-caption", size: 24, weight: 400, lh: "1.4", ls: "0" },
];
export const STYLE_CLASSES = TEXT_STYLES.map((s) => s.cls);
// The text style a class attribute names, or null.
export function styleOfClass(cls) {
  const list = String(cls || "").split(/\s+/);
  return TEXT_STYLES.find((s) => list.includes(s.cls)) || null;
}
// The class attribute with its text style swapped for another (null: none).
export function withStyleClass(cls, id) {
  const list = String(cls || "").split(/\s+/).filter((c) => c && !STYLE_CLASSES.includes(c));
  const s = TEXT_STYLES.find((t) => t.id === id || t.cls === id || t.name === id);
  if (s) list.unshift(s.cls);
  return list.join(" ") || null;
}

// The deck's theme.css as a new deck gets it. --slide-bg is set by the deck's background (deck.json), through the
// board shim, so the theme only gives its fallback.
// A dark slide background takes light text: the deck's ink, lines, table fill, placeholders and accent turn
// light, so every slide stays readable without recolouring each text. A light background (or one that can't be
// read) changes nothing.
export function colourLuma(c) {
  const s = String(c || "").trim().toLowerCase();
  let r, g, b, m;
  const NAMED = dict({ black: "#000000", navy: "#000080", midnightblue: "#191970", darkblue: "#00008b", darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f", darkgreen: "#006400", maroon: "#800000", indigo: "#4b0082", purple: "#800080", darkred: "#8b0000", dimgray: "#696969", dimgrey: "#696969", white: "#ffffff" });
  if (NAMED[s]) return colourLuma(NAMED[s]);
  if (/^rgba\([^)]*,\s*0(\.0*)?\s*\)$/.test(s) || s === "transparent") return null;
  if ((m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/))) {
    const h = Number(m[1]) / 360, sa = Number(m[2]) / 100, l = Number(m[3]) / 100;
    const f = (n) => { const k = (n + h * 12) % 12, a = sa * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    [r, g, b] = [f(0), f(8), f(4)];
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  if ((m = s.match(/^#([0-9a-f]{3})$/))) [r, g, b] = [...m[1]].map((h) => parseInt(h + h, 16));
  else if ((m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/))) [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  else if ((m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/))) [r, g, b] = [m[1], m[2], m[3]].map(Number);
  else return null;
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export const isDarkColour = (c) => { const l = colourLuma(c); return l != null && l < 0.18; };
// theme: the deck's theme.css text, so a colour the deck chose itself (a brand accent, its own light ink) is kept:
// only the ones still as a new deck has them turn light.
export const THEME_DEFAULTS = { ink: "#141a2e", "ink-2": "#4a5470", accent: "#3d6df2", line: "#dfe4ee", soft: "#f2f4f9", placeholder: "#a3aab9" };
export function groundVars(bg, theme = null) {
  if (!isDarkColour(bg)) return {};
  const light = {
    ink: "#f4f6fb", "ink-2": "#c5cce0", accent: "#9db8ff", line: "rgba(255, 255, 255, 0.24)",
    soft: "rgba(255, 255, 255, 0.10)", placeholder: "rgba(255, 255, 255, 0.45)",
  };
  if (theme == null) return light;
  const out = {};
  for (const k of Object.keys(light)) {
    const m = new RegExp(`--${k.replace("-", "\\-")}\\s*:\\s*([^;]+);`).exec(String(theme));
    const own = m ? m[1].trim().toLowerCase() : null;
    if (!own || own === THEME_DEFAULTS[k]) out[k] = light[k];
  }
  return out;
}

export function themeCss() {
  const styles = TEXT_STYLES.map((s) => `.${s.cls} { font-size: ${s.size}px; font-weight: ${s.weight}; line-height: ${s.lh}; letter-spacing: ${s.ls};${s.upper ? " text-transform: uppercase; color: var(--accent);" : ""}${s.id === "caption" ? " color: var(--ink-2);" : ""}${s.id === "lead" ? " color: var(--ink-2);" : ""} }`).join("\n");
  return `/* The deck's theme: its fonts, its colours and its eight text styles. Every slide loads this file, so a change
   here restyles the whole deck. Text styles are classes: .t-display, .t-h1, .t-h2, .t-h3, .t-lead, .t-eyebrow,
   .t-body, .t-caption. */
@import url("https://fonts.googleapis.com/css2?family=Public+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,700&display=swap");

:root {
  --font: "Public Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --font-serif: Georgia, "Times New Roman", serif;
  --font-mono: ui-monospace, Menlo, "Courier New", monospace;
  --ink: #141a2e;
  --ink-2: #4a5470;
  --accent: #3d6df2;
  --line: #dfe4ee;
  --soft: #f2f4f9;
  --placeholder: #a3aab9;
  --pad-x: 128px;
  --pad-y: 104px;
}

html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
body.slide {
  box-sizing: border-box; position: relative; display: flex; flex-direction: column; justify-content: flex-start; gap: 28px;
  padding: var(--pad-y) var(--pad-x); background: var(--slide-bg, #ffffff); color: var(--ink);
  font: 400 32px/1.45 var(--font); -webkit-font-smoothing: antialiased;
}
body.slide h1, body.slide h2, body.slide h3, body.slide h4, body.slide p, body.slide blockquote, body.slide figure { margin: 0; }
body.slide img { max-width: 100%; }

${styles}

/* layouts */
body.layout-title, body.layout-section, body.layout-closing { justify-content: center; }
body.layout-section { gap: 20px; }
body.layout-bullets { gap: 22px; }
body.layout-bullets > .t-h2, body.layout-two-columns > .t-h2, body.layout-table > .t-h2 { margin-bottom: 26px; }
body.layout-quote { justify-content: center; gap: 36px; }
.oa-quote { font-weight: 600; }
.oa-bullet { display: list-item; list-style: disc outside; margin-left: 1.2em; padding-left: 0.2em; }
.oa-cols { display: flex; gap: 96px; }
.oa-col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
/* the picture on the left, its heading and words beside it, as PowerPoint's Picture with Caption */
body.layout-image-caption { display: grid; grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr); grid-template-rows: auto 1fr; column-gap: 72px; row-gap: 24px; }
body.layout-image-caption > .oa-image { grid-row: 1 / span 2; height: 100%; }
.oa-image { flex: 1 1 auto; min-height: 0; width: 100%; border-radius: 12px; background: var(--soft); object-fit: cover; display: block; }
div.oa-image { display: grid; place-items: center; }
.oa-table { border-collapse: collapse; width: 100%; font-size: 32px; line-height: 1.35; font-variant-numeric: tabular-nums; }
.oa-table th, .oa-table td { padding: 18px 24px; border-bottom: 2px solid var(--line); text-align: left; vertical-align: top; }
.oa-table th { background: var(--soft); font-weight: 600; }

/* shapes from the toolbar */
[data-oa-shape] { box-sizing: border-box; background: #c9d6f7; }
[data-oa-shape="rounded"] { border-radius: 28px; }
[data-oa-shape="ellipse"] { border-radius: 50%; }
[data-oa-shape="diamond"] { clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
[data-oa-shape="arrow-right"] { clip-path: polygon(0 30%, 62% 30%, 62% 0, 100% 50%, 62% 100%, 62% 70%, 0 70%); }
[data-oa-shape="arrow-left"] { clip-path: polygon(100% 30%, 38% 30%, 38% 0, 0 50%, 38% 100%, 38% 70%, 100% 70%); }
[data-oa-shape="arrow-up"] { clip-path: polygon(30% 100%, 30% 38%, 0 38%, 50% 0, 100% 38%, 70% 38%, 70% 100%); }
[data-oa-shape="arrow-down"] { clip-path: polygon(30% 0, 30% 62%, 0 62%, 50% 100%, 100% 62%, 70% 62%, 70% 0); }
[data-oa-shape="line"] { background: var(--ink); }
/* a link: the deck's accent, unless it or the words it is in have a colour of their own */
body.slide a:not([style*="color"]):not([style*="color"] a) { color: var(--accent); }
[data-oa-shape="arrow"] { background: var(--ink); clip-path: polygon(0 40%, 88% 40%, 88% 0, 100% 50%, 88% 100%, 88% 60%, 0 60%); }

/* placeholders: grey words while empty; hidden when presenting and in exports */
[data-oa-placeholder]:empty::before { content: attr(data-oa-placeholder); color: var(--placeholder); }
div[data-oa-image]:empty::before { font-size: 32px; }
html.oa-present [data-oa-placeholder]:empty:not(th):not(td) { display: none; }
html.oa-present [data-oa-placeholder]:empty::before { content: none; }
`;
}

// ---------- the eleven layouts
//
// A part: {tag, cls, ph (placeholder words), key (the name add_slide's text uses), text (real words)}; a list of
// parts (bullets) has list: true and ph as a list; a table has table: true; a picture has image: true; a part with
// kids holds other parts.

// Big numbers: its look is on its parts, so it shows in a deck whose theme.css is older than the layout.
const STATS = "flex: 1 1 auto; display: grid; grid-template-columns: 1fr 1fr; align-content: center; gap: 88px 112px";
const STAT = "display: flex; flex-direction: column; gap: 12px; padding-top: 32px; border-top: 3px solid var(--ink)";

export const LAYOUTS = [
  { id: "blank", name: "Blank", parts: [] },
  { id: "title", name: "Title", parts: [
    { tag: "h1", cls: "t-display", ph: "Presentation title", key: "title" },
    { tag: "p", cls: "t-lead", ph: "A one-line subtitle for the presentation.", key: "subtitle" },
  ] },
  { id: "section", name: "Section", parts: [
    { tag: "p", cls: "t-eyebrow", ph: "Part one", key: "eyebrow" },
    { tag: "h2", cls: "t-h1", ph: "Section title", key: "title" },
  ] },
  { id: "title-body", name: "Title + body", parts: [
    { tag: "h2", cls: "t-h2", ph: "Heading", key: "title" },
    { tag: "p", cls: "t-body", ph: "Say one thing on this slide, in a sentence or two.", key: "body" },
  ] },
  { id: "bullets", name: "Bullets", parts: [
    { tag: "h2", cls: "t-h2", ph: "Key points", key: "title" },
    { list: true, tag: "p", cls: "t-body oa-bullet", ph: ["First point", "Second point", "Third point"], key: "points" },
  ] },
  { id: "two-columns", name: "Two columns", parts: [
    { tag: "h2", cls: "t-h2", ph: "Compare", key: "title" },
    { tag: "div", cls: "oa-cols", kids: [
      { tag: "div", cls: "oa-col", kids: [
        { tag: "h3", cls: "t-h3", ph: "Left", key: "left_title" },
        { tag: "p", cls: "t-body", ph: "What this side says.", key: "left" },
      ] },
      { tag: "div", cls: "oa-col", kids: [
        { tag: "h3", cls: "t-h3", ph: "Right", key: "right_title" },
        { tag: "p", cls: "t-body", ph: "What the other side says.", key: "right" },
      ] },
    ] },
  ] },
  { id: "table", name: "Table", parts: [
    { tag: "h2", cls: "t-h2", ph: "Numbers", key: "title" },
    { table: true, key: "table" },
  ] },
  { id: "numbers", name: "Big numbers", parts: [
    { tag: "h2", cls: "t-h2", ph: "Heading", key: "title" },
    { tag: "div", cls: "oa-stats", style: STATS, kids: [
      { tag: "div", cls: "oa-stat", style: STAT, kids: [
        { tag: "p", cls: "t-h1", ph: "42", key: "figure1" },
        { tag: "p", cls: "t-body", ph: "What the number counts", key: "label1" },
      ] },
      { tag: "div", cls: "oa-stat", style: STAT, kids: [
        { tag: "p", cls: "t-h1", ph: "3×", key: "figure2" },
        { tag: "p", cls: "t-body", ph: "What the number counts", key: "label2" },
      ] },
      { tag: "div", cls: "oa-stat", style: STAT, kids: [
        { tag: "p", cls: "t-h1", ph: "8:15", key: "figure3" },
        { tag: "p", cls: "t-body", ph: "What the number counts", key: "label3" },
      ] },
      { tag: "div", cls: "oa-stat", style: STAT, kids: [
        { tag: "p", cls: "t-h1", ph: "90%", key: "figure4" },
        { tag: "p", cls: "t-body", ph: "What the number counts", key: "label4" },
      ] },
    ] },
  ] },
  { id: "quote", name: "Quote", parts: [
    { tag: "blockquote", cls: "t-h2 oa-quote", ph: "“A line worth remembering.”", key: "quote" },
    { tag: "p", cls: "t-caption", ph: "Who said it", key: "by" },
  ] },
  { id: "image-caption", name: "Image + caption", parts: [
    { image: true, ph: "Image", key: "image" },
    { tag: "h2", cls: "t-h2", ph: "What it shows", key: "title" },
    { tag: "p", cls: "t-body", ph: "A few words about the picture.", key: "caption" },
  ] },
  { id: "closing", name: "Closing", parts: [
    { tag: "h1", cls: "t-display", text: "Thank you", key: "title" },
    { tag: "p", cls: "t-lead", ph: "Questions, links, where to find us", key: "subtitle" },
  ] },
];
export const LAYOUT_IDS = LAYOUTS.map((l) => l.id);
export const layoutOf = (id) => LAYOUTS.find((l) => l.id === id || l.name.toLowerCase() === String(id || "").toLowerCase()) || null;
// The four the empty deck offers, and the six the strip under an untouched slide offers.
export const FIRST_LAYOUTS = ["title", "bullets", "image-caption", "blank"];
export const SWITCH_LAYOUTS = ["title", "title-body", "bullets", "two-columns", "image-caption", "blank"];

export const escText = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escAttr = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const words = (s) => escText(s).replace(/\r?\n/g, "<br>");

// Every key a layout's text can name, with its placeholder words (for the tools' help).
export function layoutKeys(layout) {
  const out = [];
  const walk = (parts) => {
    for (const p of parts) {
      if (p.kids) walk(p.kids);
      else if (p.key) out.push({ key: p.key, ph: Array.isArray(p.ph) ? p.ph.join(" / ") : p.ph || p.text || (p.table ? "rows" : "") });
    }
  };
  walk(layout.parts);
  return out;
}

// The words given for a part (textFor has put them under its key). A key is the part's own, or its placeholder's words.
const sameKey = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, "_");
const namesOf = (p) => [p.key, ...(Array.isArray(p.ph) ? [] : [p.ph]), p.text].filter(Boolean).map(sameKey);
function given(text, p) {
  if (!text || typeof text !== "object") return undefined;
  return text[p.key];
}

// Other words for a key, taken where the layout has the key and nothing else was given for it.
const ALSO = {
  points: ["body", "bullets", "bullet_points", "items", "list", "content", "text"], body: ["text", "content", "points", "bullets", "paragraph"],
  title: ["heading", "headline"], subtitle: ["subheading", "tagline", "body", "lead"], eyebrow: ["kicker", "label", "number", "subtitle"],
  table: ["rows", "cells", "data"], quote: ["text", "body"], by: ["author", "attribution", "source", "name"], image: ["src", "picture"], caption: ["title", "text"],
  left_title: ["left_heading", "title_left"], right_title: ["right_heading", "title_right"],
  left: ["left_body", "left_points", "left_text", "left_column", "body_left"], right: ["right_body", "right_points", "right_text", "right_column", "body_right"],
};

// text with every key one the layout has. A key it can't place is refused with the ones it takes: words that go nowhere
// would leave the slide's placeholders standing with nobody told.
export function textFor(layout, text) {
  const parts = [], walk = (l) => l.forEach((p) => (p.kids ? walk(p.kids) : p.key && parts.push(p)));
  walk(layout.parts);
  const out = {}, stray = [];
  for (const [k, v] of Object.entries(text)) {
    const p = parts.find((x) => x.key === sameKey(k)) || parts.find((x) => namesOf(x).includes(sameKey(k)));   // "left" is the column, though the heading's placeholder says Left
    if (p) out[p.key] = v; else stray.push(k);
  }
  const lost = stray.filter((k) => {
    const p = parts.find((x) => out[x.key] === undefined && ALSO[x.key]?.includes(sameKey(k)));
    if (p) out[p.key] = text[k];
    return !p && text[k] != null && text[k] !== "";
  });
  if (lost.length) throw new Error(`the layout ${layout.id} has no place for ${lost.join(", ")}; ${parts.length ? `its text takes ${parts.map((p) => p.key).join(", ")}` : `it takes no text: name a layout that does (${LAYOUT_IDS.filter((x) => x !== "blank").join(", ")}), or give html`}`);
  return out;
}

function partHtml(p, text, ind) {
  const pad = "  ".repeat(ind);
  if (p.cls === "oa-stats") {
    // Some of the numbers given: those alone, side by side, not the others' examples between them.
    const has = p.kids.filter((k) => k.kids.some((x) => ![undefined, null, ""].includes(given(text, x))));
    if (has.length && has.length < p.kids.length) p = { ...p, kids: has, style: p.style.replace("1fr 1fr", has.map(() => "1fr").join(" ")) };
  }
  if (p.kids) return `${pad}<${p.tag} class="${p.cls}"${p.style ? ` style="${escAttr(p.style)}"` : ""}>\n${p.kids.map((k) => partHtml(k, text, ind + 1)).join("\n")}\n${pad}</${p.tag}>`;
  const v = given(text, p);
  if (p.list) {
    const items = v == null ? null : Array.isArray(v) ? v : String(v).split(/\r?\n/).filter((x) => x.trim());
    if (items && items.length) return items.map((it) => `${pad}<${p.tag} class="${p.cls}" data-oa-placeholder="Point">${words(it)}</${p.tag}>`).join("\n");
    return p.ph.map((ph) => `${pad}<${p.tag} class="${p.cls}" data-oa-placeholder="${escAttr(ph)}"></${p.tag}>`).join("\n");
  }
  if (p.table) {
    const rows = Array.isArray(v) && v.length ? v.map((r) => (Array.isArray(r) ? r : [r])) : null;
    const cols = rows ? Math.max(1, ...rows.map((r) => r.length)) : 3;
    const head = rows ? rows[0] : [];
    const body = rows ? rows.slice(1) : [[], []];
    const cell = (tag, s, ph) => `<${tag}${ph && (s == null || s === "") ? ` data-oa-placeholder="${ph}"` : ""}>${s == null ? "" : words(s)}</${tag}>`;
    const out = [`${pad}<table class="oa-table">`, `${pad}  <tbody>`];
    out.push(`${pad}    <tr>${Array.from({ length: cols }, (_, i) => cell("th", head[i], "Column")).join("")}</tr>`);
    for (const r of body.length ? body : [[]]) out.push(`${pad}    <tr>${Array.from({ length: cols }, (_, i) => cell("td", r[i])).join("")}</tr>`);
    out.push(`${pad}  </tbody>`, `${pad}</table>`);
    return out.join("\n");
  }
  if (p.image) {
    if (v) return `${pad}<img class="oa-image" src="${escAttr(v)}" alt="">`;
    return `${pad}<div class="oa-image" data-oa-image data-oa-placeholder="${escAttr(p.ph)}"></div>`;
  }
  // A list in a text's place: bullets where it is body text (a column, say), else its lines.
  if (Array.isArray(v) && v.length > 1 && p.cls === "t-body") return v.map((it) => `${pad}<${p.tag} class="${p.cls} oa-bullet" data-oa-placeholder="Point">${words(it)}</${p.tag}>`).join("\n");
  const real = v != null ? (Array.isArray(v) ? v.join("\n") : String(v)) : p.text || "";
  const ph = p.ph || (p.text ? p.text : null);
  return `${pad}<${p.tag} class="${p.cls}"${ph ? ` data-oa-placeholder="${escAttr(ph)}"` : ""}>${words(real)}</${p.tag}>`;
}

// A whole slide file around the body's markup.
export function slideDoc(body, { layout = null, cls = null } = {}) {
  const classes = ["slide", layout ? `layout-${layout}` : null, cls].filter(Boolean).join(" ");
  const inner = String(body || "").replace(/^\n+/, "").trimEnd();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="./theme.css">
<script src="./support.js"></script>
</head>
<body class="${classes}">
${inner ? inner + "\n" : ""}</body>
</html>
`;
}

// A slide of a layout, its placeholders filled from text ({key or placeholder words: words}). decor: what the deck's
// layout of that kind puts on every slide (a deck from PowerPoint: its master's logo and band, deck.json's decor),
// before the parts, so they sit over it.
export function layoutHtml(id, text = null, decor = null) {
  const l = layoutOf(id);
  if (!l) throw new Error(`no layout ${JSON.stringify(id)}; the layouts are ${LAYOUT_IDS.join(", ")}`);
  const t = text && typeof text === "object" ? textFor(l, text) : null;
  return slideDoc([...(typeof decor === "string" && decor.trim() ? ["  " + decor.trim()] : []), ...l.parts.map((p) => partHtml(p, t, 1))].join("\n"), { layout: l.id });
}
// A deck's decor for a layout of ours, or null.
export const decorOf = (deck, layout) => (typeof deck?.decor?.[layout] === "string" ? deck.decor[layout] : null);

// html given for a slide: a whole file is kept (support.js added when it has none); a fragment of markup is put in
// a slide's body, which keeps the classes given (its layout's: those the slide had) when the markup has no <body> of its own.
export function slideFromHtml(html, classes = "") {
  const s = String(html ?? ""), bare = (cls) => cls.split(/\s+/).filter((c) => c && !/["<>]/.test(c) && c !== "slide").join(" ") || null;
  if (/<!doctype\s|<html[\s>]/i.test(s)) {
    if (/support\.js/.test(s)) return s;
    if (/<\/head>/i.test(s)) return s.replace(/<\/head>/i, `<script src="./support.js"></script>\n</head>`);
    return s.replace(/<html[^>]*>/i, (m) => `${m}\n<head><script src="./support.js"></script></head>`);
  }
  const body = /<body([^>]*)>([\s\S]*?)(?:<\/body>|$)/i.exec(s);
  if (body) {
    const cls = /class\s*=\s*"([^"]*)"/i.exec(body[1])?.[1] || "";
    return slideDoc(body[2], { cls: bare(cls) });
  }
  return slideDoc(s.trim(), { cls: bare(classes) });
}

// Whether a slide's text is its layout as it was made (nobody has typed in it yet).
export function untouched(text, layout, decor = null) {
  if (!layout || !layoutOf(layout)) return false;
  return textHash(text) === textHash(layoutHtml(layout, null, decor)) || (decor != null && textHash(text) === textHash(layoutHtml(layout)));
}

// ---------- reading a slide: its words in reading order, its placeholders

const INLINE = new Set(["br", "span", "a", "b", "strong", "i", "em", "u", "s", "sup", "sub", "small", "mark", "code", "font"]);
const LEAFY = (n) => kids(n).every((k) => INLINE.has(k.tag) && attrOf(k, "data-oa-placeholder") == null && !/position:\s*absolute/.test(attrOf(k, "style") || "") && LEAFY(k));
// A chart's kind and numbers, where its picture keeps them (lib/pptx-chart.mjs), or null.
function chartOfSvg(v) {
  try { const c = JSON.parse(v); return c && Array.isArray(c.series) ? { type: String(c.type || "chart"), title: String(c.title || ""), labels: c.labels || [], series: c.series.map((s) => ({ name: String(s?.name ?? ""), values: s?.values || [] })) } : null; } catch { return null; }
}
// [{words, tag, cls, placeholder?, empty?, missing?, image?, src?, chart?}] in reading order (the order of the file).
export function slideParts(text) {
  const root = parse(String(text || ""));
  const out = [];
  const walk = (n) => {
    for (const k of n.children) {
      if (k.text) { const w = k.raw ? "" : textOf({ children: [k] }, String(text || "")); if (w) out.push({ tag: n.tag, cls: "", words: w }); continue; }
      const ph = attrOf(k, "data-oa-placeholder");
      if (k.tag === "img") { out.push({ tag: "img", image: true, src: attrOf(k, "src") || "", words: attrOf(k, "alt") || "" }); continue; }
      if (k.tag === "video" || k.tag === "iframe") { out.push({ tag: k.tag, image: true, src: attrOf(k, "src") || "", words: "" }); continue; }
      if (attrOf(k, "data-oa-image") != null) { out.push({ tag: k.tag, image: true, empty: true, placeholder: ph || "Image", words: "" }); continue; }
      const chart = attrOf(k, "data-oa-chart") && chartOfSvg(attrOf(k, "data-oa-chart"));
      if (k.tag === "svg") { if (chart) out.push({ tag: "svg", chart, words: "" }); continue; }
      if (SKIP.has(k.tag)) continue;
      if (LEAFY(k)) {
        const w = textOf(k);
        if (w || ph) out.push({ tag: k.tag, cls: attrOf(k, "class") || "", words: w, ...(ph != null ? { placeholder: ph } : {}), ...(!w ? { empty: true } : {}), ...(attrOf(k, "data-oa-missing") != null ? { missing: true, ...(chart ? { chart } : {}) } : {}), ...(attrOf(k, "data-oa-shape") ? { shape: attrOf(k, "data-oa-shape") } : {}) });
        else if (attrOf(k, "data-oa-shape")) out.push({ tag: k.tag, shape: attrOf(k, "data-oa-shape"), words: "" });
      } else walk(k);
    }
  };
  walk(bodyOf(root));
  return out;
}

// The body's class attribute (its layout class shows which layout a slide was made from).
export function bodyClass(text) {
  return attrOf(bodyOf(parse(String(text || ""))), "class") || "";
}

// ---------- a new size: things placed by position move and scale with the width, so nothing falls off the slide

export function rescaleSlide(text, fromSize, toSize) {
  const a = sizeOf(fromSize), b = sizeOf(toSize);
  if (a.w === b.w && a.h === b.h) return text;
  const fx = b.w / a.w, fy = b.h / a.h;
  // Hundredths are kept, so the way back gives the whole pixels it started from.
  const near = (v) => (Math.abs(v - Math.round(v)) < 0.02 ? Math.round(v) : Math.round(v * 100) / 100);
  // Only the numbers are written anew, so a deck put back to its size has its slides' files as they were, byte for byte:
  // the steps before it (an added slide, words on one) can still be undone.
  const root = parse(text), puts = [];
  const walk = (n) => {
    for (const k of kids(n)) {
      const m = Object.fromEntries(styleOf(k));
      if (/^(absolute|fixed)$/.test(m.position || "")) {
        const a = k.attrs.find((x) => x.name === "style"), patch = {};
        const px = (v) => { const r = /^(-?[\d.]+)px$/.exec(String(v || "").trim()); return r ? Number(r[1]) : null; };
        for (const [prop, f] of [["left", fx], ["width", fx], ["right", fx], ["top", fy], ["height", fy], ["bottom", fy]]) {
          const v = px(m[prop]);
          if (v != null) patch[prop] = `${near(v * f)}px`;
        }
        if (Object.keys(patch).length) puts.push([a.vStart, a.vEnd, restyled(text.slice(a.vStart, a.vEnd), patch)]);
        if (attrOf(k, "data-oa-group") != null) walk(k);      // a group's things are placed in it
      } else if (k.tag !== "svg" && k.tag !== "table") walk(k);
    }
  };
  walk(bodyOf(root));
  puts.sort((x, y) => y[0] - x[0]);
  for (const [from, to, css] of puts) text = text.slice(0, from) + css + text.slice(to);
  return text;
}

export { textHash, patchStyle, styleText };

// ---------- another layout for a slide that has words (Properties, Slide, Layout; deck-ops slide.layout)

// The slide's html in layout `to`: its heading goes to the new heading, its other words to the new places in reading
// order (all of them as bullets where the new layout has a list, the rest of them as bullets in its last place for
// body text), its layout picture to the new picture; each keeps its words, marks and own style and takes the new
// place's look. What has no place there stays on the slide: things placed by position where they were, the rest
// (a table, a chart, a box of its own, words past the last place) after the new layout's parts. Nothing is lost.
// decor: the deck's decor for the new layout; was: for the old one (taken out, the new goes in).
export function relayout(text, to, { decor = null, was = null } = {}) {
  const l = layoutOf(to);
  if (!l) throw new Error(`no layout ${JSON.stringify(to)}; the layouts are ${LAYOUT_IDS.join(", ")}`);
  let src = String(text || "");
  if (typeof was === "string" && was.trim()) src = src.replace(was.trim(), "");
  const root = parse(src), body = bodyOf(root);
  const outer = (n) => src.slice(n.start, n.end), inner = (n) => src.slice(n.openEnd, n.innerEnd ?? n.end).trim();
  const placed = (n) => /position\s*:\s*(absolute|fixed)/i.test(attrOf(n, "style") || "");
  const cls = (n) => ` ${attrOf(n, "class") || ""} `;
  const OURS = / oa-(cols|col|stats|stat|figures|figure) /;
  let title = null;
  const texts = [], pics = [], keep = [], placedPics = [];
  const walk = (n) => {
    for (const k of kids(n)) {
      if (SKIP.has(k.tag)) continue;
      if (placed(k)) { if (k.tag === "img") placedPics.push(k); keep.push(outer(k)); continue; }
      const ph = attrOf(k, "data-oa-placeholder");
      if (attrOf(k, "data-oa-image") != null) continue;      // an empty picture of the old layout: the new has its own
      if (k.tag === "img" || k.tag === "video") { pics.push(k); continue; }
      if (LEAFY(k) && !["svg", "table", "iframe", "canvas", "hr"].includes(k.tag) && attrOf(k, "data-oa-shape") == null) {
        if (!textOf(k).trim()) { if (ph == null) keep.push(outer(k)); continue; }   // an empty place to type: the new has its own
        if (!title && /^h[12]$/.test(k.tag)) title = k; else texts.push(k);
        continue;
      }
      if (OURS.test(cls(k)) && !kids(k).some(placed)) { walk(k); continue; }      // the old layout's columns and numbers: their words
      keep.push(outer(k));
    }
  };
  if (body) walk(body);
  const slots = [], walkParts = (ps) => ps.forEach((p) => (p.kids ? walkParts(p.kids) : p.key && slots.push(p)));
  walkParts(l.parts);
  const tSlot = slots.find((p) => p.key === "title" && !p.list && !p.image && !p.table);
  if (!tSlot && title) { texts.unshift(title); title = null; }
  const list = slots.find((p) => p.list), textSlots = slots.filter((p) => p !== tSlot && !p.list && !p.image && !p.table);
  const style = (n) => { const st = attrOf(n, "style"); return st ? ` style="${escAttr(st)}"` : ""; };
  const into = (p, n, ph = p.ph) => `<${p.tag} class="${p.cls}"${ph ? ` data-oa-placeholder="${escAttr(ph)}"` : ""}${style(n)}>${inner(n)}</${p.tag}>`;
  const bullet = (p, n) => `<${p.tag} class="${p.cls.includes("oa-bullet") ? p.cls : `${p.cls} oa-bullet`}" data-oa-placeholder="Point"${style(n)}>${inner(n)}</${p.tag}>`;
  const put = new Map();
  if (title && tSlot) put.set(tSlot, into(tSlot, title));
  else if (title) texts.unshift(title);
  let rest = texts.slice();
  if (list) { if (rest.length) put.set(list, rest.map((n) => bullet(list, n)).join("\n")); rest = []; }
  else {
    // headings (a column's, a quote) to the new places for headings, in order; the other words to the places for text,
    // the last of those taking all that are left, as bullets
    const head = (x) => /^(h[1-6]|blockquote)$/.test(x.tag), heads = textSlots.filter(head), bodies = textSlots.filter((p) => !head(p));
    for (const p of heads) { const i = rest.findIndex(head); if (i < 0) break; put.set(p, into(p, rest.splice(i, 1)[0])); }
    if (!bodies.length) for (const p of heads) { if (!rest.length) break; if (!put.has(p)) put.set(p, into(p, rest.shift())); }
    bodies.forEach((p, i) => {
      if (!rest.length) return;
      if (i === bodies.length - 1 && rest.length > 1) {
        const all = rest.map((n) => bullet(p, n)).join("\n");
        // (a layout that is a grid, Image + caption: its places are its cells, so the bullets go in one)
        put.set(p, l.id === "image-caption" ? `<div class="oa-col">\n${all.split("\n").map((x) => "  " + x).join("\n")}\n</div>` : all);
        rest = []; return;
      }
      put.set(p, into(p, rest.shift()));
    });
  }
  const imgSlot = slots.find((p) => p.image);
  // (no picture of the old layout's: the one placed by position goes to the new layout's picture)
  if (imgSlot && !pics.length && placedPics.length) { const n = placedPics[0]; pics.push(n); keep.splice(keep.indexOf(outer(n)), 1); }
  const pic = imgSlot ? pics.shift() : null;
  if (pic) put.set(imgSlot, pic.tag === "img" ? `<img class="oa-image" src="${escAttr(attrOf(pic, "src") || "")}" alt="${escAttr(attrOf(pic, "alt") || "")}">` : `<video class="oa-image" src="${escAttr(attrOf(pic, "src") || "")}" controls playsinline></video>`);
  const left = [...pics.map(outer), ...rest.map(outer), ...keep];
  const part = (p, ind) => {
    const pad = "  ".repeat(ind);
    if (p.kids) return `${pad}<${p.tag} class="${p.cls}"${p.style ? ` style="${escAttr(p.style)}"` : ""}>\n${p.kids.map((k) => part(k, ind + 1)).join("\n")}\n${pad}</${p.tag}>`;
    return put.has(p) ? put.get(p).split("\n").map((x) => pad + x).join("\n") : partHtml(p, null, ind);
  };
  return slideDoc([...(typeof decor === "string" && decor.trim() ? ["  " + decor.trim()] : []), ...l.parts.map((p) => part(p, 1)), ...left.map((x) => "  " + x)].join("\n"), { layout: l.id });
}
