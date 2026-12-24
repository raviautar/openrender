// Turn into: the new one says the same figures as the old one. A page is read by viewer/dash-take.js itself on the fake
// DOM, with the few things added that a browser has and the fake one hasn't; its blocks are then written as a doc's or a
// deck's. The expected values are counted by hand from the few rows each test holds.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";
import { pageParts, totalIn } from "../lib/turn-page.mjs";
import { deckOf, firstSentence } from "../lib/turn-deck.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";

let srv, T;
before(async () => { srv = await startServer({ watch: false }); T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs, sheets: srv.app.sheets, dash: srv.app.dash }); });
after(async () => { await srv?.stop(); });

// What a browser gives: display by tag, sizes from the style, a table's own rows (head, bodies, foot), its cells' spans.
const INLINE = /^(SPAN|B|I|SUP|SUB|A|EM|STRONG|SMALL|LABEL|svg|path)$/;
async function take(html, prep = null) {
  const dom = makeWindow({ html }), { win, document } = dom, EP = Object.getPrototypeOf(document.createElement("div"));
  const own = (el) => Object.fromEntries((el.getAttribute?.("style") || "").split(";").filter((x) => x.includes(":")).map((x) => x.split(":").map((y) => y.trim())));
  const up = (el, k, d) => { for (let p = el; p?.nodeType === 1; p = p.parentNode) if (own(p)[k]) return own(p)[k]; return d; };
  win.setTimeout = (fn) => setImmediate(fn);
  win.getComputedStyle = (el) => new Proxy({
    display: own(el).display || (INLINE.test(el.tagName) ? "inline" : "block"), visibility: "visible", opacity: "1", fontWeight: "400", fontStyle: "normal", fontSize: up(el, "font-size", "14px"),
    verticalAlign: own(el)["vertical-align"] || (el.tagName === "SUP" ? "super" : "baseline"), backgroundColor: "rgba(0, 0, 0, 0)", borderTopColor: "rgba(0, 0, 0, 0)", boxShadow: "none", textAlign: own(el)["text-align"] || "left", getPropertyValue: () => "",
  }, { get: (o, k) => (k in o ? o[k] : "0px") });
  const span = (el, k) => (el.getAttribute(k) === "0" && k === "rowspan" ? 0 : Math.max(1, Number(el.getAttribute(k)) || 1));
  const has = {
    rows() { const of = (t) => this.children.filter((c) => c.tagName === t).flatMap((c) => (t === "TR" ? [c] : c.children)); return [...of("THEAD"), ...of("TR"), ...of("TBODY"), ...of("TFOOT")]; },
    cells() { return this.children; }, colSpan() { return span(this, "colspan"); }, rowSpan() { return span(this, "rowspan"); }, caption() { return this.children.find((c) => c.tagName === "CAPTION") || null; },
    type() { return this.getAttribute("type") || (this.tagName === "BUTTON" ? "submit" : this.tagName === "INPUT" ? "text" : undefined); }, checked() { return this.hasAttribute("checked"); },
    selectedOptions() { return this.querySelectorAll("option[selected]"); },
  };
  for (const [k, get] of Object.entries(has)) Object.defineProperty(EP, k, { get, configurable: true });
  EP.getBoundingClientRect = function () { const n = (k, d) => parseFloat(own(this)[k] || this.getAttribute(k)) || d, width = n("width", 600), height = n("height", 200); return { left: 0, top: 0, right: width, bottom: height, width, height }; };
  const texts = (n) => [...n.childNodes].flatMap((c) => (c.nodeType === 3 ? [c] : texts(c)));
  win.NodeFilter = { SHOW_TEXT: 4 };
  document.createTreeWalker = (n) => { const l = texts(n); return { nextNode: () => l.shift() || null }; };
  document.createRange = () => ({ setStartBefore() {}, setEndAfter() {}, selectNodeContents() {}, getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 10, width: 100, height: 10 }) });
  prep?.(document);
  dom.load(fileURLToPath(new URL("../viewer/dash-take.js", import.meta.url)));
  return JSON.parse(JSON.stringify(await win.__oaTake(() => false)));
}

