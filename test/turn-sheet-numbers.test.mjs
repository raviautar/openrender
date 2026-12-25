// A sheet made into a dashboard: are its figures the sheet's? Small sheets, counted by hand, turned and their page run in
// the dashboard runtime on a fake DOM. Cells are parted by | and rows by " / "; in every case the page's own check passes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame, hear } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

const rowsOf = (s) => s.split(" / ").map((r) => r.split("|").map((c) => (c === "" ? null : /^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c)));
// quick: only what the headline says, without waiting for the check. f: number formats by range; ops: more of the sheet, before; later: changes to the sheet after the dashboard was made.
async function turned(data, { f = {}, ops = [], later = [], params = {}, quick = false } = {}) {
  const id = app.store.create({ type: "sheet", title: "Book" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: typeof data === "string" ? rowsOf(data) : data }, ...Object.entries(f).map(([range, fmt]) => ({ op: "cells.format", range, fmt })), ...ops]);
  const made = T.turnInto(id, "data");
  for (const o of later) app.sheets.ops(id, [o]);
  const d = app.dash.read(made.id), html = d.files["index.html"];
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params, user: "you", theme: "light", mode: "select", scripts: [] } });
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? d.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = await app.dash.run(made.id, k);
  const from = dom.posted.length;
  dom.win.send({ t: "data", results });
  const report = () => dom.posted.slice(from).filter((m) => m.t === "report" && m.check).at(-1);
  const ready = () => (quick ? !/—/.test(dom.document.querySelector("#lede")?.textContent || "—") : report());
  for (const end = Date.now() + 20000; !ready() && Date.now() < end;) await tick();
  if (!quick) await tick(60);
  const said = (e) => e.textContent.replace(/\s+/g, " ").trim(), all = (s) => [...dom.document.querySelectorAll(s)];
  if (!quick) assert.equal(report()?.check.state, "passed", JSON.stringify(report()?.check.page));
  return {
    dom, d, left: made.left, all,
    lede: all("#lede").map(said)[0], tiles: all(".tiles section").map(said),
    charts: all('[data-draw^="chart"]').map((e) => e.querySelector("svg")?.getAttribute("aria-label") || said(e)),
    rows: all("tbody[data-draw]").map((b) => b.children.map((r) => r.children.map((c) => c.textContent).join("|")).join(" / ")),
    also: all("#also").map(said)[0],
  };
}
const lede = async (data, o) => (await turned(data, { quick: true, ...o })).lede;

// ---------- total rows

test("subtotals and a grand total are no rows: in the middle, at the bottom, worked out or typed", async () => {
  for (const [a, b, c] of [["=SUM(C2:C3)", "=SUM(C5:C6)", "=C4+C7"], [300, 700, 1000]]) {
    const p = await turned(`Region|Product|Sales / North|A|100 / North|B|200 / North total||${a} / South|A|300 / South|B|400 / South total||${b} / Grand total||${c}`);
    assert.equal(p.lede, "Sales come to 1,000 in all. The highest is South, with 700.");
    assert.deepEqual(p.tiles, ["Sales, total 1,000 Highest: South, 70% of it"]);
    assert.deepEqual(p.charts, ["Bar chart: Sales by Region. South: 700; North: 300."]);
    assert.equal(p.rows[0], "North|A|100 / North|B|200 / South|A|300 / South|B|400");
  }
});

test("totals typed over the rows they add up are no rows: a grand total on top, a subtotal heading each region", async () => {
  const S = "North|Anna|120 / North|Bram|180", T = "South|Cees|150 / South|Dirk|250", E = "East|Eva|100 / East|Femke|200";
  for (const [shape, data] of [
    ["grand total on top, subtotals under", `Region|Rep|Sales / Grand total||1000 / ${S} / North subtotal||300 / ${T} / South subtotal||400 / ${E} / East subtotal||300`],
    ["grand total and subtotals on top", `Region|Rep|Sales / Grand total||1000 / North total||300 / ${S} / South total||400 / ${T} / East total||300 / ${E}`],
    ["the grand total adds everything under it, halved", `Region|Rep|Sales / Grand total||=SUM(C3:C11)/2 / ${S} / North subtotal||300 / ${T} / South subtotal||400 / ${E} / East subtotal||300`],
    ["subtotals on top, the grand total under", `Region|Rep|Sales / North total||300 / ${S} / South total||400 / ${T} / East total||300 / ${E} / Grand total||1000`],
  ]) {
    const p = await turned(data);
    assert.equal(p.lede, "Sales come to 1,000 in all. The highest is South, with 400.", shape);
    assert.deepEqual(p.charts, ["Bar chart: Sales by Region. South: 400; North: 300; East: 300."], shape);
    assert.equal(p.rows[0], "North|Anna|120 / North|Bram|180 / South|Cees|150 / South|Dirk|250 / East|Eva|100 / East|Femke|200", shape);
  }
  // a name with a total word in it over rows that don't add up to it stays a row
  assert.equal(await lede("Company|Sales / Total Energies|300 / Shell|100 / BP|250"), "Sales come to 650 in all. The highest is Total Energies, with 300.");
});

test("a blank row between regions: every region is counted, its subtotals and the grand total are not", async () => {
  const p = await turned("Region|Rep|Sales / North|Anna|120 / North|Bram|180 / North subtotal||=SUM(C2:C3) /  / South|Cees|150 / South|Dirk|250 / South subtotal||400 /  / East|Eva|100 / East|Femke|200 / East subtotal||=SUM(C10:C11) /  / Grand total||=C4+C8+C12");
  assert.equal(p.lede, "Sales come to 1,000 in all. The highest is South, with 400.");
  assert.equal(p.rows[0], "North|Anna|120 / North|Bram|180 / South|Cees|150 / South|Dirk|250 / East|Eva|100 / East|Femke|200");
  assert.equal(p.also, undefined);
  // without subtotals, a last region of one row too
  assert.equal(await lede("Region|Rep|Sales / North|Anna|120 / North|Bram|180 /  / South|Cees|150 / South|Dirk|250 /  / East|Eva|100"), "Sales come to 800 in all. The highest is South, with 400.");
  // a row put in a region later, with a note under the sheet: the dashboard reads on past the blank rows
  assert.equal(await lede("Region|Rep|Sales / North|Anna|120 / North|Bram|180 /  / South|Cees|150 / South|Dirk|250 /  /  / Notes", { later: [{ op: "rows.insert", at: 6, count: 1 }, { op: "cells.set", at: "A6", values: [["South", "Joe", 1000]] }] }), "Sales come to 1,700 in all. The highest is South, with 1,400.");
});

