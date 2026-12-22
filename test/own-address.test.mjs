// A server listening on one address only (a network's, or ::1), where 127.0.0.1 reaches nothing: the browser it starts for
// pictures, look_at and exports still opens its pages. The pages keep the name the app answers to (127.0.0.1, so the
// check on who may ask is as strict as before) and our proxy (lib/egress.mjs) takes them to where it listens.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp } from "../lib/http.mjs";
import { onLoopback, reachAt } from "../lib/egress.mjs";
import { ROOT } from "./helpers.mjs";

// A stand-in for Chrome: loads its page (through the proxy on its command line, if any), notes what came back, and
// writes a picture.
function standIn(dir) {
  const f = path.join(dir, "browser.mjs"), log = path.join(dir, "browser.log");
  fs.writeFileSync(f, `#!${process.execPath}
import http from "node:http"; import fs from "node:fs";
const a = process.argv.slice(2), url = a.at(-1), proxy = Number((/--proxy-server=http:..127.0.0.1:(\\d+)/.exec(a.join(" ")) || [])[1]) || null;
const go = (u) => new Promise((done) => { const t = new URL(u); http.request(proxy ? { host: "127.0.0.1", port: proxy, path: u, headers: { host: t.host } } : { host: t.hostname, port: t.port, path: t.pathname + t.search }, (r) => { let s = ""; r.on("data", (d) => { s += d; }).on("end", () => done({ status: r.statusCode, text: s.slice(0, 400) })); }).on("error", (e) => done({ status: 0, text: e.message })).end(); });
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ url, proxied: !!proxy, page: await go(url) }) + "\\n");
const shot = a.find((x) => x.startsWith("--screenshot=")).slice(13);
fs.writeFileSync(shot, "PICTURE"); process.stderr.write("7 bytes written to file " + shot + "\\n");
`);
  fs.chmodSync(f, 0o755);
  return { path: f, log: () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
}

test("which addresses 127.0.0.1 reaches, and where the proxy goes for the others", () => {
  for (const a of [undefined, "0.0.0.0", "::", "127.0.0.1", "::ffff:127.0.0.1"]) assert.equal(onLoopback(a), true, a);
  for (const a of ["::1", "192.168.1.20", "100.64.0.7", "fd7a:115c::1"]) assert.equal(onLoopback(a), false, a);
  assert.equal(reachAt("0.0.0.0"), "127.0.0.1");
  assert.equal(reachAt("::"), "127.0.0.1");
  assert.equal(reachAt("100.64.0.7"), "100.64.0.7");
});

test("listening on ::1 only, the server's own browser still opens its board", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-own-address-"));
  const B = standIn(dir);
  const app = createApp({ root: ROOT, dataDir: path.join(dir, "data"), canvasesDir: path.join(dir, "none"), watch: false, browser: B.path, env: {} });
  try {
    try { await new Promise((ok, no) => { app.server.once("error", no); app.server.listen(0, "::1", ok); }); } catch (e) { t.skip(`no ::1 here (${e.code})`); return; }
    const url = `http://[::1]:${app.server.address().port}`;
    const call = (p, b) => fetch(url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    const a = await (await call("/api/artifacts", { type: "design" })).json();
    await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" }, html: "<!doctype html><p>own address</p>" }] });
    assert.equal((await call(`/api/artifacts/${a.id}/export`, { board: "Home.dc.html" })).status, 200);
    const run = B.log().at(-1);
    assert.match(run.url, /^http:\/\/127\.0\.0\.1:\d+\//, "the page keeps the name the app answers to");
    assert.equal(run.proxied, true, "through our proxy");
    assert.equal(run.page.status, 200, `the board opened: ${run.page.status} ${run.page.text}`);
    assert.match(run.page.text, /own address/);
    // The check on who may ask is as before: another name for this address is refused.
    const asked = (host) => new Promise((done) => http.get({ host: "::1", port: app.server.address().port, path: "/api/artifacts", headers: { host } }, (r) => { r.resume(); done(r.statusCode); }));
    assert.equal(await asked("my-box.example"), 403);
    assert.equal(await asked(`127.0.0.1:${app.server.address().port}`), 200, "its own name");
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