const say = (c) => (c || []).map((r) => r.text).join("");
const partsOf = (page, to) => pageParts(page, { title: "T", to, svgFile: () => "x.svg", picture: () => null });
async function turned(html, to = "doc") {
  const r = partsOf(await take(html), to);
  return { left: r.left, blocks: r.blocks, lines: r.blocks.slice(to === "slides" ? 1 : 0).map((b) => (b.rows ? b.rows.map((x) => x.map(say).join("|")) : say(b.inl))) };
}
// A deck's slides as plain words.
const slidesOf = (blocks) => { const d = deckOf({ title: "T", parts: [{ title: null, blocks }], kept: "the dashboard" }); return { left: d.left, slides: d.ops.map((o) => o.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) }; };
// "a|b{rowspan=2}" as a table's row.
const row = (s, t = "td") => `<tr>${s.split("|").map((x) => { const m = /^(.*?)(?:\{(.*)\})?$/.exec(x); return `<${t}${m[2] ? ` ${m[2].replace(/=(\d+)/g, '="$1"')}` : ""}>${m[1]}</${t}>`; }).join("")}</tr>`;
const table = (head, body, foot = "") => `<table>${head ? `<thead>${head}</thead>` : ""}<tbody>${body}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`;
const card = (value, sub = "", name = "Revenue") => `<div><div>${name}</div><div style="font-size:32px">${value}</div><div>${sub}</div></div>`;

// ---------- tables

test("a cell over several rows keeps its columns in the rows under it", async () => {
  const names = row("Region|Orders|Revenue", "th");
  assert.deepEqual((await turned(table(names, row("North{rowspan=2}|10|€100") + row("20|€200") + row("South|30|€300")))).lines, [
    ["Region|Orders|Revenue", "North|10|€100", "|20|€200", "South|30|€300"]]);
  // in the middle, and over two columns as well
  assert.deepEqual((await turned(table(row("A|B|C|D", "th"), row("1|x{rowspan=3 colspan=2}|4") + row("5|8") + row("9|12") + row("13|14|15|16")))).lines, [
    ["A|B|C|D", "1|x||4", "5|||8", "9|||12", "13|14|15|16"]]);
  // 0: to the end of its part, and no cell goes on into the next part
  assert.deepEqual((await turned(`<table><thead>${names}</thead><tbody>${row("North{rowspan=0}|10|€100") + row("20|€200")}</tbody><tbody>${row("South{rowspan=9}|30|€300")}</tbody><tbody>${row("West|40|€400")}</tbody></table>`)).lines, [
    ["Region|Orders|Revenue", "North|10|€100", "|20|€200", "South|30|€300", "West|40|€400"]]);
});

test("a row taken out of the page takes no place under a cell over several rows, as in the browser", async () => {
  assert.deepEqual((await turned(table(row("Region|Orders", "th"), `${row("North{rowspan=2}|10")}<tr style="display:none"><td>15</td></tr>${row("20")}${row("South|30")}`))).lines, [
    ["Region|Orders", "North|10", "|20", "South|30"]]);
});

test("columns that stand to the right are counted after the cells held over them", async () => {
  const r = '{style="text-align:right"}', cells = (s) => s.split("|").map((x, i) => `<td${i ? ' style="text-align:right"' : ""}>${x}</td>`).join("");
  const page = await take(table(row(`Region|City|Orders${r}`, "th"), `<tr><td rowspan="3">North</td>${cells("A|1")}</tr><tr>${cells("B|2")}</tr><tr>${cells("C|3")}</tr>`));
  assert.deepEqual(page.parts[0].blocks[0].right, [false, false, true]);
});

