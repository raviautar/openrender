// Dashboard formats and drafts over HTTP and MCP: a format picked makes a draft (replacing the person's earlier one),
// the agent writes under drafts/<id>/ (no version, nobody else sees it), a write to the draft's head or to a draft
// that is gone is refused, Save makes the draft the page in one version naming everyone who wrote it, Discard drops
// it, a remix of an earlier version starts as that version's page, and the report says which version it describes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT, collectEvents } from "./helpers.mjs";
import { openDash, viewerKey } from "../lib/dash.mjs";

let S, id;
const api = async (method, p, body) => {
  const res = await fetch(S.url + p, { method, headers: body != null ? { "content-type": "application/json" } : {}, body: body == null ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
const base = () => `/api/artifacts/${id}/dash`;
const write = (writes, extra = {}) => api("POST", `${base()}/write`, { writes, ...extra });
const PAGE = '<meta name="dash-one-writer">\n<meta name="dash-form" content="dashboard">\n<h1>Training</h1>\n<p id="lede">Running leads.</p>\n<script src="app.js"></script>';

before(async () => {
  S = await startServer({ watch: false, browser: null });
  id = (await api("POST", "/api/artifacts", { type: "data", title: "Training" })).data.id;
  const w = await write([
    { op: "set", path: "datasets/weeks", data: { title: "Weeks", source: { kind: "file", url: "/_blob/00000000000000000000000000000000", name: "w.csv", format: "csv" } } },
    { op: "set", path: "files/index.html", data: { text: PAGE } },
    { op: "set", path: "files/app.js", data: { text: "// the old page's script" } },
  ], { as: "agent", name: "Writer" });
  assert.equal(w.status, 200);
});
after(() => S.stop());

const versionCount = async () => (await api("GET", `${base()}/versions`)).data.length;

test("a format makes a draft; writes under it make no version and leave the page as it is", async () => {
  const v0 = await versionCount();
  const d = await api("POST", `${base()}/drafts`, { kind: "visual-short" });
  assert.equal(d.status, 201);
  assert.match(d.data.id, /^d[A-Za-z0-9]{6}$/);
  assert.equal(d.data.kind, "visual-short");
  assert.equal(d.data.format, "Visual short");
  const did = d.data.id;
  const r = await write([
    { op: "set", path: `drafts/${did}/files/index.html`, data: { text: '<meta name="dash-form" content="freeform"><div class="vs"></div>' } },
    { op: "set", path: `drafts/${did}/datasets/share`, data: { title: "Share", source: { kind: "store", path: "shares" } } },
    { op: "set", path: `drafts/${did}/dash/params`, data: { week: "2026-10-05" } },
  ], { as: "agent", name: "Writer" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.version, null);
  assert.equal(await versionCount(), v0);
  const doc = (await api("GET", base())).data;
  assert.equal(doc.files["index.html"], PAGE);
  assert.ok(!doc.datasets.share);
  const dr = doc.drafts[did];
  assert.equal(dr.head.kind, "visual-short");
  assert.deepEqual(dr.head.authors, [{ name: "Writer", kind: "agent" }]);
  assert.match(dr.files["index.html"], /class="vs"/);
  assert.equal(dr.datasets.share.title, "Share");
  assert.deepEqual(dr.params, { week: "2026-10-05" });
  // a second pick by the same person replaces the first draft
  const d2 = await api("POST", `${base()}/drafts`, { kind: "scrollyteller" });
  const doc2 = (await api("GET", base())).data;
  assert.deepEqual(Object.keys(doc2.drafts), [d2.data.id]);
  // and the old one takes no more writes
  const gone = await write([{ op: "set", path: `drafts/${did}/files/index.html`, data: { text: "x" } }]);
  assert.equal(gone.status, 409);
  assert.match(gone.data.error, /no draft .*saved, discarded or replaced/);
});

test("the draft's head is the page's, a draft holds only its own kinds of documents, and a kind must be known", async () => {
  const d = (await api("POST", `${base()}/drafts`, { kind: "dashboard" })).data;
  assert.equal((await write([{ op: "set", path: `drafts/${d.id}`, data: { kind: "x" } }])).status, 400);
  assert.match((await write([{ op: "set", path: `drafts/${d.id}/dash/look`, data: {} }])).data.error, /a draft holds files/);
  assert.equal((await write([{ op: "set", path: "drafts/../x/files/a.html", data: { text: "" } }])).status, 400);
  assert.equal((await api("POST", `${base()}/drafts`, { kind: "letter" })).status, 400);
  // all or none: a good write beside a bad one writes nothing
  const r = await write([{ op: "set", path: `drafts/${d.id}/files/index.html`, data: { text: "<p>x</p>" } }, { op: "set", path: `drafts/${d.id}/files/bad name.html`, data: { text: "" } }]);
  assert.equal(r.status, 400);
  assert.ok(!(await api("GET", base())).data.drafts[d.id].files["index.html"]);
});

test("Save makes the draft the page: its files replace the old page's, its sources and defaults go in, one version names everyone", async () => {
  const d = (await api("POST", `${base()}/drafts`, { kind: "visual-analysis" })).data;
  assert.equal((await api("POST", `${base()}/drafts/${d.id}/save`, {})).status, 409);
  await write([
    { op: "set", path: `drafts/${d.id}/files/index.html`, data: { text: "<h1>One finding</h1>" } },
    { op: "set", path: `drafts/${d.id}/datasets/extra`, data: { title: "Extra", source: { kind: "store", path: "extra" } } },
  ], { as: "agent", name: "Writer" });
  const v0 = await versionCount();
  const events = collectEvents(S.url, (ev) => ev.some((e) => e.type === "changed" && e.id === id && (e.paths || []).includes("files/app.js")));
  await new Promise((r) => setTimeout(r, 100));
  const s = await api("POST", `${base()}/drafts/${d.id}/save`, {});
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.kind, "visual-analysis");
  assert.equal(await versionCount(), v0 + 1);
  const doc = (await api("GET", base())).data;
  assert.deepEqual(Object.keys(doc.files), ["index.html"]);
  assert.equal(doc.files["index.html"], "<h1>One finding</h1>");
  assert.equal(doc.datasets.extra.title, "Extra");
  assert.ok(doc.datasets.weeks);
  assert.ok(!doc.drafts[d.id]);
  const vs = (await api("GET", `${base()}/versions`)).data;
  assert.equal(vs[0].draft, "visual-analysis");
  assert.deepEqual(vs[0].authors.map((a) => a.name).sort(), ["Writer", "You"].sort());
  assert.ok((await (await events).events).some((e) => e.version));
  // the next edit is a version of its own
  await write([{ op: "update", path: "dash/meta", data: { lang: "en" } }]);
  assert.equal(await versionCount(), v0 + 2);
});

test("Discard drops the draft and changes nothing else", async () => {
  const before = (await api("GET", base())).data;
  const d = (await api("POST", `${base()}/drafts`, { kind: "scrollyteller" })).data;
  await write([{ op: "set", path: `drafts/${d.id}/files/index.html`, data: { text: "<p>scroll</p>" } }]);
  const r = await api("POST", `${base()}/drafts/${d.id}/discard`, {});
  assert.equal(r.status, 200);
  const after = (await api("GET", base())).data;
  assert.deepEqual(after.files, before.files);
  assert.deepEqual(after.drafts, {});
  assert.equal((await api("POST", `${base()}/drafts/${d.id}/discard`, {})).status, 404);
});

test("a remix of an earlier version starts as that version's page and sources", async () => {
  const vs = (await api("GET", `${base()}/versions`)).data;
  const old = vs.find((v) => !v.current && !v.draft);
  assert.ok(old, "an earlier version");
  const ov = (await api("GET", `${base()}/versions/${old.id}`)).data;
  const d = (await api("POST", `${base()}/drafts`, { kind: "dashboard", from: old.id })).data;
  assert.equal(d.from, old.id);
  const dr = (await api("GET", base())).data.drafts[d.id];
  assert.deepEqual(dr.files, ov.docs.files);
  assert.equal((await api("POST", `${base()}/drafts`, { kind: "dashboard", from: "vNOPE" })).status, 404);
});

test("the report keeps which version it describes", async () => {
  await api("POST", `${base()}/report`, { check: { state: "passed", page: [] }, seq: 999, showing: "drafts/dAbc123" });
  let r = (await api("GET", `${base()}/report`)).data;
  assert.equal(r.check.showing, "drafts/dAbc123");
  await api("POST", `${base()}/report`, { check: { state: "passed", page: [] }, seq: 999, showing: "../etc" });
  r = (await api("GET", `${base()}/report`)).data;
  assert.equal(r.check.showing, "published");
});

// ---------- the agent's tools

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "", next = 1;
  const waiting = new Map();
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(msg.id)?.(msg); waiting.delete(msg.id); } });
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve) => { const n = next++; waiting.set(n, resolve); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, ...(params ? { params } : {}) }) + "\n"); });
  return {
    request, notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async call(name, args) { const m = await request("tools/call", { name, arguments: args }); return { isError: m.result.isError, text: m.result.content[0].text }; },
    end() { p.stdin.end(); return exited; },
  };
}