test("a table the sheet made by itself while someone typed doesn't stop the dashboard at a blank row; one made on purpose says what it counts", async () => {
  const typed = "Region|Rep|Amount / North|Ada|100 / South|Bo|200 /  / East|Cy|150 / West|Di|250";
  // made by the sheet as the first rows were typed, or before 23 Dec without a mark: every region
  for (const mark of [{ auto: true }, {}]) {
    const p = await turned(typed, { ops: [{ op: "table.add", range: "A1:C3", ...mark }] });
    assert.match(p.lede, /Amount comes to 700 in all/, JSON.stringify(mark));
    assert.ok(!p.all(".note").some((e) => /Counts the table/.test(e.textContent)), JSON.stringify(mark));
  }
  // made on purpose: that table, and a line that says which rows it covers and what is under it
  const own = await turned(typed, { ops: [{ op: "table.add", range: "A1:C3", own: true }] });
  assert.match(own.lede, /Amount comes to 300 in all/);
  assert.match(own.all(".note").map((e) => e.textContent).join(" "), /Counts the table A1:C3 on “Sheet1”; rows 5 to 6 under it, past an empty row, are not in it\./);
  // named or filtered before 23 Dec: somebody's own too
  assert.match((await turned(typed, { quick: true, ops: [{ op: "table.add", range: "A1:C3", name: "First two" }] })).lede, /300 in all/);
  // naming a table the sheet made makes it the person's own
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: rowsOf(typed) }, { op: "table.add", range: "A1:C3", auto: true, id: "t1" }]);
  assert.equal(m.sheets.s1.tables[0].auto, true);
  applySheetOps(m, [{ op: "table.update", table: "t1", name: "Regions" }]);
  assert.deepEqual([m.sheets.s1.tables[0].auto, m.sheets.s1.tables[0].own], [undefined, true]);
});

test("what stands under a table after a blank row and isn't more of its rows stays out", async () => {
  for (const [what, data, f] of [
    ["a target under regions", "Region|Rep|Sales / North|Anna|120 / North|Bram|180 /  / South|Cees|150 / South|Dirk|250 /  / Target||5000"],
    ["a target under subtotalled regions", "Region|Rep|Sales / North|Anna|120 / North|Bram|180 / North subtotal||=SUM(C2:C3) /  / South|Cees|150 / South|Dirk|250 / South subtotal||=SUM(C6:C7) /  / Target||5000"],
    ["a target under two columns", "Region|Sales / North|300 / South|400 /  / Target|900"],
    ["percentages under amounts", "Region|Sales / North|300 / South|400 /  / Growth|0.05 / Tax|0.21", { "B5:B6": "0%" }],
  ]) assert.equal(await lede(data, { f }), "Sales come to 700 in all. The highest is South, with 400.", what);
  const p = await turned("Region|Sales / North|300 / South|400 / East|50 /  / Region|Costs / North|10 / South|30");
  assert.equal(p.rows[0], "North|300 / South|400 / East|50");
  assert.deepEqual(p.charts.length, 2);
});

test("a typed total is known by its word and its sum, in English, Dutch and German", async () => {
  for (const word of ["Total 2026", "Total", "Grand total", "Totaal", "Eindtotaal", "Gesamt", "Summe", "Totale"]) {
    assert.equal(await lede(`Region|Sales / North|100 / South|300 / East|200 / ${word}|600`), "Sales come to 600 in all. The highest is South, with 300.", word);
  }
  // a total in words nobody listed, worked out at the bottom, and one without a word
  assert.equal(await lede("Region|Sales / North|100 / South|300 / East|200 / Tutti|=SUM(B2:B4)"), "Sales come to 600 in all. The highest is South, with 300.");
  assert.equal(await lede("Region|Sales / North|100 / South|300 / East|200 / |=SUM(B2:B4)"), "Sales come to 600 in all. The highest is South, with 300.");
  assert.equal(await lede("Region|P|Sales / North|A|100 / North|B|201 / North average||150.5 / South|A|300 / South|B|400 / South average||350"), "Sales come to 1,001 in all. The highest is South, with 700.");
  assert.equal(await lede("Rating|Votes / Poor|4 / Average|5 / Good|5"), "Votes come to 14 in all.");
  // an average typed under the rows, and cents that were rounded one by one
  assert.equal(await lede("Region|Sales / North|100 / South|300 / East|200 / Gemiddeld|200"), "Sales come to 600 in all. The highest is South, with 300.");
  assert.equal(await lede("Region|Share of cost / North|33.33 / South|33.33 / East|33.33 / Total|100"), "Share of cost is 33.33 on average.");
});

test("a total over its rows, quarters among the months, and a total column beside its parts", async () => {
  for (const total of [600, "=SUM(B3:B5)"]) assert.equal(await lede(`Region|Sales / Total|${total} / North|100 / South|300 / East|200`), "Sales come to 600 in all. The highest is South, with 300.");
  assert.equal((await turned("Month|Sales / Jan|1 / Feb|2 / Mar|3 / Q1|=SUM(B2:B4) / Apr|4 / May|5 / Jun|6 / Q2|=SUM(B6:B8) / Year|=B5+B9")).tiles[0], "Sales, total 21 Jun: 6, 20% up on May");
  // the periods' own Total leads (LOG Sheets 3), and stays out of the charts
  assert.equal(await lede("Winkel|Q1|Q2|Totaal / A|1|2|3 / B|4|5|9 / C|7|8|15"), "The total is 27. The highest is C, with 15.");
  assert.equal((await turned("Artikel|Aantal|Totaal / Pen|2|20 / Pad|5|10 / Ink|1|30")).tiles[1], "Totaal 60 Highest: Ink, 50% of it");
});

test("an invoice adds up to its own total, with the tax as a row", async () => {
  const p = await turned("Item|Amount / Design|1000 / Build|3000 / Subtotal|=SUM(B2:B3) / VAT 21%|=B4*0.21 / Total|=B4+B5", { f: { "B2:B6": "€#,##0" } });
  assert.equal(p.lede, "Amount comes to €4,840 in all. The highest is Build, with €3,000.");
  assert.equal(p.rows[0], "Design|€1,000 / Build|€3,000 / VAT 21%|€840");
});

test("a name with a total word in it that adds nothing up stays a row", async () => {
  // only the word, adding up nothing, smaller than a row beside it: a company called Total more likely than a total gone
  // stale, so a row; said, with one click to read it the other way
  for (const t of ["Company|Sales / Shell|100 / BP|300 / Total|250 / Eni|200", "Company|Sales / Shell|100 / BP|300 / Eni|200 / Total|250"]) {
    const p = await turned(t);
    assert.equal(p.all("#counted")[0].textContent, "“Total” 250 is counted as a row. Leave it out as a total 4 rows counted.");
    assert.equal(p.all("#counted button")[0].textContent, "Leave it out as a total");
    // by hand: 100 + 300 + 250 + 200 = 850
    assert.equal(p.lede, "Sales come to 850 in all. The highest is BP, with 300.");
    // the other reading, clicked: 600, and said the other way round
    const q = await turned(t, { params: { other: ["Total"] } });
    assert.equal(q.lede, "Sales come to 600 in all. The highest is BP, with 300.");
    assert.equal(q.all("#counted")[0].textContent, "“Total” 250 is left out as a total, though its rows add up to " + (t.endsWith("250") ? "600" : "400") + ". Count it as a row 3 rows counted.");
  }
  assert.equal(await lede("Company|Sales / Shell|100 / Total Energies|300 / Eni|200 / Total|600"), "Sales come to 600 in all. The highest is Total Energies, with 300.");
  assert.equal(await lede("Band|Sales / Queen|10 / Muse|3 / Sum 41|12"), "Sales come to 25 in all. The highest is Sum 41, with 12.");
  assert.equal(await lede("Damage|Cars / Scratch|11 / Dent|5 / Total loss|5 / Glass|2"), "Cars come to 23 in all. The highest is Scratch, with 11.");
});

