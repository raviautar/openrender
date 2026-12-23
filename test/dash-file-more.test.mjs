// A dashboard filled each morning from an export: the next day's file goes into the same dataset (source.more), a row sent
// again corrected takes the earlier one's place (source.key), and the page knows when its rows came in (came).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const api = async (m, p, b, raw = null) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": raw ? "text/csv" : "application/json" }, body: raw ?? (b && JSON.stringify(b)) }); return { status: r.status, ...(await r.json()) }; };

test("three exports in one dataset: the days added, the corrected row where the first one stood, said, and when they came in", async () => {
  const d = await api("POST", "/api/artifacts", { type: "data", title: "Hosting" });
  const up = (name, text) => api("POST", `/api/artifacts/${d.id}/dash/upload?name=${name}`, null, text);
  const a = await up("costs.csv", "date,project,total_usd\n2026-12-21,web,25.10\n2026-12-21,api,42.07\n2026-12-22,web,23.72\n2026-12-22,api,146.91\n");
  const b = await up("costs.csv", "date,project,total_usd\n2026-12-23,web,25.01\n2026-12-23,api,38.25\n");
  const c = await up("costs.csv", "date,project,total_usd\n2026-12-21,api,29.67\n2026-12-24,web,24.40\n2026-12-24,shop,10.96\n");
  const w = await api("POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "set", path: "datasets/costs", data: { title: "Costs", source: { kind: "file", url: a.url, name: "costs.csv", format: "csv", more: [{ url: b.url, name: "costs.csv" }, { url: c.url, name: "costs.csv" }], key: ["date", "project"] } } }] });
  assert.equal(w.status, 200, JSON.stringify(w));
  const r = await api("GET", `/api/artifacts/${d.id}/dash/source/costs`);
  assert.equal(r.status, "ok", r.message);
  assert.deepEqual(r.rows.map((x) => `${x.date} ${x.project} ${x.total_usd}`), ["2026-12-21 web 25.10", "2026-12-21 api 29.67", "2026-12-22 web 23.72", "2026-12-22 api 146.91", "2026-12-23 web 25.01", "2026-12-23 api 38.25", "2026-12-24 web 24.40", "2026-12-24 shop 10.96"]);
  // by hand: 25.10 + 29.67 + 23.72 + 146.91 + 25.01 + 38.25 + 24.40 + 10.96 = 324.02
  assert.equal(Math.round(r.rows.reduce((s, x) => s + Number(x.total_usd), 0) * 100) / 100, 324.02);
  assert.equal(r.message, "1 row of a later file took the place of earlier ones: 2026-12-21, api");
  assert.match(String(r.came), /^\d{4}-\d\d-\d\dT/);
  // without key every row stays, and a file in more that isn't there is said
  await api("POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "update", path: "datasets/costs", data: { source: { key: null } } }] });
  assert.equal((await api("GET", `/api/artifacts/${d.id}/dash/source/costs`)).rows.length, 9);
  const bad = await api("POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "update", path: "datasets/costs", data: { source: { more: "costs2.csv" } } }] });
  assert.equal(bad.status, 400);
  assert.match(bad.error || bad.message || "", /source\.more is for a file source/);
});
