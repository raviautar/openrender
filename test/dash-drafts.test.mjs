// Dashboard formats and drafts over HTTP and MCP: a format picked makes a draft (replacing the person's earlier
// one, once they say so when it was written),
// the agent writes under drafts/<id>/ (no version, nobody else sees it), a write to the draft's head or to a draft
// that is gone is refused, Save makes the draft the page in one version naming everyone who wrote it, Discard drops
// it, a remix of an earlier version starts as that version's page, and the report says which version it describes.
//
// A draft and the dashboard both change, and nobody's work goes: Save brings in only what the draft changed, asks about
// what changed on both sides, works on drafts from before they kept a base; a draft put aside comes back; a write on an
// old reading is refused; a batch the disk refuses writes nothing. The same for the page's own saves: the pencil's words
// and one change of the look or a source go onto what is there now.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT, collectEvents } from "./helpers.mjs";
import { openDash, viewerKey } from "../lib/dash.mjs";
import { saveDraft, startDraft, docNames } from "../viewer/dash-drafts.js";
import { savePencil, saveOn, pageView, placeEdits } from "../viewer/dash-saves.js";
import { mergeWords, outerOf, pencilEdits, preparePage } from "../viewer/dash-html.js";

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
  // a second pick while the first draft is written and unsaved asks first, and replaces it only when told so
  const no = await api("POST", `${base()}/drafts`, { kind: "scrollyteller" });
  assert.equal(no.status, 409);
  assert.deepEqual(no.data.drafts.map((x) => x.id), [did]);
  assert.match(no.data.error, /No draft was started: .*Visual short, written by Writer.*not saved yet/);
  assert.ok((await api("GET", base())).data.drafts[did].files["index.html"]);
  const d2 = await api("POST", `${base()}/drafts`, { kind: "scrollyteller", replace: [did] });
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
  assert.equal((await api("POST", `${base()}/drafts`, { kind: "poster" })).status, 400);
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
    assert.match(w.text, /get_dashboard with report: true/);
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

// ---------- the dashboard and a draft both change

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

