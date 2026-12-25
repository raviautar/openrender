// Ready looks for a whole deck, for someone without an agent (Properties, Deck, Look): a font and the colours of
// theme.css, and the slides' background. A look changes only those in the deck's theme.css, so text styles somebody
// made their own stay. Plain JavaScript, runs in Node and in browsers.

import { chartTags, redraw } from "./chart-from.js";
import { ownName, toSystem } from "./chart-system.js";

const GF = (q) => `https://fonts.googleapis.com/css2?family=${q}&display=swap`;
export const LOOKS = [
  { id: "clear", name: "Clear", font: '"Public Sans", "Helvetica Neue", Helvetica, Arial, sans-serif', url: GF("Public+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,700"),
    ink: "#141a2e", ink2: "#4a5470", accent: "#3d6df2", line: "#dfe4ee", soft: "#f2f4f9", placeholder: "#a3aab9", bg: "#ffffff" },
  { id: "paper", name: "Paper", font: '"Source Serif 4", Georgia, "Times New Roman", serif', url: GF("Source+Serif+4:ital,wght@0,400;0,600;0,700;1,400"),
    ink: "#2b2118", ink2: "#6b5d50", accent: "#b4532a", line: "#e6dccf", soft: "#f4efe7", placeholder: "#b3a697", bg: "#fbf8f2" },
  { id: "night", name: "Night", font: '"Inter", "Helvetica Neue", Helvetica, Arial, sans-serif', url: GF("Inter:wght@400;500;600;700;800"),
    ink: "#f2f4f8", ink2: "#a9b2c6", accent: "#7aa2ff", line: "#2c3550", soft: "#1b2236", placeholder: "#5d6782", bg: "#10162a" },
  { id: "forest", name: "Forest", font: '"DM Sans", "Helvetica Neue", Helvetica, Arial, sans-serif', url: GF("DM+Sans:ital,wght@0,400;0,500;0,700;1,400"),
    ink: "#13261c", ink2: "#4b6457", accent: "#2f8f5b", line: "#d6e5dc", soft: "#eef6f1", placeholder: "#9fb4a8", bg: "#ffffff" },
  { id: "bold", name: "Bold", font: '"Space Grotesk", "Helvetica Neue", Helvetica, Arial, sans-serif', url: GF("Space+Grotesk:wght@400;500;600;700"),
    ink: "#111111", ink2: "#555555", accent: "#ff5a36", line: "#e5e5e5", soft: "#f5f1ea", placeholder: "#a8a29a", bg: "#fff7e8" },
];

const LINK_RULE = `/* a link: the deck's accent, unless it or the words it is in have a colour of their own */
body.slide a:not([style*="color"]):not([style*="color"] a) { color: var(--accent); }`;
const VARS = { "--font": "font", "--ink": "ink", "--ink-2": "ink2", "--accent": "accent", "--line": "line", "--soft": "soft", "--placeholder": "placeholder" };

// The deck's theme.css with this look's font and colours; the rest of it as it was.
export function withLook(css, look) {
  let out = String(css || "");
  // the font's own @import, in place of the first one there (a font of the theme's), or at the top
  const imp = `@import url("${look.url}");`;
  if (/@import\s+url\(["']?https:\/\/fonts\.googleapis\.com[^)]*\)\s*;?/i.test(out)) out = out.replace(/@import\s+url\(["']?https:\/\/fonts\.googleapis\.com[^)]*\)\s*;?/i, imp);
  else out = out.replace(/^(\s*\/\*[\s\S]*?\*\/\s*)?/, (m) => `${m}${imp}\n`);
  for (const [v, k] of Object.entries(VARS)) {
    const re = new RegExp(`(${v.replace(/-/g, "\\-")}\\s*:\\s*)[^;]*;`);
    if (re.test(out)) out = out.replace(re, `$1${look[k]};`);
    else out = out.replace(/:root\s*\{/, `:root {\n  ${v}: ${look[k]};`);
  }
  // links in the look's accent (a deck from before they were has no such rule)
  if (!/body\.slide a:not\(/.test(out)) out = `${out.replace(/\s*$/, "")}\n${LINK_RULE}\n`;
  return out;
}

// The look a theme.css has now, or null (one of its own).
export function lookOf(css, background) {
  const get = (v) => new RegExp(`${v.replace(/-/g, "\\-")}\\s*:\\s*([^;]*);`).exec(String(css || ""))?.[1]?.trim().toLowerCase();
  return LOOKS.find((l) => get("--accent") === l.accent && get("--ink") === l.ink && (get("--font") || "").startsWith(l.font.slice(0, 12).toLowerCase()) && (!background || String(background).toLowerCase() === l.bg)) || null;
}

// A slide's drawn charts drawn again in a look (slide-chart.js lookOf: ink, muted, line, font, and slideW), each at the
// size and place it has, with the numbers it holds. A chart's words and lines are drawn into it, so a new look for the
// deck reaches them only this way: dark words on a dark slide otherwise. Their series take the look's colours from then
// on (deck), unless somebody picked their own.
export function chartsInLook(html, look) {
  let out = String(html || "");
  const tags = chartTags(out);
  for (let i = 0; i < tags.length; i++) if (tags[i].spec && !tags[i].empty && Array.isArray(tags[i].spec.series)) out = redraw(out, i, tags[i].spec.colours ? tags[i].spec : { ...tags[i].spec, deck: true }, look);
  return out;
}

// A slide's charts that don't follow the deck's design system, drawn in the colours it has now, by name, with their
// numbers, size and place: {html, n: how many}. They are the ones drawn before the deck was on it or before charts took
// its names, and ones in a colour it had and has changed since. A chart drawn by its names stays as it is, with the
// colours somebody gave it. look: chart-system.js systemLook; without a system in it there are none.
export function chartsOnSystem(html, look) {
  let out = String(html || ""), n = 0;
  const s = look?.system;
  if (s) chartTags(out).forEach((t, i) => {
    if (!t.spec || t.empty || !Array.isArray(t.spec.series) || !Array.isArray(t.spec.labels)) return;
    const own = Array.isArray(t.spec.colours) && !t.spec.deck ? t.spec.colours : [], drawn = html.slice(t.at, t.end).replace(/\sdata-oa-chart\s*=\s*("[^"]*"|'[^']*')/, "");
    const byNames = /var\(--/.test(drawn), olds = own.filter((c) => !s.names.has(String(c).toLowerCase()) && ownName(c, s));
    if (byNames && !olds.length) return;
    const { colours, ...rest } = t.spec;
    out = redraw(out, i, own.length ? { ...rest, colours: byNames ? own.map((c) => (olds.includes(c) ? toSystem([c], look)[0] : c)) : toSystem(own, look) } : { ...rest, deck: true }, look);
    n++;
  });
  return { html: out, n };
}
