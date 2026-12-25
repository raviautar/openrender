// Dashboards over HTTP: create (dashboard as an alias of data), writes all or none with deep merges and deletes,
// files uploaded and run as sources, saved rows (each viewer's own under users/me), the pencil keeping an agent's
// change to other words, versions and restore, the report an open page sends and the wait for it, events.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";
import { preparePage, pencilEdits, outerOf, sourceRight, plainError } from "../viewer/dash-html.js";
import { noteChanged } from "../viewer/ui.js";

let S, id;
const api = async (method, p, body, type) => {
  const res = await fetch(S.url + p, { method, headers: body != null ? { "content-type": type || "application/json" } : {}, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
const write = (writes, extra = {}) => api("POST", `/api/artifacts/${id}/dash/write`, { writes, ...extra });

before(async () => {
  S = await startServer({ watch: false, browser: null });
  const r = await api("POST", "/api/artifacts", { type: "dashboard" });
  assert.equal(r.status, 201);
  assert.equal(r.data.type, "data");
  assert.equal(r.data.title, "Untitled dashboard");
  id = r.data.id;
});
after(() => S.stop());

test("a new dashboard has its starter page and no datasets", async () => {
  const d = (await api("GET", `/api/artifacts/${id}/dash`)).data;
  assert.equal(d.meta.title, "Untitled dashboard");
  assert.deepEqual(d.datasets, {});
  assert.match(d.files["index.html"], /dash-one-writer/);
  assert.equal(d.user, "you");
  const a2 = await api("POST", "/api/artifacts", { type: "data", title: "Second" });
  assert.equal(a2.data.type, "data");
});

test("writes are all or none; update merges at every depth; __delete__ removes a key; set replaces; delete removes", async () => {
  const bad = await write([
    { op: "set", path: "dash/params", data: { region: "EMEA" } },
    { op: "set", path: "datasets/bad id!", data: { title: "x", source: { kind: "file" } } },
  ]);
  assert.equal(bad.status, 400);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash`)).data.params.region, undefined, "nothing of a refused batch is written");
  assert.equal((await write([{ op: "set", path: "datasets/x", data: { title: "x", source: { kind: "carrier-pigeon" } } }])).status, 400);
  assert.equal((await write([{ op: "set", path: "nowhere/x", data: {} }])).status, 400);

  const ok = await write([
    { op: "set", path: "dash/meta", data: { title: "Sales", lang: "en" } },
    { op: "set", path: "dash/params", data: { region: "EMEA", n: 5 } },
    { op: "set", path: "dash/look", data: { system: { name: "Iris" }, tweaks: { font: "System", corners: 4 } } },
  ], { as: "agent", name: "Test agent" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.paths, ["dash/meta", "dash/params", "dash/look"]);
  assert.equal((await api("GET", `/api/artifacts/${id}`)).data.title, "Sales", "dash/meta's title is the artifact's title");

  await write([{ op: "update", path: "dash/look", data: { tweaks: { corners: 12, font: { __delete__: true } } } }]);
  const look = (await api("GET", `/api/artifacts/${id}/dash`)).data.look;
  assert.deepEqual(look, { system: { name: "Iris" }, tweaks: { corners: 12 } });
  await write([{ op: "set", path: "dash/look", data: { system: { name: "Sky" } } }]);
  assert.deepEqual((await api("GET", `/api/artifacts/${id}/dash`)).data.look, { system: { name: "Sky" } });
  await write([{ op: "delete", path: "dash/look" }]);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash`)).data.look, null);
  assert.equal((await write([{ op: "set", path: "dash/params", data: { region: { nested: true } } }])).status, 400, "a filter default is a plain value");
});

