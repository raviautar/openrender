// A doc's own colours by the numbers (WCAG 2.1 AA): words 4.5 to 1, lines, marks and parts of a picture 3 to 1. On the page in
// light and in dark, on paper (the print part of doc.css), in an exported file (DOC_CSS, COLORS), and a chart's colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { COLORS, HIGHLIGHTS, DOC_CSS } from "../viewer/doc-md.js";
import { PALETTE, inkOn } from "../viewer/chart-draw.js";

const read = (f) => fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8");
const theme = read("theme.css"), doc = read("doc.css"), DARK = "@media (prefers-color-scheme: dark)", CHOSEN = ':root[data-theme="dark"]';
const vars = (css, from, to) => { const a = css.indexOf(from); return Object.fromEntries([...css.slice(a, css.indexOf(to, a)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])); };
const light = { ...vars(theme, ":root {", DARK), ...vars(doc, ":root {", DARK) };
const dark = { ...light, ...vars(theme, CHOSEN, "/* ---------- base */"), ...vars(doc, CHOSEN, "/* ---------- the page */") };
const paper = { ...light, ...vars(doc, "color-scheme: light; background: #fff", "}") };

const rgb = (c) => (c[0] === "#" ? [1, 3, 5].map((i) => parseInt(c.length === 4 ? c[(i + 1) / 2].repeat(2) : c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).map(Number));
const over = (c, under, o = rgb(c)[3] ?? 1) => "#" + [0, 1, 2].map((i) => Math.round(rgb(c)[i] * o + rgb(under)[i] * (1 - o)).toString(16).padStart(2, "0")).join("");
const lum = (c) => { const [r, g, b] = rgb(c).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const NAMES = Object.keys(COLORS);

for (const [name, t] of [["light", light], ["dark", dark], ["paper", paper]]) test(`${name}: every word and every mark in a doc can be seen on what it stands on`, () => {
  const faint = [], need = (n, what, c, on) => { const r = ratio(c, on); if (r < n) faint.push(`${what}: ${r.toFixed(2)}, needs ${n}`); };
  const s = t.surface, added = over(t["doc-ins-bg"], s), taken = over(t["doc-rem-bg"], s, 0.7);
  const grounds = { page: s, ...Object.fromEntries(NAMES.map((n) => [`highlight ${n}`, t[`doc-h-${n}`]])), ...Object.fromEntries(["", "-tip", "-important", "-warning", "-caution"].map((c) => [`callout${c}`, t["doc-callout" + c]])), comment: t["doc-comment"], "open comment": t["doc-comment-on"], "suggested words": added };
  for (const [where, on] of Object.entries(grounds)) {
    need(4.5, `words on ${where}`, t.ink, on);
    need(4.5, `a link on ${where}`, t["doc-link"], on);
    for (const n of NAMES) need(4.5, `${n} words on ${where}`, t[`doc-c-${n}`], on);
  }
  for (const on of ["accent-soft", "surface-2"]) need(4.5, `a chip on ${on}`, t["doc-link"], t[on]);
  for (const [on, c] of [["page", s], ["open suggestion", taken], ["comment", t["doc-comment"]]]) need(4.5, `words taken out, on ${on}`, t["doc-del"], c);
  need(4.5, "words taken out, in an old version", t["doc-c-gray"], t["doc-rem-bg"]); need(4.5, "words added, in an old version", t.ink, t["doc-add-bg"]);
  for (const [k, on] of [["doc-comment-line", s], ["doc-comment-line", t["doc-comment-on"]], ["doc-ins", s], ["doc-del", s], ["faint", s]]) need(3, `the line ${k}`, t[k], on);
  assert.deepEqual(faint, []);
});

test("dark is the same whether the system or the person chose it", () => assert.deepEqual(vars(doc, DARK, CHOSEN), vars(doc, CHOSEN, "/* ---------- the page */")));

test("an exported file has the page's light colours, and paper too", () => {
  for (const n of NAMES) { assert.equal(COLORS[n], light[`doc-c-${n}`], n); assert.equal(HIGHLIGHTS[n], light[`doc-h-${n}`], n); assert.equal(paper[`doc-c-${n}`], light[`doc-c-${n}`], n); }
  const words = [...DOC_CSS.matchAll(/(?<![-\w])color:(#[0-9a-f]{6})/g)].map((m) => m[1]);
  assert.ok(words.length > 4);
  assert.deepEqual(words.filter((c) => ratio(c, "#ffffff") < 4.5), []);
  for (const on of [...DOC_CSS.matchAll(/\.callout[.\w]*\{[^}]*background:(#[0-9a-f]{6})/g)].map((m) => m[1])) assert.ok(ratio("#2a52c2", on) >= 4.5, `a link on ${on}`);
});

test("a percent on a slice is dark or white, whichever can be read on it", () => {
  for (const c of PALETTE) assert.ok(ratio(inkOn(c), c) >= 4.49, `${c}: ${ratio(inkOn(c), c).toFixed(2)}`);
});

// Shared with sheets, slides and PowerPoint. The ones under 3 to 1 are known; a new one, or one that got worse, isn't let in.
test("a chart's colours on both themes: no more faint ones than there were", () => {
  const low = (on) => PALETTE.map((c, i) => [i + 1, ratio(c, on)]).filter(([, r]) => r < 3).map(([i]) => i);
  assert.deepEqual([low(light.surface), low(dark.surface)], [[2, 7, 9, 11], [13, 14, 16]]);
});
