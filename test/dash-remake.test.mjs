// A dashboard made from a sheet before its total rows were left out (test/fixtures/old-sheet-dashboard.json, as that
// OpenRender wrote it): it says its totals may be too high, changes nothing by itself, and one press makes the numbers
// again in its place, with Undo.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { useServer, openPage, closePages, until, api } from "./dash-page-dom.mjs";
import { oldSheet } from "../lib/dash.mjs";

const OLD = fs.readFileSync(path.join(ROOT, "test", "fixtures", "old-sheet-dashboard.json"), "utf8");
let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());
const VALUES = [["Region", "Shop", "Sales"], ["North", "A", 100], ["North", "B", 200], ["North total", null, 300], ["South", "A", 300], ["South", "B", 400], ["South total", null, 700], ["Grand total", null, 1000]];
async function old(more = []) {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Sales" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: VALUES }] });
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Sales (dashboard)" }), d = JSON.parse(OLD.replaceAll("SHEET", sh.id)), b = `/api/artifacts/${a.id}/dash`;
  await api("POST", `${b}/write`, { writes: [{ op: "set", path: "dash/params", data: d.params }, ...Object.entries(d.datasets).map(([k, x]) => ({ op: "set", path: `datasets/${k}`, data: x })),
    { op: "set", path: "files/parts.js", data: { text: d.parts } }, { op: "set", path: "files/index.html", data: { text: d.page } }, ...more] });
  return { a, b, sheet: sh.id, get: () => api("GET", b) };
}

test("which dashboards are old ones", async () => {
  const d = await old(), now = await d.get();
  assert.deepEqual(now.old, { sheet: d.sheet, title: "Sales" });
  assert.equal(oldSheet({ files: {}, datasets: now.datasets }), null, "an agent's page that reads a sheet");
  assert.equal(oldSheet({ files: { ...now.files, "index.html": "<p>Written anew</p>" }, datasets: now.datasets }), null, "its page was written anew, without the parts");
  const made = await api("POST", `/api/artifacts/${d.sheet}/turn-into`, { to: "data" });
  assert.equal((await api("GET", `/api/artifacts/${made.id}/dash`)).old, undefined, "one made now");
  await assert.rejects(api("POST", `/api/artifacts/${made.id}/dash/remake`, {}), { status: 409 });
});

test("it says so, stays as it is, and one press makes the numbers again; Undo brings the page back", async () => {
  const d = await old([{ op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }]), was = await d.get();
  const p = await openPage(d);
  const bar = () => p.q(".dx-oldbar");
  assert.equal(bar().hidden, false);
  assert.match(bar().textContent, /The totals here may be too high\. An older OpenRender made this page from “Sales” and could count its total rows twice\./);
  await until(() => p.text("[data-draw=figure0]") === "2,000", "the old total");
  assert.deepEqual((await d.get()).files, was.files, "nothing is changed by itself");
  bar().querySelector(".dx-again").click();
  await until(() => p.text("[data-draw=figure0]") === "1,000", "the right total");
  assert.equal(bar().hidden, true);
  const now = await d.get();
  assert.equal(now.old, undefined);
  assert.deepEqual(now.datasets.notes.source, { kind: "store", path: "notes" }, "what isn't the sheet's stays");
  p.all(".toast").find((t) => /Numbers made again from “Sales”/.test(t.textContent)).querySelector("button").click();
  await until(async () => (await d.get()).old, "the old page again");
  await until(() => bar().hidden === false, "and it says so again");
  assert.deepEqual((await d.get()).files, was.files);
  const list = await api("GET", `${d.b}/versions`);
  assert.ok(list.some((v) => v.remade === d.sheet), "the history names it");
  p.close();
});

test("Not now puts it away until the page opens again; a sheet that is gone and a changed page are said", async () => {
  const d = await old();
  let p = await openPage(d);
  p.q(".dx-later").click();
  assert.equal(p.q(".dx-oldbar").hidden, true);
  p.close();
  p = await openPage(d);
  assert.equal(p.q(".dx-oldbar").hidden, false);
  p.close();
  await api("DELETE", `/api/artifacts/${d.sheet}`);
  assert.equal((await d.get()).old.gone, true);
  await assert.rejects(api("POST", `${d.b}/remake`, {}), { status: 404 });
  p = await openPage(d);
  assert.match(p.q(".dx-oldbar").textContent, /The sheet is gone, so they can’t be made again/);
  assert.equal(p.q(".dx-again"), null);
  p.close();
});
