// A chart on a slide as an agent asks for it over MCP: an empty <svg data-oa-chart> with its numbers, or with where they
// are in a sheet, is drawn (viewer/chart-from.js), so PowerPoint out has a real chart. A chart from a sheet keeps where
// it came from: when the sheet's numbers change, get_deck says which chart no longer matches and what differs, and the
// same empty tag draws it again. And list_comments gives a slide comment's words, not only its point.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { HOW } from "../mcp/how.mjs";
import { chartTags, drawCharts, staleCharts, redraw, changesOf } from "../viewer/chart-from.js";
import { slideParts } from "../viewer/slide-layouts.js";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const post = async (p, body, q = "") => (await fetch(`${S.url}${p}${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) })).json();
const slideText = async (id, file) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/${file}`)).text();
const CSV = "Month,Racks,Waiting list\nJan,41,58\nFeb,47,64\nMar,66,79\n";

async function sheet() {
  const s = await post("/api/artifacts", { type: "sheet", title: "Made-up shed numbers" });
  await fetch(`${S.url}/api/artifacts/${s.id}/sheet/import?format=csv&file=n.csv`, { method: "POST", body: CSV });
  return s.id;
}

// The deck's how says the chart tag and points to the slides skill for numbers that follow a sheet.
const SKILL = fs.readFileSync(new URL("../skills/slides/SKILL.md", import.meta.url), "utf8");
test("the deck's how tells an agent how to make a chart, and the slides skill how from a sheet", () => {
  assert.match(HOW.slides, /data-oa-chart/);
  assert.match(HOW.slides, /a real chart in PowerPoint/);
  assert.match(HOW.slides, /Numbers from a sheet: the slides skill/);
  assert.match(SKILL, /"from": \{"sheet"/);
});

test("an empty chart tag an agent writes is drawn with its numbers, and the slide reads as a chart", async () => {
  const { id } = await ok("create_artifact", { type: "slides", title: "Talk" });
  const r = await ok("add_slide", { id, html: `<h2 class="t-h2">Waiting</h2><svg width="1400" height="600" data-oa-chart='{"type":"bar","title":"Waiting list","labels":["Jan","Feb"],"series":[{"name":"People","values":[58,64]}]}'></svg>` });
  const d = await ok("get_deck", { id });
  const s = d.slides.find((x) => x.id === r.added);
  const text = await slideText(id, s.file);
  const [tag] = chartTags(text);
  assert.ok(tag && !tag.empty, "the chart is drawn");
  assert.match(text, /<rect /);
  assert.deepEqual(tag.spec.series[0].values, [58, 64]);
  assert.ok(slideParts(text).some((p) => p.chart?.type === "bar"), "the slide's parts have the chart, as PowerPoint out reads it");
  assert.ok(s.words.some((w) => /bar chart "Waiting list": People Jan 58, Feb 64/.test(w)), s.words.join(" | "));
  // Nothing to draw: refused, nothing written.
  await assert.rejects(T.call("add_slide", { id, html: `<svg data-oa-chart='{"type":"bar"}'></svg>` }), /Nothing was written: a chart needs labels and series/);
});

test("a chart from a sheet: drawn from its range; when the sheet changes get_deck says so, and the empty tag draws it again", async () => {
  const sid = await sheet();
  const { id } = await ok("create_artifact", { type: "slides", title: "Talk" });
  const tag = (extra = "") => `<svg width="1400" height="600"${extra} data-oa-chart='{"type":"line","title":"Waiting list","from":{"sheet":"${sid}","range":"A1:A4, C1:C4"}}'></svg>`;
  const r = await ok("add_slide", { id, html: `<h2 class="t-h2">Waiting</h2>${tag()}` });
  let d = await ok("get_deck", { id });
  const s = d.slides.find((x) => x.id === r.added);
  let [t] = chartTags(await slideText(id, s.file));
  assert.deepEqual([t.spec.labels, t.spec.series.map((x) => [x.name, x.values])], [["Jan", "Feb", "Mar"], [["Waiting list", [58, 64, 79]]]]);
  assert.equal(t.spec.from.sheet, sid);
  assert.equal(s.charts_behind_their_sheet, undefined);
  // The sheet's March changes: get_deck names the chart and what differs.
  await post(`/api/artifacts/${sid}/sheet/ops`, { ops: [{ op: "cells.put", sheet: "s1", cells: { C4: { v: 91 } } }] });
  d = await ok("get_deck", { id });
  assert.deepEqual(d.slides.find((x) => x.id === r.added).charts_behind_their_sheet, [`"Waiting list" (sheet ${sid} A1:A4,C1:C4): Mar, Waiting list: 79 → 91`]);
  // write_slide with the empty tag again draws it with the sheet as it is.
  await ok("get_deck", { id, html: true, slide: r.added });
  await ok("write_slide", { id, slide: r.added, html: `<h2 class="t-h2">Waiting</h2>${tag()}` });
  [t] = chartTags(await slideText(id, s.file));
  assert.deepEqual(t.spec.series[0].values, [58, 64, 91]);
  assert.equal((await ok("get_deck", { id })).slides.find((x) => x.id === r.added).charts_behind_their_sheet, undefined);
  // edit_file putting an empty tag in draws it too.
  await post(`/api/artifacts/${sid}/sheet/ops`, { ops: [{ op: "cells.put", sheet: "s1", cells: { C2: { v: 60 } } }] });
  const now = await slideText(id, s.file), tg = chartTags(now)[0];
  await ok("edit_file", { id, path: `project/${s.file}`, edits: [{ find: now.slice(tg.at, tg.end), replace: tag() }] });
  assert.deepEqual(chartTags(await slideText(id, s.file))[0].spec.series[0].values, [60, 64, 91]);
  // A sheet that isn't there: refused, said.
  await assert.rejects(T.call("add_slide", { id, html: `<svg data-oa-chart='{"type":"bar","from":{"sheet":"nosuchsheet1","range":"A1:B3"}}'></svg>` }), /Nothing was written: the chart from nosuchsheet1/);
});

test("the page's side: what differs is said, and a redraw keeps the size and the sheet", async () => {
  const rows = { "A1:B3": [["Month", "Racks"], ["Jan", "41"], ["Feb", "47"]] };
  const get = async (sheet, tab, range) => rows[range];
  const { html } = await drawCharts(`<div><svg width="900" height="400" class="mine" data-oa-chart='{"type":"bar","from":{"sheet":"S","range":"A1:B3"}}'></svg></div>`, { get });
  rows["A1:B3"] = [["Month", "Racks"], ["Jan", "41"], ["Feb", "52"]];
  const [c] = await staleCharts(html, get);
  assert.deepEqual(c.changes, ["Feb, Racks: 47 → 52"]);
  const again = redraw(html, c.index, c.now, {});
  const [t] = chartTags(again);
  assert.deepEqual(t.spec.series[0].values, [41, 52]);
  assert.match(again, /width="900" height="400" class="mine"/);
  assert.equal((await staleCharts(again, get)).length, 0);
  assert.deepEqual(changesOf(t.spec, null), ["its numbers can't be read from the sheet now"]);
});

test("list_comments gives the words a slide comment was put on", async () => {
  const { id } = await ok("create_artifact", { type: "slides", title: "Talk" });
  const r = await ok("add_slide", { id, layout: "bullets", text: { title: "Cost", points: ["Cost per space"] } });
  const d = await ok("get_deck", { id });
  const file = d.slides.find((x) => x.id === r.added).file;
  await post(`/api/artifacts/${id}/comments`, { text: "drop this row", anchor: { board: file, x: 500, y: 620, words: "Cost per space" } });
  const [t] = await ok("list_comments", { id });
  assert.equal(t.anchor.words, "Cost per space");
});

// ---------- a number from a sheet

import { fillFigures, staleFigures, setFigure, numberIn } from "../viewer/sheet-figures.js";

test("the slides skill tells an agent how to tie a number to a cell or a sum", () => {
  assert.match(SKILL, /data-oa-from='\{"sheet": "<its id>", "cell": "E11"\}'/);
  assert.match(SKILL, /"sum": "B2:B11"/);
});

test("a number from a sheet's cell, and a sum in a sentence: filled when written; get_deck says when the sheet differs; written empty again it takes the new one", async () => {
  const sid = await sheet();
  const { id } = await ok("create_artifact", { type: "slides", title: "Talk" });
  const big = `<p class="t-display" data-oa-from='{"sheet": "${sid}", "cell": "C4"}'></p>`;
  const sentence = `<p class="t-body">Racks counted: <span data-oa-from='{"sheet": "${sid}", "sum": "B2:B4"}'></span> in three months.</p>`;
  const r = await ok("add_slide", { id, html: big + sentence });
  const s = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added);
  const text = await slideText(id, s.file);
  assert.match(text, />79<\/p>/);
  assert.match(text, /Racks counted: <span data-oa-from='[^']*'>154<\/span> in three months\./);
  assert.ok(s.words.includes("79"), s.words.join(" | "));
  assert.equal(s.numbers_behind_their_sheet, undefined);
  await post(`/api/artifacts/${sid}/sheet/ops`, { ops: [{ op: "cells.put", sheet: "s1", cells: { C4: { v: 91 }, B2: { v: 50 } } }] });
  const behind = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added).numbers_behind_their_sheet;
  assert.deepEqual(behind, [`79 (C4) is 91 in the sheet now (sheet ${sid})`, `154 (the sum of B2:B4) is 163 in the sheet now (sheet ${sid})`]);
  await ok("get_deck", { id, html: true, slide: r.added });
  await ok("write_slide", { id, slide: r.added, html: big + sentence });
  const again = await slideText(id, s.file);
  assert.match(again, />91<\/p>/);
  assert.match(again, />163<\/span>/);
  assert.equal((await ok("get_deck", { id })).slides.find((x) => x.id === r.added).numbers_behind_their_sheet, undefined);
  // A cell that is empty, or a from that names nothing: refused, said.
  await assert.rejects(T.call("add_slide", { id, html: `<p data-oa-from='{"sheet": "${sid}", "cell": "Z99"}'></p>` }), /Nothing was written: the number from .* Z99: Z99 is empty/);
  await assert.rejects(T.call("add_slide", { id, html: `<p data-oa-from='{"sheet": "${sid}"}'></p>` }), /Nothing was written: data-oa-from takes/);
});

