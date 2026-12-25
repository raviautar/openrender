// What people who know Keynote and Google Slides do without thinking, on a deck: ⌘D puts the copy a little off its
// original, Tab on a bullet puts it a level in, ⌘K links a text, a paste onto an empty place fills it, a delete takes
// the empty label and line of a number with it, a ready look for the whole deck (its charts too) with one Undo.
// Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import * as B from "../viewer/board-source.js";
import { elementEdits, bulletLevel, bulletLevelOf, linkWords } from "../viewer/board-edits.js";
import { LOOKS, withLook, lookOf } from "../viewer/deck-looks.js";
import { chartsInLook } from "../viewer/deck-look-charts.js";
import { lookOf as chartLook } from "../viewer/slide-chart.js";
import { drawTag } from "../viewer/chart-from.js";
import { themeCss, slideParts } from "../viewer/slide-layouts.js";
import { undoOf } from "../viewer/deck-ops.js";

const slide = (body) => `<!doctype html>\n<html lang="en">\n<head>\n<link rel="stylesheet" href="./theme.css">\n</head>\n<body class="slide">\n${body}\n</body>\n</html>\n`;
const apply = (text, { edits }) => B.applyEdits(text, edits).text;
// a slide's words, in any order, and its pictures
const slideWords = (text) => slideParts(text).map((p) => p.words || p.src || "").filter(Boolean).sort();
const body = (text) => /<body[^>]*>([\s\S]*)<\/body>/.exec(text)[1].trim();

test("⌘D on a slide: a picture placed by position is copied 40 px down and to the right; words in the flow, and designs, as before", () => {
  const t = slide(`<h2 class="t-h2">The bridge</h2>\n<img src="../assets/a.jpg" alt="" style="position: absolute; left: 594px; top: 103px; width: 1230px; height: 769px">`);
  const at = [1];
  const r = elementEdits(t, at, "duplicate", { offset: 40 });
  assert.match(r.edits[0].html, /left: 634px; top: 143px; width: 1230px; height: 769px/);
  assert.deepEqual(r.select, [2]);
  assert.match(apply(t, r), /left: 594px[\s\S]*left: 634px/);
  assert.doesNotMatch(elementEdits(t, at, "duplicate").edits[0].html, /634px/, "no offset asked (a design): in place");
  assert.equal(elementEdits(t, [0], "duplicate", { offset: 40 }).edits[0].html, `<h2 class="t-h2">The bridge</h2>`, "words in the flow: no place to move");
});