test("the dashboard follows rows put in, taken out and totalled later", async () => {
  const T4 = "Region|Sales / North|100 / South|300 / East|200 / Total|=SUM(B2:B4)";
  const put = (row, label, n) => [{ op: "rows.insert", at: row, count: 1 }, { op: "cells.set", at: `A${row}`, values: [[label, n]] }];
  assert.equal(await lede(T4, { later: put(3, "West", 1000) }), "Sales come to 1,600 in all. The highest is West, with 1,000.");
  // right above the total, where its own sum doesn't reach
  assert.equal(await lede(T4, { later: put(5, "West", 1000) }), "Sales come to 1,600 in all. The highest is West, with 1,000.");
  assert.equal(await lede(T4, { later: [{ op: "rows.delete", at: 3, count: 1 }] }), "Sales come to 300 in all. The highest is East, with 200.");
  assert.equal(await lede(T4, { later: [{ op: "rows.delete", at: 3, count: 2 }] }), "Sales come to 100 in all. The highest is North, with 100.");
  assert.equal(await lede("Region|Sales / North|10 / South|20 / East|30", { later: [{ op: "cells.set", at: "A5", values: [["Total", "=SUM(B2:B4)"]] }] }), "Sales come to 60 in all. The highest is East, with 30.");
  assert.equal(await lede("Regio|Omzet / Noord|10 / Zuid|20 / Oost|30", { later: [{ op: "cells.set", at: "A5", values: [["Totaal", 60]] }] }), "Omzet comes to 60 in all. The highest is Oost, with 30.");
  // a title over it and a column beside it, put in later: the same cells
  assert.equal(await lede(T4, { later: [{ op: "rows.insert", at: 1, count: 1 }, { op: "cells.set", at: "A1", values: [["Sales of 2026"]] }, { op: "cols.insert", at: "A", count: 1 }, { op: "cells.set", at: "B7", values: [["West", 1000]] }] }), "Sales come to 1,600 in all. The highest is West, with 1,000.");
  // what stands under the table when the dashboard is made stays out of it
  const p = await turned([["Region", "Sales"], ["North", 100], ["South", 300], ["Total", "=SUM(B2:B3)"], [], [], ["Target", 900]]);
  assert.equal(p.lede, "Sales come to 400 in all. The highest is South, with 300.");
  assert.match(p.also, /Target ?900/);
});

test("the total under a named table isn't a row of it, nor what it loses when the table grows", async () => {
  const o = { ops: [{ op: "table.add", range: "A1:B4", name: "Shops" }] };
  const T4 = "Region|Sales / North|100 / South|300 / East|200 / Total|=SUM(B2:B4)";
  assert.equal(await lede(T4, o), "Sales come to 600 in all. The highest is South, with 300.");
  assert.equal(await lede(T4, { ...o, later: [{ op: "rows.insert", at: 3, count: 1 }, { op: "cells.set", at: "A3", values: [["West", 1000]] }] }), "Sales come to 1,600 in all. The highest is West, with 1,000.");
});

test("a formula over the months before is data, one month or many", async () => {
  const p = await turned("Month|Sales|Average of last 3 / Jan|100| / Feb|200| / Mar|300| / Apr|400|=AVERAGE(B2:B4) / May|500|=AVERAGE(B3:B5) / Jun|600|=AVERAGE(B4:B6)");
  assert.equal(p.lede, "Sales come to 2,100 in all. The highest is Jun, with 600.");
  assert.equal(p.tiles[0], "Sales, total 2,100 Jun: 600, 20% up on May");
  assert.equal(await lede("Month|Sales|Average of last 3 / Jan|100| / Feb|200| / Mar|300| / Apr|400|=AVERAGE(B2:B4)"), "Sales come to 1,000 in all. The highest is Apr, with 400.");
  // a forecast in the same column, its window sliding along
  assert.equal(await lede("Month|Sales / Jan|100 / Feb|200 / Mar|300 / Apr|=AVERAGE(B2:B4) / May|=AVERAGE(B3:B5)"), "Sales come to 1,033 in all. The highest is Mar, with 300.");
  // a running total is data too
  const r = await turned("Month|Sales|So far / Jan|10|=SUM(B$2:B2) / Feb|20|=SUM(B$2:B3) / Mar|30|=SUM(B$2:B4)");
  assert.equal(r.rows[0], "Jan|10|10 / Feb|20|30 / Mar|30|60");
});

// ---------- what a column adds up to

test("a rate takes its total from the sums it is worked out from", async () => {
  const p = await turned("Campaign|Visits|Orders|Conversion / A|1000|10|=C2/B2 / B|100|20|=C3/B3 / C|100|30|=C4/B4 / Total|=SUM(B2:B4)|=SUM(C2:C4)|=C5/B5", { f: { "D2:D5": "0%" } });
  assert.equal(p.tiles[2], "Conversion, overall 5% Highest: C, 30%");
  // rates typed as numbers: nothing says what they are made of, so the plain average, called one
  const q = await turned("Campaign|Visits|Orders|Conversion / A|1000|10|0.01 / B|100|20|0.2 / C|100|30|0.3", { f: { "D2:D4": "0%" } });
  assert.equal(q.tiles[2], "Conversion, average 17% Highest: C, 30%");
});

test("the formula under a column says whether it adds up", async () => {
  const p = await turned("Server|Peak|Response time|Jobs / a|40|100|1 / b|90|200|2 / c|70|300|3 / Summary|=MAX(B2:B4)|=ROUND(AVERAGE(C2:C4),0)|=ROUND(SUM(D2:D4),2)");
  assert.deepEqual(p.tiles, ["Response time, average 200 Highest: c, 300", "Jobs, total 6 Highest: c, 50% of it"]);
  assert.equal((await turned("Region|Share / N|0.5 / S|0.3 / E|0.2 / Total|=SUM(B2:B4)", { f: { "B2:B5": "0%" } })).tiles[0], "Share, total 100% Highest: N, 50% of it");
  assert.equal(await lede("Region|Sales / N|5 / S|3 / E|2 / Total|=B2+B3+B4"), "Sales come to 10 in all. The highest is N, with 5.");
});

test("periods side by side over rows that are worked out from each other: each row on its own, nothing added up", async () => {
  const PL = "Line|Jan|Feb|Mar / Revenue|1000|1200|1500 / Costs|600|700|800 / Profit|=B2-B3|=C2-C3|=D2-D3";
  const p = await turned(PL, { f: { "B2:D4": "€#,##0" } });
  assert.equal(p.lede, "In Mar, Revenue is €1,500 and Profit is €700.");
  assert.deepEqual(p.tiles, ["Revenue, Mar €1,500 25% up on Feb", "Costs, Mar €800 14% up on Feb", "Profit, Mar €700 40% up on Feb"]);
  // typed, without formulas
  assert.deepEqual((await turned("Post|Jan|Feb|Mrt / Omzet|10|12|15 / Kosten|6|7|8 / Over|4|5|7")).tiles, ["Omzet, Mrt 15 25% up on Feb", "Kosten, Mrt 8 14% up on Feb", "Over, Mrt 7 40% up on Feb"]);
  // with a total of some of the rows: every row is kept
  const q = await turned("Line|Q1|Q2|Q3 / Revenue|1000|1200|3000 / Rent|100|100|100 / Wages|500|600|700 / Total costs|=SUM(B3:B4)|=SUM(C3:C4)|=SUM(D3:D4) / Profit|=B2-B5|=C2-C5|=D2-D5");
  assert.equal(q.lede, "In Q3, Revenue is 3,000 and Profit is 2,200.");
  assert.equal(q.rows[0].split(" / ").length, 5);
  // one column of amounts
  assert.equal(await lede("Line|Amount / Revenue|1000 / Costs|600 / Profit|=B2-B3"), "Revenue is 1,000 and Profit is 400.");
  // a figure and a percentage under each other
  const k = await turned("What|Value / Revenue|1000 / Margin|0.25 / Costs|750", { f: { B2: "€#,##0", B3: "0%", B4: "€#,##0" } });
  assert.deepEqual(k.tiles, ["Revenue €1,000", "Margin 25%", "Costs €750"]);
  assert.equal(k.rows[0], "Revenue|€1,000 / Margin|25% / Costs|€750");
});