test("a file uploaded, a dataset naming it, its rows; a draft source or text tested; CSV download", async () => {
  const up = await api("POST", `/api/artifacts/${id}/dash/upload?name=sales.csv`, "region;amount\nEMEA;10\nAPAC;5\n", "application/octet-stream");
  assert.equal(up.status, 201);
  assert.match(up.data.url, /^\/_blob\/[0-9a-f]{32}$/);
  assert.equal(up.data.format, "csv");
  const w = await write([{ op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "file", url: up.data.url, name: "sales.csv", format: "csv" } } }], { as: "agent", name: "Test agent" });
  assert.equal(w.status, 200);
  const ds = (await api("GET", `/api/artifacts/${id}/dash`)).data.datasets.sales;
  assert.equal(ds.updated.by, "Test agent");
  const r = (await api("GET", `/api/artifacts/${id}/dash/source/sales`)).data;
  assert.equal(r.status, "ok");
  assert.deepEqual(r.rows, [{ region: "EMEA", amount: "10" }, { region: "APAC", amount: "5" }]);
  const t = (await api("POST", `/api/artifacts/${id}/dash/source/sales`, { text: "region,amount\nX,1\n" })).data;
  assert.deepEqual(t.rows, [{ region: "X", amount: "1" }]);
  const csv = await fetch(`${S.url}/api/artifacts/${id}/dash/source/sales?format=csv`);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.equal(await csv.text(), "region,amount\nEMEA,10\nAPAC,5\n");
  const blob = await fetch(`${S.url}/a/${id}${up.data.url}`);
  assert.equal(blob.status, 200);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash/source/nope`)).data.status, "missing");
});

test("a live source saved over by hand keeps the earlier one for Restore; filters are checked before it runs", async () => {
  await write([{ op: "set", path: "datasets/live", data: { title: "Live", source: { kind: "url", url: "http://127.0.0.1:9/a?r={{region}}", rules: { region: { enum: ["EMEA", "APAC"] } } } } }], { as: "agent", name: "Test agent" });
  const r = (await api("POST", `/api/artifacts/${id}/dash/source/live`, { params: { region: "Mars" } })).data;
  assert.equal(r.status, "error");
  assert.match(r.message, /refused: region: "Mars" is not one of/);
  await write([{ op: "update", path: "datasets/live", data: { source: { url: "http://127.0.0.1:9/b?r={{region}}" } } }]);
  const ds = (await api("GET", `/api/artifacts/${id}/dash`)).data.datasets.live;
  assert.equal(ds.updated.by, "You");
  assert.equal(ds.earlier.length, 1);
  assert.match(ds.earlier[0].source.url, /\/a\?/);
});

test("an add sent twice with one mark is one row, also when the row was changed in between", async () => {
  const add = (more) => api("POST", `/api/artifacts/${id}/dash/rows`, { op: "add", path: "twice", data: { n: 1 }, once: "a1b2c3d4e5f60718", ...more });
  const a = await add();
  await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "update", path: a.data.path, data: { done: true } });
  const b = await add(), c = await add({ once: "a1b2c3d4e5f60719" }), d = await add({ once: "../../x" });
  assert.deepEqual([a, b, c, d].map((r) => r.status), [200, 200, 200, 200]);
  assert.equal(b.data.id, a.data.id);
  assert.equal(b.data.path, a.data.path);
  assert.ok(b.data.seq >= a.data.seq);
  assert.equal(new Set([a, b, c, d].map((r) => r.data.id)).size, 3);
  assert.equal((await add({ path: "../.." })).status, 400);
  const dir = path.join(S.dataDir, "artifacts", id, "project", "rows", "data", "twice");
  assert.equal(fs.readdirSync(dir).length, 3);
});

test("saved rows: add to a collection, set a document, each viewer's own under users/me, others' refused", async () => {
  const add = await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "add", path: "notes", data: { text: "first" } });
  assert.equal(add.status, 200, JSON.stringify(add.data));
  assert.match(add.data.path, /^data\/notes\/[\w-]+$/);
  await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "set", path: "data/notes/fixed", data: { text: "second" } });
  await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "set", path: "users/me/prefs/theme", data: { dark: true } });
  const other = await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "set", path: "users/someone/prefs/theme", data: { dark: false } });
  assert.equal(other.status, 403);
  assert.equal((await api("POST", `/api/artifacts/${id}/dash/rows`, { op: "add", path: "notes/fixed", data: {} })).status, 400, "add takes a collection");
  await write([{ op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }, { op: "set", path: "datasets/mine", data: { title: "Mine", source: { kind: "store", path: "users/me/prefs" } } }]);
  const notes = (await api("GET", `/api/artifacts/${id}/dash/source/notes`)).data;
  assert.deepEqual(notes.rows.map((r) => r.text).sort(), ["first", "second"]);
  const mine = (await api("GET", `/api/artifacts/${id}/dash/source/mine`)).data;
  assert.deepEqual(mine.rows, [{ id: "theme", dark: true }]);
  assert.ok(fs.existsSync(path.join(S.dataDir, "artifacts", id, "project", "rows", "data", "users", "you", "prefs", "theme.json")));
});

test("the pencil: a hand edit placed by the words it replaced, an agent's edit elsewhere kept, drawings refused", async () => {
  const html = `<h1 id="t">Sales</h1>\n<p id="l">Up this week.</p>\n<div data-draw="chart"><p>drawn</p></div>`;
  await write([{ op: "set", path: "files/index.html", data: { text: html } }], { as: "agent", name: "Test agent" });
  const prep = preparePage(html, { "index.html": html });
  assert.match(prep.html, /<h1 id="t" data-oa-n="0">/);
  const h1old = outerOf(html, 0);
  // the agent changes the lede after the page showed it
  await write([{ op: "set", path: "files/index.html", data: { text: html.replace("Up this week.", "Up 4% this week.") } }], { as: "agent", name: "Test agent" });
  const r = await api("POST", `/api/artifacts/${id}/dash/pencil`, { edits: [{ n: 0, old: h1old, inner: "Sales <b>2026</b>" }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const text = (await api("GET", `/api/artifacts/${id}/dash`)).data.files["index.html"];
  assert.match(text, /<h1 id="t">Sales <b>2026<\/b><\/h1>/);
  assert.match(text, /Up 4% this week\./, "the agent's edit is kept");
  const drawn = outerOf(text, 4);
  const no = await api("POST", `/api/artifacts/${id}/dash/pencil`, { edits: [{ n: 4, old: drawn, inner: "mine" }] });
  assert.equal(no.status, 409);
  assert.match(no.data.error, /drawing/);
  const gone = await api("POST", `/api/artifacts/${id}/dash/pencil`, { edits: [{ n: 0, old: "<h1 id=\"t\">Not there</h1>", inner: "x" }] });
  assert.equal(gone.status, 409);
  assert.throws(() => pencilEdits(text, [{ n: 1, old: outerOf(text, 1), inner: "<script>x</script>" }]));
});

test("what the page drops and keeps: own files inlined, foreign scripts, modules, on-attributes and iframes dropped", () => {
  const html = `<script src="app.js"></script><link rel="stylesheet" href="style.css"><script src="https://cdn.example/x.js"></script><script type="module">x()</script><iframe src="x"></iframe><button onclick="steal()">Go</button><a href="javascript:alert(1)">x</a>`;
  const p = preparePage(html, { "index.html": html, "app.js": "dash.draw('x', () => {});", "style.css": "h1{color:red}" });
  assert.match(p.html, /<script data-oa-n="0" data-oa-file="app.js">\ndash\.draw/);
  assert.match(p.html, /<style data-oa-n="1" data-oa-file="style.css">\nh1\{color:red\}/);
  assert.doesNotMatch(p.html, /cdn\.example|type="module"|<iframe|onclick|javascript:/);
  assert.ok(p.dropped.length >= 3, JSON.stringify(p.dropped));
});

test("versions: one a minute with every author named; an older one read whole; restore keeps the one before", async () => {
  const before = (await api("GET", `/api/artifacts/${id}/dash/versions`)).data;
  assert.ok(before.length >= 1);
  assert.ok(before[0].authors.some((a) => a.name === "Test agent") && before[0].authors.some((a) => a.name === "You"));
  // make the newest look older than a minute so the next write starts a new version
  const idx = path.join(S.dataDir, "artifacts", id, ".dash-history", "index.json");
  const list = JSON.parse(fs.readFileSync(idx, "utf8"));
  list.at(-1).startedAt = list.at(-1).at = new Date(Date.now() - 120000).toISOString();
  fs.writeFileSync(idx, JSON.stringify(list));
  await write([{ op: "set", path: "dash/meta", data: { title: "Sales v2" } }], { as: "agent", name: "Test agent" });
  const vs = (await api("GET", `/api/artifacts/${id}/dash/versions`)).data;
  assert.equal(vs.length, before.length + 1);
  const old = (await api("GET", `/api/artifacts/${id}/dash/versions/${vs[1].id}`)).data;
  assert.equal(old.docs.meta.title, "Sales");
  const r = await api("POST", `/api/artifacts/${id}/dash/versions/${vs[1].id}/restore`, {});
  assert.equal(r.status, 200);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash`)).data.meta.title, "Sales");
  const after = (await api("GET", `/api/artifacts/${id}/dash/versions`)).data;
  assert.equal(after[0].restoredFrom, vs[1].id);
});

