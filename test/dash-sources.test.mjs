// Dashboard sources (lib/dash-sources.mjs): CSV splitting, JSON rows, rules and filter values, url refusals, sqlite
// refusals and bound values, and a sheet's rows through the server.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import {
  sniffDelimiter, parseCsv, rowsOfJson, checkRule, valuesFor, blanksOf, fetchText, isPrivateAddress, bindQuery, sqlitePath,
  runSource, loadSqlite, toCsv, parseAs,
} from "../lib/dash-sources.mjs";
import { startServer } from "./helpers.mjs";

test("CSV: splits on whichever of comma, semicolon or tab the header has most; cells text; empty is null", () => {
  assert.equal(sniffDelimiter("a;b;c\n1,5;2;3"), ";");
  assert.equal(sniffDelimiter("a\tb\tc,d"), "\t");
  assert.equal(sniffDelimiter('"x,y";b'), ";", "a comma inside quotes doesn't count");
  assert.equal(sniffDelimiter("one"), ",");
  const r = parseCsv('name;amount;note\nAnn;1,5;"says ""hi""; then"\nBob;;\n');
  assert.deepEqual(r.columns, ["name", "amount", "note"]);
  assert.deepEqual(r.rows, [{ name: "Ann", amount: "1,5", note: 'says "hi"; then' }, { name: "Bob", amount: null, note: null }]);
  const d = parseCsv("x,x,\n1,2,3\n");
  assert.deepEqual(d.columns, ["x", "x_2", "column3"]);
  assert.deepEqual(parseCsv("a,b\r\n1,\"two\nlines\"\r\n").rows, [{ a: "1", b: "two\nlines" }]);
  assert.deepEqual(parseCsv(""), { columns: [], rows: [] });
  assert.equal(toCsv(["a", "b"], [{ a: "x,y", b: null }, { a: 'q"', b: 3 }]), 'a,b\n"x,y",\n"q""",3\n');
});

test("JSON: objects of cells, bare or under rows, data or results, are rows; anything else loads as it is", () => {
  assert.deepEqual(rowsOfJson([{ a: 1 }, { b: true }]).columns, ["a", "b"]);
  assert.equal(rowsOfJson({ results: [{ a: 1 }] }).rows.length, 1);
  assert.equal(rowsOfJson({ data: [{ a: { nested: 1 } }] }), null);
  assert.equal(rowsOfJson({ hello: "world" }), null);
  const p = parseAs('{"rows":[{"a":1}]}', "json");
  assert.deepEqual(p.rows, [{ a: 1 }]);
  const raw = parseAs('{"series":{"x":[1,2]}}', "json");
  assert.deepEqual(raw.value, { series: { x: [1, 2] } });
});

test("rules: enum, pattern, numbers with bounds, lists with items and counts; unknown keywords refuse", () => {
  assert.equal(checkRule("EMEA", { enum: ["EMEA", "APAC"] }, "region"), null);
  assert.match(checkRule("Mars", { enum: ["EMEA", "APAC"] }, "region"), /not one of/);
  assert.equal(checkRule("2026-10", { pattern: "^\\d{4}-\\d{2}$" }), null);
  assert.match(checkRule("Oct", { pattern: "^\\d{4}-\\d{2}$" }), /match/);
  assert.equal(checkRule(5, { type: "number", minimum: 1, maximum: 10 }), null);
  assert.match(checkRule(50, { type: "number", minimum: 1, maximum: 10 }), /10/);
  assert.match(checkRule("5", { type: "number" }), /number/);
  assert.equal(checkRule(["a", "b"], { type: "array", items: { enum: ["a", "b", "c"] }, minItems: 1, maxItems: 2 }), null);
  assert.match(checkRule(["a", "b", "c"], { type: "array", items: { enum: ["a", "b", "c"] }, minItems: 1, maxItems: 2 }), /2/);
  assert.match(checkRule([], { type: "array", items: { enum: ["a"] } }), /minItems/);
  assert.match(checkRule(["z"], { type: "array", items: { enum: ["a"] }, minItems: 1 }), /not one of/);
  assert.match(checkRule("x", { oneOf: [] }), /can't read/);
});

test("filter values: from the view, then dash/params; a refused one stops the source; no rule means plain values only", () => {
  const src = { kind: "url", url: "https://x.example/q?r={{region}}&n={{n}}", rules: { region: { enum: ["EMEA", "APAC"] } } };
  assert.deepEqual(blanksOf(src).sort(), ["n", "region"]);
  assert.deepEqual(valuesFor(src, { region: "APAC" }, { region: "EMEA", n: 3 }), { region: "APAC", n: 3 });
  assert.throws(() => valuesFor(src, { region: "Mars" }, {}), /refused: .*not one of/);
  assert.throws(() => valuesFor(src, { n: "1' OR '1'='1" }, { region: "EMEA" }), /plain values/);
  assert.deepEqual(blanksOf({ kind: "sheet", range: "{{tab}}!A1:B{{last}}" }).sort(), ["last", "tab"]);
  assert.deepEqual(blanksOf({ kind: "file", url: "/_blob/{{x}}" }), [], "a file has no filters");
});

test("urls: http and https only, private and local addresses refused unless OPENRENDER_DATA_HOSTS lists them, no scheme change", async () => {
  const env = { OPENRENDER_DATA_HOSTS: "" };
  await assert.rejects(fetchText("file:///etc/passwd", { env }), /only http and https/);
  await assert.rejects(fetchText("http://127.0.0.1:9/x", { env }), /private or local/);
  await assert.rejects(fetchText("http://localhost:9/x", { env }), /this computer/);
  await assert.rejects(fetchText("http://[::1]:9/x", { env }), /private or local/);
  await assert.rejects(fetchText("http://10.1.2.3/x", { env }), /private or local/);
  for (const ip of ["192.168.1.1", "172.16.0.1", "169.254.169.254", "::ffff:127.0.0.1", "fd00::1"]) assert.equal(isPrivateAddress(ip), true, ip);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  // a redirect to another scheme, and one to a refused host, through a stand-in fetch
  const fake = (to) => async () => new Response(null, { status: 302, headers: { location: to } });
  await assert.rejects(fetchText("https://93.184.216.34/a", { env, fetchImpl: fake("http://93.184.216.34/b") }), /another scheme/);
  await assert.rejects(fetchText("http://93.184.216.34/a", { env, fetchImpl: fake("http://127.0.0.1/b") }), /private or local/);
  await assert.rejects(fetchText("http://93.184.216.34/a", { env, max: 10, fetchImpl: async () => new Response("x".repeat(100)) }), /larger than/);
});

let local;
before(async () => {
  local = http.createServer((req, res) => {
    if (req.url.startsWith("/slow")) return setTimeout(() => res.end("late"), 2000);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ results: [{ q: new URL(req.url, "http://x").searchParams.get("q") }] }));
  });
  await new Promise((r) => local.listen(0, "127.0.0.1", r));
});
after(() => local.close());

