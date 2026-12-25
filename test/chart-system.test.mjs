// A slide's chart in a deck on a design system is drawn by the system's names (viewer/chart-system.js), so it follows the
// system as the words beside it do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { systemLook, inSystem, withValues } from "../viewer/chart-system.js";
import { chartHtml, lookOf, specOf } from "../viewer/slide-chart.js";
import { drawCharts, chartTags } from "../viewer/chart-from.js";
import { inkOn, PALETTE } from "../viewer/chart-draw.js";

const THEME = ":root { --ink: #10222b; --ink-2: #4a5d66; --line: #d5dee2; --accent: #0f7173; --font: 'Manrope', sans-serif; }";
const sy = { vars: { ink: "#10222b", accent: "#0f7173" }, kit: { colors: [{ name: "tide", value: "#0f7173" }, { name: "buoy.red", value: "#d1495b" }, { name: "sand", value: "#f6f1e7" }], charts: ["tide", "buoy.red"] } };
const on = (bg) => systemLook(lookOf(THEME, bg), sy), off = lookOf(THEME);
const spec = (more = {}) => ({ type: "bar", title: "Crossings", labels: ["Jan", "Feb"], series: [{ name: "2025", values: [3, 4] }, { name: "2026", values: [5, 6] }], ...more });
const tag = (s) => `<svg data-oa-chart='${JSON.stringify(s)}' width="800" height="400"></svg>`;
const kept = (html) => JSON.parse(chartTags(html)[0] && JSON.stringify(chartTags(html)[0].spec));

test("an agent's chart takes the system's colours by name, its words and lines too", async () => {
  const { html, drawn } = await drawCharts(tag(spec()), { look: on() });
  assert.equal(drawn, 1);
  assert.match(html, /fill="var\(--tide, #0f7173\)"/);
  assert.match(html, /fill="var\(--buoy\\\.red, #d1495b\)"/);
  assert.match(html, /var\(--ink-2, #4a5d66\)/);
  assert.match(html, /var\(--line, #d5dee2\)/);
  assert.match(html, /var\(--font, [^"]*Manrope/);
  assert.deepEqual(kept(html).colours, ["var(--tide, #0f7173)", "var(--buoy\\.red, #d1495b)"]);
  assert.equal(kept(html).deck, true);
});

test("a colour of the system given as its hex goes in by its name; another colour stays as it was given", async () => {
  const { html } = await drawCharts(tag(spec({ colours: ["#D1495B", "#123456"] })), { look: on() });
  assert.match(html, /fill="var\(--buoy\\\.red, #D1495B\)"/);
  assert.match(html, /fill="#123456"/);
});

test("a deck without a system is drawn as before, and one taken off its system follows the deck again", async () => {
  const { html } = await drawCharts(tag(spec()), { look: off });
  assert.doesNotMatch(html, /var\(/);
  assert.match(html, /fill="#0f7173"/);
  assert.equal(kept(html).colours, undefined);
  const was = inSystem(spec({ deck: true }), on(), PALETTE);
  assert.equal(was.colours.length, 2);
  assert.equal(inSystem(was, off).colours, undefined);
  assert.deepEqual(inSystem(spec({ colours: ["#123456"] }), off).colours, ["#123456"], "a colour somebody picked stays");
  assert.equal(systemLook(off, { designSystem: null }), off);
});

test("on a dark slide the words stay light; a pie's words are read on the colour under the name", () => {
  const html = chartHtml(spec({ deck: true }), { x: 0, y: 0, w: 900, h: 500 }, on("#0b1224"));
  assert.match(html, /#c9cfdc|#f4f6fb/);
  assert.doesNotMatch(html, /var\(--ink/);
  assert.equal(inkOn("var(--sand, #f6f1e7)"), inkOn("#f6f1e7"));
  assert.equal(inkOn("var(--tide, #0f7173)"), "#fff");
});

test("the editor's preview shows the colours as they are now, by no name of the page around it", () => {
  const html = withValues(chartHtml(spec({ colours: ["var(--tide, #111111)", "var(--gone, #222222)"] }), { x: 0, y: 0, w: 900, h: 500 }, on()), on());
  assert.doesNotMatch(html.replace(/data-oa-chart="[^"]*"/, ""), /var\(/);
  assert.match(html, /fill="#0f7173"/);
  assert.match(html, /fill="#222222"/);
  assert.ok(specOf(/data-oa-chart="([^"]*)"/.exec(html)[1].replace(/&quot;/g, '"')));
});
