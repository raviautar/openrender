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
  return { check: report()?.check, lede: all("#lede").map(said)[0] || "", tiles: all(".tiles section").map(said), notes: all(".note").map(said), text: all(".note").map(said).join(" ") };
}
const num = (t) => Number(String(t).replace(/[^\d.\-]/g, ""));

// what the page says each measure comes to: {name: number | null (no figure)}, and whether it says it isn't sure
export function figuresOf(p, measures) {
  const out = {};
  for (const m of measures) {
    const tile = p.tiles.find((t) => t.startsWith(`${m}, total `));
    const lede = new RegExp(`(?:^|\\. )${m} comes to ([^ ,]+(?:,\\d{3})*(?:\\.\\d+)?)`).exec(p.lede);
    const got = tile ? /total (\S+)/.exec(tile)[1] : lede ? lede[1] : null;
    out[m] = got == null || !/\d/.test(got) ? null : num(got);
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

test("a row that is the sum of the two above it, named like the rest, in the middle: not sure, so no figure, and said; a month among months is a month", async () => {
  const p = await read({ title: "Hours", rows: [["Item", "Hours"], ["Paper", 100], ["Pens", 120], ["Toner", 250], ["Desks", 370], ["Chairs", 300]] });
  const { figures, unsure } = figuresOf(p, ["Hours"]);
  assert.equal(figures.Hours, null);
  assert.ok(unsure);
  assert.deepEqual(p.notes, ["Not sure whether “Desks” is a total or a row, so no total is shown. 5 rows counted."]);
  // by hand: 100 + 120 + 250 + 370 + 300 = 1,140
  assert.deepEqual(figuresOf(await read({ title: "Hours", rows: [["Month", "Hours"], ["Jan", 100], ["Feb", 120], ["Mar", 250], ["Apr", 370], ["May", 300]] }), ["Hours"]).figures, { Hours: 1140 });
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
