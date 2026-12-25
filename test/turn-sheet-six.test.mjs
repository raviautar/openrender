// Six made-up sheets a person might make into a dashboard, read as by someone with a minute: every sentence and number
// the page writes by itself, as it should be. A wrong sentence (one order called the best day, grades added up, a
// reorder level added up) shows here first. The page's own check passes in each.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { MESSY_OPS } from "./messy-sales.mjs";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

async function read({ title, rows, f = {}, ops = null, later = null }) {
  const id = app.store.create({ type: "sheet", title }).id;
  app.sheets.ops(id, ops || [{ op: "cells.set", at: "A1", values: rows }, ...Object.entries(f).map(([range, fmt]) => ({ op: "cells.format", range, fmt }))]);
  const made = T.turnInto(id, "data"), d = app.dash.read(made.id), html = d.files["index.html"];
  // the sheet changed after the dashboard was made
  if (later) app.sheets.ops(id, later);
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params: {}, user: "you", theme: "light", mode: "select", scripts: [] } });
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
    also: all("#also").map((e) => (e.hidden ? null : said(e)))[0], todo: all("#todo").map(said)[0], lede: all("#lede").map(said)[0], tiles: all(".tiles section").map(said),
    charts: all('[data-draw^="chart"]').map((e) => e.querySelector("svg")?.getAttribute("aria-label") || said(e)),
    first: all("tbody[data-draw]").map((b) => b.children[0]?.children.map((c) => c.textContent).join("|"))[0],
    notes: all(".note").map(said), order: all(".lede").map((e) => e.id),
  };
}
const day = (s) => { const [y, m, d] = s.split("-").map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; };

test("sales: orders on single days are added up by month, the last month says up to which day, and the rows keep their days", async () => {
  const D = ["2026-01-04", "2026-01-09", "2026-01-15", "2026-01-22", "2026-01-29", "2026-02-03", "2026-02-10", "2026-02-14", "2026-02-21", "2026-02-27", "2026-03-03", "2026-03-08", "2026-03-14", "2026-03-20", "2026-03-26"];
  const A = [120, 45, 310, 80, 95, 640, 55, 130, 75, 210, 385, 25, 160, 12.5, 45];
  const rows = [["Order", "Date", "Region", "Product", "Amount"], ...D.map((d, i) => [`S-${1001 + i}`, day(d), ["North", "South", "East"][i % 3], ["Chair", "Lamp", "Table", "Vase"][i % 4], A[i]])];
  const p = await read({ title: "Shop orders", rows, f: { "B2:B16": "dd-mm-yyyy", "E2:E16": "€#,##0.00" } });
  // by hand: January 650, February 1,110, March 627.50; 627.50 is 43% under 1,110
  assert.equal(p.lede, "Amount comes to €2,388 in all. The highest is Feb 2026, with €1,110.");
  assert.deepEqual(p.tiles, ["Amount, total €2,388 Mar 2026, up to 26-03-2026: €628, 43% down on Feb 2026"]);
  assert.deepEqual(p.charts, ["Stacked column chart: Amount by month, for each Region. North, South and East by Month. Together: highest €1,110 (Feb 2026), lowest and last €627.5 (Mar 2026). Jan 2026: North €200, South €140 and East €310; Feb 2026: North €265, South €130 and East €715; Mar 2026: North €160, South €397.5 and East €70.",
    // by hand, Lamp: 45 + 640 + 210 + 12.50 = 907.50
    "Bar chart: Amount by Product. Lamp: €907.5; Table: €795; Chair: €450; Vase: €235."]);
  assert.equal(p.first, "S-1001|04-01-2026|North|Chair|€120.00");
});

test("hours: a few entries a day, within one month, stay by day; a last day with only one entry so far is not compared", async () => {
  const D = ["2026-03-02", "2026-03-02", "2026-03-03", "2026-03-03", "2026-03-04", "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-06", "2026-03-09", "2026-03-09", "2026-03-10"];
  const N = ["Ada", "Ben", "Ada", "Cleo", "Ben", "Cleo", "Ada", "Ben", "Cleo", "Ada", "Ben", "Cleo"], P = ["Website", "Audit", "Website", "Website", "Audit", "Training", "Audit", "Website", "Training", "Website", "Audit", "Website"], H = [7.5, 6, 8, 4, 7, 3.5, 6.5, 8, 5, 7, 6, 8];
  const p = await read({ title: "Team hours", rows: [["Name", "Date", "Project", "Hours"], ...D.map((d, i) => [N[i], day(d), P[i], H[i]])], f: { "B2:B13": "dd-mm-yyyy" } });
  assert.equal(p.lede, "Hours come to 76.5 in all. The highest is 02-03-2026, with 13.5.");
  // by hand: 09-03 is 7 + 6 = 13, 06-03 is 8 + 5 = 13; 10-03 has one row where the days before have two
  assert.deepEqual(p.tiles, ["Hours, total 76.5 09-03-2026: 13, the same as 06-03-2026; 10-03-2026 left out, with only 1 row"]);
  assert.match(p.charts[0], /^Stacked column chart: Hours by Date, for each Name\. Ada, Ben and Cleo by Date, 7 bars\. Together: highest 13\.5 \(02-03-2026\), lowest 6\.5 \(05-03-2026\)/);
});

