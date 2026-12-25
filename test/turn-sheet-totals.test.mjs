// Totals among the rows, decided by their numbers: sheets made at random (test/totals-gen.mjs), each made into a
// dashboard. Each measure's figure is the sum of the plain rows, or the page says it isn't sure and shows none. A wrong
// number without a word is what may never happen.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { sheetOf } from "./totals-gen.mjs";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

async function read({ title, rows }) {
  const id = app.store.create({ type: "sheet", title }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: rows }]);
  const made = T.turnInto(id, "data"), d = app.dash.read(made.id), html = d.files["index.html"];
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params: {}, user: "you", theme: "light" } });
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? d.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = await app.dash.run(made.id, k);
  const from = dom.posted.length;
  dom.win.send({ t: "data", results });
  const report = () => dom.posted.slice(from).filter((m) => m.t === "report" && m.check).at(-1);
  // drawn: the headline has its numbers, or is hidden as it isn't sure
  const drawn = () => { const l = dom.document.querySelector("#lede"), c = dom.document.querySelector("#counted"); return (l && !l.hidden && !/—/.test(l.textContent)) || (c && /Not sure/.test(c.textContent)) || (!l && report()); };
  for (const end = Date.now() + 20000; !drawn() && Date.now() < end;) await tick(5);
  await tick(5);
  const said = (e) => e.textContent.replace(/\s+/g, " ").trim(), all = (s) => [...dom.document.querySelectorAll(s)].filter((e) => !e.hidden && !e.closest("[hidden]"));
  if (process.env.TOTALS_DEBUG) console.log(JSON.stringify(report()?.check), dom.posted.filter((m) => m.t === "report").map((m) => JSON.stringify(m).slice(0, 600)).join("\n"));
  return { check: report()?.check, lede: all("#lede").map(said)[0] || "", tiles: all(".tiles section").map(said), notes: all(".note").map(said), text: all(".note").map(said).join(" "), exact: Object.fromEntries((dom.win.dash.data("figures").data || []).map((r) => [r.name, r.value])) };
}
const num = (t) => Number(String(t).replace(/[^\d.\-]/g, ""));

// what the page says each measure comes to: {name: number | null (no figure)}, and whether it says it isn't sure
export function figuresOf(p, measures) {
  const out = {};
  for (const m of measures) {
    const tile = p.tiles.find((t) => t.startsWith(`${m}, total `));
    const lede = new RegExp(`(?:^|\\. )${m} comes? to ([^ ,]+(?:,\\d{3})*(?:\\.\\d+)?)`).exec(p.lede);
    const got = tile ? /total (\S+)/.exec(tile)[1] : lede ? lede[1] : null;
    const shown = got == null || !/\d/.test(got) ? null : num(got), exact = p.exact?.[m];
    // (from a thousand up it stands there without its cents: the value behind it, when that is what it rounds)
    out[m] = shown != null && Math.abs(exact) >= 1000 && Math.round(exact) === shown ? exact : shown;
  }
  return { figures: out, unsure: /not sure/i.test(p.text) };
}

test("hundreds of sheets with totals among their rows: every figure the sum of the plain rows, or no figure and said", async () => {
  const N = +process.env.TOTALS_N || 300, wrong = [], unsure = [];
  const seeds = process.env.TOTALS_SEEDS ? process.env.TOTALS_SEEDS.split(",").map(Number) : Array.from({ length: N }, (_, i) => i + 1);
  for (const seed of seeds) {
    const s = sheetOf(seed), p = await read({ title: `Sheet ${seed}`, rows: s.rows }), { figures, unsure: notSure } = figuresOf(p, s.measures);
    if (process.env.TOTALS_SHOW) console.log(s.rows.map((r) => r.map((x) => JSON.stringify(x)).join(" | ")).join("\n"), "\n", JSON.stringify({ lede: p.lede, tiles: p.tiles, notes: p.notes }));
    for (const m of s.measures) {
      const got = figures[m], want = s.expect[m];
      if (got == null && notSure) { unsure.push(`${seed} ${m}`); continue; }
      if (got == null || Math.abs(got - want) > 0.005) wrong.push(`seed ${seed} (${s.shape}): ${m} ${got ?? "no figure, nothing said"}, should be ${want}`);
    }
  }
  if (process.env.TOTALS_SAY) console.log(`${seeds.length} sheets: ${wrong.length} wrong, ${unsure.length} not sure`);
  assert.deepEqual(wrong, []);
});