test("periods side by side over rows that do add up keep their total", async () => {
  for (const total of ["", " / Total|=SUM(B2:B4)|=SUM(C2:C4)|=SUM(D2:D4)", " / Totaal|12|15|18"]) {
    const p = await turned(`Shop|Q1|Q2|Q3 / A|1|2|3 / B|4|5|6 / C|7|8|9${total}`);
    assert.equal(p.lede, "Q3 comes to 18 in all. The highest is C, with 9.");
    assert.equal(p.tiles[2], "Q3, total 18 20% up on Q2");
  }
  const y = await turned("Region|2024|2025 / N|100|150 / S|200|300", { f: { "B1:C1": "#,##0" } });
  assert.equal(y.lede, "2025 comes to 450 in all. The highest is S, with 300.");
  assert.equal(y.tiles[1], "2025, total 450 50% up on 2024");
});

test("two currencies in one column are never added up, and each row keeps its own", async () => {
  const p = await turned("Country|Revenue / NL|100 / US|200 / UK|50", { f: { B2: "€#,##0", B3: "$#,##0", B4: "£#,##0" } });
  assert.equal(p.lede, "3 rows in Country.");
  assert.equal(p.rows[0], "NL|€100 / US|$200 / UK|£50");
  const q = await turned("Country|Revenue / NL|100 / CH|200 / FR|50", { f: { B2: "€#,##0", B3: '#,##0 "CHF"', B4: "€#,##0" } });
  assert.equal(q.rows[0], "NL|€100 / CH|200 CHF / FR|€50");
  assert.equal(q.lede, "3 rows in Country.");
  // a cell without a format among euros is a euro amount without a sign
  assert.equal(await lede("Country|Revenue / NL|100 / DE|200 / FR|50", { f: { B2: "€#,##0", B3: "€#,##0" } }), "Revenue comes to 350 in all. The highest is DE, with 200.");
});

// ---------- names of columns

test("ids, ranks and codes are no figures, in three languages", async () => {
  const names = ["order_id", "customerId", "Order number", "Klantnummer", "Bestellnr", "Postcode", "Rank", "Kundennummer"];
  const p = await turned([["Who", ...names, "Qty"], ...[["Ann", 4711, 2], ["Bo", 4725, 1], ["Cy", 4733, 5]].map(([who, id, n]) => [who, ...names.map(() => id), n])]);
  assert.equal(p.lede, "Qty comes to 8 in all. The highest is Cy, with 5.");
  assert.equal(p.tiles.length, 1);
  assert.equal(p.rows[0].split(" / ")[0], ["Ann", ...names.map(() => 4711), 2].join("|"));
});

test("days with a time behind them, as web tools write them, go by month like days do; a balance keeps the latest of the day", async () => {
  const at = [["2026-01-03 23:50", 9], ["2026-02-08 07:13", 26], ["2026-03-13 14:26", 43], ["2026-01-18 21:39", 60], ["2026-02-23 04:52", 77], ["2026-03-01 00:00", 5], ["2026-03-13 09:10", 2]];
  const list = (fmt) => turned([["id", "created", "amount"], ...at.map(([t, n], i) => [`ch_${i}`, t, n])], { f: { "B2:B8": fmt } });
  for (const fmt of ["yyyy-mm-dd hh:mm", "m/d/yyyy h:mm AM/PM"]) {
    const p = await list(fmt);
    assert.equal(p.lede, "amount comes to 222 in all. The highest is Feb 2026, with 103.", fmt);
  }
  // two on one day, the later one first in the list
  const b = await turned([["When", "Balance"], ...[["2026-01-05 09:00", 10], ["2026-01-31 18:00", 70], ["2026-01-31 08:00", 40], ["2026-02-11 10:00", 80], ["2026-02-27 17:30", 95], ["2026-02-27 09:00", 90], ["2026-03-02 12:00", 60]]], { f: { "A2:A8": "yyyy-mm-dd hh:mm" } });
  assert.match(b.lede, /^The latest Balance is 60\. The highest month end is Feb 2026, with 95\./);
});

test("times that all lie in one month go by day; a balance keeps the day's latest; readings every hour stay as they are", async () => {
  const at = [["2026-03-03 09:50", 9], ["2026-03-03 17:13", 26], ["2026-03-07 14:26", 43], ["2026-03-04 21:39", 60], ["2026-03-07 04:52", 77], ["2026-03-12 00:00", 5], ["2026-03-12 09:10", 2]];
  for (const fmt of ["yyyy-mm-dd hh:mm", "m/d/yyyy h:mm AM/PM", "d mmm yyyy hh:mm"]) {
    const p = await turned([["id", "created", "amount"], ...at.map(([t, n], i) => [`ch_${i}`, t, n])], { f: { "B2:B8": fmt } }), day = { y: "2026-03-07", m: "3/7/2026", d: "7 Mar 2026" }[fmt[0]];
    assert.equal(p.lede, `amount comes to 222 in all. The highest is ${day}, with 120.`, fmt);
    assert.equal(p.tiles.length, 1, fmt); assert.match(p.tiles[0], /^amount, total 222 .*: 7, 94% down on /, fmt);
    assert.match(p.d.files["index.html"], /<h3[^>]*>amount by day</, fmt);
  }
  const b = await turned([["When", "Balance"], ["2026-03-05 09:00", 10], ["2026-03-09 18:00", 70], ["2026-03-09 08:00", 40], ["2026-03-11 10:00", 80], ["2026-03-27 17:30", 60], ["2026-03-27 09:00", 90]], { f: { "A2:A7": "yyyy-mm-dd hh:mm" } });
  assert.match(b.lede, /^The latest Balance is 60\. The highest is 2026-03-11, with 80\./);
  const h = await turned([["At", "Temp"], ...Array.from({ length: 30 }, (_, i) => [`2026-03-${String(5 + Math.floor(i / 24)).padStart(2, "0")} ${String(i % 24).padStart(2, "0")}:00`, 10 + (i % 7)])], { f: { "A2:A31": "yyyy-mm-dd hh:mm" } });
  assert.doesNotMatch(h.d.files["index.html"], /by day/);
});