test("budget: the headline is how far over the budget it went, and where most; the total row left out", async () => {
  const p = await read({ title: "Home budget 2026", rows: [["Category", "Budget", "Spent"], ["Rent", 1200, 1200], ["Groceries", 450, 512.4], ["Transport", 150, 98], ["Fun", 200, 260], ["Savings", 300, 300], ["Total", "=SUM(B2:B6)", "=SUM(C2:C6)"]], f: { "B2:C7": "€#,##0.00" } });
  // by hand: 2,370.40 - 2,300 = 70.40 over; Groceries 512.40 - 450 = 62.40, Fun 260 - 200 = 60
  assert.equal(p.lede, "Spent comes to €2,370.40, €70.40 over the budget of €2,300.00. Most over: Groceries, by €62.40.");
  assert.deepEqual(p.tiles, ["Budget, total €2,300 Highest: Rent, 52% of it", "Spent, total €2,370 Highest: Rent, 51% of it"]);
  assert.deepEqual(p.charts, ["Column chart: Budget and Spent by Category. Rent: Budget €1,200 and Spent €1,200; Groceries: Budget €450 and Spent €512.4; Transport: Budget €150 and Spent €98; Fun: Budget €200 and Spent €260; Savings: Budget €300 and Spent €300."]);
});

test("survey: a score is averaged, by age group, its Yes and No counted, and respondent numbers are no figure", async () => {
  const R = [[1, "18-29", 4, "Yes"], [2, "30-44", 5, "Yes"], [3, "18-29", 3, "No"], [4, "45+", 4, "Yes"], [5, "30-44", 2, "No"], [6, "45+", 5, "Yes"], [7, "18-29", 4, "Yes"], [8, "30-44", 3, "Yes"], [9, "45+", 1, "No"], [10, "18-29", 5, "Yes"]];
  const p = await read({ title: "Workshop survey", rows: [["Respondent", "Age group", "Score", "Recommend"], ...R] });
  assert.equal(p.lede, "Score is 3.6 on average. The highest is 18-29, with 4.");
  assert.deepEqual(p.tiles, ["Score, average 3.6 Highest: 18-29, 4", "Recommend: Yes 7 of 10 70% answered Yes"]);
  assert.deepEqual(p.charts, ["Bar chart: Score by Age group. 18-29: 4; 30-44: 3.333; 45+: 3.333."]);
});

test("stock: a reorder level is never added up, and stands beside the stock it is for", async () => {
  const p = await read({ title: "Stock list", rows: [["Item", "SKU", "In stock", "Reorder at", "Unit price"], ["Paper A4", "P-100", 40, 20, 4.5], ["Pens blue", "P-210", 8, 25, 0.8], ["Stapler", "S-300", 12, 5, 7.95], ["Toner", "T-410", 2, 3, 59], ["Folders", "F-120", 150, 50, 0.35], ["Tape", "T-115", 0, 10, 1.2]], f: { "E2:E7": "€#,##0.00" } });
  assert.equal(p.lede, "In stock comes to 212 in all. The highest is Folders, with 150.");
  assert.deepEqual(p.tiles, ["In stock, total 212 Highest: Folders, 71% of it", "Unit price, average €12.30 Highest: Toner, €59.00"]);
  assert.equal(p.charts[0], "Column chart: In stock and Reorder at by Item. Paper A4: In stock 40 and Reorder at 20; Pens blue: In stock 8 and Reorder at 25; Stapler: In stock 12 and Reorder at 5; Toner: In stock 2 and Reorder at 3; Folders: In stock 150 and Reorder at 50; Tape: In stock 0 and Reorder at 10.");
});

