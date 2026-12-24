// A sheet's chart in a doc: picked from the sheets, its numbers as the sheet shows them, with where they came from; when
// the sheet changes, the doc says so and Update takes the new numbers in, one Undo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

const real = globalThis.fetch;
const { openPage, $ } = await import("./doc-page.mjs");
const { tick, fire } = await import("./doc-dom.mjs");
const { sheetCharts, sheetChartNow } = await import("../viewer/doc-sheet-chart.js");
const { readChart, writeChart, chartNumbers } = await import("../viewer/doc-art.js");
const chartNumbersOf = (rows) => chartNumbers({ type: "bar", rows }).ys.map((s) => s.values);

let S, rid, sid;
const call = async (method, p, body) => {
  const r = await real(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const fromServer = (u, o) => real(S.url + u, o);
const ops = (...list) => call("POST", `/api/artifacts/${rid}/sheet/ops`, { ops: list });

before(async () => {
  S = await startServer({ watch: false, browser: null });
  rid = (await call("POST", "/api/artifacts", { type: "sheet", title: "Bakery sales" })).id;
  await ops({ op: "cells.set", at: "A1", values: [["Month", "Bread", "Cake"], ["Jan", 10, 4], ["Feb", 20, 6]] },
    { op: "chart.add", type: "line", range: "A1:B3", title: "Bread by month", id: "c1" },
    { op: "chart.add", type: "bar", range: "A1:A3,C1:C3", title: "Cake", id: "c2" });
  sid = (await call("GET", `/api/artifacts/${rid}/sheet/values?range=A1`)).sheet.id;
});
after(async () => { globalThis.fetch = real; await S.stop(); });

test("the sheets' charts are listed, and read as the sheet shows them, a range in parts side by side", async () => {
  const list = await sheetCharts({ fetchFn: fromServer });
  assert.deepEqual(list.map((c) => [c.name, c.cid, c.title, c.type]), [["Bakery sales", "c1", "Bread by month", "line"], ["Bakery sales", "c2", "Cake", "bar"]]);
  assert.deepEqual((await sheetChartNow(`${rid}/${sid}/c1`, { fetchFn: fromServer })).rows, [["Month", "Bread"], ["Jan", "10"], ["Feb", "20"]]);
  assert.deepEqual((await sheetChartNow(`${rid}/${sid}/c2`, { fetchFn: fromServer })).rows, [["Month", "Cake"], ["Jan", "4"], ["Feb", "6"]]);
  await assert.rejects(sheetChartNow(`${rid}/${sid}/gone`, { fetchFn: fromServer }), /no longer in the sheet/);
  // where it came from stays in the block, through the file
  const text = writeChart({ type: "line", title: "Bread", from: `${rid}/${sid}/c1`, rows: [["Month", "Bread"], ["Jan", "10"]] });
  assert.equal(readChart(text).from, `${rid}/${sid}/c1`);
  assert.deepEqual(readChart(text).more, []);
});

test("the doc says when the sheet has changed since, and Update takes the new numbers in, one Undo", async () => {
  const from = `${rid}/${sid}/c1`;
  const md = `# Report\n\n\`\`\`chart\n${writeChart({ type: "line", title: "Bread by month", id: "k1", from, rows: [["Month", "Bread"], ["Jan", "10"], ["Feb", "20"]] })}\n\`\`\`\n\nThe end.\n`;
  const page = await openPage({ md: { t1: md } });
  const pretend = globalThis.fetch;
  globalThis.fetch = (u, o) => (/\/sheet\/values|\/api\/artifacts$/.test(String(u)) ? fromServer(u, o) : pretend(u, o));
  const chart = () => page.E.blocks.find((b) => b.type === "chart");
  const notice = () => document.querySelector(".art-sheet");
  await page.refresh(); await tick(150);
  assert.equal(notice(), null, "the same numbers: nothing to say");

  await ops({ op: "cells.set", at: "B3", values: [[25]] });
  await page.refresh();
  for (let i = 0; i < 40 && !notice(); i++) await tick(10);
  assert.match(notice()?.textContent || "", /The sheet has changed since\.\s*Update/);
  fire(notice().querySelector("button"), "click");
  for (let i = 0; i < 40 && readChart(chart().text).rows[2][1] !== "25"; i++) await tick(10);
  assert.deepEqual(readChart(chart().text).rows, [["Month", "Bread"], ["Jan", "10"], ["Feb", "25"]]);
  assert.equal(readChart(chart().text).from, from);
  assert.equal(notice(), null);
  page.E.undo();
  assert.deepEqual(readChart(chart().text).rows[2], ["Feb", "20"]);
  globalThis.fetch = pretend;
});

test("a doc's chart from a sheet takes the values its cells hold, not their look (shown rounded, in brackets), a date as it is shown", async () => {
  const r = (await call("POST", "/api/artifacts", { type: "sheet", title: "Made-up hours" })).id;
  await call("POST", `/api/artifacts/${r}/sheet/ops`, { ops: [
    { op: "cells.set", at: "A1", values: [["Day", "Hours", "Net"], ["2026-01-05", 1.4, -300], ["2026-01-06", 2.6, 50]] },
    { op: "cells.format", range: "B2:B3", fmt: "0" }, { op: "cells.format", range: "C2:C3", fmt: "#,##0;(#,##0)" },
    { op: "chart.add", type: "bar", range: "A1:C3", title: "Hours", id: "h1" }] });
  const s = (await call("GET", `/api/artifacts/${r}/sheet/values?range=A1`)).sheet.id;
  const now = await sheetChartNow(`${r}/${s}/h1`, { fetchFn: fromServer });
  assert.deepEqual(now.rows.map((x) => x.slice(1)), [["Hours", "Net"], ["1.4", "(300)"], ["2.6", "50"]]);
  assert.deepEqual(chartNumbersOf(now.rows), [[1.4, 2.6], [-300, 50]]);
  assert.doesNotMatch(now.rows[1][0], /^\d{5}$/, "a date stays a date");
});
