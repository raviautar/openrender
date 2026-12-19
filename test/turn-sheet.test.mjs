// A sheet made into a dashboard: its page run in the dashboard runtime on a fake DOM, with the rows the server reads from
// the sheet. The check passes, totals and comparisons are right, the filter works, and the dashboard follows the sheet.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
// The page's report after what was just sent: it comes a moment after the last drawing, later on a busy computer.
async function settled(dom, from) {
  const said = () => dom.posted.slice(from).some((m) => m.t === "report" && m.check);
  for (const end = Date.now() + 20000; !said() && Date.now() < end;) await tick(20);
  await tick(150);
}
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

const sheetOf = (title, ops) => { const id = app.store.create({ type: "sheet", title }).id; app.sheets.ops(id, ops); return id; };
// The dashboard's page as the app shows it, its data loaded.
async function open(id, params = {}) {
  const d = app.dash.read(id), html = d.files["index.html"];
  const scripts = [...html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)];
  const body = html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, "");
  const dom = makeWindow({ html: body, init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params, user: "you", theme: "light", mode: "select", scripts: [] } });
  dom.load(path.join(ROOT, "viewer", "dash-d3.js"));
  dom.load(path.join(ROOT, "viewer", "dash-runtime.js"));
  for (const [, src, text] of scripts) dom.run(src ? d.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = await app.dash.run(id, k);
  dom.win.send({ t: "data", results });
  await settled(dom, dom.posted.length);
  const text = (sel) => dom.document.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim();
  return { dom, d, text, results, report: () => dom.posted.filter((m) => m.t === "report").at(-1) };
}

const SHOP = [
  { op: "cells.set", at: "A1", values: [["Shop numbers 2026"], ["All regions, in euros"]] },
  { op: "cells.set", at: "A4", values: [["Month", "Region", "Revenue", "Margin"], ["Jan", "North", 100, 0.2], ["Jan", "South", 300, 0.4], ["Feb", "North", 150, 0.3], ["Feb", "South", 350, 0.5], ["Mar", "North", 200, 0.1], ["Mar", "South", 400, 0.3], ["Total", null, "=SUM(C5:C10)", "=AVERAGE(D5:D10)"]] },
  { op: "cells.format", range: "C5:C11", fmt: "€#,##0" }, { op: "cells.format", range: "D5:D11", fmt: "0%" },
  { op: "chart.add", type: "line", range: "A4:A10,C4:C10", title: "Revenue, month by month", at: "H2" },
  { op: "cells.set", at: "H20", values: [["Target", 2000], ["Owner", "Finance"]] },
];

test("a sheet into a dashboard: titles, totals without the total row, comparisons, its chart, loose cells, and a check that passes", async () => {
  const sheet = sheetOf("Shop", SHOP);
  const before = JSON.stringify(app.sheets.read(sheet).sheets);
  const r = T.turnInto(sheet, "data");
  assert.equal(r.type, "data");
  assert.equal(r.title, "Shop (dashboard)");
  assert.deepEqual(r.left, []);
  const p = await open(r.id);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
  assert.equal(p.text("h1"), "Shop numbers 2026");
  assert.equal(p.text("#lede"), "Revenue comes to €1,500 in all. The highest is Mar, with €600.");
  assert.equal(p.text("#figure1"), "Revenue, total €1,500 Mar: €600, 20% up on Feb");
  assert.equal(p.text("#figure2"), "Margin, average 30% Mar: 20%, 20 points down on Feb");
  assert.equal(p.text("#chart1 h3"), "Revenue, month by month");
  assert.ok(p.dom.document.querySelector("#chart1 svg path"), "the line is drawn");
  assert.equal(p.dom.document.querySelectorAll("#table1 tbody tr").length, 6, "the total is not a row");
  assert.match(p.text("#also"), /Target ?2,000 ?Owner ?Finance/);
  assert.equal(JSON.stringify(app.sheets.read(sheet).sheets), before, "the sheet is as it was");
});

