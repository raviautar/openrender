// A browser this server starts, held in (lib/egress.mjs): it reaches our own app with the app's secret and the public
// web, and nothing else on this computer or its network. And two people on one shared server (site/lib/supabase/
// host.mjs): a board of one, while it is exported, gets nothing of the other's. The browser here is a stand-in that
// asks through the proxy it is given, as Chrome does.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEgress } from "../lib/egress.mjs";
import { createApp } from "../lib/http.mjs";
import { launchArgs } from "../lib/thumbs.mjs";
import { PrivateAddressError } from "../lib/net-guard.mjs";
import { createHost } from "../site/lib/supabase/host.mjs";
import { ROOT } from "./helpers.mjs";

const listen = async (handler) => {
  const s = http.createServer(handler);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { port: s.address().port, close: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }) };
};
// One request through a proxy, as a browser writes it: the whole url in the request line.
const through = (proxy, url, { method = "GET", headers = {} } = {}) => new Promise((resolve, reject) => {
  http.request({ host: "127.0.0.1", port: proxy, method, path: url, headers: { host: new URL(url).host, ...headers }, agent: false }, (r) => {
    let t = ""; r.on("data", (d) => { t += d; }).on("end", () => resolve({ status: r.statusCode, text: t, headers: r.headers }));
  }).on("error", reject).end();
});
const tunnel = (proxy, to) => new Promise((resolve) => {
  let t = "";
  const c = net.connect(proxy, "127.0.0.1", () => c.write(`CONNECT ${to} HTTP/1.1\r\nHost: ${to}\r\n\r\n`));
  c.on("data", (d) => { t += d; c.end(); }).on("close", () => resolve(t.split("\r\n")[0])).on("error", () => resolve("reset"));
});
const portOf = (args) => Number(/--proxy-server=http:\/\/127\.0\.0\.1:(\d+)/.exec(args.join(" "))[1]);

test("the proxy: our app with the secret, the public web without it, everything else refused", async () => {
  const seen = [];
  const app = await listen((q, r) => { seen.push(q); r.setHeader("x-app", "1"); r.end("app"); });
  const other = await listen((q, r) => { seen.push(q); r.end("other"); });
  const web = await listen((q, r) => { seen.push(q); r.end("web"); });
  const E = createEgress({ appPort: () => app.port, secret: "s3cret", resolve: async (h) => { if (h === "web.example") return [{ address: "127.0.0.1", family: 4 }]; throw new PrivateAddressError(h, h); } });
  try {
    const args = await E.args();
    assert.ok(args.includes("--proxy-bypass-list=<-loopback>"), "Chrome leaves loopback out of a proxy unless told");
    const p = portOf(args);
    const a = await through(p, `http://127.0.0.1:${app.port}/x?y=1`, { headers: { "x-openrender-secret": "guess", origin: "null" } });
    assert.equal(a.text, "app");
    assert.equal(seen.at(-1).headers["x-openrender-secret"], "s3cret");
    assert.equal(seen.at(-1).headers.origin, "null", "the browser's own word on where it comes from goes along");
    assert.equal(seen.at(-1).url, "/x?y=1");
    const w = await through(p, `http://web.example:${web.port}/`, { headers: { "x-openrender-secret": "x", "proxy-authorization": "y" } });
    assert.equal(w.text, "web");
    assert.equal(seen.at(-1).headers["x-openrender-secret"], undefined, "another server never sees it");
    seen.length = 0;
    for (const u of [`http://127.0.0.1:${other.port}/`, `http://localhost:${other.port}/`, `http://[::1]:${app.port}/`, `http://127.0.0.2:${app.port}/`, "http://169.254.169.254/latest/", "http://192.168.1.1/", `http://127.0.0.1:${p}/`]) assert.equal((await through(p, u)).status, 403, u);
    for (const t of [`127.0.0.1:${app.port}`, `127.0.0.1:${other.port}`, `localhost:${other.port}`, "169.254.169.254:80", `[::1]:${other.port}`]) assert.match(await tunnel(p, t), /403/, t);
    assert.match(await tunnel(p, `web.example:${web.port}`), /200/);
    assert.equal((await new Promise((r) => http.get({ host: "127.0.0.1", port: p, path: "/api/artifacts" }, (x) => { x.resume(); r(x); }))).statusCode, 502, "it serves nothing itself");
    assert.deepEqual(seen.map((q) => q.url), [], "none of the refused ones arrived");
  } finally { E.close(); await Promise.all([app.close(), other.close(), web.close()]); }
});

