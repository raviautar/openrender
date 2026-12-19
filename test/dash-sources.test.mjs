// Dashboard sources (lib/dash-sources.mjs): CSV splitting, JSON rows, rules and filter values, url refusals, sqlite
// refusals and bound values, and a sheet's rows through the server.
import zlib from "node:zlib";
import { lookupOf } from "../lib/net-guard.mjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import {
  sniffDelimiter, parseCsv, rowsOfJson, checkRule, valuesFor, blanksOf, fetchText, isPrivateAddress, bindQuery, sqlitePath,
  runSource, loadSqlite, toCsv, parseAs, decodeText,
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

test("a sheet's rows by a table or a name follow the cells when rows and columns come, go and move; an address doesn't", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const { id } = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Sales" }) })).json();
    const ops = async (...list) => { const r = await fetch(`${S.url}/api/artifacts/${id}/sheet/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: list }) }); assert.equal(r.status, 200, await r.clone().text()); };
    await ops({ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["N", 10], ["S", 20], ["E", 30], ["Total", "=SUM(B2:B4)"]] }, { op: "table.add", id: "t1", range: "A1:B4", name: "Regions" }, { op: "name.set", name: "Sales_2026", ref: "Sheet1!A1:B4" },
      { op: "sheet.add", id: "s2", name: "Other" }, { op: "cells.set", sheet: "s2", at: "C3", values: [["x", 1], ["y", 2]] }, { op: "table.add", sheet: "s2", id: "t9", range: "C3:D4", name: "Bare", header: false });
    const read = (range, sheet) => { const r = S.app.sheets.rows(id, { range, ...(sheet ? { sheet } : {}) }); return [r.range, r.rows.map((x) => Object.values(x).join(" "))]; };
    const N = [["N 10", "S 20", "E 30"], ["N 10", "E 30"]];
    for (const how of ["regions", "t1", "Sales_2026"]) assert.deepEqual(read(how), ["A1:B4", N[0]], how);
    assert.deepEqual(read("Regions", "s1"), ["A1:B4", N[0]]);
    // a row out, one in over the last, a title over it and a column before it
    await ops({ op: "rows.delete", at: 3 });
    for (const how of ["Regions", "Sales_2026"]) assert.deepEqual(read(how), ["A1:B3", N[1]], how);
    assert.deepEqual(read("A1:B4")[1], ["N 10", "E 30", "Total 40"]);
    await ops({ op: "rows.insert", at: 1 }, { op: "cols.insert", at: "A" }, { op: "cells.set", at: "B1", values: [["Sales of 2026"]] }, { op: "rows.insert", at: 4 }, { op: "cells.set", at: "B4", values: [["W", 40]] });
    for (const how of ["Regions", "Sales_2026"]) assert.deepEqual(read(how), ["B2:C5", ["N 10", "W 40", "E 30"]], how);
    await ops({ op: "rows.move", at: 4, to: 6 });
    assert.deepEqual(read("Regions")[1].length >= 2, true);
    // a table without a header, on another sheet, found by its name
    const bare = S.app.sheets.rows(id, { range: "Bare" });
    assert.deepEqual([bare.columns, bare.rows, bare.sheet.id], [["C", "D"], [{ C: "x", D: 1 }, { C: "y", D: 2 }], "s2"]);
    assert.throws(() => S.app.sheets.rows(id, { range: "Nothing" }), /no table \(Regions\) and no name \(Sales_2026\)/);
    await ops({ op: "table.add", sheet: "s2", id: "t2", range: "G1:H2", name: "Regions" });
    assert.equal(read("Regions")[0][0], "B");
    assert.throws(() => S.app.sheets.rows(id, { range: "bare", sheet: "s1" }), /no table/);
  } finally { await S.stop(); }
});

// ---------- as an attacker would write a source

test("addresses: every way of writing a private one is refused, public ones pass", () => {
  const bad = ["127.0.0.1", "127.255.255.254", "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.100.100.200", "169.254.169.254", "172.31.255.255", "192.168.0.1", "192.0.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "::", "::1", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "0:0:0:0:0:ffff:7f00:1", "::127.0.0.1", "64:ff9b::7f00:1", "64:ff9b::169.254.169.254", "64:ff9b:1::a00:1", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2002:c0a8:101::1",
    "2001::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%en0", "fec0::1", "ff02::1", "2001:db8::1", "100::1", "not an address", ""];
  for (const ip of bad) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["1.1.1.1", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4009:81f::200e", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"]) assert.equal(isPrivateAddress(ip), false, ip);
});

const listenHere = async (handler) => {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { port: s.address().port, close: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }) };
};

test("a url written as IPv6 can't reach this computer, its network or cloud metadata", async () => {
  let hits = 0;
  const T = await listenHere((q, r) => { hits++; r.end("[]"); });
  try {
    for (const h of ["[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "[64:ff9b::7f00:1]", "[2002:7f00:1::]", "[::1]", "[::]", "0x7f.1", "2130706433", "127.1", "0", "localhost.", "a.localhost"]) {
      const r = await runSource({ kind: "url", url: `http://${h}:${T.port}/` }, { env: {} });
      assert.equal(r.status, "error", h);
      assert.equal(r.refused, true, `${h}: ${r.message}`);
    }
    assert.equal(hits, 0);
  } finally { await T.close(); }
});