test("a url source runs against a host OPENRENDER_DATA_HOSTS lists, with its filter filled in and encoded", async () => {
  const port = local.address().port;
  const env = { OPENRENDER_DATA_HOSTS: "127.0.0.1" };
  const r = await runSource({ kind: "url", url: `http://127.0.0.1:${port}/s?q={{q}}`, rules: { q: { pattern: "^[\\w &]+$" } } }, { params: { q: "a & b" }, env });
  assert.equal(r.status, "ok", r.message);
  assert.deepEqual(r.rows, [{ q: "a & b" }]);
  const t = await runSource({ kind: "url", url: `http://127.0.0.1:${port}/slow` }, { env, timeout: 300 });
  assert.equal(t.status, "error");
  assert.match(t.message, /no answer/);
  const refused = await runSource({ kind: "url", url: `http://127.0.0.1:${port}/s` }, { env: {} });
  assert.equal(refused.status, "error");
  assert.match(refused.message, /refused/);
});

test("sqlite: only files under OPENRENDER_DATA_SQL_DIR, only SELECT or WITH, one statement, values bound", async () => {
  assert.throws(() => sqlitePath("x.db", {}), /OPENRENDER_DATA_SQL_DIR/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sql-"));
  const env = { OPENRENDER_DATA_SQL_DIR: dir };
  fs.writeFileSync(path.join(os.tmpdir(), "outside.db"), "");
  assert.throws(() => sqlitePath("../outside.db", env), /refused|no file/);
  assert.throws(() => bindQuery("DELETE FROM t", {}), /only SELECT and WITH/);
  assert.throws(() => bindQuery("SELECT 1; DROP TABLE t", {}), /one statement/);
  assert.throws(() => bindQuery("WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x", {}), /may only read/);
  assert.deepEqual(bindQuery("SELECT * FROM t WHERE r = {{r}} AND n > {{n}}", { r: "x' OR 1=1 --", n: 3 }), { sql: "SELECT * FROM t WHERE r = ? AND n > ?", args: ["x' OR 1=1 --", 3] });
  assert.deepEqual(bindQuery("SELECT * FROM t WHERE name LIKE '%{{q}}%'", { q: "an" }), { sql: "SELECT * FROM t WHERE name LIKE ('%' || ? || '%')", args: ["an"] });
  const mod = await loadSqlite();
  if (!mod?.DatabaseSync) return;   // Node without node:sqlite: the refusals above are what can be checked
  const db = new mod.DatabaseSync(path.join(dir, "sales.db"));
  db.exec("CREATE TABLE sales (region TEXT, amount REAL); INSERT INTO sales VALUES ('EMEA', 10), ('APAC', 5), ('EMEA', 2.5)");
  db.close();
  const r = await runSource({ kind: "sqlite", file: "sales.db", query: "SELECT region, SUM(amount) AS total FROM sales WHERE region = {{region}} GROUP BY region", rules: { region: { enum: ["EMEA", "APAC"] } } }, { params: { region: "EMEA" }, env });
  assert.equal(r.status, "ok", r.message);
  assert.deepEqual(r.rows, [{ region: "EMEA", total: 12.5 }]);
  const w = await runSource({ kind: "sqlite", file: "sales.db", query: "UPDATE sales SET amount = 0" }, { env });
  assert.equal(w.status, "error");
  assert.match(w.message, /only SELECT/);
  const no = await runSource({ kind: "sqlite", file: "sales.db", query: "SELECT * FROM sales WHERE region = {{region}}", rules: { region: { enum: ["EMEA"] } } }, { params: { region: "x" }, env });
  assert.match(no.message, /refused/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a sheet's rows: the header row names the columns, numbers stay numbers, empty is null", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const sheet = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Targets" }) })).json();
    const ops = [{ op: "cells.set", at: "A1", values: [["sport", "km", "note"], ["Run", 120, ""], ["Ride", "=100*2", "hilly"]] }];
    const w = await fetch(`${S.url}/api/artifacts/${sheet.id}/sheet/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops }) });
    assert.equal(w.status, 200, await w.text());
    const r = S.app.sheets.rows(sheet.id, { range: "A1:C10" });
    assert.deepEqual(r.columns, ["sport", "km", "note"]);
    assert.deepEqual(r.rows, [{ sport: "Run", km: 120, note: null }, { sport: "Ride", km: 200, note: "hilly" }]);
  } finally { await S.stop(); }
});
