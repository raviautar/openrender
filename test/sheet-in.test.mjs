// An Excel or CSV file brought in from home (New, Cmd+K, a drop on home or on an open folder): a sheet of its own, named
// after the file, read as the sheet's own Import reads it (lib/sheet-in.mjs). And the sheet's own Import names a sheet
// nobody named yet after the file. Made-up files.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const api = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
const bring = async (name, body, more = "") => {
  const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}${more}`, { method: "POST", headers: { "content-type": "application/zip" }, body });
  return { status: r.status, ...(await r.json()) };
};
const cellsOf = async (id) => { const s = await api("GET", `/api/artifacts/${id}/sheet`); return Object.fromEntries(Object.entries(Object.values(s.sheets)[0].cells).map(([k, v]) => [k, v.v ?? v.f])); };
const count = async () => (await (await fetch(`${S.url}/api/artifacts`)).json()).length;

const CSV = "Shop,Day,Amount\nLeiden,14-03-2026,12.5\nUtrecht,15-03-2026,30\n";

test("a .csv from home is a sheet of its own with the file's name and its rows", async () => {
  const r = await bring("March orders.csv", CSV, "&ask=1");
  assert.deepEqual([r.status, r.type, r.title, r.skipped], [201, "sheet", "March orders", []]);
  const c = await cellsOf(r.id);
  assert.deepEqual([c.A1, c.A2, c.C2, c.C3], ["Shop", "Leiden", 12.5, 30]);
  assert.equal(typeof c.B2, "number", "14-03-2026 is a date: the 14th can only be a day");
});

test("dates that could go either way are asked first, and nothing is made until the answer", async () => {
  const n = await count();
  const asked = await bring("orders.csv", "Day,Amount\n03-04-2026,1\n05-06-2026,2\n", "&ask=1");
  assert.equal(asked.status, 200);
  assert.equal(asked.ask.dates[0].example, "03-04-2026");
  assert.equal(await count(), n, "no sheet was left behind");
  const r = await bring("orders.csv", "Day,Amount\n03-04-2026,1\n05-06-2026,2\n", "&order=dmy");
  assert.equal(r.status, 201);
  assert.equal(typeof (await cellsOf(r.id)).A2, "number", "03-04-2026 came in as the date asked for");
  assert.equal(await count(), n + 1);
});

test("an .xlsx from home is a sheet with the workbook's tabs, named after the file", async () => {
  const src = (await api("POST", "/api/artifacts", { type: "sheet", title: "x" })).id;
  await api("POST", `/api/artifacts/${src}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Pens", 4], ["Total", "=SUM(B2:B2)"]] }, { op: "sheet.rename", sheet: "Sheet1", name: "Costs" }] });
  const xlsx = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${src}/sheet/export?format=xlsx`)).arrayBuffer());
  const r = await bring("Budget 2026.xlsx", xlsx);
  assert.deepEqual([r.status, r.type, r.title], [201, "sheet", "Budget 2026"]);
  const s = await api("GET", `/api/artifacts/${r.id}/sheet`);
  assert.deepEqual(s.book.sheets.map((x) => x.name), ["Costs"]);
  assert.equal(Object.values(s.sheets)[0].cells.B3.f, "=SUM(B2:B2)");
});

test("dropped on an open folder it goes in that folder; sent twice (no answer came) it is there once", async () => {
  const f = await api("POST", "/api/folders", { name: "Imports" });
  const n = await count();
  const a = await bring("list.csv", "Fruit\nPear\nFig\n", `&folder=${f.id}&mid=abcdefgh12345678`);
  const b = await bring("list.csv", "Fruit\nPear\nFig\n", `&folder=${f.id}&mid=abcdefgh12345678`);
  assert.equal(a.id, b.id);
  assert.equal(await count(), n + 1);
  assert.equal((await api("GET", `/api/artifacts/${a.id}`)).folder, f.id);
});

test("a file that isn't a sheet is refused with nothing left behind", async () => {
  const n = await count();
  const r = await bring("broken.xlsx", Buffer.from("not a workbook"));
  assert.equal(r.status, 400);
  assert.equal(await count(), n);
});

test("the sheet's own Import names a sheet nobody named yet after the file, and leaves a named one alone", async () => {
  const fresh = (await api("POST", "/api/artifacts", { type: "sheet" })).id;
  assert.equal((await api("GET", `/api/artifacts/${fresh}`)).title, "Untitled spreadsheet");
  let r = await fetch(`${S.url}/api/artifacts/${fresh}/sheet/import?format=csv&name=${encodeURIComponent("Stock list.csv")}&sheet=s1`, { method: "POST", body: CSV });
  assert.equal(r.status, 200);
  assert.equal((await api("GET", `/api/artifacts/${fresh}`)).title, "Stock list");
  const named = (await api("POST", "/api/artifacts", { type: "sheet", title: "My budget" })).id;
  r = await fetch(`${S.url}/api/artifacts/${named}/sheet/import?format=csv&name=other.csv&sheet=s1`, { method: "POST", body: CSV });
  assert.equal(r.status, 200);
  assert.equal((await api("GET", `/api/artifacts/${named}`)).title, "My budget");
  // an agent's import doesn't rename
  const byAgent = (await api("POST", "/api/artifacts", { type: "sheet" })).id;
  await fetch(`${S.url}/api/artifacts/${byAgent}/sheet/import?format=csv&file=agent.csv&as=agent&name=Bot`, { method: "POST", body: CSV });
  assert.equal((await api("GET", `/api/artifacts/${byAgent}`)).title, "Untitled spreadsheet");
});

test("a file's title row and names row look like them once brought in: bold, the names on a fill, both stay in sight; a file of numbers only is left as it is", async () => {
  const sheet = async (id) => Object.values((await api("GET", `/api/artifacts/${id}/sheet`)).sheets)[0];
  const a = await sheet((await bring("Orders Q1.csv", "Orders first quarter,,,\nOrder,Customer,City,Amount\n#1001,Bakker,Utrecht,12.5\n#1002,Visser,Delft,30\n")).id);
  assert.deepEqual([a.cells.A1.s, a.cells.A2.s, a.cells.D2.s, a.cells.A3.s], [{ b: true, size: 14 }, { b: true, fill: "#eef2f7" }, { b: true, fill: "#eef2f7" }, undefined]);
  assert.equal(a.frozen.rows, 2);
  const b = await sheet((await bring("March orders.csv", CSV)).id);
  assert.deepEqual([b.cells.A1.s, b.cells.C1.s, b.cells.A2.s, b.frozen.rows], [{ b: true, fill: "#eef2f7" }, { b: true, fill: "#eef2f7" }, undefined, 1]);
  const c = await sheet((await bring("Readings.csv", "1,2,3\n4,5,6\n")).id);
  assert.deepEqual([c.cells.A1.s, c.frozen.rows], [undefined, 0]);
});
