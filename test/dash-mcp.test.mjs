// The MCP dashboard tools over stdio: create a dashboard, upload a file, write datasets and the page in one batch,
// run a source with a filter (a refused value never runs), the report an open page sends, errors that leave the
// dashboard as it was, the wrong type refused, and a comment on a figure carrying its source.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", next = 1, stderr = "";
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  p.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    const t = setTimeout(() => reject(new Error(`no answer to ${method}; stderr: ${stderr}`)), 15000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
  });
  return {
    request,
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async tool(name, args) {
      const m = await request("tools/call", { name, arguments: args });
      assert.ok(m.result, JSON.stringify(m));
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    end() { p.stdin.end(); return exited; },
  };
}

let S, C, id;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });

const api = async (method, p, body) => {
  const res = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return res.json();
};

test("the dashboard tools are listed and create_artifact makes a dashboard", async () => {
  const list = (await C.request("tools/list")).result.tools.map((t) => t.name);
  for (const n of ["get_dashboard", "edit_dashboard", "upload_dashboard_file", "query_source"]) assert.ok(list.includes(n), n);
  const made = await C.ok("create_artifact", { type: "data", title: "Club" });
  id = made.id || made.artifact?.id || String(made).match(/\b([A-Za-z0-9]{12})\b/)?.[1];
  assert.ok(id, JSON.stringify(made));
  const a = await api("GET", `/api/artifacts/${id}`);
  assert.equal(a.type, "data");
});

