// OpenRender dashboards: looks (the default and three of our own), the person's style tweaks, and the theme
// tokens a page uses, as CSS for the sandboxed frame. Shared by the page (viewer/dash.js) and Node (tests, the
// downloaded copy).
//
// A look is dash/look: {system: {name}, light: {ground, card, text, muted, border, good, warning, bad, charts: [8]},
// dark: {...}, tweaks: {chartColors?, pageColor?, font?, corners?, textSize?}}. No document means the default look.

import { dict } from "./own.js";

// Series colours stand 3 to 1 or more on the card, in both themes (test/contrast.test.mjs).

const P = (ground, card, text, muted, border, good, warning, bad, charts) => ({ ground, card, text, muted, border, good, warning, bad, charts });

// The rules by which a design system's names become the look of what uses it (which colour is the ground, which the accent,
// where its fonts come from: ds-compile.js) get better; LOOK_NOW counts them. A render keeps the number it was put on its
// system with (store.mjs systemLook, a dashboard's look: system.look); one from before they were counted has none and looks
// as it did, until the system changes or a person asks for the new look (lib/ds.mjs earlier).
export const LOOK_NOW = 2;

export const DEFAULT_LOOK = {
  system: { name: "Default look" },
  light: P("#f6f8fc", "#ffffff", "#152038", "#5b6886", "#dbe4f3", "#1a7f37", "#8a5a00", "#c2334a",
    ["#2f6fe4", "#ee6b1d", "#16a394", "#be8908", "#7b61ff", "#0f97f3", "#d0405a", "#8592ad"]),
  dark: P("#0e1422", "#151d30", "#e5ebf9", "#9aa7c4", "#26314a", "#3fbf64", "#e0a63a", "#ff7189",
    ["#6f93ff", "#ff9a5c", "#3cc7b6", "#f2c14e", "#a08fff", "#6cc3fa", "#ff7189", "#9aa7c4"]),
};

// Our own looks, in the app's blue, purple and sky family.
export const LOOKS = [
  {
    system: { name: "Harbor" }, note: "Deep blues on a cool white",
    light: P("#f2f6fd", "#ffffff", "#0f1d3a", "#566581", "#d6e0f2", "#11795a", "#8a5a00", "#b8304a",
      ["#1d4ed8", "#4b86f5", "#0d9bdc", "#0e7490", "#8b7ff5", "#6366f1", "#8293ac", "#1e3a8a"]),
    dark: P("#0a1222", "#121c33", "#e6edfb", "#93a3c2", "#24304b", "#34c58a", "#e3a93f", "#ff7a90",
      ["#6f93ff", "#4f86ff", "#93c5fd", "#38bdf8", "#bfdbfe", "#a5b4fc", "#94a3b8", "#3b82f6"]),
  },
  {
    system: { name: "Iris" }, note: "Purples and indigo on lilac paper",
    light: P("#f6f4fe", "#ffffff", "#1e1838", "#655d86", "#e3def5", "#1f7a4d", "#8a5a00", "#b4305a",
      ["#7b61ff", "#5b4bd6", "#b872dd", "#3d6df2", "#c9579c", "#9b5de5", "#928db5", "#4c1d95"]),
    dark: P("#110e20", "#1b1730", "#ece9fb", "#a59fc4", "#2e2848", "#40c37e", "#e3a93f", "#ff7aa0",
      ["#a08fff", "#8b7bff", "#cdb8ff", "#6f93ff", "#e2d6ff", "#c084fc", "#a5a1c2", "#7c3aed"]),
  },
  {
    system: { name: "Sky" }, note: "Sky and baby blue, light and airy",
    light: P("#f0f8ff", "#ffffff", "#0c2236", "#557089", "#d3e6f5", "#12805c", "#8a5a00", "#b8304a",
      ["#0d9bdc", "#5b8def", "#0369a1", "#12a0a0", "#8a80e8", "#3d6df2", "#6498bb", "#0c4a6e"]),
    dark: P("#08141f", "#0f1f2e", "#e4f1fb", "#93acc2", "#1f3346", "#38c690", "#e3a93f", "#ff7a90",
      ["#38bdf8", "#6cc3fa", "#0ea5e9", "#7dd3fc", "#bae6fd", "#6f93ff", "#94b8d0", "#22d3ee"]),
  },
];

