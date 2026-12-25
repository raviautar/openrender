// A dashboard made into slides somebody can show (lib/turn-page.mjs, lib/turn-deck.mjs): cards stay whole and beside
// each other, lines stay lines, headings stay with what they stand over, charts fill their slide, long tables are cut
// and say so, and what isn't there as it was is named. The last test goes through the server's own browser, for what
// viewer/dash-take.js reads off a page (skipped without Chrome, or with OPENRENDER_TEST_BROWSER=0).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { isHint, totalIn, svgOf } from "../lib/turn-page.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

let srv;
before(async () => { srv = await startServer({ watch: false }); });
after(async () => { await srv?.stop(); });

const p = (text) => ({ type: "p", inl: [{ text }] });
const h = (n, text) => ({ type: `h${n}`, inl: [{ text }] });
const end = (level) => ({ type: "end", level });
const table = (n, cols = ["Order", "Value"]) => ({ type: "table", rows: [cols.map((text) => [{ text }]), ...Array.from({ length: n }, (_, i) => cols.map((c, j) => [{ text: j ? `€${i + 1}` : `Row ${i + 1}.` }]))], right: cols.map((_, j) => j > 0) });
const chart = (w, height, alt = "") => ({ type: "drawing", w, h: height, alt, tree: { t: "svg", a: { viewBox: `0 0 ${w} ${height}` }, k: [{ t: "rect", a: { x: "1", y: "1", width: "9", height: "9", fill: "rgb(1, 2, 3)" } }, { t: "text", a: { x: "4", y: "9", "font-size": "11px" }, k: ["Jan"] }] } });
const month = (name, value, more = "") => [h(3, name), { type: "figures", items: [{ value, label: "", sub: "" }] }, p(`${value} below an average month`), p(`Fewer orders came in, against 110 in an average month.${more}`), { type: "pairs", rows: [["Number of orders", `-${value}`], ["Returns", "+€1.4k"]] }];

