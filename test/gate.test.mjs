// Who may ask this server for what (lib/gate.mjs), tried as an attacker would: a page on another site, a name pointed
// at 127.0.0.1, a sandboxed frame, a render opened on its own; and everyone who must still get in.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { createApp } from "../lib/http.mjs";
import { kindOf, splitHost, backTo, accessToken } from "../lib/gate.mjs";

const PUB = "https://render.example.test";
let S, port, id, board;
const keep = {};
const setEnv = (o) => { for (const [k, v] of Object.entries(o)) { if (!(k in keep)) keep[k] = process.env[k]; if (v == null) delete process.env[k]; else process.env[k] = v; } };

// A request with exactly these headers: fetch would not let a test say Host or Sec-Fetch-Site.
function ask(method, p, { headers = {}, body = null, at = port, host } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: at, method, path: p, agent: false, headers: { host: host ?? `127.0.0.1:${at}`, ...(body != null ? { "content-length": Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      if (/event-stream/.test(res.headers["content-type"] || "")) { res.destroy(); return resolve({ status: res.statusCode, headers: res.headers, text: "" }); }
      const c = [];
      res.on("data", (d) => c.push(d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(c).toString("utf8") }));
    });
    r.on("error", reject);
    r.end(body ?? undefined);
  });
}
const J = { "content-type": "application/json" };
// What a browser adds, by where the request starts.
const evil = (o = {}) => ({ origin: "https://evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", ...o });
const evilTag = (dest) => ({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": dest });
const evilNav = (dest = "document") => ({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": dest });
const framed = (o = {}) => ({ origin: "null", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", ...o });
const ours = (o = {}) => ({ origin: `http://127.0.0.1:${port}`, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", ...o });

before(async () => {
  setEnv({ OPENRENDER_PUBLIC_URL: PUB, OPENRENDER_ALLOWED_HOSTS: "box.local, lab.local:9000", OPENRENDER_ACCESS_TOKEN: null });
  S = await startServer({ browser: null });
  port = new URL(S.url).port;
  const made = JSON.parse((await ask("POST", "/api/artifacts", { headers: J, body: JSON.stringify({ type: "design", title: "Private plan" }) })).text);
  id = made.id;
  const { canvas } = JSON.parse((await ask("GET", `/api/artifacts/${id}/canvas`)).text);
  board = Object.keys(canvas.boards)[0];
  if (!board) {
    board = "Home.dc.html";
    await ask("PUT", `/api/artifacts/${id}/files/project/${board}`, { body: "<!doctype html><p>hi</p>" });
  }
  for (const [p, b] of [["assets/pic.svg", "<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"], ["assets/a.woff2", "wOF2"], ["assets/data.json", "{}"], ["assets/x.js", "1"], ["assets/y.jsx", "1"], ["assets/odd.zzz", "<script>1</script>"], ["assets/doc.pdf", "%PDF-1.4"], ["assets/page.xml", "<x/>"]]) {
    assert.equal((await ask("PUT", `/api/artifacts/${id}/files/${p}`, { body: b })).status, 200, p);
  }
});
after(async () => { await S?.stop(); setEnv(keep); });

// ---------- names

test("a name pointed at this server (DNS rebinding) gets nothing at all, however the rest looks", async () => {
  for (const host of [`evil.example:${port}`, "evil.example", `127.0.0.1.evil.example:${port}`, `localhost.evil.example:${port}`, `render.example.test.evil.example`, "127.0.0.1:1", "localhost", `10.0.0.5:${port}`, `0.0.0.0:${port}`, `127.0.0.1:${port}@evil.example`, `[::2]:${port}`, `127.1:${port}`, `2130706433:${port}`]) {
    for (const p of ["/", "/api/artifacts", "/api/events", "/api/info", `/a/${id}`, `/a/${id}/files/project/${board}`, "/viewer/artifact.js", "/thumbs/x"]) {
      const r = await ask("GET", p, { host, headers: { origin: `http://${host}`, "sec-fetch-site": "same-origin" } });
      assert.ok(r.status === 403 || r.status === 400, `${host} ${p}: ${r.status}`);
      assert.ok(!r.text.includes("Private plan"));
    }
    const r = await ask("DELETE", `/api/artifacts/${id}`, { host });
    assert.ok(r.status === 403 || r.status === 400, `DELETE ${host}: ${r.status}`);
  }
  assert.equal((await ask("GET", `/api/artifacts/${id}`)).status, 200, "still there");
  // As no client library would send it: no name, an empty one, two, a whole url in the request line.
  const raw = (text) => new Promise((resolve) => {
    let out = "";
    const c = net.connect(port, "127.0.0.1", () => c.end(text));
    c.on("data", (d) => { out += d; }).on("close", () => resolve(out)).on("error", () => resolve(out));
  });
  for (const t of ["GET /api/artifacts HTTP/1.0\r\n\r\n", "GET /api/artifacts HTTP/1.1\r\nHost:\r\nConnection: close\r\n\r\n", "GET /api/artifacts HTTP/1.1\r\nHost: evil.example\r\nHost: 127.0.0.1:" + port + "\r\nConnection: close\r\n\r\n", `GET http://127.0.0.1:${port}/api/artifacts HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n`]) {
    const r = await raw(t);
    assert.match(r, /^HTTP\/1\.1 40[03] /, t);
    assert.ok(!r.includes("Private plan"), t);
  }
});

test("our own names are answered: loopback on our port, the public address, the listed hosts", async () => {
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`, `[::1]:${port}`, "render.example.test", "render.example.test:8443", "box.local", "box.local:1234", "lab.local:9000"]) {
    assert.equal((await ask("GET", "/api/artifacts", { host })).status, 200, host);
  }
  assert.equal((await ask("GET", "/api/artifacts", { host: "lab.local:9001" })).status, 403);
  const no = await ask("GET", "/api/artifacts", { host: "my-mac.local" });
  assert.match(JSON.parse(no.text).error, /OPENRENDER_ALLOWED_HOSTS/, "and the refusal says what to set");
});

// ---------- another site

test("another site can't write: not as JSON, not as a form or text/plain without a preflight, not by any method", async () => {
  const body = JSON.stringify({ type: "doc", title: "planted" });
  const before = JSON.parse((await ask("GET", "/api/artifacts")).text).length;
  for (const site of ["cross-site", "same-site"]) {
    for (const type of ["text/plain", "application/json", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      for (const origin of ["https://evil.example", "null", "http://localhost:3000", `http://127.0.0.1:${+port + 1}`, `https://127.0.0.1:${port}`, "http://render.example.test", "https://render.example.test.evil.example", "https://render.example.test:444", "file://", "chrome-extension://abc", ""]) {
        const r = await ask("POST", "/api/artifacts", { body, headers: { ...evil({ origin, "sec-fetch-site": site }), "content-type": type } });
        assert.equal(r.status, 403, `${origin} ${type}`);
      }
      assert.equal((await ask("POST", "/api/artifacts", { body, headers: { "sec-fetch-site": site, "sec-fetch-mode": "no-cors", "content-type": type } })).status, 403, "no Origin, but the browser says where from");
    }
  }
  // A browser too old to say Sec-Fetch-Site still says Origin.
  assert.equal((await ask("POST", "/api/artifacts", { body, headers: { origin: "https://evil.example", "content-type": "text/plain" } })).status, 403);
  for (const [m, p] of [["DELETE", `/api/artifacts/${id}`], ["PATCH", `/api/artifacts/${id}`], ["PUT", `/api/artifacts/${id}/files/project/${board}`], ["POST", `/api/artifacts/${id}/canvas/ops`], ["POST", `/api/artifacts/${id}/comments`], ["POST", `/api/artifacts/${id}/opened`], ["POST", `/a/${id}/files/project/${board}`], ["OPTIONS", `/api/artifacts/${id}`]]) {
    for (const h of [evil(), framed()]) {
      const r = await ask(m, p, { body: "{}", headers: h });
      assert.equal(r.status, 403, `${m} ${p}`);
      assert.equal(r.headers["access-control-allow-methods"], undefined);
    }
  }
  assert.equal(JSON.parse((await ask("GET", "/api/artifacts")).text).length, before);
});

test("another site can't read: not by script, tag, frame or a link straight to the API", async () => {
  const data = ["/api/artifacts", "/api/events", "/api/info", "/api/comments", "/api/trash", "/api/canvases", `/api/artifacts/${id}`, `/api/artifacts/${id}/canvas`, `/api/artifacts/${id}/files/assets/a.woff2`, `/api/artifacts/${id}/export?format=pdf`, `/a/${id}/files/project/canvas.json`, `/a/${id}/files/artifact.json`, "/thumbs/0123456789abcdef-1x1.jpg"];
  for (const p of data) for (const [how, h] of Object.entries({ script: evil(), frame: framed(), img: evilTag("image"), tag: evilTag("script"), iframe: evilNav("iframe"), link: evilNav() })) {
    const r = await ask("GET", p, { headers: h });
    assert.equal(r.status, 403, `${how} ${p}`);
    assert.notEqual(r.headers["access-control-allow-origin"], "*");
  }
  // A render's files by script: refused, and the answer would not be readable either.
  for (const p of [`/a/${id}/files/assets/a.woff2`, `/a/${id}/files/project/${board}`, "/viewer/artifact.js"]) assert.equal((await ask("GET", p, { headers: evil() })).status, 403, p);
});

test("another site can link to a page, but not put it in a frame", async () => {
  for (const p of ["/", "/trash", `/a/${id}`, `/a/${id}?embed=1`]) {
    const r = await ask("GET", p, { headers: evilNav() });
    assert.equal(r.status, 200, p);
    assert.match(r.headers["content-security-policy"], /frame-ancestors 'self'/);
    for (const d of ["iframe", "frame", "embed", "object"]) assert.equal((await ask("GET", p, { headers: evilNav(d) })).status, 403, `${d} ${p}`);
  }
  for (const p of ["/viewer/thumb.html", "/viewer/deck-print.html"]) {
    assert.equal((await ask("GET", `${p}?src=/a/${id}?embed=1`, { headers: evilNav("iframe") })).status, 403);
    assert.match((await ask("GET", p)).headers["content-security-policy"], /frame-ancestors 'self'/);
  }
});

// ---------- a sandboxed frame

test("a board's frame loads its files, uploads and the system's tokens, and nothing of the render's own state", async () => {
  for (const p of ["assets/a.woff2", "assets/data.json", "assets/x.js", "assets/pic.svg", "project/support.js"]) {
    const r = await ask("GET", `/a/${id}/files/${p}`, { headers: framed() });
    assert.equal(r.status, 200, p);
    assert.equal(r.headers["access-control-allow-origin"], "null", `${p}: for a frame with no origin, for no site`);
    assert.equal((await ask("GET", `/a/${id}/files/${p}`, { headers: evilTag("script") })).status, 200, "and as a tag in the board");
  }
  assert.equal((await ask("GET", `/a/${id}/files/project/${board}`, { headers: evilNav("iframe") })).status, 200, "a board inside a board");
  const state = ["artifact.json", "comments.json", "timer.json", "source.json", "project/canvas.json", "project/CANVAS.JSON", "comment%C5%BF.json", "project/deck.json", "doc.json", "doc/t1.md", "project/sheets/s1.json", "project/datasets/a.json", "project/drafts/d/files/index.html", "whiteboard.json", `project/${board}`, "doc%2Ft1.md"];
  for (const p of state) {
    const r = await ask("GET", `/a/${id}/files/${p}`, { headers: framed() });
    assert.equal(r.status, 403, p);
    assert.equal(r.headers["access-control-allow-origin"], undefined, p);
  }
  for (const p of [`/a/${id}/v/v1/files/project/canvas.json`, "/c/demo/project/canvas.json", "/c/demo/source.json", "/c/demo//project/canvas.json", "/c/demo/project//canvas.json", "/c/demo//source.json", "/c/demo/./source.json"]) assert.equal((await ask("GET", p, { headers: framed() })).status, 403, p);
});

// ---------- everyone who must get in

test("our pages, MCP, the CLI and curl work as before", async () => {
  const mk = (headers, host) => ask("POST", "/api/artifacts", { host, headers, body: JSON.stringify({ type: "doc", title: "ok" }) });
  assert.equal((await mk({ ...J, "sec-fetch-mode": "cors", "user-agent": "node" })).status, 201, "Node's fetch: MCP and the CLI, old copies too");
  assert.equal((await mk({ "content-type": "application/x-www-form-urlencoded", "user-agent": "curl/8" })).status, 201, "curl -d");
  assert.equal((await mk({ ...J, ...ours() })).status, 201);
  assert.equal((await mk({ ...J, ...ours({ origin: `http://localhost:${port}` }) }, `localhost:${port}`)).status, 201);
  // Through Caddy, as it sends it: the Host is the public one, the forwarded headers are added.
  const caddy = { "x-forwarded-proto": "https", "x-forwarded-host": "render.example.test", "x-forwarded-for": "100.64.0.9", via: "2.0 Caddy" };
  assert.equal((await mk({ ...J, ...ours({ origin: PUB }), ...caddy }, "render.example.test")).status, 201);
  assert.equal((await ask("GET", "/api/events", { host: "render.example.test", headers: { "sec-fetch-site": "same-origin", ...caddy } })).status, 200);
  assert.equal((await mk({ ...J, ...ours({ origin: "https://box.local" }) }, "box.local")).status, 201, "a listed host behind a proxy");
  assert.equal((await mk({ ...J, ...ours({ origin: "http://box.local:8080" }) }, "box.local")).status, 403, "another port there is another site");
  assert.equal((await ask("GET", "/api/artifacts", { headers: { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } })).status, 200, "typed into the address bar");
});

test("from a web page, JSON must be sent as JSON", async () => {
  const body = JSON.stringify({ type: "doc" });
  assert.equal((await ask("POST", "/api/artifacts", { body, headers: { ...ours(), "content-type": "text/plain" } })).status, 415);
  assert.equal((await ask("POST", "/api/artifacts", { body, headers: ours() })).status, 415);
  assert.equal((await ask("POST", "/api/artifacts", { body, headers: { ...ours(), "content-type": "application/json;charset=UTF-8" } })).status, 201);
  assert.equal((await ask("POST", `/api/artifacts/${id}/duplicate`, { headers: ours() })).status, 201, "no body, no type");
});

// ---------- a render opened on its own

test("a render's HTML, SVG and XML run in a sandbox of their own; everything says nosniff and its right type", async () => {
  const get = (p) => ask("GET", p, { headers: evilNav() });
  const boxed = async (p, type) => {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers["content-type"], type, p);
    const csp = r.headers["content-security-policy"] || "";
    assert.match(csp, /^sandbox allow-scripts/, p);
    assert.ok(!csp.includes("allow-same-origin") && !csp.includes("allow-top-navigation"), p);
    assert.equal(r.headers["x-content-type-options"], "nosniff", p);
  };
  await boxed(`/a/${id}/files/project/${board}`, /text\/html/);
  await boxed(`/a/${id}/files/assets/pic.svg`, /svg/);
  await boxed(`/a/${id}/files/assets/page.xml`, /xml|octet-stream/).catch(async () => { assert.equal((await get(`/a/${id}/files/assets/page.xml`)).headers["content-type"], "application/octet-stream"); });
  await boxed("/c/demo/project/one.dc.html", /text\/html/);
  for (const p of [`/api/artifacts/${id}/files/project/${board}`]) {
    const r = await ask("GET", p);
    assert.match(r.headers["content-security-policy"], /^sandbox /);
  }
  const odd = await get(`/a/${id}/files/assets/odd.zzz`);
  assert.equal(odd.headers["content-type"], "application/octet-stream");
  assert.equal(odd.headers["x-content-type-options"], "nosniff");
  const pdf = await get(`/a/${id}/files/assets/doc.pdf`);
  assert.equal(pdf.headers["content-type"], "application/pdf");
  assert.equal(pdf.headers["content-security-policy"], undefined, "a sandbox stops Chrome's PDF viewer");
  assert.match((await get(`/a/${id}/files/assets/y.jsx`)).headers["content-type"], /javascript/, "a script still runs under nosniff");
  const v = JSON.parse((await ask("GET", `/api/artifacts/${id}/versions`)).text);
  if (v.length) await boxed(`/a/${id}/v/${v[0].id}/files/project/${board}`, /text\/html/);
  // Not in a browser's old copy either: the tag a copy without the sandbox was kept under no longer matches.
  const r = await ask("GET", `/a/${id}/files/project/${board}`);
  assert.match(r.headers.etag, /^"s-/);
  const again = await ask("GET", `/a/${id}/files/project/${board}`, { headers: { "if-none-match": r.headers.etag } });
  assert.equal(again.status, 304);
  assert.match(again.headers["content-security-policy"], /^sandbox /);
});

test("a file deleted or closed to us while it is being sent never takes the server down", async () => {
  const f = path.join(S.dataDir, "artifacts", id, "assets", "closed.png");
  fs.writeFileSync(f, "x");
  fs.chmodSync(f, 0);
  if (process.getuid?.() !== 0) assert.equal((await ask("GET", `/a/${id}/files/assets/closed.png`)).status, 404);
  for (let i = 0; i < 15; i++) {
    await ask("PUT", `/api/artifacts/${id}/files/assets/race.png`, { body: "x".repeat(1000) });
    await Promise.all([...Array(12).keys()].map((n) => ask("GET", `/a/${id}/files/assets/race.png`, { headers: n % 2 ? { range: "bytes=1-9" } : {} }).catch(() => null)).concat(ask("DELETE", `/api/artifacts/${id}/files/assets/race.png`)));
  }
  assert.equal((await ask("GET", "/api/info")).status, 200);
});

test("a file saved again while it is read comes whole, as it was or as it is, and the connection stays sound", async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 }), p = `/a/${id}/files/assets/swap.txt`, put = (n) => ask("PUT", `/api/artifacts/${id}/files/assets/swap.txt`, { body: "x".repeat(n) });
  await put(1);
  let odd = 0;
  const get = () => new Promise((resolve) => {
    http.get({ host: "127.0.0.1", port, path: p, agent, timeout: 3000, headers: { host: `127.0.0.1:${port}` } }, (r) => { let n = 0; r.on("data", (d) => { n += d.length; }).on("end", () => { if (r.statusCode !== 200 || n !== Number(r.headers["content-length"]) || ![1, 5000].includes(n)) odd++; resolve(); }).on("error", () => { odd++; resolve(); }); })
      .on("timeout", function () { this.destroy(); }).on("error", () => { odd++; resolve(); });
  });
  for (let i = 0; i < 60; i++) await Promise.all([put(i % 2 ? 1 : 5000), ...Array.from({ length: 8 }, get)]);
  agent.destroy();
  assert.equal(odd, 0);
  await ask("PUT", `/api/artifacts/${id}/files/assets/empty.txt`, { body: "" });
  const e = await ask("GET", `/a/${id}/files/assets/empty.txt`);
  assert.deepEqual([e.status, e.headers["content-length"], e.text], [200, "0", ""]);
});

test("a forwarded port that is listed works for its own pages; settings written loosely are understood", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-gate-"));
  const app = createApp({ root: ROOT, dataDir: dir, canvasesDir: path.join(dir, "none"), watch: false, browser: null, env: { OPENRENDER_ALLOWED_HOSTS: "localhost:8080, https://lab.example.test/", OPENRENDER_PUBLIC_URL: "render.example.test" } });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const post = (host, origin) => ask("POST", "/api/artifacts", { at: app.server.address().port, host, headers: { ...J, origin, "sec-fetch-site": "same-origin" }, body: '{"type":"doc"}' }).then((r) => r.status);
  try {
    assert.equal(await post("localhost:8080", "http://localhost:8080"), 201);
    assert.equal(await post("localhost:8080", "http://localhost:8081"), 403);
    assert.equal(await post("lab.example.test", "https://lab.example.test"), 201);
    assert.equal(await post("render.example.test", "https://render.example.test"), 201);
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a link out of a render's folder is not followed, to read or to write", async () => {
  const root = path.join(S.dataDir, "artifacts", id), out = path.join(S.base, "outside");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "secret.txt"), "secret");
  fs.symlinkSync(path.join(out, "secret.txt"), path.join(root, "assets", "leak.txt"));
  fs.symlinkSync(out, path.join(root, "assets", "dir"));
  fs.symlinkSync(path.join(out, "not-yet.txt"), path.join(root, "assets", "hanging.txt"));
  fs.symlinkSync(path.join(root, "assets", "data.json"), path.join(root, "assets", "fine.json"));
  const pulled = path.join(S.canvasesDir, "demo");
  fs.symlinkSync(path.join(out, "secret.txt"), path.join(pulled, "assets", "peek.txt"));
  for (const p of [`/a/${id}/files/assets/leak.txt`, `/a/${id}/files/assets/dir/secret.txt`, `/api/artifacts/${id}/files/assets/leak.txt`, "/c/demo/assets/peek.txt", "/_blob/peek", "/_blob/leak"]) {
    const r = await ask("GET", p);
    assert.ok(r.status === 403 || r.status === 404, `${p}: ${r.status}`);
    assert.ok(!r.text.includes("secret") || /link out/.test(r.text), p);
  }
  for (const p of ["assets/dir/new.txt", "assets/hanging.txt", "assets/dir/secret.txt"]) assert.equal((await ask("PUT", `/api/artifacts/${id}/files/${p}`, { body: "owned" })).status, 403, p);
  assert.equal((await ask("DELETE", `/api/artifacts/${id}/files/assets/dir/secret.txt`)).status, 403);
  assert.deepEqual(fs.readdirSync(out), ["secret.txt"]);
  assert.equal(fs.readFileSync(path.join(out, "secret.txt"), "utf8"), "secret");
  assert.equal((await ask("GET", `/a/${id}/files/assets/fine.json`)).status, 200, "a link that stays inside is fine");
  assert.equal((await ask("PUT", `/api/artifacts/${id}/files/assets/new/deep/a.txt`, { body: "x" })).status, 200, "so is a new folder");
});

