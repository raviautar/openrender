// A doc made into slides: a slide per heading, long text cut with the whole of it in the notes, tables over several
// slides, pictures copied, checks and footnotes, and nothing lost.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";

let srv, T;
before(async () => { srv = await startServer({ watch: false }); T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs }); });
after(async () => { await srv?.stop(); });

function deckOfDoc(md, title = "Plan") {
  const id = srv.app.store.create({ type: "doc", title }).id;
  srv.app.docs.writeTab(id, null, md);
  const r = T.turnInto(id, "slides");
  const { deck } = srv.app.store.readDeck(r.id);
  return { id, r, slides: deck.slides.map((s) => ({ ...s, html: fs.readFileSync(srv.app.store.slideFile(r.id, s.file), "utf8") })) };
}

test("a doc into slides: the title and its first line, then a slide per heading", () => {
  const md = "# Autumn plan\n\nWhat we do until December.\n\n## Goals\n\n- Ship the app\n- Hire **two** people\n\n## Risks\n\nThe budget is tight.\n";
  const { id, r, slides } = deckOfDoc(md);
  assert.equal(r.title, "Plan (slides)");
  assert.match(slides[0].html, /<h1 class="t-display">Autumn plan<\/h1>[\s\S]*What we do until December\./);
  assert.deepEqual(slides.map((s) => /<h[12][^>]*>(.*?)<\/h[12]>/.exec(s.html)[1]), ["Autumn plan", "Goals", "Risks"]);
  assert.match(slides[1].html, /Hire <b>two<\/b> people/);
  assert.equal(srv.app.docs.readTab(id, null).markdown, md, "the doc is as it was");
});

test("a doc into slides: a long point is cut on the slide and whole in the notes", () => {
  const long = "We will move the whole archive to the new building before the winter starts, because the old roof leaks. " + "It takes several weeks and everyone has to help with the boxes, the shelves and the labels, which nobody likes. ".repeat(3);
  const { slides } = deckOfDoc(`# Move\n\n## Why\n\n- ${long}\n- Short one\n`);
  const s = slides.find((x) => /Why/.test(x.html));
  assert.ok(!s.html.includes(long.trim()));
  assert.ok(s.html.includes("We will move the whole archive"));
  assert.ok(s.notes.replace(/\s+/g, " ").includes(long.trim().replace(/\s+/g, " ").slice(0, 300)));
});

test("a doc into slides: a long table keeps its header on every slide and every row, numbers to the right", () => {
  const rows = Array.from({ length: 40 }, (_, i) => `| Item ${i + 1} | ${100 + i} |`).join("\n");
  const { slides } = deckOfDoc(`# Stock\n\n## List\n\n| Name | Count |\n| --- | --- |\n${rows}\n`);
  const tables = slides.filter((s) => /<table/.test(s.html));
  assert.ok(tables.length >= 2);
  for (const t of tables) assert.match(t.html, /<th>Name<\/th><th style="text-align: right">Count<\/th>/);
  const all = tables.map((t) => t.html).join("");
  for (let i = 1; i <= 40; i++) assert.ok(all.includes(`<td>Item ${i}</td>`), `row ${i}`);
});

test("a doc into slides: a picture of the doc is copied into the deck", () => {
  const id = srv.app.store.create({ type: "doc", title: "Trip" }).id;
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  fs.mkdirSync(path.join(srv.app.store.rootOf(id), "assets"), { recursive: true });
  fs.writeFileSync(path.join(srv.app.store.rootOf(id), "assets", "map.png"), png);
  srv.app.docs.writeTab(id, null, "# Trip\n\n## Route\n\n![The map](assets/map.png)\n");
  const r = T.turnInto(id, "slides");
  assert.deepEqual(fs.readFileSync(path.join(srv.app.store.rootOf(r.id), "assets", "map.png")), png);
  const { deck } = srv.app.store.readDeck(r.id);
  assert.ok(deck.slides.some((s) => /<img src="\.\.\/assets\/map\.png" alt="The map"/.test(fs.readFileSync(srv.app.store.slideFile(r.id, s.file), "utf8"))));
});

test("slides made into a doc made from slides are named once", () => {
  const { r } = deckOfDoc("# A\n\n## B\n\nWords.\n", "Notes");
  assert.equal(T.turnInto(r.id, "doc").title, "Notes (doc)");
});