test("DNS rebinding: the connection goes to the address that was checked; the name is not asked again", async () => {
  let hits = 0, asked = 0;
  const T = await listenHere((q, r) => { hits++; r.end("[]"); });
  try {
    // First answer public, every later one this computer, as a rebinding name server does.
    const lookup = async () => [{ address: ++asked === 1 ? "192.0.2.1" : "127.0.0.1", family: 4 }];
    await assert.rejects(fetchText(`http://rebind.example:${T.port}/`, { env: {}, lookup }), /private or local/, "a documentation address counts as private too");
    asked = 0;
    const seen = [];
    const flip = async () => [{ address: ++asked === 1 ? "93.184.216.34" : "127.0.0.1", family: 4 }];
    const fetchImpl = async (url, o) => { seen.push(o.addresses); return new Response("[]"); };
    await fetchText(`http://rebind.example:${T.port}/`, { env: {}, lookup: flip, fetchImpl });
    assert.equal(asked, 1);
    assert.deepEqual(seen, [[{ address: "93.184.216.34", family: 4 }]], "the checked address goes with the request");
    // And the real connection uses what it is given, never the name.
    await new Promise((resolve, reject) => http.get({ host: "does-not-exist.invalid", port: T.port, lookup: lookupOf([{ address: "127.0.0.1", family: 4 }]), agent: false }, (r) => { r.resume(); r.on("end", resolve); }).on("error", reject));
    assert.equal(hits, 1);
    await assert.rejects(fetchText("http://mixed.example/", { env: {}, lookup: async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }] }), /private or local/, "one private address among public ones is enough");
  } finally { await T.close(); }
});

test("a source's headers stay with the host they were written for; a redirect to metadata is refused", async () => {
  const got = [];
  const other = await listenHere((q, r) => { got.push(["other", q.headers]); r.end('[{"a":1}]'); });
  const first = await listenHere((q, r) => {
    got.push(["first", q.headers]);
    if (q.url === "/away") { r.writeHead(302, { location: `http://127.0.0.1:${other.port}/` }); return r.end(); }
    if (q.url === "/near") { r.writeHead(302, { location: "/here" }); return r.end(); }
    if (q.url === "/meta") { r.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }); return r.end(); }
    r.end('[{"a":1}]');
  });
  const env = { OPENRENDER_DATA_HOSTS: `127.0.0.1:${first.port}, 127.0.0.1:${other.port}` };
  const headers = { Authorization: "Bearer sesame", "X-Api-Key": "k", Host: "internal.example", Connection: "x-api-key" };
  const run = (p) => runSource({ kind: "url", url: `http://127.0.0.1:${first.port}${p}`, headers }, { env });
  try {
    assert.equal((await run("/near")).status, "ok");
    assert.deepEqual(got.map(([w, h]) => [w, h.authorization, h["x-api-key"], h.host]), [["first", "Bearer sesame", "k", `127.0.0.1:${first.port}`], ["first", "Bearer sesame", "k", `127.0.0.1:${first.port}`]], "the same host gets them again; Host is the url's own");
    got.length = 0;
    assert.equal((await run("/away")).status, "ok");
    assert.deepEqual(got.map(([w, h]) => [w, h.authorization, h["x-api-key"]]), [["first", "Bearer sesame", "k"], ["other", undefined, undefined]]);
    const meta = await run("/meta");
    assert.equal(meta.refused, true);
    assert.match(meta.message, /169\.254\.169\.254/);
  } finally { await first.close(); await other.close(); }
});

test("a compressed answer is read, and held to the size limit once unpacked", async () => {
  const T = await listenHere((q, r) => {
    const big = q.url === "/bomb", type = q.url === "/br" ? "br" : "gzip";
    const body = Buffer.from(big ? "0".repeat(30 << 20) : "a,b\n1,2\n");
    r.writeHead(200, { "content-type": "text/csv", "content-encoding": type });
    r.end(type === "br" ? zlib.brotliCompressSync(body) : zlib.gzipSync(body));
  });
  const env = { OPENRENDER_DATA_HOSTS: "127.0.0.1" };
  try {
    for (const p of ["/gz", "/br"]) assert.deepEqual((await runSource({ kind: "url", url: `http://127.0.0.1:${T.port}${p}` }, { env })).rows, [{ a: "1", b: "2" }]);
    assert.match((await runSource({ kind: "url", url: `http://127.0.0.1:${T.port}/bomb` }, { env })).message, /larger than 5 MB/);
  } finally { await T.close(); }
});