test("stock of a shop by SKU: named by product, a price on a chart of its own, and one product of 40 said by its number", async () => {
  const rows = [["SKU", "Product", "Supplier", "In stock", "Reorder at", "Sell price"]];
  for (let i = 0; i < 40; i++) rows.push([`SKU-${String(i + 1).padStart(4, "0")}`, i === 7 ? "Peanut butter, pack of 4" : `Thing ${i + 1}, small`, i % 2 ? "Greenbox" : "Noordveld", i === 7 ? 90 : 30 + i, 16 + (i % 5), 1.5 + (i % 9)]);
  const p = await read({ title: "Stock, corner shop", rows });
  // by hand: In stock 90 + (30 + ... + 69 without 37) = 90 + 1980 - 37 = 2033; 90 of it is 4%, too little to say
  assert.equal(p.lede, "In stock comes to 2,033 in all. The highest is Peanut butter, pack of 4, with 90.");
  assert.equal(p.tiles[0], "In stock, total 2,033 Highest: “Peanut butter, pack of 4”, 90");
  assert.match(p.charts[0], /^Bar chart[^:]*: In stock and Reorder at by Product\./);
  // the price on an axis of its own, never with the pieces in stock
  const titles = p.charts.map((c) => c.split(".")[0]);
  assert.ok(titles.some((c) => /: Sell price by Product$/.test(c)), titles.join(" | "));
  assert.ok(!titles.some((c) => /In stock/.test(c) && /price/.test(c)), titles.join(" | "));
  assert.ok(!p.charts.join(" ").includes("SKU-"), p.charts.join(" | "));
});

test("months across with a Total column: the headline leads with the Total, which no chart adds in again", async () => {
  const p = await read({ title: "Region sales", rows: [["Region", "Jan", "Feb", "Mar", "Total"], ["North", 50, 60, 70, "=SUM(B2:D2)"], ["South", 40, 45, 50, "=SUM(B3:D3)"], ["East", 30, 35, 60, "=SUM(B4:D4)"]] });
  // by hand: North 180, South 135, East 125, together 440; North is 41% of it
  assert.equal(p.lede, "The total is 440. The highest is North, with 180.");
  assert.deepEqual(p.tiles, ["Total 440 Highest: North, 41% of it", "Jan, total 120 Highest: North, 42% of it", "Feb, total 140 17% up on Jan", "Mar, total 180 29% up on Feb"]);
  assert.ok(!p.charts.join(" ").includes("Total"), p.charts.join(" | "));
});

test("grades: marks out of ten for each subject are averaged, never added up into a share", async () => {
  const p = await read({ title: "Class 3B grades", rows: [["Student", "Maths", "English", "Science"], ["Ava", 7.5, 8, 6.5], ["Noah", 5.5, 6, 7], ["Mila", 9, 7.5, 8.5], ["Liam", 4.5, 6.5, 5], ["Zoe", 8, 9, 7.5], ["Finn", 6, 5.5, 6]] });
  // by hand: Maths 40.5 / 6 = 6.75, English 42.5 / 6 = 7.08, Science 40.5 / 6 = 6.75
  assert.equal(p.lede, "Maths is 6.75 on average. The highest is Mila, with 9.");
  assert.deepEqual(p.tiles, ["Maths, average 6.75 Highest: Mila, 9", "English, average 7.08 Highest: Zoe, 9", "Science, average 6.75 Highest: Mila, 8.5"]);
});

test("a messy export: every month from the one names row, subtotals and the TOTAL left out and said, \"north\" in North, a day typed as text in its month", async () => {
  const p = await read({ title: "regional-sales-H1", ops: MESSY_OPS });
  // by hand: Jan 179,600, Feb 182,700, Mar 177,760 (with 28-03-2026), Apr 177,940, May 176,860, Jun 178,000
  assert.equal(p.lede, "Sales come to €1,072,860 in all. The highest is Feb 2026, with €182,700.");
  assert.deepEqual(p.tiles, ["Sales, total €1,072,860 Jun 2026, up to 6/28/2026: €178,000, 0.6% up on May 2026", "Target, total €1,116,000 Jun 2026, up to 6/28/2026: €186,000, the same as May 2026"]);
  // four regions are too many to tell apart within a column: the months plain, then a bar for each region, "north" in North
  assert.match(p.charts[0], /^Column chart: Sales by month\. Sales by Calendar month\. Highest €182,700 \(Feb 2026\), lowest €176,860 \(May 2026\)/);
  assert.match(p.charts[1], /^Bar chart: Sales by Region\. /);
  for (const r of ["North", "South", "East", "West"]) assert.equal(p.charts[1].split(`${r}: `).length, 2, p.charts[1]);
  // (one person sells in each region: the same bars again by person aren't a third chart)
  assert.equal(p.charts.length, 2, p.charts.join("\n"));
  assert.ok(!p.charts.join(" ").includes("No month"));
  assert.match(p.notes.join(" "), /\d+ rows counted; left out as totals: “Q1 subtotal”, “Q2 subtotal” and “TOTAL”\./);
  // with a chart of the sheet that adds the rows up by month (Quick chart makes one): the same six months, not 24 points
  const q = await read({ title: "regional-sales-H1", ops: [...MESSY_OPS, { op: "chart.add", type: "line", range: "A4:A32,D4:D32", group: "month", title: "Sales by month" }] });
  assert.equal(q.lede, "Sales come to €1,072,860 in all. The highest is Feb 2026, with €182,700.");
  assert.equal(q.charts[0], "Line chart: Sales by month. Sales by Calendar month. Highest €182,700 (Feb 2026), lowest €176,860 (May 2026), last €178,000 (Jun 2026). Jan 2026: €179,600; Feb 2026: €182,700; Mar 2026: €177,760; Apr 2026: €177,940; May 2026: €176,860; Jun 2026: €178,000.");
});

