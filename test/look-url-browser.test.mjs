// look_at {url}: a page an agent builds, on this computer (127.0.0.1, localhost), as a picture, with steps and a width,
// so a build is proved with one call a still and the picture goes straight into a deck, a doc or beside a board. The browser
// never goes elsewhere, by a link or a redirect; the hosted site neither offers nor takes it (lib/look.mjs pageHere,
// stayHere). Needs Chrome (skipped without it).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const skip = !findBrowser() ? "no Chrome here" : false;
const clientOf = (s) => ({ async call(method, p, body, { raw = false, type } = {}) {
  const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); }
  return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
} });

// A made-up app on a port of its own: a list, a second page, a way out, and a redirect elsewhere.
function app() {
  const pages = {
    "/": `<!doctype html><body style="margin:0;font:18px sans-serif;background:#efe"><h1>Seed swap</h1><a href="/next">Tomatoes</a> <a href="http://example.org/">Away</a></body>`,
    "/pop": `<!doctype html><body style="margin:0;font:18px sans-serif"><button onclick="window.open('http://example.net/one')">Go</button> <a href="http://example.net/two" target="_blank">Two</a> <button onclick="window.open('/next')">Here</button></body>`,
    "/next": `<!doctype html><body style="margin:0;font:18px sans-serif"><h1>Tomatoes at no. 4</h1><button onclick="this.textContent='Asked'">Ask</button></body>`,
  };
  const srv = http.createServer((req, res) => {
    if (req.url === "/away") { res.writeHead(302, { location: "http://example.com/" }); return res.end(); }
    if (req.url === "/hop") { res.writeHead(302, { location: "/next" }); return res.end(); }
    res.writeHead(pages[req.url] ? 200 : 404, { "content-type": "text/html" });
    res.end(pages[req.url] || "no");
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

test("look_at url: a page on this computer, with steps and a width; never elsewhere; not on the hosted site", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false });
  const srv = await app(), at = `http://127.0.0.1:${srv.address().port}`;
  const T = makeTools({ client: clientOf(s), link: (p) => p, agent: () => "Tester" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-look-url-"));
  try {
    const one = await T.run("look_at", { url: `${at}/`, width: 390 });
    assert.equal(one[0].type, "image");
    assert.match(one[1].text, new RegExp(`^The page at ${at}/, 390 × 844`), one[1].text);
    // steps, a page further on this computer, and localhost as well
    const two = await T.run("look_at", { url: `http://localhost:${srv.address().port}/`, steps: [{ click: "Tomatoes" }, { wait: "no. 4" }, { click: "Ask" }, { wait: "Asked" }] });
    assert.match(two[1].text, /after 4 steps, 1280 × 800/, two[1].text);
    assert.doesNotMatch(two[1].text, /Step \d/, two[1].text);
    // a redirect on this computer is followed
    assert.match((await T.run("look_at", { url: `${at}/hop` }))[1].text, /^The page at/);
    // never elsewhere: a redirect, a link, an address
    await assert.rejects(T.run("look_at", { url: `${at}/away` }), /sends the browser to example\.com, which isn't this computer: no picture/);
    const out = await T.run("look_at", { url: `${at}/`, steps: [{ click: "Away" }] });
    assert.match(out[1].text, /It tried to go to example\.org, which isn't this computer: it was stopped, and stayed where it was/, out[1].text);
    // a window the page opens, by window.open or a link with a target: elsewhere it opens nothing and the answer says so;
    // on this computer it opens as before
    const pop = await T.run("look_at", { url: `${at}/pop`, steps: [{ click: "Go" }, { click: "Two" }, { wait: 300 }] });
    assert.match(pop[1].text, /It tried to go to example\.net, which isn't this computer: it was stopped, and stayed where it was/, pop[1].text);
    const here = await T.run("look_at", { url: `${at}/pop`, steps: [{ click: "Here" }, { wait: 300 }] });
    assert.doesNotMatch(here[1].text, /It tried to go to/, here[1].text);
    await assert.rejects(T.run("look_at", { url: "http://example.com/" }), /url is a page on this computer \(127\.0\.0\.1 or localhost, any port\), not http:\/\/example\.com/);
    await assert.rejects(T.run("look_at", { url: "file:///etc/hosts" }), /url is a page on this computer[^]*To see a file you made, put it on the artifact it is for/);
    await assert.rejects(T.run("look_at", { url: "http://127.0.0.1:1/" }), /nothing answers at http:\/\/127\.0\.0\.1:1\/ \(is its server running\?\)/);
    await assert.rejects(T.run("look_at", { id: "x", url: `${at}/` }), /id or url, not both/);
    // the picture goes straight into a deck, from where the agent's client keeps it
    fs.mkdirSync(path.join(dir, ".client"));
    const kept = path.join(dir, ".client", "mcp-openrender-blob-1.jpg");
    fs.writeFileSync(kept, Buffer.from(one[0].data, "base64"));
    const deck = JSON.parse(await T.call("create_artifact", { type: "slides", title: "Proof" })).id;
    assert.ok(JSON.parse(await T.call("write_file", { id: deck, path: "assets/wall.jpg", from: kept })).base);
    const doc = JSON.parse(await T.call("create_artifact", { type: "doc", title: "Proof" })).id;
    assert.ok(JSON.parse(await T.call("write_file", { id: doc, path: "assets/wall.jpg", from: kept })).base);
    assert.doesNotMatch(await T.call("write_doc", { id: doc, markdown: "# Proof\n\n![The wall](assets/wall.jpg)\n" }), /wall\.jpg[^\n]*(isn't|not there|missing)/);
    // the hosted site: not offered, and refused in one line
    const H = makeTools({ client: clientOf(s), link: (p) => p, platform: "hosted" });
    const def = H.list.find((t) => t.name === "look_at");
    assert.ok(!def.inputSchema.properties.url && !/url/.test(def.description), JSON.stringify(def));
    await assert.rejects(H.run("look_at", { url: `${at}/` }), /^.*url works with OpenRender on your own computer, not on the hosted site$/);
    const hostedServer = await startServer({ watch: false, codeRenders: false });
    try {
      const r = await fetch(`${hostedServer.url}/api/look?url=${encodeURIComponent(`${at}/`)}`);
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /url works with OpenRender on your own computer/);
    } finally { await hostedServer.stop(); }
  } finally { srv.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
