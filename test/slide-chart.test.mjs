// A chart made by hand on a slide (viewer/slide-chart.js): its numbers from the cells as typed, its picture with them in
// data-oa-chart (so PowerPoint out and an agent read them), and the cells back in the editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartSpec, chartHtml, specOf, tidyRows, lookOf, START_ROWS } from "../viewer/slide-chart.js";
import { slideParts } from "../viewer/slide-layouts.js";

const ROWS = [["", "Share"], ["Train", "58%"], ["Bike only", "22%"], ["Car", "12%"], ["Bus", "8%"]];
const unattr = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

test("a chart's numbers come from its cells as typed: names on the first row, labels in the first column, units kept", () => {
  const s = chartSpec(ROWS, { type: "column", title: "  How people   get here " });
  assert.equal(s.type, "column");
  assert.equal(s.title, "How people get here");
  assert.deepEqual(s.labels, ["Train", "Bike only", "Car", "Bus"]);
  assert.deepEqual(s.series, [{ name: "Share", values: [0.58, 0.22, 0.12, 0.08], unit: "%" }]);
  assert.equal(s.unit, "%");
  assert.deepEqual(s.rows, ROWS);
  // no number in it: no chart; a kind nobody knows: bars
  assert.equal(chartSpec([["", "A"], ["x", "words"]]), null);
  assert.equal(chartSpec(START_ROWS, { type: "radar" }).type, "bar");
});

test("the cells are tidied: empty rows and columns at the end go, every row as long as the longest", () => {
  assert.deepEqual(tidyRows([["", "A", ""], ["x", "1"], ["", "", ""]]), [["", "A"], ["x", "1"]]);
  assert.ok(tidyRows(Array.from({ length: 500 }, () => ["a", "1"])).length <= 61);
});

test("the picture is an svg at its place on the slide with its numbers, read back as a chart of the slide", () => {
  const s = chartSpec(ROWS, { type: "bar", title: "How people get here" });
  const html = chartHtml(s, { x: 120, y: 300, w: 1100, h: 600 }, { slideW: 1920, ink: "#141a2e" });
  assert.match(html, /^<svg [^>]*role="img"/);
  assert.match(html, /style="position: absolute; left: 120px; top: 300px; width: 1100px; height: 600px"/);
  assert.match(html, /aria-label="How people get here: Share Train 0.58, Bike only 0.22/);
  assert.match(html, /viewBox="0 0 41\d /, "drawn smaller and shown at its size, so its words read on a slide");
  const attr = unattr(/data-oa-chart="([^"]*)"/.exec(html)[1]);
  assert.deepEqual(JSON.parse(attr).series[0].values, [0.58, 0.22, 0.12, 0.08]);
  const parts = slideParts(`<body class="slide"><h2>Most of us come by train</h2>${html}</body>`);
  assert.deepEqual(parts.find((p) => p.chart).chart.labels, ["Train", "Bike only", "Car", "Bus"]);
  assert.doesNotMatch(html, /<script|on\w+=/i);
});

test("the editor gets the cells back: as typed while they still give its numbers, else from its numbers", () => {
  const s = chartSpec(ROWS, { type: "line", title: "T" });
  const back = specOf(JSON.stringify(s));
  assert.equal(back.type, "line");
  assert.equal(back.title, "T");
  assert.deepEqual(back.rows, ROWS);
  // an agent drew it again with other numbers and left the old cells: the new numbers show
  const redrawn = { ...s, series: [{ name: "Share", values: [0.5, 0.3, 0.12, 0.08], unit: "%" }] };
  assert.deepEqual(specOf(JSON.stringify(redrawn)).rows, [["", "Share"], ["Train", "50%"], ["Bike only", "30%"], ["Car", "12%"], ["Bus", "8%"]]);
  // an imported or agent's chart without cells
  assert.deepEqual(specOf(JSON.stringify({ type: "pie", labels: ["a", "b"], series: [{ name: "n", values: [3, null] }] })).rows, [["", "n"], ["a", "3"], ["b", ""]]);
  assert.equal(specOf("not json"), null);
  assert.equal(specOf(JSON.stringify({ type: "bar" })), null);
});

test("the chart takes the deck's colours and font, and light words on a dark slide", () => {
  const css = ':root { --font: "Inter", sans-serif; --ink: #141a2e; --ink-2: #4a5470; --line: #dfe4ee; }';
  assert.deepEqual(lookOf(css, "#ffffff"), { ink: "#141a2e", muted: "#4a5470", line: "#dfe4ee", font: '"Inter", sans-serif', bg: "#ffffff" });
  assert.equal(lookOf(css, "#1d2433").ink, "#f4f6fb");
  assert.equal(lookOf(css, "#1d2433").bg, "#1d2433");   // the editor's preview is the slide's own dark
  assert.equal(lookOf("", null).ink, "#152038");
});

test("Image + caption: the picture on the left, a heading and a few words beside it, the caption key kept for agents", async () => {
  const L = await import("../viewer/slide-layouts.js");
  const html = L.layoutHtml("image-caption", { title: "One roof, six bikes", caption: "A covered shed keeps bikes dry." });
  assert.match(html, /<div class="oa-image" data-oa-image[^>]*><\/div>\s*<h2 class="t-h2"[^>]*>One roof, six bikes<\/h2>\s*<p class="t-body"[^>]*>A covered shed keeps bikes dry\.<\/p>/);
  assert.ok(L.untouched(L.layoutHtml("image-caption"), "image-caption"));
  assert.match(L.themeCss(), /body\.layout-image-caption \{ display: grid; grid-template-columns: minmax\(0, 1\.75fr\) minmax\(0, 1fr\)/);
  assert.match(L.themeCss(), /body\.layout-image-caption > \.oa-image \{ grid-row: 1 \/ span 2/);
});

test("Big numbers: a heading and four figures, each with a rule over it and its label, drawn by the slide itself", async () => {
  const L = await import("../viewer/slide-layouts.js");
  const html = L.layoutHtml("numbers", { title: "Behind the gym: far, full and dark", figure1: "6 min", label1: "walk to the train", figure2: "8:15", label2: "full by then" });
  assert.match(html, /<body class="slide layout-numbers">/);
  assert.match(html, /<div class="oa-stats" style="[^"]*display: grid; grid-template-columns: 1fr 1fr;/, "its look is on the slide, for a deck whose theme is older");
  const stats = (h) => (h.match(/<div class="oa-stat" style="[^"]*border-top: 3px solid var\(--ink\)"/g) || []).length;
  assert.deepEqual([stats(html), stats(L.layoutHtml("numbers"))], [2, 4], "the figures given and no example beside them; four places on an empty one");
  assert.match(html, /<p class="t-h1"[^>]*>6 min<\/p>\s*<p class="t-body"[^>]*>walk to the train<\/p>/);
  assert.match(html, /<p class="t-h1" data-oa-placeholder="8:15">8:15<\/p>|<p class="t-h1" data-oa-placeholder="3×">8:15<\/p>/);
  assert.ok(L.untouched(L.layoutHtml("numbers"), "numbers"));
  const parts = L.slideParts(html);
  assert.deepEqual(parts.filter((p) => !p.empty).map((p) => p.words), ["Behind the gym: far, full and dark", "6 min", "walk to the train", "8:15", "full by then"]);
  assert.deepEqual(L.layoutKeys(L.layoutOf("numbers")).map((k) => k.key), ["title", "figure1", "label1", "figure2", "label2", "figure3", "label3", "figure4", "label4"]);
});