test("an agent sees drafts in get_dashboard, writes into one with edit_dashboard, and the report says what it shows", async () => {
  const C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  try {
    await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    C.notify("notifications/initialized");
    const d = (await api("POST", `${base()}/drafts`, { kind: "visual-short" })).data;
    let got = await C.call("get_dashboard", { id, files: false });
    assert.match(got.text, new RegExp(`drafts/${d.id}: Visual short by You; no page yet`));
    const w = await C.call("edit_dashboard", { id, writes: [{ op: "set", path: `drafts/${d.id}/files/index.html`, data: { text: "<div class=\"vs\"></div>" } }] });
    assert.equal(w.isError, false, w.text);
    assert.match(w.text, /get_dashboard_report/);
    got = await C.call("get_dashboard", { id, draft: d.id });
    assert.match(got.text, new RegExp(`--- drafts/${d.id}/files/index.html ---\\n<div class="vs"></div>`));
    await api("POST", `${base()}/report`, { check: { state: "passed", page: [] }, seq: 99999, showing: `drafts/${d.id}` });
    const rep = await C.call("get_dashboard_report", { id, wait_s: 0 });
    assert.match(rep.text, new RegExp(`showing: drafts/${d.id}`));
    const bad = await C.call("edit_dashboard", { id, writes: [{ op: "set", path: "drafts/dGone12/files/index.html", data: { text: "x" } }] });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /no draft dGone12/);
  } finally { await C.end(); }
});