test("the same export once the empty row is gone and the Q1 rows are a table, which stops at “Q1 subtotal”: the half year, or said", async () => {
  // a table the sheet made by itself (as the walker's): the Q2 rows of the same columns come along, as without it
  const made = await read({ title: "regional-sales-H1", ops: [...MESSY_OPS, { op: "rows.delete", at: 18, count: 1 }, { op: "table.add", range: "A4:F16", auto: true }] });
  assert.equal(made.lede, "Sales come to €1,072,860 in all. The highest is Feb 2026, with €182,700.");
  assert.match(made.notes.join(" "), /rows counted; left out as totals: “Q1 subtotal”, “Q2 subtotal” and “TOTAL”\./);
  // one a person made and named counts as it is: the first quarter, and it says the rows under it are not in it
  const own = await read({ title: "regional-sales-H1", ops: [...MESSY_OPS, { op: "rows.delete", at: 18, count: 1 }, { op: "table.add", range: "A4:F16", name: "Q1" }] });
  assert.equal(own.lede, "Sales come to €540,060 in all. The highest is Feb 2026, with €182,700.");
  assert.match(own.notes.join(" "), /Counts the table A4:F16 on “[^”]+”; rows 17 to 31 under it, with the same columns, are not in it\./);
  // the person makes the table take in the rows under it: the page counts them and no longer says they are out
  const wide = await read({ title: "regional-sales-H1", ops: [...MESSY_OPS, { op: "rows.delete", at: 18, count: 1 }, { op: "table.add", range: "A4:F16", name: "Q1" }], later: [{ op: "table.update", table: "Q1", range: "A4:F31" }] });
  assert.equal(wide.lede, "Sales come to €1,072,860 in all. The highest is Feb 2026, with €182,700.");
  assert.ok(!/rows 17 to 31/.test(wide.notes.join(" ")), wide.notes.join(" | "));
  assert.match(wide.notes.join(" "), /Counts the table on “[^”]+”, as far as it goes now\./);
});

test("a stock list with a Status of Order or OK starts with what to order, by product, and follows the sheet", async () => {
  const rows = [["SKU", "Product", "In stock", "Reorder at", "Status"]];
  for (let i = 0; i < 12; i++) rows.push([`SKU-${String(i + 1).padStart(4, "0")}`, ["Honey, 1 kg", "Rice, bag", "Crackers, 6-pack", "Tea, tin", "Soap bar", "Lentils, jar"][i % 6] + (i >= 6 ? ", large" : ""), [4, 40, 5, 30, 22, 3, 18, 26, 2, 35, 41, 15][i], 10, `=IF(C${i + 2}<D${i + 2},"Order","OK")`]);
  const p = await read({ title: "Stock", rows });
  // by hand: below 10 are Honey, 1 kg (4), Crackers, 6-pack (5), Lentils, jar (3) and Crackers, 6-pack, large (2): 4 of 12
  assert.equal(p.todo, "4 of 12 say Order: Honey, 1 kg; Crackers, 6-pack; Lentils, jar and 1 more.");
  assert.equal(p.tiles[0], "Status: Order 4 of 12 Honey, 1 kg; Crackers, 6-pack; Lentils, jar and 1 more");
  // two rows typed under it without a status yet: not counted either way, and said
  const q = await read({ title: "Stock", rows: [...rows, ["SKU-0013", "Oat milk", 24, 8, ""], ["SKU-0014", "Rye bread", 3, 5, ""]] });
  assert.equal(q.todo, "4 of 12 say Order: Honey, 1 kg; Crackers, 6-pack; Lentils, jar and 1 more. 2 rows have no Status yet.");
});