test("a name like the rest is a row however its numbers add up, columns that move together too; a word for a total is one, a group of one too; a typed total that is off is said", async () => {
  const sum = async (rows, ms) => figuresOf(await read({ title: "Sheet", rows }), ms).figures;
  // by hand: 100 + 120 + 250 + 370 + 300 = 1,140 (Desks is Pens + Toner, Chairs is no sum)
  assert.deepEqual(await sum([["Item", "Hours"], ["Paper", 100], ["Pens", 120], ["Toner", 250], ["Desks", 370], ["Chairs", 300]], ["Hours"]), { Hours: 1140 });
  assert.deepEqual(await sum([["Month", "Hours"], ["Jan", 100], ["Feb", 120], ["Mar", 250], ["Apr", 370], ["May", 300]], ["Hours"]), { Hours: 1140 });
  // Sales is Orders times 10: Mar is Jan + Feb, Apr is Jan to Mar, in both; by hand 10 + 20 + 30 + 60 + 25 + 35 = 180
  assert.deepEqual(await sum([["Month", "Orders", "Sales"], ...[["Jan", 10], ["Feb", 20], ["Mar", 30], ["Apr", 60], ["May", 25], ["Jun", 35]].map(([m, o]) => [m, o, o * 10])], ["Orders", "Sales"]), { Orders: 180, Sales: 1800 });
  // Amount is Hours times 100, a refund among them; Client C is the three above it; by hand 10 + 6 - 2 + 14 + 3 = 31
  assert.deepEqual(await sum([["Client", "Hours", "Amount"], ...[["Client A", 10], ["Client B", 6], ["Refund B", -2], ["Client C", 14], ["Client D", 3]].map(([c, h]) => [c, h, h * 100])], ["Hours", "Amount"]), { Hours: 31, Amount: 3100 });
  // Insurance is the two above it: a cost like the rest; by hand 1,200 + 300 + 1,500 + 80 = 3,080
  assert.deepEqual(await sum([["Cost", "Amount"], ["Rent", 1200], ["Power", 300], ["Insurance", 1500], ["Phone", 80]], ["Amount"]), { Amount: 3080 });
  // a group of one row, its subtotal the same as that row; by hand 10 + 20 + 40 + 5 + 6 = 81
  const g = await read({ title: "Regions", rows: [["Region", "Product", "Units", "Sales"], ["North", "Apples", 10, 100], ["North", "Pears", 20, 200], ["North", "Subtotal", 30, 300], ["South", "Apples", 40, 400], ["South", "Subtotal", 40, 400], ["West", "Apples", 5, 50], ["West", "Pears", 6, 60], ["West", "Subtotal", 11, 110]] });
  assert.deepEqual(figuresOf(g, ["Units", "Sales"]).figures, { Units: 81, Sales: 810 });
  assert.ok(g.notes.includes("5 rows counted; left out as totals: “North Subtotal”, “South Subtotal” and “West Subtotal”."), g.notes.join(" | "));
  // North is the three under it and Share moves with Sales: a region; Total and Average left out; by hand 5,000 + 3,000 + 1,200 + 800 = 10,000
  assert.equal((await sum([["Region", "Sales"], ["North", 5000], ["South", 3000], ["West", 1200], ["East", 800], ["Total", 10000], ["Average", 2500]], ["Sales"])).Sales, 10000);
  // a typed total 50 more than its rows: left out, and said, with one click to count it
  const w = await read({ title: "Months", rows: [["Month", "Sales", "Orders"], ["Jan", 120, 12], ["Feb", 210, 25], ["Mar", 270, 31], ["Total", 650, 68]] });
  // by hand: 120 + 210 + 270 = 600; 12 + 25 + 31 = 68
  assert.deepEqual(figuresOf(w, ["Sales", "Orders"]).figures, { Sales: 600, Orders: 68 });
  assert.ok(w.notes.includes("“Total” 650 is left out as a total, though its rows add up to 600. Count it as a row 3 rows counted."), w.notes.join(" | "));
  // 2,000 names with whole amounts, some the sum of the ones beside them by chance: every one a row
  const names = Array.from({ length: 2000 }, (_, i) => [`Customer ${String.fromCharCode(65 + (i % 26))}${i}`, 1 + ((i * 7919) % 500)]);
  assert.deepEqual(await sum([["Customer", "Amount"], ...names], ["Amount"]), { Amount: names.reduce((s, r) => s + r[1], 0) });
});