test("a column is averaged only when its name says it can't be added up, and a total is always added up", async () => {
  const all = async (names, want) => { for (let i = 0; i < names.length; i += 4) { const four = names.slice(i, i + 4); assert.deepEqual((await turned([["Who", ...four], ...[["Ann", 10], ["Bo", 30], ["Cy", 26]].map(([who, n]) => [who, ...four.map(() => n)])], { quick: true })).tiles.map((t) => t.split(" Highest")[0]), four.map((n) => (said.includes(n) ? `${n} ${want.split(" ")[1]}` : `${n}, ${want}`))); } };
  // a name that says it already isn't given the word again
  const said = ["Line total", "Average total price", "Gemiddelde", "Durchschnitt"];
  await all(["Total price", "total_price", "Totaalprijs", "Gesamtpreis", "Total margin", "Line total", "Number of orders", "Total number", "Aantal", "Anzahl", "Paid", "Unpaid", "Bid", "Casino", "page_views", "Shares", "Weight kg", "Stock", "Headcount", "Balance", "Temp workers", "Prijs", "final_price", "Omzet", "Umsatz"], "total 66");
  await all(["unit_price", "Unit cost", "Stuksprijs", "Stückpreis", "Einzelpreis", "conversion_rate", "avg_price", "Price", "Score", "Temp", "Speed km/h", "Hours per week", "Average total price", "Gemiddelde", "Leeftijd", "Durchschnitt"], "average 22");
  // a margin in money adds up, a margin in percent doesn't
  assert.equal(await lede("Shop|Margin / A|10 / B|30 / C|26", { f: { "B2:B4": "€#,##0" } }), "Margin comes to €66 in all. The highest is B, with €30.");
  assert.equal(await lede("Shop|Margin / A|0.1 / B|0.3 / C|0.26", { f: { "B2:B4": "0%" } }), "Margin is 22% on average. The highest is B, with 30%.");
});

test("the highest is named only when one has it: not one of nine members who all pay 40", async () => {
  const fees = (list) => turned([["Member", "Fee"], ...list.map((n, i) => [`Person ${i + 1}`, n])], { f: { "B2:B12": "$#,##0.00" } });
  const same = await fees([40, 40, 40, 40, 40, 40]), two = await fees([40, 25, 40, 10, 5]), one = await fees([40, 25, 45, 10, 5]);
  assert.deepEqual([same.lede, same.tiles[0]], ["Fee comes to $240.00 in all.", "Fee, total $240.00"]);
  assert.equal(two.lede, "Fee comes to $120.00 in all.");
  assert.equal(one.lede, "Fee comes to $125.00 in all. The highest is Person 3, with $45.00.");
});