test("an order list with Open or Done: how many are open comes first; a list where all is fine says none", async () => {
  const D = ["2026-03-02", "2026-03-05", "2026-03-09", "2026-03-12", "2026-03-16", "2026-03-19"];
  const p = await read({ title: "Orders", rows: [["Order", "Date", "Customer", "Amount", "State"], ...D.map((d, i) => [`O-${101 + i}`, day(d), ["Bakery Jansen", "Hotel Duin", "Cafe Molen"][i % 3], [120, 80, 45.5, 300, 64, 99][i], i % 3 === 1 ? "Open" : "Done"])], f: { "B2:B7": "dd-mm-yyyy" } });
  // and what they come to: 80 + 64 of the 708.50
  assert.equal(p.todo, "2 of 6 orders are open: O-102 and O-105, 144 of the 708.5 in Amount.");
  assert.equal(p.tiles[0], "State: Open 2 of 6 O-102 and O-105");
  const q = await read({ title: "Deliveries", rows: [["Delivery", "Supplier", "Boxes", "Arrived"], ["D-1", "Greenbox", 12, "On time"], ["D-2", "Noordveld", 4, "On time"], ["D-3", "Greenbox", 9, "Late"]] });
  assert.equal(q.todo, "1 of 3 deliveries is late: D-3.");
});

test("what is still to be done is said as a person would: none of them is open, who hasn't paid, what isn't paid yet, what is still to ship", async () => {
  const say = async (title, rows, later) => (await read({ title, rows, later })).todo;
  const tickets = [["Ticket", "Subject", "Status", "Hours"], ["T-31", "Login", "Open", 2], ["T-32", "Invoice", "Closed", 3], ["T-33", "Bug", "Closed", 5]];
  assert.equal(await say("Tickets", tickets), "1 of 3 tickets is open: Login.");
  assert.equal(await say("Tickets", tickets, [{ op: "cells.set", at: "C2", values: [["Closed"]] }]), "None of 3 tickets is open now.");
  assert.equal(await say("Orders", [["Order", "Item", "Status"], ["O-1", "Mug", "To ship"], ["O-2", "Vase", "To ship"], ["O-3", "Bowl", "Shipped"]]), "2 of 3 orders are still to ship: Mug and Vase.");
  const paid = (title, head, names) => say(title, [[head, "Team", "Joined", "Paid 2026"], ...names.map((n, i) => [n, "AB"[i % 2], day(`2024-0${i + 1}-05`), i < 2 ? "No" : "Yes"])]);
  assert.match(await paid("Club members", "Name", ["Ann", "Bo", "Cy", "Di", "Ed"]), /^2 of 5 members (haven't paid|aren't paid yet) \(“Paid 2026” says No\): Ann and Bo\.$/);
  assert.equal(await say("Invoices", [["Invoice", "Client", "Paid"], ["F-1", "Acme", "No"], ["F-2", "Beta", "Yes"], ["F-3", "Cato", "Yes"]]), "1 of 3 invoices isn't paid yet: Acme.");
  // a word nobody says that way stays as the sheet has it
  assert.equal(await say("Stock", [["Item", "In stock", "Status"], ["Honey", 2, "Order"], ["Jam", 9, "OK"], ["Tea", 8, "OK"]]), "1 of 3 say Order: Honey.");
});

test("an order list within one month: the tiles name the biggest order, never one day's order or two against the day before", async () => {
  const D = ["2026-03-01", "2026-03-02", "2026-03-02", "2026-03-04", "2026-03-05", "2026-03-07", "2026-03-09", "2026-03-09"];
  const rows = [["Order", "Date", "Customer", "Product", "Qty", "Price"], ...D.map((d, i) => [`#${1001 + i}`, day(d), ["Bakker", "Visser", "Smit", "Mulder"][i % 4], ["Mug", "Plate", "Bowl"][i % 3], [2, 5, 1, 12, 3, 4, 1, 6][i], [12.5, 8, 22, 3.5, 15, 9.95, 49, 6.25][i]])];
  const p = await read({ title: "Orders, March", rows, f: { "B2:B9": "d-m-yyyy" } });
  // by hand: Qty 34, #1004 has 12 of it (35%); Price 126.2 / 8 = 15.78, #1007 the dearest at 49
  assert.equal(p.lede, "Qty comes to 34 in all. The highest is #1004, with 12.");
  assert.deepEqual(p.tiles, ["Qty, total 34 Highest: #1004, 35% of it", "Price, average 15.78 Highest: #1007, 49.00"]);
  // hours of a team (no order numbers) still go day by day
});