test("Tab on a bullet: one level in, 1.5em a level, at most four; Shift-Tab back out, the last level out takes the margin off", () => {
  let t = slide(`<h2 class="t-h2">Plan</h2>\n<p class="t-body oa-bullet">Paint the rails</p>\n<p class="t-body oa-bullet">Fix the gate</p>`);
  t = apply(t, bulletLevel(t, [2], 1));
  assert.match(body(t), /<p class="t-body oa-bullet" style="margin-left: 2.7em">Fix the gate<\/p>/);
  t = apply(t, bulletLevel(t, [2], 1));
  assert.match(body(t), /margin-left: 4.2em/);
  for (let i = 0; i < 5; i++) t = apply(t, bulletLevel(t, [2], 1));
  assert.equal(bulletLevelOf(/margin-left: ([^;"]+)/.exec(t)[1]), 4, "four levels at most");
  for (let i = 0; i < 4; i++) t = apply(t, bulletLevel(t, [2], -1));
  assert.match(body(t), /<p class="t-body oa-bullet">Fix the gate<\/p>/, "back at the first level: no margin");
  assert.deepEqual(bulletLevel(t, [2], -1).edits, [], "out of the first level: nothing");
  // a level as an imported list writes it (lib/turn-deck.mjs: 38px and 46px a level)
  assert.equal(bulletLevelOf("84px"), 1);
  assert.equal(bulletLevelOf(""), 0);
});

test("⌘K on a slide's text: its words link as a whole; the address changed on the link; an empty one takes the link off, words kept", () => {
  let t = slide(`<p class="t-body">See the <b>map</b></p>\n<p class="t-body">Bus times</p>`);
  t = apply(t, linkWords(t, [0], "https://map.example"));
  assert.match(body(t), /<p class="t-body"><a href="https:\/\/map.example">See the <b>map<\/b><\/a><\/p>/);
  // the text selected again (it holds the link) or the link itself (a click on it)
  t = apply(t, linkWords(t, [0], "https://maps.example/river"));
  assert.match(body(t), /<a href="https:\/\/maps.example\/river">See the <b>map<\/b><\/a>/);
  t = apply(t, linkWords(t, [0, 0], "https://river.example"));
  assert.match(body(t), /<a href="https:\/\/river.example">/);
  const off = linkWords(t, [0, 0], "");
  assert.deepEqual(off.select, [0]);
  t = apply(t, off);
  assert.match(body(t), /^<p class="t-body">See the <b>map<\/b><\/p>/);
  assert.deepEqual(linkWords(t, [1], "").edits, [], "no link and no address: nothing");
  assert.match(apply(t, linkWords(t, [1], 'https://bus.example/?a="1"')), /href="https:\/\/bus.example\/\?a=&quot;1&quot;"/);
});

test("a paste onto a layout's empty place fills it: words take its style, anything else its place; elsewhere a paste goes after", () => {
  const t = slide(`<h2 class="t-h2" data-oa-placeholder="Title"></h2>\n<p class="t-body">Kept</p>`);
  const words = apply(t, elementEdits(t, [0], "paste", { html: `<p class="t-caption"><b>Ten</b> years</p>` }));
  assert.match(body(words), /^<h2 class="t-h2" data-oa-placeholder="Title"><b>Ten<\/b> years<\/h2>/);
  const pic = apply(t, elementEdits(t, [0], "paste", { html: `<img src="../assets/b.png" alt="">` }));
  assert.match(body(pic), /^<img src="..\/assets\/b.png" alt="">\s*<p class="t-body">Kept<\/p>$/);
  const after = apply(t, elementEdits(t, [1], "paste", { html: `<p class="t-body">New</p>` }));
  assert.match(body(after), /<p class="t-body">Kept<\/p>\s*<p class="t-body">New<\/p>/);
});

test("deleting a number that was never filled in takes its empty label and its line with it; a filled one's label stays", () => {
  const t = slide(`<div class="oa-figures">\n<div class="oa-figure"><p class="t-display">640</p><p class="t-caption" data-oa-placeholder="Label">walkers a day</p></div>\n<div class="oa-figure"><p class="t-display" data-oa-placeholder="00"></p><p class="t-caption" data-oa-placeholder="Label"></p></div>\n</div>`);
  const r = elementEdits(t, [0, 1, 0], "delete");
  assert.deepEqual(r.edits, [{ op: "remove", path: [0, 1] }]);
  assert.doesNotMatch(apply(t, r), /data-oa-placeholder="00"/);
  assert.deepEqual(elementEdits(t, [0, 0, 0], "delete").edits, [{ op: "remove", path: [0, 0, 0] }], "a label with words stays");
});

test("a ready look: its font and colours in theme.css, the text styles kept; known again; charts drawn again in it", () => {
  const night = LOOKS.find((l) => l.id === "night"), css = withLook(themeCss(), night);
  assert.match(css, /fonts\.googleapis\.com\/css2\?family=Inter/);
  assert.equal((css.match(/@import/g) || []).length, 1);
  assert.match(css, /--ink: #f2f4f8;/);
  assert.match(css, /--accent: #7aa2ff;/);
  assert.match(css, /\.t-h2 \{/);
  assert.equal(lookOf(css, night.bg)?.id, "night");
  assert.equal(lookOf(themeCss(), "#ffffff")?.id, "clear", "a new deck's theme is the Clear look");
  const spec = { type: "line", title: "On the path", labels: ["2016", "2026"], series: [{ name: "Walkers", values: [40, 640] }] };
  const html = `<h2 class="t-h2">More every year</h2>${drawTag('width="1600" height="700"', spec, {})}`;
  assert.match(html, /#152038/);
  const dark = chartsInLook(html, { ...chartLook(css, night.bg), slideW: 1920 });
  assert.doesNotMatch(dark, /#152038/, "the old dark words are gone");
  assert.match(dark, /#f4f6fb/, "light words on the dark slide");
  assert.match(dark, /width="1600" height="700"/, "the same size");
  assert.equal(chartsInLook(dark, { ...chartLook(css, night.bg), slideW: 1920 }), dark, "again: the same");
  assert.equal(chartsInLook("<p>No chart</p>", {}), "<p>No chart</p>");
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const api = async (method, p, b) => { const r = await fetch(S.url + p, { method, headers: b ? { "content-type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const theme = async (id) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/theme.css`, { cache: "no-store" })).text();

test("a look for the whole deck is one change: theme.css and the background, and one Undo puts both back", async () => {
  const id = (await api("POST", "/api/artifacts", { type: "slides", title: "Town talk" })).body.id;
  const was = await theme(id), paper = LOOKS.find((l) => l.id === "paper");
  const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "deck.theme", css: withLook(was, paper), undo: true }, { op: "deck.update", background: paper.bg, undo: true }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(await theme(id), /--accent: #b4532a;/);
  const back = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: undoOf(r.body.results) });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(await theme(id), was);
  const deck = await api("GET", `/api/artifacts/${id}/deck`);
  assert.notEqual(deck.body?.deck?.background ?? deck.body?.background, paper.bg);
  // a theme too big, or no text: refused
  assert.equal((await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "deck.theme", css: "x".repeat(210 * 1024) }] })).status, 400);
});

test("another layout for a slide with words: heading, words and picture to their places, marks and styles kept, nothing lost", async () => {
  const { relayout, layoutHtml } = await import("../viewer/slide-layouts.js");
  const t = layoutHtml("bullets", { title: "What we built", points: ["A paved path", "Lights every 40 metres", "Eleven benches"] })
    .replace("Lights every 40 metres", "Lights <b>every</b> 40 metres")
    .replace(">Eleven benches<", ' style="margin-left: 2.7em">Eleven benches<')
    .replace("</body>", `<img src="../assets/a.jpg" alt="The path" style="position: absolute; left: 594px; top: 103px; width: 1230px">\n<svg data-oa-chart="{}" style="position: absolute; left: 10px; top: 900px"></svg>\n</body>`);
  const words = (x) => slideWords(x);
  const pic = relayout(t, "image-caption");
  assert.match(pic, /<body class="slide layout-image-caption">\s*<img class="oa-image" src="..\/assets\/a.jpg" alt="The path">\s*<h2 class="t-h2"[^>]*>What we built<\/h2>\s*<div class="oa-col">/);
  assert.match(pic, /Lights <b>every<\/b> 40 metres/);
  assert.match(pic, /style="margin-left: 2.7em">Eleven benches/, "a bullet's level kept");
  assert.match(pic, /<svg data-oa-chart="\{\}" style="position: absolute; left: 10px; top: 900px"><\/svg>/, "a placed chart stays where it was");
  assert.deepEqual(words(pic), words(t));
  const cols = relayout(t, "two-columns");
  assert.match(cols, /<h3 class="t-h3" data-oa-placeholder="Left"><\/h3>/, "no heading for a column: its place stays empty, not a bullet in it");
  assert.deepEqual(words(cols), words(t));
  const back = relayout(pic, "bullets");
  assert.deepEqual(words(back), words(t));
  assert.match(back, /<img class="oa-image" src="..\/assets\/a.jpg" alt="The path">/, "the picture stays on the slide");
  // a slide of its own (no layout), and a blank one: everything stays
  const own = `<!doctype html><html><head></head><body class="slide"><div style="display:grid"><p>Kept whole</p></div><h2 class="t-h2">Title</h2></body></html>`;
  assert.match(relayout(own, "title"), /<h1 class="t-display" data-oa-placeholder="Presentation title">Title<\/h1>[\s\S]*<div style="display:grid"><p>Kept whole<\/p><\/div>/);
  assert.deepEqual(words(relayout(t, "blank")), words(t));
});

test("a chart's series follow the deck's colours: new ones and a new Look; picked colours stay; an old chart keeps its own until then", async () => {
  const { deckColours, seriesColours, PALETTE } = await import("../viewer/chart-draw.js");
  const { chartHtml } = await import("../viewer/slide-chart.js");
  const { drawCharts, chartTags } = await import("../viewer/chart-from.js");
  const fs = await import("node:fs");
  assert.deepEqual(deckColours("#3d6df2"), PALETTE, "a deck in the first look: as before");
  assert.equal(deckColours("#B4532A")[0], "#b4532a");
  assert.equal(deckColours("#b4532a").length, PALETTE.length);
  const paper = { ...chartLook(withLook(themeCss(), LOOKS.find((l) => l.id === "paper")), "#fbf8f2"), slideW: 1920 };
  assert.equal(paper.accent, "#b4532a");
  const spec = { type: "column", title: "Walkers", labels: ["2016", "2026"], series: [{ name: "Walkers", values: [40, 640] }] };
  assert.equal(seriesColours(spec, paper), null, "a chart from before: ours");
  assert.deepEqual(seriesColours({ ...spec, colours: ["#123456"] }, paper), ["#123456"]);
  assert.match(chartHtml({ ...spec, deck: true }, { x: 0, y: 0, w: 900, h: 500 }, paper), /#b4532a/);
  assert.doesNotMatch(chartHtml(spec, { x: 0, y: 0, w: 900, h: 500 }, paper), /#b4532a/);
  assert.doesNotMatch(chartHtml({ ...spec, deck: true, colours: ["#123456"] }, { x: 0, y: 0, w: 900, h: 500 }, paper), /#b4532a/, "picked by hand: stays");
  // an agent's new chart (an empty tag drawn): it follows the deck
  const drawn = await drawCharts(`<svg width="1600" height="700" data-oa-chart='${JSON.stringify(spec)}'></svg>`, { look: paper });
  assert.equal(chartTags(drawn.html)[0].spec.deck, true);
  assert.match(drawn.html, /#b4532a/);
  // a new Look: an old chart takes it from then on, one with its own colours keeps them
  const old = drawTag('width="1600" height="700"', spec, {}), own = drawTag('width="1600" height="700"', { ...spec, colours: ["#123456"] }, {});
  const looked = chartsInLook(old + own, paper);
  assert.equal(chartTags(looked)[0].spec.deck, true);
  assert.match(looked.slice(0, chartTags(looked)[0].end), /#b4532a/);
  assert.match(looked.slice(chartTags(looked)[1].at), /#123456/);
  assert.equal(chartTags(looked)[1].spec.deck, undefined);
  // PowerPoint out reads the same colours in the slide's frame
  const measure = fs.readFileSync(new URL("../viewer/measure.js", import.meta.url), "utf8");
  assert.deepEqual(JSON.parse(/var CHART_PALETTE = (\[[^\]]*\])/.exec(measure)[1].replace(/\s+/g, "")), PALETTE);
});

test("a link on a slide takes the deck's accent, unless it has a colour of its own: new decks, and an old one with a new Look", () => {
  const rule = /body\.slide a:not\(\[style\*="color"\]\):not\(\[style\*="color"\] a\) \{ color: var\(--accent\); \}/;
  assert.match(themeCss(), rule);
  const old = themeCss().replace(rule, "");
  assert.doesNotMatch(old, rule);
  const once = withLook(old, LOOKS[2]);
  assert.match(once, rule);
  assert.equal((withLook(once, LOOKS[3]).match(/body\.slide a:not/g) || []).length, 1);
});