test("the report: nobody open, then a page says hello and reports after the agent's write; the wait returns it", async () => {
  const none = (await api("GET", `/api/artifacts/${id}/dash/report?wait=0`)).data;
  assert.equal(none.open, false);
  const w = await write([{ op: "set", path: "dash/meta", data: { title: "Sales" } }], { as: "agent", name: "Test agent" });
  await api("POST", `/api/artifacts/${id}/dash/report`, { hello: true });
  const waiting = api("GET", `/api/artifacts/${id}/dash/report?wait=5`);
  await new Promise((r) => setTimeout(r, 150));
  await api("POST", `/api/artifacts/${id}/dash/report`, { check: { state: "checking", page: [] }, seq: w.data.seq });
  await api("POST", `/api/artifacts/${id}/dash/report`, { check: { state: "failed", page: [{ what: "boom", where: "#chart" }] }, runs: { sources: {} }, page: { html: "<h1>Sales</h1>" }, seq: w.data.seq });
  const r = (await waiting).data;
  assert.equal(r.fresh, true);
  assert.equal(r.open, true);
  assert.equal(r.check.state, "failed");
  assert.equal(r.check.page[0].where, "#chart");
  assert.equal(r.page.html, "<h1>Sales</h1>");
});

test("a dashboard deleted while its report is waited for: the wait is refused, and the server stays up", async () => {
  const gone = (await api("POST", "/api/artifacts", { type: "dashboard" })).data.id;
  const waiting = api("GET", `/api/artifacts/${gone}/dash/report?wait=1`);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await api("DELETE", `/api/artifacts/${gone}`)).status, 200);
  const r = await waiting;
  assert.equal(r.status, 404);
  assert.match(r.data.error, /no artifact/);
  // a wait that was answered is over: nothing reads the dashboard again when the browser is done with it
  const other = (await api("POST", "/api/artifacts", { type: "dashboard" })).data.id, stop = new AbortController();
  await S.app.dash.waitReport(other, { ms: 20, signal: stop.signal });
  await api("DELETE", `/api/artifacts/${other}`);
  assert.doesNotThrow(() => stop.abort());
});