test("names in two rows are one name a column: 2025 Plan, 2025 Actual", async () => {
  const years = "2025{colspan=2}|2026{colspan=2}", body = row("North|10|12|20|18"), right = [["Region|2025 Plan|2025 Actual|2026 Plan|2026 Actual", "North|10|12|20|18"]];
  assert.deepEqual((await turned(table(row(`Region{rowspan=2}|${years}`, "th") + row("Plan|Actual|Plan|Actual", "th"), body))).lines, right);
  assert.deepEqual((await turned(table(row(`|${years}`, "th") + row("Region|Plan|Actual|Plan|Actual", "th"), body))).lines, right);
  // an empty corner written as a plain cell, and no <thead> at all
  assert.deepEqual((await turned(`<table><thead><tr><td></td><th colspan="2">2025</th><th colspan="2">2026</th></tr>${row("Region|Plan|Actual|Plan|Actual", "th")}</thead><tbody>${body}</tbody></table>`)).lines, right);
  assert.deepEqual((await turned(table("", row(`|${years}`, "th") + row("Region|Plan|Actual|Plan|Actual", "th") + body))).lines, right);
  // said once when both rows say it
  assert.deepEqual((await turned(table(row("Region|2025{colspan=2}", "th") + row("Region|Plan|Actual", "th"), row("North|10|12")))).lines, [["Region|2025 Plan|2025 Actual", "North|10|12"]]);
});

test("a title over a whole table stands above it and before no name", async () => {
  assert.deepEqual((await turned(table(row("Sales by region{colspan=3}", "th") + row("Region|Plan|Actual", "th"), row("North|10|12")))).lines, ["Sales by region", ["Region|Plan|Actual", "North|10|12"]]);
});

test("tables that read right stay as they are: one row of names, none, a name over two columns", async () => {
  assert.deepEqual((await turned(table(row("Region|Orders", "th"), row("North|10") + row("South|20")))).lines, [["Region|Orders", "North|10", "South|20"]]);
  assert.deepEqual((await turned(table("", row("North|10") + row("South|20")))).lines, [["|", "North|10", "South|20"]]);
  assert.deepEqual((await turned(table(row("Region|Orders{colspan=2}", "th"), row("North|10|11")))).lines, [["Region|Orders|", "North|10|11"]]);
});

test("a row made of names only is a row when the table has its names already", async () => {
  assert.deepEqual((await turned(table(row("City|Orders", "th"), row("North{colspan=2}", "th") + row("Ede|10")))).lines, [["City|Orders", "North|", "Ede|10"]]);
  assert.deepEqual((await turned(table("", row("City|Orders", "th") + row("Ede|10", "th") + row("Delft|20", "th")))).lines, [["City|Orders", "Ede|10", "Delft|20"]]);
});

// ---------- numbers with a mark beside them

test("a raised number stays raised: a note's mark is no digit of the figure before it", async () => {
  assert.deepEqual((await turned("<p>We have 12<sup>3</sup> shops in 40 m<sup>2</sup>, 10<sup>-6</sup> of all, and 7<sup><a href=\"#n\">1</a></sup>.</p>")).lines, ["We have 12³ shops in 40 m², 10⁻⁶ of all, and 7¹."]);
  assert.deepEqual((await turned(card("€1.2M<sup>1</sup>"))).lines, ["Revenue: €1.2M¹"]);
  assert.deepEqual((await turned(table(row("Year|Vans", "th"), row('2025|15<sup>2</sup>') + row('2026|18<span style="vertical-align: super">12</span>')))).lines, [["Year|Vans", "2025|15²", "2026|18¹²"]]);
  // beside blocks of their own, where each piece is read alone
  assert.deepEqual((await turned("<div>12<sup>3</sup><p>shops</p></div>")).lines, ["12³", "shops"]);
  // words that are raised stay as they are
  assert.deepEqual((await turned("<p>the 4<sup>th</sup> year of Acme<sup>™</sup>, H<sub>2</sub>O</p>")).lines, ["the 4th year of Acme™, H2O"]);
});