test("the headline leads with the money, not the first number column; one click leads with another", async () => {
  const p = await turned("Day|Shop|Qty|Price|Amount / 2026-03-01|Utrecht|2|12.5|25 / 2026-03-02|Leiden|1|40|40 / 2026-03-03|Utrecht|3|10|30", { f: { "D2:E4": "€#,##0.00" } });
  assert.match(p.lede, /^Amount comes to €95\.00 in all\./);
  const picks = () => p.all(".lead-pick button").map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`);
  // (what a piece cost on average is no headline beside what was sold)
  assert.deepEqual(picks(), ["Qty", "Amount*"]);
  p.all(".lead-pick button").find((b) => b.textContent === "Qty").onclick();
  for (let i = 0; i < 50 && !/^Qty/.test(p.all("#lede")[0].textContent); i++) await tick();
  assert.match(p.all("#lede")[0].textContent, /^Qty comes to 6 in all\. The highest is/);
  assert.deepEqual(picks(), ["Qty*", "Amount"]);
  // a count beside an amount: the amount; one figure alone: no buttons
  assert.match(await lede("Shop|Orders|Revenue / A|3|300 / B|5|200"), /^Revenue comes to 500 in all/);
  assert.equal((await turned("Shop|Revenue / A|300 / B|200", { quick: true })).all(".lead-pick button").length, 0);
});

test("stock, headcount and what is counted so far: the last one over time, the sum over a list", async () => {
  const p = await turned("Month|Stock|Cumulative sales|Headcount / Jan|100|10|5 / Feb|90|30|5 / Mar|95|60|6");
  assert.equal(p.lede, "The latest Cumulative sales is 60. The highest is Mar, with 60.");      // money over a quantity
  assert.deepEqual(p.tiles, ["Stock, latest 95 Mar: 95, 6% up on Feb", "Cumulative sales, latest 60 Mar: 60, 100% up on Feb", "Headcount, latest 6 Mar: 6, 20% up on Feb"]);
  // the last month's stock over two shops is both of theirs
  assert.equal((await turned("Month|Shop|Stock / Jan|A|10 / Jan|B|20 / Feb|A|5 / Feb|B|7")).tiles[0], "Stock, latest 12 Feb: 12, 60% down on Jan");
  // several payments a day: no balance can be told to be the last, and none are added up
  assert.equal((await turned("Date|What|Amount|Balance / 2026-01-01|Pay|100|100 / 2026-01-02|Food|-20|80 / 2026-01-02|Fuel|-30|50 / 2026-01-02|Rent|-10|40")).tiles.join(), "Amount, total 40 2026-01-02: -60, after 100 in 2026-01-01");
  assert.equal(await lede("Product|Stock / Pen|10 / Ink|30 / Pad|26"), "Stock comes to 66 in all. The highest is Ink, with 30.");
});

test("whole numbers near 2000 are years only when they look like it", async () => {
  assert.equal(await lede("Dish|Calories / Pie|1950 / Stew|2050 / Cake|2000", { f: { "B2:B4": "#,##0" } }), "Calories come to 6,000 in all. The highest is Stew, with 2,050.");
  const p = await turned("Year|Revenue / 2023|100 / 2024|200 / 2025|150");
  assert.equal(p.rows[0], "2023|100 / 2024|200 / 2025|150");
  assert.equal(p.tiles[0], "Revenue, total 450 2025: 150, 25% down on 2024");
});

test("people called Jan, Marie and Julia are no months", async () => {
  assert.deepEqual((await turned("Name|Sales / Jan|100 / Marie|300 / Julia|200")).tiles, ["Sales, total 600 Highest: Marie, 50% of it"]);
  for (const names of [["Januari", "Februari", "Maart"], ["Januar", "Februar", "März"], ["mrt", "apr", "mei"], ["Sept", "Oct", "Nov"], ["Mo", "Di", "Mi"], ["maandag", "dinsdag", "woensdag"]]) {
    assert.equal((await turned(`When|Sales / ${names[0]}|100 / ${names[1]}|200 / ${names[2]}|300`)).tiles[0], `Sales, total 600 ${names[2]}: 300, 50% up on ${names[1]}`);
  }
});

// ---------- time

test("the last one is the latest, however the sheet is sorted", async () => {
  const NEW = "Month|Revenue / Apr 2026|400 / Mar 2026|300 / Feb 2026|200 / Jan 2026|100";
  const p = await turned(NEW);
  assert.equal(p.tiles[0], "Revenue, total 1,000 Apr 2026: 400, 33% up on Mar 2026");
  assert.equal(p.charts[0], "Column chart: Revenue by Month. Jan 2026: 100; Feb 2026: 200; Mar 2026: 300; Apr 2026: 400.");
  assert.equal(p.rows[0].split(" / ")[0], "Apr 2026|400", "the rows stay as the sheet has them");
  // North has no February
  const q = await turned("Month|Region|Sales / Jan|North|100 / Mar|North|300 / Jan|South|100 / Feb|South|200 / Mar|South|300");
  assert.equal(q.tiles[0], "Sales, total 1,000 Mar: 600, 200% up on Feb");
  assert.match(q.charts[0], /Jan: North 100 and South 100; Feb: North empty and South 200; Mar: North 300 and South 300\./);
  const last = async (labels) => (await turned(`When|Sales / ${labels.split(" ").map((l, i) => `${l.replace("_", " ")}|${100 + i}`).join(" / ")}`, { quick: true })).tiles[0].replace(/^Sales, total \S+ /, "").replace(/:.* on /, " on ");
  for (const [labels, want] of [["Apr Mar Feb Jan", "Apr on Mar"], ["Week_4 Week_3 Week_2 Week_1", "Week 4 on Week 3"], ["Feb Jan Dec Nov", "Feb on Jan"], ["Q4 Q3 Q2 Q1", "Q4 on Q3"], ["2026 2025 2024", "2026 on 2025"],
    ["Dec Nov Oct Sep Aug Jul Jun May Apr Mar Feb Jan", "Dec on Nov"], ["2026-03 2026-02 2026-01", "2026-03 on 2026-02"], ["Sprint_3 Sprint_2 Sprint_1", "Sprint 3 on Sprint 2"],
    // right as they are
    ["Nov Dec Jan Feb", "Feb on Jan"], ["Jul Aug Sep Oct Nov Dec Jan Feb Mar Apr May Jun", "Jun on May"], ["Jan Jul", "Jul on Jan"], ["Jan Oct", "Oct on Jan"], ["Q3 Q4 Q1 Q2", "Q2 on Q1"], ["Week_51 Week_52 Week_1", "Week 1 on Week 52"], ["Sat Sun Mon", "Mon on Sun"], ["Mon Tue Wed Thu Fri", "Fri on Thu"]]) {
    assert.equal(await last(labels), want, labels);
  }
});

test("days are put in order by the sheet's own dates, whichever way they are written", async () => {
  // 3 April, 2 May and 1 June: as text, month first, 03/04 would be 4 March
  for (const fmt of ["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd", "d mmm yyyy", "mmm yy", "d mmm", "dddd, d mmmm yyyy"]) {
    const p = await turned([["Day", "Sales"], ["2026-06-01", 300], ["2026-05-02", 200], ["2026-04-03", 100]], { f: { "A2:A4": fmt } });
    assert.match(p.tiles[0], /^Sales, total 600 \S.*: 300, 50% up on /, fmt);
    assert.match(p.charts[0], /: 100; .*: 200; .*: 300\.$/, fmt);
  }
  const late = await turned([["Day", "Sales"], ["2026-06-01", 300], ["2026-05-02", 200], ["2026-04-03", 100]], { f: { "A2:A9": "dd/mm/yyyy" }, later: [{ op: "rows.insert", at: 2, count: 1 }, { op: "cells.set", at: "A2", values: [["2026-07-01", 150]] }, { op: "cells.format", range: "A2", fmt: "dd/mm/yyyy" }] });
  assert.equal(late.tiles[0], "Sales, total 750 01/07/2026: 150, 50% down on 01/06/2026");
});

test("a month that comes back with another year is another month", async () => {
  const p = await turned("Month|Year|Sales / Nov|2025|100 / Dec|2025|200 / Nov|2026|10 / Dec|2026|50");
  assert.equal(p.tiles[0], "Sales, total 360 Dec 2026: 50, 400% up on Nov 2026");
  assert.equal(p.charts[0], "Column chart: Sales by Month and Year. Nov 2025: 100; Dec 2025: 200; Nov 2026: 10; Dec 2026: 50.");
  assert.equal(p.rows[0].split(" / ")[0], "Nov|2025|100");
  assert.equal((await turned("Quarter|Year|Stock / Q1|2025|10 / Q2|2025|20 / Q1|2026|40 / Q2|2026|30")).tiles[0], "Stock, latest 30 Q2 2026: 30, 25% down on Q1 2026");
  const one = await turned("Month|Year|Sales / Nov|2026|100 / Dec|2026|200");
  assert.equal(one.tiles[0], "Sales, total 300 Dec: 200, 100% up on Nov");
});

test("months still to come that a formula makes 0 are not the last month", async () => {
  const p = await turned("Month|Qty|Sales / Jan|1|=B2*10 / Feb|2|=B3*10 / Mar||=B4*10 / Apr||=B5*10");
  assert.equal(p.tiles[1], "Sales, total 30 Feb: 20, 100% up on Jan");
  // a 0 somebody typed is a month without sales
  assert.equal((await turned("Month|Sales / Jan|10 / Feb|20 / Mar|0")).tiles[0], "Sales, total 30 Mar: 0, 100% down on Feb");
});

// ---------- names of rows

test("a region that comes later is in the chart, and the bars stay the whole", async () => {
  const D = "Month|Region|Sales / Jan|North|100 / Jan|South|200 / Feb|North|110 / Feb|South|210";
  const p = await turned(D, { later: [{ op: "cells.set", at: "A6", values: [["Mar", "North", 120], ["Mar", "South", 220], ["Mar", "East", 900]] }] });
  assert.equal(p.tiles[0], "Sales, total 1,860 Mar: 1,240, 288% up on Feb");
  assert.match(p.charts[0], /Mar: North 120, South 220 and East 900\./);
  // many: the five biggest and the rest together. March: 120 + 220 + 1 + 2 + ... + 8 = 376
  const q = await turned(D, { later: [{ op: "cells.set", at: "A6", values: [["Mar", "North", 120], ["Mar", "South", 220], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ["Mar", `R${n}`, n])] }] });
  assert.match(q.charts[0], / North, South, R6, R7, R8 and Other by Month.* Together: highest and last 376 \(Mar\)/);
  // a blank after the name, and a row without one
  const r = await turned("Month|Region|Sales / Jan|North|100 / Jan|South|200 / Feb|North |110 / Feb|South|210 / Feb||7 / Mar|North|1 / Mar|South|2");
  assert.match(r.charts[0], /Feb: North 110, South 210 and No region 7;/);
  assert.deepEqual([...r.dom.document.querySelectorAll("#filters option")].map((o) => o.textContent), ["All", "North", "South"]);
});

test("a region named once for the rows under it", async () => {
  const p = await turned("Region|Product|Sales / North|A|100 / |B|900 / South|A|300 / |B|200");
  assert.equal(p.lede, "Sales come to 1,500 in all. The highest is North, with 1,000.");
  assert.equal(p.tiles[0], "Sales, total 1,500 Highest: North, 67% of it");
  // cells the sheet has merged
  const m = await turned("Region|Product|Sales / North|A|100 / |B|900 / South|A|300", { ops: [{ op: "merge", range: "A2:A3" }] });
  assert.equal(m.lede, "Sales come to 1,300 in all. The highest is North, with 1,000.");
  // one gap in a list is an unknown, not the one above
  const u = await turned("Name|City|Sales / Ann|Rome|100 / Bo|Oslo|200 / |Paris|900 / Cy|Bonn|300");
  assert.equal(u.lede, "Sales come to 1,500 in all. The highest is No name, with 900.");
  assert.match(u.charts[0], /No name: 900;/);
});

// ---------- how numbers are written

test("small numbers keep their figures", async () => {
  const p = await turned("Model|Fee|Error rate / a|0.0012|0.0004 / b|0.0031|0.0002 / c|0.004|0.0003", { f: { "B2:B4": "$0.0000", "C2:C4": "0.00%" } });
  assert.equal(p.lede, "Fee comes to $0.0083 in all. The highest is c, with $0.0040.");
  assert.equal(p.tiles[1], "Error rate, average 0.03% Highest: a, 0.04%");
  assert.equal(p.rows[0], "a|$0.0012|0.04% / b|$0.0031|0.02% / c|$0.0040|0.03%");
  // a price that its own format would round to nothing
  assert.equal((await turned("Model|Fee / a|0.004 / b|0.002 / c|0.001", { f: { "B2:B4": "$0" } })).rows[0], "a|$0.004 / b|$0.002 / c|$0.001");
  // no format: not six decimals for all
  assert.equal((await turned("Model|Load / a|1 / b|0.333333 / c|2.5")).rows[0], "a|1.00 / b|0.33 / c|2.50");
  // and large ones their cents
  assert.equal(await lede("Who|Worth / a|1234567890123.45 / b|9876543210987.65 / c|1", { f: { "B2:B4": "$#,##0.00" } }), "Worth comes to $11,111,111,101,112 in all. The highest is b, with $9,876,543,210,988.");
  const h = await turned("Month|Error rate / Jan|0.0004 / Feb|0.0006", { f: { "B2:B3": "0.00%" } });
  assert.match(h.tiles[0], /Feb: 0\.06%, 0\.02 points up on Jan/);
});

test("an error or a word among the numbers is said under the figure", async () => {
  const p = await turned("Shop|Sales / a|100 / b|=1/0 / c|300 / d|200 / e|150 / f|60");
  assert.equal(p.tiles[0], "Sales, total 810 Highest: c, 37% of it 1 of 6 rows has no number");
  // an empty cell is a row not filled in yet
  assert.equal((await turned("Shop|Sales / a|100 / b| / c|300 / d|200")).tiles[0], "Sales, total 600 Highest: c, 50% of it");
});

// ---------- charts

test("a stacked chart with negatives: what is under nought stands under nought", async () => {
  const p = await turned("Month|Sales|Refunds|Fees / Jan|100|-30|-40 / Feb|50|-60|-50", { ops: [{ op: "chart.add", type: "stacked", range: "A1:D3", title: "Net", at: "H2" }] });
  const box = p.all("#chart1 rect").slice(0, 3).map((r) => [Number(r.getAttribute("y")), Number(r.getAttribute("height"))]);
  const line = p.all("#chart1 svg > line").at(-1), zero = Number(line.getAttribute("y1"));
  const [sales, refunds, fees] = box, near = (a, b) => assert.ok(Math.abs(a - b) <= 1.01, `${a} and ${b}`);
  near(sales[0] + sales[1], zero);
  near(refunds[0], zero);
  near(fees[0], refunds[0] + refunds[1]);
  near(refunds[1], sales[1] * 0.3);
  // 110 under nought in February still fits
  const low = Math.max(...p.all("#chart1 rect").map((r) => Number(r.getAttribute("y")) + Number(r.getAttribute("height"))));
  assert.ok(low <= 251, `${low} is on the chart`);
});

test("a chart that is no table's keeps its numbers", async () => {
  const p = await turned("Month|Sales / Sep|90 / Oct|100 / Nov|110 / Dec|5", { ops: [{ op: "chart.add", type: "line", range: "A1:B3", title: "Two months", at: "H2" }] });
  assert.ok(p.charts.includes("Line chart: Two months. Sales by Month. Sep: 90; Oct: 100."), p.charts.join("\n"));
  const q = await turned([["Region", "2026-01-01", "2026-02-01", "2026-03-01"], ["N", 10, 20, 30], ["S", 5, null, 7]], { f: { "B1:D1": "mmm yyyy" }, ops: [{ op: "chart.add", type: "line", range: "A1:D3", title: "Regions", at: "H2" }] });
  assert.ok(q.charts.some((c) => /^Line chart: Regions\..* Jan 2026: N 10 and S 5; Feb 2026: N 20 and S empty; Mar 2026: N 30 and S 7\.$/.test(c)), q.charts.join("\n"));
});

test("a chart that stops before the last month still does", async () => {
  const D = "Month|Sales / Oct|100 / Nov|110 / Dec|5";
  const p = await turned(D, { ops: [{ op: "chart.add", type: "line", range: "A1:B3", title: "Full months", at: "H2" }] });
  assert.equal(p.charts[0], "Line chart: Full months. Sales by Month. Oct: 100; Nov: 110.");
  const q = await turned(D, { ops: [{ op: "chart.add", type: "line", range: "A1:B4", title: "All months", at: "H2" }], later: [{ op: "cells.set", at: "A5", values: [["Jan", 50]] }] });
  assert.equal(q.charts[0], "Line chart: All months. Sales by Month. Oct: 100; Nov: 110; Dec: 5; Jan: 50.");
});

// ---------- the rest

test("loose figures at the top of a sheet read as they do there", async () => {
  const p = await turned([["Revenue", 12000, 12000], ["Margin", 0.25, 0.3], ["Cost", 9000, 8400]], { f: { "B1:C1": "€#,##0", "B2:C2": "0%", "B3:C3": "€#,##0" } });
  assert.equal(p.also.replace(/ /g, ""), "AlsointhesheetRevenue€12,000€12,000Margin25%30%Cost€9,000€8,400");
  // 2000 with a money sign is no year, so it names no column
  const q = await turned("Budget|2000 / Spent|1500 / Left|500", { f: { "B1:B3": "€0" } });
  assert.match(q.also, /Budget ?€2000 ?Spent ?€1500 ?Left ?€500/);
  assert.equal(q.lede, undefined);
});

test("what the sheet hides stays off the page, and hidden rows are counted and named", async () => {
  const D = "Who|Salary|Days / Ann|5000|3 / Bo|6000|4 / Cy|7000|5";
  const p = await turned(D, { ops: [{ op: "cols.hide", at: 2, count: 1, hidden: true }] });
  assert.deepEqual(p.tiles, ["Days, total 12 Highest: Cy, 42% of it"]);
  assert.equal(p.rows[0], "Ann|3 / Bo|4 / Cy|5");
  assert.match(p.left.join("\n"), /the hidden column “Salary” on “Sheet1”/);
  const q = await turned(D, { ops: [{ op: "rows.hide", at: 3, count: 1, hidden: true }] });
  assert.equal(q.tiles[1], "Days, total 12 Highest: Cy, 42% of it");
  // said on top, where the numbers are, not in a box at the bottom
  assert.equal(q.all(".note").map((e) => e.textContent.trim())[0], "1 row is hidden on “Sheet1”; the dashboard shows and counts it.");
  assert.ok(!q.left.join("\n").includes("hidden row"), q.left.join("\n"));
  // a filter on a table that hides some of its rows: said on top too, and every row counted
  const f = await turned("Region|Sales / North|100 / South|300 / North|50 / East|20", { ops: [{ op: "table.add", range: "A1:B5", name: "Sales" }, { op: "filter.set", table: "Sales", col: "A", test: "eq", value: "North" }] });
  assert.match(f.all(".note").map((e) => e.textContent.trim()).join(" | "), /The filter on “Sheet1” hides 2 rows of these; the dashboard counts every row, also those\./);
  assert.match(f.tiles[0], /^Sales, total 470 /);
});

test("a filter counts what it lets through, totals and lent names worked out first", async () => {
  const p = await turned("Month|Region|Sales / Jan|North|100 / |South|300 / Jan total||400 / Feb|North|150 / |South|350 / Feb total||500", { params: { pick1: "South" } });
  assert.equal(p.tiles[0], "Sales, total 650 Feb: 350, 17% up on Jan");
});

// ---------- by ear and by key

const stopsOf = (p) => p.all('#dash-root [tabindex="0"]').map(hear);
test("the page's stops are its figures, charts and table, each with its own name; headings without a jump; rows with heads", async () => {
  const p = await turned("Month|Region|Sales / Jan|North|100 / Jan|South|200 / Feb|North|110 / Feb|South|210");
  const s = stopsOf(p);
  assert.ok(s.some((t) => /^Sales, total, 620\. Feb: 320, 7% up on Jan/.test(t)), s.join("\n"));
  assert.ok(s.some((t) => /^Stacked column chart: .*Feb: North 110 and South 210/.test(t)), s.join("\n"));
  assert.ok(s.some((t) => /^Every row/.test(t)), s.join("\n"));
  const levels = p.all("h1, h2, h3, h4").map((h) => Number(h.getAttribute("aria-level") || h.tagName[1]));
  levels.forEach((l, i) => assert.ok(l <= (levels[i - 1] || 0) + 1, levels.join()));
  assert.deepEqual(p.all('[role="rowheader"]').map((c) => c.textContent), ["Jan", "Jan", "Feb", "Feb"]);
  assert.equal(p.all("#filters")[0].getAttribute("aria-label"), "Filters");
});

test("a chart of many months with a hole says highest, lowest, last and the hole; its table has every month", async () => {
  const rows = Array.from({ length: 24 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}|${i === 5 ? "" : 100 + i * 10}`);
  const p = await turned(`Month|Sales / ${rows.join(" / ")}`), [c] = p.charts;
  assert.equal(p.rows[0].split(" / ").length, 24);
  assert.match(c, /January 2025 to December 2026, 24 points/);
  assert.match(c, /Highest and last 330 \(December 2026\), lowest 100 \(January 2025\); empty at June 2025\./);
});