test("H1 typed above its months, 2nd half typed above the rest: left out, and said under the headline", async () => {
  const o = [40, 52, 47, 60, 58, 63, 70, 65, 72, 80, 85, 90], r = [4000, 5200, 4700, 6100, 5800, 6300, 7000, 6400, 7300, 8100, 8600, 9200];
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], sum = (a) => a.reduce((x, y) => x + y, 0);
  const rows = [["Month", "Orders", "Revenue"], ["1st half", "=SUM(B3:B8)", "=SUM(C3:C8)"], ...M.slice(0, 6).map((m, i) => [m, o[i], r[i]]), ["2nd half", sum(o.slice(6)), sum(r.slice(6))], ...M.slice(6).map((m, i) => [m, o[6 + i], r[6 + i]])];
  const p = await read({ title: "Half years", rows });
  // by hand: Orders 782, Revenue 78,700
  assert.deepEqual(figuresOf(p, ["Orders", "Revenue"]).figures, { Orders: 782, Revenue: 78700 });
  assert.ok(p.notes.includes("12 rows counted; left out as totals: “1st half” and “2nd half”."), p.notes.join(" | "));
});

test("debug", { skip: !process.env.TOTALS_DEBUG }, async () => {
  const rows = process.env.TOTALS_DEBUG.split(" / ").map((l) => (l === "-" ? [] : l.split("|").map((x) => (x === "" ? null : x.startsWith("'") ? { v: x.slice(1) } : isNaN(+x) || x.startsWith("=") ? x : +x))));
  const p = await read({ title: "Debug", rows });
  console.log(JSON.stringify(p, null, 1).slice(0, 3000));
});

test("totals typed above their rows by any name, a title over groups parted by empty rows, numbers as text beside sums", async () => {
  const M = (n) => ["Jan", "Feb", "Mar"][n], t = (v) => ({ v: String(v) });
  // by hand: 10 + 20 + 30 + 40 + 50 + 60 = 210
  for (const rows of [
    [["Month", "Orders"], ["H1", 60], ["Jan", 10], ["Feb", 20], ["Mar", 30], ["H2", 150], ["Jul", 40], ["Aug", 50], ["Sep", 60]],
    [["Month", "Orders"], ["Jan-Jun total", 60], ["Jan", 10], ["Feb", 20], ["Mar", 30], ["Jul", 40], ["Aug", 50], ["Sep", 60]],
    [["Month", "Orders"], ["1e halfjaar", 60], ["Jan", 10], ["Feb", 20], ["Mar", 30], ["2e halfjaar", 150], ["Jul", 40], ["Aug", 50], ["Sep", 60]],
  ]) assert.deepEqual(figuresOf(await read({ title: "Orders", rows }), ["Orders"]).figures, { Orders: 210 }, rows[1][0]);
  // by hand: 100 + 80 + 150 + 60 = 390; 5,000 + 4,100 + 7,500 + 2,900 = 19,500
  const s = await read({ title: "Stores", rows: [["Store results 2026"], ["Store", "Units", "Revenue"], ["Amsterdam", 100, 5000], ["Utrecht", 80, 4100], [], ["Berlin", 150, 7500], ["Hamburg", 60, 2900]] });
  assert.deepEqual(figuresOf(s, ["Units", "Revenue"]).figures, { Units: 390, Revenue: 19500 });
  // "950" and "2100" kept as text, which the sheet's own SUMs pass over; by hand: Actual 1,100 + 950 + 1,300 + 1,800 + 2,600 + 2,100 = 9,850
  const b = await read({ title: "Budget", rows: [["Department", "Month", "Budget", "Actual"], ...[0, 1, 2].map((n) => ["Marketing", M(n), 1000, [1100, t(950), 1300][n]]), ["Marketing", "1st half", 3000, "=SUM(D2:D4)"], ...[0, 1, 2].map((n) => ["IT", M(n), 2000, [1800, 2600, t(2100)][n]]), ["IT", "1st half", 6000, "=SUM(D6:D8)"], ["Total", null, "=C5+C9", "=D5+D9"]] });
  assert.deepEqual(figuresOf(b, ["Budget", "Actual"]).figures, { Budget: 9000, Actual: 9850 });
  assert.ok(b.notes.includes("6 rows counted; left out as totals: “Marketing 1st half”, “IT 1st half” and “Total”."), b.notes.join(" | "));
});

