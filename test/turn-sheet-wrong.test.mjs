// A sheet made into a dashboard, and figures it once got wrong without a word: each is a small sheet, counted by hand.
// Cells are parted by | and rows by " / ". The page runs in the dashboard runtime on a fake DOM.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { placeRows } from "../lib/sheet-place.mjs";
import { tidyColumn } from "../viewer/sheet-table.js";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000 + 25569;
const cell = (c) => (c === "" ? null : /^-?\d+(\.\d+)?$/.test(c) ? Number(c) : /^\d{4}-\d\d-\d\d$/.test(c) ? { v: day(c), fmt: "yyyy-mm-dd" } : c);
const rowsOf = (s) => s.split(" / ").map((r) => r.split("|").map(cell));
// f: number formats by range; ops: more of the sheet; later: changes to the sheet after the dashboard was made.
async function turned(data, { f = {}, ops = [], later = [], params = {}, lang = "" } = {}) {
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: typeof data === "string" ? rowsOf(data) : data }, ...Object.entries(f).map(([range, fmt]) => ({ op: "cells.format", range, fmt })), ...ops]);
  const made = T.turnInto(id, "data");
  for (const o of later) app.sheets.ops(id, [o]);
  const d = app.dash.read(made.id), html = d.files["index.html"];
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params, user: "you", theme: "light", mode: "select", scripts: [] } });
  if (lang) dom.document.documentElement.setAttribute("lang", lang);
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? d.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = await app.dash.run(made.id, k);
  const from = dom.posted.length;
  dom.win.send({ t: "data", results });
  const report = () => dom.posted.slice(from).filter((m) => m.t === "report" && m.check).at(-1);
  for (const end = Date.now() + 20000; !report() && Date.now() < end;) await tick();
  await tick(60);
  assert.equal(report()?.check.state, "passed", JSON.stringify(report()?.check.page));
  const said = (e) => e.textContent.replace(/\s+/g, " ").trim(), all = (s) => [...dom.document.querySelectorAll(s)];
  return {
    dom, d, results, left: made.left, all,
    lede: all("#lede").map(said)[0], tiles: all(".tiles section").map(said), counted: all("#counted").filter((e) => !e.hidden).map(said)[0], notes: all("p.note").map(said).filter(Boolean),
    charts: all('[data-draw^="chart"]').map((e) => e.querySelector("svg")?.getAttribute("aria-label") || said(e)),
    rows: all("tbody[data-draw]").map((b) => b.children.map((r) => r.children.map((c) => c.textContent).join("|")).join(" / ")),
  };
}

// ---------- what there is at a moment

const BANK = "Date|Payee|Amount|Balance / 2026-11-02|Shop|-20|980 / 2026-11-09|Pay|2000|2980 / 2026-11-20|Rent|-900|2080 / 2026-12-02|Gas|-55|2025 / 2026-12-05|Shop|-25|2000 / 2026-12-09|Pay|2000|4000";