test("a pie leaves out what is not above nought, and says so", async () => {
  const p = await turned("Kind|Cost / Rent|600 / Food|300 / Fun|100 / Refund|-50", { ops: [{ op: "chart.add", type: "pie", range: "A1:B5", title: "Costs", at: "D2" }] });
  const c = p.charts.find((x) => /^Pie/.test(x));
  assert.match(c, /^Pie chart: Costs\..*Rent.*60%.*Food.*30%.*Fun.*10%/);
  assert.match(c, /Refund/, c);
  assert.deepEqual(p.all(".keys span").map((s) => s.textContent).slice(0, 3), ["Rent, 600, 60%", "Food, 300, 30%", "Fun, 100, 10%"]);
});

test("a filter to one region: its chart has one line of numbers, in the colour it had, and no names of the others", async () => {
  const D = "Month|Region|Sales / Jan|North|100 / Jan|South|200 / Feb|North|110 / Feb|South|210";
  const fill = (p) => p.all("#chart1 rect").at(-1).getAttribute("fill");
  const all = await turned(D), one = await turned(D, { params: { [all.d.params && Object.keys(all.d.params)[0]]: "South" } });
  assert.match(one.charts[0], /Jan: 200; Feb: 210\./);
  assert.doesNotMatch(one.charts[0], /North|empty/);
  assert.equal(fill(one), fill(all));
});

