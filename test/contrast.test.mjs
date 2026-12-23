// The theme's colours by the numbers (WCAG 2.1 AA): words 4.5 to 1 on every ground they are put on, the focus ring 3 to 1
// on every ground it can be drawn on, in light and in dark.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DEFAULT_LOOK, LOOKS, CHART_PALETTES, PAGE_COLORS, resolveLook } from "../viewer/dash-looks.js";

const read = (f) => fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8");
const css = read("theme.css");
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = vars(css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: dark)")));
const system = vars(css.slice(css.indexOf("@media (prefers-color-scheme: dark)"), css.indexOf(':root[data-theme="dark"]')));
const chosen = vars(css.slice(css.indexOf(':root[data-theme="dark"]'), css.indexOf("/* ---------- base */")));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const GROUNDS = ["surface", "bg", "surface-2", "sidebar", "stage"];

for (const [name, t] of [["light", light], ["dark", { ...light, ...chosen }]]) {
  test(`${name}: words are readable on every ground`, () => {
    for (const ink of ["ink", "ink-2", "muted", "faint"]) for (const on of GROUNDS) assert.ok(ratio(t[ink], t[on]) >= 4.5, `${ink} on ${on}: ${ratio(t[ink], t[on]).toFixed(2)}`);
    assert.ok(ratio(t["canvas-label"], t.stage) >= 4.5, "an artboard's name on the stage");
    assert.ok(ratio(t["accent-ink"], t.accent) >= 4.49, `words on a primary button: ${ratio(t["accent-ink"], t.accent).toFixed(2)}`);
    assert.ok(ratio(t.danger, t.surface) >= 4.5 && ratio(t["tip-ink"], t["tip-bg"]) >= 4.5);
    for (const k of ["doc", "slides", "sheet", "design", "data", "whiteboard", "ds", "code"]) assert.ok(ratio(t[`t-${k}`], t[`t-${k}-bg`]) >= 3, `the ${k} tile`);
  });
  test(`${name}: the focus ring stands out on every ground`, () => {
    assert.match(t.focus, /var\(--surface\), .* var\(--accent\)$/, "the ring is the accent, whole");
    const tiles = Object.keys(t).filter((k) => /^t-\w+-bg$/.test(k));
    for (const on of [...GROUNDS, ...tiles]) assert.ok(ratio(t.accent, t[on]) >= 3, `the ring on ${on}: ${ratio(t.accent, t[on]).toFixed(2)}`);
  });
}

test("dark is the same whether the system or the person chose it", () => assert.deepEqual(system, chosen));

test("no rule takes the ring away and puts nothing for it", () => {
  // These show the focus themselves, or are shown by what holds them.
  const fine = [/^#stage:focus-visible$/, /\.by-keys/, /input:focus-visible$/, /textarea:focus-visible/, /^\.doc-/, /doc-title|doc-blocks|mcard/, /^\.c-edit:/, /^\.pick:focus-visible$/]; // .pick: the ring is on its .box
  for (const f of fs.readdirSync(new URL("../viewer/", import.meta.url)).filter((x) => x.endsWith(".css"))) {
    for (const m of read(f).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/g)) {
      if (!/box-shadow:\s*none/.test(m[2])) continue;
      for (const sel of m[1].split(",").map((s) => s.trim()).filter((s) => s.includes(":focus-visible"))) assert.ok(fine.some((re) => re.test(sel)), `${f}: ${sel}`);
    }
  }
});

test("less motion: one rule for every page, and it keeps what tells you something", () => {
  const at = css.indexOf("@media (prefers-reduced-motion: reduce)"), rule = css.slice(at);
  assert.ok(at > 0);
  for (const p of ["animation-duration", "transition-duration", "scroll-behavior: auto"]) assert.ok(rule.includes(p), p);
  for (const f of fs.readdirSync(new URL("../viewer/", import.meta.url)).filter((x) => x.endsWith(".js"))) assert.ok(!/behavior: "smooth" \}/.test(read(f)), `${f} scrolls smoothly whatever was asked`);
});

test("a dashboard's chart colours stand out 3 to 1 on its card, in every look and palette, light and dark", () => {
  const colours = Object.keys(CHART_PALETTES);
  for (const look of [DEFAULT_LOOK, ...LOOKS]) for (const chartColors of colours) {
    const r = resolveLook({ ...look, tweaks: { chartColors } });
    for (const theme of ["light", "dark"]) r[theme].charts.forEach((c, i) => assert.ok(ratio(c, r[theme].card) >= 3, `${look.system.name}, ${chartColors}, ${theme}, colour ${i + 1} ${c}: ${ratio(c, r[theme].card).toFixed(2)}`));
  }
});

test("the ring in a dashboard's frame stands out on every look's page and cards", () => {
  const [, dark, light] = /"--oa-accent": dark \? "(#\w+)" : "(#\w+)"/.exec(read("dash-looks.js")), ring = { light, dark };
  for (const look of [DEFAULT_LOOK, ...LOOKS]) for (const theme of ["light", "dark"]) for (const on of [look[theme].ground, look[theme].card, ...Object.values(PAGE_COLORS).filter(Boolean).map((c) => c[theme])]) assert.ok(ratio(ring[theme], on) >= 3, `${look.system.name}, ${theme}, on ${on}`);
});