test("a sheet into a dashboard: the filter changes the figures, the chart and the rows", async () => {
  const r = T.turnInto(sheetOf("Shop", SHOP), "data");
  const p = await open(r.id);
  const pick = p.dom.document.querySelector("#filters select");
  assert.deepEqual(pick.querySelectorAll("option").map((o) => o.textContent), ["All", "North", "South"]);
  p.dom.run(`dash.setParams({pick1: "North"})`);
  await settled(p.dom, p.dom.posted.length);
  assert.equal(p.text("#figure1 .big"), "€450");
  assert.equal(p.dom.document.querySelectorAll("#table1 tbody tr").length, 3);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
});

test("a sheet into a dashboard follows the sheet: a number changed, a row added under the table", async () => {
  const sheet = sheetOf("Runs", [{ op: "cells.set", at: "A1", values: [["City", "Km"], ["Aldham", 4], ["Birk", 6], ["Corvo", 10]] }]);
  const r = T.turnInto(sheet, "data");
  app.sheets.ops(sheet, [{ op: "cells.set", at: "B2", values: [[14]] }, { op: "cells.set", at: "A5", values: [["Dunes", 20]] }]);
  const p = await open(r.id);
  assert.equal(p.text("#figure1 .big"), "50");
  assert.equal(p.dom.document.querySelectorAll("#table1 tbody tr").length, 4);
  assert.match(p.text("#figure1"), /Highest: Dunes, 40% of it/);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
});

test("a sheet of words: rows counted, how many of each, and no invented figures", async () => {
  const rows = ["Done", "Doing", "Done", "To do", "To do", "Done"].map((s, i) => [`Task ${"ABCDEF"[i]}`, s]);
  const r = T.turnInto(sheetOf("Party", [{ op: "cells.set", at: "A1", values: [["Task", "Status"], ...rows] }]), "data");
  const p = await open(r.id);
  assert.match(p.text("#lede"), /^6 rows in/);
  assert.equal(p.text("#chart1 h3"), "How many of each Status");
  assert.match(p.text("#chart1 .chart"), /Done.*3/);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
});

test("what can't come along is named: a hidden sheet, colour rules, a chart that isn't rows", async () => {
  const id = sheetOf("Odd", [
    { op: "cells.set", at: "A1", values: [["Name", "Q1", "Q2"], ["A", 1, 2], ["B", 3, 4], ["C", 5, 6]] },
    { op: "cf.add", range: "B2:C4", rule: { kind: "scale" } },
    { op: "chart.add", type: "bar", range: "A1:C4", byRows: true, title: "By quarter", at: "F2" },
    { op: "sheet.add", name: "Secret" }, { op: "cells.set", sheet: "Secret", at: "A1", values: [["x"]] }, { op: "sheet.hide", sheet: "Secret", hidden: true },
  ]);
  const r = T.turnInto(id, "data");
  assert.match(r.left.join("\n"), /the hidden sheet “Secret”[\s\S]*the colour rules on “Sheet1”[\s\S]*in the chart “By quarter”/);
  const p = await open(r.id);
  assert.match(p.text("#left"), /Not on this dashboard/);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
  assert.equal(Object.values(p.d.datasets).filter((x) => x.source.kind === "file").length, 1);
});

test("words from the sheet can't become code on the page", async () => {
  const bad = "</script><script>window.hit=1</script>";
  const r = T.turnInto(sheetOf(bad, [{ op: "cells.set", at: "A1", values: [[bad, `"on"load=`], [`<img src=x onerror=hit>`, 1], ["b", 2], ["c", 3]] }]), "data");
  const html = app.dash.read(r.id).files["index.html"];
  assert.equal(html.match(/<script/g).length, 2);
  assert.doesNotMatch(html, /<img/);
  const p = await open(r.id);
  assert.equal(p.dom.win.hit, undefined);
  assert.equal(p.report().check.state, "passed", JSON.stringify(p.report().check.page));
});

test("an empty sheet makes nothing", () => {
  assert.throws(() => T.turnInto(app.store.create({ type: "sheet" }).id, "data"), (e) => e.status === 400 && /empty/.test(e.message));
});
