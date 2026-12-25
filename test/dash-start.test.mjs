// A dashboard with nothing drawn on it yet is drawn from a sheet, or from a file, in its own place and without an agent
// (lib/turn-into.mjs start, viewer/dash-start.js).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, until, api, realFetch } from "./dash-page-dom.mjs";
import { starterPage, isStarterPage } from "../lib/dash-files.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());
const ROWS = [["Month", "Rent", "Food"], ["January", 900, 310], ["February", 900, 280], ["March", 950, 345]];
const CSV = ROWS.map((r) => r.join(",")).join("\n");
async function sheet(title = "Costs") {
  const s = await api("POST", "/api/artifacts", { type: "sheet", title });
  await api("POST", `/api/artifacts/${s.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: ROWS }] });
  return s.id;
}
async function empty(more = {}) {
  const a = await api("POST", "/api/artifacts", { type: "data", ...more }), b = `/api/artifacts/${a.id}/dash`;
  return { a, b, get: () => api("GET", b), start: (body) => api("POST", `${b}/start`, body) };
}
async function add(d, name, text) {
  const up = await (await realFetch(`${S.url}${d.b}/upload?name=${encodeURIComponent(name)}`, { method: "POST", body: text })).json(), key = name.replace(/\..*$/, "").toLowerCase();
  await api("POST", `${d.b}/write`, { writes: [{ op: "set", path: `datasets/${key}`, data: { title: name.replace(/\..*$/, ""), source: { kind: "file", url: up.url, name: up.name, format: up.format } } }] });
  return key;
}
const titleOf = async (d) => (await api("GET", `/api/artifacts/${d.a.id}`)).title;

test("a new dashboard's page is empty still with the words of before", () => {
  const now = starterPage("Mine"), old = now.replace(/(data-dash-hint>)[^<]*/, "$1No data yet. Add a CSV or JSON file under Sources, or ask your agent to build this dashboard.");
  assert.notEqual(now, old);
  assert.ok(isStarterPage(now) && isStarterPage(old));
  assert.ok(!isStarterPage(now.replace(/(data-dash-hint>)[^<]*/, "$1Somebody's own words.")));
});

test("from a sheet, in its own place: the same id, the sheet's name when it had none, its own when it had", async () => {
  const s = await sheet(), d = await empty(), named = await empty({ title: "Household" });
  const r = await d.start({ artifact: s });
  assert.equal(r.title, "Costs (dashboard)");
  assert.equal(await titleOf(d), "Costs (dashboard)");
  const now = await d.get(), src = Object.values(now.datasets);
  assert.ok(src.some((x) => x.source.kind === "sheet" && x.source.artifact === s));
  assert.ok(now.files["parts.js"] && !isStarterPage(now.files["index.html"].text ?? now.files["index.html"]));
  const dated = await empty({ title: "Dashboard, 25 Dec 15:06" });
  assert.equal((await dated.start({ artifact: s })).title, "Costs (dashboard)", "the hosted site's name for a new one is nobody's either");
  assert.equal((await named.start({ artifact: s })).title, undefined);
  assert.equal(await titleOf(named), "Household");
  assert.match(JSON.stringify((await named.get()).files["index.html"]), /Household/);
});

test("one that somebody worked on is left alone, and so is what was added under Sources", async () => {
  const s = await sheet("Costs"), d = await empty(), doc = await api("POST", "/api/artifacts", { type: "doc", title: "D" });
  await assert.rejects(d.start({ artifact: doc.id }), { status: 400 });
  await assert.rejects(d.start({}), { status: 400 });
  const costs = await add(d, "Costs.csv", "a,b\n1,2\n"), other = await add(d, "Other.csv", CSV), was = await d.get();
  await d.start({ artifact: s, drop: other });
  const now = await d.get();
  assert.deepEqual(now.datasets[costs], was.datasets[costs], "a source with the sheet's own name keeps its rows");
  assert.equal(now.datasets[other], undefined, "the file the sheet was made from isn't there twice");
  await assert.rejects(d.start({ artifact: s }), { status: 409 });
  assert.deepEqual((await d.get()).files, now.files);
  const p = await empty();
  await api("POST", `${p.b}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<p>Written by hand</p>" } }] });
  await assert.rejects(p.start({ artifact: s }), { status: 409 });
});

test("on the page: a sheet picked from the menu draws it, and Undo brings the empty one back", async () => {
  await sheet("Picked");
  const d = await empty(), p = await openPage(d), bar = () => p.q(".dx-startbar");
  await until(() => bar() && !bar().hidden, "the bar");
  assert.match(bar().textContent, /Start from your numbers/);
  bar().querySelector(".dx-from-sheet").click();
  const row = await until(() => p.all("[role=menuitem]").find((x) => /Picked/.test(x.textContent)), "the sheet in the menu");
  row.click();
  await until(async () => (await d.get()).files["parts.js"], "drawn");
  await until(() => bar().hidden, "the bar goes");
  const t = await until(() => p.all(".toast").find((x) => /Drawn from “Picked”/.test(x.textContent)), "the line");
  t.querySelector("button").click();
  await until(async () => { const now = await d.get(); return !now.files["parts.js"] && !Object.keys(now.datasets).length && isStarterPage(now.files["index.html"].text ?? now.files["index.html"]); }, "empty again");
  await until(async () => (await titleOf(d)) === "Untitled dashboard", "its name too");
  await until(() => !bar().hidden, "and the bar is back");
  p.close();
});

test("on the page: a file under Sources is drawn when asked, through a sheet that stays", async () => {
  const d = await empty();
  await add(d, "Trips.csv", CSV);
  const p = await openPage(d), bar = () => p.q(".dx-startbar");
  await until(() => bar() && /Trips is added, and not drawn yet/.test(bar().textContent), "the bar names it");
  bar().querySelector(".dx-draw").click();
  await until(async () => (await d.get()).files["parts.js"], "drawn");
  const now = await d.get(), src = Object.values(now.datasets);
  assert.ok(src.every((x) => x.source.kind === "sheet"), JSON.stringify(src));
  const s = await api("GET", `/api/artifacts/${src[0].source.artifact}`);
  assert.equal(s.title, "Trips");
  p.close();
});