export const CHART_PALETTES = dict({
  Default: null,
  Ocean: { light: ["#1d4ed8", "#0d9bdc", "#12a494", "#6366f1", "#4b86f5", "#0e7490", "#8b7ff5", "#334155"], dark: ["#6f93ff", "#38bdf8", "#2dd4bf", "#a5b4fc", "#93c5fd", "#22d3ee", "#bfdbfe", "#94a3b8"] },
  Violet: { light: ["#7b61ff", "#c026d3", "#3d6df2", "#9b5de5", "#e152f7", "#6366f1", "#928db5", "#4c1d95"], dark: ["#a08fff", "#e879f9", "#6f93ff", "#c084fc", "#f0abfc", "#a5b4fc", "#a5a1c2", "#8b5cf6"] },
  Bright: { light: ["#2f6fe4", "#ee6b1d", "#16a394", "#be8908", "#d0405a", "#7b61ff", "#0f97f3", "#8592ad"], dark: ["#6f93ff", "#ff9a5c", "#3cc7b6", "#f2c14e", "#ff7189", "#a08fff", "#6cc3fa", "#9aa7c4"] },
  Muted: { light: ["#4a6fa5", "#c08552", "#5f9e8f", "#ac8f46", "#8a6fb0", "#5f98bb", "#b0606f", "#8892a6"], dark: ["#7d9fd0", "#d9a275", "#7fbfae", "#d4b66c", "#ab92d2", "#8fbedc", "#d0808e", "#a3adc2"] },
});
export const PAGE_COLORS = dict({
  Default: null,
  White: { light: "#ffffff", dark: "#111827" },
  Mist: { light: "#f3f6fb", dark: "#0e1422" },
  Frost: { light: "#eef5fc", dark: "#0b1520" },
  Lilac: { light: "#f6f3fd", dark: "#120f1f" },
  Paper: { light: "#f8f6f1", dark: "#15130f" },
});
export const FONTS = dict({
  "Public Sans": { sans: '"Public Sans", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', serif: '"Source Serif 4", "Iowan Old Style", Georgia, serif' },
  "Source Serif 4": { sans: '"Source Serif 4", "Iowan Old Style", Georgia, serif', serif: '"Source Serif 4", "Iowan Old Style", Georgia, serif' },
  System: { sans: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', serif: 'ui-serif, Georgia, serif' },
  Mono: { sans: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', serif: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
});
export const TEXT_SIZES = [12, 13, 14, 15, 16, 18];
export const FONT_LINK = "https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap";

// A look an agent names ({system: {name: "Sky"}}): resolveLook knows its colours, so those of the look before it go.
// given: what was written; value: what it makes of the document. A name or a tweak nobody has is said, not kept:
// -> {value} or {problem}.
const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export function namedLook(value, given = value) {
  const names = LOOKS.map((l) => l.system.name), want = given?.system?.name, t = given?.tweaks, gone = (v) => v == null || (typeof v === "object" && v.__delete__);
  const one = (k, ok, says) => (gone(t?.[k]) || ok(t[k]) ? null : `${k} is ${says}`);
  const has = (d) => (v) => typeof v === "string" && Object.hasOwn(d, v), say = (d) => Object.keys(d).join(", ");
  if (!gone(t)) {
    if (typeof t !== "object" || Array.isArray(t)) return { problem: "tweaks is {chartColors?, pageColor?, font?, corners?, textSize?}" };
    const strange = Object.keys(t).filter((k) => !["chartColors", "pageColor", "font", "corners", "textSize"].includes(k));
    const bad = [strange.length ? `tweaks has no ${strange.join(", ")}: only chartColors, pageColor, font, corners and textSize` : null,
      one("chartColors", (v) => has(CHART_PALETTES)(v) || (Array.isArray(v) && v.length > 0 && v.every((c) => HEX.test(c))), `${say(CHART_PALETTES)}, or a list of #hex colours`),
      one("pageColor", (v) => has(PAGE_COLORS)(v) || HEX.test(v), `${say(PAGE_COLORS)}, or a #hex colour`),
      one("font", has(FONTS), say(FONTS)), one("corners", (v) => v !== "" && +v >= 0 && +v <= 32, "0 to 32"), one("textSize", (v) => TEXT_SIZES.includes(+v), TEXT_SIZES.join(", "))].filter(Boolean);
    if (bad.length) return { problem: bad.join("; ") };
  }
  if (typeof want !== "string" || given.light || given.dark || value.system?.designSystem) return { value };
  const w = want.trim().toLowerCase(), look = LOOKS.find((l) => l.system.name.toLowerCase() === w);
  const { light, dark, fonts, corners, fontFaces, names: _, classes: __, note, ...rest } = value;
  if (look) return { value: { ...rest, system: { name: look.system.name } } };
  if (w === "default look" || w === "default") return { value: { ...rest, system: { name: DEFAULT_LOOK.system.name } } };
  return { problem: `there is no look ${JSON.stringify(want)}: it is ${names.join(", ")} or Default look, {system: {designSystem: "<id>"}} for a design system's, or one of your own with light and dark, each {ground, card, text, muted, border, good, warning, bad, charts: [8 colours]}` };
}

export function lookName(look) { return look?.system?.name || (look?.light ? "Custom look" : "Default look"); }

// The look's palettes with the person's tweaks on top: {light, dark, font, fonts, corners, textSize, fontFaces}. A look
// from a design system also carries its own font stacks (fonts: {sans, serif}), its corner radius and its @font-face
// rules; a Font or Corners tweak still wins over them.
const WEB_FONTS = /^@import url\("https:\/\/fonts\.googleapis\.com\/css2\?[^"\\<>\s]*"\);$/;      // as ds-compile.js writes it, first
const STACK = /^[^;{}<>\\]{1,400}$/;
export function resolveLook(look) {
  // one given by its name only is one of ours
  const base = look && look.light && look.dark ? look : LOOKS.find((l) => !look?.light && !look?.dark && l.system.name.toLowerCase() === String(look?.system?.name || "").toLowerCase()) || DEFAULT_LOOK;
  const fill = (p, d) => ({ ...d, ...p, charts: Array.isArray(p?.charts) && p.charts.length ? [...p.charts, ...d.charts].slice(0, 8) : d.charts });
  const light = fill(base.light, DEFAULT_LOOK.light), dark = fill(base.dark, DEFAULT_LOOK.dark);
  const t = (look && look.tweaks) || {};
  const pal = typeof t.chartColors === "string" ? CHART_PALETTES[t.chartColors] : Array.isArray(t.chartColors) ? { light: t.chartColors, dark: t.chartColors } : null;
  if (pal) { light.charts = [...pal.light, ...light.charts].slice(0, 8); dark.charts = [...pal.dark, ...dark.charts].slice(0, 8); }
  const page = typeof t.pageColor === "string" ? PAGE_COLORS[t.pageColor] || (/^#[0-9a-f]{3,8}$/i.test(t.pageColor) ? { light: t.pageColor, dark: dark.ground } : null) : null;
  if (page) { light.ground = page.light; dark.ground = page.dark; }
  const font = FONTS[t.font] ? t.font : "Public Sans";
  const own = !FONTS[t.font] && look?.fonts && typeof look.fonts.sans === "string" && STACK.test(look.fonts.sans)
    ? { sans: look.fonts.sans, serif: typeof look.fonts.serif === "string" && STACK.test(look.fonts.serif) ? look.fonts.serif : look.fonts.sans } : null;
  const lc = Number.isFinite(+look?.corners) && look?.corners !== "" && look?.corners != null ? Math.max(0, Math.min(32, +look.corners)) : 8;
  const corners = Number.isFinite(+t.corners) && t.corners !== "" && t.corners != null ? Math.max(0, Math.min(32, +t.corners)) : lc;
  const fontFaces = typeof look?.fontFaces === "string" ? look.fontFaces.split("\n").filter((l) => /^@font-face\s*\{[^<]*\}$/.test(l) || WEB_FONTS.test(l)).join("\n") : "";
  const textSize = Number.isFinite(+t.textSize) && t.textSize ? Math.max(11, Math.min(20, +t.textSize)) : 14;
  return { light, dark, font, fonts: own || FONTS[font], corners, textSize, fontFaces };
}

function tokens(p, dark) {
  const v = {
    "--color-fg": p.text, "--color-fg-muted": p.muted, "--color-bg": p.ground, "--color-panel": p.card, "--color-border-line": p.border,
    "--color-ok": p.good, "--color-warn": p.warning, "--color-bad": p.bad,
    "--cds-chart-muted": /^#[0-9a-f]{6}$/i.test(p.muted) ? p.muted + "99" : `color-mix(in srgb, ${p.muted} 60%, transparent)`, "--cds-chart-status-critical": p.bad, "--cds-chart-grid": p.border, "--cds-chart-axis": dark ? "#4a5672" : "#b8c3d8",
    "--cds-chart-reference": p.muted, "--cds-text-secondary": p.muted, "--cds-text-primary": p.text, "--cds-surface-popover": p.card, "--cds-border": p.border,
    "--cds-shadow-popover": dark ? "0 8px 24px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.06)" : "0 8px 24px rgba(21,32,56,.14), 0 0 0 1px rgba(21,32,56,.06)",
    "--dash-skel-a": dark ? "#1d2740" : "#eef2f9", "--dash-skel-b": dark ? "#26324f" : "#f8faff",
    "--oa-edit-tint": dark ? "rgba(111,147,255,.16)" : "rgba(61,109,242,.09)", "--oa-ui-bg": dark ? "#1b2439" : "#ffffff", "--oa-ui-ink": dark ? "#e5ebf9" : "#152038",
    "--oa-accent": dark ? "#6f93ff" : "#3d6df2", "color-scheme": dark ? "dark" : "light",
  };
  p.charts.forEach((c, i) => { v[`--dash-chart-${i + 1}`] = c; });
  return Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");
}

// The names a design system calls its values by (look.names), beside the page's own: var(--tide) is the system's.
const OURS = /^(cds|dash|color|oa|font-anthropic)-|^font-(sans|serif)$|^color-scheme$/;
function ownNames(names) {
  if (!names || typeof names !== "object") return "";
  return Object.entries(names).filter(([k, v]) => /^[A-Za-z0-9][\w.-]{0,63}$/.test(k) && !OURS.test(k) && typeof v === "string" && STACK.test(v)).map(([k, v]) => `;--${k.replace(/\./g, "\\.")}:${v}`).join("");
}

export function lookCss(look) {
  const r = resolveLook(look);
  const f = r.fonts;
  const s = r.textSize;
  const common = [
    `--font-anthropic-sans:${f.sans}`, `--font-anthropic-serif:${f.serif}`, `--font-sans:${f.sans}`, `--font-serif:${f.serif}`,
    `--cds-font-size-caption:${s - 2}px`, `--cds-font-size-body:${s}px`, `--cds-font-size-heading:${s + 4}px`, `--cds-font-size-title:${Math.round(s * 1.57)}px`,
    "--cds-font-weight-medium:500", "--cds-font-weight-semibold:600",
    "--cds-gap-xs:4px", "--cds-gap-sm:8px", "--cds-gap-md:12px", "--cds-gap-lg:16px", "--cds-gap-xl:24px",
    "--cds-pad-xs:4px", "--cds-pad-sm:8px", "--cds-pad-md:12px", "--cds-pad-lg:16px", "--cds-pad-xl:20px",
    `--cds-radius:${r.corners}px`, "--cds-dur-slow:420ms", "--cds-dur-fast:140ms", "--cds-ease-out:cubic-bezier(.2,.8,.2,1)",
  ].join(";");
  const own = look?.system?.designSystem ? look.names : null;
  // Its type styles and components, as classes under everything the page writes itself.
  const classes = look?.system?.designSystem && typeof look.classes === "string" && !/<\//.test(look.classes) ? `@layer components {\n${look.classes}\n}\n` : "";
  return `${r.fontFaces ? r.fontFaces + "\n" : ""}:root{${common};${tokens(r.light, false)}${ownNames(own?.light)}}\n:root[data-theme="dark"]{${tokens(r.dark, true)}${ownNames(own?.dark)}}\n${classes}`;
}

// What the frame always has: the gutter, plain text defaults, skeletons, the select's look, and the marks Sources and
// the pencil draw.
export const BASE_CSS = `
html{background:var(--color-bg)}
body{margin:0;font-family:var(--font-anthropic-sans);font-size:var(--cds-font-size-body);color:var(--color-fg);line-height:1.45;-webkit-font-smoothing:antialiased;background:var(--color-bg)}
#dash-root{--dash-gutter:var(--cds-pad-xl);padding:var(--dash-gutter);min-height:100vh;box-sizing:border-box}
#dash-root svg text{font-family:var(--font-anthropic-sans)}
#dash-root .tick text{fill:var(--cds-text-secondary);font-size:var(--cds-font-size-caption)}
#dash-root .tick line,#dash-root .domain{stroke:var(--cds-chart-axis)}
.dash-select{appearance:none;-webkit-appearance:none;font:inherit;color:var(--color-fg);background-color:var(--color-panel);border:1px solid var(--color-border-line);border-radius:calc(var(--cds-radius) - 2px);padding:5px 28px 5px 10px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238a96b0' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m7 10 5 5 5-5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 9px center}
.dash-select:focus{outline:2px solid var(--oa-accent);outline-offset:1px}
.dash-skeleton{position:relative;color:transparent!important;min-height:1em}
.dash-skeleton>*{visibility:hidden}
.dash-skeleton::after{content:"";position:absolute;inset:0;border-radius:4px;background:linear-gradient(90deg,var(--dash-skel-a),var(--dash-skel-b),var(--dash-skel-a));background-size:200% 100%;animation:dash-skel 1.3s ease-in-out infinite}
span.dash-skeleton,b.dash-skeleton,strong.dash-skeleton,em.dash-skeleton{display:inline-block;min-width:3em}
@keyframes dash-skel{0%{background-position:100% 0}100%{background-position:-100% 0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:.01ms!important;transition-delay:0s!important;scroll-behavior:auto!important}.dash-skeleton::after{animation:none!important}}
[data-oa-own]:focus{outline:none}
html.oa-keys [data-oa-own]:focus,.oa-bar button:focus-visible,.oa-pin:focus-visible,.oa-numbers :focus-visible{outline:2px solid var(--oa-accent)!important;outline-offset:2px;border-radius:4px}
html.oa-keys td[data-oa-own]:focus,html.oa-keys th[data-oa-own]:focus{outline-offset:-2px}
.oa-say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
[data-dash-source-state="refreshing"],[data-dash-source-state="stale"]{opacity:.55;transition:opacity .2s}
html.oa-sources .oa-fig,html.oa-pencil .oa-fig{text-decoration:underline dotted;text-decoration-color:var(--color-fg-muted);text-underline-offset:var(--dash-underline-gap,4px);text-decoration-thickness:1px;cursor:pointer}
html.oa-sources .oa-fig:hover{text-decoration-style:solid}
html.oa-sources .oa-box,html.oa-pencil .oa-box{outline:1px dotted var(--color-fg-muted);outline-offset:var(--dash-outline-gap,1px);cursor:pointer}
html.oa-sources table.oa-box,html.oa-pencil table.oa-box{outline-offset:-1px}
html.oa-sources .oa-box:hover{outline-style:solid}
html.oa-sources td.oa-cell{cursor:pointer}
[data-oa-wrong]{text-decoration:underline wavy var(--color-bad,#d92d20)!important;text-decoration-thickness:1.5px!important;text-underline-offset:4px!important;text-decoration-skip-ink:none}
[data-oa-wrong]::after{content:"!";display:inline-grid;place-items:center;width:15px;height:15px;margin-left:5px;vertical-align:super;border-radius:50%;background:var(--color-bad,#d92d20);color:#fff;font:700 10px/1 "Public Sans",system-ui,sans-serif;text-decoration:none}
.oa-hl{outline:1.5px solid var(--oa-accent)!important;outline-offset:2px}
.oa-agent{outline:1.5px solid var(--oa-agent,#7b61ff)!important;outline-offset:3px;border-radius:4px}
@media print{.oa-agent{outline:0!important}}
html.oa-pencil .oa-edit{outline:none;cursor:text;text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:1.15em;text-underline-offset:-0.92em;text-decoration-color:var(--oa-edit-tint);text-decoration-skip-ink:none}
html.oa-pencil .oa-edit:focus{text-decoration-color:transparent}
html.oa-pencil .oa-edit span[data-draw],html.oa-pencil .oa-edit b[data-draw],html.oa-pencil .oa-edit strong[data-draw],html.oa-pencil .oa-edit em[data-draw],html.oa-pencil .oa-edit i[data-draw]{display:inline-block}
.oa-sel{position:absolute;pointer-events:none;border:1.5px solid var(--oa-accent);border-radius:5px;z-index:2147483000;box-sizing:border-box}
.oa-bar{position:absolute;z-index:2147483001;display:flex;align-items:center;gap:2px;padding:3px;background:var(--oa-ui-bg);color:var(--oa-ui-ink);border-radius:10px;box-shadow:0 6px 20px rgba(21,32,56,.16),0 0 0 1px rgba(21,32,56,.08);font:500 13px/1 "Public Sans",system-ui,sans-serif}
.oa-bar[hidden],.oa-sel[hidden]{display:none}
.oa-grip{position:absolute;z-index:2147483001;width:28px;height:14px;display:flex;align-items:center;justify-content:center;border-radius:7px;background:var(--oa-ui-bg);color:var(--oa-ui-ink);box-shadow:0 1px 4px rgba(21,32,56,.18),0 0 0 1px rgba(21,32,56,.08);cursor:grab;touch-action:none;opacity:.85}
.oa-grip:hover{opacity:1;color:var(--oa-accent)}
.oa-edge{position:absolute;z-index:2147483001;width:12px;cursor:ew-resize;touch-action:none}
.oa-edge::after{content:"";position:absolute;left:4px;top:50%;width:4px;height:32px;margin-top:-16px;border-radius:2px;background:var(--oa-accent);opacity:.45}
.oa-edge:hover::after{opacity:1}
.oa-grip[hidden],.oa-edge[hidden]{display:none}
.oa-lifted{opacity:.4;outline:2px dashed var(--oa-accent);outline-offset:3px}
html.oa-lifting,html.oa-lifting *{-webkit-user-select:none!important;user-select:none!important;cursor:grabbing!important}
html.oa-sizing,html.oa-sizing *{-webkit-user-select:none!important;user-select:none!important;cursor:ew-resize!important}
.oa-ghost{position:absolute;z-index:2147483002;pointer-events:none;max-width:260px;padding:6px 10px;border-radius:8px;background:var(--oa-ui-bg);color:var(--oa-ui-ink);box-shadow:0 6px 20px rgba(21,32,56,.2),0 0 0 1px rgba(21,32,56,.08);font:500 13px/1.3 "Public Sans",system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media print{.oa-grip,.oa-edge,.oa-ghost{display:none!important}}
.oa-bar button{display:inline-flex;align-items:center;gap:6px;height:28px;min-width:28px;justify-content:center;padding:0 7px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;cursor:pointer}
.oa-bar button:hover{background:rgba(61,109,242,.1)}
.oa-bar .oa-said{padding:0 8px;font-size:12px;opacity:.75;white-space:nowrap}
.oa-pin{position:absolute;z-index:2147482990;width:24px;height:24px;display:grid;place-items:center;border-radius:12px 12px 12px 3px;border:0;background:var(--oa-accent);color:#fff;box-shadow:0 2px 8px rgba(21,32,56,.25);cursor:pointer;padding:0}
.oa-pin.agent{background:#7b61ff}
.oa-pin.asks{box-shadow:0 0 0 2px #fff,0 0 0 4px #7b61ff}
.oa-area-layer{position:fixed;inset:0;z-index:2147482995;cursor:crosshair;touch-action:none;background:transparent}
.oa-area{position:fixed;z-index:2147482996;border:2px dashed var(--oa-accent);background:color-mix(in srgb,var(--oa-accent) 10%,transparent);border-radius:4px;pointer-events:none;box-sizing:border-box}
.oa-area.kept{z-index:2147482980}
.oa-numbers{position:absolute;z-index:2147483002;box-sizing:border-box;padding:10px 12px 12px;background:var(--oa-ui-bg);color:var(--oa-ui-ink);border-radius:12px;box-shadow:0 8px 28px rgba(21,32,56,.2),0 0 0 1px rgba(21,32,56,.1);font:400 13px/1.4 "Public Sans",system-ui,sans-serif}
.oa-numbers-h{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-bottom:6px}
.oa-numbers-h strong{flex:1 1 140px;font-weight:600}
.oa-numbers button{height:28px;padding:0 9px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;cursor:pointer}
.oa-numbers button:hover{background:rgba(61,109,242,.1)}
.oa-numbers-t{max-height:min(60vh,420px);overflow:auto}
.oa-numbers table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.oa-numbers th,.oa-numbers td{padding:5px 8px;text-align:left;font-weight:400;border-bottom:1px solid rgba(128,140,165,.3)}
.oa-numbers thead th{font-weight:600}
.oa-numbers p{margin:6px 0 0;opacity:.75}
@media (max-height:480px){.oa-numbers-t{max-height:none}}
.oa-pin svg{width:13px;height:13px}
html.oa-embed #dash-root{min-height:0}
html.oa-embed body{background:transparent}
.oa-print-foot{display:none;margin-top:var(--cds-gap-xl);color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)}
html.oa-print .oa-print-foot{display:block}
html.oa-print [data-oa-wrong]::after{display:none}html.oa-print [data-oa-wrong]{text-decoration:none!important}
html.oa-print #dash-root{min-height:0}
@media print{.oa-sel,.oa-bar,.oa-pin,.oa-area,.oa-area-layer,.oa-numbers,[data-oa-wrong]::after{display:none!important}[data-oa-wrong]{text-decoration:none!important}html,body{background:var(--color-bg);-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;
