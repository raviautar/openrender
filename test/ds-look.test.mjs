// The look a dashboard and a deck take from a design system: which of its colours is the ground, the card, the text,
// the quiet text, the lines and the marks, by the names shadcn, Material, Radix, Tailwind and plain systems use, with
// words that read on their ground in both appearances.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTokens, lookFromSystem, toRgb, contrast } from "../viewer/ds-compile.js";
import { resolveLook, lookCss } from "../viewer/dash-looks.js";

// {name: [light, dark]} or {name: one value}; one theme with its id, or light and dark.
const system = (colors, one = null) => parseTokens({ color: {
  themes: one ? [{ id: one }] : [{ id: "light" }, { id: "dark" }],
  tokens: Object.entries(colors).map(([name, v]) => ({ name, value: Array.isArray(v) ? { light: v[0], dark: v[1] } : v })),
} });
const on = (a, b) => contrast(toRgb(a), toRgb(b));
// Text at 4.5 and quiet text at 3 on the ground and the card, as the page draws them (the default look fills the gaps).
function reads(look, what) {
  const r = resolveLook(look);
  for (const k of ["light", "dark"]) for (const g of ["ground", "card"]) {
    const p = r[k];
    assert.ok(on(p.text, p[g]) >= 4.5, `${what}, ${k}: text ${p.text} on ${g} ${p[g]} is ${on(p.text, p[g]).toFixed(2)}`);
    assert.ok(on(p.muted, p[g]) >= 3, `${what}, ${k}: muted ${p.muted} on ${g} ${p[g]} is ${on(p.muted, p[g]).toFixed(2)}`);
  }
}