test("a write reaches every open page as a changed event with the paths and the writer's client", async () => {
  const { events } = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "changed" && e.id === id), 3000);
  await new Promise((r) => setTimeout(r, 100));
  await write([{ op: "update", path: "dash/meta", data: { lang: "nl" } }], { client: "page-abc" });
  const ev = (await events).find((e) => e.type === "changed" && e.id === id);
  assert.equal(ev.path, "project/dash");
  assert.deepEqual(ev.paths, ["dash/meta"]);
  assert.equal(ev.client, "page-abc");
});

test("a pulled canvas or another type isn't a dashboard", async () => {
  const sheet = (await api("POST", "/api/artifacts", { type: "sheet" })).data;
  const r = await api("GET", `/api/artifacts/${sheet.id}/dash`);
  assert.equal(r.status, 400);
  assert.match(r.data.error, /dashboards/);
});

test("sources the page never reads still load when asked, and a refused one says why", async () => {
  await write([
    { op: "set", path: "datasets/local", data: { title: "Local", source: { kind: "url", url: "http://127.0.0.1:4321/api/artifacts" } } },
    { op: "set", path: "datasets/wipe", data: { title: "Wipe", source: { kind: "sqlite", file: "races.db", query: "DELETE FROM races" } } },
    { op: "set", path: "datasets/escape", data: { title: "Escape", source: { kind: "sqlite", file: "../../data/x.db", query: "SELECT 1" } } },
  ]);
  const got = {};
  for (const ds of ["local", "wipe", "escape"]) got[ds] = (await api("GET", `/api/artifacts/${id}/dash/source/${ds}`)).data;
  for (const [k, v] of Object.entries(got)) { assert.equal(v.status, "error", k); assert.ok(v.message, k); }
  assert.match(got.local.message, /private or local/);
  assert.match(got.wipe.message, /refused/);
  assert.match(plainError(got.local.message), /^Not allowed: 127\.0\.0\.1 is a private or local address .*\.$/);
  assert.match(plainError(got.wipe.message), /^Not allowed: /);
});