// ---------- the access token

test("an access token: everyone shows it, a browser once; frames get files by a cookie of their own", async () => {
  const T = "correct-horse-battery-staple";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-gate-"));
  const env = { OPENRENDER_ACCESS_TOKEN: T, OPENRENDER_PUBLIC_URL: PUB };
  const app = createApp({ root: ROOT, dataDir: dir, canvasesDir: path.join(dir, "none"), watch: false, browser: null, env });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const at = app.server.address().port;
  const go = (m, p, o = {}) => ask(m, p, { at, ...o });
  try {
    for (const p of ["/api/artifacts", "/api/info", "/api/events", "/a/x/files/assets/a.png", "/_blob/x"]) assert.equal((await go("GET", p)).status, 401, p);
    assert.equal((await go("GET", "/api/artifacts", { headers: { authorization: "Bearer nope" } })).status, 401);
    assert.equal((await go("GET", "/api/artifacts", { headers: { "x-openrender-secret": T } })).status, 401);
    const bearer = { authorization: `Bearer ${T}` };
    const made = JSON.parse((await go("POST", "/api/artifacts", { headers: { ...J, ...bearer }, body: JSON.stringify({ type: "design" }) })).text);
    assert.ok(made.id);
    await go("PUT", `/api/artifacts/${made.id}/files/assets/a.png`, { headers: bearer, body: "x" });
    const page = await go("GET", `/a/${made.id}`, { headers: { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
    assert.equal(page.status, 401);
    assert.match(page.text, /name="token"/);
    assert.ok(page.text.includes(`value="/a/${made.id}"`), "and comes back here after");
    const form = (o, headers = {}) => go("POST", "/access", { host: "render.example.test", headers: { "content-type": "application/x-www-form-urlencoded", origin: PUB, "sec-fetch-site": "same-origin", ...headers }, body: new URLSearchParams(o).toString() });
    assert.equal((await form({ token: "wrong" })).status, 401);
    assert.equal((await form({ token: T }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })).status, 403, "not from another site's form");
    const inn = await form({ token: T, next: "//evil.example" });
    assert.equal(inn.status, 303);
    assert.equal(inn.headers.location, "/");
    const [session, files] = inn.headers["set-cookie"];
    assert.match(session, /HttpOnly.*SameSite=Lax.*Secure/);
    assert.match(files, /HttpOnly.*SameSite=None; Secure/);
    assert.ok(!inn.headers["set-cookie"].join().includes(T), "the cookies don't hold the token");
    const c1 = session.split(";")[0], c2 = files.split(";")[0];
    assert.equal((await go("GET", "/api/artifacts", { headers: { cookie: c1 } })).status, 200);
    assert.equal((await go("GET", "/api/artifacts", { headers: { cookie: c2 } })).status, 401, "the frames' cookie opens no API");
    assert.equal((await go("GET", `/a/${made.id}/files/assets/a.png`, { headers: { ...framed(), cookie: c2 } })).status, 200);
    assert.equal((await go("GET", `/a/${made.id}/files/artifact.json`, { headers: { cookie: c2 } })).status, 401);
    assert.equal((await go("GET", `/a/${made.id}/files/fonts/x.woff2`, { headers: framed() })).status, 404, "a frame's font comes without any cookie: not refused");
    assert.equal((await go("GET", `/a/${made.id}/files/assets/a.png`, { headers: framed() })).status, 401);
    for (const p of ["/_blob/a/x.woff2", `/a/${made.id}/_blob/0123456789abcdef0123456789abcdef/x.woff2`, "/api/artifacts/x.woff2"]) assert.equal((await go("GET", p, { headers: framed() })).status, p.startsWith("/api/") ? 403 : 401, p);
    assert.equal((await go("GET", "/api/artifacts", { headers: { cookie: c1, ...evil() } })).status, 403, "the cookie doesn't help another site");
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  assert.throws(() => accessToken({ OPENRENDER_ACCESS_TOKEN: "short" }), /too short/);
  assert.equal((await ask("GET", "/access")).status, 404, "none set: no such page");
});

test("small parts: kinds of paths, hosts, the way back", () => {
  assert.equal(kindOf("/a/x/files/assets/a.png"), "file");
  assert.equal(kindOf("/a/x/files/project/Home.dc.html"), "text");
  assert.equal(kindOf("/a/x/files/../../api"), "private");
  for (const p of ["doc/hero.png", "project/report/chart.png", "project/rows/a.js", "project/source.json"]) assert.equal(kindOf(`/a/x/files/${p}`), "file", `${p}: a board's own folder may be called that`);
  assert.equal(kindOf("/anything/else"), "private");
  assert.deepEqual(splitHost("[::1]:80"), { name: "[::1]", port: "80" });
  for (const bad of ["a b", "a/b", "u@h", "", null, "x:y"]) assert.equal(splitHost(bad), null);
  for (const bad of ["//e.com", "/\\e.com", "https://e.com", "/\t/e.com", "", "/a\nb"]) assert.equal(backTo(bad), "/");
  assert.equal(backTo("/a/x?version=1"), "/a/x?version=1");
});
