// OpenRender: what a render's page says before its scripts run: its own title, what is in it in a line or two, a picture and
// a tab icon of its kind, so a browser's tab, a bookmark and a link pasted in a chat show them. No dependencies.
//
//   pageHead(html, {type, kind, icon, title, words, url, picture}) -> the page with them in its <head>
//       icon: its own, an emoji (else its kind's mark); words: what is inside, as search reads it; picture: its address,
//       or null; app: {manifest, icon}, the addresses that make it installable (lib/app-manifest.mjs)
//
// It goes only into a page that is sent to somebody who may open the render: lib/gate.mjs has answered by then, and on a
// shared server (the hosted site) the page stays as it is.

import { icon, oneOf } from "../viewer/ui.js";
import { ownIcon, ownIconUrl } from "../viewer/render-icon.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX_WORDS = 200;
// The marks of the kinds (viewer/theme.css), on their own ground: a tab has no stylesheet.
const INK = { motion: ["#f9d3e6", "#a12a66"], doc: ["#cfdcfd", "#2a52c2"], slides: ["#e0d3fb", "#5c38c4"], sheet: ["#c5ecf4", "#0e6d80"], design: ["#d5d5fb", "#3f40bd"], data: ["#c8e4fb", "#17649b"], whiteboard: ["#efd3f6", "#8a2fae"], "design-system": ["#dcd6fa", "#5146b8"], code: ["#d3e0ee", "#34557c"] };

export const MARKS = Object.keys(INK);
// A type's mark as a picture. whole: the ground fills the square and the mark is smaller, for a system that cuts its own shape.
export function markSvg(type, { whole = false } = {}) {
  const [ground, ink] = INK[type] || INK.design, inner = icon(type, 24).replace(/^<svg[^>]*>|<\/svg>$/g, ""), o = whole ? 11 : 6, side = 24 + 2 * o;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-o} ${-o} ${side} ${side}"><rect x="${-o}" y="${-o}" width="${side}" height="${side}" rx="${whole ? 0 : 9}" fill="${ground}"/><g fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
}
const tabIcon = (a) => (ownIcon(a) ? ownIconUrl(ownIcon(a)) : `data:image/svg+xml,${encodeURIComponent(markSvg(a.type))}`);

// The first words of it, whole words, without the title said again.
export function describe(a, words = []) {
  const kind = oneOf(a), what = `${/^([aeiou]|SVG|HTML)/i.test(kind) ? "An" : "A"} ${/^(SVG|HTML)/.test(kind) ? kind : kind.toLowerCase()} in OpenRender`;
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

export function pageHead(html, { type, kind, icon: own = null, title, words, url, picture = null, app = null }) {
  const a = { type, kind, title }, about = describe(a, words), name = String(title).replace(/\s+/g, " ").trim() || oneOf(a);
  const meta = (k, v, by = "property") => `<meta ${by}="${k}" content="${esc(v)}">`;
  const tags = [
    `<title>${esc(name)} · OpenRender</title>`, meta("description", about, "name"),
    meta("og:site_name", "OpenRender"), meta("og:type", "website"), meta("og:title", name), meta("og:description", about), meta("og:url", url),
    ...(picture ? [meta("og:image", picture), meta("og:image:alt", `${name}, ${oneOf(a).toLowerCase()}`)] : []), meta("twitter:card", picture ? "summary_large_image" : "summary", "name"),
    // Asked for with the person's cookie, which an access token's server wants (lib/gate.mjs).
    ...(app ? [`<link rel="manifest" crossorigin="use-credentials" href="${esc(app.manifest)}">`, `<link rel="apple-touch-icon" href="${esc(app.icon)}">`,
      meta("apple-mobile-web-app-capable", "yes", "name"), meta("apple-mobile-web-app-title", name, "name")] : []),
  ].join("\n");
  // A function, so a "$&" in a title is only a title.
  return html.replace(/<title>[^<]*<\/title>/, () => tags).replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="${tabIcon({ type, icon: own })}" type="image/svg+xml">`);
}