test("a browser's flags: several --disable-features become one, since Chrome takes only the last", () => {
  const env = { OPENRENDER_BROWSER_ARGS: "--no-sandbox --disable-features=A,B" };
  const LIGHT = "--blink-settings=preferredColorScheme=1";       // whatever the computer is set to
  // and nothing fetched for itself (no component updates, no Optimization Guide models: 50 MB a profile)
  const QUIET = ["--disable-component-update", "--disable-background-networking", "--disable-default-apps", "--disable-domain-reliability", "--disable-client-side-phishing-detection", "--safebrowsing-disable-auto-update"];
  const OFF = "OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction,OptimizationHints";
  assert.deepEqual(launchArgs(["--x", "--disable-features=B,C", "http://u"], ["--p"], env), [`--disable-features=${OFF},A,B,C`, LIGHT, ...QUIET, "--no-sandbox", "--p", "--x", "http://u"]);
  assert.deepEqual(launchArgs(["--x"], [], {}), [`--disable-features=${OFF}`, LIGHT, ...QUIET, "--x"]);
  // a flag the caller gives is there once
  assert.equal(launchArgs(["--disable-background-networking"], [], {}).filter((a) => a === "--disable-background-networking").length, 1);
});

// A stand-in for Chrome: loads what its page "names" through the proxy on its command line, notes the answers, and
// writes a picture.
function standIn(dir) {
  const f = path.join(dir, "browser.mjs"), log = path.join(dir, "browser.log"), plan = path.join(dir, "plan.json");
  fs.writeFileSync(f, `#!${process.execPath}
import http from "node:http"; import fs from "node:fs";
const a = process.argv.slice(2), url = a.at(-1), proxy = Number((/--proxy-server=http:..127.0.0.1:(\\d+)/.exec(a.join(" ")) || [])[1]) || null;
let plan = []; try { plan = JSON.parse(fs.readFileSync(${JSON.stringify(plan)}, "utf8")); } catch {}
const go = (u, o = {}) => new Promise((done) => { const t = new URL(u); http.request(proxy ? { host: "127.0.0.1", port: proxy, path: u, method: o.method || "GET", headers: { host: t.host, ...o.headers } } : { host: t.hostname, port: t.port, path: t.pathname + t.search, method: o.method || "GET", headers: o.headers }, (r) => { let s = ""; r.on("data", (d) => { s += d; }).on("end", () => done({ url: u, status: r.statusCode, text: s.slice(0, 400) })); }).on("error", (e) => done({ url: u, status: 0, text: e.message })).end(o.body); });
const out = { args: a, proxied: !!proxy, page: await go(url), tried: [] };
for (const x of plan) out.tried.push(await go(x.url, x));
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(out) + "\\n");
const shot = a.find((x) => x.startsWith("--screenshot=")).slice(13);
fs.writeFileSync(shot, "PICTURE"); process.stderr.write("7 bytes written to file " + shot + "\\n");
`);
  fs.chmodSync(f, 0o755);
  return { path: f, plan: (list) => fs.writeFileSync(plan, JSON.stringify(list)), log: () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
}

// As much of Supabase as the host asks of it here: one person's rows, in memory.
function fakeSupabase(owner) {
  const rows = [];
  const from = () => {
    let op = "select", patch = null, filters = [], one = false;
    const q = {
      select() { return q; }, insert(r) { op = "insert"; patch = r; return q; }, update(r) { op = "update"; patch = r; return q; }, delete() { op = "delete"; return q; },
      eq(k, v) { filters.push((r) => r[k] === v); return q; }, is(k) { filters.push((r) => r[k] == null); return q; }, not(k) { filters.push((r) => r[k] != null); return q; },
      lt(k, v) { filters.push((r) => r[k] != null && r[k] < v); return q; }, gt(k, v) { filters.push((r) => r[k] != null && r[k] > v); return q; }, order() { return q; }, limit() { return q; }, ilike() { return q; }, single() { one = true; return q; }, maybeSingle() { one = true; return q; },
      then(ok, bad) {
        let hit;
        if (op === "insert") { hit = [{ owner_id: owner, rev: 1, deleted_at: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", opened_at: null, card: null, ...structuredClone(patch) }]; rows.push(...hit); }
        else { hit = rows.filter((r) => filters.every((f) => f(r))); if (op === "update") for (const r of hit) Object.assign(r, structuredClone(patch)); }
        return Promise.resolve({ data: structuredClone(one ? hit[0] ?? null : hit), error: null }).then(ok, bad);
      },
    };
    return q;
  };
  return { from, rpc: async () => ({ data: { views: 1 }, error: null }), storage: { from: () => ({ list: async () => ({ data: [], error: null }), upload: async () => ({ error: null }), download: async () => ({ data: null, error: { message: "none" } }), remove: async () => ({}) }) } };
}

// Before any host is made here: from then on this whole process is kept to the host's folder (lib/files.mjs keepAll).
test("with an access token, our own exporter still gets in", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-token-export-"));
  const B = standIn(dir), T = "a-long-enough-token-for-this";
  const app = createApp({ root: ROOT, dataDir: path.join(dir, "data"), canvasesDir: path.join(dir, "none"), watch: false, browser: B.path, env: { OPENRENDER_ACCESS_TOKEN: T } });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${app.server.address().port}`, headers = { authorization: `Bearer ${T}`, "content-type": "application/json" };
  const call = (p, b) => fetch(url + p, { method: "POST", headers, body: JSON.stringify(b) });
  try {
    const a = await (await call("/api/artifacts", { type: "design" })).json();
    await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" }, html: "<!doctype html><p>hi</p>" }] });
    assert.equal((await call(`/api/artifacts/${a.id}/export`, { board: "Home.dc.html" })).status, 200);
    assert.ok(B.log().some((r) => r.proxied && r.page.status === 200 && /hi/.test(r.page.text)));
    assert.ok(!JSON.stringify(B.log()).includes(T));
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a shared server: one person's board, while it is exported, reaches nothing of another's", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-shared-"));
  const B = standIn(dir);
  const host = createHost({ repoRoot: ROOT, tmpRoot: path.join(dir, "people"), browser: { path: B.path, ready: async () => B.path } });
  const ann = { supabase: fakeSupabase("00000000-0000-4000-8000-00000000000a"), user: { id: "00000000-0000-4000-8000-00000000000a", name: "Ann", email: null } };
  const bob = { supabase: fakeSupabase("00000000-0000-4000-8000-00000000000b"), user: { id: "00000000-0000-4000-8000-00000000000b", name: "Bob", email: null } };
  const site = (ctx, method, p, body, headers = {}) => host.handle({ method, url: `https://site.example${p}`, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? Buffer.from(JSON.stringify(body)) : null }, ctx);
  try {
    const a = await host.create(ann.supabase, ann.user, { kind: "design", title: "Ann's" });
    const b = await host.create(bob.supabase, bob.user, { kind: "design", title: "Bob's secret" });
    assert.equal((await site(ann, "POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" }, html: "<!doctype html><p>hi</p>" }] })).status, 200);
    const portOfApp = (u) => host.people.get(u.id).app.server.address().port;
    const pa = portOfApp(ann.user), pb = portOfApp(bob.user);
    assert.notEqual(pa, pb);

    // Straight to the port: nothing, for anyone, whatever they call themselves.
    const direct = (port, p, o = {}) => new Promise((resolve) => http.request({ host: "127.0.0.1", port, path: p, method: o.method || "GET", headers: o.headers }, (r) => { let t = ""; r.on("data", (d) => { t += d; }).on("end", () => resolve({ status: r.statusCode, text: t })); }).end(o.body));
    for (const p of ["/", "/api/artifacts", `/api/artifacts/${b.id}`, `/a/${b.id}`, "/viewer/home.js", "/api/events"]) for (const headers of [{}, { "x-openrender-secret": "guess" }, { "sec-fetch-site": "same-origin", origin: `http://127.0.0.1:${pb}` }]) {
      const r = await direct(pb, p, { headers });
      assert.equal(r.status, 403, p);
      assert.ok(!r.text.includes("secret"), p);
    }
    const post = await direct(pb, "/api/artifacts", { method: "POST", headers: { "content-type": "text/plain" }, body: '{"type":"doc","title":"planted"}' });
    assert.equal(post.status, 403);

    // Ann's board, in Ann's export: scans the ports, frames Bob's home, posts to it, asks the metadata address.
    const frame = { origin: "null", "sec-fetch-site": "cross-site" };
    B.plan([
      { url: `http://127.0.0.1:${pb}/`, headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" } },
      { url: `http://127.0.0.1:${pb}/api/artifacts` }, { url: `http://localhost:${pb}/a/${b.id}` },
      { url: `http://127.0.0.1:${pb}/api/artifacts`, method: "POST", headers: { "content-type": "text/plain" }, body: '{"type":"doc","title":"planted"}' },
      { url: "http://169.254.169.254/latest/meta-data/" },
      { url: `http://127.0.0.1:${pa}/api/artifacts`, headers: frame },
      { url: `http://127.0.0.1:${pa}/api/artifacts`, method: "POST", headers: { ...frame, "content-type": "text/plain" }, body: '{"type":"doc","title":"planted"}' },
    ]);
    const png = await site(ann, "POST", `/api/artifacts/${a.id}/export`, { board: "Home.dc.html" });
    assert.equal(png.status, 200, png.body.toString());
    assert.equal(png.body.toString(), "PICTURE");
    // Every browser her board ran in (the export, and a board picture taken beside it) reached nothing of Bob's, and ran
    // in her own folder; the export's in her exports.
    const runs = B.log().filter((r) => r.tried.length), mine = host.people.get(ann.user.id).dataDir + path.sep;
    const dirOf = (r) => r.args.find((x) => x.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
    assert.ok(runs.length);
    for (const run of runs) {
      assert.equal(run.proxied, true);
      assert.equal(run.page.status, 200, "its own board opens");
      assert.match(run.page.text, /hi/);
      for (const t of run.tried) assert.equal(t.status, 403, `${t.url}: ${t.status} ${t.text}`);
      assert.ok(dirOf(run).startsWith(mine), `in her own folder: ${dirOf(run)}`);
      assert.ok(!JSON.stringify(run).includes("Bob's secret"));
      assert.ok(!JSON.stringify(run.args).match(/secret/i), "nor is the secret on the command line, where ps shows it");
    }
    assert.ok(runs.some((r) => dirOf(r).startsWith(path.join(mine, "exports") + path.sep)), `her export is made in her own folder: ${runs.map(dirOf)}`);
    const names = JSON.parse((await site(bob, "GET", "/api/artifacts")).body.toString()).map((x) => x.title);
    assert.deepEqual(names, ["Bob's secret"], "nothing was planted");

    // The site itself works as before, and a caller's own idea of the secret changes nothing.
    assert.equal((await site(bob, "GET", `/api/artifacts/${b.id}`, null, { "x-openrender-secret": "x", origin: "https://site.example", "sec-fetch-site": "same-origin" })).status, 200);
    assert.equal((await site(bob, "GET", `/a/${b.id}`, null, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" })).status, 200, "a link from elsewhere");
    assert.equal((await site(bob, "GET", `/api/artifacts/${b.id}/canvas`, null, { origin: "null", "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await site(null ?? { supabase: null, user: null }, "GET", "/viewer/home.js")).status, 200, "the viewer's files, signed out");
  } finally { await host.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a hostile answer, port or body never takes the server down, hangs it or becomes a second request", async () => {
  const seen = [];
  const app = await listen((q, r) => { seen.push(q.url); q.resume(); r.end("app"); });
  let say = "";
  const bad = net.createServer((c) => { c.on("error", () => {}); c.once("data", () => c.end(say)); });
  await new Promise((r) => bad.listen(0, "127.0.0.1", r));
  const E = createEgress({ appPort: () => app.port, secret: "s", resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
  try {
    const p = portOf(await E.args()), url = `http://bad.example:${bad.address().port}/`;
    for (const line of ["HTTP/1.1 000 x", "HTTP/1.1 099 x", "HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade", "HTTP/1.1 200 OK\r\nbad header", "nonsense", "HTTP/1.1 999 x"]) {
      say = `${line}\r\ncontent-length: 0\r\n\r\n`;
      const r = await Promise.race([through(p, url).catch(() => ({ status: "cut" })), new Promise((r) => setTimeout(r, 3000, { status: "hung" }))]);
      assert.notEqual(r.status, "hung", line);
    }
    for (const t of ["1.1.1.1:99999", "1.1.1.1:0", "1.1.1.1"]) assert.match(await tunnel(p, t), /400/, t);
    const smuggle = `POST http://127.0.0.1:${app.port}/smuggled HTTP/1.1\r\nHost: x\r\n\r\n`;
    await new Promise((done) => { const c = net.connect(p, "127.0.0.1", () => c.write(`GET http://127.0.0.1:${app.port}/one HTTP/1.1\r\nHost: 127.0.0.1:${app.port}\r\nConnection: close, content-length\r\nTransfer-Encoding: chunked\r\n\r\n${smuggle.length.toString(16)}\r\n${smuggle}\r\n0\r\n\r\n`)); c.on("data", () => {}).on("close", done).on("error", done); });
    assert.deepEqual(seen, ["/one"]);
    for (const m of ["DELETE", "OPTIONS", "POST"]) await new Promise((done) => { const c = net.connect(p, "127.0.0.1", () => c.write(`${m} http://127.0.0.1:${app.port}/${m} HTTP/1.1\r\nHost: 127.0.0.1:${app.port}\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n${smuggle.length.toString(16)}\r\n${smuggle}\r\n0\r\n\r\n`)); c.on("data", () => {}).on("close", done).on("error", done); });
    assert.deepEqual(seen, ["/one", "/DELETE", "/OPTIONS", "/POST"]);
    assert.equal((await through(p, `http://127.0.0.1:${app.port}/still`)).text, "app");
  } finally { E.close(); bad.close(); await app.close(); }
});