test("typed Q1, Q2 and Total rows inside the table are subtotals, never months: the half year once, not three times", async () => {
  const M = [["Jan", 78458.41, 21910.24, 94104.16, 56247.99], ["Feb", 53910.74, 36553.24, 81244.94, 27187.92], ["Mar", 60384.59, 77853.98, 65574.47, 59477.31], ["Apr", 35730.65, 25706.57, 23073.45, 91914.26], ["May", 83741.72, 58737.67, 77401.56, 47261.34], ["Jun", 61051.51, 49269.75, 49850.75, 61613.48]];
  const sum = (rs, c) => Math.round(rs.reduce((p, r) => p + r[c], 0) * 100) / 100, row = (name, rs) => [name, ...[1, 2, 3, 4].map((c) => sum(rs, c))];
  const all = [...M.slice(0, 3), row("Q1", M.slice(0, 3)), ...M.slice(3), row("Q2", M.slice(3)), row("Total", M)].map((r) => [...r, Math.round((r[1] + r[2] + r[3] + r[4]) * 100) / 100]);
  const p = await read({ title: "Regions, half year", ops: [{ op: "cells.set", at: "A1", values: [["Month", "North", "South", "East", "West", "Total"], ...all] }, { op: "table.add", range: "A1:F10", name: "Sales" }] });
  // by hand: North 373,277.62, South 270,031.45, East 391,249.33, West 343,702.30; together 1,378,261; May the best month, 267,142
  const said = [p.lede, ...p.tiles, ...p.charts, ...p.notes].join(" | ");
  assert.ok(!/1,119,832|Highest: Total|Q1:|Q2:/.test(said), said);
  assert.equal(p.lede, "The total is 1,378,261. The highest is May, with 267,142.");
  assert.deepEqual(p.tiles, ["Total 1,378,261 Jun: 221,785, 17% down on May", "North, total 373,278 Jun: 61,052, 27% down on May", "South, total 270,031 Jun: 49,270, 16% down on May", "East, total 391,249 Jun: 49,851, 36% down on May"]);
  assert.ok(!p.charts.some((c) => /\bQ[12]\b/.test(c)), p.charts.join(" | "));
});

test("typed Q1 and Q2 stay subtotals after a month changed under them", async () => {
  const rows = [["Month", "North", "South"], ["Jan", 100, 50], ["Feb", 120, 60], ["Mar", 90, 40], ["Q1", 310, 150], ["Apr", 80, 70], ["May", 110, 65], ["Jun", 130, 75], ["Q2", 320, 210]];
  const p = await read({ title: "Two regions", ops: [{ op: "cells.set", at: "A1", values: rows }, { op: "table.add", range: "A1:C9", name: "Sales" }, { op: "cells.set", at: "B2", values: [[140, 70]] }] });
  // by hand, Jan now 140 and 70, so Q1 adds up in neither column: North 140 + 120 + 90 + 80 + 110 + 130 = 670, South 410
  assert.equal(p.tiles[0].split(" Jun")[0], "North, total 670");
  assert.ok(!p.charts.some((c) => /\bQ[12]\b/.test(c)), p.charts.join(" | "));
});

test("a sheet of quarters is quarters: Q1 to Q4 that add up to nothing above them stay rows", async () => {
  const p = await read({ title: "Quarters", rows: [["Quarter", "Sales"], ["Q1", 120], ["Q2", 150], ["Q3", 260], ["Q4", 200]] });
  // Q3 is near Q1 and Q2 together, and still a quarter
  assert.equal(p.lede, "Sales come to 730 in all. The highest is Q3, with 260.");
});

test("amounts in the thousands stand in the headline without their cents, and a whole amount in a list keeps them: 41,799.00 beside 35,143.23", async () => {
  const p = await read({ title: "Regions", rows: [["Region", "Sales"], ["North", 35143.23], ["South", 41799], ["East", 27532.15]] });
  // by hand: 35,143.23 + 41,799 + 27,532.15 = 104,474.38
  assert.equal(p.lede, "Sales come to 104,474 in all. The highest is South, with 41,799.");
  // hours with one place stay as a sheet shows them: 9, not 9.0
  const g = await read({ title: "Hours", rows: [["Who", "Hours"], ["Ava", 7.5], ["Noah", 9], ["Mila", 6.5]] });
  assert.equal(g.lede, "Hours come to 23 in all. The highest is Noah, with 9.");
});

test("cells listed under Also in the sheet, then taken into the table the page reads: no longer listed twice", async () => {
  const ops = [{ op: "cells.set", at: "A1", values: [["Month", "North", "South"], ["Jan", 100, 50], ["Feb", 120, 60], ["Mar", 90, 40], ["Apr", 80, 70], ["May", 110, 65], ["Jun", 130, 75]] }, { op: "table.add", range: "A1:C4", name: "First" }];
  const before = await read({ title: "Two regions", ops });
  assert.match(String(before.also), /Apr/, String(before.also));
  const wide = await read({ title: "Two regions", ops, later: [{ op: "table.update", table: "First", range: "A1:C7" }] });
  // by hand: North 100 + 120 + 90 + 80 + 110 + 130 = 630
  assert.match(wide.tiles[0], /^North, total 630 /);
  assert.equal(wide.also, null, String(wide.also));
});