test("the Sources list: Failed for a source that didn't load, loading before it has, else age or rows", () => {
  const ago = (iso) => (iso ? "5m ago" : "");
  const file = { source: { kind: "file" }, updated: { at: "2026-12-11T10:00:00Z" } };
  const live = { source: { kind: "url" }, updated: { at: "2026-12-11T10:00:00Z" } };
  assert.deepEqual(sourceRight(live, undefined, ago), { loading: true, text: "…" }, "never read: not shown as healthy");
  assert.deepEqual(sourceRight(live, { status: "loading" }, ago), { loading: true, text: "…" });
  assert.deepEqual(sourceRight(live, { status: "error", message: "refused: x" }, ago), { failed: true, text: "Failed" });
  assert.deepEqual(sourceRight(file, { status: "error", message: "gone" }, ago), { failed: true, text: "Failed" });
  assert.deepEqual(sourceRight(file, { status: "missing" }, ago), { failed: true, text: "Failed" });
  assert.deepEqual(sourceRight(file, { status: "ok", rows: [{}] }, ago), { text: "5m ago" });
  assert.deepEqual(sourceRight(live, { status: "ok", rows: [{}, {}] }, ago), { text: "2 rows" });
  assert.deepEqual(sourceRight(live, { status: "ok", rows: [{}] }, ago), { text: "1 row" });
  assert.equal(plainError("couldn't reach x.example: ENOTFOUND"), "Didn't load: couldn't reach x.example: ENOTFOUND.");
  assert.equal(plainError(""), "Didn't load.");
  assert.equal(plainError("refused: only SELECT and WITH queries, not DELETE"), "Not allowed: only SELECT and WITH queries, not DELETE.");
});

test("Updated follows live changes: a write bumps the artifact, and the page's copy moves on every change event", async () => {
  const before = (await api("GET", `/api/artifacts/${id}`)).data.updatedAt;
  await new Promise((res) => setTimeout(res, 15));
  await write([{ op: "update", path: "dash/meta", data: { lang: "en" } }]);
  const after = (await api("GET", `/api/artifacts/${id}`)).data.updatedAt;
  assert.ok(after > before, `${after} > ${before}`);
  const A = { id: "x", updatedAt: "2026-12-11T10:00:00.000Z" };
  const same = A;
  const now = new Date("2026-12-11T10:06:00.000Z");
  assert.equal(noteChanged(A, { type: "changed", id: "x", path: "project/dash" }, now), true);
  assert.equal(same.updatedAt, "2026-12-11T10:06:00.000Z", "changed in place, so every module holding A sees it");
  assert.equal(noteChanged(A, { type: "changed", id: "y", path: "project/dash" }, new Date("2026-12-11T11:00:00Z")), false, "another artifact");
  assert.equal(noteChanged(A, { type: "changed", id: "x", path: "artifact.json" }, new Date("2026-12-11T11:00:00Z")), false, "artifact.json brings its own time");
  assert.equal(noteChanged(A, { type: "comments", id: "x" }, new Date("2026-12-11T11:00:00Z")), false);
  assert.equal(noteChanged(A, { type: "changed", id: "x", path: "doc/t1.md" }, new Date("2026-12-11T10:01:00Z")), false, "never moves back");
  assert.equal(A.updatedAt, "2026-12-11T10:06:00.000Z");
});

// ---------- dashboards of their own, for what happens over minutes and versions

const board = async (title = "T") => {
  const bid = (await api("POST", "/api/artifacts", { type: "data", title })).data.id, b = `/api/artifacts/${bid}/dash`;
  const history = path.join(S.dataDir, "artifacts", bid, ".dash-history", "index.json");
  return {
    id: bid, project: path.join(S.dataDir, "artifacts", bid, "project"),
    write: (writes, extra = {}) => api("POST", `${b}/write`, { writes, ...extra }),
    get: async () => (await api("GET", b)).data,
    run: async (ds, body = {}) => (await api("POST", `${b}/source/${ds}`, body)).data,
    rows: (body) => api("POST", `${b}/rows`, body),
    versions: async () => (await api("GET", `${b}/versions`)).data,
    version: async (v) => (await api("GET", `${b}/versions/${v}`)).data,
    restore: (v) => api("POST", `${b}/versions/${v}/restore`, {}),
    post: (p, body) => api("POST", `${b}/${p}`, body),
    // the last version began, and was last written to, that many seconds earlier
    age(began, wrote = began) {
      const list = JSON.parse(fs.readFileSync(history, "utf8")), v = list.at(-1);
      v.startedAt = new Date(Date.parse(v.startedAt) - began * 1000).toISOString();
      v.at = new Date(Date.parse(v.at) - wrote * 1000).toISOString();
      fs.writeFileSync(history, JSON.stringify(list));
    },
  };
};
const PAGE = (text) => ({ op: "set", path: "files/index.html", data: { text } });
const AS = { as: "agent", name: "Test agent" };

