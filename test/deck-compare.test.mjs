// Two versions of a deck compared, as the version history marks them: slides new, gone, moved (one moved is one, not
// every slide after it) and changed, notes too; on a changed slide which words and which boxes. 120 slides at once.
// Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareDecks, deckMarks, deckWords, compareSlides, slideTitle, slideWords } from "../viewer/deck-compare.js";

const deck = (ids, hashes = {}, notes = {}) => ({ deck: { slides: ids.map((id) => ({ id, file: `slides/${id}.html`, notes: notes[id] || "" })) }, hashes: Object.fromEntries(ids.map((id) => [`slides/${id}.html`, hashes[id] || `h-${id}`])) });

test("slides new, gone, moved and changed; one moved slide is one", () => {
  const a = deck(["a", "b", "c", "d", "e"]);
  const b = deck(["a", "c", "d", "b", "f", "e"], { d: "h-d2" }, { e: "Say it slowly" });
  const c = compareDecks(a, b);
  assert.equal(c.said, "slide 5 is new, slide 4 has moved, slide 3 has changed, the notes of slide 6 have changed");
  assert.equal(deckWords(c.which, new Map([["new 5", "Open at seven, not eight"]])).split(",").slice(0, 2).join(","), "slide 5 “Open at seven, not eight” is new");
  assert.deepEqual([...c.slides].filter(([, x]) => x.kind !== "same").map(([k, x]) => `${k}:${x.kind}`), ["d:changed", "b:moved", "f:new"]);
  const n = deckMarks(c, a, b, "newer");
  assert.deepEqual([...n.files], [["slides/d.html", "changed"], ["slides/b.html", "moved"], ["slides/f.html", "new"], ["slides/e.html", "changed"]]);
  const g = compareDecks(deck(["a", "b", "c"]), deck(["a", "c"]));
  assert.equal(g.said, "slide 2 is gone");
  assert.deepEqual([...deckMarks(g, deck(["a", "b", "c"]), deck(["a", "c"]), "newer").gaps], [[1, { kind: "gone", n: 1 }]]);
  // the older side: the gone slide is marked there, the new one is a gap
  const o = deckMarks(c, a, b, "older");
  assert.deepEqual([...o.gaps], [[4, { kind: "new", n: 1 }]]);
  assert.equal(o.files.get("slides/b.html"), "moved");
});

test("on a slide: the words that changed, a box put in, one taken out, one moved", () => {
  const head = `<!doctype html><html><head><link rel="stylesheet" href="./theme.css"></head><body class="slide">`;
  const was = `${head}<h1 class="t-h1">Q3 sales</h1><p class="t-body">Up 4 percent</p><div data-oa-shape="rect" style="position:absolute;left:100px;top:40px;width:200px;height:80px"></div><p class="t-small">Draft</p></body></html>`;
  const now = `${head}<h1 class="t-h1">Q4 sales</h1><p class="t-body">Up 4 percent</p><div data-oa-shape="rect" style="position:absolute;left:300px;top:40px;width:200px;height:80px"></div><img data-oa-image src="../assets/chart.png" style="position:absolute;left:0;top:0;width:10px;height:10px"></body></html>`;
  const list = compareSlides(was, now);
  assert.deepEqual(list.map((x) => `${x.kind} ${x.name}`), ["words Heading", "moved Shape", "gone Text “Draft”", "new Picture"]);
  assert.equal(slideWords(list), "Heading “Q3 sales” is now “Q4 sales”; Shape moved or resized; Text “Draft” taken out; Picture put in");
  assert.ok(Array.isArray(list[0].pathNew));
  // a slide's title: its heading wherever it stands, else its first words
  assert.equal(slideTitle(`${head}<p class="t-small">Draft</p><h1 class="t-h1">Q4  sales</h1></body></html>`), "Q4 sales");
  assert.equal(slideTitle(`${head}<p>Only this</p></body></html>`), "Only this");
  assert.equal(slideTitle(`${head}</body></html>`), "");
});

test("120 slides, a few changed: compared at once", () => {
  const ids = Array.from({ length: 120 }, (_, k) => `s${k}`);
  const b = [...ids]; b.splice(10, 1); b.splice(60, 0, "new1"); [b[30], b[31]] = [b[31], b[30]];
  const t0 = performance.now();
  const c = compareDecks(deck(ids), deck(b, { s5: "x", s90: "y" }));
  deckMarks(c, deck(ids), deck(b), "newer");
  const ms = performance.now() - t0;
  assert.ok(ms < 50, `${Math.round(ms)} ms`);
  assert.equal(c.said, "slide 61 is new, slide 11 is gone, slide 31 has moved, slides 6 and 91 have changed");
  assert.equal(compareDecks(deck(["a"]), deck(["a", "b", "c", "d"])).said, "slides 2, 3 and 4 are new");
  assert.equal(compareDecks(deck(["a"]), deck(["a", "b", "c", "d", "e", "f"])).said, "5 slides are new");
  assert.equal(compareDecks(deck(["a"]), deck(["a"])).said, "no slide changed");
});