test("a long list with a third of it Unpaid: the total leads, then how much is unpaid, no string of numbers", async () => {
  const rows = [["Invoice", "Date", "Customer", "Amount", "Status"]];
  for (let i = 0; i < 45; i++) rows.push([`F-${201 + i}`, 46023 + i * 2, ["Bakery Jansen", "Hotel Duin", "Cafe Molen", "Van Dijk"][i % 4], 100 + i, i % 3 ? "Paid" : "Unpaid"]);
  const p = await read({ title: "Invoices", rows, f: { "B2:B46": "dd-mm-yyyy", "D2:D46": "€#,##0.00" } });
  // by hand: 45 × 100 + (0 + 1 + … + 44) = 5,490; unpaid are 0, 3, … 42: 15 × 100 + 315 = 1,815
  assert.match(p.lede, /^Amount comes to €5,490 in all\./);
  assert.equal(p.todo, "15 of 45 invoices are unpaid, €1,815 of the €5,490 in Amount.");
  assert.equal(p.tiles[0], "Status: Unpaid 15 of 45 €1,815 of the €5,490 in Amount");
  assert.ok(p.order.indexOf("lede") < p.order.indexOf("todo"), p.order.join());
});

test("how many and how much are never on one axis; the sheet's own chart of both becomes two, its ten largest stay ten", async () => {
  const rows = [["Product", "Items sold", "Takings"]];
  for (let i = 0; i < 9; i++) rows.push([["Rye", "White", "Spelt", "Rolls", "Buns", "Cake", "Tart", "Pie", "Scone"][i], 10 + ((i * 7) % 9), 900 + ((i * 5) % 9) * 100]);
  const p = await read({ title: "Bakery", rows, ops: [{ op: "cells.set", at: "A1", values: rows }, { op: "chart.add", type: "column", range: "A1:C10", title: "Sold and taken" }, { op: "chart.add", type: "bar", range: "A1:A10,C1:C10", title: "Best three", top: 3 }] });
  const both = p.charts.filter((c) => /Items sold/.test(c) && /Takings/.test(c));
  assert.deepEqual(both, [], "a count and an amount on one axis");
  assert.ok(p.charts.some((c) => /Items sold/.test(c)) && p.charts.some((c) => /Takings/.test(c)), p.charts.join(" | "));
  // by hand: takings 900 + 100 × (0 5 1 6 2 7 3 8 4), the three largest Pie 1,700, Cake 1,600 and Rolls 1,500
  const three = p.charts.filter((c) => /Pie/.test(c) && /Cake/.test(c) && /Rolls/.test(c) && !/Rye|White|Spelt|Buns|Tart|Scone/.test(c));
  assert.equal(three.length, 1, p.charts.join(" | "));
});

test("a budget with names over its groups, a Totaal, and under it what comes in and an offer: the budget is its own lines", async () => {
  const p = await read({ title: "Festival", rows: [["Post", "Begroot", "Uitgegeven", "Verschil"], ["Podium"], ["Huur", 8000, 8200, "=B3-C3"], ["Licht", 6000, 7100, "=B4-C4"], ["Subtotaal Podium", "=SUM(B3:B4)", "=SUM(C3:C4)", "=B5-C5"], ["Terrein", null, null, "=B6-C6"], ["Toiletten", 1800, 1800, "=B7-C7"], ["Beveiliging", 4200, 5600, "=B8-C8"], ["Subtotaal Terrein", "=SUM(B7:B8)", "=SUM(C7:C8)", "=B9-C9"], ["Totaal", "=B5+B9", "=C5+C9", "=B10-C10"], [], ["Verwachte inkomsten", 41500], ["Extra tent (offerte)", 2350]], f: { "B2:D13": "€#,##0" } });
  // by hand: 8,000 + 6,000 + 1,800 + 4,200 = 20,000 and 8,200 + 7,100 + 1,800 + 5,600 = 22,700
  assert.equal(p.lede, "Uitgegeven comes to €22,700, €2,700 over the begroot of €20,000. Most over: Beveiliging, by €1,400.");
  assert.ok(p.notes.some((n) => n.startsWith("4 rows counted; left out as totals: “Subtotaal Podium”, “Subtotaal Terrein” and “Totaal”.")), p.notes.join(" | "));
  assert.ok(!p.charts.some((c) => /Terrein|inkomsten/.test(c)), p.charts.join(" | "));
  // the same with one plain Total and no groups; more of the same under an empty row stays more of the same
  const q = await read({ title: "Costs", rows: [["Item", "Cost"], ["Rent", 900], ["Power", 100], ["Total", 1000], [], ["Income", 5000], ["Offer", 300]], f: { "B2:B7": "€#,##0" } });
  assert.match(q.lede, /^Cost comes to €1,000 in all\./);
  const m = await read({ title: "Costs", rows: [["Item", "Cost"], ["Rent", 900], ["Power", 100], ["Total", 1000], [], ["Rent", 950], ["Power", 80]], f: { "B2:B7": "€#,##0" } });
  assert.match(m.lede, /^Cost comes to €2,030 in all\./);
});

