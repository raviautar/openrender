// A dashboard made into a doc or slides: what the page's frame answered (viewer/dash-take.js) written as blocks, its
// drawings made anew from what is allowed, and the whole way through the server's own browser where there is one
// (skipped without Chrome, or with OPENRENDER_TEST_BROWSER=0). And what the menu offers, and the words it puts in the chat.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { pageParts, svgOf } from "../lib/turn-page.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { TARGETS, cantTurn, askWords } from "../viewer/turn-into.js";

let srv, T;
before(async () => { srv = await startServer({ watch: false }); T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs, sheets: srv.app.sheets, dash: srv.app.dash }); });
after(async () => { await srv?.stop(); });

const line = { t: "svg", a: { viewBox: "0 0 300 100" }, k: [{ t: "path", a: { d: "M0 9L9 0", stroke: "rgb(1, 2, 3)" } }, { t: "text", a: { x: "4", y: "9" }, k: ["Mon & Tue"] }] };
const taken = () => ({
  parts: [
    { title: null, blocks: [{ type: "h1", inl: [{ text: "Costs" }] }, { type: "p", inl: [{ text: "Up " }, { text: "12%", b: true }] }] },
    { title: "Hosting", blocks: [
      { type: "h2", inl: [{ text: "Hosting" }] }, { type: "shown", text: "Span\u0001Last 30 days" },
      { type: "figures", items: [{ value: "$25", label: "This month", sub: "against $19" }] },
      { type: "h3", inl: [{ text: "Per day" }] }, { type: "legend", items: [{ color: "rgb(9, 9, 9)", text: "Builds" }] },
      { type: "drawing", tree: line, w: 300, h: 100, alt: "" },
      { type: "table", rows: [[[{ text: "Day" }], [{ text: "Cost" }]], ...Array.from({ length: 30 }, (_, i) => [[{ text: `Day ${i + 1}` }], [{ text: `$${i}` }]])], right: [false, true] },
    ] },
    { title: "Mail", blocks: [{ type: "p", inl: [{ text: "Nothing yet." }] }] },
  ],
  left: ["the pickers and buttons"],
});