const AGENT = { as: "agent", name: "Writer" };
const file = (p, text, more = {}) => ({ op: "set", path: p, data: { text }, ...more });
const SRC = (p) => ({ kind: "store", path: p });

// A dashboard of its own for a test: its page, app.js, a source and a filter's default.
async function board(title) {
  const bid = (await api("POST", "/api/artifacts", { type: "data", title })).data.id;
  const at = `/api/artifacts/${bid}/dash`;
  const b = {
    id: bid, dir: path.join(S.dataDir, "artifacts", bid),
    write: async (writes, who = {}) => { const r = await api("POST", `${at}/write`, { writes, ...who }); return r; },
    get: async () => (await api("GET", at)).data,
    post: (p, body = {}) => api("POST", `${at}/${p}`, body),
    versions: async () => (await api("GET", `${at}/versions`)).data,
    version: async (v) => (await api("GET", `${at}/versions/${v}`)).data,
    draft: async (text = "<h1>Draft</h1>", more = []) => {
      const d = (await api("POST", `${at}/drafts`, { kind: "visual-short" })).data;
      const w = await api("POST", `${at}/write`, { writes: [file(`drafts/${d.id}/files/index.html`, text), ...more.map((x) => ({ ...x, path: `drafts/${d.id}/${x.path}` }))], ...AGENT });
      assert.equal(w.status, 200, JSON.stringify(w.data));
      return d.id;
    },
    // the draft as one made before drafts kept what they began from
    old: (d) => { const f = path.join(b.dir, "project", "drafts", `${d}.json`); const h = JSON.parse(fs.readFileSync(f, "utf8")); delete h.base; fs.writeFileSync(f, JSON.stringify(h)); },
  };
  const w = await b.write([file("files/index.html", "<h1>Live</h1>"), file("files/app.js", "// one"), { op: "set", path: "datasets/runs", data: { title: "Runs", source: SRC("runs") } }, { op: "set", path: "dash/params", data: { week: "1" } }], AGENT);
  assert.equal(w.status, 200);
  return b;
}

test("the sources a dataset had before stay when an agent writes it whole", async () => {
  const b = await board("Earlier");
  await b.write([{ op: "update", path: "datasets/runs", data: { source: SRC("second") } }]);
  assert.equal((await b.get()).datasets.runs.earlier.length, 1);
  await b.write([{ op: "set", path: "datasets/runs", data: { title: "Runs", source: SRC("third") } }], AGENT);
  assert.equal((await b.get()).datasets.runs.earlier?.length, 1);
});

// ---------- each viewer's own rows

test("rows saved when the person's name was their whole address are still theirs; an agent can't write them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-dash-rows-"));
  try {
    const store = { get: () => ({ id: "x", type: "data", title: "T" }), rootOf: () => dir, noteWrite() {}, touch() {} };
    const was = openDash({ store, user: { name: "jane.doe@example.com", kind: "person" } });
    for (const [n, text] of [["a", "first"], ["b", "second"]]) was.rowWrite("x", { path: `users/me/notes/${n}`, data: { text } });
    was.rowWrite("x", { path: "users/me/notes/z", data: { text: "an agent's" } }, { name: "Writer", kind: "agent" });
    const now = openDash({ store, user: { name: "jane.doe", kind: "person" } });
    assert.equal(viewerKey(now.person), "jane-doe");
    const rows = async (dash) => { const r = await dash.run("x", "n", { source: SRC("data/users/me/notes") }); assert.equal(r.status, "ok", r.message); return r.rows.map((x) => `${x.id} ${x.text}`); };
    assert.deepEqual(await rows(now), ["a first", "b second"]);
    now.rowWrite("x", { op: "update", path: "users/me/notes/a", data: { done: true } });
    now.rowWrite("x", { op: "delete", path: "users/me/notes/b" });
    assert.deepEqual(await rows(now), ["a first"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "project", "rows", "data", "users", "jane-doe", "notes", "a.json"), "utf8")), { text: "first", done: true });
    const agent = { name: "Writer", kind: "agent" };
    assert.throws(() => now.write("x", [{ op: "set", path: "data/users/jane-doe/notes/a", data: { text: "gone" } }], { author: agent }), (e) => e.status === 403);
    now.write("x", [{ op: "set", path: "data/users/me/notes/y", data: { text: "its own" } }], { author: agent });
    assert.ok(fs.existsSync(path.join(dir, "project", "rows", "data", "users", "agent-writer", "notes", "y.json")));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