test("the page's side of a number: a person's own words stay until taken; a sum keeps the look of its cells", async () => {
  const rows = { E11: [["€183"]], "B2:B3": [["1,200.5"], ["300"]] };
  const get = async (s, t, r) => rows[r];
  const { html } = await fillFigures(`<h1 data-oa-from='{"sheet":"S","cell":"E11"}'></h1><b data-oa-from='{"sheet":"S","sum":"B2:B3"}'></b>`, { get });
  assert.match(html, />€183<\/h1>/);
  assert.match(html, />1,500.5<\/b>/);
  rows.E11 = [["€190"]];
  const st = await staleFigures(html, get);
  assert.deepEqual(st.map((f) => [f.text, f.now]), [["€183", "€190"]]);
  assert.match(setFigure(html, st[0].index, st[0].now), /<h1 data-oa-from='[^']*'>€190<\/h1>/);
  assert.deepEqual(numberIn("-12.5%"), { n: -12.5, pre: "", post: "%", comma: false, dp: 1, neg: true });
  assert.equal(numberIn("(300)").n, -300);
  assert.equal(numberIn("-€300.00").n, -300);
  assert.equal(numberIn("n/a"), null);
});

test("a sum adds the values the cells hold, never their look: brackets and a minus before the money are below zero, a cell shown rounded counts in full", async () => {
  const s = await post("/api/artifacts", { type: "sheet", title: "Made-up ledger" });
  await post(`/api/artifacts/${s.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Line", "Amount", "Hours"], ["Sales", 1200, 1.4], ["Refunds", -300, 1.4], ["Fees", -50, 1.4]] }, { op: "cells.format", range: "B2:B4", fmt: "#,##0;(#,##0)" }, { op: "cells.format", range: "C2:C4", fmt: "0" }] });
  const v = await (await fetch(`${S.url}/api/artifacts/${s.id}/sheet/values?range=B2:C4&raw=1`)).json();
  assert.deepEqual(v.rows, [["1,200", "1"], ["(300)", "1"], ["(50)", "1"]]);
  assert.deepEqual(v.values, [[1200, 1.4], [-300, 1.4], [-50, 1.4]]);
  const { id } = await ok("create_artifact", { type: "slides", title: "Made-up books" });
  const r = await ok("add_slide", { id, html: `<p class="t-body">Net <span data-oa-from='{"sheet": "${s.id}", "sum": "B2:B4"}'></span>, <span data-oa-from='{"sheet": "${s.id}", "sum": "C2:C4"}'></span> hours.</p>` });
  const file = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added).file;
  assert.match(await slideText(id, file), /Net <span[^>]*>850<\/span>, <span[^>]*>4<\/span> hours\./);
  // A chart from the same cells: the numbers they hold.
  const c = await ok("add_slide", { id, html: `<svg data-oa-chart='{"type": "bar", "from": {"sheet": "${s.id}", "range": "A1:C4"}}'></svg>` });
  const spec = chartTags(await slideText(id, (await ok("get_deck", { id })).slides.find((x) => x.id === c.added).file))[0].spec;
  assert.deepEqual(spec.series.map((x) => x.values), [[1200, -300, -50], [1.4, 1.4, 1.4]]);
  assert.equal((await ok("get_deck", { id })).slides.find((x) => x.id === c.added).charts_behind_their_sheet, undefined);
});

test("a sum below zero is shown as the sheet shows its negative cells", async () => {
  const say = async (rows, values) => (await fillFigures(`<b data-oa-from='{"sheet":"S","sum":"B2:B4"}'></b>`, { get: async () => ({ rows, values }) })).html.replace(/<[^>]+>/g, "");
  assert.equal(await say([["100"], ["(300)"], ["(50)"]], [[100], [-300], [-50]]), "(250)");
  assert.equal(await say([["€100.00"], ["-€300.00"]], [[100], [-300]]), "-€200.00");
  assert.equal(await say([["100"], ["-300"]], [[100], [-300]]), "-200");
  assert.equal(await say([["12.5%"], ["10.0%"]], [[0.125], [0.1]]), "22.5%");
  assert.equal(await say([["(300)"], ["400"]], [[-300], [400]]), "100");
});

test("a sum of a sheet in Dutch, German or French is written as that sheet writes its numbers", async () => {
  const { formatValue } = await import("../viewer/sheet-format.js"), { valuesGot } = await import("../viewer/sheet-figures.js");
  const say = async (locale, fmt, held) => (await fillFigures(`<b data-oa-from='{"sheet":"S","sum":"B2:B9"}'></b>`, { get: async () => valuesGot({ locale, rows: held.map((v) => [formatValue(v, fmt, locale).text]), values: held.map((v) => [v]) }) })).html.replace(/<[^>]+>/g, "");
  for (const [locale, fmt, held, want] of [
    ["nl-NL", "€ #,##0.00", [12.5, 13.25], "€ 25,75"], ["nl-NL", "€ #,##0.00", [1234.5, 12.5], "€ 1.247,00"], ["nl-NL", "#,##0", [1234, 2500], "3.734"], ["nl-NL", null, [12.5, 13.25], "25,75"],
    ["nl-NL", "0.0%", [0.125, 0.25], "37,5%"], ["nl-NL", "€ #,##0.00;(€ #,##0.00)", [100, -1300.5], "(€ 1.200,50)"], ["de-DE", "#,##0.00 €", [1234.5, 99.95], "1.334,45 €"], ["fr-FR", "#,##0.00 €", [1234.5, 99.95], "1 334,45 €"],
    ["en-US", "€#,##0.00", [1234.5, 12.5], "€1,247.00"], ["en-GB", "£#,##0", [1250, 400], "£1,650"],
  ]) assert.equal(await say(locale, fmt, held), want, `${locale} ${fmt}`);
  // through the sheet itself: the language comes along
  const s = await post("/api/artifacts", { type: "sheet", title: "Made-up kosten" });
  await post(`/api/artifacts/${s.id}/sheet/ops`, { ops: [{ op: "book.update", locale: "nl-NL" }, { op: "cells.set", at: "A1", values: [["Post", "Bedrag"], ["Verf", "€ 12,50"], ["Lijm", "€ 13,25"], ["Hout", "=NA()"]] }] });
  const { id } = await ok("create_artifact", { type: "slides", title: "Made-up praatje" });
  const slide = (range) => `<p class="t-body">Samen <span data-oa-from='{"sheet": "${s.id}", "sum": "${range}"}'></span>.</p>`;
  const r = await ok("add_slide", { id, html: slide("B2:B3") });
  const file = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added).file;
  assert.match(await slideText(id, file), /Samen <span[^>]*>€ 25,75<\/span>\./);
  // a cell with an error in it: no sum, said when it is written, and when it comes later
  await assert.rejects(T.call("add_slide", { id, html: slide("B2:B4") }), /Nothing was written: .*a cell of B2:B4 shows #N\/A, so there is no sum/);
  await post(`/api/artifacts/${s.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [["=NA()"]] }] });
  const [said] = (await ok("get_deck", { id })).slides.find((x) => x.id === r.added).numbers_behind_their_sheet;
  assert.match(said, /^€ 25,75 \(the sum of B2:B3\): a cell of B2:B3 shows #N\/A, so there is no sum in the sheet now; the slide keeps € 25,75 \(sheet /);
});

test("a target the agent marks as a line stays one, and the legend stands where it said", async () => {
  const tag = (c) => `<svg data-oa-chart="${JSON.stringify(c).replace(/"/g, "&quot;")}" width="1200" height="600"></svg>`;
  const r = await drawCharts(tag({ type: "column", legend: "right", labels: ["Q1", "Q2"], series: [{ name: "Sold", values: [3, 4] }, { name: "Target", values: [5, 5], line: true }] }), { get: async () => [] });
  assert.deepEqual(r.problems, []);
  const spec = chartTags(r.html)[0].spec;
  assert.equal(spec.legend, "right");
  assert.deepEqual(spec.series.map((s) => !!s.line), [false, true]);
  assert.match(r.html, /<polyline|<path[^>]*fill="none"/);
});
