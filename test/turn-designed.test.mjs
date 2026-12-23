// A doc's deck is designed where its words ask for it (lib/turn-deck.mjs): a goal in one number and a few results
// each with its own figure are big numbers, a picture with a line or two about it is Image + caption, and the doc's own
// colour is the deck's accent. A doc without any of that comes out as before.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { deckOf, statsIn, figuresIn, docAccent } from "../lib/turn-deck.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { startServer } from "./helpers.mjs";

const blocksOf = (md) => { const d = parseDoc(md); return Array.isArray(d) ? d : d.blocks; };
const run = (md) => deckOf({ title: "Ride", parts: [{ title: "Ride", blocks: blocksOf(md) }], points: true, asset: (s) => s }).ops;
const layoutOf = (o) => /<body class="slide layout-([a-z-]+)/.exec(o.html)?.[1];
const titled = (ops, t) => ops.find((o) => new RegExp(`<h2[^>]*>${t}<`).test(o.html));
const section = (md) => { const b = blocksOf(md); return [b[0].inl, b.slice(1)]; };

test("figures: digits with what goes with them, not a day of a month or a year", () => {
  assert.deepEqual(figuresIn("€1,240 raised, 18% more, 3× faster, 74 km").map((f) => f.text), ["€1,240", "18%", "3×", "74 km"]);
  assert.deepEqual(figuresIn("Ride on 3 May 2027, or May 10").map((f) => f.text), []);
});

test("a goal in one number: big, in the accent colour, the sentence with it under it and the whole text in the notes", () => {
  const ops = run("# Ride\n\nWhy.\n\n## Goal\n\nSixty riders finish the loop on 3 May. That is twice last spring.\n");
  const g = titled(ops, "Goal");
  assert.equal(layoutOf(g), "numbers");
  assert.match(g.html, /<p class="t-display" style="color: var\(--accent\);[^"]*">60<\/p>/);
  assert.match(g.html, /<p class="t-lead">Riders finish the loop on 3 May<\/p>/);
  assert.equal(g.notes, "Sixty riders finish the loop on 3 May. That is twice last spring.");
  // only under a heading that names an aim, and only one figure
  assert.equal(statsIn(...section("## How\n\nSixty riders finish the loop.")), null);
  assert.equal(statsIn(...section("## Goal\n\n40 riders and 12 cars.")), null);
  assert.deepEqual(statsIn(...section("## Results\n\nChurn fell by 12% after the change.")), [{ figure: "12%", label: "Churn fell by 12% after the change", said: "Churn fell by 12% after the change." }]);
});

test("a short list where each item has a figure: big numbers, each with what it counts; steps with dates stay a list", () => {
  const ops = run("# Ride\n\nWhy.\n\n## So far\n\n- 42 riders signed up\n- 18% more women than last year\n- €1,240 raised for the lifeboat\n\n## Steps\n\n1. Open sign-up on 1 April\n2. Ride on 3 May\n");
  const s = titled(ops, "So far");
  assert.equal(layoutOf(s), "numbers");
  assert.deepEqual([...s.html.matchAll(/<p class="t-h1"[^>]*>([^<]*)<\/p>\s*<p class="t-lead">([^<]*)</g)].map((m) => [m[1], m[2]]),
    [["42", "Riders signed up"], ["18%", "More women than last year"], ["€1,240", "Raised for the lifeboat"]]);
  assert.match(s.notes, /^42 riders signed up\./);
  assert.equal(layoutOf(titled(ops, "Steps")), "bullets");
  // five items, or one without a figure: a list
  assert.equal(statsIn(...section("## So far\n\n- 1 a\n- 2 b\n- 3 c\n- 4 d\n- 5 e")), null);
  assert.equal(statsIn(...section("## So far\n\n- 42 riders\n- Good weather")), null);
});

test("one picture with a line or two about it: Image + caption; with more words it stays beside them", () => {
  const ops = run("# Ride\n\nWhy.\n\n## The route\n\n![The loop](assets/route.png)\n\nThe loop is 74 km, flat apart from the climb.\n\n## Long\n\n![The loop](assets/route.png)\n\n" + "A sentence about the ride that goes on. ".repeat(12) + "\n");
  const r = titled(ops, "The route");
  assert.equal(layoutOf(r), "image-caption");
  assert.match(r.html, /<img src="assets\/route\.png" alt="The loop" class="oa-image"[^>]*>\s*<h2 class="t-h2">The route<\/h2>\s*<p class="t-lead">The loop is 74 km, flat apart from the climb\.<\/p>/);
  assert.notEqual(layoutOf(titled(ops, "Long")), "image-caption");
});

test("a doc with nothing of that comes out as before: no big numbers, no picture layout, no accent", () => {
  const ops = run("# Group\n\nWe meet monthly.\n\n## How we pick\n\nEveryone brings one title.\n\n## What went well\n\n- People came back\n- New members felt welcome\n");
  assert.deepEqual(ops.map(layoutOf), ["title", "bullets", "bullets"]);
  assert.equal(deckOf({ title: "G", parts: [{ title: "G", blocks: blocksOf("# G\n\nx") }], points: true }).accent, null);
});

test("the doc's own colour: the one most of its coloured words are in, when it reads on white; never grey or pale", () => {
  const acc = (md) => docAccent([{ blocks: blocksOf(md) }]);
  assert.equal(acc("[Rain]{color=#0f766e} moves it. [Late]{color=#0f766e} too. [x]{color=#b91c1c}"), "#0f766e");
  assert.equal(acc("[pale]{color=#fde68a} and [grey]{color=#6b7280} and [hi]{bg=#fff3b0}"), null);
  assert.equal(acc("no colour at all"), null);
});

let S = null;
after(async () => { await S?.stop(); });
test("over HTTP: Turn into writes the doc's colour as the new deck's accent", async () => {
  S = await startServer({ watch: false, browser: null });
  const call = async (m, p, body) => (await fetch(S.url + p, { method: m, headers: { "content-type": "application/json", connection: "close" }, body: body && JSON.stringify(body) })).json();
  const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Ride" });
  const tab = (await call("GET", `/api/artifacts/${doc.id}/doc`)).tabs[0].id;
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown: "# Ride\n\nWhy.\n\n## Goal\n\nSixty riders finish.\n\n## Risks\n\n- [Rain]{color=#0f766e} moves the ride\n- Works on the road\n" });
  const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" });
  const theme = fs.readFileSync(path.join(S.app.store.rootOf(deck.id), "project", "theme.css"), "utf8");
  assert.match(theme, /--accent: #0f766e;/);
});