test("a dashboard into a doc: each tab a heading, figures as points, charts as pictures with their legend, the filters said", () => {
  const id = srv.app.store.create({ type: "data", title: "Costs" }).id;
  const r = T.turnInto(id, "doc", { page: taken() });
  const md = srv.app.docs.readTab(r.id, null).markdown;
  assert.match(md, /^Up \*\*12%\*\*/, "the doc's own title says Costs already");
  assert.match(md, /## Hosting\n\n_Span: Last 30 days_\n\n- This month: \*\*\$25\*\* \(against \$19\)/);
  assert.match(md, /### Per day\n\n!\[Per day\]\(assets\/chart-1\.svg\)/);
  assert.match(md, /\| Day 30 \| \$29 \|/);
  assert.match(md, /## Mail\n\nNothing yet\./);
  assert.match(md, /Still in the dashboard:\n\n- The pickers and buttons/);
  const svg = fs.readFileSync(path.join(srv.app.store.rootOf(r.id), "assets", "chart-1.svg"), "utf8");
  assert.match(svg, />Builds<\/text>/);
  assert.match(svg, /Mon &amp; Tue/);
});

test("a dashboard into slides: figures as cards, a long table cut and said so", () => {
  const id = srv.app.store.create({ type: "data", title: "Costs" }).id;
  const r = T.turnInto(id, "slides", { page: taken() });
  const { deck } = srv.app.store.readDeck(r.id);
  const all = deck.slides.map((s) => fs.readFileSync(srv.app.store.slideFile(r.id, s.file), "utf8")).join("\n");
  assert.match(all, /<h1 class="t-display">Costs<\/h1>/);
  assert.match(all, />\$25<\/p>/);
  assert.match(all, /<svg[^>]*role="img" aria-label="Per day"/);
  assert.match(all, /Day 10/);
  assert.doesNotMatch(all, /Day 11/);
  assert.match(all, /The first 10 of 30 rows\./);
  assert.deepEqual(r.left, ["the pickers and buttons", "20 more rows of “Per day”: the slide has the first 10 of 30"]);
});

test("a drawing is written anew: no scripts, handlers, outside links or styles, and ids of its own", () => {
  const { svg } = svgOf({ w: 100, h: 50, alt: "x", tree: { t: "svg", a: { onload: "hit()", viewBox: '0 0 9 9"><script>' }, k: [
    { t: "script", k: ["hit()"] }, { t: "foreignObject", k: [{ t: "p", k: ["x"] }] }, { t: "image", a: { href: "https://example.com/x.png" } },
    { t: "use", a: { href: "https://example.com/x.svg#a" } }, { t: "use", a: { href: "#a" } },
    { t: "rect", a: { id: "a", fill: 'url("#g")', stroke: "url(https://example.com/p)", style: "background:url(x)", onclick: "hit()" } },
    { t: "text", k: ["</text><script>hit()</script>"] },
  ] } }, "d1-");
  assert.doesNotMatch(svg, /<script|foreignObject|<image|example\.com|style=|onload|onclick/);
  assert.match(svg, /<use href="#d1-a"><\/use><rect id="d1-a" fill="url\(#d1-g\)"><\/rect>/);
});

test("a frame that answers nonsense makes nothing and breaks nothing", () => {
  const opts = { title: "T", to: "doc", svgFile: () => "x", picture: () => null };
  const odd = [null, 3, { type: "table" }, { type: "table", rows: [null] }, { type: "legend" }, { type: "figures", items: [null] }, { type: "nope" }, { type: "p", inl: [{ text: 5 }] }];
  for (const page of [{}, { parts: [{ blocks: "x" }] }, { parts: [{ blocks: odd }], left: "x" }]) assert.ok(Array.isArray(pageParts(page, opts).blocks));
  const id = srv.app.store.create({ type: "data", title: "Empty" }).id, n = srv.app.store.list().length;
  assert.throws(() => T.turnInto(id, "doc", { page: { parts: [] } }), /shows nothing yet/);
  assert.equal(srv.app.store.list().length, n);
});

test("what the menu and the tools name is what can be made", () => {
  for (const [type, list] of Object.entries(TARGETS)) for (const to of list) {
    assert.equal(cantTurn(type, to), null);
    assert.match(askWords(type, to), /as a new render[\s\S]*Don't change (these slides|this one)/);
    // there is a maker for it: an empty one is refused for being empty, not for its type
    const id = srv.app.store.create({ type }).id;
    assert.throws(() => T.turnInto(id, to, {}), /empty|no slides|nothing yet/);
  }
  assert.match(cantTurn("design", "doc"), /A design can't be turned into anything yet\. What can: slides into a doc or a design/);
});

const PAGE = `<h1>Load</h1>
<div role="tablist"><button role="tab" aria-selected="true" aria-controls="a">Runs</button><button role="tab" aria-controls="b">Swims</button></div>
<div id="a" role="tabpanel"><h3>Per week</h3><p><span style="display:inline-block;width:10px;height:10px;background:#f00"></span> Km</p><div data-draw="c"></div></div>
<div id="b" role="tabpanel" hidden><p data-draw="who"></p></div>
<script>
for (const t of document.querySelectorAll('[role=tab]')) t.onclick = () => { for (const p of document.querySelectorAll('[role=tabpanel]')) p.hidden = p.id !== t.getAttribute('aria-controls'); };
dash.draw('c', (el) => { el.innerHTML = '<svg width="300" height="120"><rect x="10" y="10" width="40" height="90" style="fill:var(--dash-chart-1)"></rect></svg>'; });
dash.draw('who', (el) => { el.textContent = 'Swims of ' + dash.params().who; });
</script>`;

test("through the server's own browser: tabs, a chart with its legend, a filter given", { skip: process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !findBrowser() ? "no Chrome here" : false }, async () => {
  const s = await startServer({ watch: false, browser: undefined });
  try {
    const id = s.app.store.create({ type: "data", title: "Load" }).id;
    s.app.dash.write(id, [{ op: "set", path: "dash/params", data: { who: "Ann" } }, { op: "set", path: "files/index.html", data: { text: PAGE } }]);
    const res = await fetch(`${s.url}/api/artifacts/${id}/turn-into`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "doc", params: { who: "Ben" } }) });
    const r = await res.json();
    assert.equal(res.status, 201, r.error);
    const md = s.app.docs.readTab(r.id, null).markdown;
    assert.match(md, /## Runs\n\n### Per week\n\n!\[Per week\]\(assets\/chart-1\.svg\)[\s\S]*## Swims\n\nSwims of Ben/);
    const svg = fs.readFileSync(path.join(s.app.store.rootOf(r.id), "assets", "chart-1.svg"), "utf8");
    assert.match(svg, />Km<\/text>[\s\S]*<rect x="10" y="10" width="40" height="90" fill="rgb\(/);
  } finally { await s.stop(); }
});