test("a column of zeros beside 10,000 rows, and an old page's check of them: well under a second each", async () => {
  const { kept, countsAgain } = await import("../lib/turn-sheet.mjs");
  const rows = Array.from({ length: 10000 }, (_, i) => ({ Item: `Item ${i}`, Amount: 1000 + i * 7.31, Discount: 0 }));
  const keep = { cols: ["Item", "Amount", "Discount"], words: ["Item"] };
  let t0 = performance.now();
  assert.equal(kept(rows, keep).length, 10000);
  assert.ok(performance.now() - t0 < 1000, `kept() took ${Math.round(performance.now() - t0)} ms`);
  t0 = performance.now();
  countsAgain(rows.slice(0, 5000), keep, true, true);
  assert.ok(performance.now() - t0 < 1000, `countsAgain() took ${Math.round(performance.now() - t0)} ms`);
  // every row nameless in a table with names, and every one a hit: still bounded
  const half = Array.from({ length: 6000 }, (_, i) => (i % 2 ? { Item: null, Amount: 5, Discount: 0 } : { Item: `Item ${i}`, Amount: 5, Discount: 0 }));
  t0 = performance.now();
  kept(half, keep);
  assert.ok(performance.now() - t0 < 1000, `kept() on nameless rows took ${Math.round(performance.now() - t0)} ms`);
});

test("numbers kept as text read by the sheet's language and what the column shows; one that can be read two ways stays text, and is said", async () => {
  const { tidyColumn } = await import("../viewer/sheet-table.js");
  // a Dutch sheet: the comma is the decimal one
  assert.deepEqual(tidyColumn(["1,500", "2,250", "0,750", "3"], null, "nl-NL"), [1.5, 2.25, 0.75, 3]);
  assert.deepEqual(tidyColumn(["1.234,50", "99,9", "12", "7"], null, "nl-NL"), [1234.5, 99.9, 12, 7]);
  // an English one: the comma between thousands, unless the column shows it as the decimal one ("0,750", "1,5")
  assert.deepEqual(tidyColumn(["1,500", "2,250", "3"], null, "en-US"), [1500, 2250, 3]);
  assert.deepEqual(tidyColumn(["1,500", "2,250", "0,750", "3"], null, "en-US"), [1.5, 2.25, 0.75, 3]);
  assert.deepEqual(tidyColumn(["1,234.50", "950", "7"], null, "nl-NL"), [1234.5, 950, 7]);
  // both shown: "1,500" can be read two ways, so it stays text, and the column says which
  const two = tidyColumn(["1,5", "2.5", "1,500", "4", "6"], null, "en-US");
  assert.deepEqual([...two], [1.5, 2.5, "1,500", 4, 6]);
  assert.deepEqual(two.twoWays, ["1,500"]);
  // a code with a 0 in front stays a code
  assert.deepEqual(tidyColumn(["0123", "0456"], null, "en-US"), ["0123", "0456"]);
  const id = app.store.create({ type: "sheet", title: "Costs" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["Paper", { v: "1,5" }], ["Pens", { v: "2.5" }], ["Toner", { v: "1,500" }], ["Desks", 4], ["Lamps", 6]] }]);
  const made = T.turnInto(id, "data");
  assert.ok(made.left.some((x) => /a number in “Amount” on “.+” that can be read two ways \(“1,500”: a thousand and more, or one and a bit\), kept as text/.test(x)), JSON.stringify(made.left));
});