const SYSTEMS = {
  shadcn: [{
    background: ["#ffffff", "#09090b"], foreground: ["#09090b", "#fafafa"], card: ["#ffffff", "#0c0c0f"], "card-foreground": ["#09090b", "#fafafa"],
    popover: ["#ffffff", "#09090b"], "popover-foreground": ["#09090b", "#fafafa"], primary: ["#2563eb", "#3b82f6"], "primary-foreground": ["#f8fafc", "#0f172a"],
    secondary: ["#f4f4f5", "#27272a"], "secondary-foreground": ["#18181b", "#fafafa"], muted: ["#f4f4f5", "#27272a"], "muted-foreground": ["#71717a", "#a1a1aa"],
    accent: ["#f4f4f5", "#27272a"], "accent-foreground": ["#18181b", "#fafafa"], destructive: ["#ef4444", "#7f1d1d"], "destructive-foreground": ["#fafafa", "#fafafa"],
    border: ["#e4e4e7", "#27272a"], input: ["#e4e4e7", "#27272a"], "chart-1": ["#e76e50", "#2662d9"],
  }, {
    light: { ground: "#ffffff", card: "#ffffff", text: "#09090b", muted: "#71717a", border: "#e4e4e7", bad: "#ef4444", charts: ["#2563eb", "#e76e50"] },
    dark: { ground: "#09090b", card: "#0c0c0f", text: "#fafafa", muted: "#a1a1aa", border: "#27272a", bad: "#7f1d1d", charts: ["#3b82f6", "#2662d9"] },
  }],
  Material: [{
    "md-sys-color-primary": ["#6750a4", "#d0bcff"], "md-sys-color-on-primary": ["#ffffff", "#381e72"], "md-sys-color-primary-container": ["#eaddff", "#4f378b"],
    "md-sys-color-error": ["#b3261e", "#f2b8b5"], "md-sys-color-on-error": ["#ffffff", "#601410"], "md-sys-color-error-container": ["#f9dedc", "#8c1d18"],
    "md-sys-color-surface": ["#fef7ff", "#141218"], "md-sys-color-surface-variant": ["#e7e0ec", "#49454f"], "md-sys-color-surface-container": ["#f3edf7", "#211f26"],
    "md-sys-color-inverse-surface": ["#322f35", "#e6e0e9"], "md-sys-color-inverse-on-surface": ["#f5eff7", "#322f35"],
    "md-sys-color-on-surface": ["#1d1b20", "#e6e0e9"], "md-sys-color-on-surface-variant": ["#49454f", "#cac4d0"], "md-sys-color-outline": ["#79747e", "#938f99"], "md-sys-color-outline-variant": ["#cac4d0", "#49454f"],
  }, {
    light: { ground: "#fef7ff", card: "#f3edf7", text: "#1d1b20", muted: "#49454f", border: "#cac4d0", bad: "#b3261e", charts: ["#6750a4"] },
    dark: { ground: "#141218", card: "#211f26", text: "#e6e0e9", muted: "#cac4d0", border: "#49454f", bad: "#f2b8b5", charts: ["#d0bcff"] },
  }],
  Radix: [{
    "slate-1": ["#fcfcfd", "#111113"], "slate-2": ["#f9f9fb", "#18191b"], "slate-3": ["#f0f0f3", "#212225"], "slate-6": ["#d9d9e0", "#363a3f"],
    "slate-9": ["#8b8d98", "#696e77"], "slate-11": ["#60646c", "#b0b4ba"], "slate-12": ["#1c2024", "#edeef0"], "indigo-9": ["#3e63dd", "#3e63dd"],
  }, {
    light: { ground: "#fcfcfd", card: "#f9f9fb", text: "#1c2024", muted: "#60646c", border: "#d9d9e0", charts: ["#3e63dd"] },
    dark: { ground: "#111113", card: "#18191b", text: "#edeef0", muted: "#b0b4ba", border: "#363a3f", charts: ["#3e63dd"] },
  }],
  Tailwind: [{   // the same steps in both themes: each appearance takes its own end of them
    "gray-50": "#f9fafb", "gray-200": "#e5e7eb", "gray-300": "#d1d5db", "gray-500": "#6b7280", "gray-700": "#374151", "gray-800": "#1f2937", "gray-900": "#111827", "gray-950": "#030712",
    white: "#ffffff", black: "#000000", "indigo-500": "#6366f1",
  }, {
    light: { ground: "#f9fafb", card: "#ffffff", text: "#111827", muted: "#6b7280", border: "#e5e7eb", charts: ["#6366f1"] },
    dark: { ground: "#030712", card: "#111827", text: "#f9fafb", muted: "#6b7280", border: "#1f2937", charts: ["#6366f1"] },
  }],
  "dotted and camel names": [{
    "background.default": ["#fafafa", "#121212"], "background.paper": ["#ffffff", "#1e1e1e"], "text.primary": ["#212121", "#ffffff"], textSecondary: ["#666666", "#b3b3b3"],
    borderColor: ["#e0e0e0", "#333333"], "error.main": ["#d32f2f", "#f44336"], fgColorSuccess: ["#1a7f37", "#3fb950"], "primary.main": ["#1976d2", "#90caf9"],
  }, {
    light: { ground: "#fafafa", card: "#ffffff", text: "#212121", muted: "#666666", border: "#e0e0e0", bad: "#d32f2f", good: "#1a7f37", charts: ["#1976d2"] },
    dark: { ground: "#121212", card: "#1e1e1e", text: "#ffffff", muted: "#b3b3b3", border: "#333333", bad: "#f44336", good: "#3fb950", charts: ["#90caf9"] },
  }],
  // a role's letters inside another word say nothing: pink, link, headline, invalid; nor does a ground for a state
  "plain words": [{
    ink: ["#14202e", "#eeeeee"], surface: ["#ffffff", "#111111"], "surface-muted": ["#f1f5f9", "#1e293b"], "ink-muted": ["#556070", "#a0aab8"], "danger-bg": ["#fef2f2", "#450a0a"],
    pink: ["#ec4899", "#f472b6"], link: ["#2563eb", "#60a5fa"], headline: ["#222222", "#dddddd"], invalid: ["#b42318", "#ff6666"], success: ["#18794e", "#66ff66"], brand: ["#7c3aed", "#a78bfa"],
  }, {
    light: { ground: "#ffffff", text: "#14202e", muted: "#556070", bad: "#b42318", good: "#18794e", charts: ["#7c3aed", "#ec4899", "#2563eb"] },
    dark: { ground: "#111111", text: "#eeeeee", muted: "#a0aab8", bad: "#ff6666", good: "#66ff66", charts: ["#a78bfa", "#f472b6", "#60a5fa"] },
  }],
};
for (const [name, [colors, want]] of Object.entries(SYSTEMS)) {
  test(`a look from ${name}: each colour in its role, and words that read`, () => {
    const m = system(colors);
    assert.deepEqual(m.drops, []);
    const look = lookFromSystem(m);
    assert.deepEqual({ light: look.light, dark: look.dark }, want);
    reads(look, name);
  });
}

test("a text colour that doesn't read on its ground is passed over", () => {
  // muted alone is a grey for words in one system and a fill in another
  assert.equal(lookFromSystem(system({ background: "#ffffff", text: "#111111", muted: "#667085" }, "light")).light.muted, "#667085");
  assert.equal(lookFromSystem(system({ background: "#ffffff", text: "#111111", muted: "#f4f4f5" }, "light")).light.muted, undefined, "the default look's");
  const black = lookFromSystem(system({ paper: "#fffaf0", white: "#ffffff", black: "#111111", "brand-pink": "#ff4fa0" }, "light"));
  assert.deepEqual([black.light.text, black.light.charts], ["#111111", ["#ff4fa0"]]);
  reads(black, "black on paper");
});