test("an earlier version and a draft run their sources with their own filter defaults", async () => {
  const b = await board();
  const sheet = (await api("POST", "/api/artifacts", { type: "sheet", title: "Figures" })).data.id;
  await api("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["amount"], [100]] }, { op: "cells.set", at: "C1", values: [["amount"], [999]] }] });
  const params = (col) => ({ op: "set", path: "dash/params", data: { col } });
  await b.write([params("A"), { op: "set", path: "datasets/s", data: { title: "S", source: { kind: "sheet", artifact: sheet, range: "{{col}}1:{{col}}2" } } }, PAGE("<h1>a</h1>")]);
  b.age(120);
  await b.write([params("C")]);
  const old = (await b.versions()).at(-1).id;
  assert.deepEqual((await b.run("s")).rows, [{ amount: 999 }]);
  assert.deepEqual((await b.run("s", { from: old })).rows, [{ amount: 100 }]);
  assert.deepEqual((await b.run("s", { from: old, params: { col: "C" } })).rows, [{ amount: 999 }], "a filter the person set still wins");
  const draft = (await b.post("drafts", { kind: "dashboard" })).data.id;
  assert.deepEqual((await b.run("s", { from: `draft:${draft}` })).rows, [{ amount: 999 }], "a draft with no defaults of its own has the dashboard's");
  await b.write([{ ...params("A"), path: `drafts/${draft}/dash/params` }], AS);
  assert.deepEqual((await b.run("s", { from: `draft:${draft}` })).rows, [{ amount: 100 }]);
});

test("a document whose file is half written: nothing writes over it unseen, its version keeps what it held, and a restore brings that back", async () => {
  const b = await board("Odd"), at = (p) => path.join(b.project, p);
  const sales = { title: "Sales", source: { kind: "store", path: "sales" } };
  await b.write([{ op: "set", path: "dash/params", data: { region: "EMEA", month: "2026-01" } }, { op: "set", path: "datasets/sales", data: sales }, { op: "set", path: "dash/meta", data: { title: "Odd", lang: "de" } }, PAGE("<h1>v1</h1>")]);
  const v1 = (await b.versions())[0].id, whole = (await b.get()).datasets.sales;
  b.age(120);
  const cut = { "dash/params.json": '{"region": "EMEA", "mon', "datasets/sales.json": '{"title": "Sales", "sou', "dash/meta.json": '{"title": "Odd", "la' };
  for (const [f, text] of Object.entries(cut)) fs.writeFileSync(at(f), text);
  const same = () => { for (const [f, text] of Object.entries(cut)) assert.equal(fs.readFileSync(at(f), "utf8"), text, f); };
  const d = await b.get();
  assert.deepEqual(Object.keys(d.broken).sort(), ["dash/meta", "dash/params", "datasets/sales"]);
  assert.match(d.broken["dash/params"].why, /isn't valid JSON/);
  assert.equal(d.bases["dash/params"], undefined);
  // one filter, a source's title, the dashboard's name: none of them empties the rest
  for (const w of [{ op: "update", path: "dash/params", data: { region: "APAC" } }, { op: "set", path: "dash/params", data: { region: "APAC" }, base: "none" }, { op: "set", path: "dash/params", data: {} }, { op: "update", path: "datasets/sales", data: { title: "S" } }]) {
    const r = await b.write([w, PAGE("<h1>no</h1>")]);
    assert.equal(r.status, 409);
    assert.match(r.data.error, /Nothing was written: .* is there but can't be read/);
  }
  assert.equal((await api("PATCH", `/api/artifacts/${b.id}`, { title: "New name" })).status, 200);
  same();
  const run = await b.run("sales");
  assert.equal(run.status, "error");
  assert.match(run.message, /datasets\/sales can't be read/);
  // the page itself can still be written, and the version before holds the source as it was
  assert.equal((await b.write([PAGE("<h1>v2</h1>")])).status, 200);
  same();
  const old = (await b.version(v1)).docs;
  assert.deepEqual([old.datasets.sales, old.params], [whole, { region: "EMEA", month: "2026-01" }]);
  assert.equal(old.broken["datasets/sales"].text, cut["datasets/sales.json"]);
  // an agent that read it puts it right, and what the file held is kept
  const r = await b.write([{ op: "set", path: "dash/params", data: { region: "APAC" }, base: d.broken["dash/params"].base }], AS);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(S.app.store.keptFiles(b.id).some((k) => k.path === "project/dash/params.json"));
  assert.equal((await b.restore(v1)).status, 200);
  const back = await b.get();
  assert.deepEqual([back.datasets.sales, back.params, back.meta.lang, back.broken], [whole, { region: "EMEA", month: "2026-01" }, "de", {}]);
});

test("a half-written file of a draft or a saved row: Save, Discard and an update lose nothing of it", async () => {
  const b = await board();
  const id = (await b.post("drafts", { kind: "dashboard" })).data.id, f = path.join(b.project, "drafts", id, "datasets", "s.json");
  await b.write([{ ...PAGE("<p>x</p>"), path: `drafts/${id}/files/index.html` }, { op: "set", path: `drafts/${id}/datasets/s`, data: { title: "S", source: { kind: "store", path: "s" } } }], AS);
  fs.writeFileSync(f, '{"title": "S", "so');
  const no = await b.post(`drafts/${id}/save`, {});
  assert.equal(no.status, 409);
  assert.match(no.data.error, /drafts\/\w+\/datasets\/s is there but can't be read/);
  await b.post(`drafts/${id}/discard`, {});
  assert.equal((await b.post(`drafts/${id}/restore`, {})).status, 200);
  assert.equal(fs.readFileSync(f, "utf8"), '{"title": "S", "so');
  await b.rows({ op: "set", path: "notes/x", data: { text: "long words" } });
  const row = path.join(b.project, "rows", "data", "notes", "x.json");
  fs.writeFileSync(row, '{"text": "long wor');
  assert.equal((await b.rows({ op: "update", path: "notes/x", data: { done: true } })).status, 409);
  assert.equal(fs.readFileSync(row, "utf8"), '{"text": "long wor');
});

test("restoring a version from before a rename brings its name back everywhere, and the next write renames nothing", async () => {
  const b = await board("Old name"), title = async () => (await api("GET", `/api/artifacts/${b.id}`)).data.title;
  await b.write([PAGE("<h1>a</h1>")]);
  const first = (await b.versions())[0].id;
  b.age(120);
  await b.write([PAGE("<h1>b</h1>")]);
  await api("PATCH", `/api/artifacts/${b.id}`, { title: "New name" });
  const { events } = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "renamed" && e.id === b.id), 3000);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await b.restore(first)).status, 200);
  assert.deepEqual([await title(), (await b.get()).meta.title], ["Old name", "Old name"]);
  assert.equal((await events).find((e) => e.type === "renamed" && e.id === b.id)?.title, "Old name");
  await api("PATCH", `/api/artifacts/${b.id}`, { title: "Newest name" });
  await b.write([{ op: "update", path: "dash/meta", data: { lang: "de" } }], AS);
  assert.equal(await title(), "Newest name");
});

test("a look linked to a design system is checked, and keeps the system's colours for when the system is gone", async () => {
  const system = async (ink) => {
    const { id: sid } = (await api("POST", "/api/artifacts", { type: "design-system", title: "Harbour" })).data;
    await api("POST", `/api/artifacts/${sid}/ds/files`, { files: { "tokens.json": JSON.stringify({ color: { themes: [{ id: "light" }], tokens: [{ name: "ink", value: ink }, { name: "paper", value: "#ffe9c7" }] }, radius: { tokens: [{ name: "radius-md", value: 12 }] } }) } });
    return sid;
  };
  const sid = await system("#7a1f1f"), b = await board();
  const set = (data) => b.write([{ op: "set", path: "dash/look", data }], AS);
  const live = async () => (await api("GET", `/api/artifacts/${sid}/ds/look`)).data;
  for (const no of ["nope", b.id, 7]) {
    const r = await set({ system: { name: "X", designSystem: no } });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /there is no design system/);
  }
  assert.equal((await b.get()).look, null);
  assert.equal((await set({ system: { name: "H", designSystem: sid }, tweaks: { textSize: 16 } })).status, 200);
  // (with the number of today's look: LOOK_NOW, viewer/dash-looks.js)
  const was = await live(), linked = (look) => ({ ...look, system: { ...look.system, look: 2 } });
  assert.equal(was.corners, 12);
  assert.deepEqual((await b.get()).look, { ...linked(was), tweaks: { textSize: 16 } });
  // as the system is at the write, whatever the write says
  await api("POST", `/api/artifacts/${sid}/ds/files`, { files: { "tokens.json": JSON.stringify({ color: { themes: [{ id: "light" }], tokens: [{ name: "ink", value: "#103050" }] } }) } });
  await set({ ...was, light: { text: "#ffffff" } });
  const now = await live();
  assert.notDeepEqual(now, was);
  assert.deepEqual((await b.get()).look, linked(now));
  // the system gone: a tweak still goes in, the colours stay, and a set that names only the link keeps them
  await api("DELETE", `/api/artifacts/${sid}`);
  assert.equal((await b.write([{ op: "update", path: "dash/look", data: { tweaks: { corners: 4 } } }])).status, 200);
  assert.equal((await set({ system: now.system, tweaks: { corners: 4 } })).status, 200);
  assert.deepEqual((await b.get()).look, { ...now, tweaks: { corners: 4 } });
});