test("the last row the sum of every plain row above it is a total whatever its name, and said; with two above, the name decides and nothing is asked", async () => {
  const one = async (rows, ms) => { const p = await read({ title: "Sheet", rows }); return { ...figuresOf(p, ms), notes: p.notes }; };
  // by hand: 40 + 25 + 30 + 15 + 20 + 10 = 140
  const a = await one([["Region", "Item", "Sold"], ["Coast", "Bread", 40], ["Coast", "Cake", 25], ["Coast", "Subtotal", 65], ["Hills", "Bread", 30], ["Hills", "Subtotal", 30], ["Lakes", "Bread", 15], ["Lakes", "Cake", 20], ["Lakes", "Pie", 10], ["Lakes", "Subtotal", 45], ["All regions", "", 140]], ["Sold"]);
  assert.deepEqual(a.figures, { Sold: 140 });
  assert.ok(a.notes.includes("“All regions” 140 is left out as a total. Count it as a row 6 rows counted; left out as totals: “Coast Subtotal”, “Hills Subtotal” and “Lakes Subtotal”."), a.notes.join(" | "));
  // a margin % beside the sums counts for nor against; by hand 5,000 + 3,000 + 2,000 + 1,000 = 11,000; 3,500 + 2,400 + 1,300 + 700 = 7,900
  const b = await one([["Shop", "Revenue", "Cost", "Margin %"], ["North", 5000, 3500, 30], ["South", 3000, 2400, 20], ["East", 2000, 1300, 35], ["West", 1000, 700, 30], ["All shops", 11000, 7900, 28.18]], ["Revenue", "Cost"]);
  assert.deepEqual(b.figures, { Revenue: 11000, Cost: 7900 });
  // by hand: 310 + 290 + 330 + 350 + 345 + 370 = 1,995
  const c = await one([["Month", "Orders"], ["Jan 2025", 310], ["Feb 2025", 290], ["Mar 2025", 330], ["Q1 2025", 930], ["Jan 2026", 350], ["Feb 2026", 345], ["Mar 2026", 370], ["Q1 2026", 1065], ["Both years", 1995]], ["Orders"]);
  assert.deepEqual(c.figures, { Orders: 1995 });
  // Ads: 400 + 650 + 450 = 1,500 by chance, while its budget is the rows' highest and no sum: a row, said with the click;
  // by hand 1,700 + 800 + 1,600 + 1,700 = 5,800 and 400 + 650 + 450 + 1,500 = 3,000
  const ads = await one([["Category", "Budget", "Spent"], ["Travel", 1700, 400], ["Rent", 800, 650], ["Food", 1600, 450], ["Ads", 1700, 1500]], ["Budget", "Spent"]);
  assert.deepEqual(ads.figures, { Budget: 5800, Spent: 3000 });
  assert.match(ads.notes.join(" "), /“Ads” 1,700 is counted as a row\. Leave it out as a total/);
  // a price that is the same everywhere counts for nor against a total under it; by hand 2 + 3 + 4 = 9
  assert.deepEqual((await one([["Item", "Pieces", "Price"], ["Pens", 2, 5], ["Ink", 3, 5], ["Paper", 4, 5], ["Everything", 9, 5]], ["Pieces"])).figures, { Pieces: 9 });
  // a real last row, large, not the sum: a row; by hand 120 + 80 + 100 + 900 = 1,200
  assert.deepEqual((await one([["Shop", "Sales"], ["North", 120], ["South", 80], ["East", 100], ["West", 900]], ["Sales"])).figures, { Sales: 1200 });
  // Mar is Jan + Feb, two above: a month, and nothing asked (a sheet this small doesn't ask); by hand 100 + 200 + 300 = 600
  const d = await one([["Month", "Sales"], ["Jan", 100], ["Feb", 200], ["Mar", 300]], ["Sales"]);
  assert.deepEqual(d.figures, { Sales: 600 });
  assert.ok(!d.notes.some((x) => /Leave it out|Count it as a row/.test(x)), d.notes.join(" | "));
  // a sign-up sheet of three: Priya's 3 is Maya's 2 and Tom's 1, a person all the same, and nothing asked; by hand 2 + 1 + 3 = 6
  const e = await one([["Name", "Brings", "Hours"], ["Maya", "Tables", 2], ["Tom", "Cake", 1], ["Priya", "Speakers", 3]], ["Hours"]);
  assert.deepEqual(e.figures, { Hours: 6 });
  assert.ok(!e.notes.some((x) => /Leave it out|Count it as a row|total/.test(x)), e.notes.join(" | "));
  // Apr is Jan to Mar, and a running total beside it says it is a month; by hand 10 + 20 + 30 + 60 = 120
  assert.deepEqual((await one([["Month", "Amount", "Running total"], ["Jan", 10, 10], ["Feb", 20, 30], ["Mar", 30, 60], ["Apr", 60, 120]], ["Amount"])).figures, { Amount: 120 });
});

