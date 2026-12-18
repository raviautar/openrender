import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents, tempDirs, ROOT } from "./helpers.mjs";
import { start } from "../server.mjs";

let S;
before(async () => { S = await startServer(); });
after(async () => { await S.stop(); });

async function call(method, p, body, raw) {
  const res = await fetch(S.url + p, {
    method,
    headers: body == null ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" },
    body: body == null ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, type: res.headers.get("content-type") };
}

test("pages and files are served", async () => {
  for (const [p, type] of [["/", "text/html"], ["/a/demo", "text/html"], ["/viewer/home.js", "text/javascript"], ["/viewer/theme.css", "text/css"]]) {
    const r = await call("GET", p);
    assert.equal(r.status, 200, p);
    assert.ok(r.type.startsWith(type), p);
  }
  const shim = await call("GET", "/a/demo/files/project/support.js");
  assert.equal(shim.status, 200);
  assert.match(shim.text, /OpenRender board shim/);
  assert.equal((await call("GET", "/a/demo/files/project/one.dc.html")).status, 200);
  assert.equal((await call("GET", "/c/demo/project/one.dc.html")).status, 200, "old /c/ links keep working");
  assert.equal((await call("GET", "/_blob/abc123")).status, 200);
  assert.equal((await call("GET", "/_blob/nope")).status, 404);
  for (const p of ["/a/demo/files/%2e%2e/source.json", "/a/demo/files/project/%2e%2e%2f%2e%2e%2fdemo/source.json", "/a/demo/files/.hidden"]) {
    const r = await call("GET", p);
    assert.ok(r.status === 403 || r.status === 404, `${p}: ${r.status}`);
    assert.doesNotMatch(r.text, /example\.invalid/);
  }
});

test("create, read, rename, pin, open, duplicate, delete", async () => {
  const created = await call("POST", "/api/artifacts", { type: "design", title: "From the API" });
  assert.equal(created.status, 201);
  const { id, url } = created.json;
  assert.equal(url, `/a/${id}`);
  const dash = await call("POST", "/api/artifacts", { type: "data" });
  assert.equal(dash.status, 201, "a dashboard is made from the Data tile");
  assert.equal(dash.json.type, "data");
  assert.equal((await call("POST", "/api/artifacts", { type: "nope" })).status, 400);
  assert.equal((await call("POST", "/api/artifacts", "nope")).status, 400);

  const got = await call("GET", `/api/artifacts/${id}`);
  assert.equal(got.json.title, "From the API");
  assert.equal(got.json.index, "project/canvas.json");

  assert.equal((await call("PATCH", `/api/artifacts/${id}`, { title: "Renamed" })).json.title, "Renamed");
  assert.equal((await call("PATCH", `/api/artifacts/${id}`, { pinned: true })).json.pinned, true);
  assert.ok((await call("POST", `/api/artifacts/${id}/opened`)).json.openedAt);

  const list = (await call("GET", "/api/artifacts")).json;
  const mine = list.find((a) => a.id === id);
  for (const k of ["id", "type", "title", "updatedAt", "openedAt", "pinned", "readOnly", "preview"]) assert.ok(k in mine, k);
  const demo = list.find((a) => a.id === "demo");
  assert.equal(demo.readOnly, true);
  assert.ok(demo.preview.boxes.length >= 3);

  const dup = await call("POST", `/api/artifacts/${id}/duplicate`);
  assert.equal(dup.status, 201);
  assert.equal(dup.json.title, "Renamed (copy)");

  assert.equal((await call("DELETE", `/api/artifacts/${dup.json.id}`)).status, 200);
  assert.equal((await call("GET", `/api/artifacts/${dup.json.id}`)).status, 404);
  assert.equal((await call("GET", "/api/artifacts/nope")).status, 404);
  assert.equal((await call("PUT", `/api/artifacts/${id}`)).status, 405);
});

test("the trash: a delete lands there, restore brings it back, a delete there is for good; /trash is the home page", async () => {
  const { id } = (await call("POST", "/api/artifacts", { type: "doc", title: "Binned" })).json;
  const del = await call("DELETE", `/api/artifacts/${id}`);
  assert.equal(del.status, 200);
  assert.match(del.json.trashId, new RegExp(`^${id}-\\d+$`));
  const trash = (await call("GET", "/api/trash")).json;
  const e = trash.find((x) => x.trashId === del.json.trashId);
  assert.equal(e.title, "Binned");
  assert.equal(e.type, "doc");
  const back = await call("POST", `/api/trash/${del.json.trashId}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.json.id, id);
  assert.equal(back.json.url, `/a/${id}`);
  assert.equal((await call("GET", `/api/artifacts/${id}`)).status, 200);
  assert.equal((await call("POST", `/api/trash/${del.json.trashId}/restore`)).status, 404);
  const again = (await call("DELETE", `/api/artifacts/${id}`)).json;
  assert.equal((await call("DELETE", `/api/trash/${again.trashId}`)).json.purged, true);
  assert.ok(!(await call("GET", "/api/trash")).json.some((x) => x.trashId === again.trashId));
  assert.equal((await call("GET", `/api/trash/${again.trashId}/restore`)).status, 405);
  const page = await call("GET", "/trash");
  assert.equal(page.status, 200);
  assert.ok(page.type.startsWith("text/html"));
});

test("read-only canvases refuse writes with 403", async () => {
  assert.equal((await call("PATCH", "/api/artifacts/demo", { title: "x" })).status, 403);
  assert.equal((await call("DELETE", "/api/artifacts/demo")).status, 403);
  assert.equal((await call("PUT", "/api/artifacts/demo/files/project/one.dc.html", "x", true)).status, 403);
  assert.equal((await call("PATCH", "/api/artifacts/demo", { pinned: true })).json.pinned, true);
  assert.equal((await call("PATCH", "/api/artifacts/demo", { pinned: false })).json.pinned, false);
});

test("files: put, get, list, path safety", async () => {
  const { id } = (await call("POST", "/api/artifacts", { type: "design" })).json;
  const put = await call("PUT", `/api/artifacts/${id}/files/project/a.dc.html`, "<x-dc>A</x-dc>", true);
  assert.equal(put.status, 200);
  assert.equal(put.json.path, "project/a.dc.html");
  assert.equal((await call("GET", `/api/artifacts/${id}/files/project/a.dc.html`)).text, "<x-dc>A</x-dc>");
  assert.equal((await call("GET", `/a/${id}/files/project/a.dc.html`)).text, "<x-dc>A</x-dc>");
  const files = (await call("GET", `/api/artifacts/${id}/files`)).json.map((f) => f.path);
  assert.deepEqual(files, ["artifact.json", "project/a.dc.html", "project/canvas.json"]);
  assert.equal((await call("PUT", `/api/artifacts/${id}/files/..%2F..%2Fescape.txt`, "x", true)).status, 400);
  assert.equal((await call("PUT", `/api/artifacts/${id}/files/artifact.json`, "{}", true)).status, 400);
  assert.equal((await call("GET", `/api/artifacts/${id}/files/missing.json`)).status, 404);
  assert.ok(!fs.existsSync(path.join(S.dataDir, "escape.txt")));
});

test("events: API writes and edits made straight on disk", async () => {
  const { id } = (await call("POST", "/api/artifacts", { type: "design" })).json;
  // Let the watcher's notes about the create pass first.
  await new Promise((r) => setTimeout(r, 1200));

  let sub = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "renamed") && ev.some((e) => e.type === "changed" && e.path === "project/b.dc.html"));
  await new Promise((r) => setTimeout(r, 100));
  await call("PATCH", `/api/artifacts/${id}`, { title: "Live" });
  await call("PUT", `/api/artifacts/${id}/files/project/b.dc.html`, "<x-dc>B</x-dc>", true);
  let events = await sub.events;
  assert.ok(events.some((e) => e.type === "renamed" && e.id === id && e.title === "Live"));
  assert.ok(events.some((e) => e.type === "changed" && e.id === id && e.path === "project/b.dc.html"));

  // An agent writes the file itself, not through the API.
  sub = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "changed" && e.path === "project/canvas.json"), 4000);
  await new Promise((r) => setTimeout(r, 100));
  const before = (await call("GET", `/api/artifacts/${id}`)).json.updatedAt;
  fs.writeFileSync(path.join(S.dataDir, "artifacts", id, "project", "canvas.json"), JSON.stringify({ pages: [{ id: "p1", name: "One" }], boards: {}, notes: {} }));
  events = await sub.events;
  assert.ok(events.some((e) => e.type === "changed" && e.id === id && e.path === "project/canvas.json"), "disk edit seen");
  await new Promise((r) => setTimeout(r, 50));
  assert.ok((await call("GET", `/api/artifacts/${id}`)).json.updatedAt > before, "disk edit bumps updatedAt");

  sub = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "created") && ev.some((e) => e.type === "deleted"));
  await new Promise((r) => setTimeout(r, 100));
  const w = (await call("POST", "/api/artifacts", { type: "whiteboard" })).json;
  await call("DELETE", `/api/artifacts/${w.id}`);
  events = await sub.events;
  assert.ok(events.some((e) => e.type === "created" && e.id === w.id));
  assert.ok(events.some((e) => e.type === "deleted" && e.id === w.id));
});

test("delete a file", async () => {
  const { id } = (await call("POST", "/api/artifacts", { type: "design" })).json;
  await call("PUT", `/api/artifacts/${id}/files/project/gone.dc.html`, "x", true);
  assert.equal((await call("DELETE", `/api/artifacts/${id}/files/project/gone.dc.html`)).status, 200);
  assert.equal((await call("GET", `/api/artifacts/${id}/files/project/gone.dc.html`)).status, 404);
  assert.equal((await call("DELETE", `/api/artifacts/${id}/files/project/gone.dc.html`)).status, 404);
  assert.equal((await call("DELETE", `/api/artifacts/${id}/files/artifact.json`)).status, 400);
  assert.equal((await call("DELETE", "/api/artifacts/demo/files/project/one.dc.html")).status, 403);
});

test("the event stream works behind a proxy: no buffering, headers at once", async () => {
  const ctrl = new AbortController();
  const res = await fetch(S.url + "/api/events", { signal: ctrl.signal });
  assert.equal(res.headers.get("x-accel-buffering"), "no");
  assert.match(res.headers.get("content-type"), /^text\/event-stream/);
  assert.match(res.headers.get("cache-control"), /no-transform/);
  ctrl.abort();
});

test("the pages use relative links, never a host", async () => {
  for (const f of ["home.html", "artifact.html", "home.js", "artifact.js", "design.js", "edit.js", "notes.js", "canvas-ops.js", "ui.js"]) {
    const text = fs.readFileSync(path.join(ROOT, "viewer", f), "utf8");
    assert.doesNotMatch(text, /localhost|127\.0\.0\.1|:4321/, f);
  }
});

test("start() serves on 127.0.0.1 and gives the links' base", async () => {
  const dirs = tempDirs();
  const prev = process.env.OPENRENDER_PUBLIC_URL;
  try {
    delete process.env.OPENRENDER_PUBLIC_URL;
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false, log: () => {} });
    assert.equal(s.server.address().address, "127.0.0.1");
    assert.equal(s.publicUrl, `http://localhost:${s.port}`);
    assert.equal((await fetch(s.url + "/api/artifacts")).status, 200);
    await s.close();
    process.env.OPENRENDER_PUBLIC_URL = "https://artifacts.example.test/";
    const t = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false, log: () => {} });
    assert.equal(t.publicUrl, "https://artifacts.example.test");
    await t.close();
  } finally {
    if (prev == null) delete process.env.OPENRENDER_PUBLIC_URL; else process.env.OPENRENDER_PUBLIC_URL = prev;
    dirs.cleanup();
  }
});