// ---------- made in the first month, looked at in the next

const JAN = "Date|Who|Hours / 2026-01-02|Ana|3 / 2026-01-02|Bo|4 / 2026-01-05|Ana|5 / 2026-01-09|Bo|2 / 2026-01-14|Ana|6 / 2026-01-21|Bo|1 / 2026-01-28|Ana|4";
const FEB = { op: "cells.set", at: "A9", values: rowsOf("2026-02-02|Ana|8 / 2026-02-06|Bo|7 / 2026-02-10|Ana|3 / 2026-02-17|Cas|5") };
test("a page made while the list had one month draws its days, and goes by month once the list has two, the last one up to which day", async () => {
  const f = { "A2:A40": "yyyy-mm-dd" }, jan = await turned(JAN, { f });
  assert.equal(jan.lede, "Hours come to 25 in all. The highest is 2026-01-02, with 7.");
  assert.match(jan.charts[0], /^Stacked column chart: Hours by Date, for each Who\. Ana and Bo by Date\. Together: highest 7 \(2 January 2026\)/);
  const feb = await turned(JAN, { f, later: [FEB] });
  assert.equal(feb.lede, "Hours come to 48 in all. The highest is Jan 2026, with 25.");
  assert.deepEqual(feb.tiles, ["Hours, total 48 Feb 2026, up to 2026-02-17: 23, 8% down on Jan 2026"]);
  assert.match(feb.charts[0], /Together: highest 25 \(Jan 2026\), lowest and last 23 \(Feb 2026\)/);
  assert.equal(feb.rows[0].split(" / ")[0], "2026-01-02|Ana|3", "the rows keep their days");
  // where the biggest month comes from: January's rows, and none of February's (found by leaving rows out)
  const n = feb.dom.posted.length, traced = () => feb.dom.posted.slice(n).find((m) => m.t === "traced"); feb.dom.win.send({ t: "trace", n: 7, info: { source: "figures", field: "most", row: 0 } });
  for (const end = Date.now() + 5000; !traced() && Date.now() < end;) await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(traced().trace.sources.map((x) => [x.n, x.rows]))), [[7, [[0, 7]]]]);
  // a filter that leaves one month of somebody's days doesn't take it back to days
  const cas = await turned(JAN, { f, later: [FEB], params: { pick1: "Cas" } });
  assert.equal(cas.lede, "Hours come to 5 in all. The highest is Feb 2026, with 5.");
});

test("a reading for each day stays a day each, in the next month too", async () => {
  const days = (n) => "Date|Steps" + Array.from({ length: n }, (_, i) => ` / ${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)}|${1000 + (i * 37) % 90}`).join(""), f = { "A2:A60": "yyyy-mm-dd" };
  const p = await turned(days(20), { f, later: [{ op: "cells.set", at: "A22", values: rowsOf(days(45)).slice(21) }] });
  assert.match(p.lede, /The highest is 2026-0\d-\d\d, with 1,089\.$/);
});

test("spending kept as amounts below nought: the lowest says where it went, not the highest", async () => {
  const p = await turned("Category|Amount / Rent|-900 / Food|-310 / Trains|-45", { quick: false });
  assert.equal(p.lede, "Amount comes to -1,255 in all. The lowest is Rent, with -900.");
  assert.deepEqual(p.tiles, ["Amount, total -1,255 Lowest: Rent, -900"]);
  assert.equal(await lede("Category|Amount / Rent|-900 / Salary|2000 / Trains|-45"), "Amount comes to 1,055 in all. The highest is Salary, with 2,000.");
});