test("the source route runs what the dashboard holds, not a source made up in the request", async () => {
  const S = await startServer({ watch: false, browser: null });
  const hdr = { "content-type": "application/json" };
  const call = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: hdr, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, v: await r.json() }; };
  try {
    const dash = (await call("POST", "/api/artifacts", { type: "data", title: "D" })).v.id;
    const sheet = (await call("POST", "/api/artifacts", { type: "sheet", title: "Salaries" })).v.id;
    await call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["who", "pay"], ["Ann", 1]] }] });
    const base = `/api/artifacts/${dash}/dash`;
    for (const source of [{ kind: "sheet", artifact: sheet }, { kind: "url", url: "https://example.com/x" }, { kind: "sqlite", file: "x.db", query: "SELECT 1" }, { kind: "url", url: "\nhttps://example.com" }]) {
      const r = await call("POST", `${base}/source/made-up`, { source });
      assert.equal(r.status, 403, JSON.stringify(source));
      assert.ok(!JSON.stringify(r.v).includes("Ann"));
    }
    const w = await call("POST", `${base}/write`, { writes: [{ op: "set", path: "datasets/pay", data: { title: "Pay", source: { kind: "sheet", artifact: sheet } } }, { op: "set", path: "datasets/web", data: { title: "Web", source: { kind: "url", url: "http://127.0.0.1:9/a" } } }] });
    assert.equal(w.status, 200);
    assert.equal((await call("POST", `${base}/source/pay`, {})).v.rows.length, 1);
    // Test in the page: the same sheet another way, the same site another path; not another site or sheet.
    assert.equal((await call("POST", `${base}/source/pay`, { source: { kind: "sheet", artifact: sheet, range: "A1:A2" } })).v.columns.length, 1);
    assert.equal((await call("POST", `${base}/source/web`, { source: { kind: "url", url: "http://127.0.0.1:9/b" } })).status, 200);
    assert.equal((await call("POST", `${base}/source/web`, { source: { kind: "url", url: "http://127.0.0.1:9@evil.example/b" } })).status, 403);
    assert.match((await call("POST", `${base}/source/web`, { source: { kind: "url", url: "http://127.0.0.1:10/b" } })).v.error, /Save it first/);
    for (const url of ["http://127.0.0.1:9\t.evil.example/b", "http://127.0.0.1:9\n@evil.example/", "ht\ttp://evil.example/", "http:\\\\evil.example/", "http:/evil.example/", "http://{{h}}.example/"]) assert.equal((await call("POST", `${base}/source/web`, { params: { h: "evil" }, source: { kind: "url", url } })).status, 403, JSON.stringify(url));
    assert.equal((await call("POST", `${base}/source/pay`, { source: { kind: "file", name: "a.csv", format: "csv" }, text: "x\n1\n" })).v.rows.length, 1, "Edit file's Test");
    // A version and a draft run their own saved source, by name.
    const v1 = (await call("GET", `${base}/versions`)).v[0].id;
    const d = (await call("POST", `${base}/drafts`, { kind: "dashboard" })).v.id;
    await call("POST", `${base}/write`, { writes: [{ op: "set", path: `drafts/${d}/datasets/pay`, data: { title: "Pay", source: { kind: "store", path: "nothing" } } }] });
    assert.equal((await call("POST", `${base}/source/pay`, { from: `draft:${d}` })).v.rows.length, 0);
    assert.equal((await call("POST", `${base}/source/web`, { from: `draft:${d}` })).v.status, "error", "what the draft doesn't have of its own is the page's");
    assert.equal((await call("POST", `${base}/source/pay`, { from: v1 })).v.rows.length, 1);
    assert.equal((await call("POST", `${base}/source/__proto__`, { from: `draft:${d}` })).v.status, "missing");
  } finally { await S.stop(); }
});