test("a doc's note marks come back from its slides as raised numbers, in the text, a table and a title", () => {
  const id = srv.app.store.create({ type: "doc", title: "D" }).id;
  srv.app.docs.writeTab(id, null, "# D\n\n## Sales of 12[^3]\n\nWe sold 12[^3] boats, up from 1,200[^3] kayaks.\n\n| Year | Boats |\n| --- | --- |\n| 2025 | 12[^3] |\n| 2026 | 18 |\n\n[^3]: No leases.\n");
  const slides = T.turnInto(id, "slides").id, html = srv.app.store.readDeck(slides).deck.slides.map((s) => fs.readFileSync(srv.app.store.slideFile(slides, s.file), "utf8")).join("\n");
  assert.match(html, /12<sup>3<\/sup> boats, up from 1,200<sup>3<\/sup> kayaks/);
  const md = srv.app.docs.readTab(T.turnInto(slides, "doc").id, null).markdown;
  assert.match(md, /^## Sales of 12³$/m);
  assert.match(md, /We sold 12³ boats, up from 1,200³ kayaks/);
  assert.match(md, /\| 2025 \| 12³ \|\n\| 2026 \| 18 \|/);
  assert.match(md, /³ No leases\./);
  const words = srv.app.store.create({ type: "slides", title: "W" }).id;
  srv.app.store.deckOps(words, [{ op: "slide.add", id: "a", html: '<h2 class="t-h2">The 4<sup>th</sup> year</h2>\n<p class="t-body">10<sup>6</sup> litres, the 5<sup>th</sup> time</p>' }]);
  const back = srv.app.docs.readTab(T.turnInto(words, "doc").id, null).markdown;
  assert.match(back, /## The 4th year/);
  assert.match(back, /10⁶ litres, the 5th time/);
});

test("an arrow for the eye only is said: 12% down isn't 12%", async () => {
  const of = async (sub) => (await turned(card("€10", sub))).lines;
  assert.deepEqual(await of('<span aria-hidden="true">▼</span> 12% on May'), ["Revenue: €10 (▼ 12% on May)"]);
  assert.deepEqual(await of('<span><i aria-hidden="true">↑</i></span> 5% on May'), ["Revenue: €10 (↑ 5% on May)"]);
  assert.deepEqual(await of('<span aria-hidden="true"><i>▲</i></span> 5% on May'), ["Revenue: €10 (▲ 5% on May)"]);
  // not hidden, or said in words for who can't see it: as it was
  assert.deepEqual(await of("▼ 12% on May"), ["Revenue: €10 (▼ 12% on May)"]);
  assert.deepEqual(await of('<span aria-hidden="true">▼</span><span style="width: 1px; height: 1px">down </span>12% on May'), ["Revenue: €10 (down 12% on May)"]);
});

test("hidden arrows that are no change stay out: a column that sorts, a link, a fold, another sign", async () => {
  assert.deepEqual((await turned(table('<tr><th>Region</th><th>2025 <span aria-hidden="true">▼</span></th></tr>', row("North|10")))).lines, [["Region|2025", "North|10"]]);
  assert.deepEqual((await turned('<p>Get all 12 <a href="x">files <span aria-hidden="true">↓</span></a></p>')).lines, ["Get all 12 files"]);
  assert.deepEqual((await turned('<p><span aria-hidden="true">+</span> 12 orders <span aria-hidden="true">•</span> 3 late</p>')).lines, ["12 orders 3 late"]);
  assert.deepEqual((await turned('<p>Read more <span aria-hidden="true">↓</span></p>')).lines, ["Read more"]);
});

test("a small drawing right before a percentage is named in left: its direction can't be read", async () => {
  const svg = '<svg width="10" height="10"><path d="M0 0"></path></svg>', word = /beside some percentages/;
  assert.match((await turned(card("€10", `${svg} 5% on May`))).left.join(), word);
  for (const sub of [`${svg} +5% on May`, `${svg} 5% down on May`, `${svg} 12 orders`, `${svg} Share 12%`, "5% on May"]) assert.doesNotMatch((await turned(card("€10", sub))).left.join(), word, sub);
});

// ---------- how many rows there are

test("how many there are in all is a count: no year, no decimals, no millions", () => {
  for (const t of ["The top 20 orders of 2026.", "Top 20 of 2026, by value", "The 20 best weeks of 2026 so far", "The top 20 orders of the 2026 season.", "2026 orders.",
    "The 20 largest of 1.25 million orders.", "The 20 largest of 1,250 thousand orders.", "The 20 largest of 1.5 orders", "The top 20 of 100% of sales", "1,400 per week."]) assert.equal(totalIn(t, 20), null, t);
  for (const [t, drawn, all, of] of [["The 20 largest of 2,026 orders.", 20, 2026, "orders"], ["The 20 largest of 2000 orders", 20, 2000, "orders"], ["The 25 biggest of 1,400 orders.", 25, 1400, "orders"], ["Showing 1–25 of 1,400", 25, 1400, "rows"],
    ["Showing 1-20 of 2026", 20, 2026, "rows"], ["De 20 grootste van alle, 20 of 1.400 orders", 20, 1400, "orders"], ["1,400 in all", 25, 1400, "in all"], ["1,400 orders.", 25, 1400, "orders"], ["All 2026 orders in all", 20, 2026, "orders"], ["The top 20 orders of 2026, out of 1,400.", 20, 1400, "rows"]]) assert.deepEqual(totalIn(t, drawn), { all, of }, t);
});

const orders = (n, last = "") => table(row("Order|Amount", "th"), Array.from({ length: n }, (_, i) => row(`#${i + 1}|€10`)).join("") + last);

test("slides of a table: the first 10 of 20 orders of 2026, and the sentence stays", async () => {
  const { slides, left } = slidesOf((await turned(`<h2>Orders</h2><p>The top 20 orders of 2026.</p>${orders(20)}`, "slides")).blocks), all = slides.join("\n");
  assert.match(all, /The top 20 orders of 2026\./);
  assert.match(all, /The first 10 of 20 rows\./);
  assert.match(left.join(), /^10 more rows/);
  const right = slidesOf((await turned(`<h2>Orders</h2><p>The 20 largest of 1,400 orders.</p>${orders(20)}`, "slides")).blocks).slides.join("\n");
  assert.match(right, /The first 10 of 1,400 orders\./);
  assert.doesNotMatch(right, /20 largest/);
});

test("a table's own last line that says how many there are is no row, and is read as the count", async () => {
  const line = (n, all) => `<tr><td colspan="2">The first ${n} of ${all} rows</td></tr>`;
  const s = slidesOf((await turned(`<h2>Every row</h2>${orders(400, line(400, "1,234"))}`, "slides")).blocks);
  assert.match(s.slides.join("\n"), /The first 10 of 1,234 rows\./);
  assert.match(s.left.join(), /1,224 more rows of “Every row”: the slide has the first 10 of 1,234, the dashboard itself shows 400/);
  // a doc holds 300 of the 1,234: 934 more
  const d = await turned(`<h2>Every row</h2>${orders(400, line(400, "1,234"))}`);
  assert.equal(d.lines[1].length, 301);
  assert.equal(d.lines[2], "The first 300 of 1,234 rows.");
  assert.deepEqual(d.left, ["934 more rows of “Every row”"]);
  // what a frame says of its own table is checked
  for (const odd of [{ foot: 1e9 }, { foot: -2 }, { foot: "x" }, { note: true, rows: [[], null] }, { note: true, rows: [[], [[null]]] }, { note: true, rows: [] }]) assert.ok(partsOf({ parts: [{ blocks: [{ type: "table", rows: [[], [[{ text: "a" }]]], ...odd }] }] }, "slides").blocks);
  // a short table has its line as it stood
  assert.equal((await turned(orders(12, line(12, "1,234")))).lines[0].at(-1), "The first 12 of 1,234 rows|");
  assert.equal(slidesOf((await turned(`<h2>Every row</h2>${orders(14, line(14, "1,234"))}`, "slides")).blocks).left.length, 0);
  // two numbers in an order's own row are no count
  assert.match(slidesOf((await turned(`<h2>Parcels</h2>${orders(30, row("Parcel 30 of 99|"))}`, "slides")).blocks).slides.join("\n"), /The first 10 of 31 rows\./);
});

test("a table's foot is no row and stays under the first ones", async () => {
  const foot = row("Total|€300"), html = `<h2>Orders</h2>${orders(30).replace("</table>", `<tfoot>${foot}</tfoot></table>`)}`;
  const s = slidesOf((await turned(html, "slides")).blocks), all = s.slides.join("\n");
  assert.match(all, /#10 €10 Total €300/);
  assert.match(all, /The first 10 of 30 rows\./);
  assert.match(s.left.join(), /^20 more rows of “Orders”/);
  const long = await turned(html.replace(row("#30|€10"), Array.from({ length: 290 }, (_, i) => row(`#${i + 30}|€10`)).join("")));
  assert.equal(long.lines[1].length, 302);
  assert.equal(long.lines[1].at(-1), "Total|€300");
  assert.equal(long.lines[2], "The first 300 of 319 rows.");
  // a short table is whole, its foot last
  assert.equal((await turned(table(row("Order|Amount", "th"), row("#1|€10"), row("Total|€10")))).lines[0].join(" / "), "Order|Amount / #1|€10 / Total|€10");
});

// ---------- what the page is set to

test("a filter made of buttons says what it is set to, as a picker does", async () => {
  const first = async (html) => (await turned(html + card("€100"))).lines[0];
  const group = (on, at = 'role="group" aria-label="Region"') => `<div ${at}>${["All", "North", "South"].map((t) => `<button aria-pressed="${t === on}">${t}</button>`).join("")}</div>`;
  assert.equal(await first(group("North")), "Region: North");
  assert.equal(await first(`<div class="filters"><span>Region:</span>${group("North", "")}</div>`), "Region: North");
  assert.equal(await first(`<fieldset><legend>Region</legend><label><input type="radio" name="r"> All</label><label><input type="radio" name="r" checked> South</label></fieldset>`), "Region: South");
  assert.equal(await first(`<span id="r">Region</span><div role="radiogroup" aria-labelledby="r"><button role="radio" aria-checked="true">North</button><button role="radio" aria-checked="false">South</button></div>`), "Region: North");
  assert.equal(await first(`<div class="filters">${group("North")}${group("South", 'role="group" aria-label="Shop"')}</div>`), "Region: North, Shop: South");
  assert.equal(await first(`<div class="filters"><label>From <input type="date" value="2026-01-05"></label></div>`), "From: 2026-01-05");
});

test("buttons that filter nothing aren't said: all of it, no name, none or two pressed, one alone", async () => {
  const none = async (html) => { const r = await turned(html + card("€100")); assert.equal(r.lines[0], "Revenue: €100", html); assert.ok(r.left.includes("the pickers and buttons")); };
  const b = (t, on) => `<button aria-pressed="${on}">${t}</button>`;
  await none(`<div role="group" aria-label="Region">${b("All", true)}${b("North", false)}</div>`);
  await none(`<div class="controls">${b("Chart", true)}${b("Table", false)}</div>`);
  await none(`<div class="controls" aria-label="Look">${b("Dark", true)}</div>`);
  await none(`<div role="group" aria-label="Show">${b("Labels", true)}${b("Lines", true)}${b("Dots", false)}</div>`);
  await none(`<div role="group" aria-label="Region">${b("North", false)}${b("South", false)}</div>`);
});

test("a filter set to all of it isn't said, one set to all but a part is", () => {
  const said = (v) => say(partsOf({ parts: [{ blocks: [{ type: "shown", text: `Kind\u0001${v}` }, { type: "p", inl: [{ text: "x" }] }] }] }, "doc").blocks[0].inl);
  for (const v of ["All", "All regions", "All time", "all", "Alle", "Alle regio's", "Any", "Alles"]) assert.equal(said(v), "x", v);
  for (const v of ["All except refunds", "All but North", "All (excluding VAT)", "Alle behalve Noord", "Alle außer Nord", "Allentown", "Last 30 days"]) assert.equal(said(v), `Kind: ${v}`);
});

// ---------- how much there is room for

test("thirty cards are thirty figures, and what is past the most there is room for is named", async () => {
  const cards = (n) => `<div>${Array.from({ length: n }, (_, i) => card(`€${i}`, "", `Shop ${i}`)).join("")}</div>`;
  const d = await turned(cards(30));
  assert.equal(d.lines.length, 30);
  assert.equal(d.lines[29], "Shop 29: €29");
  assert.deepEqual(d.left, []);
  const s = slidesOf((await turned(cards(30), "slides")).blocks);
  assert.equal(s.slides.join(" ").match(/Shop \d+ €\d+/g).length, 30);
  assert.ok(Math.max(...s.slides.map((t) => (t.match(/Shop \d+/g) || []).length)) <= 12, "no more on a slide than it has room for");
  const of = (blocks) => partsOf({ parts: [{ blocks }] }, "doc");
  const cell = (t) => [{ text: String(t) }], many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  assert.deepEqual(of([{ type: "figures", items: many(66, (i) => ({ value: `€${i}`, label: `Shop ${i}` })) }]).left, ["the last 6 of 66 figures"]);
  assert.deepEqual(of([{ type: "pairs", rows: many(61, (i) => [`Shop ${i}`, `€${i}`]) }]).left, ["the last 1 of 61 names with a value"]);
  assert.deepEqual(of([{ type: "table", rows: [many(43, (i) => cell(`C${i}`)), many(43, cell)] }]).left, ["the last 3 of 43 columns of a table"]);
});

test("a note at the foot of a slide isn't cut inside a number, and says that it goes on", () => {
  const note = `${"word ".repeat(40).slice(0, 156)} € 3 million and more.`, h = (t) => ({ type: "h2", inl: [{ text: t }] }), p = { type: "p", inl: [{ text: "x" }] };
  const blocks = [h("Costs"), p, h("Sales"), { type: "p", inl: [{ text: "Up" }, { atom: "fn", id: "1" }] }, { type: "footnote", fid: "1", inl: [{ text: note }] }];
  assert.equal(note.slice(0, 160).trim().slice(-3), "€ 3");
  const sales = deckOf({ title: "T", parts: [{ title: null, blocks }] }).ops.find((o) => /Sales/.test(o.html));
  assert.match(sales.html, /<sup>1<\/sup> [word ]+…<\/p>/);
  assert.match(sales.notes, /€ 3 million and more\./);
});

test("a long sentence is never cut between a number and what it counts", () => {
  const pad = (end) => `${"word ".repeat(60).slice(0, 189 - end.length).replace(/\S*$/, "").trimEnd()} ${end}`;
  const cutAt = (t) => { const at = firstSentence(t); assert.ok(at < 0); return t.slice(0, -at); };
  const rest = " and that is more than anybody in the room had thought possible when we began";
  for (const n of ["€ 3", "3", "€ 1 250", "EUR 12", "$4.5", "-€ 3"]) { const t = cutAt(`${pad(`came to ${n}`)}${n === "€ 1 250" ? " 000" : " million"}${rest}`); assert.match(t, /came to$/, `${n}: ${t.slice(-30)}`); }
  assert.match(cutAt(`${pad("came to €")} 3 million${rest}`), /came to$/, "nor between its sign and the number");
  // a number that the sentence goes on after a comma keeps its place, and so does a cut between words
  assert.match(cutAt(`${pad("came to € 3 million")}, more${rest}`.replace(/word (?=came)/, "")), /€ 3 million$/);
  assert.match(cutAt(`${pad("came to a lot")} of it${rest}`), /(a lot|of)$/);
  // a row of numbers isn't taken back further than one
  assert.match(cutAt(`${pad("sizes 10 20 30 40")} 50${rest}`), /10 20 30$/);
});

test("a drawing that says what it shows keeps that as its words, cut where a sentence ends", async () => {
  // (The fake page reads <svg> as HTML: the drawing is made as a browser makes it.)
  const svgIn = (document) => {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), rect = document.createElementNS(NS, "rect");
    for (const [k, v] of [["width", "600"], ["height", "200"], ["aria-label", "Chart"]]) svg.setAttribute(k, v);
    rect.setAttribute("width", "20"); rect.setAttribute("height", "20");
    svg.appendChild(rect);
    document.querySelector("[data-oa-says]").appendChild(svg);
  };
  const drawn = async (says) => (await take(`<h2>Sales</h2><div data-oa-says="${says}"></div>`, svgIn)).parts[0].blocks.find((b) => b.type === "drawing").alt;
  assert.equal(await drawn("Column chart: Sales. Jan: 1; Feb: 2."), "Column chart: Sales. Jan: 1; Feb: 2.");
  const long = `Line chart: Sales. ${"A: highest 1.5 (Jan), lowest 1 (Feb). ".repeat(12)}`, cut = await drawn(long);
  assert.ok(cut.length <= 300 && cut.length > 200 && long.startsWith(cut) && cut.endsWith("(Feb)."), cut);
});