test("a count a month with an empty row between, one of them not counted, a note at the end: all of it, and the level to order at is no figure", async () => {
  const items = [["Oil", 85, 40], ["Flour", 55, 25], ["Beans", 131, 60], ["Rice", 46, 20]], day0 = day("2026-01-30"), rows = [["Counted on", "Item", "In stock", "Order below", "Note"]];
  for (let m = 0; m < 4; m++) { if (m) rows.push([]); items.forEach(([n, k, o], i) => rows.push([day0 + 30 * m, n, m === 2 && i === 3 ? "not counted" : k - 10 * m, o, m === 2 && i === 3 ? "Eva was ill" : null])); }
  const p = await read({ title: "Stock", rows, f: { "A2:A20": "dd/mm/yyyy" } });
  // by hand, 30 April: 85 + 55 + 131 + 46 - 4 × 30 = 197
  assert.equal(p.lede, "The latest In stock is 197. The highest is 30/01/2026, with 317.");
  assert.equal(p.tiles.length, 1, p.tiles.join(" | "));
  assert.ok(p.notes.some((n) => /^16 rows counted\. 1 amount isn't a number, so it isn't counted: “not counted”/.test(n)), p.notes.join(" | "));
});

test("a week's total over one closed day is a total like the others, not a day of 0; one name that comes back is said once", async () => {
  const D = (d) => day(`2026-02-0${d}`), rows = [["Day", "Takings"], [D(1), "closed"], ["Week total", "=SUM(B2:B2)"], [D(2), 500], [D(3), 480], [D(4), 510], ["Week total", "=SUM(B4:B6)"], [D(5), 470], [D(6), 520], [D(7), 940], ["Week total", "=SUM(B8:B10)"]];
  const p = await read({ title: "Takings", rows, f: { "A2:A11": "d mmm yyyy", "B2:B11": "€#,##0" } });
  // by hand: 500 + 480 + 510 + 470 + 520 + 940 = 3,420
  assert.match(p.lede, /^Takings come to €3,420 in all\./);
  assert.ok(p.notes.some((n) => n.startsWith("7 rows counted; left out as totals: “Week total” (3 times).")), p.notes.join(" | "));
  assert.doesNotMatch(p.charts.join(" | "), /Week total|lowest €0/);
});

test("invoices in three moneys: a total for each and never one of all; an invoice that is there twice is said", async () => {
  const rows = [["Invoice no", "Client", "Currency", "Amount"], ["F-1", "Hartman", "EUR", 1000], ["F-2", "Bluebird", "GBP", 500], ["F-3", "Kaya", "EUR", 1440], ["F-3", "Kaya", "EUR", 1440], ["F-4", "Pine", "USD", 700], ["F-5", "Kaya", "EUR", 60], ["F-6", "Pine", "USD", 50], ["F-7", "Omar", "EUR", 100], ["F-8", "Omar", "EUR", 200], ["F-9", "Omar", "EUR", 300], ["F-10", "Omar", "EUR", 400]];
  const p = await read({ title: "Invoices", rows, f: { "D2:D12": "#,##0.00" } });
  // by hand: EUR 1,000 + 1,440 + 1,440 + 60 + 100 + 200 + 300 + 400 = 4,940; USD 750; GBP 500
  assert.equal(p.lede, "Amount comes to €4,940.00, $750.00 and £500.00.");
  assert.deepEqual(p.tiles.map((t) => t.split(" Highest")[0]), ["Amount in EUR €4,940.00", "Amount in USD $750.00", "Amount in GBP £500.00"]);
  assert.ok(p.notes.includes("11 rows counted. “F-3” is there twice, the same in every column, and counts twice."), p.notes.join(" | "));
  // a fourth money typed later isn't in the totals, and that is said
  const q = await read({ title: "Invoices", rows, f: { "D2:D12": "#,##0.00" }, later: [{ op: "cells.set", at: "A13", values: [["F-11", "Nordlys", "SEK", 9000]] }] });
  assert.equal(q.lede, "Amount comes to €4,940.00, $750.00 and £500.00.");
  assert.match(q.notes.join(" | "), /“Currency” has SEK now as well: what is in it isn't in the totals here\./);
});