test("a doc into slides: its charts are drawn with their numbers in the notes, its diagrams are the pictures made before", () => {
  const chart = "```chart\ntype: bar\ntitle: Sales\ncaption: In euros\n\nMonth,Bread\nJan,12\nFeb,late\nMar,15\n```";
  const id = srv.app.store.create({ type: "doc", title: "Bakery" }).id;
  srv.app.docs.writeTab(id, null, `# Bakery\n\n[[pending: the numbers]]\n\n## Sales\n\n${chart}\n\n## How\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n\n## Empty\n\n\`\`\`chart\ntype: pie\n\nWho,What\na,b\n\`\`\`\n`);
  const of = (diagrams) => {
    const r = T.turnInto(id, "slides", { diagrams });
    return { r, slides: srv.app.store.readDeck(r.id).deck.slides.map((s) => ({ ...s, html: fs.readFileSync(srv.app.store.slideFile(r.id, s.file), "utf8") })) };
  };
  const { r, slides } = of(new Map([["flowchart LR\n  A --> B", { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"></svg>', w: 200, h: 80 }]]));
  assert.deepEqual(r.left, ["a part not written yet, “the numbers”"]);
  const sales = slides.find((s) => /<h2[^>]*>Sales</.test(s.html));
  assert.match(sales.html, /<svg[^>]*aria-label="Column chart: Sales\./);
  assert.equal(sales.html.replace(/aria-label="[^"]*"/g, "").match(/Sales/g).length, 1, "the heading's name isn't in the chart again");
  assert.match(sales.html, /In euros/);
  assert.match(sales.notes, /Jan, 12[\s\S]*Not in the picture: Feb, Bread: late\./);
  const how = slides.find((s) => /<h2[^>]*>How</.test(s.html)), src = /<img src="\.\.\/(assets\/diagram-[0-9a-f]+\.svg)"/.exec(how.html);
  assert.ok(fs.existsSync(path.join(srv.app.store.rootOf(r.id), src[1])));
  assert.match(how.notes, /A --> B/);
  assert.match(slides.find((s) => /<h2[^>]*>Empty</.test(s.html)).html, /<table[\s\S]*Who[\s\S]*What/, "a chart without numbers is its table");
  const bare = of(null);
  assert.match(bare.slides.find((s) => /<h2[^>]*>How</.test(s.html)).html, /A --(&gt;|>) B/);
  assert.match(bare.r.left[1], /^the drawing of a diagram, “.*”: the slide has its code$/);
});

test("a doc into slides: its words cut to points, a list in a sentence a point each, the whole text in the notes, as large as the fullest slide lets them be", () => {
  const md = [
    "# Corner shop", "",
    "## Why", "", "The first shop sells out by noon. Half the queue walks twenty minutes. A second shop cuts that to five.", "",
    "## Costs", "", "Rent 2,400, two bakers 9,800, flour and the rest 8,600, power 900. Fit-out once: 48,000.", "",
    "## Before you come", "", "If you cannot come, tell us by six the day before, so we can find someone else. Park on Mill Lane, not in front of the doors, because the van needs the space.", "",
    "## Ask", "", "A yes from the partners by Friday, and a loan for the fit-out.", "",
  ].join("\n");
  const { r, slides } = deckOfDoc(md);
  const pts = (s) => [...s.html.matchAll(/<p class="t-lead oa-bullet"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]);
  const at = (name) => slides.find((s) => s.html.includes(`>${name}</h2>`));
  assert.deepEqual(pts(at("Why")), ["The first shop sells out by noon", "Half the queue walks twenty minutes", "A second shop cuts that to five"]);
  assert.deepEqual(pts(at("Costs")), ["Rent 2,400", "Two bakers 9,800", "Flour and the rest 8,600", "Power 900", "Fit-out once: 48,000"]);
  // Clauses are no list: each sentence stays one point.
  assert.deepEqual(pts(at("Before you come")), ["If you cannot come, tell us by six the day before, so we can find someone else", "Park on Mill Lane, not in front of the doors, because the van needs the space"]);
  // One sentence reads as it is.
  assert.match(at("Ask").html, /<p class="t-lead"[^>]*>A yes from the partners by Friday, and a loan for the fit-out\.<\/p>/);
  // The whole text is in each slide's notes, and the agent hears so.
  assert.equal(at("Costs").notes, "Rent 2,400, two bakers 9,800, flour and the rest 8,600, power 900. Fit-out once: 48,000.");
  assert.equal(at("Why").notes, "The first shop sells out by noon. Half the queue walks twenty minutes. A second shop cuts that to five.");
  assert.ok(r.left.some((t) => /cut to points: each slide's speaker notes have the whole text/.test(t)));
  // One size on every slide of points, larger than a paragraph's.
  const sizes = new Set(slides.slice(1).map((s) => /font-size: (\d+)px/.exec(s.html)?.[1]));
  assert.deepEqual([...sizes], ["56"]);
});

test("a doc into slides: a table stays whole on one slide, larger when short and in smaller print when long", () => {
  const row = (i) => `| Item ${i} | ${i * 10} | ${i * 12} |`;
  const short = ["| Line | Q2 | Q3 |", "| --- | --- | --- |", ...[1, 2, 3, 4].map(row)].join("\n");
  const long = ["| Line | Q2 | Q3 |", "| --- | --- | --- |", ...Array.from({ length: 16 }, (_, i) => row(i + 1))].join("\n");
  const { slides } = deckOfDoc(`# Sales\n\n## Short\n\n${short}\n\n## Long\n\n${long}\n`);
  const of = (name) => slides.filter((s) => s.html.includes(`>${name}</h2>`));
  assert.equal(of("Short").length, 1);
  assert.match(of("Short")[0].html, /<table class="oa-table" style="font-size: 40px/);
  assert.equal(of("Long").length, 1, "16 rows on one slide, in smaller print");
  assert.match(of("Long")[0].html, /font-size: (1[68]|2[02])px/);
  assert.equal((of("Long")[0].html.match(/<td>Item/g) || []).length, 16);
});