test("a system with one theme reads in the other appearance too", () => {
  const light = lookFromSystem(system({ surface: "#ffffff", "on-surface": "#1c1b1f", primary: "#6750a4" }, "light"));
  assert.equal(light.dark.ground, "#ffffff");
  assert.equal(light.dark.text, "#1c1b1f");
  reads(light, "light only");
  const dark = lookFromSystem(system({ background: "#0b1020", snow: "#f5f7ff", brand: "#7c5cff" }, "midnight"));
  assert.equal(dark.light.ground, "#0b1020");
  reads(dark, "dark only");
  reads(lookFromSystem(system({ ink: "#111111", brand: "#7c5cff" }, "light")), "no ground named");
  reads(lookFromSystem(system({ background: "#e0457b" }, "light")), "a ground neither light nor dark");
});

test("a look's font is not the code font when the system has another", () => {
  const m = parseTokens({ type: { families: { mono: "\"JetBrains Mono\", monospace", sans: "Inter, sans-serif" } } });
  assert.equal(lookFromSystem(m).fonts.sans, "Inter, sans-serif");
});

test("what a colour's usage says outright goes before its name: the page's ground, the brand's colour first, a hover last", () => {
  const T = (rows) => parseTokens({ color: { themes: [{ id: "light" }], tokens: rows.map(([name, value, usage]) => ({ name, value, usage })) } });
  const l = lookFromSystem(T([
    ["sand", "#f6f1e7", "Page ground. Also the ground inside form fields."], ["paper", "#ffffff", "Raised surface: cards, the top bar, the search panel."],
    ["rope", "#d9cfbd", "Every hairline: card and field borders."], ["ink", "#16262b", "Body copy."], ["ink-soft", "#52656b", "Second-rank copy."],
    ["deep", "#0b3c49", "Headings, the wordmark, prices."], ["tide", "#0f7173", "The primary colour: filled buttons, links, the current nav item."],
    ["tide-hover", "#0a5557", "A primary fill under the pointer."], ["buoy", "#e4572e", "The accent, one per screen: the eyebrow."], ["stop", "#b3261e", "Cancelled, or a field the reader must fix."],
  ])).light;
  assert.deepEqual([l.ground, l.card, l.border, l.text, l.bad], ["#f6f1e7", "#ffffff", "#d9cfbd", "#16262b", "#b3261e"]);
  assert.deepEqual(l.charts, ["#0f7173", "#e4572e", "#0b3c49", "#0a5557"]);
  // words about something on the page say nothing of its ground
  const other = lookFromSystem(T([["background", "#ffffff", ""], ["cloud", "#eeeeee", "Page sections that stand out"], ["ink", "#111111", "Page titles"]])).light;
  assert.equal(other.ground, "#ffffff");
});

test("a dashboard on a system has the system's own names, in both appearances, beside the page's own; a look of ours has none", () => {
  const m = parseTokens({
    color: { themes: [{ id: "light" }, { id: "dark" }], tokens: [{ name: "tide", value: { light: "#0f7173", dark: "#4fb3b0" }, renamedFrom: ["sea"] }, { name: "focus", value: "{tide}" }, { name: "color-fg", value: "#ff0000" }] },
    type: { families: { display: "Bitter, serif", sans: "Inter, sans-serif" } }, spacing: { tokens: [{ name: "space.1", value: 4 }] }, radius: { tokens: [{ name: "radius-md", value: 10 }] },
  });
  const css = lookCss(lookFromSystem(m, { id: "s1" })), [light, dark] = css.split(":root[data-theme=\"dark\"]");
  for (const re of [/;--tide:#0f7173[;}]/, /;--sea:#0f7173[;}]/, /;--focus:#0f7173[;}]/, /;--font-display:Bitter, serif[;}]/, /;--space\\\.1:4px[;}]/, /;--radius-md:10px[;}]/]) assert.match(light, re);
  assert.match(dark, /;--tide:#4fb3b0[;}]/);
  assert.doesNotMatch(css, /--color-fg:#ff0000/, "the page's own names stay the page's");
  assert.equal(lookCss({ system: { name: "Sky" }, names: { light: { tide: "#0f7173" } } }).includes("--tide"), false);
  assert.equal(lookCss({ ...lookFromSystem(m, { id: "s1" }), names: { light: { "x;}body{": "red", tide: "red;}body{color:red" } } }).includes("body{"), false);
});