// The slides of a page, as {title, over, text (a line per element), html, notes, skip}.
function slidesOf(blocks, { to = "slides", left = [] } = {}) {
  const T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs, sheets: srv.app.sheets, dash: srv.app.dash });
  const id = srv.app.store.create({ type: "data", title: "Orders" }).id;
  const r = T.turnInto(id, to, { page: { parts: [{ title: null, blocks }], left } });
  if (to === "doc") return { left: r.left, md: srv.app.docs.readTab(r.id, null).markdown };
  return { left: r.left, slides: read(srv, r.id) };
}
function read(s, id) {
  return s.app.store.readDeck(id).deck.slides.map((x) => {
    const html = fs.readFileSync(s.app.store.slideFile(id, x.file), "utf8");
    const words = (t) => t.replace(/<(style|script)[\s\S]*?<\/\1>/g, "").replace(/<\/?(b|i|code|a)\b[^>]*>/g, "").replace(/<[^>]+>/g, "\n").replace(/\n\s*/g, "\n").trim();
    return { html, notes: x.notes || "", skip: !!x.skip, title: words(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/.exec(html)?.[1] || ""), over: /t-eyebrow">([^<]*)/.exec(html)?.[1] || "", text: words(html.slice(html.indexOf("<body"))) };
  });
}

test("a row of cards is one slide, each card whole, and what's under the row goes with it", () => {
  const { slides } = slidesOf([h(1, "Orders"), h(2, "Worst months"), p("The three with the least revenue."),
    { type: "set", cards: [month("Feb", "€32.0k", " Also, the average order was smaller and more of them came back."), month("Jan", "€33.2k"), month("Oct", "€45.5k")] }, p("The file can't say why."), end(2), h(2, "Other"), p("x")]);
  const worst = slides.filter((s) => s.title === "Worst months");
  assert.equal(worst.length, 1);
  assert.match(worst[0].html, /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(worst[0].text, /The three with the least revenue\.[\s\S]*Feb\n€32\.0k\n€32\.0k below an average month\nFewer orders[^\n]*came back\.\nNumber of orders\n-€32\.0k\nReturns\n\+€1\.4k\nJan\n[\s\S]*Oct\n[\s\S]*The file can't say why\./);
  assert.equal(slides.filter((s) => !s.skip).length, 3);
});

test("cards that are too much for one slide are shared out, none of them cut in two", () => {
  const long = " It says a good deal more about what went on that month, with the orders, the prices and the returns each in a sentence of their own.".repeat(5);
  const names = ["Jan", "Feb", "Mar", "Apr", "May"];
  const { slides } = slidesOf([h(1, "Orders"), h(2, "Months"), { type: "set", cards: names.map((n, i) => month(n, `€${i + 1}0.0k`, long)) }]);
  const own = slides.filter((s) => s.title === "Months");
  assert.ok(own.length > 1 && own.length < 5, `${own.length} slides`);
  names.forEach((n, i) => {
    const on = own.filter((s) => s.text.includes(`\n${n}\n`));
    assert.equal(on.length, 1, n);
    assert.ok(on[0].text.includes(`\n€${i + 1}0.0k\n`) && on[0].text.includes(`\n-€${i + 1}0.0k`), `${n} is whole`);
  });
});

test("the lines of a figure's card stay lines, on a slide and in a doc", () => {
  const page = [h(1, "Orders"), { type: "name", text: "Headline figures" }, { type: "figures", items: [{ value: "1,400", label: "Orders", sub: "114 of them returned\nNov 2026: 152" }, { value: "8%", label: "Rate", sub: "" }] }, end(2), h(2, "More"), p("x"), h(2, "Last"), p("y")];
  const s = slidesOf(page).slides[1];
  assert.equal(s.title, "Headline figures");
  assert.match(s.text, /114 of them returned\nNov 2026: 152/);
  assert.match(slidesOf(page, { to: "doc" }).md, /- Orders: \*\*1,400\*\* \(114 of them returned; Nov 2026: 152\)/);
});

test("a legend keeps its colours however they are written, and takes nothing but a colour", () => {
  const keys = (color) => /<rect x="0"[^>]*fill="([^"]*)"/.exec(svgOf(chart(300, 100), "d1-", [{ text: "Returned", color }]).svg)[1];
  for (const c of ["rgb(197, 215, 247)", "rgba(1, 2, 3, 0.5)", "color(srgb 0.771608 0.841882 0.970353)", "oklch(0.7 0.1 250 / 0.4)", "lab(52.2% 40 59.9)", "#abc"]) assert.equal(keys(c), c);
  for (const c of ["url(https://example.com/x)", "red\" onload=\"hit()", "color(srgb 1 0 0);x", null]) assert.equal(keys(c), "#8a96b0");
  const { slides } = slidesOf([h(1, "Orders"), h(2, "Key"), { type: "legend", items: [{ text: "Kept", color: "rgb(1, 2, 3)" }] }, p("Words."), p("More words.")]);
  assert.match(slides[1].html, /background: rgb\(1, 2, 3\);"><\/span>Kept/);
});

const byMonth = () => [h(1, "Orders"), h(2, "By month"), h(3, "Revenue"), chart(800, 260, "Revenue"),
  { type: "set", cards: ["Orders in", "Average order", "Return rate"].map((n) => [h(3, n), chart(257, 120, n)]) }, end(3),
  table(12, ["Month", "Revenue"]), p("Dec is not complete."), end(2), h(2, "Notes"), p("x")];

test("a heading belongs to what it stands over: after its card comes the section's own again", () => {
  const { slides } = slidesOf(byMonth());
  const t = slides.find((s) => /<table/.test(s.html));
  assert.equal(t.title, "By month");
  assert.equal(t.over, "");
  assert.match(t.text, /Row 12\.[\s\S]*Dec is not complete\./, "twelve rows fit, and the line under them stays");
  assert.deepEqual(slides.map((s) => s.title), ["Orders", "Revenue", "By month", "By month", "Notes"]);
  assert.equal(slides[1].over, "By month");
  const { md } = slidesOf(byMonth(), { to: "doc" });
  assert.match(md, /### Return rate\n\n!\[Return rate\]\([^)]*\)\n\n### By month\n\n\| Month/);
});

test("small charts of one row are one slide, as large as it allows, and a small one alone fills its slide", () => {
  const { slides } = slidesOf(byMonth());
  const minis = slides[2], sizes = [...minis.html.matchAll(/<svg width="(\d+)" height="(\d+)" role="img"/g)].map((m) => Number(m[1]));
  assert.equal(sizes.length, 3);
  assert.ok(sizes.every((w) => w > 440), sizes.join(" "));
  assert.match(minis.text, /Orders in\n[\s\S]*Average order\n[\s\S]*Return rate/);
  const one = slidesOf([h(1, "Orders"), h(2, "Rate"), chart(257, 120, "Rate"), h(2, "Other"), p("x")]).slides[1];
  const [, w, high] = /<svg width="(\d+)" height="(\d+)"/.exec(one.html).map(Number);
  assert.ok(w > 900 && w <= 1664 && high <= 780, `${w} x ${high}`);
  // two large ones would be small print beside each other: a slide each, under their own names
  const two = slidesOf([h(1, "Orders"), h(2, "Both"), { type: "set", cards: ["A", "B", "C", "D"].map((n) => [h(3, n), chart(1400, 500, n)]) }]).slides;
  assert.deepEqual(two.slice(1).map((s) => s.title), ["A", "B", "C", "D"]);
});

test("small tables of one row stand beside each other, no row broken over two lines", () => {
  const { slides } = slidesOf([h(1, "Orders"), h(2, "By region and product"), { type: "set", cards: [[table(4, ["Region", "Revenue", "Orders"])], [table(5, ["Product", "Revenue", "Orders"])]] }]);
  assert.equal(slides.length, 2);
  assert.equal(slides[1].html.match(/<table/g).length, 2);
  assert.match(slides[1].html, /td \{ white-space: nowrap; \}/);
});

test("what to do on the page stays there, and words that only sound like it don't", () => {
  for (const t of ["Search to reach the others.", "Click a bar for its orders.", "Hover over the chart for details.", "Use the filters above to narrow this down.", "Pick a region to see its orders."]) assert.ok(isHint(t), t);
  for (const t of ["Search traffic is up.", "Search traffic continues to show growth.", "Choose a supplier before March.", "Filter coffee and tea lines grew 12%.", "Change the supplier to get lower prices.", "Press coverage doubled."]) assert.ok(!isHint(t), t);
  const { slides, left } = slidesOf([h(1, "Orders"), h(2, "Biggest"), p("By value. Click a row to see the order."), table(3)]);
  assert.match(slides[1].text, /By value\.\n/);
  assert.ok(slides.every((s) => s.skip || !/Click a row/.test(s.text)));
  assert.deepEqual(left, ["what to do on the page (“Click a row to see the order.”)"]);
});

test("a long table shows its first rows and how many there are in all, as the page counts them", () => {
  assert.deepEqual(totalIn("The 25 biggest of 1,400 orders.", 25), { all: 1400, of: "orders" });
  assert.deepEqual(totalIn("Showing 1–25 of 1,400", 25), { all: 1400, of: "rows" });
  assert.deepEqual(totalIn("1,400 orders.", 25), { all: 1400, of: "orders" });
  assert.equal(totalIn("12 of 40 came back.", 25), null);
  const page = (words) => [h(1, "Orders"), h(2, "Biggest"), p("By value."), p(words), table(25)];
  const a = slidesOf(page("The 25 biggest of 1,400 orders. Search to reach the others."));
  assert.match(a.slides[1].text, /Row 10\.\n/);
  assert.doesNotMatch(a.slides[1].text, /Row 11\.|25 biggest|Search to/);
  assert.match(a.slides[1].text, /The first 10 of 1,400 orders\./);
  assert.equal(a.slides.filter((s) => !s.skip).length, 2);
  assert.ok(a.left.includes("1,390 more orders of “Biggest”: the slide has the first 10 of 1,400, the dashboard itself shows 25"), a.left.join("\n"));
  const b = slidesOf(page("The highest first."));
  assert.match(b.slides[1].text, /The highest first\.[\s\S]*The first 10 of 25 rows\./);
  const { md } = slidesOf(page("The 25 biggest of 1,400 orders."), { to: "doc" });
  assert.match(md, /The 25 biggest of 1,400 orders\.[\s\S]*\| Row 25\. \| €25 \|/, "a doc has them all");
});

test("words moved to the speaker notes are named, and a list of terms is a point each", () => {
  const rest = " The gap is split into how many orders came in, how big they were, and how much of it all came back to the shop in the end. A month the file does not cover to its last day is left out of this.";
  const { slides, left } = slidesOf([h(1, "Orders"), h(2, "Worst months"), p(`The three months with the least revenue, each against an average one.${rest}`), table(3), h(2, "Terms"),
    p("Order value: units times price. Revenue: order value, less what came back. Return rate: returned orders, where the file says yes or no. A single order is in whole euros.")], { left: ["the pickers and buttons"] });
  assert.match(slides[1].notes, /left out of this/);
  assert.deepEqual(left, ["the pickers and buttons", "part of the words on “Worst months”: all of it is in the speaker notes"]);
  assert.match(slides.at(-1).text, /part of the words on “Worst months”/i);
  assert.equal(slides[2].html.match(/oa-bullet/g).length, 4);
  assert.match(slides[2].html, /<b>Return rate:<\/b> returned orders, where the file says yes or no\./);
});

test("a set that answers nonsense is opened up or left out, and breaks nothing", () => {
  const odd = [{ type: "set" }, { type: "set", cards: "x" }, { type: "set", cards: [null, 3, []] }, { type: "set", cards: [[p("Only words.")], [table(2), table(2)]] }, { type: "pairs", rows: [null, "x", [1]] }, end("x"), { type: "name" }, { type: "figures", items: [{ value: "9" }] }, { type: "table", rows: [null] }];
  const { slides } = slidesOf([h(1, "Orders"), h(2, "Odd"), ...odd]);
  assert.match(slides.map((s) => s.text).join("\n"), /Only words\./);
  assert.match(slidesOf([h(1, "Orders"), h(2, "Odd"), ...odd], { to: "doc" }).md, /Only words\./);
});

const PAGE = `<style>
.row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px } .kpi { display: grid; grid-template-columns: 1fr 1fr; gap: 12px }
.card { border: 1px solid #ccc; padding: 12px } .big { font-size: 32px } .key { display: inline-block; width: 10px; height: 10px } h3, p, dl, dd { margin: 0 }
.b { display: flex; gap: 8px } .b i { display: block; height: 14px; background: oklch(0.6 0.15 250) }
</style>
<h1>Orders</h1><p>A good year.</p>
<section class="kpi" aria-label="Headline figures"><div class="card"><h3>Orders</h3><div class="big">1,400</div><p>114 of them returned</p><p>Nov 2026: <span>152</span>, up</p></div><div class="card"><h3>Rate</h3><div class="big">8.3%</div><p>came back</p><p>Nov 2026: 10.7%</p></div></section>
<section><h2>By month</h2>
<div class="card"><h3>Revenue</h3><p><span class="key" style="background:#2f6fe4"></span>Kept <span class="key" style="background:color-mix(in srgb, #2f6fe4 28%, white)"></span>Returned</p>
<svg width="600" height="200"><rect x="1" y="1" width="50" height="150" fill="color-mix(in srgb, #2f6fe4 28%, white)"/><text x="4" y="190" font-size="11">Jan</text></svg>
<div class="row">${["In", "Size", "Back"].map((n) => `<div><h3>${n}</h3><svg width="200" height="90"><rect x="1" y="1" width="20" height="60"/><text x="4" y="80" font-size="11">J</text></svg></div>`).join("")}</div></div>
<div class="card"><table><tr><th>Month</th><th>Revenue</th></tr><tr><td>Jan</td><td>€33k</td></tr></table></div></section>
<section><h2>Worst</h2><div class="row">${["Feb", "Jan", "Oct"].map((n, i) => `<div class="card"><h3>${n}</h3><div class="big">€3${i}k</div><p>below an average month</p><p><b>Fewer orders.</b> ${i ? "That is all of it." : "Also, the average order was smaller than in the other months, and a good many more of the orders that came in went back again before the month was over, which took a sixth of what they were worth."}</p><dl><dt>Orders</dt><dd>-€20k</dd><dt>Returns</dt><dd>-€${i}k</dd></dl></div>`).join("")}</div></section>
<section><h2>Loaves</h2><div class="bars">${[40, 90, 160].map((w, i) => `<div class="b"><span>W${i + 1}</span><i style="width:${w}px"></i></div>`).join("")}</div></section>
<section><h2>Biggest</h2><p>The 16 biggest of 900 orders. <input type="search"> Search to reach the others.</p><table><tr><th>Order</th></tr>${Array.from({ length: 16 }, (_, i) => `<tr><td>SO-${i + 1}</td></tr>`).join("")}</table></section>`;

test("through the server's own browser: the page's cards, colours, charts and headings come out as slides", { skip: process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !findBrowser() ? "no Chrome here" : false }, async () => {
  const s = await startServer({ watch: false, browser: undefined });
  try {
    const id = s.app.store.create({ type: "data", title: "Orders" }).id;
    s.app.dash.write(id, [{ op: "set", path: "files/index.html", data: { text: PAGE } }]);
    const res = await fetch(`${s.url}/api/artifacts/${id}/turn-into`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "slides" }) });
    const r = await res.json();
    assert.equal(res.status, 201, r.error);
    const all = read(s, r.id), at = (t) => all.filter((x) => x.title === t);
    assert.deepEqual(all.filter((x) => !x.skip).map((x) => x.title), ["Orders", "Headline figures", "Revenue", "By month", "Worst", "Loaves", "Biggest"]);
    assert.match(at("Headline figures")[0].text, /114 of them returned\nNov 2026: 152, up/);
    assert.equal(at("Revenue")[0].html.match(/rgb\(197, 215, 247\)/g).length, 2, "the key and the bar are the same blue");
    assert.equal(at("By month")[0].html.match(/role="img"/g).length, 3);
    assert.match(at("By month")[0].text, /Back\n[\s\S]*Month\nRevenue\nJan\n€33k/);
    assert.match(at("Worst")[0].text, /Feb\n€30k\nbelow an average month\nFewer orders\. Also[^\n]*worth\.\nOrders\n-€20k\nReturns\n-€0k\nJan\n[\s\S]*Oct/);
    assert.equal(at("Loaves")[0].html.match(/<rect [^>]*fill="rgb\(/g).length, 3, "bars of plain boxes are drawn");
    assert.match(at("Loaves")[0].text, /W1\nW2\nW3/);
    assert.match(at("Biggest")[0].text, /SO-10\n[\s\S]*The first 10 of 900 orders\./);
    assert.deepEqual(r.left, ["the pickers and buttons", "what to do on the page (“Search to reach the others.”)", "890 more orders of “Biggest”: the slide has the first 10 of 900, the dashboard itself shows 16"]);
  } finally { await s.stop(); }
});

// The outline of a label behind its digits, a label that is plain inside a group that isn't, and a filter's own name.
const PAINTED = `<style>.halo { paint-order: stroke; stroke: #fff; stroke-width: 5px } .caps { text-transform: uppercase } .round { rx: 4px } .gone { visibility: hidden }
.filter { display: flex; gap: 8px } .turn { transform: rotate(90deg); transform-box: fill-box; transform-origin: center }</style>
<h1>Orders</h1><div id="filters"><div class="filter" role="group" aria-label="Region"><b>Region</b><button aria-pressed="true">All</button><button>EMEA</button></div>
<div class="filter" role="group" aria-label="Returned orders"><b>Returned orders</b><button>Kept</button><button>Returned</button></div></div>
<div class="filters"><span>Span</span><select><option>Last 30 days</option></select></div>
<div><b id="ch">Channel</b><div role="group" aria-labelledby="ch"><button>Web</button><button>Shop</button></div></div>
<p>A good year.</p><h2>By month</h2>
<svg width="600" height="200"><g fill="none" stroke="#123456" stroke-dashoffset="3" stroke-dasharray="4 2"><path d="M0 9L90 9"/><text class="caps" x="4" y="190" fill="#000" stroke="none">Jan</text></g>
<rect class="round" x="1" y="1" width="50" height="150"/><text class="halo" x="4" y="40">€33.2k</text><text class="gone" x="4" y="60">Not shown</text><rect class="turn" x="100" y="20" width="40" height="20"/></svg>
<h2>Notes</h2><p><b>Mind the dates.</b> Some are later than today. <button>Show them</button></p>`;

test("a drawing keeps all it is painted with, and a filter's name stays behind with its buttons", { skip: !findBrowser(), timeout: 120000 }, async () => {
  const s = await startServer({ watch: false });
  try {
    const id = s.app.store.create({ type: "data", title: "Orders" }).id;
    s.app.dash.write(id, [{ op: "set", path: "files/index.html", data: { text: PAINTED } }]);
    const res = await fetch(`${s.url}/api/artifacts/${id}/turn-into`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "slides" }) });
    const r = await res.json();
    assert.equal(res.status, 201, r.error);
    const all = read(s, r.id), html = all.map((x) => x.html).join("\n"), said = all.map((x) => x.text).join("\n"), of = (words) => new RegExp(`<text([^>]*)>${words}`).exec(html)?.[1];
    assert.match(of("€33\\.2k"), /stroke="rgb\(255, 255, 255\)"[^>]*paint-order="stroke/);
    assert.match(of("JAN"), /fill="rgb\(0, 0, 0\)" stroke="none"/, "black and without an outline, as it was in a group that has one");
    assert.match(of("Not shown"), /visibility="hidden"/);
    assert.match(html, /stroke-dashoffset="3px"/);
    assert.match(html, /<rect x="1" [^>]*rx="4px"/);
    assert.match(html, /transform="translate\(120 30\) matrix\([^)]*\) translate\(-120 -30\)"/);
    assert.doesNotMatch(said, /Region|Returned orders|Channel|EMEA/);
    assert.match(said, /Span: Last 30 days/);
    assert.match(said, /Mind the dates\. Some are later than today\./);
    assert.ok(r.left.includes("the pickers and buttons"));
  } finally { await s.stop(); }
});