test("upload, write datasets and the page in one batch, then query a source with a filter", async () => {
  const up = await C.ok("upload_dashboard_file", { id, name: "rides.csv", text: "sport,km\nRun,10\nRide,40\nRun,5\n" });
  assert.match(up.url, /^\/_blob\//);
  const w = await C.ok("edit_dashboard", {
    id, writes: [
      { op: "set", path: "dash/meta", data: { title: "Club rides" } },
      { op: "set", path: "dash/params", data: { sport: "Run" } },
      { op: "set", path: "datasets/rides", data: { title: "Rides", source: { kind: "file", url: up.url, name: "rides.csv", format: "csv" } } },
      { op: "set", path: "datasets/live", data: { title: "Live", source: { kind: "url", url: "https://example.invalid/r?s={{sport}}", rules: { sport: { enum: ["Run", "Ride"] } } } } },
      { op: "set", path: "files/index.html", data: { text: "<meta name=\"dash-one-writer\"><h1>Club rides</h1><b id=\"km\" data-source=\"rides\" data-field=\"km\">10</b>" } },
    ],
  });
  assert.deepEqual(w.written, ["dash/meta", "dash/params", "datasets/rides", "datasets/live", "files/index.html"]);
  assert.match(w.next, /get_dashboard with report: true/);
  const q = await C.ok("query_source", { id, dataset: "rides", limit: 2 });
  assert.equal(q.status, "ok");
  assert.equal(q.rows, 3);
  // each row a list in its columns' order: a row a line, not a line per field
  assert.deepEqual([q.columns, q.first], [["sport", "km"], [["Run", "10"], ["Ride", "40"]]]);
  const refused = await C.ok("query_source", { id, dataset: "live", params: { sport: "Golf" } });
  assert.equal(refused.status, "error");
  assert.match(refused.message, /refused: sport: "Golf" is not one of/);
  const d = await C.ok("get_dashboard", { id });
  assert.match(d, /Dashboard “Club rides”/);
  assert.match(d, /datasets\/rides: .*"updated":\{"at":"[^"]+","by":"[^"]+"/);
  assert.match(d, /--- files\/index\.html ---\n<meta name="dash-one-writer">/);
});

test("a refused batch writes nothing and says why", async () => {
  const r = await C.tool("edit_dashboard", { id, writes: [{ op: "set", path: "dash/meta", data: { title: "Changed" } }, { op: "set", path: "datasets/x", data: { title: "x", source: { kind: "ftp" } } }] });
  assert.equal(r.isError, true);
  assert.match(r.text, /ftp/);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash`)).meta.title, "Club rides");
  const empty = await C.tool("edit_dashboard", { id, writes: [] });
  assert.equal(empty.isError, true);
  const sheet = (await api("POST", "/api/artifacts", { type: "sheet" }));
  const wrong = await C.tool("get_dashboard", { id: sheet.id });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /is a sheet; this tool works on dashboards/);
});

test("the report: nobody open, then what the page reported, with where", async () => {
  const none = await C.ok("get_dashboard_report", { id, wait_s: 0 });
  assert.match(none, /nobody has the page open/);
  await api("POST", `/api/artifacts/${id}/dash/report`, { hello: true });
  const seq = (await api("GET", `/api/artifacts/${id}/dash/report?wait=0`)).seq;
  await api("POST", `/api/artifacts/${id}/dash/report`, {
    seq, check: { state: "failed", page: [{ what: "drawing chart threw: x is undefined", where: "data-draw=\"chart\" in #card-km" }], hints: [{ what: "a field without a name", where: "#q" }] },
    runs: { sources: { rides: { status: "ok", rows: 3 } }, errors: [], marks: [] },
    page: { html: "<h1>Club rides</h1>", width: 1200 },
  });
  const r = await C.ok("get_dashboard_report", { id, wait_s: 1, page: true });
  assert.match(r, /check: failed/);
  assert.match(r, /drawing chart threw: x is undefined \(where: data-draw="chart" in #card-km\)/);
  assert.match(r, /hints \(the check doesn't fail on these; .*\n  - a field without a name \(where: #q\)/);
  assert.match(r, /rides: ok, 3 rows/);
  assert.match(r, /<h1>Club rides<\/h1>/);
});

test("a report from before the last write never reads as passed, and files: false says a write still needs the files read", async () => {
  const seq = (await api("GET", `/api/artifacts/${id}/dash/report?wait=0`)).seq;
  await api("POST", `/api/artifacts/${id}/dash/report`, { seq, check: { state: "passed", page: [] }, runs: null });
  assert.match(await C.ok("get_dashboard", { id }), /check: passed/);
  await C.ok("edit_dashboard", { id, writes: [{ op: "update", path: "dash/params", data: { sport: "Ride" } }] });
  const r = await C.ok("get_dashboard_report", { id, wait_s: 0 });
  assert.match(r, /^check: not checked since your last write .*The check before that write, at [^ ]+, passed\./);
  assert.match(await C.ok("get_dashboard", { id }), /Last report:\ncheck: not checked since your last write/);
  assert.match(await C.ok("get_dashboard", { id, files: false }), /files\/index\.html \(\d+ chars\) \(not read: to replace one, call get_dashboard without files: false first/);
  assert.doesNotMatch(await C.ok("get_dashboard", { id }), /not read:/);
});

test("a page changed by edit_file or written by its path: the check before it never reads as this page's, and an open page is told", async () => {
  const D = (await C.ok("create_artifact", { type: "data", title: "By path" })).id, at = `/api/artifacts/${D}`;
  await C.ok("edit_dashboard", { id: D, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Sales by region</h1>" } }, { op: "set", path: "dash/params", data: { region: "all" } }] });
  const passed = async () => {
    const { seq } = await api("GET", `${at}/dash/report?wait=0`);
    await api("POST", `${at}/dash/report`, { seq, check: { state: "passed", page: [] }, runs: null });
    assert.match(await C.ok("get_dashboard_report", { id: D, wait_s: 0 }), /^.*check: passed/s);
    return seq;
  };
  const old = /check: not checked since your last write/;
  const seen = await passed(), events = [], stop = new AbortController();
  const stream = await fetch(`${S.url}/api/events`, { signal: stop.signal });
  (async () => { try { for await (const b of stream.body) events.push(Buffer.from(b).toString()); } catch {} })();
  await C.ok("read_file", { id: D, path: "project/files/index.html" });
  await C.ok("edit_file", { id: D, path: "project/files/index.html", old_string: "Sales by region", new_string: "Sales" });
  assert.match(await C.ok("get_dashboard_report", { id: D, wait_s: 0 }), old);
  assert.match(await C.ok("get_dashboard", { id: D }), old);
  const end = Date.now() + 5000;
  const told = () => events.join("").split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))).find((e) => e.type === "changed" && e.id === D && e.paths?.includes("files/index.html"));
  while (!told() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  stop.abort();
  assert.ok(told(), "the page hears which document changed");
  assert.ok(told().prev >= seen && told().seq > told().prev);
  // and it is known after a restart too, when only the files say it
  const index = JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", D, ".dash-history", "index.json"), "utf8")).at(-1);
  assert.equal(index.seq, told().seq);
  assert.equal(index.agentSeq, told().seq);
  await passed();
  await fetch(`${S.url}${at}/files/project/files/app.js?as=agent&name=A`, { method: "PUT", body: "x()" });
  assert.match(await C.ok("get_dashboard_report", { id: D, wait_s: 0 }), old, "a new file");
  await passed();
  await fetch(`${S.url}${at}/files/project/files/app.js?as=agent&name=A`, { method: "DELETE" });
  assert.match(await C.ok("get_dashboard_report", { id: D, wait_s: 0 }), old, "a file deleted");
});

test("a comment on a figure reaches the agent with its source, field and value", async () => {
  const t = await api("POST", `/api/artifacts/${id}/comments`, {
    text: "Is this right?",
    anchor: { el: "#km", what: "figure", source: "rides", field: "km", value: "10" },
  });
  assert.ok(t.id, JSON.stringify(t));
  const got = await C.ok("list_comments", { id });
  const text = typeof got === "string" ? got : JSON.stringify(got);
  assert.match(text, /Is this right\?/);
  assert.match(text, /rides/);
  assert.match(text, /km/);
});

test("list_versions and restore_version work on a dashboard", async () => {
  const vs = await C.ok("list_versions", { id });
  assert.ok(Array.isArray(vs) && vs.length >= 1, JSON.stringify(vs));
  assert.ok(vs[0].version);
  const r = await C.ok("restore_version", { id, version: vs[0].version });
  assert.ok(r.restored);
});

test("a document whose file can't be read: get_dashboard shows its text, and only a set made from that puts it right", async () => {
  const f = path.join(S.dataDir, "artifacts", id, "project", "dash", "params.json");
  fs.writeFileSync(f, '{"sport": "Run", "mon');
  const set = { id, writes: [{ op: "set", path: "dash/params", data: { sport: "Run", month: "2026-01" } }] };
  const b = await C.tool("edit_dashboard", { id, writes: [{ op: "update", path: "dash/params", data: { sport: "Ride" } }] });
  assert.ok(b.isError);
  assert.match(b.text, /dash\/params is there but can't be read.*Call get_dashboard/);
  assert.ok((await C.tool("edit_dashboard", set)).isError, "not without reading it");
  assert.equal(fs.readFileSync(f, "utf8"), '{"sport": "Run", "mon');
  const d = await C.ok("get_dashboard", { id });
  assert.match(d, /dash\/params can't be read: it isn't valid JSON[^\n]*\n\{"sport": "Run", "mon/);
  set.writes[0].base = /Bases, .*dash\/params ([0-9a-f]+)/.exec(d)[1];
  await C.ok("edit_dashboard", set);
  assert.deepEqual(JSON.parse(fs.readFileSync(f, "utf8")), { sport: "Run", month: "2026-01" });
});

test("a page file written with update is a whole page too: refused over a change the agent hasn't read, its version kept apart", async () => {
  const page = (text) => ({ op: "update", path: "files/index.html", data: { text } });
  await C.ok("get_dashboard", { id });
  const hand = (await api("GET", `/api/artifacts/${id}/dash`)).files["index.html"].replace("Club rides", "My own title");
  await api("POST", `/api/artifacts/${id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: hand } }] });
  const r = await C.tool("edit_dashboard", { id, writes: [page("<h1>Club rides</h1>")] });
  assert.ok(r.isError);
  assert.match(r.text, /files\/index\.html changed since it was read/);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash`)).files["index.html"], hand);
  // and over HTTP with no base, what the person wrote a moment ago stays a version of its own
  await api("POST", `/api/artifacts/${id}/dash/write`, { as: "agent", name: "Other", writes: [page("<h1>Other</h1>")] });
  const vs = await api("GET", `/api/artifacts/${id}/dash/versions`);
  assert.equal((await api("GET", `/api/artifacts/${id}/dash/versions/${vs[1].version || vs[1].id}`)).docs.files["index.html"], hand);
});
