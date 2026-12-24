// Chart kinds in Excel's and Google Sheets' names (0r27s1): a person sees Column (standing) and Bar (lying across); an
// agent's "column" and "bar" both give a standing one and "bar across" one lying across, in a sheet, a doc and a slide,
// and the tool says which it became. What is kept stays as it was ("bar" stands, "column" lies across), so no chart made
// before turns, and a doc an agent reads and writes back keeps its charts as they were. Made-up numbers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { keptKind, agentKind, docChartsShown, docChartsTaken, chartLinesTaken } from "../viewer/chart-kinds.js";
import { CHART_LABELS } from "../viewer/chart-draw.js";
import { SLIDE_CHART_KINDS } from "../viewer/slide-chart.js";

let S, T;
const tools = () => makeTools({ link: (p) => p, agent: () => "Tester", client: { async call(method, p, body, { raw = false, type } = {}) {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
} } });
before(async () => { S = await startServer({ watch: false, browser: null }); T = tools(); });
after(async () => { await S.stop(); setTimeout(() => process.exit(), 50); });
const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const http = async (method, p, body) => (await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();

test("a person sees Excel's names: Column stands up, Bar lies across", () => {
  assert.deepEqual([CHART_LABELS.bar, CHART_LABELS.column, CHART_LABELS.stacked, CHART_LABELS.combo], ["Column", "Bar", "Stacked column", "Columns and a line"]);
  assert.deepEqual(SLIDE_CHART_KINDS.slice(0, 3), [["bar", "Column"], ["column", "Bar"], ["stacked", "Stacked column"]]);
});

test("an agent's words to what is kept, and back", () => {
  assert.deepEqual(["column", "Bar", "columns", "bar across", "Bars across", "horizontal", "stacked column", "line", "pie"].map(keptKind), ["bar", "bar", "bar", "column", "column", "column", "stacked", "line", "pie"]);
  assert.deepEqual(["bar", "column", "line"].map(agentKind), ["bar", "bar across", "line"]);
  const md = "# Costs\n\n```chart\ntype: column\ntitle: By room\n\n,Cost\nOak,45\n```\n\n```chart\ntype: bar\n\n,Cost\nOak,45\n```\n\nType: column of words stays.\n";
  const shown = docChartsShown(md);
  assert.match(shown, /```chart\ntype: bar across\ntitle: By room/);
  assert.match(shown, /```chart\ntype: bar\n/);
  assert.equal(docChartsTaken(shown), md, "read and written back as it was");
  assert.equal(docChartsTaken("```chart\ntype: column\n\n,a\nx,1\n```"), "```chart\ntype: bar\n\n,a\nx,1\n```", "a new one: column stands up");
  assert.equal(chartLinesTaken("type: bar across\ntitle: By room"), "type: column\ntitle: By room");
});

test("a sheet: chart.add column and bar stand up, bar across lies across; the answer says which; get_sheet names them so", async () => {
  const { id } = await ok("create_artifact", { type: "sheet", title: "Kinds" });
  await ok("edit_sheet", { id, ops: [{ op: "cells.set", at: "A1", values: [["Room", "Cost"], ["Oak", 45], ["Pine", 30]] }] });
  const r = await ok("edit_sheet", { id, ops: [
    { op: "chart.add", type: "column", range: "A1:B3", id: "c1" }, { op: "chart.add", type: "bar", range: "A1:B3", id: "c2" }, { op: "chart.add", type: "bar across", range: "A1:B3", id: "c3" },
  ] });
  const kept = (await http("GET", `/api/artifacts/${id}/sheet`)).sheets.s1.charts.map((c) => [c.id, c.type]);
  assert.deepEqual(kept, [["c1", "bar"], ["c2", "bar"], ["c3", "column"]]);
  assert.match(r.made[0], /c1 .*standing columns \(Excel's Column chart\)/);
  assert.match(r.made[2], /c3 .*bars lying across \(Excel's Bar chart\)/);
  const g = await T.call("get_sheet", { id });
  assert.match(g, /c1 bar of/);
  assert.match(g, /c3 bar across of/);
  // a chart made before, lying across, and changed by an agent without naming its kind: it stays across
  await ok("edit_sheet", { id, ops: [{ op: "chart.update", chart: "c3", title: "By room" }] });
  assert.equal((await http("GET", `/api/artifacts/${id}/sheet`)).sheets.s1.charts.find((c) => c.id === "c3").type, "column");
});

test("a doc: a chart lying across reads as bar across, and written back it doesn't turn; a new column chart stands up", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Kinds" });
  const old = "# Costs\n\n```chart\ntype: column\ntitle: By room\nid: k1a2b3\n\n,Cost\nOak,45\nPine,30\n```\n";
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: old });
  const read = await T.call("get_doc", { id });
  assert.match(read, /type: bar across/);
  const body = read.slice(read.indexOf("---\n") + 4);
  const b = /base: (\S+)/.exec(read)[1];
  await ok("write_doc", { id, markdown: `${body}\n\`\`\`chart\ntype: column\ntitle: New\n\n,Cost\nOak,45\n\`\`\`\n`, base: b });
  const kept = (await http("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
  assert.match(kept, /```chart\ntype: column\ntitle: By room/, "the old one still lies across");
  assert.match(kept, /```chart\ntype: bar\ntitle: New/, "the new one stands up");
  // an edit that names the old one as read
  await ok("edit_doc", { id, edits: [{ find: "type: bar across\ntitle: By room", replace: "type: bar across\ntitle: Rooms" }] });
  assert.match((await http("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown, /```chart\ntype: column\ntitle: Rooms/);
});

test("a slide: a new chart of kind column stands up, bar across lies across, and add_slide says which", async () => {
  const { id } = await ok("create_artifact", { type: "slides", title: "Kinds" });
  const spec = (type) => JSON.stringify({ type, labels: ["Oak", "Pine"], series: [{ name: "Cost", values: [45, 30] }] }).replace(/"/g, "&quot;");
  const r = await ok("add_slide", { id, html: `<h1>Costs</h1><svg data-oa-chart="${spec("column")}"></svg><svg data-oa-chart="${spec("bar across")}"></svg>` });
  assert.deepEqual(r.charts_drawn_as, ["standing columns (Excel's Column chart)", "bars lying across (Excel's Bar chart)"]);
  const [sl] = JSON.parse(await T.call("get_deck", { id, html: true, slide: r.added })).slides;
  assert.deepEqual(sl.words.slice(1).map((w) => w.replace(/ chart:.*/, "")), ["[bar", "[bar across"]);
  const types = [...sl.html.matchAll(/data-oa-chart=("|')(.*?)\1/g)].map((m) => JSON.parse(m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&")).type);
  assert.deepEqual(types, ["bar", "column"], "kept as before: bar stands, column lies across");
});
