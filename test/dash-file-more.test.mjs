// A dashboard filled each morning from an export: the next day's file goes into the same dataset (source.more), a row sent
// again corrected takes the earlier one's place (source.key), and the page knows when its rows came in (came).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { runSource, MAX_ROWS, MORE_BYTES } from "../lib/dash-sources.mjs";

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

// Bounds: no file source holds the server for long, whatever its later files are, and what's left out is said.
const csvOf = (n, day = (i) => `2026-01-${String((i % 28) + 1).padStart(2, "0")}`) => "date,project,hours\n" + Array.from({ length: n }, (_, i) => `${day(i)},p${i},${i % 9}`).join("\n") + "\n";

test("the same 50,000-row file named again and again in more: read once, quick, and said", async () => {
  const d = await api("POST", "/api/artifacts", { type: "data", title: "Hours" });
  const big = await api("POST", `/api/artifacts/${d.id}/dash/upload?name=hours.csv`, null, csvOf(50000));
  const more = Array.from({ length: 40 }, (_, i) => ({ url: big.url, name: `hours-${i + 1}.csv` }));
  assert.equal((await api("POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "set", path: "datasets/h", data: { title: "Hours", source: { kind: "file", url: big.url, name: "hours.csv", format: "csv", more } } }] })).status, 200);
  const t = Date.now(), r = await api("GET", `/api/artifacts/${d.id}/dash/source/h`);
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
  assert.equal(r.rows.length, 50000);
  assert.equal(r.truncated, false);
  assert.equal(r.message, "40 later files name a file already read, so their rows came once: hours-1.csv, hours-2.csv, hours-3.csv and 37 more");
  // a source tried unsaved (Test) has no check on its list: past 1,000 later files none is read, and that is said
  const small = await api("POST", `/api/artifacts/${d.id}/dash/upload?name=week.csv`, null, csvOf(10));
  const p = await api("POST", `/api/artifacts/${d.id}/dash/source/h`, { source: { kind: "file", url: small.url, name: "week.csv", format: "csv", more: Array.from({ length: 1200 }, (_, i) => ({ url: small.url, name: `week-${i + 1}.csv` })) } });
  assert.equal(p.rows.length, 10);
  assert.equal(p.message, "1,000 later files name a file already read, so their rows came once: week-1.csv, week-2.csv, week-3.csv and 997 more; 200 later files weren't read, as a source reads 1,000 later files at most: week-1001.csv, week-1002.csv, week-1003.csv and 197 more; 10 rows came and there are more, so a total of them is too low");
});

test("later files past 50,000 rows aren't read, and the page is told which", async () => {
  const blob = csvOf(30000);
  const src = { kind: "file", url: "/_blob/a", name: "a.csv", more: Array.from({ length: 30 }, (_, i) => ({ url: `/_blob/m${i}`, name: `day-${i + 1}.csv` })) };
  const t = Date.now(), r = await runSource(src, { readBlob: () => Buffer.from(blob) });
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
  assert.equal(r.rows.length, MAX_ROWS);
  assert.equal(r.truncated, true);
  assert.equal(r.message, "29 later files weren't read, as the rows came to 50,000, the most a source gives: day-2.csv, day-3.csv, day-4.csv and 26 more; 50,000 rows came and there are more, so a total of them is too low");
});

test("later files of few rows but many bytes: read up to 16 MB in all, the rest said", async () => {
  const wide = Buffer.from("date,note\n" + Array.from({ length: 20 }, () => `2026-01-01,${"x".repeat(100000)}`).join("\n"));
  const src = { kind: "file", url: "/_blob/a", name: "a.csv", more: Array.from({ length: 20 }, (_, i) => ({ url: `/_blob/m${i}`, name: `note-${i + 1}.csv` })) };
  const t = Date.now(), r = await runSource(src, { readBlob: () => wide });
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
  assert.equal(MORE_BYTES, 16 << 20);
  assert.equal(r.rows.length, 160); // 8 files of 2 MB: the first and 7 later ones
  assert.equal(r.truncated, true);
  assert.match(r.message, /^13 later files weren't read, as the files together would pass 16 MB: note-8\.csv, note-9\.csv, note-10\.csv and 10 more/);
});

test("a year of daily exports, 365 small files: every row, nothing said, quick", async () => {
  const d = await api("POST", "/api/artifacts", { type: "data", title: "Year" });
  const days = Array.from({ length: 365 }, (_, k) => new Date(Date.UTC(2026, 0, 1 + k)).toISOString().slice(0, 10));
  const ups = [];
  for (const day of days) ups.push(await api("POST", `/api/artifacts/${d.id}/dash/upload?name=${day}.csv`, null, csvOf(40, () => day)));
  const source = { kind: "file", url: ups[0].url, name: ups[0].name, format: "csv", more: ups.slice(1).map((u) => ({ url: u.url, name: u.name })), key: ["date", "project"] };
  assert.equal((await api("POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "set", path: "datasets/y", data: { title: "Year", source } }] })).status, 200);
  const t = Date.now(), r = await api("GET", `/api/artifacts/${d.id}/dash/source/y`);
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
  assert.equal(r.status, "ok");
  assert.equal(r.rows.length, 365 * 40);
  assert.equal(r.truncated, false);
  assert.equal(r.message, null);
  assert.equal(r.rows.at(-1).date, "2026-12-31");
});