test("a grand total on top with an empty row under it, then the groups: one table, read; a header of two rows says why there is no figure", async () => {
  const s05 = [["Region", "Product", "Units", "Sales"], ["Grand total", "", "=C7+C12+C17", "=D7+D12+D17"], [],
    ["North", "Apples", 120, 2400], ["", "Pears", 80, 1760], ["", "Plums", 45, 1125], ["", "Subtotal", "=SUM(C4:C6)", "=SUM(D4:D6)"], [],
    ["South", "Apples", 200, 4000], ["", "Pears", 150, 3300], ["", "Plums", 60, 1500], ["", "Subtotal", "=SUM(C9:C11)", "=SUM(D9:D11)"], [],
    ["West", "Apples", 90, 1800], ["", "Pears", 30, 660], ["", "Plums", 110, 2750], ["", "Subtotal", "=SUM(C14:C16)", "=SUM(D14:D16)"]];
  const a = await read({ title: "Regions", rows: s05 });
  // by hand: 120 + 80 + 45 + 200 + 150 + 60 + 90 + 30 + 110 = 885; 2,400 + 1,760 + 1,125 + 4,000 + 3,300 + 1,500 + 1,800 + 660 + 2,750 = 19,295
  assert.deepEqual(figuresOf(a, ["Units", "Sales"]).figures, { Units: 885, Sales: 19295 });
  assert.match(a.lede, /The highest is South, with 8,800\./);
  // typed, one column: by hand 2,500 + 7,300 + 1,660 = 11,460
  const b = await read({ title: "Regions", rows: [["Region", "Sales"], ["Grand total", 11460], [], ["North", 2500], ["South", 7300], ["Subtotal", 9800], [], ["West", 1660], ["Subtotal", 1660]] });
  assert.deepEqual(figuresOf(b, ["Sales"]).figures, { Sales: 11460 });
  // Q1 and Q2 over Units and Revenue
  const id = app.store.create({ type: "sheet", title: "Stores" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Store results 2026"], ["", "Q1", "", "Q2", ""], ["Store", "Units", "Revenue", "Units", "Revenue"], ["Amsterdam", 100, 5000, 120, 6000], ["Utrecht", 80, 4100, 90, 4500], [], ["Berlin", 150, 7500, 160, 8200]] }]);
  const html = app.dash.read(T.turnInto(id, "data").id).files["index.html"];
  assert.match(html, /<p class="note" id="why">No figures: the table on “Sheet1” has its column names on two rows \(Q1 and Q2 over Units and Revenue\), and a dashboard reads them from one\. Put them in one row \(Q1 Units, Q1 Revenue, …\) and turn the sheet into a dashboard again\.<\/p>/);
});