test("a balance or a stock on days is each month's last one, never added up, however the list runs", async () => {
  const p = await turned(BANK);
  assert.deepEqual(p.tiles, ["Amount, total 3,000 Dec 2026, up to 2026-12-09: 1,920, 78% up on Nov 2026", "Balance, latest 4,000 Dec 2026, up to 2026-12-09: 4,000, 92% up on Nov 2026"]);
  assert.equal(p.charts[1], "Column chart: Balance by month. Nov 2026: 2,080; Dec 2026: 4,000.");
  assert.ok(p.notes.includes("Each month as it was on its last day in the sheet."));
  assert.match(p.rows[0], /2026-11-02\|Shop\|-20\|980 \//, "the rows keep every day's balance");
  const [head, ...rows] = BANK.split(" / ");
  assert.equal((await turned([head, ...rows.reverse()].join(" / "))).tiles[1], p.tiles[1]);
  const q = await turned("Date|Stock / 2026-10-02|500 / 2026-10-09|480 / 2026-10-28|450 / 2026-11-03|430 / 2026-11-20|400 / 2026-12-04|390 / 2026-12-11|380");
  assert.equal(q.lede, "The latest Stock is 380. The highest month end is Oct 2026, with 450.");
});

test("a balance is the last day's also in a month with one row so far, and of two payments that day the later one", async () => {
  const p = await turned(BANK, { later: [{ op: "cells.set", at: "A8", values: rowsOf("2027-01-04|Shop|-100|3900") }] });
  assert.equal(p.tiles[1], "Balance, latest 3,900 Jan 2027, up to 2027-01-04: 3,900, 3% down on Dec 2026");
  assert.match(p.tiles[0], /Jan 2027 left out, with only 1 row$/);
  const two = await turned(BANK, { later: [{ op: "cells.set", at: "A8", values: rowsOf("2026-12-09|Bar|-10|3990") }] });
  assert.equal(two.tiles[1].slice(0, 21), "Balance, latest 3,990");
  // the same within one month, where the days stay days
  const short = await turned("Date|Payee|Amount|Balance / 2026-12-02|Gas|-55|2025 / 2026-12-05|Shop|-25|2000 / 2026-12-09|Pay|2000|4000", { later: [{ op: "cells.set", at: "A5", values: rowsOf("2026-12-09|Bar|-10|3990") }] });
  assert.equal(short.tiles[1], "Balance, latest 3,990 2026-12-09: 3,990, 100% up on 2026-12-05");
});

test("the stock of two shops by month is both of theirs, each on its own last day", async () => {
  const p = await turned("Date|Shop|Stock / 2026-10-02|A|100 / 2026-10-02|B|10 / 2026-10-23|A|90 / 2026-10-23|B|20 / 2026-11-06|A|80 / 2026-11-06|B|30 / 2026-11-27|A|70 / 2026-11-27|B|40");
  assert.equal(p.tiles[0], "Stock, latest 110 Nov 2026, up to 2026-11-27: 110, the same as Oct 2026");
});

test("what a bank or a shop calls it: Saldo na mutatie, Balance (EUR), Stock value, Team size are levels; Stock sold isn't", async () => {
  const p = await turned("Month|Saldo na mutatie|Balance (EUR)|Team size|Stock sold / Jan|100|10|5|1 / Feb|90|30|5|2 / Mar|95|60|6|3");
  assert.deepEqual(p.tiles.map((t) => t.split(" Mar")[0]), ["Saldo na mutatie, latest 95", "Balance (EUR), latest 60", "Team size, latest 6", "Stock sold, total 6"]);
  assert.equal((await turned("Month|Stock value / Jan|100 / Feb|90 / Mar|95")).tiles[0], "Stock value, latest 95 Mar: 95, 6% up on Feb");
});

// ---------- a column called Total

test("a column called Total that is quantity times price is what the page leads with; one that adds up the months beside it is still no month", async () => {
  for (const name of ["Total", "Sum", "Totaal"]) {
    const p = await turned(`Product|Qty|Unit price|${name} / Chair|4|50|=B2*C2 / Desk|2|300|=B3*C3 / Lamp|10|20|=B4*C4 / Sofa|1|900|=B5*C5`);
    assert.equal(p.lede, "The total is 1,900. The highest is Sofa, with 900.");
    assert.equal(p.tiles.at(-1), `${name} 1,900 Highest: Sofa, 47% of it`);
  }
  // typed, on days, and the fifth number of the row
  const q = await turned("Date|Product|Qty|Price|Discount|Tax|Total / 2026-11-02|Chair|4|50|0|42|242 / 2026-11-03|Desk|2|300|100|105|605 / 2026-11-04|Lamp|10|20|0|42|242");
  assert.match(q.lede, /^The total is 1,089\./);
  const m = await turned("Region|Jan|Feb|Mar|Total|Average / North|50|60|70|180|60 / South|40|45|50|135|45");
  assert.deepEqual(m.tiles.map((t) => t.split(" ")[0]), ["Total", "Jan,", "Feb,", "Mar,"]);
  assert.ok(!m.charts.some((c) => /Total|Average/.test(c)), m.charts.join());
});

// ---------- a list with a few figures of it beside it

test("a list with its total, its average and its count beside it is the dashboard; the few figures are never added up", async () => {
  const LIST = "Client|Kind|Amount / Acme|Work|100 / Beta|Goods|200 / Cato|Work|300 / Dora|Goods|400";
  const beside = (rows, at = "F1") => ({ ops: [{ op: "cells.set", at, values: rows }] });
  const p = await turned(LIST, beside([["Figure", "Value"], ["Total", "=SUM(C2:C5)"], ["Average", "=AVERAGE(C2:C5)"], ["Orders", "=COUNT(C2:C5)"]]));
  assert.equal(p.lede, "Amount comes to 1,000 in all. The highest is Dora, with 400.");
  assert.deepEqual(p.all("#also .cells").map((e) => e.textContent.replace(/\s+/g, " ").trim()), ["FigureValueTotal1,000Average250Orders4"]);
  // today's date over them reads as the head of a column
  assert.match((await turned(LIST, beside([["Today", "=TODAY()"], ["Total", "=SUM(C2:C5)"], ["With VAT", "=SUM(C2:C5)*1.21"]]))).lede, /^Amount comes to 1,000 in all/);
  // on a tab of their own, before the list or after it
  const q = await turned(LIST, { ops: [{ op: "sheet.add", name: "Start" }, { op: "sheet.move", sheet: "Start", to: 0 }, { op: "cells.set", sheet: "Start", at: "A1", values: [["Figure", "Value"], ["Total", "=SUM(Sheet1!C2:C5)"], ["Average", "=AVERAGE(Sheet1!C:C)"], ["Best", "=MAX(Sheet1!C2:C5)"]] }] });
  assert.match(q.lede, /^Amount comes to 1,000 in all/);
  // a summary of the list by something still stands for it: by its own names, or by names typed into the formulas
  for (const rows of [[["Sort", "Sum"], ["Work", "=SUMIF(B$2:B$5,F2,C$2:C$5)"], ["Goods", "=SUMIF(B$2:B$5,F3,C$2:C$5)"]], [["Sort", "Sum"], ["Work", '=SUMIF(B2:B5,"Work",C2:C5)'], ["Goods", '=SUMIF(B2:B5,"Goods",C2:C5)'], ["All", "=SUM(C2:C5)"]]])
    assert.match((await turned(LIST, beside(rows))).lede, /^The total is 1,000\. The highest is Goods, with 600/, rows[1][1]);
});

test("a sum for each tab, or for each month's column, is what the page leads with, all of it", async () => {
  const tab = (name, values) => [{ op: "sheet.add", name }, { op: "cells.set", sheet: name, at: "A1", values }];
  const tabs = [...tab("Office", [["Item", "Cost"], ["Desk", 300], ["Chair", 150], ["Lamp", 20]]), ...tab("Travel", [["Trip", "Cost"], ["Rome", 900], ["Oslo", 700], ["Bern", 250]]), ...tab("Staff", [["Name", "Pay"], ["Ann", 4000], ["Bob", 3500], ["Cat", 3000]])];
  // by hand: 470 + 1,850 + 10,500
  for (const total of ["", " / Total|=SUM(B2:B4)"]) assert.equal((await turned("Department|Cost / Office|=SUM(Office!B2:B4) / Travel|=SUM(Travel!B2:B4) / Staff|=SUM(Staff!B2:B4)" + total, { ops: tabs })).lede, "Cost comes to 12,820 in all. The highest is Staff, with 10,500.");
  // by hand: 130 + 140 + 157 + 154, April and May stand lower than the list ends
  const p = await turned("Item|Jan|Feb|Mar|Apr|May / Rent|100|100|120|120|100 / Power|20|30|25|20|20 / Water|10|10|12|14|10", { ops: [{ op: "cells.set", at: "H1", values: [["Month", "Cost"], ["Jan", "=SUM(B2:B4)"], ["Feb", "=SUM(C2:C4)"], ["Mar", "=SUM(D2:D4)"], ["Apr", "=SUM(E2:E4)"], ["May", "=SUM(F2:F4)"], ["Year", "=SUM(I2:I6)"]] }] });
  assert.match(p.lede, /^Cost comes to 711 in all\. The highest is Mar, with 157/);
  // revenue, costs and what is left of them are figures, whichever tab each is from
  assert.match((await turned("What|Amount / Revenue|=SUM(Office!B2:B4) / Costs|=SUM(Travel!B2:B4) / Profit|=B2-B3", { ops: tabs })).lede, /^Cost comes to /);
});

test("a heading over one row alone, and its subtotal: that row counts once", async () => {
  // by hand: 30 + 40 + 10; the subtotals typed, added up, or the cell itself
  for (const [hall, food] of [[30, 50], ["=SUM(B3:B3)", "=SUM(B6:B7)"], ["=B3", "=B6+B7"]]) {
    const p = await turned([["Post", "Cost"], ["Hall"], ["Rent", 30], ["Subtotal Hall", hall], ["Food"], ["Lunch", 40], ["Drinks", 10], ["Subtotal Food", food], ["Total", "=B4+B8"]]);
    assert.equal(p.lede, "Cost comes to 80 in all. The highest is Lunch, with 40.", String(hall));
    assert.match(p.counted, /^3 rows counted; left out as totals: “Subtotal Hall”, “Subtotal Food” and “Total”/);
  }
});

// ---------- two kinds of money

test("beside EUR and USD the money has no total by any of its names, in whole numbers too", async () => {
  const p = await turned("Klant|Valuta|Omzet|Inkoop|Marge / Acme|EUR|100|60|40 / Beta|USD|200|120|80 / Cato|EUR|300|100|200 / Dora|USD|400|200|200");
  assert.equal(p.lede, "Omzet comes to €400 and $600.");
  assert.ok(p.notes.includes("“Omzet”, “Inkoop” and “Marge” are in EUR and USD, each added up by itself."), p.notes.join());
});

test("amounts beside a column of EUR, USD and JPY have a total each, never one of them all, and the page says so; hours and an amount in euros do", async () => {
  const p = await turned("Date|Customer|Currency|Amount / 2026-11-02|Acme|EUR|300 / 2026-11-05|Beta|JPY|300000 / 2026-12-02|Cato|USD|800");
  assert.equal(p.lede, "Amount comes to €300, 300,000 JPY and $800.");
  assert.ok(p.notes.includes("“Amount” is in EUR, JPY and USD, each added up by itself."), p.notes.join());
  assert.ok(!/300,?800|301,?100/.test([p.lede, ...p.tiles, ...p.charts].join()));
  assert.match(p.rows[0], /Beta\|JPY\|300,000/);
  const q = await turned("Who|Hours|Ccy|Fee|VAT|Amount EUR / Ann|2|EUR|100|21|121 / Bo|3|USD|200|0|180 / Cy|4|eur|50|10|60");
  assert.deepEqual(q.tiles.map((t) => t.split(" Highest")[0]), ["Hours, total 9", "Amount EUR, total 361"]);
  assert.ok(q.notes.includes("“Fee” and “VAT” are in EUR and USD, so they have no total here."), q.notes.join());
  // what is no money by its name, its whole numbers and the money beside it keeps its total
  const v = await turned("Country|Currency|Revenue|Visitors|Signups|Tickets sold / NL|EUR|10000|900|60|12 / US|USD|8000|700|50|9 / UK|GBP|3000|350|25|4");
  for (const w of ["Visitors, total 1,950", "Signups, total 135"]) assert.ok(v.tiles.some((t) => t.startsWith(w)), v.tiles.join(" / "));
  assert.ok(v.notes.includes("“Revenue” is in EUR, USD and GBP, so it has no total here."), v.notes.join());
  // months beside it are the money's; and with nothing to tell by, every number is
  const m = await turned("Client|Currency|Jan|Feb / A|EUR|100|200 / B|USD|300|400 / C|GBP|500|600");
  assert.ok(m.notes.some((x) => /“Jan” and “Feb” are in EUR, USD and GBP/.test(x)), m.notes.join());
  const x = await turned("Client|Currency|Wave 1 / A|EUR|100 / B|USD|300 / C|GBP|500");
  assert.ok(x.notes.some((n) => /“Wave 1” is in EUR, USD and GBP/.test(n)), x.notes.join());
  // with signs in the cells the same is said
  const s = await turned("Country|Revenue / NL|100 / US|200 / UK|50", { f: { B2: "€#,##0", B3: "$#,##0", B4: "£#,##0" } });
  assert.ok(s.notes.includes("“Revenue” is in €, $ and £, so it has no total here."), s.notes.join());
});

test("eur, Euro and € are one money, A$ is none of $; a row that names no money is said, now or later", async () => {
  const p = await turned("Customer|Ccy|Amount / Acme|EUR|300 / Beta|eur|20 / Cato|USD|800 / Dora|€|1 / Evi|A$|7 / Finn||50", { later: [{ op: "cells.set", at: "A8", values: rowsOf("Gus|euro|400 / Hal|usd|5") }] });
  assert.equal(p.lede, "Amount comes to €721, $805 and A$7.");
  assert.equal(p.counted, "8 rows counted. 1 row has no “Ccy”: its “Amount” isn't in the totals here.");
});

test("one money for all adds up; one that turns up later has a total of its own, as when both were there from the start", async () => {
  const data = "Customer|Currency|Amount / Acme|EUR|300 / Beta|EUR|200 / Cato|EUR|100";
  const p = await turned(data);
  assert.equal(p.lede, "Amount comes to 600 in all. The highest is Acme, with 300.");
  assert.equal(p.counted, undefined);
  const q = await turned(data, { later: [{ op: "cells.set", at: "A5", values: rowsOf("Dora|USD|50") }] });
  assert.equal(q.lede, "Amount comes to €600 and $50 in all. The highest is Acme, with €300.");
  assert.deepEqual(q.tiles, ["Amount, total €600$50 €: Highest: Acme, 50% of it"]);
  assert.equal(q.counted, "4 rows counted. “Currency” has USD now as well: it has a total of its own, and the charts are of what is in EUR.");
  assert.match(q.rows.join(), /Dora\|USD\|50/);
});

test("a second money that turns up later: by month, with a balance and signs in the cells, each figure is of one money and none is of both", async () => {
  const data = "Date|Client|Currency|Fee|Hours / 2026-10-02|Acme|EUR|100|2 / 2026-10-09|Beta|EUR|200|3 / 2026-11-03|Acme|EUR|300|4 / 2026-11-20|Cato|EUR|50|5 / 2026-11-21|Acme|EUR|0|1 / 2026-11-22|Beta|EUR|0|1";
  const p = await turned(data, { f: { "D2:D12": "€#,##0.00" }, later: [{ op: "cells.set", at: "A8", values: rowsOf("2026-11-21|Dora|usd|1000|6 / 2026-11-25|Evi|USD|24|1 / 2026-11-26|Finn|CHF|7|1 / 2026-11-27|Gus||9|1") }] });
  assert.equal(p.lede, "Fee comes to €650.00, $1,024.00 and 7.00 CHF in all. The highest is Nov 2026, with €350.00.");
  assert.match(p.tiles[0], /^Fee, total €650\.00\$1,024\.00 ?7\.00 CHF €: Nov 2026, up to 2026-11-27: €350\.00, 17% up on Oct 2026/);
  assert.ok(p.tiles.some((t) => t.startsWith("Hours, total 25")), "hours are hours, whatever the money: " + p.tiles.join(" / "));
  assert.match(p.charts[0], /highest and last €350 \(Nov 2026\), lowest €300 \(Oct 2026\)/);
  assert.ok(!/Dora|1,0/.test(p.charts[0]), p.charts[0]);
  assert.equal(p.counted, "10 rows counted. “Currency” has USD and CHF now as well: each has a total of its own, and the charts are of what is in EUR. 1 row has no “Currency”: its “Fee” isn't in the totals here.");
  assert.match(p.rows[0], /Cato\|EUR\|€50\.00\|5/);
  assert.match(p.rows[0], /Dora\|usd\|\$1,000\.00\|6/);
  assert.match(p.rows[0], /Finn\|CHF\|7\.00 CHF\|1/);
  // the same rows and nothing new: as it always was
  assert.match((await turned(data, { f: { "D2:D12": "€#,##0.00" } })).lede, /^Fee comes to €650\.00 in all\./);
  // what there is at a moment is each money's own last one
  const b = await turned("Date|Payee|Currency|Balance / 2026-10-02|Shop|EUR|500 / 2026-10-29|Pay|EUR|900 / 2026-11-03|Gas|EUR|700 / 2026-11-20|Bar|EUR|650", { later: [{ op: "cells.set", at: "A6", values: rowsOf("2026-11-20|Broker|USD|40 / 2026-11-28|Broker|USD|60") }] });
  assert.match(b.lede, /^The latest Balance is €650 and \$60\./);
});

test("a club's fees leave out who has left, when a column plainly says so, and say it with the click that counts them", async () => {
  const club = "Member|Team|Joined|Left|Fee / Ann|A|2024-01-05||100 / Bo|B|2024-02-10|2026-03-01|120 / Cy|A|2025-05-20||100 / Di|B|2025-06-11|2099-12-31|120 / Ed|A|2025-08-02||80";
  const p = await turned(club);
  assert.match(p.lede, /^Fee comes to 400 in all\./);
  assert.equal(p.counted, "4 rows counted. 1 who has left, by “Left”, isn't in the figures. Count them too");
  assert.match(p.rows[0], /Bo\|B\|2024-02-10\|2026-03-01\|120/, "the table keeps everybody");
  assert.ok(!/\b520\b/.test([p.lede, ...p.tiles, ...p.charts].join()));
  const all = await turned(club, { params: { gone: "counted" } });
  assert.match(all.lede, /^Fee comes to 520 in all\./);
  assert.equal(all.counted, "5 rows counted. 1 of them has left, by “Left”. Leave them out");
  // by a status, also in one that comes later, and how many of each still counts everybody
  const s = await turned("Name|Status|Contributie / Ann|Active|100 / Bo|Resigned|120 / Cy|Active|100 / Di|Honorary|0 / Ed|Active|80", { later: [{ op: "cells.set", at: "B4", values: [["opgezegd"]] }] });
  assert.match(s.lede, /^Contributie comes to 180 in all\./);
  assert.match(s.counted, /^3 rows counted\. 2 who have left, by “Status”, aren't in the figures\./);
  const a = await turned("Lidnummer|Naam|Actief|Contributie / 1|Ann|Ja|100 / 2|Bo|Nee|120 / 3|Cy|Ja|100");
  assert.match(a.lede, /Contributie comes to 200 in all\./);
  // no members, or nothing plain: everything counts, as it did
  for (const [data, sum] of [["Player|Foot|Fee / Ann|Left|100 / Bo|Right|120 / Cy|Left|80", "300"], ["Member|Left|Fee / Ann|3|100 / Bo|2|120 / Cy|4|80", "300"], ["Member|Status|Fee / Ann|Left|100 / Bo|Left|120", "220"]]) {
    const q = await turned(data);
    assert.ok([q.lede, ...q.tiles].some((x) => x.includes(sum)), data + ": " + q.lede);
    assert.equal(q.counted, undefined, data);
  }
});

test("orders that were refunded or cancelled count as they do in the sheet, are said with what they come to, and a click leaves them out", async () => {
  const data = "Order|Item|Status|Amount / 1|Mug|Shipped|100 / 2|Vase|Cancelled|120 / 3|Mug|Refunded|50 / 4|Bowl|Shipped|80 / 5|Bowl|Shipped|30", f = { "D2:D6": "€#,##0" };
  const p = await turned(data, { f });
  assert.match(p.lede, /€380\b/);
  assert.equal(p.counted, "5 rows counted. 2 say “Cancelled” or “Refunded”, €170 of “Amount”, and are counted. Leave them out");
  const q = await turned(data, { f, params: { gone: "out" } });
  assert.match(q.lede, /€210\b/);
  assert.equal(q.counted, "5 rows counted. 2 say “Cancelled” or “Refunded”, €170 of “Amount”, and are left out of the figures. Count them too");
  assert.match(q.rows.join("\n"), /Vase/, "the table keeps every row");
  assert.ok(!/€380|€120/.test([...q.tiles, ...q.charts].join()), [...q.tiles, ...q.charts].join());
  // taken off already (a minus), nothing went back, or no money: nothing to say
  for (const d of ["Order|Status|Amount / 1|Shipped|100 / 2|Refunded|-40 / 3|Shipped|80", "Order|Status|Amount / 1|Shipped|100 / 2|New|40 / 3|Shipped|80", "Book|Status|Pages / A|Returned|100 / B|Lent|40 / C|Lent|80"]) assert.equal((await turned(d)).counted, undefined, d);
});

test("a $ amount that turns up later in a column of € is said, as nothing says how much of the total it is", async () => {
  const data = "Client|Revenue / Acme|300 / Beta|200 / Cato|100", f = { "B2:B4": "€#,##0" };
  assert.equal((await turned(data, { f })).counted, undefined);
  const p = await turned(data, { f, later: [{ op: "cells.set", at: "A5", values: [["Dora", "$50"]] }] });
  assert.equal(p.counted, "4 rows counted. “Revenue” has amounts in $ now among those in €: they are added up as they are.");
});

// ---------- rows that come later

test("a list that grows by thousands is counted to its end, also by a dashboard made when it stopped 2,000 rows on", async () => {
  const more = [{ op: "cells.set", at: "A5", values: Array.from({ length: 2500 }, (_, i) => [`o${i}`, 1]) }];
  const p = await turned("Order|Amount / a|1 / b|1 / c|1", { later: more });
  assert.equal(p.lede, "Amount comes to 2,503 in all.");
  const id = app.store.create({ type: "sheet", title: "Old" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "B2", values: [["Order", "Amount"], ["a", 1], ["b", 1], ["c", 1]] }, { op: "cells.set", at: "B6", values: more[0].values }]);
  const read = (range) => placeRows(app.sheets.live(id), (g) => app.sheets.rows(id, g), { sheet: "s1", range, columns: ["Order", "Amount"] }).rows.length;
  assert.equal(read("B2:C2005"), 2503);
  assert.equal(read("B2:C5"), 3, "a short range somebody chose stays as it is");
});

// ---------- when a row is

test("the number of a week, a month, a quarter or a day is never added up", async () => {
  const p = await turned("Week|Who|Hours / 48|Ann|38 / 48|Bo|20 / 49|Ann|40 / 49|Bo|16 / 50|Ann|36 / 50|Bo|24");
  assert.equal(p.lede, "Hours come to 174 in all. The highest is Ann, with 114.");
  assert.equal(p.tiles.length, 1);
  assert.match(p.rows[0], /^48\|Ann\|38 /);
  assert.equal((await turned("Week|Hours / 51|38 / 52|40 / 1|36 / 2|25")).lede, "Hours come to 139 in all. The highest is 52, with 40.");
  for (const [name, n] of [["Month", 12], ["Maand", 3], ["Quarter", 4], ["Kwartaal", 2], ["Day", 31], ["Fiscal month", 9]]) {
    assert.deepEqual((await turned(`Region|${name}|Sales / N|1|100 / S|${n}|200 / N|2|50`)).tiles, ["Sales, total 350 Highest: S, 57% of it"], name);
  }
  // days taken, a target a month and what is more than a year has: numbers like the others
  const q = await turned("Who|Days|Month|Sales week / Ann|3|40|100 / Bo|2|20|300");
  assert.deepEqual(q.tiles.map((t) => t.split(" Highest")[0]), ["Days, total 5", "Month, total 60", "Sales week, total 400"]);
});

// ---------- rates

test("a rate every row works out from the same two columns is one sum over the other, also without a total row", async () => {
  const p = await turned("Product|Revenue|Profit|Margin % / Desk|1000|100|=C2/B2 / Chair|400|40|=C3/B3 / Lamp|100|50|=C4/B4", { f: { "D2:D4": "0.0%" } });
  assert.equal(p.tiles[2], "Margin %, overall 12.7% Highest: Lamp, 50%");
  const q = await turned('Month|Orders|Revenue|Average order|Per click / Jan|10|1000|=C2/B2|=IF(B2=0,"",C2/B2) / Feb|100|2000|=C3/B3|=IF(B3>0,C3/B3,0) / Mar|1|500|=ROUND(C4/B4,2)|=IFERROR(C4/B4,"")');
  assert.match(q.tiles[2], /^Average order, overall 31\.53 /);
  assert.match(q.tiles[3], /^Per click, overall 31\.53 /);
  // one row typed over, an average under it, or divided by what each row has of its own: as it was
  assert.match((await turned("Product|Revenue|Profit|Margin % / Desk|1000|100|=C2/B2 / Chair|400|40|0.1 / Lamp|100|50|=C4/B4", { f: { "D2:D4": "0.0%" } })).tiles[2], /^Margin %, average 23\.3%/);
  assert.match((await turned("Product|Revenue|Profit|Margin % / Desk|1000|100|=C2/B2 / Chair|400|40|=C3/B3 / Lamp|100|50|=C4/B4 / Total|=SUM(B2:B4)|=SUM(C2:C4)|=AVERAGE(D2:D4)", { f: { "D2:D5": "0.0%" } })).tiles[2], /^Margin %, average 23\.3%/);
  assert.match((await turned("Product|Pieces|Pack size|Packs / Pen|100|10|=B2/C2 / Ink|60|6|=B3/C3")).tiles[2], /^Packs, total 20$/);
});
test("a rate times 100 is one sum over the other times 100, however it is written", async () => {
  for (const f of ["=C#/B#*100", "=100*C#/B#", "=C#*100/B#", "=(C#/B#)*100", "=ROUND(C#/B#*100,1)", "=IFERROR(C#/B#*100,0)", "=IF(B#=0,0,C#/B#*100)"]) {
    const r = (n) => f.replaceAll("#", n), p = await turned([["Product", "Revenue", "Profit", "Margin"], ["Desk", 1000, 100, r(2)], ["Chair", 400, 40, r(3)], ["Lamp", 100, 50, r(4)]]);
    assert.match(p.tiles[2], /^Margin, overall 12\.\d+ Highest: Lamp, 50$/, f);
  }
  // times 100 in some rows only, and a part of something (Revenue / 100 * Profit), are no such rate
  assert.doesNotMatch((await turned([["Product", "Revenue", "Profit", "Margin"], ["Desk", 1000, 100, "=C2/B2*100"], ["Chair", 400, 40, "=C3/B3"], ["Lamp", 100, 50, "=C4/B4*100"]])).tiles[2], /overall/);
  assert.match((await turned([["Product", "Cost", "Rate", "Fee"], ["Desk", 1000, 10, "=B2/100*C2"], ["Chair", 400, 5, "=B3/100*C3"], ["Lamp", 100, 20, "=B4/100*C4"]])).tiles.at(-1), /^Fee, total 140 /);
});

// ---------- hours, and names written twice

test("hours kept as times are a number of hours, and the page says so; times of the day stay times", async () => {
  const p = await turned([["Who", "Hours"], ["Ann", { v: 7.5 / 24, fmt: "hh:mm" }], ["Bo", { v: 8.25 / 24, fmt: "hh:mm" }], ["Cy", { v: 31.75 / 24, fmt: "[h]:mm" }], ["Total", "=SUM(B2:B4)"]], { f: { B5: "[h]:mm" } });
  assert.equal(p.lede, "Hours come to 47.50 in all. The highest is Cy, with 31.75.");
  assert.ok(p.notes.includes("“Hours” is counted in hours: 7:30 in the sheet is 7.5 here."), p.notes.join());
  assert.equal(p.rows[0], "Ann|7.50 / Bo|8.25 / Cy|31.75");
  assert.equal(p.counted, "3 rows counted; left out as total: “Total”.");
  // a sum put under the list with no word beside it
  assert.equal((await turned([["Plant", "Bed", "Price"], ["Beans", "North", 2.4], ["Peas", "North", 2.1], ["Carrots", "South", 1.8], [null, null, "=SUM(C2:C4)"]])).counted, "3 rows counted; left out as total: a row without a name.");
  const q = await turned([["Start", "End", "Who", "Break"], [9 / 24, 17 / 24, "Ann", 0.5 / 24], [8 / 24, 17.5 / 24, "Bo", 1 / 24]], { f: { "A2:B3": "h:mm", "D2:D3": "h:mm" } });
  assert.equal(q.lede, "Break comes to 1.5 in all. The highest is Bo, with 1.");
  assert.equal(q.rows[0], "9:00|17:00|Ann|0.5 / 8:00|17:30|Bo|1");
});

test("the row of names again in the middle of a list is no row", async () => {
  const p = await turned("Date|Region|Amount / 2026-11-02|N|10 / 2026-11-03|S|20 / Date|Region|Amount / 2026-11-04|N|30 / 2026-11-05|S|40");
  assert.equal(p.lede, "Amount comes to 100 in all. The highest is 2026-11-05, with 40.");
  assert.equal(p.counted, undefined);
  assert.equal(p.rows[0].split(" / ").length, 4);
});

// ---------- months

test("months without an order stand on the axis as 0, and the last month is held against the one before it", async () => {
  const p = await turned("Date|Amount / 2026-01-05|100 / 2026-01-20|200 / 2026-02-03|50 / 2026-02-17|60 / 2026-05-04|80 / 2026-05-09|90");
  assert.equal(p.charts[0], "Column chart: Amount by month. Jan 2026: 300; Feb 2026: 110; Mar 2026: 0; Apr 2026: 0; May 2026: 170.");
  assert.deepEqual(p.tiles, ["Amount, total 580 May 2026, up to 2026-05-09: 170, after 0 in Apr 2026"]);
  // over New Year, split by region
  const q = await turned("Date|Region|Amount / 2025-11-05|N|100 / 2025-11-20|S|200 / 2025-12-03|N|50 / 2025-12-17|S|60 / 2026-02-04|N|80 / 2026-02-09|S|90");
  assert.match(q.charts[0], /Jan 2026: N 0 and S 0/);
  // a year typed wrong makes no forty empty years
  const w = await turned("Date|Amount / 2026-01-05|100 / 2026-01-20|200 / 2026-02-03|50 / 2026-02-17|60 / 2026-03-04|80 / 2066-03-09|90");
  assert.equal(w.charts[0], "Column chart: Amount by month. Jan 2026: 300; Feb 2026: 110; Mar 2026: 80; Mar 2066: 90.");
});

test("an answer “Average” that happens to be the average of the ones above is said, with a click that counts it; one at the bottom is no question", async () => {
  const data = "Rating|Votes / Good|30 / Bad|10 / Average|20 / Poor|15";
  const p = await turned(data);
  assert.equal(p.counted, "“Average” 20 is left out as a total. Count it as a row 3 rows counted.");
  assert.equal((await turned(data, { params: { other: ["Average"] } })).lede, "Votes come to 75 in all. The highest is Good, with 30.");
  assert.equal((await turned("Rating|Votes / Good|30 / Bad|10 / Average|20")).counted, "2 rows counted; left out as total: “Average”.");
});

test("two codes of 17 digits stay two, also beside numbers; a number of 15 digits kept as text is still one", async () => {
  assert.deepEqual(tidyColumn(["12345678901234567", "12345678901234568", 5, 6, 7], null, "en-US"), ["12345678901234567", "12345678901234568", 5, 6, 7]);
  assert.deepEqual(tidyColumn(["123456789012345", "0.12345678901234567", "1,234.50"], null, "en-US"), [123456789012345, 0.12345678901234567, 1234.5]);
  const p = await turned([["Campaign", "Clicks"], [{ v: "12345678901234567" }, 10], [{ v: "12345678901234568" }, 20], [{ v: "12345678901234567" }, 5]]);
  assert.deepEqual(p.charts, ["Bar chart: Clicks by Campaign. 12345678901234568: 20; 12345678901234567: 15."]);
});

// ---------- the sheet's language

test("a Dutch sheet's dates and amounts kept as text are read the Dutch way, when the dashboard is made and when the sheet changes", async () => {
  const text = (s) => s.split(" / ").map((r) => r.split("|").map((v) => ({ v }))), nl = { op: "book.update", locale: "nl-NL" };
  const later = [{ op: "cells.set", at: "A8", values: text("12-3-2026|D|2.000") }];
  const feb = 1234.5 + 1500 + 99.5, mar = 2000 + 1010 + 1250;
  const rows = "Datum|Klant|Bedrag / 3-2-2026|A|1.234,50 / 5-2-2026|B|1.500 / 9-2-2026|C|99,5 / 4-3-2026|A|2.000 / 6-3-2026|B|1.010 / 11-3-2026|C|1.250";
  // all of it text, and a few among dates and numbers
  const some = text(rows); for (const [i, d, n] of [[1, "2026-02-03", 1234.5], [3, "2026-02-09", 99.5], [4, "2026-03-04", 2000], [6, "2026-03-11", 1250]]) { some[i][0] = { v: day(d), fmt: "d-m-yyyy" }; some[i][2] = n; }
  for (const data of [text(rows), some]) {
    const n = (v) => v.toLocaleString("nl-NL").replaceAll(".", "\\."), p = await turned(data, { ops: [nl] }), q = await turned(data, { ops: [nl], later });
    assert.match(p.tiles[0], new RegExp(`^Bedrag, total ${n(feb + mar)}(,00)? Mar 2026, up to 11-3-2026: ${n(mar)}`));
    assert.match(q.tiles[0], new RegExp(`^Bedrag, total ${n(feb + mar + 2000)}(,00)? Mar 2026, up to 12-3-2026: ${n(mar + 2000)}`));
  }
  // in an American sheet 3-2-2026 may be somebody else's: the labels stay as they are
  assert.match((await turned(text(rows))).tiles[0], /Highest: 4-3-2026/);
});

// ---------- figures in the sheet's own language

test("a Dutch, German or French sheet's dashboard writes its figures as the sheet does, and its own check agrees", async () => {
  const rows = [["Datum", "Winkel", "Omzet"], ["2026-01-05", "Utrecht", 234.5], ["2026-01-19", "Leiden", 450.25], ["2026-02-03", "Utrecht", 1234], ["2026-02-14", "Leiden", 80.75], ["2026-03-02", "Utrecht", 310], ["2026-03-20", "Leiden", 1.5]];
  // (lang: the browser and the page are English, as a Dutch person's may be)
  const say = async (locale) => { const p = await turned(rows, { f: { "C2:C7": "€#,##0.00" }, ops: [{ op: "book.update", locale }], lang: "en" }), plain = (t) => t.replace(/[\u00a0\u202f]/g, " "); return { p, lede: plain(p.lede), all: plain([p.lede, ...p.tiles, ...p.charts, ...p.rows].join(" ")) }; };
  for (const [l, total, feb, row] of [["nl-NL", "2.311", "1.315", "€80,75"], ["de-DE", "2.311", "1.315", "€80,75"], ["fr-FR", "2 311", "1 315", "€80,75"], ["en-GB", "2,311", "1,315", "€80.75"]]) {
    const x = await say(l);
    assert.equal(x.lede, `Omzet comes to €${total} in all. The highest is Feb 2026, with €${feb}.`, l);
    assert.ok(x.all.includes(row), l);
    assert.equal(x.p.dom.document.documentElement.dataset.numbers, l);
  }
});

// ---------- under a budget

test("a sheet that is under its budget says how far, and the page's own check finds nothing wrong with it", async () => {
  // (turned() asks that the check passed: €2,800 stood there with a red mark, as its number was -2,800)
  const p = await turned([["Category", "Budget", "Spent"], ["Travel", 1700, 400], ["Rent", 800, 650], ["Food", 1600, 450], ["Ads", 1700, 1500]], { f: { "B2:C5": "€#,##0" } });
  assert.equal(p.lede, "Spent comes to €3,000, €2,800 under the budget of €5,800.");
  // months side by side, against what was planned for each; by hand 90 + 80 + 95 + 70 = 335 of 4 × 100, and 40 + 45 + 50 + 30 = 165 of 4 × 50
  const q = await turned([["Category", "Budget per month", "Jan", "Feb", "Mar", "Apr"], ["Food", 100, 90, 80, 95, 70], ["Energy", 50, 40, 45, 50, 30], ["Clothes", 30, 10, 25, 30, 15]], { f: { "B2:F4": "€#,##0" } });
  assert.match(q.lede, /^Jan to Apr comes to €580, €140 under the budget of €720\./);
  assert.match(q.tiles[0], /€140 under the budget so far/);
});

// ---------- five more

test("months side by side against a budget: behind a filter the plan is still for all the months there are", async () => {
  const p = await turned("Category|Kind|Budget|Jan|Feb|Mar|Apr / Rent|Fixed|900|900|900|900|900 / Power|Fixed|120|130|125|118|122 / Food|Daily|400|420|390|410|380 / Bus|Daily|60|55|61|60|58 / Gifts|Now and then|50|80|0|0|40 / Trips|Now and then|150|300|0|0|0", { params: { pick1: "Now and then" } });
  // by hand: 80 + 40 + 300 = 420, in four months of 50 + 150 = 200 each: 800
  assert.equal(p.lede, "Jan to Apr comes to 420, 380 under the budget of 800.");
  assert.deepEqual(p.tiles, ["Against the budget 380 under the budget so far, 47.5%", "The last month 40 Apr: 160 under the budget", "A month on average 105 the budget is 200"]);
});

test("whether a budget is for one month or for all of them is read from the months there are by then, and the chart goes with it", async () => {
  const first = "Category|Budget|Jan|Feb|Mar|Apr|May|Jun / Rent|900|200|0|0|0|0|0 / Power|120|30|0|0|0|0|0 / Food|400|120|0|0|0|0|0 / Bus|60|15|0|0|0|0|0";
  const one = await turned(first);
  // by hand: 200 + 30 + 120 + 15 = 365 of 1,480
  assert.equal(one.lede, "Jan comes to 365, 1,115 under the budget of 1,480.");
  assert.ok(one.tiles.includes("A month on average 365 1 month"), one.tiles.join(" | "));
  const p = await turned(first, { later: [{ op: "cells.set", at: "D2", values: [[900, 880], [125, 118], [390, 410], [61, 60]] }] });
  // by hand: 365 + 1,476 + 1,468 = 3,309, of 3 x 1,480 = 4,440
  assert.equal(p.lede, "Jan to Mar comes to 3,309, 1,131 under the budget of 4,440.");
  assert.equal(p.charts[1], "Column chart: Over or under the budget, month by month. Over by Month. Jan: minus 1,115; Feb: minus 4; Mar: minus 12.");
  assert.ok(p.all(".card h2, .card h3").some((h) => h.textContent === "Over or under the budget, month by month"));
  // a year's budget with the insurance in January: made as one month's, read as the year's once February is there too
  const y = await turned("Category|Budget|Jan|Feb|Mar|Apr / Rent|12000|1000|0|0|0 / Insurance|3000|3000|0|0|0 / Power|1800|3000|0|0|0", { later: [{ op: "cells.set", at: "D2", values: [[1000, 1000], [0, 0], [150, 150]] }] });
  // by hand: 7,000 + 1,150 + 1,150 = 9,300, of 16,800
  assert.equal(y.lede, "Jan to Mar comes to 9,300, 7,500 under the budget of 16,800. Most over: Power, by 1,500.");
  assert.ok(y.charts.some((c) => /^Column chart: Total by month\. .*Jan: 7,000; Feb: 1,150; Mar: 1,150\.$/.test(c)), y.charts.join("\n"));
});

test("cancelled bookings by members are bookings, not members who have left; payments of one who left were paid", async () => {
  const B = [["Ada", "Court 1", 12, "Paid"], ["Ben", "Court 2", 15, "Paid"], ["Cleo", "Court 1", 12, "Cancelled"], ["Dan", "Hall", 40, "Paid"], ["Ada", "Court 2", 15, "Paid"], ["Eve", "Court 1", 12, "Paid"], ["Finn", "Hall", 40, "Cancelled"], ["Gus", "Court 1", 12, "Paid"], ["Ben", "Court 1", 12, "Paid"], ["Hana", "Court 2", 15, "Paid"], ["Ivo", "Hall", 40, "Paid"], ["Jan", "Court 1", 12, "Paid"], ["Cleo", "Court 2", 15, "Paid"], ["Dan", "Court 1", 12, "Cancelled"], ["Eve", "Hall", 40, "Paid"], ["Ada", "Court 1", 12, "Paid"]];
  const list = (rows) => turned([["Booking", "Member", "Place", "Date", "Amount", "Status"], ...rows.map(([m, place, n, s], i) => [`B${101 + i}`, m, place, { v: day("2026-11-02") + i * 2, fmt: "yyyy-mm-dd" }, n, s])]);
  const p = await list(B);
  // by hand: all sixteen 316; the three cancelled 12 + 40 + 12 = 64
  assert.match([p.lede, ...p.tiles].join(" | "), /\b316\b/);
  assert.equal(p.counted, "16 rows counted. 3 say “Cancelled”, 64 of “Amount”, and are counted. Leave them out");
  // each member once so far: still bookings; by hand 12 + 15 + 12 + 40 = 79
  assert.equal((await list(B.slice(0, 4))).counted, "4 rows counted. 1 says “Cancelled”, 12 of “Amount”, and is counted. Leave it out");
  // Bo has left, and what Bo paid in January and February was paid; by hand 3 x 10 + 3 x 12 + 2 x 10 = 86
  const paid = await turned("Member|Month|Fee|Status / Ann|Jan|10|Active / Bo|Jan|10|Left / Cy|Jan|10|Active / Ann|Feb|12|Active / Bo|Feb|12|Left / Cy|Feb|12|Active / Ann|Mar|10|Active / Cy|Mar|10|Active");
  assert.match([paid.lede, ...paid.tiles].join(" | "), /\b86\b/);
  // two members called Jan, and one of the others has left: by hand 5 x 20 = 100
  const names = await turned("Name|Status|Contributie / Jan|Active|20 / Piet|Left|20 / Jan|Active|20 / Ada|Active|20 / Eva|Active|20 / Bas|Active|20");
  assert.match(names.lede, /comes to 100 in all\./);
});

test("a short list of members: a column of their names says nothing about who has left, the one called Status does", async () => {
  const p = await turned("Member|Fee|Status / Ada|100|Paid / Ben|100|Paid / Cleo|100|Left / Dan|100|Paid / Eve|50|Paid / Finn|50|Paid");
  // by hand: 3 x 100 + 2 x 50 = 400
  assert.equal(p.lede, "Fee comes to 400 in all.");
  assert.equal(p.counted, "5 rows counted. 1 who has left, by “Status”, isn't in the figures. Count them too");
});

test("a last row whose one number happens to add up is a row where it has fewer of another thing than one above it; an average there says nothing", async () => {
  const p = await turned("Channel|Visits|Orders|Conversion % / Mail|1000|50|5 / Ads|9000|90|1 / Shop|500|60|12 / Search|4000|200|5");
  // by hand: 1,000 + 9,000 + 500 + 4,000 = 14,500 and 50 + 90 + 60 + 200 = 400
  assert.deepEqual(p.tiles.slice(0, 2), ["Visits, total 14,500 Highest: Ads, 62% of it", "Orders, total 400 Highest: Search, 50% of it"]);
  assert.match(p.counted, /“Search” 4,000 is counted as a row\. Leave it out as a total/);
  // the days an order takes, over all shops: their average by orders, (10 x 2 + 20 x 5 + 70 x 9) / 100 = 7.5, so 8; by hand 100 orders
  const all = await turned("Shop|Orders|Days / North|10|2 / South|20|5 / East|70|9 / All shops|100|8");
  assert.match(all.tiles[0], /^Orders, total 100 /);
  // the first row over the ones it adds up stays as it was read
  const top = await turned("Course|Amount|Places / Course A|400|10 / Course B|150|12 / Course C|130|8 / Course D|120|9");
  assert.match([top.lede, ...top.tiles].join(" | "), /\b400\b/);
});

test("the numbers over a price's columns have their cents, as its table: 5.60 beside 6.15; whole amounts and one decimal stay short", async () => {
  const over = async (data, f) => (await turned(data, { f })).all('[data-draw^="chart"] svg text[text-anchor="middle"]').map((e) => e.textContent.trim()).filter((t) => /^\d+(\.\d+)?$/.test(t));
  const sown = (prices) => "Sown|Plant|Cost / " + ["2026-04-12|Beans", "2026-03-20|Peas", "2026-04-02|Carrots", "2026-04-20|Beetroot", "2026-05-01|Lettuce", "2026-03-05|Tomato", "2026-05-10|Basil"].map((r, i) => `${r}|${prices[i]}`).join(" / ");
  assert.deepEqual(await over(sown([2.4, 2.1, 1.8, 1.95, 1.2, 3.5, 2.75]), { "C2:C8": "0.00" }), ["5.60", "6.15", "3.95"]);
  assert.deepEqual(await over(sown([2, 2, 1, 1, 1, 3, 2]), { "C2:C8": "0.00" }), ["5", "4", "3"]);
  assert.deepEqual(await over(sown([2.4, 2.1, 1.8, 1.9, 1.2, 3.5, 2.7]), { "C2:C8": "0.0" }), ["5.6", "6.1", "3.9"]);
});
