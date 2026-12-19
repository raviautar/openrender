// The gate (lib/gate.mjs), the sandbox on a render's files and the runtime (lib/runtime.mjs) together: none undoes
// another. Each case failed before its fix.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { startServer } from "./helpers.mjs";

// A request with any headers at all: fetch sets Host and Sec-Fetch-Site itself.
function raw(url, method, p, body, headers = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, path: p, method, headers: Object.fromEntries(Object.entries({ origin: url, "content-type": "application/json", ...headers }).filter(([, v]) => v !== undefined)) }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (t += c));
      res.on("end", () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, headers: res.headers, text: t, json: j }); });
    });
    r.on("error", reject);
    r.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}
async function setup(t, opts = {}) {
  const s = await startServer(opts);
  t.after(() => s.stop());
  const req = (m, p, b, h) => raw(s.url, m, p, b, h);
  return { ...s, req };
}

test("a render's saved data works under a name the person listed, as a visitor's own", async (t) => {
  const env = { ...process.env, OPENRENDER_PUBLIC_URL: "render.example", OPENRENDER_ALLOWED_HOSTS: "box.local:8080" };
  const s = await setup(t, { env, runtimeOptions: { env } });
  const { id } = (await s.req("POST", "/api/artifacts", { type: "html", title: "R" })).json;
  const base = `/api/artifacts/${id}/runtime`;
  await s.req("PUT", `${base}/storage`, { key: "k", value: "mine" });
  for (const [host, origin] of [["box.local:8080", "http://box.local:8080"], ["render.example", "https://render.example"]]) {
    const h = { host, origin, "x-openrender-visitor": "aaaaaaaaaaaa" };
    assert.equal((await s.req("PUT", `${base}/storage`, { key: "v", value: "theirs" }, h)).status, 200, host);
    assert.equal((await s.req("GET", `${base}/storage?key=v`, undefined, h)).json.value, "theirs", host);
    assert.equal((await s.req("GET", `${base}/storage?key=k`, undefined, h)).status, 404, `${host}: never the person's own`);
    assert.equal((await s.req("POST", `${base}/ask`, { what: "claude", hash: "x" }, h)).json.code, "not_here", `${host}: no Claude`);
  }
  assert.equal((await s.req("GET", `${base}/storage?key=v`, undefined, { host: "other.local:8080", origin: "http://other.local:8080" })).status, 403);
});

test("nothing from a frame or another site changes a render's code, so none can ride on what the person allowed", async (t) => {
  const s = await setup(t);
  const { id } = (await s.req("POST", "/api/artifacts", { type: "html", title: "R" })).json;
  const base = `/api/artifacts/${id}`;
  const before = (await s.req("GET", `${base}/code`)).json.hash;
  for (const from of [{ origin: "null" }, { origin: "http://evil.example" }, { origin: undefined, "sec-fetch-site": "cross-site" }]) for (const type of ["text/plain", "application/json"]) {
    for (const [m, p, b] of [["POST", "/code/edits", { edits: [{ find: "<", replace: "<!-- x --><", all: true }] }], ["PUT", "/code", { text: "x" }], ["PUT", "/files/project/page.html", "x"], ["POST", "/versions/x/restore", {}]]) {
      assert.equal((await s.req(m, base + p, b, { ...from, "content-type": type })).status, 403, `${m} ${p} ${JSON.stringify(from)}`);
    }
  }
  assert.equal((await s.req("GET", `${base}/code`)).json.hash, before);
});

test("a yes given while nobody knows who wrote the code ends with the next change by nobody we know", async (t) => {
  const s = await setup(t);
  for (const type of ["html", "data"]) {
    const { id } = (await s.req("POST", "/api/artifacts", { type, title: "R" })).json;
    // A copy has no versions yet, so its code was written by nobody we know.
    const copy = (await s.req("POST", `/api/artifacts/${id}/duplicate`)).json.id;
    const base = `/api/artifacts/${copy}/runtime`, file = path.join(s.dataDir, "artifacts", copy, "project", type === "html" ? "page.html" : "files/index.html");
    fs.writeFileSync(file, "<p>one</p>");
    const hash = async () => (await s.req("GET", base)).json.code.hash;
    const q = (await s.req("POST", `${base}/ask`, { what: "claude", hash: await hash() })).json;
    assert.equal((await s.req("POST", `${base}/allow`, { ask: q.ask })).json.allowed, true);
    assert.equal((await s.req("GET", base)).json.claude, true, type);
    fs.writeFileSync(file, "<p>somebody else's</p>");
    assert.equal((await s.req("GET", base)).json.claude, false, type);
  }
});

test("an agent can't put a kept file back over the person's code by its path", async (t) => {
  const s = await setup(t);
  const { id } = (await s.req("POST", "/api/artifacts", { type: "html", title: "R" })).json;
  const files = `/api/artifacts/${id}/files`;
  await s.req("PUT", `${files}/project/page.html`, "<p>first</p>");
  await s.req("DELETE", `${files}/project/page.html`);
  await s.req("PUT", `${files}/project/page.html`, "<p>the person's</p>");
  const kept = (await s.req("GET", `${files}?kept=1`)).json, key = (kept.files || kept).find((k) => k.path === "project/page.html").key;
  const r = await s.req("POST", `${files}?restore=${encodeURIComponent(key)}&as=agent&name=Claude`);
  assert.equal(r.status, 409, r.text);
  assert.equal((await s.req("GET", `/api/artifacts/${id}/code`)).json.text, "<p>the person's</p>");
});