test("saved rows: all of them up to what a source gives, then the newest; a row with an id field of its own is found by its real one", async () => {
  const b = await board(), dir = path.join(b.project, "rows", "data", "notes");
  await b.write([{ op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }]);
  fs.mkdirSync(dir, { recursive: true });
  const then = Date.now() - 1e6;
  for (let i = 0; i < 1000; i++) fs.writeFileSync(path.join(dir, `${(then + i).toString(36)}-aaaaaa.json`), JSON.stringify({ n: i }));
  const added = (await b.rows({ op: "add", path: "notes", data: { n: "newest", id: "INV-1" } })).data.id;
  await b.rows({ op: "set", path: "notes/target", data: { n: "named" } });
  const all = await b.run("notes");
  assert.equal(all.rows.length, 1002);
  assert.equal(all.truncated, false);
  assert.deepEqual(all.rows.find((r) => r.n === "newest"), { id: added, n: "newest", _id: "INV-1" });
  assert.deepEqual(all.columns, ["id", "n", "_id"]);
  // past the most a source gives: the oldest added go, and it says so
  const { openDash } = await import("../lib/dash.mjs");
  const few = await openDash({ store: S.app.store, maxRows: 3 }).run(b.id, "notes");
  assert.deepEqual(few.rows.map((r) => r.n), [999, "newest", "named"]);
  assert.equal(few.truncated, true);
  await b.rows({ op: "delete", path: `notes/${all.rows.find((r) => r.n === "newest").id}` });
  assert.equal((await b.run("notes")).rows.length, 1001);
});