test("a source that answers with a switch of protocols fails at once instead of hanging", async () => {
  const s = net.createServer((c) => { c.on("error", () => {}); c.once("data", () => c.write("HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: x\r\n\r\n")); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  try { assert.equal((await runSource({ kind: "url", url: `http://127.0.0.1:${s.address().port}/` }, { env: { OPENRENDER_DATA_HOSTS: "127.0.0.1" }, timeout: 3000 })).status, "error"); } finally { s.close(); }
});

test("a sheet's amounts stay numbers whatever colour or currency their format has; dates and times show as text", async () => {
  const S = await startServer({ watch: false, browser: null });
  const post = async (p, b) => { const r = await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); assert.ok(r.ok, p); return r.json(); };
  try {
    const sheet = await post("/api/artifacts", { type: "sheet", title: "Money" });
    const amounts = ["$#,##0;[Red]($#,##0)", "[Red]-0.00", "[Blue]0", "#,##0 [$USD]", "#,##0.00 [$kr-41D]", "#,##0\\ \\U\\S\\D", "0 \"days\"", "0.0%"];
    const dates = { "yyyy-mm-dd": "2024-03-05", "[Red]dd.mm.yyyy": "05.03.2024", "h:mm": "12:00", "[$-409]mmm d, yyyy": "Mar 5, 2024" };
    const fmts = [...amounts, ...Object.keys(dates)];
    const ops = [{ op: "cells.set", at: "A1", values: [fmts.map((_, i) => `c${i}`), fmts.map(() => 45356.5)] },
      ...fmts.map((fmt, i) => ({ op: "cells.format", range: `${String.fromCharCode(65 + i)}2`, fmt }))];
    await post(`/api/artifacts/${sheet.id}/sheet/ops`, { ops });
    const row = S.app.sheets.rows(sheet.id).rows[0];
    fmts.forEach((f, i) => assert.equal(row[`c${i}`], dates[f] ?? 45356.5, f));
  } finally { await S.stop(); }
});

test("bytes as text: UTF-8, UTF-16, Windows-1252 and Mac Roman each read as what they are", async () => {
  const utf16be = (s) => Buffer.from(s, "utf16le").swap16();
  assert.equal(decodeText(Buffer.from("\uFEFFMünchen;€")), "München;€");
  assert.equal(decodeText(new Uint8Array(Buffer.from("Köln"))), "Köln");
  assert.equal(decodeText(Buffer.from("\uFEFFKöln\t€", "utf16le")), "Köln\t€");
  assert.equal(decodeText(utf16be("\uFEFFKöln\t€")), "Köln\t€");
  assert.equal(decodeText(Buffer.from("name\tamount\nKöln\t3\n", "utf16le")), "name\tamount\nKöln\t3\n", "no mark");
  assert.equal(decodeText(utf16be("name\tamount\n")), "name\tamount\n");
  assert.equal(decodeText(Buffer.from([0x4d, 0xfc, 0x6e, 0x3b, 0x80, 0x20, 0x93, 0x61, 0x94])), "Mün;€ “a”", "Windows-1252, its euro sign and curly quotes too");
  assert.equal(decodeText(Buffer.from([0x4d, 0x9f, 0x6e, 0x0d, 0x61])), "Mün\ra", "a Mac's, whose lines end in CR alone");
  assert.equal(decodeText(Buffer.from([0xd0, 0xd2]), "windows-1251"), "РТ", "what came with it says");
  assert.equal(decodeText(Buffer.from([0x80]), "iso-8859-1"), "€");
  assert.equal(decodeText(Buffer.from([0xfc]), "no-such-charset"), "ü");
  assert.equal(decodeText(Buffer.from("Köln"), "iso-8859-1"), "Köln", "UTF-8 sent as Latin-1");
  assert.equal(decodeText(Buffer.concat([Buffer.from("Köln, Zürich, "), Buffer.from([0xc3])])), "Köln, Zürich, \uFFFD", "one broken byte doesn't spoil the rest");
  assert.equal(decodeText(Buffer.alloc(0)), "");

  const latin = Buffer.from("Stadt;Umsatz\nMünchen;12\n", "latin1"), rows = [{ Stadt: "München", Umsatz: "12" }];
  assert.deepEqual((await runSource({ kind: "file", url: "/_blob/x", name: "a.csv" }, { readBlob: () => latin })).rows, rows);
  const T = await listenHere((q, r) => { r.writeHead(200, { "content-type": q.url === "/ru" ? "text/csv; charset=windows-1251" : "text/csv" }); r.end(q.url === "/ru" ? Buffer.from([0x61, 0x0a, 0xd0, 0xd2, 0x0a]) : latin); });
  const env = { OPENRENDER_DATA_HOSTS: "127.0.0.1" };
  try {
    assert.deepEqual((await runSource({ kind: "url", url: `http://127.0.0.1:${T.port}/` }, { env })).rows, rows);
    assert.deepEqual((await runSource({ kind: "url", url: `http://127.0.0.1:${T.port}/ru` }, { env })).rows, [{ a: "РТ" }]);
  } finally { await T.close(); }

  const S = await startServer({ watch: false, browser: null });
  try {
    const sheet = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Cities" }) })).json();
    const r = await fetch(`${S.url}/api/artifacts/${sheet.id}/sheet/import?format=csv&name=cities.csv`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: latin });
    assert.ok(r.ok);
    assert.deepEqual(S.app.sheets.rows(sheet.id, { sheet: (await r.json()).sheet }).rows, [{ Stadt: "München", Umsatz: 12 }], "a sheet's import too");
  } finally { await S.stop(); }
});