test("Save keeps what was written to the dashboard while the draft was open: a new file, a changed one the draft lacks", async () => {
  const b = await board("Kept");
  const d = await b.draft();
  await b.write([file("files/chart.js", "// new chart"), file("files/app.js", "// two"), { op: "update", path: "datasets/runs", data: { title: "All runs" } }], AGENT);
  const r = await b.post(`drafts/${d}/save`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const now = await b.get();
  assert.deepEqual(now.files, { "app.js": "// two", "chart.js": "// new chart", "index.html": "<h1>Draft</h1>" });
  assert.equal(now.datasets.runs.title, "All runs");
});

test("Save leaves alone a document the draft holds unchanged, and still removes an old file nobody touched", async () => {
  const b = await board("Same");
  await b.write([file("files/old.css", "a{}")]);
  const d = await b.draft("<h1>Draft</h1>", [file("files/app.js", "// one"), { op: "set", path: "datasets/runs", data: { source: SRC("runs"), title: "Runs" } }]);
  await b.write([file("files/app.js", "// fixed"), { op: "update", path: "datasets/runs", data: { title: "Person's name" } }]);
  assert.equal((await b.post(`drafts/${d}/save`)).status, 200);
  const now = await b.get();
  assert.deepEqual(now.files, { "app.js": "// fixed", "index.html": "<h1>Draft</h1>" });
  assert.equal(now.datasets.runs.title, "Person's name");
});

test("changed on both sides: Save is refused with nothing written and says what to do; overwrite goes ahead and the page before can be restored", async () => {
  const b = await board("Both");
  const d = await b.draft("<h1>Draft</h1>", [{ op: "set", path: "dash/params", data: { week: "9" } }]);
  await b.write([file("files/index.html", "<h1>By hand</h1>"), { op: "set", path: "dash/params", data: { week: "2" } }]);
  const v0 = (await b.versions()).length;
  const no = await b.post(`drafts/${d}/save`);
  assert.equal(no.status, 409);
  assert.match(no.data.error, /Nothing was saved: files\/index\.html, dash\/params|Nothing was saved: dash\/params, files\/index\.html/);
  assert.deepEqual(Object.keys(no.data.conflicts).sort(), ["dash/params", "files/index.html"]);
  const still = await b.get();
  assert.equal(still.files["index.html"], "<h1>By hand</h1>");
  assert.ok(still.drafts[d], "the draft is still there");
  assert.equal((await b.versions()).length, v0);
  const agent = await b.post(`drafts/${d}/save`, AGENT);
  assert.match(agent.data.error, new RegExp(`Call get_dashboard .*"draft": "${d}".*"merged": "[0-9a-f]+".*overwrite: `));
  // a change after the question was asked is asked about again
  await b.write([file("files/index.html", "<h1>By hand, again</h1>")]);
  const late = await b.post(`drafts/${d}/save`, { overwrite: no.data.conflicts });
  assert.equal(late.status, 409);
  assert.deepEqual(Object.keys(late.data.conflicts), ["files/index.html"]);
  const yes = await b.post(`drafts/${d}/save`, { overwrite: { ...no.data.conflicts, ...late.data.conflicts } });
  assert.equal(yes.status, 200);
  const now = await b.get();
  assert.equal(now.files["index.html"], "<h1>Draft</h1>");
  assert.deepEqual(now.params, { week: "9" });
  const before = (await b.versions())[1];
  assert.equal((await b.version(before.id)).docs.files["index.html"], "<h1>By hand, again</h1>");
  assert.equal((await b.post(`versions/${before.id}/restore`)).status, 200);
  assert.equal((await b.get()).files["index.html"], "<h1>By hand, again</h1>");
});

test("a draft from before drafts kept a base: saved as before when nothing changed, asked about when the page did, and never wiping a file", async () => {
  const b = await board("Older");
  const pause = () => new Promise((r) => setTimeout(r, 5));
  await pause();
  let d = await b.draft("<h1>One</h1>");
  b.old(d);
  assert.equal((await b.post(`drafts/${d}/save`)).status, 200);
  assert.deepEqual((await b.get()).files, { "index.html": "<h1>One</h1>" });
  await pause();
  d = await b.draft("<h1>Two</h1>");
  b.old(d);
  await pause();
  await b.write([file("files/index.html", "<h1>By hand</h1>"), file("files/chart.js", "// new")]);
  // the versions still tell what it began from: chart.js is new, the page changed
  const no = await b.post(`drafts/${d}/save`);
  assert.equal(no.status, 409);
  assert.deepEqual(Object.keys(no.data.conflicts), ["files/index.html"]);
  // and with no version to tell, the same answer
  fs.rmSync(path.join(b.dir, ".dash-history"), { recursive: true });
  fs.mkdirSync(path.join(b.dir, ".dash-history"));
  fs.writeFileSync(path.join(b.dir, ".dash-history", "index.json"), JSON.stringify([{ id: "vLater1", at: new Date().toISOString(), author: { name: "You", kind: "person" } }]));
  const unsure = await b.post(`drafts/${d}/save`);
  assert.equal(unsure.status, 409);
  assert.equal((await b.post(`drafts/${d}/save`, { overwrite: unsure.data.conflicts })).status, 200);
  assert.deepEqual((await b.get()).files, { "chart.js": "// new", "index.html": "<h1>Two</h1>" });
});

test("a draft put aside comes back: one that a new draft replaced, and one discarded; another's draft is never replaced", async () => {
  const b = await board("Aside");
  const mine = await b.draft("<h1>Mine</h1>");
  const theirs = await b.post("drafts", { kind: "dashboard", ...AGENT });
  assert.equal(theirs.status, 201, "an agent's draft stands beside the person's");
  assert.deepEqual(Object.keys((await b.get()).drafts).sort(), [mine, theirs.data.id].sort());
  const next = await b.post("drafts", { kind: "scrollyteller", replace: [mine] });
  assert.equal(next.status, 201);
  assert.deepEqual(Object.keys((await b.get()).drafts).sort(), [next.data.id, theirs.data.id].sort());
  assert.equal((await b.post(`drafts/${mine}/restore`)).status, 200);
  const back = (await b.get()).drafts[mine];
  assert.equal(back.files["index.html"], "<h1>Mine</h1>");
  assert.deepEqual(back.head.authors, [{ name: "Writer", kind: "agent" }]);
  const gone = await b.post(`drafts/${mine}/discard`);
  assert.equal(gone.data.kept, true);
  assert.ok(!(await b.get()).drafts[mine]);
  assert.equal((await b.post(`drafts/${mine}/restore`)).data.id, mine);
  assert.equal((await b.post(`drafts/${mine}/save`)).status, 200);
  assert.equal((await b.post(`drafts/${mine}/restore`)).status, 404);
});

test("the page's Save and Pick a format: a confirm says what would be lost, Cancel keeps it, yes goes ahead", async () => {
  const b = await board("Asked");
  const d = await b.draft();
  await b.write([file("files/index.html", "<h1>By hand</h1>")]);
  const post = async (p, body) => { const r = await b.post(p, body); if (r.status >= 400) throw Object.assign(new Error(r.data.error), { status: r.status, data: r.data }); return r.data; };
  const asked = [];
  const ask = (a) => (q) => { asked.push(q); return a; };
  assert.deepEqual(await saveDraft({ post, ask: ask(false), id: d }), { cancelled: true });
  assert.match(asked[0].body, /^The page changed there and in the draft\. .*Version history keeps/);
  assert.equal((await b.get()).files["index.html"], "<h1>By hand</h1>");
  const kept = await startDraft({ post, ask: ask(false), kind: "dashboard", formats: { "visual-short": "Visual short" } });
  assert.equal(kept.kept.id, d);
  assert.match(asked[1].body, /^The Visual short draft isn't saved yet/);
  assert.equal((await saveDraft({ post, ask: ask(true), id: d })).saved.saved, d);
  const d2 = await b.draft("<h1>Second</h1>");
  const s = await startDraft({ post, ask: ask(true), kind: "dashboard" });
  assert.ok(s.started.id && s.started.id !== d2);
  await assert.rejects(saveDraft({ post, ask: ask(true), id: s.started.id }), /no page yet/);
  assert.equal(docNames(["files/index.html", "files/app.js", "datasets/w", "dash/params"], { w: { title: "Weeks" } }), "the page, app.js, the source “Weeks” and the filters' defaults");
});

// ---------- writes

test("a write that names what its writer read is refused when that changed, with the whole batch; one with no base works as before", async () => {
  const b = await board("Base");
  const read = (await b.get()).bases;
  await b.write([file("files/index.html", "<h1>By hand</h1>"), { op: "update", path: "datasets/runs", data: { title: "By hand" } }]);
  const no = await b.write([file("files/app.js", "// three", { base: read["files/app.js"] }), file("files/index.html", "<h1>Agent</h1>", { base: read["files/index.html"] }), { op: "set", path: "datasets/runs", data: { title: "x", source: SRC("x") }, base: read["datasets/runs"] }], AGENT);
  assert.equal(no.status, 409);
  assert.match(no.data.error, /Nothing was written: files\/index\.html, datasets\/runs changed since it was read\. Call get_dashboard/);
  let now = await b.get();
  assert.equal(now.files["app.js"], "// one");
  assert.equal(now.files["index.html"], "<h1>By hand</h1>");
  const there = await b.write([file("files/app.js", "// mine", { base: "none" })], AGENT);
  assert.equal(there.status, 409);
  const ok = await b.write([file("files/index.html", "<h1>Agent</h1>", { base: now.bases["files/index.html"] }), file("files/new.js", "//", { base: "none" })], AGENT);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.bases["files/index.html"], (await b.get()).bases["files/index.html"]);
  assert.equal((await b.write([file("files/index.html", "<h1>Older client</h1>")], AGENT)).status, 200);
});

test("all or none also when the disk refuses a write: no file, no version, no draft head changes", async () => {
  const b = await board("Disk");
  const was = await b.get(), v = await b.versions();
  // a row named d and a collection under d.json want the same name on the disk
  const r = await b.write([file("files/index.html", "<h1>Half</h1>"), { op: "set", path: "data/c/d", data: { a: 1 } }, { op: "set", path: "data/c/d.json/e/f", data: { a: 1 } }]);
  assert.equal(r.status, 500);
  assert.match(r.data.error, /Nothing was written/);
  assert.equal((await b.get()).files["index.html"], was.files["index.html"]);
  assert.deepEqual(await b.versions(), v);
  assert.ok(!fs.statSync(path.join(b.dir, "project", "rows", "data", "c", "d.json"), { throwIfNoEntry: false })?.isFile());
});

test("the sources a dataset had before stay when an agent writes it whole", async () => {
  const b = await board("Earlier");
  await b.write([{ op: "update", path: "datasets/runs", data: { source: SRC("second") } }]);
  assert.equal((await b.get()).datasets.runs.earlier.length, 1);
  await b.write([{ op: "set", path: "datasets/runs", data: { title: "Runs", source: SRC("third") } }], AGENT);
  assert.equal((await b.get()).datasets.runs.earlier?.length, 1);
});

test("a copy of a dashboard keeps what it held when it is first written", async () => {
  const b = await board("Original");
  const cid = (await api("POST", `/api/artifacts/${b.id}/duplicate`, {})).data.id;
  await api("POST", `/api/artifacts/${cid}/dash/write`, { writes: [file("files/index.html", "<h1>Agent</h1>")], ...AGENT });
  const vs = (await api("GET", `/api/artifacts/${cid}/dash/versions`)).data;
  assert.equal(vs.length, 2);
  assert.equal((await api("GET", `/api/artifacts/${cid}/dash/versions/${vs[1].id}`)).data.docs.files["index.html"], "<h1>Live</h1>");
});

test("an agent writing over something whole starts a version, so what the person did in the last minute stays in History; an update joins as before", async () => {
  const b = await board("Apart");
  await b.write([file("files/index.html", "<h1>By hand</h1>")]);
  assert.equal((await b.versions()).length, 1, "a person's edit joins the agent's version");
  await b.write([{ op: "update", path: "datasets/runs", data: { title: "All runs" } }], AGENT);
  assert.equal((await b.versions()).length, 1, "an update leaves the person's words alone");
  await b.write([file("files/index.html", "<h1>Agent</h1>")], AGENT);
  await b.write([file("files/index.html", "<h1>Agent, again</h1>")], AGENT);
  const vs = await b.versions();
  assert.equal(vs.length, 2, "one for the agent's burst");
  assert.equal((await b.version(vs[1].id)).docs.files["index.html"], "<h1>By hand</h1>");
});

test("a report from before a restart isn't taken for one on what the agent wrote since", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-dash-report-"));
  try {
    const store = { get: () => ({ id: "x", type: "data", title: "T" }), rootOf: () => dir, noteWrite() {}, touch() {} };
    const agent = { name: "Writer", kind: "agent" };
    const one = openDash({ store });
    for (let i = 0; i < 3; i++) one.write("x", [file("files/index.html", `<h1>${i}</h1>`)], { author: agent });
    one.report("x", { check: { state: "passed", page: [] }, seq: one.read("x").seq });
    assert.equal((await one.waitReport("x")).fresh, true);
    const two = openDash({ store });
    assert.equal((await two.waitReport("x")).fresh, true, "nothing written since");
    two.write("x", [file("files/index.html", "<h1>new</h1>")], { author: agent });
    assert.equal((await two.waitReport("x")).fresh, false);
    // another server of the hosted site, which didn't see the write
    const three = openDash({ store });
    assert.equal((await three.waitReport("x")).fresh, false);
    three.report("x", { check: { state: "passed", page: [] }, seq: three.read("x").seq });
    assert.equal((await two.waitReport("x")).fresh, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- the page's own saves

const thrower = (b) => async (p, body) => { const r = await b.post(p, body); if (r.status >= 400) throw Object.assign(new Error(r.data.error), { status: r.status, data: r.data }); return r.data; };

test("the pencil: words typed while the agent changed the same element go onto the new page, beside the agent's", async () => {
  const b = await board("Pencil");
  const page = `<h1 id="t">Sales</h1>\n<p class="lede">Up 3% on last week, led by <span data-source="runs" data-field="km">12</span> km.</p>\n<p class="lede">Second line here.</p>`;
  await b.write([file("files/index.html", page)], AGENT);
  const old = outerOf(page, 1);
  // the agent rewrites another word of it, gives it a neighbour and moves it down
  const now = page.replace("last week", "last month").replace("<h1", "<nav>Menu</nav>\n<h1");
  await b.write([file("files/index.html", now)], AGENT);
  const edits = [{ n: 1, old, inner: 'Up 4% on last week, led by <oa-el n="2">12</oa-el> km.', at: page.indexOf(old) }];
  // as it was: refused, and the page then showed the agent's without the person's words
  assert.equal((await b.post("pencil", { edits })).status, 409);
  const no = async () => assert.fail("nothing to ask");
  const { r, kept } = await savePencil({ post: thrower(b), ask: no, copy: no, page, edits });
  assert.deepEqual(kept, []);
  assert.equal(r.outers[0].moved, true);
  assert.equal((await b.get()).files["index.html"], now.replace("Up 3%", "Up 4%"));
  // typing on in the old page: told apart from what it holds, so the agent's word stays
  const next = await savePencil({ post: thrower(b), ask: no, copy: no, page, edits: [{ ...edits[0], old: r.outers[0].outer, inner: 'Way up, 4% on last week, led by <oa-el n="2">12</oa-el> km.' }] });
  assert.ok(next.r);
  assert.match((await b.get()).files["index.html"], /Way up, 4% on last month, led by <span data-source="runs" data-field="km">12<\/span> km\./);
});

test("the pencil: the same words changed, the person says whose stay; an element that is gone gives them their words back", async () => {
  const b = await board("Pencil asks");
  const page = `<h1 id="t">Sales</h1>\n<p id="l">Up this week.</p>\n<p id="x">Other words.</p>`;
  await b.write([file("files/index.html", page)], AGENT);
  const edits = () => [{ n: 0, old: outerOf(page, 0), inner: "My sales" }, { n: 1, old: outerOf(page, 1), inner: "Up a lot &amp; more." }];
  const now = page.replace("Sales", "Revenue").replace('<p id="l">Up this week.</p>\n', "");
  await b.write([file("files/index.html", now)], AGENT);
  const asked = [], copied = [];
  const run = (yes) => savePencil({ post: thrower(b), ask: async (q) => { asked.push(q); return yes; }, copy: async (t) => { copied.push(t); }, page, edits: edits() });
  const a = await run(false);
  assert.equal(a.r, null);
  assert.deepEqual(a.kept, ["My sales", "Up a lot & more."]);
  assert.match(asked[0].body, /The page now says: “Revenue”\. You wrote: “My sales”\./);
  assert.match(asked[1].title, /no longer on the page/);
  assert.match(asked[1].body, /Up a lot & more\./);
  assert.equal((await b.get()).files["index.html"], now, "nothing written meanwhile");
  const c = await run(true);
  assert.deepEqual(copied, ["Up a lot & more."]);
  assert.deepEqual(c.kept, ["Up a lot & more."]);
  assert.equal((await b.get()).files["index.html"], now.replace("Revenue", "My sales"));
});

test("the pencil: what is told apart, which of two alike elements, and words that only look like code", () => {
  assert.equal(mergeWords("a b c", "a B c", "a b C"), "a B C");
  assert.equal(mergeWords("a b c", "a B c", "a b c d"), "a B c d");
  assert.equal(mergeWords("a b c", "a X c", "a Y c"), null);
  assert.equal(mergeWords("a b c", "a X c", "a X c"), "a X c");
  assert.equal(mergeWords("Bread sold", "Bread sold in May", "Bread sold today"), "Bread sold today in May", "both only added words there: both stay");
  assert.equal(mergeWords("Bread sold", "All Bread sold", "Rye Bread sold"), "Rye All Bread sold");
  assert.equal(mergeWords("Bread sold", "Bread sold in May", "Bread sold in"), "Bread sold in May");
  assert.equal(mergeWords("Bread sold", "Bread sold in", "Bread sold in May"), "Bread sold in May");
  assert.equal(mergeWords("Sold by", "Sold by car", "Sold by carpet makers"), null, "theirs goes on inside my last word, so it is another word: he is asked, his isn't dropped");
  assert.equal(mergeWords("Sold by", "Sold by carpet makers", "Sold by car"), null, "the other way round: theirs isn't dropped either");
  assert.equal(mergeWords("Price", "Price 120", "Price 12"), null);
  assert.equal(mergeWords("Bread sold", "Bread sold <b>x</b>", "Bread sold y"), null, "marks: he is asked");
  assert.equal(mergeWords("", "12", "15"), null, "two numbers for an empty place: he is asked");
  assert.equal(mergeWords("a b c", "a <b>b c</b>", "<i>a b</i> c"), null, "tags that would cross");
  const page = "<p>One two three</p><p>Same words</p><p>Same words</p>";
  const put = (now, n, inner) => pencilEdits(now, [{ n, old: outerOf(page, n), inner }], page).text;
  assert.equal(put(page.replace("One two", "1 two"), 0, "One two 3"), "<p>1 two 3</p><p>Same words</p><p>Same words</p>");
  assert.throws(() => put("<p>Same words now</p><p>Same words now</p>", 2, "Same words, mine"), (e) => e.lost[0].now === null, "two alike and a paragraph gone: not guessed");
  assert.equal(put(page, 0, "only one = two, javascript: too"), page.replace("One two three", "only one = two, javascript: too"));
  assert.throws(() => put(page, 0, '<b onclick="x()">y</b>'), /not scripts/);
});

test("the pencil, placing edits: alike items in one batch, and an answer that never came", () => {
  const list = `<ul>${"<li>same</li>".repeat(5)}</ul>`;
  const view = pageView(list, preparePage(list).nodes);
  const a = placeEdits(view, [{ n: 1, inner: "one, longer than it was" }, { n: 4, inner: "four" }]);
  const t = pencilEdits(list, a.list).text;
  assert.equal(t, "<ul><li>one, longer than it was</li><li>same</li><li>same</li><li>four</li><li>same</li></ul>");
  assert.equal(a.view.now, t);
  const b = placeEdits(a.view, [{ n: 3, inner: "three" }]);
  assert.equal(pencilEdits(t, b.list).text, t.replace("<li>same</li><li>four", "<li>three</li><li>four"));
  assert.equal(pencilEdits(t, a.list, list).text, t, "sent again, they are in once");
  assert.equal(view.now, list, "not saved: the view before is as it was");
});

test("the pencil: what is inside an edited element stays: scripts, options, spaces that don't break, comments, links after a new bold word", () => {
  const edit = (text, inner, n = 0) => pencilEdits(text, [{ n, old: outerOf(text, n), inner }]).text;
  const card = '<div id="c">Revenue <b id="n">1</b><script>if (1 < 2 && 3 > 2) go();</script><style>a>b{color:red}</style></div>';
  assert.equal(edit(card, 'Income <oa-el n="1">1</oa-el><oa-el n="2">if (1 &lt; 2 &amp;&amp; 3 &gt; 2) go();</oa-el><oa-el n="3">a&gt;b{}</oa-el>'), card.replace("Revenue", "Income"));
  const label = '<label id="c">Region <select id="s"><option>All</option></select> here</label>';
  assert.equal(edit(label, 'Area <oa-el n="1"><oa-el n="2">All</oa-el>EMEAAPAC</oa-el> here'), label.replace("Region", "Area"));
  assert.equal(edit("<p>Ran 12&nbsp;km today</p>", "Walked 12 km today"), "<p>Walked 12&nbsp;km today</p>");
  assert.equal(edit("<p>Ran 12\u00a0km</p>", "Ran 13\u00a0km\u00a0 now"), "<p>Ran 13\u00a0km  now</p>");
  assert.equal(edit("<p>Plain words</p>", "Plain\u00a0 words"), "<p>Plain  words</p>");
  assert.equal(edit("<p>Ran <!-- <script> keep --> far</p>", "Walked <!-- <script> keep --> far"), "<p>Walked <!-- <script> keep --> far</p>");
  assert.equal(edit("<p>Ran far</p>", "Ran <!-- not from here --> far"), "<p>Ran  far</p>");
  const links = '<p>See <a href="/one">one</a> and <a href="/two">two</a></p>';
  let v = pageView(links, preparePage(links).nodes);
  const one = placeEdits(v, [{ n: 0, inner: '<b>See</b> <oa-el n="1">one</oa-el> and <oa-el n="2">two</oa-el>' }]);
  const t = pencilEdits(links, one.list).text;
  assert.equal(t, links.replace("See", "<b>See</b>"));
  const two = placeEdits(one.view, [{ n: 0, inner: '<b>Read</b> <oa-el n="1">one</oa-el> and <oa-el n="2">two</oa-el>' }]);
  assert.equal(pencilEdits(t, two.list).text, links.replace("See", "<b>Read</b>"));
});

test("the look and a source saved from the page: only what the person changed is put on what the agent wrote since", async () => {
  const b = await board("Look");
  await b.write([{ op: "set", path: "dash/look", data: { system: { name: "Harbor" }, tweaks: { corners: 4, font: "Mono" } } }], AGENT);
  const docs = await b.get();
  await b.write([{ op: "set", path: "dash/look", data: { system: { name: "Harbor" }, tweaks: { corners: 4, textSize: 16 } } }, { op: "update", path: "datasets/runs", data: { title: "All runs", description: "Every run" } }], AGENT);
  const save = (build) => saveOn({ post: thrower(b), read: b.get, docs, build });
  await save((d) => [{ op: "set", path: "dash/look", data: { ...d.look, tweaks: { ...d.look.tweaks, corners: 12 } } }]);
  assert.deepEqual((await b.get()).look, { system: { name: "Harbor" }, tweaks: { corners: 12, textSize: 16 } });
  await save((d) => [{ op: "set", path: "datasets/runs", data: { ...d.datasets.runs, updated: undefined, source: SRC("mine") } }]);
  const ds = (await b.get()).datasets.runs;
  assert.equal(ds.title, "All runs");
  assert.equal(ds.description, "Every run");
  assert.equal(ds.source.path, "mine");
  await assert.rejects(save(() => [{ op: "set", path: "datasets/runs", data: { title: "No source" } }]), /needs a source/);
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

// ---------- the agent's tools

test("edit_dashboard: a new page at once, an unread or changed one only after reading it, a draft behind the dashboard by saying what it merged", async () => {
  const env = { OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir };
  const C = mcp(env), D = mcp(env);
  const start = async (c) => { await c.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Writer", version: "1" } }); c.notify("notifications/initialized"); };
  const put = (c, bid, p, text, more = {}) => c.call("edit_dashboard", { id: bid, writes: [file(p, text, more)] });
  try {
    await start(C); await start(D);
    const fresh = (await api("POST", "/api/artifacts", { type: "data", title: "New" })).data.id;
    const one = await put(C, fresh, "files/index.html", "<h1>1</h1>");
    assert.equal(one.isError, false, one.text);
    assert.equal((await put(C, fresh, "files/index.html", "<h1>2</h1>")).isError, false, "its own last write is what it read");

    const b = await board("Tools");
    const unread = await put(C, b.id, "files/index.html", "<h1>Agent</h1>");
    assert.equal(unread.isError, true);
    assert.match(unread.text, /Nothing was written: files\/index\.html is there already and you haven't read it.*get_dashboard/);
    await C.call("get_dashboard", { id: b.id, files: false });
    assert.equal((await put(C, b.id, "files/index.html", "<h1>Agent</h1>")).isError, true, "listing files isn't reading them");
    const got = await C.call("get_dashboard", { id: b.id });
    const base = (await b.get()).bases["files/index.html"];
    assert.match(got.text, new RegExp(`Bases, .*files/index\\.html ${base}`));
    await b.write([file("files/index.html", "<h1>By hand</h1>")]);
    const stale = await put(C, b.id, "files/index.html", "<h1>Agent</h1>");
    assert.equal(stale.isError, true);
    assert.match(stale.text, /changed since it was read/);
    assert.equal((await b.get()).files["index.html"], "<h1>By hand</h1>");
    // a connection that remembers nothing gives the base itself
    assert.equal((await put(D, b.id, "files/index.html", "<h1>Agent</h1>", { base: (await b.get()).bases["files/index.html"] })).isError, false);
    const other = await put(C, b.id, "files/extra.js", "//");
    assert.equal(other.isError, false, "a file that isn't there needs no reading");

    const d = await b.draft();
    await b.write([file("files/index.html", "<h1>By hand, later</h1>")]);
    const draft = await C.call("get_dashboard", { id: b.id, draft: d });
    const h = /files\/index\.html changed on the dashboard after this draft began.*merged: "([0-9a-f]+)"/.exec(draft.text)?.[1];
    assert.ok(h, draft.text);
    assert.equal((await b.post(`drafts/${d}/save`)).status, 409);
    const m = await put(C, b.id, `drafts/${d}/files/index.html`, "<h1>Draft, with the later words</h1>", { merged: h });
    assert.equal(m.isError, false, m.text);
    assert.equal((await b.post(`drafts/${d}/save`)).status, 200);
    assert.equal((await b.get()).files["index.html"], "<h1>Draft, with the later words</h1>");
  } finally { await C.end(); await D.end(); }
});