test("a person's own saved rows are still theirs after they change their name, whatever the two names; an agent's aren't", async () => {
  const dir = fs.mkdtempSync(path.join(S.dataDir, "rows-")), kept = [];
  const { openDash } = await import("../lib/dash.mjs");
  const person = { name: "Ann Lee", kind: "person" };
  const store = { get: () => ({ id: "x", type: "data", title: "T" }), rootOf: () => dir, noteWrite() {}, touch() {}, keepFile: (id, rel) => kept.push([rel, fs.readFileSync(path.join(dir, rel), "utf8")]) };
  const dash = openDash({ store, user: person });
  dash.write("x", [{ op: "set", path: "datasets/mine", data: { title: "Mine", source: { kind: "store", path: "users/me/notes" } } }]);
  const save = (doc, text, who) => dash.rowWrite("x", { path: `users/me/notes/${doc}`, data: { text } }, who);
  const rows = async () => (await dash.run("x", "mine")).rows.map((r) => `${r.id} ${r.text}`);
  save("a", "first");
  save("b", "second");
  save("z", "an agent's", { name: "Writer", kind: "agent" });
  person.name = "Robin";
  assert.deepEqual(await rows(), ["a first", "b second"]);
  save("c", "third");
  person.name = "Ann Lee";
  assert.deepEqual(await rows(), ["a first", "b second", "c third"]);
  // one row saved under both names: today's shows, and the other is kept
  fs.writeFileSync(path.join(dir, "project/rows/data/users/robin/notes/c.json"), '{"text": "third"}');
  fs.mkdirSync(path.join(dir, "project/rows/data/users/ann-lee/notes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "project/rows/data/users/ann-lee/notes/c.json"), '{"text": "third, again"}');
  assert.deepEqual(await rows(), ["a first", "b second", "c third, again"]);
  save("d", "fourth");
  assert.deepEqual(await rows(), ["a first", "b second", "c third, again", "d fourth"]);
  assert.deepEqual(kept, [["project/rows/data/users/robin/notes/c.json", '{"text": "third"}']]);
});

test("a spreadsheet file is refused as an upload, with what to do instead", async () => {
  const b = await board();
  const up = (name, buf) => api("POST", `/api/artifacts/${b.id}/dash/upload?name=${name}`, buf, "application/octet-stream");
  for (const [name, head] of [["book.xlsx", "504b0304"], ["old.xls", "d0cf11e0a1b11ae1"]]) {
    const r = await up(name, Buffer.concat([Buffer.from(head, "hex"), Buffer.alloc(60, 7)]));
    assert.equal(r.status, 400);
    assert.match(r.data.error, /is a spreadsheet file.*CSV.*"kind": "sheet"/);
  }
  assert.equal((await up("a.csv", "PK,n\n1,2\n")).status, 201);
});