test("CSV as spreadsheets save it: breaks in a header, a sep= line, blank lines, CR line ends, empty and repeated columns", () => {
  const is = (text, columns, rows, why) => assert.deepEqual(parseCsv(text), { columns, rows }, why);
  is('"Betrag\n(EUR)";"Name, voll";Ort\n"1,5";Ann;Bonn\n', ["Betrag\n(EUR)", "Name, voll", "Ort"], [{ "Betrag\n(EUR)": "1,5", "Name, voll": "Ann", Ort: "Bonn" }]);
  for (const sep of ["sep=;\n", '"sep=;"\r\n', "\uFEFFSEP=;\r"]) is(`${sep}a,b;c\n1;2\n`, ["a,b", "c"], [{ "a,b": "1", c: "2" }], JSON.stringify(sep));
  is("sep=|\na|b\n1|2\n", ["a", "b"], [{ a: "1", b: "2" }]);
  assert.deepEqual(parseAs("sep=\t\na\tb\n1\t2\n", "tsv").rows, [{ a: "1", b: "2" }]);
  is("\r\n \n;;\nname;amount\nAnn;3\n", ["name", "amount"], [{ name: "Ann", amount: "3" }]);
  is("a;b\r1,5;2,5\r", ["a", "b"], [{ a: "1,5", b: "2,5" }]);
  is("a,b\n1,2\n,\n\n3,\n,\n", ["a", "b"], [{ a: "1", b: "2" }, { a: "3", b: null }], "a row with nothing in it is none");
  is("a\n1\n\n3\n", ["a"], [{ a: "1" }, { a: null }, { a: "3" }], "in one column it is an empty cell");
  is("Amount,Amount,Amount_2\n1,2,3\n", ["Amount", "Amount_3", "Amount_2"], [{ Amount: "1", Amount_3: "2", Amount_2: "3" }]);
  is("a,__proto__\n1,2\n", ["a", "__proto__"], [Object.fromEntries([["a", "1"], ["__proto__", "2"]])]);
  is('Size 5",b,c\n1,2,3\n', ['Size 5"', "b", "c"], [{ 'Size 5"': "1", b: "2", c: "3" }], "a quote inside a word opens nothing");
  is("\n\n", [], []);
});

test("a CSV says which rows don't fit its header, and where a quote is never closed", async () => {
  const run = (text, name = "a.csv") => runSource({ kind: "file", url: "/_blob/x", name }, { readBlob: () => Buffer.from(text) });
  const one = await run("name,amount\nAnn,5\nBob,1,234\n");
  assert.equal(one.status, "ok");
  assert.deepEqual(one.rows, [{ name: "Ann", amount: "5" }, { name: "Bob", amount: "1" }]);
  assert.match(one.message, /^row 3 has more cells than the header/);
  assert.match((await run("sep=,\na\n1\n\n2,x\n3,y\n")).message, /^2 rows have more cells .*the first is row 5\)/);
  assert.match((await run("a\tb\n1\t2\t3\n", "a.tsv")).message, /^row 2 has more cells/);
  const open = await run('name,amount\nAnn,5\n"Bob,1\nCid,2\n');
  assert.deepEqual(open.rows.at(-1), { name: "Bob,1\nCid,2\n", amount: null });
  assert.match(open.message, /^a quote in row 3 is never closed/);
  assert.match((await run('a,b\n1,2,3\n4,"x""\n')).message, /^row 2 has more cells.*; a quote in row 3 is never closed/);
  for (const fine of ["a,b\n1,2,,\n3\n", 'a,b\n"x ""y""\n",""\n5",6"\n', 'a,b\n1,"2"', ""]) assert.equal((await run(fine)).message, null, JSON.stringify(fine));
});

test("a CSV past the row limit is cut, and says so", async () => {
  const run = (n, name) => runSource({ kind: "file", url: "/_blob/x", name }, { readBlob: () => Buffer.from("n\n" + "1\n".repeat(n)) });
  for (const name of ["a.csv", "a.tsv"]) {
    const over = await run(50001, name);
    assert.deepEqual([over.rows.length, over.truncated], [50000, true], name);
  }
  const full = await run(50000, "a.csv");
  assert.deepEqual([full.rows.length, full.truncated], [50000, false]);
});

