// OpenRender: what a render's page says before its scripts run: its own title, what is in it in a line or two, a picture and
// a tab icon of its kind, so a browser's tab, a bookmark and a link pasted in a chat show them. No dependencies.
//
//   pageHead(html, {type, kind, title, words, url, picture}) -> the page with them in its <head>
//       words: what is inside, as search reads it; picture: its address, or null
//
// It goes only into a page that is sent to somebody who may open the render: lib/gate.mjs has answered by then, and on a
// shared server (the hosted site) the page stays as it is.

import { icon, oneOf } from "../viewer/ui.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX_WORDS = 200;
// The marks of the kinds (viewer/theme.css), on their own ground: a tab has no stylesheet.
const INK = { motion: ["#f9d3e6", "#a12a66"], doc: ["#cfdcfd", "#2a52c2"], slides: ["#e0d3fb", "#5c38c4"], sheet: ["#c5ecf4", "#0e6d80"], design: ["#d5d5fb", "#3f40bd"], data: ["#c8e4fb", "#17649b"], whiteboard: ["#efd3f6", "#8a2fae"], "design-system": ["#dcd6fa", "#5146b8"], code: ["#d3e0ee", "#34557c"] };

function tabIcon(type) {
  const [ground, ink] = INK[type] || INK.design, inner = icon(type, 24).replace(/^<svg[^>]*>|<\/svg>$/g, "");
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 36 36"><rect x="-6" y="-6" width="36" height="36" rx="9" fill="${ground}"/><g fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`)}`;
}

// The first words of it, whole words, without the title said again.
export function describe(a, words = []) {
  const kind = oneOf(a), what = `${/^[aeiou]/i.test(kind) ? "An" : "A"} ${/^(SVG|HTML)/.test(kind) ? kind : kind.toLowerCase()} in OpenRender`;
  let text = "";
  const seen = new Set([String(a.title).trim().toLowerCase()]);
  for (const w of words) {
    const t = String(w || "").replace(/\s+/g, " ").trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    text += `${text ? (/[.!?:,;]$/.test(text) ? " " : " · ") : ""}${t}`;
    if (text.length > MAX_WORDS) break;
  }
  if (text.length > MAX_WORDS) text = `${text.slice(0, MAX_WORDS).replace(/[\ud800-\udbff]$/, "").replace(/\s+\S*$/, "")}…`;
  return text || what;
}

export function pageHead(html, { type, kind, title, words, url, picture = null }) {
  const a = { type, kind, title }, about = describe(a, words), name = String(title).replace(/\s+/g, " ").trim() || oneOf(a);
  const meta = (k, v, by = "property") => `<meta ${by}="${k}" content="${esc(v)}">`;
  const tags = [
    `<title>${esc(name)} · OpenRender</title>`, meta("description", about, "name"),
    meta("og:site_name", "OpenRender"), meta("og:type", "website"), meta("og:title", name), meta("og:description", about), meta("og:url", url),
    ...(picture ? [meta("og:image", picture), meta("og:image:alt", `${name}, ${oneOf(a).toLowerCase()}`)] : []), meta("twitter:card", picture ? "summary_large_image" : "summary", "name"),
  ].join("\n");
  // A function, so a "$&" in a title is only a title.
  return html.replace(/<title>[^<]*<\/title>/, () => tags).replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="${tabIcon(type)}" type="image/svg+xml">`);
}
