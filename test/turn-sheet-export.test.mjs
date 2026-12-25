// A dashboard from an export as a shop system gives it: an empty row now and then, dates written three ways, amounts with €,
// with EUR and without, words for nothing here and there, postcodes of which some start with a 0. Every row counts, once.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import { tableFrom, goesOn } from "../viewer/sheet-table.js";
import { rangeText } from "../viewer/sheet-formula.js";

let srv, T, app;
const tick = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "), p2 = (n) => String(n).padStart(2, "0");
// 300 orders, two a day from 1 January 2026, an empty row after every 60th
const orders = Array.from({ length: 300 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, 1 + (i >> 1))), y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate(), amount = 10 + ((i * 7) % 90) + 0.5;
  return { m, amount, region: ["North", "South", "East"][i % 3], line: [`A${1000 + i}`, i % 3 === 0 ? `${y}-${p2(m + 1)}-${p2(day)}` : i % 3 === 1 ? `${p2(day)}-${p2(m + 1)}-${y}` : `${day} ${MONTHS[m]} ${y}`,
    ["North", "South", "East"][i % 3], i === 130 ? "n/a" : 1 + (i % 9), i % 10 === 1 ? `€ ${amount.toFixed(2)}` : i % 10 === 2 ? `EUR ${amount.toFixed(2)}` : amount.toFixed(2), i % 7 === 0 ? "17" : i % 4 ? "" : "call back", i % 8 === 3 ? "07773" : 80000 + i] };
});
const file = [["Order", "Date", "Region", "Qty", "Amount", "Note", "Postcode"], ...orders.flatMap((o, i) => ((i + 1) % 60 || i === 299 ? [o.line] : [o.line, []]))].map((r) => r.join(",")).join("\n");
const total = orders.reduce((s, o) => s + o.amount, 0), money = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = (n) => Math.round(n).toLocaleString("en-US");      // from a thousand on the page says it without cents

function made() {
  const id = app.store.create({ type: "sheet", title: "Orders" }).id;
  app.sheets.importFile(id, Buffer.from(file), { format: "csv", name: "orders.csv" });
  return id;
}

test("the whole export is one table, from any of its cells, and its codes stay as written", () => {
  const { model } = app.sheets.live(made()), sid = model.book.sheets[0].id, e = createEngine(model), S = model.sheets[sid];
  for (const r of [3, 100, 200, 303]) assert.equal(rangeText(tableFrom(e, sid, S, r, 1)), "A1:G305", `from row ${r + 1}`);
  assert.equal(S.cells.G2.v, "80000"); assert.equal(S.cells.G5.v, "07773");
});

test("a second table with its own names under an empty row stays a table of its own", () => {
  const id = app.store.create({ type: "sheet", title: "Two" }).id;
  app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [["Item", "Pieces", "Cost"], ...Array.from({ length: 40 }, (_, i) => [`Thing ${i}`, i + 1, i * 2.5]), [null, null, null], ["Staff", "Hours", "Wage"], ...Array.from({ length: 30 }, (_, i) => [`Person ${i}`, i + 20, i * 3])] }]);
  const { model } = app.sheets.live(id), sid = model.book.sheets[0].id, e = createEngine(model);
  assert.equal(goesOn(e, sid, { r1: 0, c1: 0, r2: 40, c2: 2 }, 41), -1);
  assert.equal(rangeText(tableFrom(e, sid, model.sheets[sid], 5, 1)), "A1:C41");
});

test("its dashboard counts every row once, by month, in money, and takes no postcode for an amount", async () => {
  const d = T.turnInto(made(), "data"), read = app.dash.read(d.id), html = read.files["index.html"];
  assert.equal(Object.keys(read.datasets).length, 1, "one table, one source");
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(read.datasets).map((k) => [k, { title: k }])), defaults: read.params, params: {}, user: "you" } });
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? read.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(read.datasets)) results[k] = await app.dash.run(d.id, k);
  dom.win.send({ t: "data", results });
  const said = (s) => (dom.document.querySelector(s)?.textContent || "").replace(/\s+/g, " ").trim();
  for (const end = Date.now() + 20000; (!said("#lede") || /—/.test(said("#lede"))) && Date.now() < end;) await tick();
  await tick(60);
  const by = [0, 0, 0, 0, 0]; for (const o of orders) by[o.m] += o.amount;
  const top = by.indexOf(Math.max(...by));
  assert.match(said("#lede"), new RegExp(`Amount comes to ${whole(total)} in all\\. The highest is ${MONTHS[top]} 2026, with ${whole(by[top])}\\.`));
  assert.match(said("#counted"), /^300 rows counted\./);
  assert.ok(!/07773/.test(said("#counted")), said("#counted"));
  // every day once in the rows, written one way
  const rows = Object.values(results)[0].rows || Object.values(results)[0].data;
  assert.equal(new Set(rows.map((r) => r.Date)).size, 150);
});