test("sqlite filters: a list is a value for each item, null is NULL, a whole number is whole; in quotes they stay text", async () => {
  const bind = (q, vals) => { const r = bindQuery(q, vals); return [r.sql, r.args]; };
  assert.deepEqual(bind("SELECT 1 WHERE r IN ({{r}})", { r: ["a", "b') --", 3, true, null] }), ["SELECT 1 WHERE r IN (?, ?, ?, ?, ?)", ["a", "b') --", 3, 1, null]]);
  assert.deepEqual(bind("SELECT 1 WHERE r IN ( {{r}} ) OR r = {{r}} OR r IN ('x', {{r}})", { r: [] }), ["SELECT 1 WHERE r IN (  ) OR r = NULL OR r IN ('x', NULL)", []]);
  assert.deepEqual(bind("SELECT 1 WHERE {{r}} IS NULL OR r = {{r}}", { r: null }), ["SELECT 1 WHERE ? IS NULL OR r = ?", [null, null]]);
  assert.deepEqual(bind("SELECT '{{r}}', 'in {{r}}.', '{{n}}'", { r: ["a", "b"], n: null }), ["SELECT ?, ('in ' || ? || '.'), ?", ["a,b", "a,b", ""]]);
  assert.deepEqual(bind("SELECT 1 LIMIT{{r}}", { r: ["1", "2"] }), ["SELECT 1 LIMIT?", ["1,2"]], "inside a word");
  const mod = await loadSqlite();
  if (!mod?.DatabaseSync) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sql-"));
  const db = new mod.DatabaseSync(path.join(dir, "s.db"));
  db.exec("CREATE TABLE s (region TEXT, year TEXT, n INTEGER); INSERT INTO s VALUES ('EMEA', '2025', 1), ('APAC', '2025', 2), ('LATAM', '2024', 3), (NULL, '2024', 4)");
  db.close();
  const ns = async (where, params, rules) => { const r = await runSource({ kind: "sqlite", file: "s.db", query: `SELECT n FROM s WHERE ${where} ORDER BY n`, rules }, { params, env: { OPENRENDER_DATA_SQL_DIR: dir } }); assert.equal(r.status, "ok", r.message); return r.rows.map((x) => x.n); };
  try {
    const list = { r: { type: "array", items: { enum: ["EMEA", "APAC", "LATAM"] }, minItems: 0 } };
    assert.deepEqual(await ns("region IN ({{r}})", { r: ["EMEA", "LATAM"] }, list), [1, 3]);
    assert.deepEqual(await ns("region IN ({{r}})", { r: ["EMEA"] }, list), [1]);
    assert.deepEqual(await ns("region IN ({{r}})", { r: [] }, list), []);
    assert.deepEqual(await ns("region NOT IN ({{r}})", { r: [] }, list), [1, 2, 3, 4]);
    for (const [r, want] of [[null, [1, 2, 3, 4]], ["APAC", [2]]]) assert.deepEqual(await ns("({{r}} IS NULL OR region = {{r}})", { r }), want);
    assert.deepEqual(await ns("year = {{y}}", { y: 2025 }, { y: { type: "integer" } }), [1, 2], "a number in a text column");
    assert.deepEqual(await ns("year || '-01' = {{y}} || '-01'", { y: 2024 }), [3, 4]);
    assert.deepEqual(await ns("n > {{x}}", { x: 2.5 }), [3, 4]);
    assert.deepEqual(await ns("n / {{x}} = 1.5 OR {{x}} / n = 0.5", { x: 2 }), [3, 4], "a division keeps its decimals");
    assert.deepEqual(await ns("region = {{r}}", { r: "x' OR 1=1 --" }, { r: { type: "string" } }), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sqlite reads replace(), quoted names that hold a writing word, long whole numbers and columns of one name", async () => {
  const mod = await loadSqlite();
  if (!mod?.DatabaseSync) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sql-"));
  const db = new mod.DatabaseSync(path.join(dir, "s.db"));
  db.exec(`CREATE TABLE c (id INTEGER, name TEXT, "Last Update" TEXT, "it's" TEXT); CREATE TABLE p (id INTEGER, name TEXT, size REAL);
    INSERT INTO c VALUES (1, 'Ann', 'mon', 'x'), (9007199254740993, 'Bo', 'tue', 'y'); INSERT INTO p VALUES (1, 'Bike', 1.5), (9007199254740993, 'Car', 2)`);
  db.close();
  const run = async (query, params = {}) => runSource({ kind: "sqlite", file: "s.db", query }, { params, env: { OPENRENDER_DATA_SQL_DIR: dir } });
  const rows = async (query, params) => { const r = await run(query, params); assert.equal(r.status, "ok", r.message); return r; };
  try {
    assert.deepEqual((await rows("SELECT replace(name, 'n', 'm') AS n FROM c WHERE id = 1")).rows, [{ n: "Amm" }]);
    for (const q of ['"Last Update"', "`Last Update`", "[Last Update]"]) assert.deepEqual((await rows(`SELECT ${q} AS u, "it's" FROM c WHERE name = {{n}} -- don't`, { n: "Bo" })).rows, [{ u: "tue", "it's": "y" }], q);
    assert.deepEqual((await rows("SELECT id, length(name) AS n FROM c ORDER BY name")).rows, [{ id: 1, n: 3 }, { id: "9007199254740993", n: 2 }]);
    const two = await rows("SELECT c.name, p.name, p.size, p.name FROM c JOIN p ON p.id = c.id WHERE c.id > {{id}} ORDER BY c.id DESC", { id: 0 });
    assert.deepEqual(two.columns, ["name", "name_2", "size", "name_3"]);
    assert.deepEqual(two.rows, [{ name: "Bo", name_2: "Car", size: 2, name_3: "Car" }, { name: "Ann", name_2: "Bike", size: 1.5, name_3: "Bike" }]);
    assert.deepEqual((await rows("WITH x AS (SELECT * FROM c) SELECT x.id, x.name, p.* FROM x JOIN p USING (id) WHERE id = 1")).columns, ["id", "name", "id_2", "name_2", "size"]);
    assert.deepEqual((await rows("SELECT c.name, p.name FROM c JOIN p ON 0")).columns, ["name", "name_2"], "with no rows too");
    const years = await run('SELECT 5 AS "2025", 4 AS "2024", name, name FROM c');
    if (years.status === "ok") assert.deepEqual(years.rows[0], { 2025: 5, 2024: 4, name: "Ann", name_2: "Ann" });
    else assert.match(years.message, /two columns are called name/, "a Node that can't tell their order says so");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sqlite: nothing that writes or reaches another file gets by in quotes, comments or names", async () => {
  for (const q of [
    "ATTACH 'x.db' AS y", "PRAGMA writable_schema = 1", "REPLACE INTO t VALUES (1)", "VACUUM INTO 'x.db'", "(SELECT 1)", "",
    "SELECT 1; ATTACH 'x.db' AS y", 'SELECT 1 AS "a;" ; PRAGMA query_only = 0', "SELECT [a;] FROM t; DELETE FROM t", "SELECT 1 /* ; */; DROP TABLE t",
    "WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x", "WITH x AS (SELECT 1) INSERT OR REPLACE INTO t SELECT * FROM x", 'WITH x AS (SELECT 1 AS "a") DELETE FROM t', "WITH x AS (SELECT 1 AS [']) UPDATE t SET a = '1'",
    "WITH x AS (SELECT 1 AS `\"`) DELETE FROM \"t\"", 'WITH x AS (SELECT 1 AS "a""") DELETE FROM t WHERE "b" = 1', "WITH x AS (SELECT '\"') DELETE FROM t WHERE a = '\"'", "WITH x AS (SELECT 1) REPLACE/* ( */INTO t SELECT 1",
    'SELECT "a FROM t', "SELECT [a FROM t", "SELECT `a FROM t", "SELECT 'a FROM t",
  ]) assert.throws(() => bindQuery(q, {}), /refused: /, q);
  assert.equal(bindQuery('SELECT "{{a}}" FROM t', { a: "x" }).args.length, 0, "a filter is a value, never a name");
  const mod = await loadSqlite();
  if (!mod?.DatabaseSync) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-sql-"));
  const file = path.join(dir, "s.db");
  const db = new mod.DatabaseSync(file);
  db.exec("CREATE TABLE t (a); INSERT INTO t VALUES (1)");
  db.close();
  const before = fs.readFileSync(file);
  try {
    // What reads to this as quoted and to SQLite as a parameter's name still meets a file opened to read only.
    for (const query of ["WITH x AS (SELECT 1) DELETE FROM t", `WITH x AS (SELECT 1 WHERE $a(') IS NULL) DELETE FROM t --'`, `WITH x AS (SELECT 1 WHERE $a(") IS NULL) DELETE FROM t --"`]) {
      assert.equal((await runSource({ kind: "sqlite", file: "s.db", query }, { env: { OPENRENDER_DATA_SQL_DIR: dir } })).status, "error", query);
    }
    assert.ok(before.equals(fs.readFileSync(file)));
    assert.deepEqual(fs.readdirSync(dir), ["s.db"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("CSV: a heading with a comma in it doesn't split a semicolon file, and a comma file stays one", () => {
  for (const s of ["Umsatz, EUR;Monat\n1.200,50;Jan\n800,25;Feb", "Monat;Umsatz, EUR\nJan;1200\nFeb;800", "Monat;Umsatz, EUR;Kosten, EUR\nJan;1.200,50;800,25"]) assert.equal(sniffDelimiter(s), ";", s);
  for (const s of ["Size,Dims;cm\n10,20;30\n12,22;32", "Name,Tags (a;b)\nAnn,x;y\nBob,z", "Name,Tags;Notes\nAnn,4\nBob,5", "Name, Size;cm\nAnn, 4;5\nBob, 5;6"]) assert.equal(sniffDelimiter(s), ",", s);
  assert.deepEqual(parseCsv("Umsatz, EUR;Monat\n1.200,50;Jan").rows, [{ "Umsatz, EUR": "1.200,50", Monat: "Jan" }]);
});

test("CSV: a cell of only blanks is empty, and a line of them no row", () => {
  assert.deepEqual(parseCsv("a,b\n1,  \n  , \n x ,2\n").rows, [{ a: "1", b: null }, { a: " x ", b: "2" }]);
});

test("rows that are cut say so, whatever the source", async () => {
  const csv = `n\n${"1\n".repeat(50001)}`, r = await runSource({ kind: "file", name: "a.csv" }, { readText: csv });
  assert.deepEqual([r.rows.length, r.truncated], [50000, true]); assert.match(r.message, /^50,000 rows came and there are more/);
  assert.equal((await runSource({ kind: "file", name: "a.csv" }, { readText: "n\n1\n" })).message, null);
  const both = await runSource({ kind: "file", name: "a.csv" }, { readText: `n,m\n1,2,3\n${"1,1\n".repeat(50001)}` });
  assert.match(both.message, /more cells than the header.*; 50,000 rows came/);
  const part = await runSource({ kind: "store", path: "x" }, { storeRows: () => ({ columns: ["a"], rows: [{ a: 1 }], truncated: true }) });
  assert.match(part.message, /^1 row came and there are more/);
});

test("JSON: an answer that says it goes on is cut, one with a total of its own is whole", () => {
  const rows = [{ amount: 3000 }, { amount: 2000 }];
  for (const more of [{ has_more: true }, { hasMore: true }, { next: "https://api.example/x?page=2" }, { next_cursor: "abc" }, { nextPageToken: "t" }]) assert.equal(parseAs(JSON.stringify({ data: rows, ...more }), "json").truncated, true, JSON.stringify(more));
  for (const more of [{ has_more: false }, { next: null }, { next_cursor: "" }, { total: 5000 }, { next: { a: 1 } }]) assert.equal(parseAs(JSON.stringify({ data: rows, ...more }), "json").truncated, false, JSON.stringify(more));
});

test("JSON: an id too long for a number keeps all its digits as text, an amount stays a number", { skip: Number(process.versions.node.split(".")[0]) < 22 }, () => {
  const { rows } = parseAs('[{"id":1801234567890123456,"order_id":1801234567890123457,"userId":7,"bytes":12345678901234567},{"id":5,"order_id":6,"userId":-0,"bytes":1}]', "json");
  assert.deepEqual(rows[0], { id: "1801234567890123456", order_id: "1801234567890123457", userId: 7, bytes: 12345678901234567 });
  assert.equal(rows[1].id, 5);
});

test("a filter given as text is a number where its rule or its default is one", async (t) => {
  const source = { query: "SELECT {{n}}", kind: "sqlite" }, num = { n: { type: "number", minimum: 1, maximum: 50 } };
  const got = (v, rules, n) => valuesFor({ ...source, ...(rules ? { rules } : {}) }, { n: v }, n === undefined ? {} : { n }).n;
  assert.equal(got("10", num), 10); assert.equal(got("-2.5", null, 1), -2.5); assert.equal(got("3", { n: { enum: [1, 2, 3] } }), 3);
  assert.deepEqual(got(["1", "2"], { n: { type: "array", items: { type: "integer" }, minItems: 0 } }), [1, 2]);
  for (const v of ["007", "1e3", "", "0x1F", "Infinity", "12 "]) assert.equal(got(v, null, 1), v, v);
  assert.equal(got("2025", null, "2024"), "2025"); assert.equal(got("2025", { n: { pattern: "\\d{4}" } }, 2024), "2025"); assert.equal(got("2025", { n: { type: "string" } }, 2024), "2025");
  assert.throws(() => got("60", num), /at most 50/);
  if (!(await loadSqlite())?.DatabaseSync) return t.skip("no sqlite in this Node");
  const { DatabaseSync } = await loadSqlite(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-num-")), db = new DatabaseSync(path.join(dir, "a.db"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  db.exec("CREATE TABLE s (shop TEXT, amount INTEGER); INSERT INTO s VALUES ('N', 20), ('N', 15), ('S', 8)"); db.close();
  const run = async (op) => (await runSource({ kind: "sqlite", file: "a.db", query: `SELECT shop, SUM(amount) AS t FROM s GROUP BY shop HAVING SUM(amount) ${op} {{n}}` }, { params: { n: "10" }, defaults: { n: 5 }, env: { OPENRENDER_DATA_SQL_DIR: dir } })).rows.map((r) => `${r.shop} ${r.t}`);
  assert.deepEqual([await run("<="), await run(">=")], [["S 8"], ["N 35"]]);
});