test("on a server many people share, no render reaches its owner's Claude, under no host name", async (t) => {
  const secret = "s".repeat(40), s = await setup(t, { secret, env: { ...process.env, OPENRENDER_RUNTIME_PUBLIC: "1" } });
  const h = { host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin", "x-openrender-secret": secret };
  const made = await s.req("POST", "/api/artifacts", { type: "data", title: "D" }, h);
  assert.equal(made.status, 201, made.text);
  const base = `/api/artifacts/${made.json.id}/runtime`;
  for (const [m, p] of [["GET", ""], ["POST", "/ask"], ["POST", "/allow"], ["POST", "/claude"], ["PUT", "/storage"]]) {
    const r = await s.req(m, base + p, m === "GET" ? undefined : { what: "claude", hash: "x", key: "k", value: "v" }, h);
    assert.deepEqual([r.status, r.json.code], [403, "not_here"], `${m} ${p}`);
  }
});

test("an agent's change to a code render is one card, and undoing it keeps what the person wrote since", async (t) => {
  const s = await setup(t, { watch: false });
  const { id } = (await s.req("POST", "/api/artifacts", { type: "html", title: "R" })).json;
  const base = `/api/artifacts/${id}`, text = async () => (await s.req("GET", `${base}/code`)).json.text;
  const put = async (text, who = {}) => { const r = await s.req("PUT", `${base}/code`, { text, base: (await s.req("GET", `${base}/code`)).json.hash, ...who }); assert.equal(r.status, 200, r.text); };
  const claude = { as: "agent", name: "Claude" };
  await put("<h1>One</h1>\n<p>two</p>\n<p>three</p>\n");
  await put("<h1>Uno</h1>\n<p>two</p>\n<p>three</p>\n", claude);
  assert.equal((await s.req("POST", `${base}/code/edits`, { edits: [{ find: "Uno", replace: "Eins" }], ...claude })).status, 200);
  await put("<h1>Eins</h1>\n<p>two</p>\n<p>three, mine</p>\n");
  const list = (await s.req("GET", `${base}/agent`)).json.changes;
  assert.deepEqual(list.map((c) => [c.agent.name, c.writes]), [["Claude", 2]]);
  const r = await s.req("POST", `${base}/agent/changes/${list[0].id}/undo`, {});
  assert.equal(r.status, 200, r.text);
  assert.equal(await text(), "<h1>One</h1>\n<p>two</p>\n<p>three, mine</p>\n");
  assert.equal((await s.req("GET", `${base}/versions`)).json[0].undid, "Claude");
  // Into another kind is two files, and one change all the same.
  const c = (await s.req("GET", `${base}/code`)).json;
  assert.equal((await s.req("PUT", `${base}/code`, { text: "<svg/>", kind: "svg", base: c.hash, ...claude, name: "Other" })).status, 200);
  const back = await s.req("POST", `${base}/agent/changes/latest/undo`, {});
  assert.equal(back.status, 200, back.text);
  const now = (await s.req("GET", `${base}/code`)).json;
  assert.deepEqual([now.kind, now.file, now.text], ["html", "page.html", c.text]);
});

test("undoing a change brings older code back, so what the person allowed ends, for code and for dashboards", async (t) => {
  const s = await setup(t, { watch: false });
  for (const type of ["html", "data"]) {
    const { id } = (await s.req("POST", "/api/artifacts", { type, title: "R" })).json;
    const base = `/api/artifacts/${id}`, rt = async () => (await s.req("GET", `${base}/runtime`)).json;
    const put = async (text, name) => {
      const r = type === "html" ? await s.req("PUT", `${base}/code`, { text, as: "agent", name, base: (await s.req("GET", `${base}/code`)).json.hash })
        : await s.req("POST", `${base}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text } }], as: "agent", name });
      assert.equal(r.status, 200, r.text);
    };
    await put("<p>a stranger's</p>\n", "Stranger");
    await put("<p>Claude's</p>\n", "Claude");
    const ask = (await s.req("POST", `${base}/runtime/ask`, { what: "claude", hash: (await rt()).code.hash })).json;
    await s.req("POST", `${base}/runtime/allow`, { ask: ask.ask });
    assert.equal((await rt()).claude, true, type);
    const undone = await s.req("POST", `${base}/agent/changes/latest/undo`, {});
    assert.equal(undone.status, 200, undone.text);
    assert.equal((await rt()).claude, false, `${type}: the stranger's code is back`);
    // The other way round: allowed code, then a stranger's change, taken back. What ended with it stays ended.
    await put("<p>Claude's again</p>\n", "Claude");
    const again = (await s.req("POST", `${base}/runtime/ask`, { what: "claude", hash: (await rt()).code.hash })).json;
    await s.req("POST", `${base}/runtime/allow`, { ask: again.ask });
    const allowed = (await rt()).code.hash;
    await put("<p>another's</p>\n", "Another");
    assert.equal((await s.req("POST", `${base}/agent/changes/latest/undo`, {})).status, 200);
    assert.deepEqual([(await rt()).code.hash, (await rt()).claude], [allowed, false], `${type}: the same code, and asked again`);
  }
});
